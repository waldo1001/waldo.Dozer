import type { Migration } from '../migrate'

/**
 * Slice 212 (B5.1): `schedules.operator_id` names the operator that made a schedule; NULL for every other schedule. Additive and idempotent like
 * 020 and 022 (spec number 022 was taken by 213a; this is the next free number).
 */
export const migration023: Migration = {
  version: 23,
  name: 'schedule_operator',
  up(db) {
    const has = (table: string, column: string): boolean => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column)
    if (!has('schedules', 'operator_id')) db.exec('ALTER TABLE schedules ADD COLUMN operator_id TEXT')
  }
}
