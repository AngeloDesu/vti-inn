import { describe, expect, test } from 'vitest'
import { remitDue } from '../../src/renderer/src/lib/remit'

const at = (day: number, h: number, m = 0): number => new Date(2026, 0, day, h, m).getTime()

describe('remitDue (10 PM reminder)', () => {
  test('due after 10 PM when the last remittance was yesterday', () => {
    expect(remitDue('22:00', at(10, 22, 5), at(9, 22, 10))).toBe(true)
  })

  test('not due when they remitted a little early tonight', () => {
    expect(remitDue('22:00', at(10, 22, 5), at(10, 21, 30))).toBe(false)
  })

  test('not due before 10 PM', () => {
    expect(remitDue('22:00', at(10, 21, 0), at(9, 22, 10))).toBe(false)
  })

  test('still due after midnight if last night was missed', () => {
    expect(remitDue('22:00', at(11, 0, 30), at(9, 22, 10))).toBe(true)
  })

  test('first use: only due once tonight comes, not for days before the app existed', () => {
    expect(remitDue('22:00', at(10, 15, 0), undefined)).toBe(false)
    expect(remitDue('22:00', at(10, 22, 0), undefined)).toBe(true)
  })

  test('a broken time setting falls back to 10 PM', () => {
    expect(remitDue('nonsense', at(10, 22, 5), at(9, 22, 10))).toBe(true)
  })
})
