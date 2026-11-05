import type { Migration } from '../migrate'

/**
 * Decisions 77, 78: a space is a project folder. `projects` remembers the profile last used to start a session there and
 * whether the user hid the space. Both are NULL for rows from before; nothing is backfilled (the newest Claunes session's
 * profile is the fallback, see `buildSpaces`).
 */
export const migration006: Migration = {
  version: 6,
  name: 'project_spaces',
  up(db) {
    const columns = (db.prepare('PRAGMA table_info(projects)').all() as { name: string }[]).map((c) => c.name)
    if (!columns.includes('last_profile_id')) db.exec('ALTER TABLE projects ADD COLUMN last_profile_id TEXT')
    if (!columns.includes('hidden_at')) db.exec('ALTER TABLE projects ADD COLUMN hidden_at TEXT')
  }
}
