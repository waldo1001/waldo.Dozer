import type { Migration } from '../migrate'

/**
 * Slice 68a (decisions 675-695): what a Codex session stores beside the Claunes id: the thread id Codex made, the mode and the reasoning
 * effort. NULL for every row from before and for every Claude session; nothing is backfilled. Each column is guarded as in migration 010.
 */
export const migration011: Migration = {
  version: 11,
  name: 'codex_session',
  up(db) {
    const columns = (db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).map((c) => c.name)
    for (const column of ['codex_thread_id', 'codex_mode', 'effort']) {
      if (!columns.includes(column)) db.exec(`ALTER TABLE sessions ADD COLUMN ${column} TEXT`)
    }
  }
}
