# Slice 01: Database and migrations

Wave 1. Depends on: foundations. Decisions: 8, 30. Owns `src/main/db/**`, `tests/db*.test.ts`.

## Goal

One SQLite database at `paths.database()` opened through a single module, with numbered migrations applied at
startup, WAL mode, and the tables the archive and overview slices need. Profiles are NOT in the database (decision 46:
`profiles.json`), so slice 02 does not depend on this slice.

## Files

- `src/main/db/database.ts`: `openDatabase(file = paths.database()): ClaunesDb`, `ClaunesDb` wraps `better-sqlite3`
  (`db`, `close()`, `transaction(fn)`), sets `journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`.
- `src/main/db/migrate.ts`: `migrate(db, migrations = ALL_MIGRATIONS)`. Table `schema_migrations(version INTEGER PRIMARY KEY, name TEXT, applied_at TEXT)`.
  Applies each `{ version, name, up(db) }` with a version above the current one, inside one transaction per migration, in order, and refuses a list whose versions are not strictly increasing.
- `src/main/db/migrations/001_initial.ts`: the tables below. `src/main/db/migrations/index.ts` exports `ALL_MIGRATIONS` (slice 10 adds `002_archive_fts.ts` there).
- `src/main/db/repositories.ts`: typed access used by other slices (keep it thin):
  `sessionsRepo.upsert(summary)`, `sessionsRepo.get(id)`, `sessionsRepo.list({ profileId?, status? })`, `sessionsRepo.setStatus(id, status, waitingKind, needsMeSince)`, `sessionsRepo.setTitle(id, title, source)`, `sessionsRepo.markRead(id)`,
  `projectsRepo.touch(path)` (insert or update `last_used_at`), `projectsRepo.recent(limit)`,
  `archiveFilesRepo.upsert(row)`, `archiveFilesRepo.bySource(sourcePath)`.

## Schema (001)

```sql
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
```

## Tests (write first)

- opens a database in a temp dir and creates the file; a second open is a no-op (`schema_migrations` has one row).
- `migrate` applies only versions above the current, in order, and records names.
- `migrate` rolls back a failing migration (throw inside `up`) and leaves `schema_migrations` unchanged.
- `migrate` rejects a non-increasing version list.
- `sessionsRepo.upsert` then `get` round-trips a `SessionSummary`; `list({status:'waiting'})` filters; `markRead` clears `unread` and `needs_me_since`.
- `projectsRepo.touch` twice keeps one row and bumps `last_used_at`; `recent(2)` orders newest first.
- `archiveFilesRepo.upsert` with the same `source_path` and a new `version` keeps both rows.

## Smoke

`npm run build` and `CLAUNES_HOME=$(mktemp -d) npm run dev` start without errors and create `claunes.db` under that folder.

## Done when

All rules in README.md plus: `openDatabase()` is called from `src/main/index.ts` at startup through a new
`src/main/db/index.ts` export `getDb()` (lazy singleton), and `STATUS.md` says done.
