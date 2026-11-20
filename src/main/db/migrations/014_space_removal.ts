import type { Migration } from '../migrate'

/**
 * Slice 90 (decisions 1040-1056): `projects.removed_at` takes a hidden space out of Claunes (Remove, Trash); `sessions.trashed_at`
 * hides a session everywhere after its space was moved to the Trash. No row is ever deleted. Idempotent like 006.
 */
export const migration014: Migration = {
  version: 14,
  name: 'space_removal',
  up(db) {
    const has = (table: string, column: string): boolean => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column)
    if (!has('projects', 'removed_at')) db.exec('ALTER TABLE projects ADD COLUMN removed_at TEXT')
    if (!has('sessions', 'trashed_at')) db.exec('ALTER TABLE sessions ADD COLUMN trashed_at TEXT')
  }
}
