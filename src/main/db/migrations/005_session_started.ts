import type { Migration } from '../migrate'

/**
 * Decision 76: a session can be created empty. `started = 0` marks one that never had an SDK process, so it has no
 * transcript and its first message starts it fresh instead of resuming. Every existing row ran, hence the default 1.
 */
export const migration005: Migration = {
  version: 5,
  name: 'session_started',
  up(db) {
    const columns = db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]
    if (!columns.some((c) => c.name === 'started')) db.exec('ALTER TABLE sessions ADD COLUMN started INTEGER NOT NULL DEFAULT 1')
  }
}
