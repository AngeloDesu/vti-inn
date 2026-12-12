import { describe, expect, test } from 'vitest'
import { addAddon, addFoodOrder, addPayment } from '../../src/main/domain/billing'
import { listAddons, upsertMenuItem } from '../../src/main/domain/catalog'
import {
  arrivalsDepartures,
  occupancy,
  paymentsSummary,
  revenue,
  toCsv,
  topMenuItems
} from '../../src/main/domain/reports'
import { cancelStay, createStay, extendStay, walkIn } from '../../src/main/domain/stays'
import { H, T0, setup } from '../helpers'

const DAY = new Date(2026, 0, 10).getTime()

describe('reports', () => {
  test('revenue split for one day', () => {
    const { db, admin, desk, guestId, room } = setup()
    const s = walkIn(db, desk, { guestId, roomId: room('2'), stayType: 'short', length: 3 }, T0)
    extendStay(db, desk, s.id, 1, T0 + H)
    addAddon(db, desk, s.id, listAddons(db)[0].id, 1, T0 + H)
    const item = upsertMenuItem(db, admin, { name: 'Tapsilog', price: 12000 })
    addFoodOrder(db, desk, s.id, [{ menuItemId: item, qty: 2 }], T0 + H)
    const c = createStay(db, desk, {
      guestId,
      roomId: room('3'),
      stayType: 'short',
      startAt: T0,
      length: 3
    })
    cancelStay(db, desk, c.id)
    expect(revenue(db, DAY, DAY + 24 * H, 'day')).toEqual([
      {
        period: '2026-01-10',
        rooms: 25000,
        extensions: 10000,
        addons: 10000,
        food: 24000,
        total: 69000
      }
    ])
    expect(topMenuItems(db, DAY, DAY + 24 * H, 5)).toEqual([
      { item: 'Tapsilog', qty: 2, amount: 24000 }
    ])
  })

  test('occupancy: one of two rooms full for half the range = 0.25', () => {
    const { db, desk, guestId, room } = setup()
    db.prepare("update rooms set active = 0 where number not in ('2','3')").run()
    walkIn(db, desk, { guestId, roomId: room('2'), stayType: 'short', length: 3 }, T0)
    expect(occupancy(db, T0, T0 + 6 * H)).toBeCloseTo(0.25)
  })

  test('arrivals and departures for a day', () => {
    const { db, desk, guestId, room } = setup()
    walkIn(db, desk, { guestId, roomId: room('2'), stayType: 'day', length: 1 }, T0)
    const r = arrivalsDepartures(db, DAY)
    expect(r.arrivals.map((x) => x.room)).toEqual(['2'])
    expect(r.departures).toEqual([])
    expect(arrivalsDepartures(db, DAY + 24 * H).departures.map((x) => x.room)).toEqual(['2'])
  })

  test('payments by method', () => {
    const { db, desk, guestId, room } = setup()
    const s = walkIn(db, desk, { guestId, roomId: room('2'), stayType: 'short', length: 3 }, T0)
    addPayment(db, desk, s.id, 10000, 'Cash', undefined, T0)
    addPayment(db, desk, s.id, 15000, 'GCash', undefined, T0)
    addPayment(db, desk, s.id, 5000, 'Cash', undefined, T0)
    expect(paymentsSummary(db, DAY, DAY + 24 * H)).toEqual([
      { method: 'Cash', count: 2, amount: 15000 },
      { method: 'GCash', count: 1, amount: 15000 }
    ])
  })

  test('toCsv quotes special characters', () => {
    expect(toCsv([{ a: 'x,y', b: 1 }])).toBe('a,b\n"x,y",1')
    expect(toCsv([{ a: 'say "hi"' }])).toBe('a\n"say ""hi"""')
    expect(toCsv([])).toBe('')
  })
})
