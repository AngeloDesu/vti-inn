import type { Db } from '../db/open'
import { requireRole, type User } from './auth'

export type RemitPayment = {
  id: number
  at: number
  room: string
  guest: string
  method: string
  amount: number
  staff: string | null
}

export type PeriodSummary = {
  periodStart: number
  periodEnd: number
  byMethod: { method: string; count: number; amount: number }[]
  total: number
  /** Only cash is physically handed over; GCash, cards and transfers already sit in the owner's accounts. */
  cashExpected: number
  payments: RemitPayment[]
}

export type Remittance = {
  id: number
  period_start: number
  period_end: number
  total: number
  cash_expected: number
  cash_remitted: number
  notes: string | null
  created_at: number
  staff: string | null
}

/** Payments taken in [start, end): a payment at the exact moment of a remittance falls in the next one. */
function summarize(db: Db, start: number, end: number): PeriodSummary {
  const payments = db
    .prepare(
      `select p.id, p.created_at at, r.number room, g.full_name guest, p.method, p.amount, u.username staff
       from payments p
       join stays s on s.id = p.stay_id
       join rooms r on r.id = s.room_id
       join guests g on g.id = s.guest_id
       left join users u on u.id = p.created_by
       where p.created_at >= ? and p.created_at < ?
       order by p.created_at, p.id`
    )
    .all(start, end) as RemitPayment[]
  const by = new Map<string, { method: string; count: number; amount: number }>()
  for (const p of payments) {
    const m = by.get(p.method) ?? { method: p.method, count: 0, amount: 0 }
    m.count++
    m.amount += p.amount
    by.set(p.method, m)
  }
  return {
    periodStart: start,
    periodEnd: end,
    byMethod: [...by.values()].sort((a, b) => a.method.localeCompare(b.method)),
    total: payments.reduce((t, p) => t + p.amount, 0),
    cashExpected: by.get('Cash')?.amount ?? 0,
    payments
  }
}

const lastEnd = (db: Db): number =>
  (db.prepare('select max(period_end) e from remittances').get() as { e: number | null }).e ?? 0

/** Everything taken since the last remittance (or since the app was first used). */
export const remittanceDraft = (db: Db, nowMs: number): PeriodSummary =>
  summarize(db, lastEnd(db), nowMs)

const selectRemittance = `select m.*, u.username staff from remittances m left join users u on u.id = m.created_by`

export function remit(
  db: Db,
  user: User | null,
  cashRemitted: number,
  notes: string | undefined,
  nowMs: number
): Remittance {
  requireRole(user, 'frontdesk')
  if (!Number.isInteger(cashRemitted) || cashRemitted < 0)
    throw new Error('Enter the cash handed over')
  return db.transaction(() => {
    const s = remittanceDraft(db, nowMs)
    if (nowMs <= s.periodStart) throw new Error('This period was already remitted')
    const id = db
      .prepare(
        `insert into remittances (period_start, period_end, total, cash_expected, cash_remitted, notes, created_at, created_by)
         values (?,?,?,?,?,?,?,?)`
      )
      .run(
        s.periodStart,
        s.periodEnd,
        s.total,
        s.cashExpected,
        cashRemitted,
        notes?.trim() || null,
        nowMs,
        user.id
      ).lastInsertRowid
    return db.prepare(`${selectRemittance} where m.id = ?`).get(id) as Remittance
  })()
}

export const listRemittances = (db: Db): Remittance[] =>
  db.prepare(`${selectRemittance} order by m.period_end desc`).all() as Remittance[]

export function remittanceDetail(
  db: Db,
  id: number
): { remittance: Remittance; summary: PeriodSummary } {
  const remittance = db.prepare(`${selectRemittance} where m.id = ?`).get(id) as
    Remittance | undefined
  if (!remittance) throw new Error('Remittance not found')
  return { remittance, summary: summarize(db, remittance.period_start, remittance.period_end) }
}
