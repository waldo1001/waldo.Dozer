import type { Migration } from '../migrate'

/**
 * Slice 213a (B2.1): `schedules.provider_mode` is the run mode of a Codex or Copilot schedule (`workspace`, `readOnly`; `ask`, `acceptEdits`,
 * `autopilot`). It stays NULL for every other schedule, whose mode is `permission_mode`. Idempotent like 020.
 */
export const migration022: Migration = {
  version: 22,
  name: 'schedule_provider_mode',
  up(db) {
    const has = (table: string, column: string): boolean => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column)
    if (!has('schedules', 'provider_mode')) db.exec('ALTER TABLE schedules ADD COLUMN provider_mode TEXT')
  }
}
