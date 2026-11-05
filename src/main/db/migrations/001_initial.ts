import type { Migration } from '../migrate'

// Decision 46: profiles are NOT here (profiles.json). Sessions and the archive are.
export const migration001: Migration = {
  version: 1,
  name: 'initial',
  up(db) {
    db.exec(`
CREATE TABLE projects (id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, last_used_at TEXT NOT NULL);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,               -- Claude Code session id
  profile_id TEXT,                   -- NULL for imported transcripts with unknown account (decision 30)
  project_path TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  title_source TEXT NOT NULL DEFAULT 'first_message',
  origin TEXT NOT NULL,              -- claunes | external | import
  attribution TEXT NOT NULL DEFAULT 'exact',
  status TEXT NOT NULL,              -- SessionStatus
  waiting_kind TEXT,
  unread INTEGER NOT NULL DEFAULT 0,
  needs_me_since TEXT,
  model TEXT,
  permission_mode TEXT NOT NULL DEFAULT 'default',
  started_at TEXT NOT NULL,
  ended_at TEXT,
  turns INTEGER NOT NULL DEFAULT 0,
  last_read_at TEXT,
  done_at TEXT
);
CREATE INDEX sessions_profile ON sessions(profile_id, status);
CREATE TABLE session_tools (session_id TEXT NOT NULL, tool TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (session_id, tool));
CREATE TABLE session_files (session_id TEXT NOT NULL, path TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (session_id, path));
CREATE TABLE archive_files (
  id INTEGER PRIMARY KEY,
  session_id TEXT NOT NULL,
  profile_id TEXT,
  source_path TEXT NOT NULL,         -- absolute path in the config dir
  archive_path TEXT NOT NULL,        -- absolute path under paths.archive()
  version INTEGER NOT NULL DEFAULT 1,
  bytes_copied INTEGER NOT NULL,
  source_size INTEGER NOT NULL,
  source_mtime TEXT NOT NULL,
  compressed INTEGER NOT NULL DEFAULT 0,
  copied_at TEXT NOT NULL,
  UNIQUE (source_path, version)
);
CREATE TABLE retros (id TEXT PRIMARY KEY, profile_id TEXT, note_path TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE retro_sessions (retro_id TEXT NOT NULL, session_id TEXT NOT NULL, PRIMARY KEY (retro_id, session_id));
`)
  }
}
