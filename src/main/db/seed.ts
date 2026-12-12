import type Database from 'better-sqlite3'

export const DAY_INCLUSIONS = 'Free snacks & coffee, toothbrush & toothpaste, own blanket'

// [name, description, capacity, 3h, day, extension/hour (pesos, null = not set yet), room numbers]
const TYPES: [string, string, number, number | null, number | null, number | null, number[]][] = [
  ['Standard Single', 'Half-size bed, good for one person, aircon', 1, 250, 750, 100, [2, 3, 4, 9]],
  ['Standard Double', 'Queen-size bed, aircon', 2, 300, 900, 100, [1, 6, 7, 8]],
  [
    'Premium',
    'Queen-size bed, aircon, shower heater, TV with Netflix',
    2,
    350,
    1300,
    100,
    [10, 13, 14, 15, 16, 17, 18, 19, 20, 21]
  ],
  ['4 pax', 'Group room, aircon', 4, null, null, null, [11, 12]],
  ['6 pax', 'Group room, aircon', 6, null, null, null, [5]],
  ['10 pax', 'Group room, aircon', 10, null, null, null, [22, 23]],
  ['20 pax', 'Group room, aircon', 20, null, null, null, [24, 25, 26, 27]]
]

const centavos = (pesos: number | null): number | null => (pesos === null ? null : pesos * 100)

export function seedIfEmpty(db: Database.Database): void {
  const { c } = db.prepare('select count(*) c from room_types').get() as { c: number }
  if (c > 0) return
  db.transaction(() => {
    const insType = db.prepare(
      'insert into room_types (name, description, capacity, rate_3h, rate_day, rate_extension_hour) values (?,?,?,?,?,?)'
    )
    const insRoom = db.prepare('insert into rooms (number, room_type_id) values (?,?)')
    for (const [name, desc, cap, r3, rd, rx, rooms] of TYPES) {
      const id = insType.run(
        name,
        desc,
        cap,
        centavos(r3),
        centavos(rd),
        centavos(rx)
      ).lastInsertRowid
      for (const n of rooms) insRoom.run(String(n), id)
    }
    db.prepare('insert into addons (name, price) values (?,?)').run('Blanket (short stay)', 10000)
    const setting = db.prepare('insert into settings (key, value) values (?,?)')
    setting.run('inn_name', 'My Inn')
    setting.run('inn_address', '')
    setting.run('day_inclusions', DAY_INCLUSIONS)
  })()
}
