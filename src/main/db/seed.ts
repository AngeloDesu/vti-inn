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
  // Group rooms: day rate from the posters; 3h ≈ day/3 and extension ≈ day/9 (made up, rounded to ₱50)
  ['4 pax', 'Group room, aircon', 4, 500, 1500, 150, [11, 12]],
  ['6 pax', 'Group room, aircon', 6, 850, 2500, 300, [5, 22]],
  ['8 pax', 'Group room, aircon', 8, 1000, 3000, 350, [23]],
  ['10 pax', 'Group room, aircon', 10, 1150, 3500, 400, [24]],
  ['16 pax', 'Group room, aircon', 16, 1650, 5000, 550, [25]],
  ['20 pax', 'Group room, aircon', 20, 2000, 6000, 650, [26]]
]

const centavos = (pesos: number | null): number | null => (pesos === null ? null : pesos * 100)

// V4 data fix for databases seeded with the old 27-room layout: add the 8/16 pax types, fill group
// rates the owner left blank, move rooms 22-26 to their real types and retire room 27 (kept for history).
export function applyGroupLayout(db: Database.Database): void {
  const { c } = db.prepare('select count(*) c from room_types').get() as { c: number }
  if (c === 0) return // fresh database: seedIfEmpty brings the new layout
  const find = db.prepare('select id from room_types where name = ?')
  const fill = db.prepare(
    `update room_types set rate_3h = coalesce(rate_3h, ?), rate_day = coalesce(rate_day, ?),
       rate_extension_hour = coalesce(rate_extension_hour, ?) where id = ?`
  )
  const insType = db.prepare(
    'insert into room_types (name, description, capacity, rate_3h, rate_day, rate_extension_hour) values (?,?,?,?,?,?)'
  )
  const move = db.prepare('update rooms set room_type_id = ? where number = ?')
  const insRoom = db.prepare('insert into rooms (number, room_type_id) values (?,?)')
  for (const [name, desc, cap, r3, rd, rx, rooms] of TYPES) {
    if (!name.endsWith(' pax')) continue
    const row = find.get(name) as { id: number } | undefined
    const id = row
      ? (fill.run(centavos(r3), centavos(rd), centavos(rx), row.id), row.id)
      : Number(
          insType.run(name, desc, cap, centavos(r3), centavos(rd), centavos(rx)).lastInsertRowid
        )
    for (const n of rooms) if (move.run(id, String(n)).changes === 0) insRoom.run(String(n), id)
  }
  db.prepare("update rooms set active = 0 where number = '27'").run()
}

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
