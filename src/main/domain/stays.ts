import type { Db } from '../db/open'
import { requireRole, type User } from './auth'
import { HOUR_MS, quoteStay, type Rates, type StayType } from './pricing'

export type StayStatus = 'booked' | 'checked_in' | 'checked_out' | 'cancelled' | 'no_show'
export type Stay = {
  id: number
  guest_id: number
  room_id: number
  stay_type: StayType
  start_at: number
  end_at: number
  base_price: number
  extension_rate: number
  status: StayStatus
  checked_in_at: number | null
  checked_out_at: number | null
  notes: string | null
  created_by: number | null
  created_at: number
}
export type StayInput = {
  guestId: number
  roomId: number
  stayType: StayType
  startAt: number
  length: number
  notes?: string
}

export function getStay(db: Db, id: number): Stay {
  const s = db.prepare('select * from stays where id = ?').get(id) as Stay | undefined
  if (!s) throw new Error('Stay not found')
  return s
}

export const findOverlap = (
  db: Db,
  roomId: number,
  startAt: number,
  endAt: number,
  excludeStayId = 0,
  nowMs = 0
): Stay | undefined =>
  db
    .prepare(
      // A checked-in guest past their end time is still in the room: treat them as there until at least now.
      `select * from stays where room_id = ? and id != ? and status in ('booked','checked_in')
       and start_at < ?
       and (case when status = 'checked_in' then max(end_at, ? + 1) else end_at end) > ? limit 1`
    )
    .get(roomId, excludeStayId, endAt, nowMs, startAt) as Stay | undefined

function assertFree(
  db: Db,
  roomId: number,
  startAt: number,
  endAt: number,
  excludeStayId: number,
  nowMs: number
): void {
  if (findOverlap(db, roomId, startAt, endAt, excludeStayId, nowMs))
    throw new Error('Room is already booked for that time')
}

export function createStay(db: Db, user: User, input: StayInput, nowMs = Date.now()): Stay {
  requireRole(user, 'frontdesk')
  return db.transaction(() => {
    const room = db
      .prepare(
        `select r.active, r.out_of_order, t.rate_3h, t.rate_day, t.rate_extension_hour
         from rooms r join room_types t on t.id = r.room_type_id where r.id = ?`
      )
      .get(input.roomId) as (Rates & { active: number; out_of_order: number }) | undefined
    if (!room || !room.active) throw new Error('Room not found')
    if (room.out_of_order) throw new Error('Room is out of order')
    if (!db.prepare('select 1 from guests where id = ?').get(input.guestId))
      throw new Error('Guest not found')
    const q = quoteStay(room, input.stayType, input.length)
    const endAt = input.startAt + q.durationMs
    assertFree(db, input.roomId, input.startAt, endAt, 0, nowMs)
    const id = db
      .prepare(
        `insert into stays (guest_id, room_id, stay_type, start_at, end_at, base_price, extension_rate, status, notes, created_by, created_at)
         values (?,?,?,?,?,?,?,'booked',?,?,?)`
      )
      .run(
        input.guestId,
        input.roomId,
        input.stayType,
        input.startAt,
        endAt,
        q.basePrice,
        q.extensionRate,
        input.notes ?? null,
        user.id,
        nowMs
      ).lastInsertRowid
    return getStay(db, Number(id))
  })()
}

function transition(
  db: Db,
  stayId: number,
  from: StayStatus,
  sql: string,
  ...args: unknown[]
): Stay {
  if (getStay(db, stayId).status !== from)
    throw new Error('Stay is not in a state that allows this')
  db.prepare(sql).run(...args, stayId)
  return getStay(db, stayId)
}

/** The stay starts when the guest arrives: its start moves to now and it keeps the length that was paid for. */
export function checkIn(db: Db, user: User, stayId: number, nowMs = Date.now()): Stay {
  requireRole(user, 'frontdesk')
  return db.transaction(() => {
    const s = getStay(db, stayId)
    if (s.status !== 'booked') throw new Error('Stay is not in a state that allows this')
    const occupant = db
      .prepare("select 1 from stays where room_id = ? and id != ? and status = 'checked_in'")
      .get(s.room_id, s.id)
    if (occupant) throw new Error('Room is still occupied')
    const endAt = nowMs + (s.end_at - s.start_at)
    assertFree(db, s.room_id, nowMs, endAt, s.id, nowMs)
    db.prepare(
      "update stays set status = 'checked_in', checked_in_at = ?, start_at = ?, end_at = ? where id = ?"
    ).run(nowMs, nowMs, endAt, s.id)
    return getStay(db, s.id)
  })()
}

export function walkIn(
  db: Db,
  user: User,
  input: Omit<StayInput, 'startAt'>,
  nowMs = Date.now()
): Stay {
  return db.transaction(() =>
    checkIn(db, user, createStay(db, user, { ...input, startAt: nowMs }, nowMs).id, nowMs)
  )()
}

/** Cancelling a stay that has money on it is an admin decision (the spec: only admins cancel paid items). */
function requireCancelRights(db: Db, user: User, stayId: number): void {
  requireRole(user, 'frontdesk')
  const money = db
    .prepare(
      `select 1 from payments where stay_id = ? union all
       select 1 from charges where stay_id = ? and voided_at is null limit 1`
    )
    .get(stayId, stayId)
  if (money && user.role !== 'admin')
    throw new Error('Only an admin can cancel a stay that has payments or charges')
}

export function cancelStay(db: Db, user: User, stayId: number): Stay {
  requireCancelRights(db, user, stayId)
  return transition(db, stayId, 'booked', "update stays set status = 'cancelled' where id = ?")
}

export function markNoShow(db: Db, user: User, stayId: number): Stay {
  requireCancelRights(db, user, stayId)
  return transition(db, stayId, 'booked', "update stays set status = 'no_show' where id = ?")
}

export function extendStay(
  db: Db,
  user: User,
  stayId: number,
  hours: number,
  nowMs = Date.now()
): Stay {
  requireRole(user, 'frontdesk')
  if (!Number.isInteger(hours) || hours < 1)
    throw new Error('Extension must be a whole number of hours')
  return db.transaction(() => {
    const s = getStay(db, stayId)
    if (s.status !== 'booked' && s.status !== 'checked_in')
      throw new Error('Stay is not in a state that allows this')
    const endAt = s.end_at + hours * HOUR_MS
    assertFree(db, s.room_id, s.start_at, endAt, s.id, nowMs)
    db.prepare('update stays set end_at = ? where id = ?').run(endAt, s.id)
    db.prepare(
      `insert into charges (stay_id, kind, description, qty, unit_price, amount, created_at, created_by)
       values (?, 'extension', ?, ?, ?, ?, ?, ?)`
    ).run(
      s.id,
      `Extension ${hours}h`,
      hours,
      s.extension_rate,
      hours * s.extension_rate,
      nowMs,
      user.id
    )
    return getStay(db, s.id)
  })()
}

export function quoteForRoom(
  db: Db,
  roomId: number,
  stayType: StayType,
  length: number
): ReturnType<typeof quoteStay> {
  const rates = db
    .prepare(
      'select t.rate_3h, t.rate_day, t.rate_extension_hour from rooms r join room_types t on t.id = r.room_type_id where r.id = ?'
    )
    .get(roomId) as Rates | undefined
  if (!rates) throw new Error('Room not found')
  return quoteStay(rates, stayType, length)
}

export type StayListRow = Stay & {
  room: string
  room_type: string
  guest: string
  phone: string | null
}

/** Stays overlapping [from, to), newest first. */
export const listStays = (
  db: Db,
  f: { from: number; to: number; status?: StayStatus }
): StayListRow[] =>
  db
    .prepare(
      `select s.*, r.number room, t.name room_type, g.full_name guest, g.phone from stays s
       join rooms r on r.id = s.room_id join room_types t on t.id = r.room_type_id join guests g on g.id = s.guest_id
       where s.start_at < ? and s.end_at > ? and (? is null or s.status = ?) order by s.start_at desc limit 500`
    )
    .all(f.to, f.from, f.status ?? null, f.status ?? null) as StayListRow[]
