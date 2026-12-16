import { describe, expect, test } from 'vitest'
import { addPayment } from '../../src/main/domain/billing'
import {
  listRemittances,
  remit,
  remittanceDetail,
  remittanceDraft
} from '../../src/main/domain/remittance'
import { walkIn } from '../../src/main/domain/stays'
import { H, T0, setup } from '../helpers'

function withStay(): ReturnType<typeof setup> & { stayId: number } {
  const ctx = setup()
  const s = walkIn(
    ctx.db,
    ctx.desk,
    { guestId: ctx.guestId, roomId: ctx.room('2'), stayType: 'short', length: 3 },
    T0
  )
  return { ...ctx, stayId: s.id }
}

describe('remittance', () => {
  test('totals every payment since the start, by method; only cash is expected in hand', () => {
    const ctx = withStay()
    addPayment(ctx.db, ctx.desk, ctx.stayId, 25000, 'Cash', undefined, T0)
    addPayment(ctx.db, ctx.desk, ctx.stayId, 10000, 'GCash', 'ref1', T0 + H)
    addPayment(ctx.db, ctx.desk, ctx.stayId, 5000, 'Cash', undefined, T0 + 2 * H)

    const d = remittanceDraft(ctx.db, T0 + 8 * H)
    expect(d.periodEnd).toBe(T0 + 8 * H)
    expect(d.total).toBe(40000)
    expect(d.cashExpected).toBe(30000)
    expect(d.byMethod).toEqual([
      { method: 'Cash', count: 2, amount: 30000 },
      { method: 'GCash', count: 1, amount: 10000 }
    ])
    expect(d.payments.map((p) => [p.room, p.guest, p.staff])).toContainEqual([
      '2',
      'Juan Dela Cruz',
      'desk'
    ])
  })

  test('remitting closes the period; the next one starts where it ended', () => {
    const ctx = withStay()
    addPayment(ctx.db, ctx.desk, ctx.stayId, 25000, 'Cash', undefined, T0)
    const r = remit(ctx.db, ctx.desk, 25000, undefined, T0 + 8 * H)
    expect(r.cash_expected).toBe(25000)
    expect(r.cash_remitted).toBe(25000)

    addPayment(ctx.db, ctx.desk, ctx.stayId, 10000, 'Cash', undefined, T0 + 8 * H)
    const next = remittanceDraft(ctx.db, T0 + 30 * H)
    expect(next.periodStart).toBe(T0 + 8 * H)
    expect(next.cashExpected).toBe(10000)
  })

  test('records a short count and lists it with the staff name', () => {
    const ctx = withStay()
    addPayment(ctx.db, ctx.desk, ctx.stayId, 100000, 'Cash', undefined, T0)
    remit(ctx.db, ctx.desk, 90000, 'counted twice', T0 + 8 * H)
    const [row] = listRemittances(ctx.db)
    expect(row.cash_remitted - row.cash_expected).toBe(-10000)
    expect(row.staff).toBe('desk')
    expect(row.notes).toBe('counted twice')
  })

  test('a past remittance can be shown again with its payments', () => {
    const ctx = withStay()
    addPayment(ctx.db, ctx.desk, ctx.stayId, 25000, 'Cash', undefined, T0)
    const r = remit(ctx.db, ctx.desk, 25000, undefined, T0 + 8 * H)
    addPayment(ctx.db, ctx.desk, ctx.stayId, 9900, 'Cash', undefined, T0 + 9 * H)
    const detail = remittanceDetail(ctx.db, r.id)
    expect(detail.remittance.id).toBe(r.id)
    expect(detail.summary.payments).toHaveLength(1)
    expect(detail.summary.total).toBe(25000)
  })

  test('refuses a negative or fractional-centavo amount', () => {
    const ctx = withStay()
    expect(() => remit(ctx.db, ctx.desk, -1, undefined, T0)).toThrow('Enter the cash handed over')
    expect(() => remit(ctx.db, ctx.desk, 1.5, undefined, T0)).toThrow('Enter the cash handed over')
  })
})
