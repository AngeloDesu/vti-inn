export type StayType = 'short' | 'day'
export type Rates = {
  rate_3h: number | null
  rate_day: number | null
  rate_extension_hour: number | null
}
export type Quote = { basePrice: number; extensionRate: number; durationMs: number }

export const HOUR_MS = 3_600_000

/** length = hours for a short stay, days for a day stay. */
export function quoteStay(rates: Rates, stayType: StayType, length: number): Quote {
  const ext = rates.rate_extension_hour
  if (stayType === 'short') {
    if (!Number.isInteger(length) || length < 3) throw new Error('Short stay is at least 3 hours')
    if (rates.rate_3h === null || ext === null) throw new Error('Rate not set for this room type')
    return {
      basePrice: rates.rate_3h + (length - 3) * ext,
      extensionRate: ext,
      durationMs: length * HOUR_MS
    }
  }
  if (!Number.isInteger(length) || length < 1) throw new Error('Days must be a whole number ≥ 1')
  if (rates.rate_day === null || ext === null) throw new Error('Rate not set for this room type')
  return {
    basePrice: rates.rate_day * length,
    extensionRate: ext,
    durationMs: length * 24 * HOUR_MS
  }
}

/** Hours from `fromMs` to `toMs`, any part of an hour counting as a full hour. */
export const billableHours = (fromMs: number, toMs: number): number =>
  toMs <= fromMs ? 0 : Math.ceil((toMs - fromMs) / HOUR_MS)
