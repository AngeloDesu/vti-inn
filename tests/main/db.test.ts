import { describe, expect, test } from 'vitest'
import { openDb } from '../../src/main/db/open'
import { seedIfEmpty } from '../../src/main/db/seed'
import { migrate } from '../../src/main/db/schema'

const typeOf = (db: ReturnType<typeof openDb>, n: string): string =>
  (
    db
      .prepare(
        'select t.name from rooms r join room_types t on t.id = r.room_type_id where r.number = ?'
      )
      .get(n) as { name: string }
  ).name

describe('schema and seed', () => {
  test('seeds 26 active rooms', () => {
    const db = openDb(':memory:')
    expect(db.prepare('select count(*) c from rooms where active = 1').get()).toEqual({ c: 26 })
  })

  test('room numbers map to types', () => {
    const db = openDb(':memory:')
    expect(typeOf(db, '4')).toBe('Standard Single')
    expect(typeOf(db, '6')).toBe('Standard Double')
    expect(typeOf(db, '10')).toBe('Premium')
    expect(typeOf(db, '11')).toBe('4 pax')
    expect(typeOf(db, '12')).toBe('4 pax')
    expect(typeOf(db, '5')).toBe('6 pax')
    expect(typeOf(db, '22')).toBe('6 pax')
    expect(typeOf(db, '23')).toBe('8 pax')
    expect(typeOf(db, '24')).toBe('10 pax')
    expect(typeOf(db, '25')).toBe('16 pax')
    expect(typeOf(db, '26')).toBe('20 pax')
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
      rate_3h: 50000,
      rate_day: 150000,
      rate_extension_hour: 15000
    })
    expect(db.prepare(rates).get('20 pax')).toEqual({
      rate_3h: 200000,
      rate_day: 600000,
      rate_extension_hour: 65000
    })
  })

  test('seed is idempotent', () => {
    const db = openDb(':memory:')
    seedIfEmpty(db)
    expect(db.prepare('select count(*) c from rooms').get()).toEqual({ c: 26 })
  })

  test('v4 moves an existing 27-room database to the new group layout', () => {
    const db = openDb(':memory:')
    // rebuild the v3 layout: four group types without rates, room 27, no 8/16 pax
    const id = (n: string): number =>
      (db.prepare('select id from room_types where name = ?').get(n) as { id: number }).id
    db.prepare(
      "update room_types set rate_3h = null, rate_day = null, rate_extension_hour = null where name like '% pax'"
    ).run()
    db.prepare("update rooms set room_type_id = ? where number in ('22','23')").run(id('10 pax'))
    db.prepare("update rooms set room_type_id = ? where number in ('24','25','26')").run(
      id('20 pax')
    )
    db.prepare("insert into rooms (number, room_type_id) values ('27', ?)").run(id('20 pax'))
    db.prepare("delete from room_types where name in ('8 pax','16 pax')").run()
    db.prepare("update room_types set rate_day = 777700 where name = '6 pax'").run() // owner already set one
    db.pragma('user_version = 3')

    migrate(db)

    expect(db.pragma('user_version', { simple: true })).toBe(4)
    expect(typeOf(db, '22')).toBe('6 pax')
    expect(typeOf(db, '23')).toBe('8 pax')
    expect(typeOf(db, '24')).toBe('10 pax')
    expect(typeOf(db, '25')).toBe('16 pax')
    expect(typeOf(db, '26')).toBe('20 pax')
    expect(db.prepare("select active from rooms where number = '27'").get()).toEqual({ active: 0 })
    expect(db.prepare('select count(*) c from rooms where active = 1').get()).toEqual({ c: 26 })
    const rates = 'select rate_3h, rate_day, rate_extension_hour from room_types where name = ?'
    expect(db.prepare(rates).get('16 pax')).toEqual({
      rate_3h: 165000,
      rate_day: 500000,
      rate_extension_hour: 55000
    })
    expect((db.prepare(rates).get('6 pax') as { rate_day: number }).rate_day).toBe(777700)
  })

  test('blanket add-on seeded', () => {
    const db = openDb(':memory:')
    expect(db.prepare('select name, price from addons').all()).toContainEqual({
      name: 'Blanket (short stay)',
      price: 10000
    })
  })
})
