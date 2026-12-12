import type { Db } from '../db/open'
import { HOUR_MS } from './pricing'

const LIVE = "('booked','checked_in','checked_out')"
/** Money counts as earned only once the guest has arrived. */
const EARNED = "('checked_in','checked_out')"
const pad = (n: number): string => String(n).padStart(2, '0')

/** Local-time bucket key: YYYY-MM-DD or YYYY-MM. */
function periodOf(ms: number, groupBy: 'day' | 'month'): string {
  const d = new Date(ms)
  const month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
  return groupBy === 'month' ? month : `${month}-${pad(d.getDate())}`
}

export type StayRow = {
  id: number
  room: string
  guest: string
  start_at: number
  end_at: number
  status: string
}

export function arrivalsDepartures(
  db: Db,
  dayStartMs: number
): { arrivals: StayRow[]; departures: StayRow[] } {
  const end = dayStartMs + 24 * HOUR_MS
  const q = (col: string): StayRow[] =>
    db
      .prepare(
        `select s.id, r.number room, g.full_name guest, s.start_at, s.end_at, s.status from stays s
         join rooms r on r.id = s.room_id join guests g on g.id = s.guest_id
         where s.status in ${LIVE} and s.${col} >= ? and s.${col} < ? order by s.${col}`
      )
      .all(dayStartMs, end) as StayRow[]
  return { arrivals: q('start_at'), departures: q('end_at') }
}

/** Share of available room-time that was occupied (0–1). Uses actual checkout time when known. */
export function occupancy(db: Db, fromMs: number, toMs: number): number {
  const { rooms } = db
    .prepare('select count(*) rooms from rooms where active = 1 and out_of_order = 0')
    .get() as { rooms: number }
  if (!rooms || toMs <= fromMs) return 0
  const stays = db
    .prepare(
      `select start_at, coalesce(checked_out_at, end_at) stop from stays
       where status in ('checked_in','checked_out') and start_at < ? and coalesce(checked_out_at, end_at) > ?`
    )
    .all(toMs, fromMs) as { start_at: number; stop: number }[]
  const used = stays.reduce(
    (sum, s) => sum + (Math.min(s.stop, toMs) - Math.max(s.start_at, fromMs)),
    0
  )
  return used / (rooms * (toMs - fromMs))
}

export type RevenueRow = {
  period: string
  rooms: number
  extensions: number
  addons: number
  food: number
  total: number
}

/** Room revenue is counted on the stay's start; extras on the day they were charged. */
export function revenue(
  db: Db,
  fromMs: number,
  toMs: number,
  groupBy: 'day' | 'month'
): RevenueRow[] {
  const buckets = new Map<string, RevenueRow>()
  const add = (
    ms: number,
    field: keyof Omit<RevenueRow, 'period' | 'total'>,
    amount: number
  ): void => {
    const period = periodOf(ms, groupBy)
    const row = buckets.get(period) ?? {
      period,
      rooms: 0,
      extensions: 0,
      addons: 0,
      food: 0,
      total: 0
    }
    row[field] += amount
    row.total += amount
    buckets.set(period, row)
  }
  const stays = db
    .prepare(
      `select start_at, base_price from stays where status in ${EARNED} and start_at >= ? and start_at < ?`
    )
    .all(fromMs, toMs) as { start_at: number; base_price: number }[]
  for (const s of stays) add(s.start_at, 'rooms', s.base_price)
  const charges = db
    .prepare(
      `select c.kind, c.amount, c.created_at from charges c join stays s on s.id = c.stay_id
       where c.voided_at is null and s.status in ${EARNED} and c.created_at >= ? and c.created_at < ?`
    )
    .all(fromMs, toMs) as { kind: string; amount: number; created_at: number }[]
  const field = {
    extension: 'extensions',
    overstay: 'extensions',
    addon: 'addons',
    other: 'addons',
    food: 'food'
  } as const
  for (const c of charges) add(c.created_at, field[c.kind as keyof typeof field], c.amount)
  return [...buckets.values()].sort((a, b) => a.period.localeCompare(b.period))
}

export const paymentsSummary = (
  db: Db,
  fromMs: number,
  toMs: number
): { method: string; count: number; amount: number }[] =>
  db
    .prepare(
      `select method, count(*) count, sum(amount) amount from payments
       where created_at >= ? and created_at < ? group by method order by method`
    )
    .all(fromMs, toMs) as { method: string; count: number; amount: number }[]

export const topMenuItems = (
  db: Db,
  fromMs: number,
  toMs: number,
  limit: number
): { item: string; qty: number; amount: number }[] =>
  db
    .prepare(
      `select c.description item, sum(c.qty) qty, sum(c.amount) amount from charges c join stays s on s.id = c.stay_id
       where c.kind = 'food' and c.voided_at is null and s.status in ${EARNED} and c.created_at >= ? and c.created_at < ?
       group by c.description order by qty desc, amount desc limit ?`
    )
    .all(fromMs, toMs, limit) as { item: string; qty: number; amount: number }[]

const cell = (v: unknown): string => {
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return ''
  const keys = Object.keys(rows[0])
  return [keys.map(cell).join(','), ...rows.map((r) => keys.map((k) => cell(r[k])).join(','))].join(
    '\n'
  )
}
