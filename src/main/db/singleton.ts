import { openDatabase, type DozerDb } from './database'

let instance: DozerDb | undefined

/** Lazy singleton at `paths.database()` (so `DOZER_HOME` applies). The first call opens and migrates. */
export function getDb(): DozerDb {
  instance ??= openDatabase()
  return instance
}

/** Closes the singleton; the next `getDb()` opens a fresh one. Called on quit and by tests. */
export function closeDb(): void {
  instance?.close()
  instance = undefined
}
