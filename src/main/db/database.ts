import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import Database from 'better-sqlite3'
import { paths } from '../platform/paths'
import { migrate, type Migration } from './migrate'
import { ALL_MIGRATIONS } from './migrations'

export interface ClaunesDb {
  db: Database.Database
  close(): void
  /** Runs `fn` in one transaction; commits on return, rolls back and rethrows on throw. */
  transaction<T>(fn: () => T): T
}

/** Opens (creating the folder and file if needed), configures and migrates the database. */
export function openDatabase(file: string = paths.database(), migrations: readonly Migration[] = ALL_MIGRATIONS): ClaunesDb {
  mkdirSync(dirname(file), { recursive: true })
  const db = new Database(file)
  try {
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    db.pragma('busy_timeout = 5000')
    migrate(db, migrations)
  } catch (error) {
    db.close()
    throw error
  }
  return {
    db,
    close: () => {
      if (db.open) db.close()
    },
    transaction: <T>(fn: () => T): T => db.transaction(fn)()
  }
}
