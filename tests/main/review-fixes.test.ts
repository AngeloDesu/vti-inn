import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { addPayment, getBill, removeCharge } from '../../src/main/domain/billing'
import { revenue, topMenuItems } from '../../src/main/domain/reports'
import { upsertMenuItem } from '../../src/main/domain/catalog'
import { addFoodOrder } from '../../src/main/domain/billing'
import {
  cancelStay,
  checkIn,
  createStay,
  extendStay,
  getStay,
  markNoShow,
  walkIn
} from '../../src/main/domain/stays'
import { openDb } from '../../src/main/db/open'
import { registerHandlers } from '../../src/main/ipc'
import { H, T0, setup } from '../helpers'

describe('review fixes', () => {
  test('I-1: an overdue guest still blocks the room for new walk-ins and bookings', () => {
    const { db, desk, guestId, room } = setup()
    walkIn(db, desk, { guestId, roomId: room('3'), stayType: 'short', length: 3 }, T0)
    const later = T0 + 4 * H // guest was due out at T0+3h and has not left
    expect(() =>
      walkIn(db, desk, { guestId, roomId: room('3'), stayType: 'short', length: 3 }, later)
    ).toThrow('Room is already booked for that time')
  })

  test('I-1: cannot check in a booking while another guest is still checked in', () => {
    const { db, desk, guestId, room } = setup()
    walkIn(db, desk, { guestId, roomId: room('3'), stayType: 'short', length: 3 }, T0)
    const b = createStay(
      db,
      desk,
      { guestId, roomId: room('3'), stayType: 'short', startAt: T0 + 3 * H, length: 3 },
      T0
    )
    expect(() => checkIn(db, desk, b.id, T0 + 4 * H)).toThrow('Room is still occupied')
  })

  test('I-2: late arrival — stay restarts at check-in, keeping its length', () => {
    const { db, desk, guestId, room } = setup()
    const b = createStay(
      db,
      desk,
      { guestId, roomId: room('2'), stayType: 'short', startAt: T0, length: 3 },
      T0
    )
    const s = checkIn(db, desk, b.id, T0 + 2 * H)
    expect(s.start_at).toBe(T0 + 2 * H)
    expect(s.end_at).toBe(T0 + 5 * H)
  })

  test('I-2: early arrival — stay restarts at check-in; refused if it would clash', () => {
    const { db, desk, guestId, room } = setup()
    const b = createStay(
      db,
      desk,
      { guestId, roomId: room('2'), stayType: 'short', startAt: T0, length: 3 },
      T0 - 5 * H
    )
    expect(checkIn(db, desk, b.id, T0 - 2 * H)).toMatchObject({
      start_at: T0 - 2 * H,
      end_at: T0 + H
    })
    const { db: db2, desk: d2, guestId: g2, room: r2 } = setup()
    const late = createStay(
      db2,
      d2,
      { guestId: g2, roomId: r2('2'), stayType: 'short', startAt: T0, length: 3 },
      T0 - 9 * H
    )
    createStay(
      db2,
      d2,
      { guestId: g2, roomId: r2('2'), stayType: 'short', startAt: T0 + 3 * H, length: 3 },
      T0 - 9 * H
    )
    expect(() => checkIn(db2, d2, late.id, T0 + H)).toThrow('Room is already booked for that time')
    expect(getStay(db2, late.id).status).toBe('booked')
  })

  test('I-4: removing an extension charge takes the hours back off the stay', () => {
    const { db, admin, desk, guestId, room } = setup()
    const s = walkIn(db, desk, { guestId, roomId: room('2'), stayType: 'short', length: 3 }, T0)
    extendStay(db, desk, s.id, 2, T0)
    const chargeId = (
      db.prepare("select id from charges where kind = 'extension'").get() as { id: number }
    ).id
    removeCharge(db, admin, chargeId, T0)
    expect(getStay(db, s.id).end_at).toBe(T0 + 3 * H)
    expect(() => removeCharge(db, admin, chargeId, T0)).toThrow('Charge not found')
  })

  test('I-5: bookings that have not arrived are not revenue; food follows the same rule', () => {
    const { db, admin, desk, guestId, room } = setup()
    const day = new Date(2026, 0, 10).getTime()
    createStay(
      db,
      desk,
      { guestId, roomId: room('2'), stayType: 'short', startAt: T0, length: 3 },
      T0
    )
    const item = upsertMenuItem(db, admin, { name: 'Tapsilog', price: 12000 })
    const c = createStay(
      db,
      desk,
      { guestId, roomId: room('3'), stayType: 'short', startAt: T0, length: 3 },
      T0
    )
    addFoodOrder(db, desk, c.id, [{ menuItemId: item, qty: 1 }], T0)
    cancelStay(db, admin, c.id)
    expect(revenue(db, day, day + 24 * H, 'day')).toEqual([])
    expect(topMenuItems(db, day, day + 24 * H, 5)).toEqual([])
  })

  test('I-6: front desk cannot cancel or no-show a stay with payments; admin can', () => {
    const { db, admin, desk, guestId, room } = setup()
    const b = createStay(
      db,
      desk,
      { guestId, roomId: room('2'), stayType: 'day', startAt: T0, length: 1 },
      T0
    )
    addPayment(db, desk, b.id, 90000, 'Cash', undefined, T0)
    expect(() => cancelStay(db, desk, b.id)).toThrow(
      'Only an admin can cancel a stay that has payments or charges'
    )
    expect(() => markNoShow(db, desk, b.id)).toThrow(
      'Only an admin can cancel a stay that has payments or charges'
    )
    expect(cancelStay(db, admin, b.id).status).toBe('cancelled')
  })

  test('M-1: day-stay label ignores extension hours', () => {
    const { db, desk, guestId, room } = setup()
    const s = walkIn(db, desk, { guestId, roomId: room('1'), stayType: 'day', length: 1 }, T0)
    extendStay(db, desk, s.id, 2, T0)
    expect(getBill(db, s.id, T0).lines[0].description).toBe('Room — 1 day(s)')
  })

  test('I-3: restoring a wrong file reports the error and does not restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'inn-ipc-'))
    writeFileSync(join(dir, 'notes.db'), 'not a database')
    const handlers = new Map<
      string,
      (e: unknown, ...a: unknown[]) => Promise<{ ok: boolean; error?: string }>
    >()
    const db = openDb(join(dir, 'inn.db'))
    let restarted = 0
    registerHandlers({ handle: (ch: string, fn: never) => handlers.set(ch, fn) } as never, db, {
      now: () => T0,
      backupDir: join(dir, 'backups'),
      dbFile: join(dir, 'inn.db'),
      pickSavePath: async () => null,
      pickOpenPath: async () => join(dir, 'notes.db'),
      restart: () => void restarted++
    })
    await handlers.get('auth:createFirstAdmin')!({}, 'owner', 'password1')
    expect(await handlers.get('backup:restore')!({})).toEqual({
      ok: false,
      error: 'Not an inn database'
    })
    expect(restarted).toBe(0)
    expect(db.open).toBe(true)
  })
})
