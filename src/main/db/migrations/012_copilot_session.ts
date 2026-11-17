import type { Migration } from '../migrate'

/**
 * Slice 74a (B6.2): what a Copilot session stores beside the Claunes id: the session id Copilot made and the mode. NULL for every row from
 * before and for every Claude and Codex session; nothing is backfilled. Each column is guarded as in migration 011.
 */
export const migration012: Migration = {
  version: 12,
  name: 'copilot_session',
  up(db) {
    const columns = (db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).map((c) => c.name)
    for (const column of ['copilot_session_id', 'copilot_mode']) {
      if (!columns.includes(column)) db.exec(`ALTER TABLE sessions ADD COLUMN ${column} TEXT`)
    }
  }
}
