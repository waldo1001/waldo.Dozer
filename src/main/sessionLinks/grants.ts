import type { ClaunesDb } from '../db/database'

/** Slice 48 (B3, B13): who may read whom. The link a user typed is the grant (decision 368). */
export interface LinkGrants {
  /** True when the row is new. */
  add(readerId: string, targetId: string, at: string): boolean
  has(readerId: string, targetId: string): boolean
  /** Gives `toReaderId` every target of `fromReaderId` (a handover of the reader). */
  copy(fromReaderId: string, toReaderId: string, at: string): void
}

export function makeLinkGrants(cdb: ClaunesDb): LinkGrants {
  const db = cdb.db
  return {
    add(readerId, targetId, at) {
      return db.prepare('INSERT OR IGNORE INTO session_links (reader_id, target_id, created_at) VALUES (?, ?, ?)').run(readerId, targetId, at).changes > 0
    },
    has(readerId, targetId) {
      return db.prepare('SELECT 1 FROM session_links WHERE reader_id = ? AND target_id = ?').get(readerId, targetId) !== undefined
    },
    copy(fromReaderId, toReaderId, at) {
      db.prepare('INSERT OR IGNORE INTO session_links (reader_id, target_id, created_at) SELECT ?, target_id, ? FROM session_links WHERE reader_id = ?').run(toReaderId, at, fromReaderId)
    }
  }
}
