import type { Db } from '../db/open'
import { requireRole, type User } from './auth'

export type RoomType = {
  id: number
  name: string
  description: string
  capacity: number
  rate_3h: number | null
  rate_day: number | null
  rate_extension_hour: number | null
  active: number
}
export type Room = {
  id: number
  number: string
  room_type_id: number
  type_name: string
  housekeeping: 'clean' | 'dirty'
  out_of_order: number
  active: number
}
export type Addon = { id: number; name: string; price: number; active: number }
export type MenuItem = {
  id: number
  name: string
  category: string
  price: number
  available: number
}

const money = (v: unknown, nullable: boolean): number | null => {
  if (v === null && nullable) return null
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw new Error('Invalid rate')
  return v
}
const flag = (v: unknown): number => (v ? 1 : 0)

export const listRoomTypes = (db: Db): RoomType[] =>
  db.prepare('select * from room_types order by id').all() as RoomType[]

export function updateRoomType(
  db: Db,
  user: User,
  id: number,
  patch: Partial<Omit<RoomType, 'id'>>
): void {
  requireRole(user, 'admin')
  const cur = db.prepare('select * from room_types where id = ?').get(id) as RoomType | undefined
  if (!cur) throw new Error('Room type not found')
  const t = { ...cur, ...patch }
  if (!String(t.name).trim()) throw new Error('Name is required')
  db.prepare(
    'update room_types set name=?, description=?, capacity=?, rate_3h=?, rate_day=?, rate_extension_hour=?, active=? where id=?'
  ).run(
    String(t.name).trim(),
    String(t.description ?? ''),
    Math.max(1, Math.trunc(Number(t.capacity) || 1)),
    money(t.rate_3h, true),
    money(t.rate_day, true),
    money(t.rate_extension_hour, true),
    flag(t.active),
    id
  )
}

export const listRooms = (db: Db): Room[] =>
  db
    .prepare(
      'select r.*, t.name type_name from rooms r join room_types t on t.id = r.room_type_id order by cast(r.number as integer), r.number'
    )
    .all() as Room[]

export function updateRoom(
  db: Db,
  user: User,
  id: number,
  patch: Partial<Pick<Room, 'number' | 'room_type_id' | 'out_of_order' | 'active'>>
): void {
  requireRole(user, 'admin')
  const cur = db.prepare('select * from rooms where id = ?').get(id) as Room | undefined
  if (!cur) throw new Error('Room not found')
  const r = { ...cur, ...patch }
  db.prepare('update rooms set number=?, room_type_id=?, out_of_order=?, active=? where id=?').run(
    String(r.number).trim(),
    r.room_type_id,
    flag(r.out_of_order),
    flag(r.active),
    id
  )
}

export function addRoom(db: Db, user: User, number: string, roomTypeId: number): number {
  requireRole(user, 'admin')
  if (!number.trim()) throw new Error('Room number is required')
  return Number(
    db
      .prepare('insert into rooms (number, room_type_id) values (?,?)')
      .run(number.trim(), roomTypeId).lastInsertRowid
  )
}

export const listAddons = (db: Db): Addon[] =>
  db.prepare('select * from addons order by name').all() as Addon[]

export function upsertAddon(
  db: Db,
  user: User,
  a: { id?: number; name: string; price: number; active?: boolean }
): number {
  requireRole(user, 'admin')
  if (!a.name?.trim()) throw new Error('Name is required')
  const vals = [a.name.trim(), money(a.price, false), flag(a.active ?? true)]
  if (a.id) {
    db.prepare('update addons set name=?, price=?, active=? where id=?').run(...vals, a.id)
    return a.id
  }
  return Number(
    db.prepare('insert into addons (name, price, active) values (?,?,?)').run(...vals)
      .lastInsertRowid
  )
}

export const listMenu = (db: Db): MenuItem[] =>
  db.prepare('select * from menu_items order by category, name').all() as MenuItem[]

export function upsertMenuItem(
  db: Db,
  user: User,
  m: { id?: number; name: string; category?: string; price: number; available?: boolean }
): number {
  requireRole(user, 'admin')
  if (!m.name?.trim()) throw new Error('Name is required')
  const vals = [
    m.name.trim(),
    (m.category ?? '').trim(),
    money(m.price, false),
    flag(m.available ?? true)
  ]
  if (m.id) {
    db.prepare('update menu_items set name=?, category=?, price=?, available=? where id=?').run(
      ...vals,
      m.id
    )
    return m.id
  }
  return Number(
    db
      .prepare('insert into menu_items (name, category, price, available) values (?,?,?,?)')
      .run(...vals).lastInsertRowid
  )
}

export const getSettings = (db: Db): Record<string, string> =>
  Object.fromEntries(
    (db.prepare('select key, value from settings').all() as { key: string; value: string }[]).map(
      (r) => [r.key, r.value]
    )
  )

/** Settings for the screens: the email password never leaves the main process, only whether it is set. */
export function publicSettings(db: Db): Record<string, string> {
  const { smtp_pass, ...rest } = getSettings(db)
  return { ...rest, smtp_pass_set: smtp_pass ? '1' : '' }
}

export function setSetting(db: Db, user: User, key: string, value: string): void {
  requireRole(user, 'admin')
  db.prepare(
    'insert into settings (key, value) values (?,?) on conflict(key) do update set value = excluded.value'
  ).run(key, value)
}
