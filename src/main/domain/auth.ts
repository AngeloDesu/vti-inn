import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { Db } from '../db/open'

export type Role = 'admin' | 'frontdesk'
export type User = { id: number; username: string; role: Role }

const hash = (password: string, salt = randomBytes(16)): string =>
  `${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`

function verify(password: string, stored: string): boolean {
  const [salt, expected] = stored.split(':')
  const actual = scryptSync(password, Buffer.from(salt, 'hex'), 64)
  return timingSafeEqual(actual, Buffer.from(expected, 'hex'))
}

export const needsFirstAdmin = (db: Db): boolean =>
  !db.prepare("select 1 from users where role = 'admin' and active = 1").get()

export function createUser(db: Db, username: string, password: string, role: Role): User {
  const name = username.trim()
  if (!name) throw new Error('Username is required')
  if (password.length < 8) throw new Error('Password must be at least 8 characters')
  if (db.prepare('select 1 from users where username = ?').get(name))
    throw new Error('Username already taken')
  const id = Number(
    db
      .prepare('insert into users (username, password_hash, role) values (?,?,?)')
      .run(name, hash(password), role).lastInsertRowid
  )
  return { id, username: name, role }
}

export function login(db: Db, username: string, password: string): User | null {
  const row = db
    .prepare(
      'select id, username, role, password_hash from users where username = ? and active = 1'
    )
    .get(username.trim()) as (User & { password_hash: string }) | undefined
  if (!row || !verify(password, row.password_hash)) return null
  return { id: row.id, username: row.username, role: row.role }
}

export function setUserActive(db: Db, id: number, active: boolean): void {
  db.prepare('update users set active = ? where id = ?').run(active ? 1 : 0, id)
}

export function setPassword(db: Db, id: number, password: string): void {
  if (password.length < 8) throw new Error('Password must be at least 8 characters')
  db.prepare('update users set password_hash = ? where id = ?').run(hash(password), id)
}

export const listUsers = (db: Db): (User & { active: number })[] =>
  db.prepare('select id, username, role, active from users order by username').all() as (User & {
    active: number
  })[]

export function requireRole(user: User | null, role: Role): asserts user is User {
  if (!user || (role === 'admin' && user.role !== 'admin')) throw new Error('Not allowed')
}
