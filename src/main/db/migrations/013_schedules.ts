import type { Migration } from '../migrate'

/**
 * Slice 88a (B1): scheduled prompts. `schedules` and `schedule_runs` are new; `sessions` gets the run's schedule id, whether it found
 * news and its one-line summary. Nothing is backfilled and nothing is ever hard-deleted (a deleted schedule gets `deleted_at`).
 * Each `sessions` column is guarded as in migration 012.
 */
export const migration013: Migration = {
  version: 13,
  name: 'schedules',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS schedules (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        prompt TEXT NOT NULL,
        cron TEXT NOT NULL,
        permission_mode TEXT NOT NULL,
        model TEXT,
        profile_id TEXT NOT NULL,
        project_path TEXT NOT NULL,
        source_session_id TEXT,
        paused INTEGER NOT NULL DEFAULT 0,
        deleted_at TEXT,
        last_slot_at TEXT,
        attention TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS schedule_runs (
        id TEXT PRIMARY KEY,
        schedule_id TEXT NOT NULL,
        slot_at TEXT NOT NULL,
        kind TEXT NOT NULL,
        outcome TEXT NOT NULL,
        reason TEXT,
        session_id TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS schedule_runs_by_schedule ON schedule_runs(schedule_id, created_at);
    `)
    const columns = (db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).map((c) => c.name)
    const wanted: Array<[string, string]> = [
      ['schedule_id', 'TEXT'],
      ['run_news', 'INTEGER'],
      ['run_summary', 'TEXT']
    ]
    for (const [column, type] of wanted) {
      if (!columns.includes(column)) db.exec(`ALTER TABLE sessions ADD COLUMN ${column} ${type}`)
    }
  }
}
