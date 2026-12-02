import type { Migration } from '../migrate'

/**
 * Slice 135 (P4, decision 1570): the folder on another Mac remembered for a local space, one row per space and Mac. Rows are only
 * inserted or replaced, never deleted. Idempotent like 016.
 */
export const migration017: Migration = {
  version: 17,
  name: 'space_remote_folder',
  up(db) {
    db.exec(
      `CREATE TABLE IF NOT EXISTS space_remote_folders (
         space_path TEXT NOT NULL,
         host_id TEXT NOT NULL,
         remote_path TEXT NOT NULL,
         updated_at TEXT NOT NULL,
         PRIMARY KEY (space_path, host_id)
       )`
    )
  }
}
