import { openDatabase, type ClaunesDb } from './database'

let instance: ClaunesDb | undefined

/** Lazy singleton at `paths.database()` (so `CLAUNES_HOME` applies). The first call opens and migrates. */
export function getDb(): ClaunesDb {
  instance ??= openDatabase()
  return instance
}

/** Closes the singleton; the next `getDb()` opens a fresh one. Called on quit and by tests. */
export function closeDb(): void {
  instance?.close()
  instance = undefined
}
