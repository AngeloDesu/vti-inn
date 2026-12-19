import { describe, expect, test } from 'vitest'
import { guestHistory, searchGuests, upsertGuest } from '../../src/main/domain/guests'
import {
  cancelStay,
  checkIn,
  createStay,
  extendStay,
  getStay,
  walkIn
} from '../../src/main/domain/stays'
import { H, T0, setup } from '../helpers'

describe('guests', () => {
  test('upsert, search and history', () => {
    const { db, desk, guestId, room } = setup()
    upsertGuest(db, { id: guestId, full_name: 'Juan D. Cruz' })
    expect(searchGuests(db, 'cruz').map((g) => g.full_name)).toEqual(['Juan D. Cruz'])
    createStay(db, desk, { guestId, roomId: room('2'), stayType: 'short', startAt: T0, length: 3 })
    expect(guestHistory(db, guestId)).toMatchObject([{ room: '2' }])
  })
})

describe('stays', () => {
  test('back-to-back booking is allowed', () => {
    const { db, desk, guestId, room } = setup()
    createStay(db, desk, {
      guestId,
      roomId: room('2'),
      stayType: 'short',
      startAt: T0 - 3 * H,
      length: 3
    })
    const b = createStay(db, desk, {
      guestId,
      roomId: room('2'),
      stayType: 'short',
      startAt: T0,
      length: 3
    })
    expect(b.status).toBe('booked')
    expect(b.end_at).toBe(T0 + 3 * H)
    expect(b.base_price).toBe(25000)
  })

  test('overlapping booking throws', () => {
    const { db, desk, guestId, room } = setup()
    createStay(db, desk, { guestId, roomId: room('2'), stayType: 'day', startAt: T0, length: 1 })
    expect(() =>
      createStay(db, desk, {
        guestId,
        roomId: room('2'),
        stayType: 'short',
        startAt: T0 + 5 * H,
        length: 3
      })
    ).toThrow('Room is already booked for that time')
  })

  test('short stay across midnight blocks a 01:00 booking next day', () => {
    const { db, desk, guestId, room } = setup()
    const elevenPm = new Date(2026, 0, 10, 23, 0).getTime()
    const oneAm = new Date(2026, 0, 11, 1, 0).getTime()
    createStay(db, desk, {
      guestId,
      roomId: room('3'),
      stayType: 'short',
      startAt: elevenPm,
      length: 3
    })
    expect(() =>
      createStay(db, desk, {
        guestId,
        roomId: room('3'),
        stayType: 'short',
        startAt: oneAm,
        length: 3
      })
    ).toThrow('Room is already booked for that time')
  })

  test('extension into the next booking throws and leaves end unchanged', () => {
    const { db, desk, guestId, room } = setup()
    const a = createStay(db, desk, {
      guestId,
      roomId: room('2'),
      stayType: 'short',
      startAt: T0,
      length: 3
    })
    createStay(db, desk, {
      guestId,
      roomId: room('2'),
      stayType: 'short',
      startAt: T0 + 4 * H,
      length: 3
    })
    expect(() => extendStay(db, desk, a.id, 2, T0)).toThrow('Room is already booked for that time')
    expect(getStay(db, a.id).end_at).toBe(T0 + 3 * H)
    expect(db.prepare('select count(*) c from charges').get()).toEqual({ c: 0 })
  })

  test('group room without rates cannot be booked', () => {
    const { db, desk, guestId, room } = setup()
    db.prepare("update room_types set rate_day = null where name = '20 pax'").run()
    expect(() =>
      createStay(db, desk, { guestId, roomId: room('26'), stayType: 'day', startAt: T0, length: 1 })
    ).toThrow('Rate not set for this room type')
  })

  test('out of order room cannot be booked', () => {
    const { db, desk, guestId, room } = setup()
    db.prepare('update rooms set out_of_order = 1 where id = ?').run(room('2'))
    expect(() =>
      createStay(db, desk, {
        guestId,
        roomId: room('2'),
        stayType: 'short',
        startAt: T0,
        length: 3
      })
    ).toThrow('Room is out of order')
  })

  test('cancelled stay no longer blocks the room', () => {
    const { db, desk, guestId, room } = setup()
    const a = createStay(db, desk, {
      guestId,
      roomId: room('2'),
      stayType: 'short',
      startAt: T0,
      length: 3
    })
    cancelStay(db, desk, a.id)
    expect(getStay(db, a.id).status).toBe('cancelled')
    expect(() =>
      createStay(db, desk, {
        guestId,
        roomId: room('2'),
        stayType: 'short',
        startAt: T0,
        length: 3
      })
    ).not.toThrow()
  })

  test('only booked stays can be checked in or cancelled', () => {
    const { db, desk, guestId, room } = setup()
    const a = createStay(db, desk, {
      guestId,
      roomId: room('2'),
      stayType: 'short',
      startAt: T0,
      length: 3
    })
    checkIn(db, desk, a.id, T0)
    expect(() => checkIn(db, desk, a.id, T0)).toThrow('Stay is not in a state that allows this')
    expect(() => cancelStay(db, desk, a.id)).toThrow('Stay is not in a state that allows this')
  })

  test('walk-in is checked in; extension adds time and a charge', () => {
    const { db, desk, guestId, room } = setup()
    const s = walkIn(db, desk, { guestId, roomId: room('2'), stayType: 'short', length: 3 }, T0)
    expect(s.status).toBe('checked_in')
    expect(s.checked_in_at).toBe(T0)
    const e = extendStay(db, desk, s.id, 2, T0 + H)
    expect(e.end_at).toBe(T0 + 5 * H)
    expect(db.prepare('select kind, qty, unit_price, amount from charges').get()).toEqual({
      kind: 'extension',
      qty: 2,
      unit_price: 10000,
      amount: 20000
    })
  })

  test('extension hours must be a positive whole number', () => {
    const { db, desk, guestId, room } = setup()
    const s = walkIn(db, desk, { guestId, roomId: room('2'), stayType: 'short', length: 3 }, T0)
    expect(() => extendStay(db, desk, s.id, 0, T0)).toThrow(
      'Extension must be a whole number of hours'
    )
  })
})

describe('quote and list', () => {
  test('quoteForRoom uses the room type rates', async () => {
    const { quoteForRoom } = await import('../../src/main/domain/stays')
    const { db, room } = setup()
    expect(quoteForRoom(db, room('10'), 'day', 1).basePrice).toBe(130000)
    db.prepare("update room_types set rate_3h = null where name = '6 pax'").run()
    expect(() => quoteForRoom(db, room('5'), 'short', 3)).toThrow('Rate not set for this room type')
  })

  test('listStays returns stays overlapping a range with room and guest', async () => {
    const { listStays } = await import('../../src/main/domain/stays')
    const { db, desk, guestId, room } = setup()
    createStay(db, desk, { guestId, roomId: room('2'), stayType: 'short', startAt: T0, length: 3 })
    createStay(db, desk, {
      guestId,
      roomId: room('3'),
      stayType: 'short',
      startAt: T0 + 48 * H,
      length: 3
    })
    const rows = listStays(db, { from: T0 - H, to: T0 + 24 * H })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ room: '2', guest: 'Juan Dela Cruz', status: 'booked' })
    expect(listStays(db, { from: T0 - H, to: T0 + 72 * H, status: 'cancelled' })).toHaveLength(0)
  })
})
