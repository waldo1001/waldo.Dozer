# Slice 10: Transcript parser, redactor and full-text index

Wave 2. Depends on: 01, 09 merged. Decisions: 30, 32, 33. Owns `src/main/archive/index/**`, `src/main/ipc/archive.ts`,
`src/main/db/migrations/002_archive_fts.ts`, `tests/archiveIndex*.test.ts`.

## Goal

Parse archived transcripts (plain or gzipped) into session metadata and searchable text, mask secrets in the index only,
keep `sessions`, `session_tools`, `session_files` and an FTS5 table up to date as the copier adds versions, and serve
`api.archive.search` and `api.archive.status`.

## Facts

`docs/SDK-FACTS.md`, "Transcript JSONL". Unknown line types are skipped. A file may end with a partial line while a
session runs: parse up to the last newline and remember the byte offset so re-indexing is incremental.

## Files

- `src/main/db/migrations/002_archive_fts.ts`: `CREATE VIRTUAL TABLE session_fts USING fts5(session_id UNINDEXED, kind UNINDEXED, text, tokenize='unicode61')`
  where `kind` ∈ `title | user | assistant | tool_input | tool_output`, plus table
  `index_state(source_path TEXT PRIMARY KEY, bytes_indexed INTEGER NOT NULL, indexed_at TEXT NOT NULL)`.
- `src/main/archive/index/parse.ts` (pure, tested): `parseTranscript(lines: Iterable<string>): ParsedSession` with
  `{ sessionId, cwd, startedAt, endedAt, firstPrompt, customTitle, turns (count of non-sidechain human user messages), tools: Record<name, count>, files: Record<path, count> (paths from Read/Edit/Write/MultiEdit inputs), texts: { kind, text }[] }`.
  Tool inputs are indexed as pretty JSON; tool outputs from `toolUseResult` or `tool_result` blocks as text, capped at
  20 kB per block.
- `src/main/archive/index/redact.ts` (pure, tested): `redact(text): string` masks with `[redacted]`: `sk-ant-…` keys,
  `ghp_`/`gho_`/`github_pat_` tokens, `xox[bap]-` Slack tokens, `AKIA[0-9A-Z]{16}`, `Bearer <token>`, JWTs
  (`eyJ…` three dot-separated base64 parts), `-----BEGIN … PRIVATE KEY-----` blocks, `password=…`/`pwd=…`/`token=…`
  values in query strings and env-style lines, `Authorization: …` header values, and connection strings with
  `://user:pass@`. Keep the first 4 characters of a masked token for recognisability.
- `src/main/archive/index/indexer.ts`: `indexFile(archivePath, profileId, attribution)`: reads from `bytes_indexed`,
  parses, upserts the session (title = customTitle ?? first 80 chars of firstPrompt; origin `import` or `external`
  when unknown to the live manager), replaces its `session_tools`/`session_files`, deletes and re-inserts its
  `session_fts` rows, updates `index_state`. `reindexAll()` for a schema change. Gzipped files are streamed through
  `zlib.createGunzip`.
- `src/main/archive/index/search.ts`: `search(query: ArchiveSearchQuery): ArchiveHit[]` using
  `session_fts MATCH ?` with the user text escaped as a phrase per term (`"term"*`), joined with `sessions` for
  filters, `snippet(session_fts, 2, '[[', ']]', '…', 12)`, grouped by session (best rank), ordered by rank then
  `started_at` desc, `limit` default 50. `resumable` = a plain source file still exists at `source_path`.
- `src/main/ipc/archive.ts`: `registerArchive()`: `search`, `status`, and stubs for `replay`/`exportMarkdown` that
  throw "slice 11" until that slice lands.
- Hook into slice 09: the copier exposes `onCopied(cb)`; the indexer subscribes and indexes after every copy; the
  importer's progress plus `pendingFiles` feed `archive:progress` and `status()`.

## Tests

- parseTranscript on a fixture built from the shapes in SDK-FACTS (user, assistant with tool_use, user with tool_result, custom-title, attachment, unknown type), partial last line handling, gzip input.
- redact: every pattern above, plus a negative test that ordinary prose and UUIDs survive.
- indexer: indexes a file, re-indexes only new bytes after growth, replaces rows for a new version, FTS finds a word that appears only in a tool output, the masked token is not findable but its prefix is.
- search: filters by profile and date, snippet markers present, `resumable` false when the source is gone.

## Smoke

Scratch home with the fixture profile from slice 09's smoke; after import, `await window.claunes.archive.search({text:'swift'})`
(or any word present in the copied transcripts) returns hits with snippets. Report the index size versus the archive
size in the final message (the plan's "Known risks").

## Done when

README rules; `registerArchive()` wired; migration 002 registered in `migrations/index.ts`.
