import { describe, expect, test } from 'vitest'
import {
  fmtLeft,
  fromLocalInput,
  parsePesos,
  toLocalInput
} from '../../src/renderer/src/lib/format'

describe('renderer format helpers', () => {
  test('parsePesos converts to centavos; blank is null', () => {
    expect(parsePesos('1,300')).toBe(130000)
    expect(parsePesos('99.5')).toBe(9950)
    expect(parsePesos('  ')).toBeNull()
    expect(() => parsePesos('abc')).toThrow('Enter an amount in pesos')
    expect(() => parsePesos('-5')).toThrow('Enter an amount in pesos')
  })

  test('fmtLeft shows time left or overdue', () => {
    expect(fmtLeft(2 * 3_600_000 + 15 * 60_000)).toBe('2h 15m left')
    expect(fmtLeft(30 * 60_000)).toBe('30m left')
    expect(fmtLeft(-(65 * 60_000))).toBe('1h 5m overdue')
  })

  test('datetime-local round trip in local time', () => {
    const ms = new Date(2026, 0, 10, 14, 30).getTime()
    expect(toLocalInput(ms)).toBe('2026-01-10T14:30')
    expect(fromLocalInput('2026-01-10T14:30')).toBe(ms)
  })
})
