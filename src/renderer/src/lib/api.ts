import type { Channel, Handlers } from '../../../main/ipc'

export type { BoardRoom, BoardStatus } from '../../../main/domain/board'
export type { Bill, PaymentMethod } from '../../../main/domain/billing'
export type { Addon, MenuItem, Room, RoomType } from '../../../main/domain/catalog'
export type { Guest } from '../../../main/domain/guests'
export type { Stay, StayListRow, StayStatus } from '../../../main/domain/stays'
export type { User } from '../../../main/domain/auth'
export type { PeriodSummary, Remittance } from '../../../main/domain/remittance'

export const PAYMENT_METHODS = ['Cash', 'Card', 'GCash', 'Maya', 'Bank transfer'] as const

type Result<T> = { ok: true; data: T } | { ok: false; error: string }

export function toast(message: string, kind: 'error' | 'ok' = 'ok'): void {
  window.dispatchEvent(new CustomEvent('toast', { detail: { message, kind } }))
}

/** Calls a main-process handler. Errors are shown as a toast and re-thrown so callers can stop. */
export async function call<C extends Channel>(
  channel: C,
  ...args: Parameters<Handlers[C]>
): Promise<Awaited<ReturnType<Handlers[C]>>> {
  const r = (await window.api.invoke(channel, ...args)) as Result<Awaited<ReturnType<Handlers[C]>>>
  if (!r.ok) {
    toast(r.error, 'error')
    throw Object.assign(new Error(r.error), { shown: true })
  }
  return r.data
}

/** Like call(), but returns the error instead of showing a toast (for live previews). */
export async function tryCall<C extends Channel>(
  channel: C,
  ...args: Parameters<Handlers[C]>
): Promise<Result<Awaited<ReturnType<Handlers[C]>>>> {
  return (await window.api.invoke(channel, ...args)) as Result<Awaited<ReturnType<Handlers[C]>>>
}
