import { describe, expect, test } from 'vitest'
import { billableHours, quoteStay } from '../../src/main/domain/pricing'
import { formatPeso } from '../../src/shared/money'

const single = { rate_3h: 25000, rate_day: 75000, rate_extension_hour: 10000 }
const premium = { rate_3h: 35000, rate_day: 130000, rate_extension_hour: 10000 }
const group = { rate_3h: null, rate_day: null, rate_extension_hour: null }

describe('formatPeso', () => {
  test('formats centavos as pesos', () => {
    expect(formatPeso(123400)).toBe('₱1,234.00')
    expect(formatPeso(0)).toBe('₱0.00')
  })
})

describe('quoteStay', () => {
  test('single short 3h', () => {
    expect(quoteStay(single, 'short', 3)).toEqual({
      basePrice: 25000,
      extensionRate: 10000,
      durationMs: 10_800_000
    })
  })
  test('single short 5h adds two extension hours', () => {
    expect(quoteStay(single, 'short', 5).basePrice).toBe(45000)
  })
  test('premium two days', () => {
    expect(quoteStay(premium, 'day', 2)).toEqual({
      basePrice: 260000,
      extensionRate: 10000,
      durationMs: 172_800_000
    })
  })
  test('short under 3h throws', () => {
    expect(() => quoteStay(single, 'short', 2)).toThrow('Short stay is at least 3 hours')
  })
  test('fractional short hours throw', () => {
    expect(() => quoteStay(single, 'short', 3.5)).toThrow('Short stay is at least 3 hours')
  })
  test('days must be whole', () => {
    expect(() => quoteStay(single, 'day', 1.5)).toThrow('Days must be a whole number ≥ 1')
    expect(() => quoteStay(single, 'day', 0)).toThrow('Days must be a whole number ≥ 1')
  })
  test('group room without rates throws', () => {
    expect(() => quoteStay(group, 'short', 3)).toThrow('Rate not set for this room type')
    expect(() => quoteStay(group, 'day', 1)).toThrow('Rate not set for this room type')
  })
})

describe('billableHours', () => {
  const t = 1_700_000_000_000
  test('rounds any part hour up', () => {
    expect(billableHours(t, t)).toBe(0)
    expect(billableHours(t, t - 5000)).toBe(0)
    expect(billableHours(t, t + 60_000)).toBe(1)
    expect(billableHours(t, t + 61 * 60_000)).toBe(2)
  })
})
