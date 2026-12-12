import { openDb, type Db } from '../src/main/db/open'
import { createUser, type User } from '../src/main/domain/auth'
import { upsertGuest } from '../src/main/domain/guests'

export const H = 3_600_000
/** 2026-01-10 14:00 local time */
export const T0 = new Date(2026, 0, 10, 14, 0, 0).getTime()

export function setup(): {
  db: Db
  admin: User
  desk: User
  guestId: number
  room: (n: string) => number
} {
  const db = openDb(':memory:')
  const admin = createUser(db, 'admin', 'password1', 'admin')
  const desk = createUser(db, 'desk', 'password1', 'frontdesk')
  const guestId = upsertGuest(db, { full_name: 'Juan Dela Cruz', phone: '0917' })
  const room = (n: string): number =>
    (db.prepare('select id from rooms where number = ?').get(n) as { id: number }).id
  return { db, admin, desk, guestId, room }
}
