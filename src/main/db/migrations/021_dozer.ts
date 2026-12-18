import type { Migration } from '../migrate'

/**
 * Slice 190e (rule 3, decision 2137): `sessions.origin` held the literal of the old name for a session started in the app. It is `dozer` now, and every reader
 * says so. The two other origins (`external`, `import`) stay. Runs once; a second run finds no row to change.
 */
export const migration021: Migration = {
  version: 21,
  name: 'dozer',
  up(db) {
    db.exec("UPDATE sessions SET origin = 'dozer' WHERE origin = 'claunes'")
  }
}
