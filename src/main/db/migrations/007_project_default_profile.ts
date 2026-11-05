import type { Migration } from '../migrate'

/**
 * Decision 88: a space can pin a default profile for the New session dialog. NULL for rows from before; nothing is
 * backfilled. The value may name a profile that is deleted later: `buildSpaces` reads that as no pin.
 */
export const migration007: Migration = {
  version: 7,
  name: 'project_default_profile',
  up(db) {
    const columns = (db.prepare('PRAGMA table_info(projects)').all() as { name: string }[]).map((c) => c.name)
    if (!columns.includes('default_profile_id')) db.exec('ALTER TABLE projects ADD COLUMN default_profile_id TEXT')
  }
}
