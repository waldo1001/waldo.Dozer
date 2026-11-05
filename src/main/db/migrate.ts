import type Database from 'better-sqlite3'

export interface Migration {
  version: number
  name: string
  up(db: Database.Database): void
}

/**
 * Applies every migration with a version above the highest recorded one, in order, each inside its own
 * transaction (DDL is transactional in SQLite, so a throwing `up` leaves nothing behind). The list must be
 * strictly increasing; that is checked before anything is applied.
 */
export function migrate(db: Database.Database, migrations: readonly Migration[]): void {
  for (let i = 1; i < migrations.length; i++) {
    if (migrations[i]!.version <= migrations[i - 1]!.version) {
      throw new Error(
        `Migration versions must be strictly increasing: ${migrations[i]!.version} (${migrations[i]!.name}) follows ${migrations[i - 1]!.version}`
      )
    }
  }
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT, applied_at TEXT)'
  )
  const row = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number | null }
  const current = row.v ?? 0
  const record = db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
  for (const m of migrations) {
    if (m.version <= current) continue
    db.transaction(() => {
      m.up(db)
      record.run(m.version, m.name, new Date().toISOString())
    })()
  }
}
