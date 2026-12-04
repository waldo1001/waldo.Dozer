import type { Migration } from '../migrate'

/**
 * Slice 152c (C1): `sessions.assistant` marks a Claunes Assistant chat; `sessions.started_by_assistant_id` is the Assistant chat that started a
 * session (set by 152d). Both stay NULL for every other row. Idempotent like 016.
 */
export const migration018: Migration = {
  version: 18,
  name: 'session_assistant',
  up(db) {
    const has = (table: string, column: string): boolean => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column)
    if (!has('sessions', 'assistant')) db.exec('ALTER TABLE sessions ADD COLUMN assistant INTEGER')
    if (!has('sessions', 'started_by_assistant_id')) db.exec('ALTER TABLE sessions ADD COLUMN started_by_assistant_id TEXT')
  }
}
