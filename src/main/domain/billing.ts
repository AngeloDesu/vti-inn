import type { Db } from '../db/open'
import { requireRole, type User } from './auth'
import { getSettings } from './catalog'
import { billableHours, HOUR_MS } from './pricing'
import { getStay, type Stay } from './stays'

export const PAYMENT_METHODS = ['Cash', 'Card', 'GCash', 'Maya', 'Bank transfer'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]
export type BillLine = {
  id?: number
  kind: string
  description: string
  qty: number
  unitPrice: number
  amount: number
}
export type Payment = {
  id: number
  amount: number
  method: PaymentMethod
  reference: string | null
  created_at: number
}
export type Bill = {
  stay: Stay
  room: string
  roomType: string
  guestName: string
  guestPhone: string | null
  lines: BillLine[]
  payments: Payment[]
  overstayHours: number
  overstayAmount: number
  total: number
  paid: number
  balance: number
  inclusions: string | null
}

function addCharge(
  db: Db,
  user: User,
  stayId: number,
  kind: string,
  description: string,
  qty: number,
  unitPrice: number,
  nowMs: number
): number {
  return Number(
    db
      .prepare(
        `insert into charges (stay_id, kind, description, qty, unit_price, amount, created_at, created_by)
         values (?,?,?,?,?,?,?,?)`
      )
      .run(stayId, kind, description, qty, unitPrice, qty * unitPrice, nowMs, user.id)
      .lastInsertRowid
  )
}

function openStay(db: Db, stayId: number): Stay {
  const s = getStay(db, stayId)
  if (s.status !== 'checked_in' && s.status !== 'booked')
    throw new Error('Stay is not in a state that allows this')
  return s
}

const wholeQty = (qty: number): number => {
  if (!Number.isInteger(qty) || qty < 1) throw new Error('Quantity must be a whole number ≥ 1')
  return qty
}

export function addAddon(
  db: Db,
  user: User,
  stayId: number,
  addonId: number,
  qty: number,
  nowMs = Date.now()
): number {
  requireRole(user, 'frontdesk')
  openStay(db, stayId)
  const a = db
    .prepare('select name, price from addons where id = ? and active = 1')
    .get(addonId) as { name: string; price: number } | undefined
  if (!a) throw new Error('Item not available')
  return addCharge(db, user, stayId, 'addon', a.name, wholeQty(qty), a.price, nowMs)
}

export function addFoodOrder(
  db: Db,
  user: User,
  stayId: number,
  items: { menuItemId: number; qty: number }[],
  nowMs = Date.now()
): void {
  requireRole(user, 'frontdesk')
  db.transaction(() => {
    openStay(db, stayId)
    for (const it of items) {
      const m = db
        .prepare('select name, price from menu_items where id = ? and available = 1')
        .get(it.menuItemId) as { name: string; price: number } | undefined
      if (!m) throw new Error('Item not available')
      addCharge(db, user, stayId, 'food', m.name, wholeQty(it.qty), m.price, nowMs)
    }
  })()
}

export function addPayment(
  db: Db,
  user: User,
  stayId: number,
  amount: number,
  method: PaymentMethod,
  reference?: string,
  nowMs = Date.now()
): void {
  requireRole(user, 'frontdesk')
  if (!PAYMENT_METHODS.includes(method)) throw new Error('Unknown payment method')
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('Payment must be more than ₱0')
  getStay(db, stayId)
  db.prepare(
    'insert into payments (stay_id, amount, method, reference, created_at, created_by) values (?,?,?,?,?,?)'
  ).run(stayId, amount, method, reference?.trim() || null, nowMs, user.id)
}

export function removeCharge(db: Db, user: User, chargeId: number, nowMs = Date.now()): void {
  requireRole(user, 'admin')
  db.transaction(() => {
    const c = db
      .prepare('select stay_id, kind, qty from charges where id = ? and voided_at is null')
      .get(chargeId) as { stay_id: number; kind: string; qty: number } | undefined
    if (!c) throw new Error('Charge not found')
    db.prepare('update charges set voided_at = ?, voided_by = ? where id = ?').run(
      nowMs,
      user.id,
      chargeId
    )
    // A removed extension also gives the hours back, so the guest is not left with unpaid time.
    if (c.kind === 'extension')
      db.prepare(
        "update stays set end_at = end_at - ? where id = ? and status in ('booked','checked_in')"
      ).run(c.qty * HOUR_MS, c.stay_id)
  })()
}

export function getBill(db: Db, stayId: number, nowMs = Date.now()): Bill {
  const stay = getStay(db, stayId)
  const { extHours } = db
    .prepare(
      "select coalesce(sum(qty), 0) extHours from charges where stay_id = ? and kind = 'extension' and voided_at is null"
    )
    .get(stayId) as { extHours: number }
  const days = Math.round((stay.end_at - stay.start_at - extHours * HOUR_MS) / (24 * HOUR_MS))
  const label = stay.stay_type === 'day' ? `Room — ${days} day(s)` : `Room — short stay`
  const charges = db
    .prepare(
      'select id, kind, description, qty, unit_price unitPrice, amount from charges where stay_id = ? and voided_at is null order by id'
    )
    .all(stayId) as BillLine[]
  const lines: BillLine[] = [
    {
      kind: 'stay',
      description: label,
      qty: 1,
      unitPrice: stay.base_price,
      amount: stay.base_price
    },
    ...charges
  ]
  const overstayHours = stay.status === 'checked_in' ? billableHours(stay.end_at, nowMs) : 0
  const overstayAmount = overstayHours * stay.extension_rate
  const payments = db
    .prepare(
      'select id, amount, method, reference, created_at from payments where stay_id = ? order by id'
    )
    .all(stayId) as Payment[]
  const total = lines.reduce((sum, l) => sum + l.amount, 0) + overstayAmount
  const paid = payments.reduce((sum, p) => sum + p.amount, 0)
  const inclusions = stay.stay_type === 'day' ? (getSettings(db).day_inclusions ?? null) : null
  const info = db
    .prepare(
      `select r.number room, t.name roomType, g.full_name guestName, g.phone guestPhone from rooms r
       join room_types t on t.id = r.room_type_id, guests g where r.id = ? and g.id = ?`
    )
    .get(stay.room_id, stay.guest_id) as {
    room: string
    roomType: string
    guestName: string
    guestPhone: string | null
  }
  return {
    stay,
    ...info,
    lines,
    payments,
    overstayHours,
    overstayAmount,
    total,
    paid,
    balance: total - paid,
    inclusions
  }
}

export function checkOut(
  db: Db,
  user: User,
  stayId: number,
  nowMs = Date.now(),
  opts: { waiveOverstay?: boolean; overrideBalance?: boolean } = {}
): void {
  requireRole(user, opts.overrideBalance ? 'admin' : 'frontdesk')
  db.transaction(() => {
    const s = getStay(db, stayId)
    if (s.status !== 'checked_in') throw new Error('Stay is not in a state that allows this')
    const hours = billableHours(s.end_at, nowMs)
    if (hours > 0 && !opts.waiveOverstay)
      addCharge(db, user, s.id, 'overstay', `Overstay ${hours}h`, hours, s.extension_rate, nowMs)
    // Measured at end_at so the provisional overstay is not counted on top of the charge just written (or waived).
    const { balance } = getBill(db, s.id, s.end_at)
    if (balance > 0 && !opts.overrideBalance)
      throw new Error('Balance must be paid before checkout')
    db.prepare("update stays set status = 'checked_out', checked_out_at = ? where id = ?").run(
      nowMs,
      s.id
    )
    db.prepare("update rooms set housekeeping = 'dirty' where id = ?").run(s.room_id)
  })()
}
