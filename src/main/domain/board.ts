import type { Db } from '../db/open'
import { requireRole, type User } from './auth'
import { HOUR_MS } from './pricing'

export type BoardStatus =
  'available' | 'reserved' | 'occupied' | 'overdue' | 'dirty' | 'out_of_order'
export type BoardRoom = {
  roomId: number
  number: string
  typeName: string
  status: BoardStatus
  stay?: { id: number; guestName: string; startAt: number; endAt: number; stayType: string }
  msLeft?: number
  /** A reservation starting within NOTICE_MS, so staff don't give the room away for too long. */
  nextBooking?: { guestName: string; startAt: number }
}

const RESERVED_WINDOW_MS = 3 * HOUR_MS
const NOTICE_MS = 24 * HOUR_MS

type Row = {
  id: number
  number: string
  type_name: string
  housekeeping: string
  out_of_order: number
}
type StayRow = {
  id: number
  room_id: number
  status: string
  start_at: number
  end_at: number
  stay_type: string
  guest_name: string
}

export function getBoard(db: Db, nowMs = Date.now()): BoardRoom[] {
  const rooms = db
    .prepare(
      `select r.id, r.number, t.name type_name, r.housekeeping, r.out_of_order from rooms r
       join room_types t on t.id = r.room_type_id where r.active = 1 order by cast(r.number as integer), r.number`
    )
    .all() as Row[]
  const stays = db
    .prepare(
      `select s.id, s.room_id, s.status, s.start_at, s.end_at, s.stay_type, g.full_name guest_name
       from stays s join guests g on g.id = s.guest_id
       where s.status = 'checked_in' or (s.status = 'booked' and s.start_at <= ?)
       order by s.status = 'checked_in' desc, s.start_at`
    )
    .all(nowMs + RESERVED_WINDOW_MS) as StayRow[]
  const upcoming = db
    .prepare(
      `select s.id, s.room_id, s.start_at, g.full_name guest_name from stays s
       join guests g on g.id = s.guest_id
       where s.status = 'booked' and s.start_at <= ? order by s.start_at`
    )
    .all(nowMs + NOTICE_MS) as Pick<StayRow, 'id' | 'room_id' | 'start_at' | 'guest_name'>[]

  return rooms.map((r) => {
    const s = stays.find((x) => x.room_id === r.id)
    const next = upcoming.find((b) => b.room_id === r.id && b.id !== s?.id)
    const base = {
      roomId: r.id,
      number: r.number,
      typeName: r.type_name,
      ...(next && { nextBooking: { guestName: next.guest_name, startAt: next.start_at } })
    }
    const stay = s && {
      id: s.id,
      guestName: s.guest_name,
      startAt: s.start_at,
      endAt: s.end_at,
      stayType: s.stay_type
    }
    if (r.out_of_order) return { ...base, status: 'out_of_order', stay }
    if (s?.status === 'checked_in')
      return {
        ...base,
        status: nowMs > s.end_at ? 'overdue' : 'occupied',
        stay,
        msLeft: s.end_at - nowMs
      }
    if (s) return { ...base, status: 'reserved', stay }
    return { ...base, status: r.housekeeping === 'dirty' ? 'dirty' : 'available' }
  })
}

export function markClean(db: Db, user: User, roomId: number): void {
  requireRole(user, 'frontdesk')
  db.prepare("update rooms set housekeeping = 'clean' where id = ?").run(roomId)
}

export function setOutOfOrder(db: Db, user: User, roomId: number, flag: boolean): void {
  requireRole(user, 'admin')
  db.prepare('update rooms set out_of_order = ? where id = ?').run(flag ? 1 : 0, roomId)
}
