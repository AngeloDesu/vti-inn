import { describe, expect, test } from 'vitest'
import { openDb } from '../../src/main/db/open'
import {
  createUser,
  login,
  needsFirstAdmin,
  requireRole,
  setUserActive
} from '../../src/main/domain/auth'

describe('auth', () => {
  test('first admin needed only on an empty db', () => {
    const db = openDb(':memory:')
    expect(needsFirstAdmin(db)).toBe(true)
    createUser(db, 'owner', 'secret123', 'admin')
    expect(needsFirstAdmin(db)).toBe(false)
  })

  test('correct login returns the user', () => {
    const db = openDb(':memory:')
    const u = createUser(db, 'ana', 'password1', 'frontdesk')
    expect(login(db, 'ana', 'password1')).toEqual(u)
    expect(u.role).toBe('frontdesk')
  })

  test('wrong password returns null', () => {
    const db = openDb(':memory:')
    createUser(db, 'ana', 'password1', 'frontdesk')
    expect(login(db, 'ana', 'password2')).toBeNull()
    expect(login(db, 'nobody', 'password1')).toBeNull()
  })

  test('deactivated user cannot log in', () => {
    const db = openDb(':memory:')
    const u = createUser(db, 'ana', 'password1', 'frontdesk')
    setUserActive(db, u.id, false)
    expect(login(db, 'ana', 'password1')).toBeNull()
  })

  test('short password throws', () => {
    expect(() => createUser(openDb(':memory:'), 'ana', 'short', 'frontdesk')).toThrow('at least 8')
  })

  test('duplicate username throws', () => {
    const db = openDb(':memory:')
    createUser(db, 'ana', 'password1', 'frontdesk')
    expect(() => createUser(db, 'ANA', 'password1', 'frontdesk')).toThrow('Username already taken')
  })

  test('requireRole', () => {
    const fd = { id: 1, username: 'a', role: 'frontdesk' as const }
    const admin = { id: 2, username: 'b', role: 'admin' as const }
    expect(() => requireRole(fd, 'admin')).toThrow('Not allowed')
    expect(() => requireRole(null, 'frontdesk')).toThrow('Not allowed')
    expect(() => requireRole(admin, 'frontdesk')).not.toThrow()
    expect(() => requireRole(fd, 'frontdesk')).not.toThrow()
  })
})
