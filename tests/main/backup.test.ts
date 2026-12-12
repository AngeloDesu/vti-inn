import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { openDb } from '../../src/main/db/open'
import {
  backupNow,
  dailyBackup,
  restoreFrom,
  validateBackupFile
} from '../../src/main/domain/backup'
import { H, T0 } from '../helpers'

const tmp = (): string => mkdtempSync(join(tmpdir(), 'inn-test-'))
const guests = (file: string): number => {
  const db = openDb(file)
  const { c } = db.prepare('select count(*) c from guests').get() as { c: number }
  db.close()
  return c
}

describe('backups', () => {
  test('daily backup runs once per day', async () => {
    const dir = tmp()
    const db = openDb(join(dir, 'inn.db'))
    const first = await dailyBackup(db, join(dir, 'backups'), T0)
    expect(first).toMatch(/inn-2026-01-10\.db$/)
    expect(await dailyBackup(db, join(dir, 'backups'), T0 + H)).toBeNull()
    expect(readdirSync(join(dir, 'backups'))).toEqual(['inn-2026-01-10.db'])
    expect(validateBackupFile(first!)).toBe(true)
  })

  test('keeps only the newest 30', async () => {
    const dir = tmp()
    const db = openDb(join(dir, 'inn.db'))
    for (let d = 0; d < 35; d++) await dailyBackup(db, join(dir, 'backups'), T0 + d * 24 * H)
    const files = readdirSync(join(dir, 'backups')).sort()
    expect(files).toHaveLength(30)
    expect(files[0]).toBe('inn-2026-01-15.db')
  })

  test('restore replaces data and keeps a safety copy', async () => {
    const dir = tmp()
    const current = join(dir, 'inn.db')
    const db = openDb(current)
    await backupNow(db, join(dir, 'snap.db'))
    db.prepare("insert into guests (full_name, created_at) values ('Later', 0)").run()
    db.close()
    await restoreFrom(current, join(dir, 'snap.db'), join(dir, 'backups'), T0)
    expect(guests(current)).toBe(0)
    expect(readdirSync(join(dir, 'backups')).some((f) => f.startsWith('inn-before-restore-'))).toBe(
      true
    )
  })

  test('restoring a non-database file is rejected and data is untouched', async () => {
    const dir = tmp()
    const current = join(dir, 'inn.db')
    const db = openDb(current)
    db.prepare("insert into guests (full_name, created_at) values ('Keep me', 0)").run()
    db.close()
    writeFileSync(join(dir, 'notes.txt'), 'hello')
    await expect(
      restoreFrom(current, join(dir, 'notes.txt'), join(dir, 'backups'), T0)
    ).rejects.toThrow('Not an inn database')
    expect(guests(current)).toBe(1)
    expect(existsSync(join(dir, 'backups'))).toBe(false)
  })
})
