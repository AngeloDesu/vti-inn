import type { Db } from '../db/open'
import type { Stay } from './stays'

export type Guest = {
  id: number
  full_name: string
  phone: string | null
  id_type: string | null
  id_number: string | null
  notes: string | null
  created_at: number
}
export type GuestInput = {
  id?: number
  full_name: string
  phone?: string
  id_type?: string
  id_number?: string
  notes?: string
}

export function upsertGuest(db: Db, g: GuestInput, nowMs = Date.now()): number {
  const name = g.full_name?.trim()
  if (!name) throw new Error('Guest name is required')
  const vals = [name, g.phone ?? null, g.id_type ?? null, g.id_number ?? null, g.notes ?? null]
  if (g.id) {
    db.prepare(
      'update guests set full_name=?, phone=?, id_type=?, id_number=?, notes=? where id=?'
    ).run(...vals, g.id)
    return g.id
  }
  return Number(
    db
      .prepare(
        'insert into guests (full_name, phone, id_type, id_number, notes, created_at) values (?,?,?,?,?,?)'
      )
      .run(...vals, nowMs).lastInsertRowid
  )
}

export const searchGuests = (db: Db, q: string): Guest[] =>
  db
    .prepare(
      'select * from guests where full_name like ? or phone like ? order by full_name limit 50'
    )
    .all(`%${q}%`, `%${q}%`) as Guest[]

export const guestHistory = (db: Db, guestId: number): (Stay & { room: string })[] =>
  db
    .prepare(
      'select s.*, r.number room from stays s join rooms r on r.id = s.room_id where s.guest_id = ? order by s.start_at desc'
    )
    .all(guestId) as (Stay & { room: string })[]
