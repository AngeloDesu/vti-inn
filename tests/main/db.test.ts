import { describe, expect, test } from 'vitest'
import { openDb } from '../../src/main/db/open'
import { seedIfEmpty } from '../../src/main/db/seed'

const typeOf = (db: ReturnType<typeof openDb>, n: string): string =>
  (
    db
      .prepare(
        'select t.name from rooms r join room_types t on t.id = r.room_type_id where r.number = ?'
      )
      .get(n) as { name: string }
  ).name

describe('schema and seed', () => {
  test('seeds 27 active rooms', () => {
    const db = openDb(':memory:')
    expect(db.prepare('select count(*) c from rooms where active = 1').get()).toEqual({ c: 27 })
  })

  test('room numbers map to types', () => {
    const db = openDb(':memory:')
    expect(typeOf(db, '4')).toBe('Standard Single')
    expect(typeOf(db, '6')).toBe('Standard Double')
    expect(typeOf(db, '10')).toBe('Premium')
    expect(typeOf(db, '5')).toBe('6 pax')
    expect(typeOf(db, '24')).toBe('20 pax')
  })

  test('seed rates', () => {
    const db = openDb(':memory:')
    const rates = 'select rate_3h, rate_day, rate_extension_hour from room_types where name = ?'
    expect(db.prepare(rates).get('Premium')).toEqual({
      rate_3h: 35000,
      rate_day: 130000,
      rate_extension_hour: 10000
    })
    expect(db.prepare(rates).get('4 pax')).toEqual({
      rate_3h: null,
      rate_day: null,
      rate_extension_hour: null
    })
  })

  test('seed is idempotent', () => {
    const db = openDb(':memory:')
    seedIfEmpty(db)
    expect(db.prepare('select count(*) c from rooms').get()).toEqual({ c: 27 })
  })

  test('blanket add-on seeded', () => {
    const db = openDb(':memory:')
    expect(db.prepare('select name, price from addons').all()).toContainEqual({
      name: 'Blanket (short stay)',
      price: 10000
    })
  })
})
