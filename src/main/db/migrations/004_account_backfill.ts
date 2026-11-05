import type { Migration } from '../migrate'

/**
 * Slice 14a (decision 62): archive files know the ACCOUNT whose config dir holds their transcript (`sessions.account_id`
 * came with slice 14b's migration 003, which this one builds on). `profile_id` stays. Rows written before accounts used
 * the config dir owner's profile id as `profile_id`; a v1 profile became an account with the SAME id (decision 68), so
 * that value is also the account id and backfills both tables.
 */
export const migration004: Migration = {
  version: 4,
  name: 'account_backfill',
  up(db) {
    const has = (table: string): boolean => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === 'account_id')
    if (!has('sessions')) db.exec('ALTER TABLE sessions ADD COLUMN account_id TEXT')
    if (!has('archive_files')) db.exec('ALTER TABLE archive_files ADD COLUMN account_id TEXT')
    db.exec(`
UPDATE sessions SET account_id = profile_id WHERE account_id IS NULL AND profile_id IS NOT NULL;
UPDATE archive_files SET account_id = profile_id WHERE account_id IS NULL AND profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id, status);
`)
  }
}
