import type { Db } from '../db/open'
import { formatPeso as peso } from '../../shared/money'
import { requireRole, type User } from './auth'
import { getSettings } from './catalog'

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
  received_at: number | null
  received_by_name: string | null
  emailed_at: number | null
  email_error: string | null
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

const selectRemittance = `select m.*, u.username staff, o.username received_by_name from remittances m
  left join users u on u.id = m.created_by left join users o on o.id = m.received_by`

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

/** The owner confirms in the app that the cash was handed over (replaces signing a printed slip). */
export function markReceived(db: Db, user: User | null, id: number, nowMs: number): void {
  requireRole(user, 'admin')
  const r = db.prepare('select received_at from remittances where id = ?').get(id) as
    { received_at: number | null } | undefined
  if (!r) throw new Error('Remittance not found')
  if (r.received_at) throw new Error('Already received')
  db.prepare('update remittances set received_at = ?, received_by = ? where id = ?').run(
    nowMs,
    user.id,
    id
  )
}

const esc = (s: unknown): string =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  )
const when = new Intl.DateTimeFormat('en-PH', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit'
})
const at = (ms: number): string => when.format(ms)
const overShort = (d: number): string => (d === 0 ? '—' : d > 0 ? `+${peso(d)}` : `−${peso(-d)}`)

/** The remittance slip as a standalone page: shown in the app, saved as a PDF and emailed. */
export function slipHtml(
  { remittance: r, summary }: { remittance: Remittance; summary: PeriodSummary },
  innName: string
): string {
  const row = (label: string, value: string, bold = false): string =>
    `<tr${bold ? ' class="b"' : ''}><td>${esc(label)}</td><td class="n">${esc(value)}</td></tr>`
  const received = r.received_at
    ? `Received by ${esc(r.received_by_name)} on ${esc(at(r.received_at))}`
    : 'Not yet confirmed by the owner'
  return `<!doctype html><html><head><meta charset="utf-8"><title>Remittance slip</title><style>
body{font:12px/1.45 "Segoe UI",Arial,sans-serif;color:#111;margin:28px}
h1{font-size:18px;margin:0}h2{font-size:14px;margin:14px 0 6px;letter-spacing:.04em}
table{width:100%;border-collapse:collapse;margin:8px 0}td,th{padding:5px 6px;border-bottom:1px solid #ddd;text-align:left}
th{font-size:11px;color:#555}.n{text-align:right}.b td{font-weight:700}.muted{color:#555}
</style></head><body>
<h1>${esc(innName)}</h1><h2>REMITTANCE SLIP</h2>
<div>Period: ${r.period_start ? esc(at(r.period_start)) : 'first payment'} – ${esc(at(r.period_end))}</div>
<div>Prepared by: ${esc(r.staff ?? '—')}</div>
<table>${summary.byMethod.map((m) => row(`${m.method} (${m.count})`, peso(m.amount))).join('')}
${row('Total collected', peso(r.total), true)}${row('Cash expected', peso(r.cash_expected))}
${row('Cash handed over', peso(r.cash_remitted), true)}${row('Over / short', overShort(r.cash_remitted - r.cash_expected))}</table>
${r.notes ? `<div>Notes: ${esc(r.notes)}</div>` : ''}
<div><b>${received}</b></div>
${
  summary.payments.length
    ? `<table><tr><th>Time</th><th>Room</th><th>Guest</th><th>Method</th><th>Staff</th><th class="n">Amount</th></tr>${summary.payments
        .map(
          (p) =>
            `<tr><td>${esc(at(p.at))}</td><td>${esc(p.room)}</td><td>${esc(p.guest)}</td><td>${esc(p.method)}</td><td>${esc(p.staff ?? '—')}</td><td class="n">${esc(peso(p.amount))}</td></tr>`
        )
        .join('')}</table>`
    : '<p class="muted">No payments in this period.</p>'
}
</body></html>`
}

export type MailMessage = {
  to: string
  from: string
  subject: string
  html: string
  attachments: { filename: string; content: Buffer }[]
}

const delivering = new WeakMap<Db, Promise<void>>()

/**
 * Emails every remittance not yet sent to the owner, with the slip as a PDF. Failures (no internet,
 * wrong password) are recorded on the remittance and retried on the next call.
 */
export function deliverRemittances(
  db: Db,
  send: (m: MailMessage) => Promise<void>,
  toPdf: (html: string) => Promise<Buffer>,
  nowMs: number
): Promise<void> {
  // the hourly retry and a fresh remittance can overlap: never send the same one twice
  const running = delivering.get(db)
  if (running) return running
  const job = (async () => {
    const unsent = db
      .prepare('select id from remittances where emailed_at is null order by id')
      .all() as { id: number }[]
    if (!unsent.length) return
    const s = getSettings(db)
    const fail = db.prepare('update remittances set email_error = ? where id = ?')
    if (!s.owner_email || !s.smtp_user || !s.smtp_pass) {
      for (const { id } of unsent) fail.run('Email is not set up', id)
      return
    }
    for (const { id } of unsent) {
      try {
        const detail = remittanceDetail(db, id)
        const html = slipHtml(detail, s.inn_name || 'Inn')
        const r = detail.remittance
        const stamp = new Date(r.period_end).toISOString().slice(0, 16).replace(/[:T]/g, '-')
        await send({
          to: s.owner_email,
          from: `"${(s.inn_name || 'Inn').replace(/["\r\n]/g, '')}" <${s.smtp_user}>`,
          subject: `Remittance ${at(r.period_end)} — ${peso(r.cash_remitted)} cash`,
          html,
          attachments: [{ filename: `remittance-${stamp}.pdf`, content: await toPdf(html) }]
        })
        db.prepare('update remittances set emailed_at = ?, email_error = null where id = ?').run(
          nowMs,
          id
        )
      } catch (e) {
        fail.run(String((e as Error).message ?? e).slice(0, 300), id)
      }
    }
  })().finally(() => delivering.delete(db))
  delivering.set(db, job)
  return job
}
