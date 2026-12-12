import { describe, expect, test } from 'vitest'
import {
  addAddon,
  addFoodOrder,
  addPayment,
  checkOut,
  getBill,
  removeCharge
} from '../../src/main/domain/billing'
import { listAddons, updateRoomType, upsertMenuItem } from '../../src/main/domain/catalog'
import { createStay, walkIn } from '../../src/main/domain/stays'
import { H, T0, setup } from '../helpers'

const blanketId = (db: ReturnType<typeof setup>['db']): number =>
  listAddons(db).find((a) => a.name === 'Blanket (short stay)')!.id

describe('bill', () => {
  test('day stay in Double: total and inclusions', () => {
    const { db, desk, guestId, room } = setup()
    const s = walkIn(db, desk, { guestId, roomId: room('1'), stayType: 'day', length: 1 }, T0)
    const b = getBill(db, s.id, T0)
    expect(b.total).toBe(90000)
    expect(b.balance).toBe(90000)
    expect(b.inclusions).toContain('toothbrush')
    expect(b.lines[0]).toMatchObject({ kind: 'stay', amount: 90000 })
    expect(b).toMatchObject({ room: '1', roomType: 'Standard Double', guestName: 'Juan Dela Cruz' })
  })

  test('short stay plus blanket add-on, no inclusions', () => {
    const { db, desk, guestId, room } = setup()
    const s = walkIn(db, desk, { guestId, roomId: room('2'), stayType: 'short', length: 3 }, T0)
    addAddon(db, desk, s.id, blanketId(db), 1, T0)
    const b = getBill(db, s.id, T0)
    expect(b.total).toBe(35000)
    expect(b.inclusions).toBeNull()
  })

  test('food order line', () => {
    const { db, admin, desk, guestId, room } = setup()
    const itemId = upsertMenuItem(db, admin, {
      name: 'Tapsilog',
      category: 'Breakfast',
      price: 12000
    })
    const s = walkIn(db, desk, { guestId, roomId: room('2'), stayType: 'short', length: 3 }, T0)
    addFoodOrder(db, desk, s.id, [{ menuItemId: itemId, qty: 2 }], T0)
    expect(getBill(db, s.id, T0).lines[1]).toMatchObject({
      kind: 'food',
      description: 'Tapsilog',
      qty: 2,
      unitPrice: 12000,
      amount: 24000
    })
  })

  test('unavailable food item throws', () => {
    const { db, admin, desk, guestId, room } = setup()
    const itemId = upsertMenuItem(db, admin, { name: 'Pancake', price: 8000, available: false })
    const s = walkIn(db, desk, { guestId, roomId: room('2'), stayType: 'short', length: 3 }, T0)
    expect(() => addFoodOrder(db, desk, s.id, [{ menuItemId: itemId, qty: 1 }], T0)).toThrow(
      'Item not available'
    )
  })

  test('payments reduce the balance', () => {
    const { db, desk, guestId, room } = setup()
    const s = walkIn(db, desk, { guestId, roomId: room('2'), stayType: 'short', length: 3 }, T0)
    addPayment(db, desk, s.id, 10000, 'GCash', 'ref1', T0)
    expect(getBill(db, s.id, T0)).toMatchObject({ paid: 10000, balance: 15000 })
    expect(() => addPayment(db, desk, s.id, 1000, 'Bitcoin' as never, undefined, T0)).toThrow(
      'Unknown payment method'
    )
  })
})

describe('checkout', () => {
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
  const stay = () => {
    const ctx = setup()
    const s = walkIn(
      ctx.db,
      ctx.desk,
      { guestId: ctx.guestId, roomId: ctx.room('2'), stayType: 'short', length: 3 },
      T0
    )
    return { ...ctx, s, end: T0 + 3 * H }
  }

  test('on time: no overstay', () => {
    const { db, desk, s, end } = stay()
    expect(getBill(db, s.id, end).overstayAmount).toBe(0)
    addPayment(db, desk, s.id, 25000, 'Cash', undefined, end)
    checkOut(db, desk, s.id, end)
    expect(db.prepare("select count(*) c from charges where kind = 'overstay'").get()).toEqual({
      c: 0
    })
  })

  test('1 minute late charges 1 hour; 61 minutes charges 2', () => {
    const { db, desk, s, end } = stay()
    expect(getBill(db, s.id, end + 60_000)).toMatchObject({
      overstayHours: 1,
      overstayAmount: 10000,
      total: 35000
    })
    expect(getBill(db, s.id, end + 61 * 60_000).overstayAmount).toBe(20000)
    addPayment(db, desk, s.id, 35000, 'Cash', undefined, end)
    checkOut(db, desk, s.id, end + 60_000)
    expect(db.prepare("select amount from charges where kind = 'overstay'").get()).toEqual({
      amount: 10000
    })
    expect(getBill(db, s.id, end + 10 * H)).toMatchObject({
      total: 35000,
      balance: 0,
      overstayAmount: 0
    })
  })

  test('waived overstay adds no charge', () => {
    const { db, desk, s, end } = stay()
    addPayment(db, desk, s.id, 25000, 'Cash', undefined, end)
    checkOut(db, desk, s.id, end + 30 * 60_000, { waiveOverstay: true })
    expect(db.prepare("select count(*) c from charges where kind = 'overstay'").get()).toEqual({
      c: 0
    })
  })

  test('balance blocks front desk; admin can override', () => {
    const { db, admin, desk, s, end } = stay()
    expect(() => checkOut(db, desk, s.id, end + 60_000)).toThrow(
      'Balance must be paid before checkout'
    )
    expect(db.prepare("select count(*) c from charges where kind = 'overstay'").get()).toEqual({
      c: 0
    })
    expect(() => checkOut(db, desk, s.id, end, { overrideBalance: true })).toThrow('Not allowed')
    checkOut(db, admin, s.id, end, { overrideBalance: true })
    expect(db.prepare('select status from stays where id = ?').get(s.id)).toEqual({
      status: 'checked_out'
    })
  })

  test('room becomes dirty after checkout', () => {
    const { db, desk, s, end, room } = stay()
    addPayment(db, desk, s.id, 25000, 'Cash', undefined, end)
    checkOut(db, desk, s.id, end)
    expect(db.prepare('select housekeeping from rooms where id = ?').get(room('2'))).toEqual({
      housekeeping: 'dirty'
    })
  })

  test('only checked-in stays can be checked out', () => {
    const { db, desk, guestId, room } = setup()
    const s = createStay(db, desk, {
      guestId,
      roomId: room('3'),
      stayType: 'short',
      startAt: T0,
      length: 3
    })
    expect(() => checkOut(db, desk, s.id, T0)).toThrow('Stay is not in a state that allows this')
  })
})

describe('admin-only catalog and charges', () => {
  test('front desk cannot change rates; admin can, making group rooms bookable', () => {
    const { db, admin, desk, guestId, room } = setup()
    const typeId = (
      db.prepare("select id from room_types where name = '4 pax'").get() as { id: number }
    ).id
    expect(() => updateRoomType(db, desk, typeId, { rate_3h: 50000 })).toThrow('Not allowed')
    updateRoomType(db, admin, typeId, {
      rate_3h: 50000,
      rate_day: 200000,
      rate_extension_hour: 15000
    })
    expect(() =>
      walkIn(db, desk, { guestId, roomId: room('11'), stayType: 'day', length: 1 }, T0)
    ).not.toThrow()
  })

  test('rates must be whole non-negative centavos', () => {
    const { db, admin } = setup()
    expect(() => updateRoomType(db, admin, 1, { rate_3h: -1 })).toThrow('Invalid rate')
  })

  test('removing a charge is admin only', () => {
    const { db, admin, desk, guestId, room } = setup()
    const s = walkIn(db, desk, { guestId, roomId: room('2'), stayType: 'short', length: 3 }, T0)
    const chargeId = addAddon(db, desk, s.id, blanketId(db), 1, T0)
    expect(() => removeCharge(db, desk, chargeId)).toThrow('Not allowed')
    removeCharge(db, admin, chargeId)
    expect(getBill(db, s.id, T0).total).toBe(25000)
  })
})
