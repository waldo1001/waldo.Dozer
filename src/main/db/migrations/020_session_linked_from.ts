import type { Migration } from '../migrate'

/**
 * Slice 175 (B7): `sessions.linked_from_session_id` is the session that started a linked session (a fresh top-level session in another space).
 * It stays NULL for every other row. Idempotent like 018.
 */
export const migration020: Migration = {
  version: 20,
  name: 'session_linked_from',
  up(db) {
    const has = (table: string, column: string): boolean => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column)
    if (!has('sessions', 'linked_from_session_id')) db.exec('ALTER TABLE sessions ADD COLUMN linked_from_session_id TEXT')
  }
}
