import Database from 'better-sqlite3'
import { migrate } from './schema'
import { seedIfEmpty } from './seed'

export type Db = Database.Database

export function openDb(file: string): Db {
  const db = new Database(file)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  migrate(db)
  seedIfEmpty(db)
  return db
}
