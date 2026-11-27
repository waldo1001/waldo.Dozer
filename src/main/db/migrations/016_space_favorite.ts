import type { Migration } from '../migrate'

/**
 * Slice 102 (P4): `projects.favorite_at` marks a space as a favorite (the moment it was added). No row is deleted.
 * Idempotent like 014.
 */
export const migration016: Migration = {
  version: 16,
  name: 'space_favorite',
  up(db) {
    const has = (table: string, column: string): boolean => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column)
    if (!has('projects', 'favorite_at')) db.exec('ALTER TABLE projects ADD COLUMN favorite_at TEXT')
  }
}
