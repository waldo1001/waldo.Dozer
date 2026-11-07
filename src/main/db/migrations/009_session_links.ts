import type { Migration } from '../migrate'

/**
 * Slice 48 (decision 376): which session may read which other session. A row is made when the user typed or pasted the target's
 * link into the reader's own message; it lasts as long as the reader exists. Nothing is backfilled.
 */
export const migration009: Migration = {
  version: 9,
  name: 'session_links',
  up(db) {
    db.exec('CREATE TABLE IF NOT EXISTS session_links (reader_id TEXT NOT NULL, target_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (reader_id, target_id))')
  }
}
