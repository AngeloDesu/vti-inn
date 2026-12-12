import Database from 'better-sqlite3'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Db } from '../db/open'

const DAILY = /^inn-\d{4}-\d{2}-\d{2}\.db$/
const pad = (n: number): string => String(n).padStart(2, '0')
const dateKey = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export async function backupNow(db: Db, destFile: string): Promise<void> {
  await db.backup(destFile)
}

/** Writes today's backup if missing and prunes old ones. Returns the new file, or null if today's exists. */
export async function dailyBackup(
  db: Db,
  dir: string,
  nowMs = Date.now(),
  keep = 30
): Promise<string | null> {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `inn-${dateKey(nowMs)}.db`)
  if (existsSync(file)) return null
  await backupNow(db, file)
  const old = readdirSync(dir)
    .filter((f) => DAILY.test(f))
    .sort()
  for (const f of old.slice(0, Math.max(0, old.length - keep))) rmSync(join(dir, f))
  return file
}

export const listBackups = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.db'))
        .sort()
        .reverse()
    : []

export function validateBackupFile(file: string): boolean {
  let db: Database.Database | undefined
  try {
    db = new Database(file, { readonly: true, fileMustExist: true })
    const tables = db
      .prepare("select name from sqlite_master where type = 'table' and name in ('stays','rooms')")
      .all()
    return tables.length === 2 && (db.pragma('user_version', { simple: true }) as number) >= 1
  } catch {
    return false
  } finally {
    db?.close()
  }
}

/** The caller must close the live database first and relaunch the app afterwards. */
export async function restoreFrom(
  currentFile: string,
  backupFile: string,
  dir: string,
  nowMs = Date.now()
): Promise<void> {
  if (!validateBackupFile(backupFile)) throw new Error('Not an inn database')
  mkdirSync(dir, { recursive: true })
  if (existsSync(currentFile)) {
    const live = new Database(currentFile)
    await live.backup(join(dir, `inn-before-restore-${dateKey(nowMs)}-${nowMs}.db`))
    live.close()
  }
  for (const ext of ['-wal', '-shm']) rmSync(currentFile + ext, { force: true })
  copyFileSync(backupFile, currentFile)
}
