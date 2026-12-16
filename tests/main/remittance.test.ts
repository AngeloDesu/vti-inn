import { describe, expect, test } from 'vitest'
import { addPayment } from '../../src/main/domain/billing'
import { publicSettings, setSetting } from '../../src/main/domain/catalog'
import {
  deliverRemittances,
  listRemittances,
  markReceived,
  remit,
  remittanceDetail,
  remittanceDraft,
  slipHtml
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

describe('remittance — owner receipt, slip and email', () => {
  function remitted(): ReturnType<typeof withStay> & { id: number } {
    const ctx = withStay()
    addPayment(ctx.db, ctx.desk, ctx.stayId, 25000, 'Cash', undefined, T0)
    return { ...ctx, id: remit(ctx.db, ctx.desk, 25000, undefined, T0 + 8 * H).id }
  }

  test('waits for the owner; only an admin can mark it received, once', () => {
    const ctx = remitted()
    expect(listRemittances(ctx.db)[0].received_at).toBeNull()
    expect(() => markReceived(ctx.db, ctx.desk, ctx.id, T0 + 9 * H)).toThrow('Not allowed')
    markReceived(ctx.db, ctx.admin, ctx.id, T0 + 9 * H)
    const [r] = listRemittances(ctx.db)
    expect(r.received_at).toBe(T0 + 9 * H)
    expect(r.received_by_name).toBe('admin')
    expect(() => markReceived(ctx.db, ctx.admin, ctx.id, T0 + 10 * H)).toThrow('Already received')
  })

  test('the slip shows the amounts and escapes names', () => {
    const ctx = remitted()
    ctx.db.prepare("update guests set full_name = '<b>Juan</b>'").run()
    const html = slipHtml(remittanceDetail(ctx.db, ctx.id), 'My Inn')
    expect(html).toContain('REMITTANCE SLIP')
    expect(html).toContain('₱250.00')
    expect(html).toContain('&lt;b&gt;Juan&lt;/b&gt;')
    expect(html).not.toContain('<b>Juan</b>')
  })

  test('emails each unsent remittance once; a failure is kept for the next try', async () => {
    const ctx = remitted()
    setEmail(ctx)
    const sent: string[] = []
    let fail = true
    const send = async (m: { to: string; subject: string }): Promise<void> => {
      if (fail) throw new Error('getaddrinfo ENOTFOUND smtp.gmail.com')
      sent.push(`${m.to} ${m.subject}`)
    }
    const toPdf = async (): Promise<Buffer> => Buffer.from('%PDF')

    await deliverRemittances(ctx.db, send, toPdf, T0 + 9 * H)
    expect(listRemittances(ctx.db)[0].email_error).toContain('ENOTFOUND')
    expect(sent).toEqual([])

    fail = false
    await deliverRemittances(ctx.db, send, toPdf, T0 + 10 * H)
    await deliverRemittances(ctx.db, send, toPdf, T0 + 11 * H)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatch(/^owner@example\.com Remittance/)
    const [r] = listRemittances(ctx.db)
    expect(r.emailed_at).toBe(T0 + 10 * H)
    expect(r.email_error).toBeNull()
  })

  test('without email settings nothing is sent and the reason is shown', async () => {
    const ctx = remitted()
    let calls = 0
    await deliverRemittances(
      ctx.db,
      async () => void calls++,
      async () => Buffer.from(''),
      T0 + 9 * H
    )
    expect(calls).toBe(0)
    expect(listRemittances(ctx.db)[0].email_error).toBe('Email is not set up')
  })

  test('the email password is never handed to the screens', () => {
    const ctx = remitted()
    setEmail(ctx)
    const s = publicSettings(ctx.db)
    expect(s.smtp_pass).toBeUndefined()
    expect(s.smtp_pass_set).toBe('1')
    expect(s.smtp_user).toBe('inn@gmail.com')
  })
})

function setEmail(ctx: ReturnType<typeof setup>): void {
  setSetting(ctx.db, ctx.admin, 'owner_email', 'owner@example.com')
  setSetting(ctx.db, ctx.admin, 'smtp_user', 'inn@gmail.com')
  setSetting(ctx.db, ctx.admin, 'smtp_pass', 'abcd efgh ijkl mnop')
}
