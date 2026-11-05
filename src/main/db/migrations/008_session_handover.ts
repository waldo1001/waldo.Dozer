import type { Migration } from '../migrate'

/**
 * Decision 90 (slice 22): a session can continue another one on a different account (`continued_from_id`) and can be out
 * of usage (`usage_limit`, the JSON of `UsageLimit`). Both are NULL for rows from before; nothing is backfilled.
 */
export const migration008: Migration = {
  version: 8,
  name: 'session_handover',
  up(db) {
    const columns = (db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).map((c) => c.name)
    if (!columns.includes('continued_from_id')) db.exec('ALTER TABLE sessions ADD COLUMN continued_from_id TEXT')
    if (!columns.includes('usage_limit')) db.exec('ALTER TABLE sessions ADD COLUMN usage_limit TEXT')
  }
}
