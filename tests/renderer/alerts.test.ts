import { describe, expect, test } from 'vitest'
import { endAlerts, WARN_MS } from '../../src/renderer/src/lib/alerts'
import type { BoardRoom } from '../../src/renderer/src/lib/api'

const NOW = 1_000_000_000
const room = (endAt: number, status: BoardRoom['status'] = 'occupied', id = 1): BoardRoom => ({
  roomId: id,
  number: String(id),
  typeName: 'Standard Single',
  status,
  stay: { id, guestName: 'Walk-in', startAt: endAt - 3 * 3_600_000, endAt, stayType: 'short' }
})

describe('endAlerts', () => {
  test('quiet while more than 15 minutes are left', () => {
    expect(endAlerts([room(NOW + WARN_MS + 1)], NOW, new Set())).toEqual([])
  })

  test('warns within 15 minutes of the end', () => {
    expect(endAlerts([room(NOW + 10 * 60_000)], NOW, new Set()).map((a) => a.level)).toEqual([
      'soon'
    ])
  })

  test('rings once the end time has passed', () => {
    expect(endAlerts([room(NOW - 1, 'overdue')], NOW, new Set()).map((a) => a.level)).toEqual([
      'over'
    ])
  })

  test('an acknowledged alert stays quiet until the stay is extended', () => {
    const [a] = endAlerts([room(NOW - 1, 'overdue')], NOW, new Set())
    expect(endAlerts([room(NOW - 1, 'overdue')], NOW, new Set([a.key]))).toEqual([])
    // extended by an hour, then that new end passes: alerts again
    expect(
      endAlerts([room(NOW + 3_600_000 - 1, 'overdue')], NOW + 3_600_000, new Set([a.key]))
    ).toHaveLength(1)
  })

  test('ignores reservations that have not checked in', () => {
    expect(endAlerts([room(NOW - 1, 'reserved')], NOW, new Set())).toEqual([])
  })
})
