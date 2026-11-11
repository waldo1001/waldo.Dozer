import type { Migration } from '../migrate'

/**
 * Slice 62 (decisions 581-604): the session that started a nested session. NULL for every row from before and for every session that is not
 * nested; nothing is backfilled.
 */
export const migration010: Migration = {
  version: 10,
  name: 'session_parent',
  up(db) {
    const columns = (db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).map((c) => c.name)
    if (!columns.includes('parent_session_id')) db.exec('ALTER TABLE sessions ADD COLUMN parent_session_id TEXT')
  }
}
