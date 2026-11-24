import type { Migration } from '../migrate'

/**
 * Slice 97 (B1.4, decisions 1127-1148): `sessions.tokens`, the input plus output tokens of a session (cache excluded). NULL means never
 * reported; nothing is backfilled. Idempotent like 006.
 */
export const migration015: Migration = {
  version: 15,
  name: 'session_tokens',
  up(db) {
    const has = (db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).some((c) => c.name === 'tokens')
    if (!has) db.exec('ALTER TABLE sessions ADD COLUMN tokens INTEGER')
  }
}
