import type { Migration } from '../migrate'

/**
 * Slice 14b (decision 62): the account a session ran under. Its transcript lives in that account's config dir, so a
 * resume must use it even after the profile changed or was deleted. NULL for sessions from before accounts existed.
 */
export const migration003: Migration = {
  version: 3,
  name: 'session_account',
  up(db) {
    const columns = db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]
    if (!columns.some((c) => c.name === 'account_id')) db.exec('ALTER TABLE sessions ADD COLUMN account_id TEXT')
  }
}
