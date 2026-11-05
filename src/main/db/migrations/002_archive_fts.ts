import type { Migration } from '../migrate'

/**
 * Slice 10: the full-text index over archived transcripts.
 *
 * `session_fts` rows get explicit rowids `ord * 2^32 + seq` (ord = the file's number in `index_state`, seq counts
 * its rows; seq 0 is the title row). That makes "delete everything of one session" a rowid range delete, because
 * FTS5 cannot index the UNINDEXED columns and a delete by `session_id` would scan the whole table.
 */
export const migration002: Migration = {
  version: 2,
  name: 'archive_fts',
  up(db) {
    db.exec(`
CREATE VIRTUAL TABLE session_fts USING fts5(session_id UNINDEXED, kind UNINDEXED, text, tokenize='unicode61');
CREATE TABLE index_state (
  source_path TEXT PRIMARY KEY,
  bytes_indexed INTEGER NOT NULL,    -- resume offset: end of the last complete line that was indexed (uncompressed bytes)
  indexed_at TEXT NOT NULL,
  session_id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,       -- archive version that was indexed; a new version replaces the rows
  scanned_bytes INTEGER NOT NULL DEFAULT 0, -- uncompressed bytes read at the last pass, including an unfinished last line
  ord INTEGER NOT NULL UNIQUE,              -- file number, the high part of the FTS rowids
  next_seq INTEGER NOT NULL DEFAULT 1       -- next FTS rowid sequence for this file
);
CREATE INDEX index_state_session ON index_state(session_id);
`)
  }
}
