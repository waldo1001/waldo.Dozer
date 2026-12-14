import type { Migration } from '../migrate'

/**
 * Slice 169a (A1.5, P3, P19): the 24-hour history of session states (session id, state, time; no title, text or path).
 * No foreign key: a row may outlive its session for up to 24 h. Idempotent.
 */
export const migration019: Migration = {
  version: 19,
  name: 'session_states',
  up(db) {
    db.exec('CREATE TABLE IF NOT EXISTS session_states (session_id TEXT NOT NULL, state TEXT NOT NULL, at TEXT NOT NULL)')
    db.exec('CREATE INDEX IF NOT EXISTS session_states_at ON session_states (at)')
    db.exec('CREATE INDEX IF NOT EXISTS session_states_session ON session_states (session_id, at)')
  }
}
