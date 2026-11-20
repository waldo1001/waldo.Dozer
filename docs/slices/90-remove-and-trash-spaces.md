---
slice: 90
title: Remove and trash hidden spaces
parts: 90a, 90b
depends: 30, 57, 88
notWith: 89
owns.90a: src/main/db/migrations/014_space_removal.ts, src/main/spaces/deleteSpace.ts, src/main/spaces/deleteGuard.ts, src/main/spaces/gitCheck.ts, tests/spacesDelete.test.ts, tests/spacesDeleteGuard.test.ts, tests/spacesGitCheck.test.ts, tests/spacesTrashedSessions.test.ts
edits.90a: src/main/db/migrations/index.ts, src/main/db/repositories.ts, src/main/spaces/buildSpaces.ts, src/main/spaces/service.ts, src/main/spaces/instance.ts, src/main/archive/index/indexer.ts, src/main/archive/index/search.ts, src/main/ipc/sessions.ts, src/shared/contracts.ts, tests/spacesBuild.test.ts
owns.90b: src/renderer/src/spaces/HiddenSpaceRow.tsx, src/renderer/src/spaces/deleteModel.ts, tests/spacesDeleteModel.test.ts
edits.90b: src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/spaces/useSpaces.ts, src/renderer/src/spaces/HistoryRoute.tsx, src/renderer/src/spaces/spaces.css, src/renderer/src/overview/OverviewProvider.tsx, src/renderer/src/workspace/WorkspaceRoute.tsx
---

# Slice 90: Remove and trash hidden spaces

`queued`, released (decisions 1040-1056). Depends on: 30 (spaces are repos), 57 (`runGit`), 88 (schedules), all done. Decisions: 30, 62, 63, 69, 77, 78, 92,
112, 1040-1056 (P1-P17 below). Never beside 89 (both edit `SpacesSection.tsx`). 90a is main only, 90b is renderer only and comes after 90a.

## Goal

A row under "Hidden spaces" gets three actions: `Unhide` (today's `Show`), `Remove` and `Trash`. Remove takes the space out of Claunes and
changes nothing on disk. Trash moves the project folder and the archive copies of its sessions to the macOS Trash and hides those sessions
everywhere in Claunes.

Out of scope: any action on a visible space (the `…` menu is unchanged), emptying the Trash, putting anything back from the Trash, a list of
removed spaces, touching an account's config dir, `~/.claude`, `~/.codex` or `~/.copilot`, deleting database rows.

## Verified against the code (2026-11-20, commit 0285e17)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A space is computed, not stored: rule 2 (a Claunes session or a `projects` row with `last_used_at`) or a repo root. | `src/main/spaces/buildSpaces.ts:92-103` | Deleting the `projects` row would not remove a space. Remove is a flag that `buildSpaces` obeys. |
| Hide is `projects.hidden_at`; `touch()` (every start) sets it to NULL. | `src/main/db/repositories.ts:245-250, 276-281` | `removed_at` follows the same pattern, cleared by `touch()`. |
| `recordStart` is called only from the IPC `start` and `continueOnAccount`. | `grep -rn recordStart src/main`: `src/main/ipc/sessions.ts:32, 86` | A scheduled run or outside history never brings a removed space back (P9). |
| `buildSpaces` reads `SessionSummary[]` from `deps.sessions.list()`. | `src/main/spaces/service.ts:36`, `src/main/spaces/instance.ts:17` | Filtering trashed sessions in `sessionsRepo.list()` removes them from spaces. |
| `sessionManager().list()` is `repository.list()`; IPC `sessions.list` returns it. | `src/main/sessions/manager.ts:381-383`, `src/main/ipc/sessions.ts:26` | The same filter covers the renderer's first load. |
| The renderer loads `summaries` once and then only upserts on `session:summary`. | `src/renderer/src/overview/OverviewProvider.tsx:84-94` | After a Trash the renderer must drop the trashed sessions from its own list (B9). |
| `upsert` names its columns from `SESSION_COLUMNS` in INSERT and in `ON CONFLICT DO UPDATE`. | `src/main/db/repositories.ts:49-50, 114-125` | `trashed_at` is added to the SELECT list only, never to the upsert, so no upsert can clear it. |
| Archive search joins `sessions s` and builds a `where` list; the listing query too. | `src/main/archive/index/search.ts:60-101` | One more `where` entry hides trashed sessions from both. |
| The indexer resolves `sessionId` before it reads the file and returns early for an unchanged file. | `src/main/archive/index/indexer.ts:127-148` | The trashed check goes right after `sessionId` is known. |
| A session's archive copies are in `archive_files` (`session_id`, `archive_path`), mirrored from the manifest. | `src/main/db/migrations/001_initial.ts:33-46`, `src/main/archive/index/service.ts:146`, `src/main/handover/source.ts:41` | Trash finds the files with one query. |
| An `archive_files` row may name the plain file after it was gzipped, or the reverse. | `src/main/archive/replay.ts:197-202` | Trash tries `archive_path`, the name without `.gz`, and that name plus `.gz`. |
| The copier skips a source whose size and mtime match the manifest's last entry; it copies a new version only when the source changes. | `src/main/archive/copy/copier.ts:206-209, 232-237` | Manifest entries stay; an unchanged original is not copied again (P16). |
| `moveToTrash(path)` wraps `shell.trashItem`, Electron imported lazily. | `src/main/profiles/trash.ts:1-5` | Reused as the default trash function. |
| `runGit(cwd, args, { timeoutMs, maxBytes })` never throws; result `ok`, `missing` or `failed`. | `src/main/git/run.ts:7, 54` | The git check uses it; no new process code. |
| Schedules: `store.list()` returns every schedule, deleted included, with `projectPath` and `deletedAt`. | `src/main/schedules/store.ts:34-36, 99-102` | The schedule block filters `deletedAt === null`. |
| `paths.archive()` is `<CLAUNES_HOME>/archive`. | `src/main/platform/paths.ts:40` | Only files inside it are ever moved. |
| The Hidden rows are rendered inline in `SpacesSection`, button text `Show`. | `src/renderer/src/spaces/SpacesSection.tsx:214-234` | 90b replaces that block with `HiddenSpaceRow`. |
| Unknown session texts: `This session is not in the list.` | `src/renderer/src/spaces/HistoryRoute.tsx:53`, `src/renderer/src/workspace/WorkspaceRoute.tsx:50` | Both get the trashed message (B10). |
| Only five files name `hideSpace`; the bridge is generic. | `grep -rln hideSpace src` | New IPC methods need `contracts.ts` and `ipc/sessions.ts` only; preload is untouched. |
| The newest migration is 013. | `src/main/db/migrations/index.ts:14, 30` | This slice adds 014. |

## Behaviour

### B1. Data (90a, `src/main/db/migrations/014_space_removal.ts`)

Migration 14, name `space_removal`, idempotent like 006: `ALTER TABLE projects ADD COLUMN removed_at TEXT` and
`ALTER TABLE sessions ADD COLUMN trashed_at TEXT`, each only when `PRAGMA table_info` does not list the column. Register it in
`migrations/index.ts`.

### B2. Repositories (90a, `src/main/db/repositories.ts`)

1. `ProjectRecord` gets `removedAt: IsoDate | null`; `projects.list()` selects `removed_at`.
2. `projects.touch()` adds `removed_at = NULL` to its `ON CONFLICT` update.
3. `projects.setRemoved(path, at)`: `INSERT ... (path, last_used_at, removed_at) VALUES (@path, '', @at) ON CONFLICT(path) DO UPDATE SET removed_at = excluded.removed_at`.
4. `projects.setRemovedInside(path, at)`: `UPDATE projects SET removed_at = @at WHERE path = @path OR substr(path, 1, length(@path) + 1) = @path || '/'`.
5. `SessionRow` gets `trashed_at`; the SELECT list gets it; `toSummary` sets `trashedAt` only when not NULL. The INSERT and the
   `ON CONFLICT` update of `upsert` do not name it.
6. `sessions.list()` always adds `trashed_at IS NULL` to its `where`. `sessions.get(id)`, `findByCodexThread` and `findByCopilotSession` are
   unchanged and return a trashed row with `trashedAt`.
7. `sessions.inFolder(path): SessionSummary[]`: not trashed, `project_path = @path OR substr(project_path, 1, length(@path) + 1) = @path || '/'`.
8. `sessions.setTrashed(ids: string[], at: IsoDate): void`: `UPDATE sessions SET trashed_at = ? WHERE id = ?` per id, inside the caller's transaction.

### B3. Spaces list (90a, `src/main/spaces/buildSpaces.ts`)

`SpaceProject` gets `removedAt: IsoDate | null`. In the final loop over `kept`, a path whose project has `removedAt != null` is skipped. It
is skipped whatever kept it (rule 2, repo root, a rolled-up worktree). Nothing else changes.

### B4. Guard (90a, `src/main/spaces/deleteGuard.ts`)

`trashRefusal(path, deps)` returns `'This folder cannot be moved to the Trash.'` or null. Both sides are resolved with `resolveDeep`
(`src/main/platform/homeGuard.ts:32`) and compared lowercased on whole path segments. It refuses when the path:

- is `/`, or is the home folder (`os.homedir()`), or is an ancestor of the home folder;
- equals, contains or lies inside one of: `claunesHome()`, `~/.claude`, `~/.codex`, `~/.copilot`, `~/.clauth`;
- equals or contains the app bundle `CLAUNES_AGENTS_APP` when that variable is set, or `process.execPath`;
- is the chat folder (`chatFolder()`), which is inside `claunesHome()` anyway;
- exists and `lstat` says it is not a directory (a symlink is never trashed).

### B5. States for the rows (90a, `src/main/spaces/deleteSpace.ts`, `deleteStates`)

For every space of `list()` with `hidden === true`, in this order:

| Field | Value |
|---|---|
| `sessions` | `sessions.inFolder(path).length` (scheduled runs and sub-folders count) |
| `folderExists` | `lstat(path)` succeeds |
| `removeBlock` | `'Mark its open sessions Done first'` when the space's `active.length > 0`, else null |
| `trashBlock` | first that applies: the text of B4; `'Mark its open sessions Done first'` when a session of `inFolder` has `origin === 'claunes'` and `status !== 'done'`; `'A schedule runs here: delete it first'` when a schedule with `deletedAt === null` has `projectPath` equal to the folder or inside it; `'Nothing to move to the Trash'` when `!folderExists && sessions === 0`; else null |

### B6. Git check (90a, `src/main/spaces/gitCheck.ts`, `spaceGitCheck(path)`)

1. `<path>/.git` does not exist: `{ kind: 'none' }`. No git process.
2. `runGit(path, [...HARDEN, 'status', '--porcelain'], { timeoutMs: 5000, maxBytes: 1_000_000 })`; `changes` = number of non-empty lines.
3. `runGit(path, [...HARDEN, 'rev-list', '--count', '--branches', '--not', '--remotes'], { timeoutMs: 5000, maxBytes: 100 })`; `unpushed` = the
   integer of the output.
4. Either call not `ok`, truncated, or an output that is not an integer in step 3: `{ kind: 'failed' }`. Else `{ kind: 'ok', changes, unpushed }`.

### B7. Remove (90a, `deleteSpace.ts`, `removeSpace(path)`)

1. `assertFolder(path)` (export it from `service.ts`).
2. The path is not a listed space with `hidden === true`: throw `'Hide the space first'`.
3. `removeBlock` of B5 is not null: throw that text.
4. `projects.setRemoved(path, now)`. Nothing else is written, moved or flagged; `hidden_at` stays.

### B8. Trash (90a, `deleteSpace.ts`, `trashSpace(path)`)

Steps 1-3 as B7 with `trashBlock`. Then:

4. **Folder.** When `folderExists`: `deps.moveToTrash(path)`. A rejection throws `Could not move <name> to the Trash: <reason>`, with `<name>`
   the folder basename and `<reason>` the error message cut to 200 characters. Nothing has changed.
5. **Sessions.** `ids` = the ids of `sessions.inFolder(path)`, read before step 4.
6. **Files.** `SELECT DISTINCT archive_path FROM archive_files WHERE session_id = ?` per id. For each row the candidates are `archive_path`,
   the name without `.gz`, and that name plus `.gz`; every candidate that is a regular file (`lstat`) is taken once. A file that is not inside
   `paths.archive()` counts as failed and is not touched.
7. **Staging.** With at least one file: create `<CLAUNES_HOME>/trash-staging/<name> chat history <YYYY-MM-DD HHmm>/` (local time, mode 0700;
   when it exists append ` 2`, ` 3`, ...). Move each file with `fs.rename` to the same relative path it had under `paths.archive()`, creating
   folders as needed. A rename that fails counts as failed; the file stays where it was.
8. **History to the Trash.** `deps.moveToTrash(<staging folder>)`. When that rejects, rename every staged file back to its origin and count all
   of them as failed. An empty `trash-staging` folder is removed with `fs.rmdir` (it never holds data at that point; `rmdir` fails on a
   non-empty folder, which is left).
9. **Database**, one transaction, also when files failed: `sessions.setTrashed(ids, now)`, `projects.setRemoved(path, now)`,
   `projects.setRemovedInside(path, now)`.
10. Return `{ failedHistoryFiles }`. Log one `info` line with the folder name and the three counts, never a file's contents.

No row is deleted. `session_fts`, `index_state`, `archive_files`, `session_tools`, `session_files` and the manifest are not touched.

### B9. Trashed sessions (90a)

1. `src/main/archive/index/indexer.ts`, `run`: right after `sessionId` is computed, `if (sessions.get(sessionId)?.trashedAt) return { status: 'unchanged', bytesRead: 0, scannedBytes: 0, linesParsed: 0, skippedLines: 0, maxSliceMs: 0, slices: 0 }`. This also holds after a full rebuild.
2. `src/main/archive/index/search.ts`: `where.push('s.trashed_at IS NULL')` once, before the `listing` branch, so search and listing both skip them.
3. IPC `sessions.trashedAt(id)`: `sessionsRepo.get(id)?.trashedAt ?? null`.

### B10. The rows (90b, `src/renderer/src/spaces/HiddenSpaceRow.tsx`, `deleteModel.ts`)

`SpacesSection` renders `<HiddenSpaceRow>` per hidden space in place of the inline block. States come from `api.sessions.spaceDeleteStates()`,
loaded when the Hidden group opens and after every spaces refresh while it is open. Until loaded, Remove and Trash are disabled without a tooltip.

| State of the row | What it shows |
|---|---|
| idle | name (and the path hint as today), then text buttons `Unhide` `Remove` `Trash`. A blocked button is `disabled` with the block text as `title`. |
| confirm remove | `Remove <name> from Claunes? The folder and its history stay.` then `Remove` `Cancel` |
| confirm trash | the question of the table below, the git line when there is one, then `Move to Trash` `Cancel` |
| working | the confirm text with both buttons disabled |
| error | the thrown message in `.sp-error`, then `Cancel` |
| after a Trash with `failedHistoryFiles > 0` | the row is gone; the Hidden group shows one line `<n> history files could not be moved` (`1 history file could not be moved`) until the group is closed |

Trash question, `trashQuestion(name, state)` in `deleteModel.ts`, with `<n> sessions` as `1 session` for one:

| Folder | Sessions | Text |
|---|---|---|
| exists | 0 | `Move <name> to the Trash?` |
| exists | n > 0 | `Move <name> and its <n> sessions to the Trash?` |
| gone | n > 0 | `The folder is already gone. Move its <n> sessions to the Trash?` |

Git line, `gitWarning(check)`, class `.sp-warning`, loaded with `api.sessions.spaceGitCheck(path)` when the trash confirm opens (the confirm
shows at once; the line appears when the check returns; `Move to Trash` is enabled meanwhile): `none` and `ok` with both counts 0 give no line;
`ok` joins the non-zero parts with `, `: `<n> uncommitted changes` (`1 uncommitted change`), `<n> commits not pushed` (`1 commit not pushed`);
`failed` gives `Could not check git.`. Not asked when the folder is gone.

Only one row is in a confirm at a time. Escape, a mousedown outside the row, and `Cancel` return it to idle. `Remove` and `Move to Trash` are
plain buttons; no default focus on them.

### B11. After the action (90b)

1. `useSpaces` gets `remove(path)` and `trash(path)`; both await the IPC call, then `load()`. `OverviewProvider` exposes them as `removeSpace`
   and `trashSpace`.
2. After a successful `trashSpace(path)`, `OverviewProvider` drops from `summaries` every session whose `projectPath` equals the folder or
   starts with it plus `/` (`droppedByTrash(summaries, path)` in `deleteModel.ts`).
3. `HistoryRoute` and `WorkspaceRoute`: where they would show `This session is not in the list.`, first ask `api.sessions.trashedAt(id)`; a
   date shows `This session was moved to the Trash on <date>.` with the same `Back` button, `<date>` from
   `toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })` (`20 Nov 2026`). While asking, nothing is shown.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export interface SessionSummary { /* ... */ trashedAt?: IsoDate }

export interface SpaceDeleteState {
  sessions: number
  folderExists: boolean
  removeBlock: string | null
  trashBlock: string | null
}
export type SpaceGitCheck = { kind: 'none' } | { kind: 'ok'; changes: number; unpushed: number } | { kind: 'failed' }

// in the `sessions` group
spaceDeleteStates(): Promise<Record<string, SpaceDeleteState>>
spaceGitCheck(path: string): Promise<SpaceGitCheck>
removeSpace(path: string): Promise<void>
trashSpace(path: string): Promise<{ failedHistoryFiles: number }>
trashedAt(sessionId: SessionId): Promise<IsoDate | null>
```

```ts
// src/main/spaces/deleteSpace.ts
export interface DeleteSpaceDeps {
  spaces: { list(): Space[] }
  sessions: { inFolder(path: string): SessionSummary[]; setTrashed(ids: string[], at: string): void }
  projects: { setRemoved(path: string, at: string): void; setRemovedInside(path: string, at: string): void }
  schedules: () => { projectPath: string; deletedAt: string | null }[]
  archiveFilesOf: (sessionId: string) => string[]
  transaction: (fn: () => void) => void
  archiveRoot: string
  stagingRoot: string
  refusal: (path: string) => string | null
  moveToTrash: (path: string) => Promise<void>
  now?: () => Date
}
export function createDeleteSpace(deps: DeleteSpaceDeps): {
  states(): Promise<Record<string, SpaceDeleteState>>
  remove(path: string): Promise<void>
  trash(path: string): Promise<{ failedHistoryFiles: number }>
}

// src/main/spaces/deleteGuard.ts
export function trashRefusal(path: string, deps: { home: string; protectedDirs: string[]; appPaths: string[]; realpath?: (p: string) => string; lstat?: (p: string) => { isDirectory(): boolean } | null }): string | null

// src/main/spaces/gitCheck.ts
export function spaceGitCheck(path: string, deps?: { git?: string; path?: string }): Promise<SpaceGitCheck>

// src/renderer/src/spaces/deleteModel.ts
export function trashQuestion(name: string, state: Pick<SpaceDeleteState, 'sessions' | 'folderExists'>): string
export function gitWarning(check: SpaceGitCheck | null): string | null
export function failedFilesNote(n: number): string | null
export function droppedByTrash(summaries: readonly SessionSummary[], path: string): SessionSummary[]
```

`src/main/spaces/instance.ts` builds the one instance (`deleteSpace()`), with `stagingRoot` = `join(claunesHome(), 'trash-staging')` and
`moveToTrash` from `src/main/profiles/trash.ts`. Test seam (P17): when `CLAUNES_TRASH_DIR` is set to an absolute path AND `CLAUNES_TEST_COPY`
is `1`, `moveToTrash` is instead `fs.rename(path, join(CLAUNES_TRASH_DIR, basename(path)))`; in any other launch the variable is ignored.

## Decisions

Followed: 77, 78 (hide), 92 (no Hidden group while filtered), 112 (what a space is), 62, 63, 69 (nothing is written into a config dir: unchanged).
Refined when released: 30 ("keep forever, never auto-delete" stays; a user's Trash is the one way an archive copy leaves the archive) and the
safety rule "archive code only copies" (the Trash of a space moves archive copies; nothing else does).

| # | Choice | waldo's answer (2026-11-20) |
|---|---|---|
| P1 (1040) | What delete means | Two actions. Remove forgets the space and changes nothing on disk. Trash moves the folder and the chat history to the macOS Trash. |
| P2 (1041) | Where | Only on the rows under Hidden spaces. |
| P3 (1042) | Confirmation | Inline in the row, no modal. |
| P4 (1043) | Live session | Remove and Trash are disabled: `Mark its open sessions Done first`. |
| P5 (1044) | Which history | The Claunes archive copies only. Account config dirs and `~/.claude` are never touched. |
| P6 (1045) | Database | Sessions get `trashed_at` and disappear everywhere; no row is deleted. |
| P7 (1046) | Git | A warning line in the confirm; Trash stays possible. |
| P8 (1047) | Labels | `Unhide` · `Remove` · `Trash`. |
| P9 (1048) | Remove, way back | Only a session started from Claunes in that folder; outside history never brings it back. |
| P10 (1049) | Trash scope | Every session of the folder and of any folder inside it. |
| P11 (1050) | Schedules | A not-deleted schedule in the folder disables Trash: `A schedule runs here: delete it first`. |
| P12 (1051) | In the Trash | The history as one folder `<name> chat history <date>`, beside the project folder. |
| P13 (1052) | Failure | Folder first; a failing folder changes nothing; failing history files are reported and the sessions are flagged anyway. |
| P14 (1053) | Folder already gone | Trash moves the history only. |
| P15 (1054) | Opening a trashed session | `This session was moved to the Trash on <date>.` |
| P16 (1055) | Details accepted | The confirm and tooltip texts, the folders Trash refuses (B4), a trashed space is also removed, the indexer skips trashed sessions, the manifest keeps its entries, the history folder name. |
| P17 (1056) | Details found while writing, accepted | Main refuses a space that is not hidden (`Hide the space first`); `Nothing to move to the Trash` and `Move <name> to the Trash?`; the staging folder `<CLAUNES_HOME>/trash-staging` with rename-back when its trash fails; the failed-files note; the two git commands of B6 (no remote: every commit counts as not pushed); `CLAUNES_TRASH_DIR` only in a test copy; parts 90a then 90b, never beside 89. |

## Tests (Red first)

90a:

- `tests/spacesBuild.test.ts`: a repo-root space with a `projects` row `removedAt` set; `buildSpaces` returns no space for it.
- `tests/spacesBuild.test.ts`: a removed space with a Done Claunes session (rule 2); still not listed.
- `tests/spacesDelete.test.ts` (temp DB, temp dirs, fake `moveToTrash` recording calls): `touch(path)` after `setRemoved`; `projects.list()` shows `removedAt === null`.
- same file: `remove` on a visible space rejects `Hide the space first`; on a hidden space with an active session rejects `Mark its open sessions Done first`; on a hidden idle space sets `removedAt` and calls `moveToTrash` zero times.
- same file: `trash` on a folder with two sessions and three archive files (one named in `archive_files` without `.gz` while only the `.gz` exists): `moveToTrash` is called with the folder first and the staging folder second; the staging folder held the three files at their relative paths; both sessions have `trashedAt`; result `{ failedHistoryFiles: 0 }`.
- same file: a session in `<folder>/sub` is trashed too; a session in `<folder>-other` is not.
- same file: `moveToTrash` rejects for the folder; the call rejects with `Could not move <name> to the Trash: ...`; no session is flagged, no file moved, `removedAt` null.
- same file: `moveToTrash` rejects for the staging folder; the files are back at their origin, sessions flagged, result `failedHistoryFiles: 3`.
- same file: an `archive_files` row outside `archiveRoot`; that file is untouched and counted as failed.
- same file: folder missing, two sessions; `moveToTrash` called once (staging), sessions flagged.
- same file: a schedule with `deletedAt === null` inside the folder; `trash` rejects `A schedule runs here: delete it first`; with `deletedAt` set it goes through.
- same file: `states()` returns the four fields for hidden spaces only, and `trashBlock === 'Nothing to move to the Trash'` for a gone folder without sessions.
- `tests/spacesDeleteGuard.test.ts`: `trashRefusal` refuses `/`, the home, an ancestor of the home, `claunesHome`, a folder inside it, a folder containing it, the app path, a symlink; returns null for a plain scratch folder.
- `tests/spacesGitCheck.test.ts` (a scratch repo made with the real `git` in a temp dir): no `.git` gives `none`; one untracked file and one unpushed commit give `{ kind: 'ok', changes: 1, unpushed: 1 }`; `deps.git` pointing at a script that exits 1 gives `failed`.
- `tests/spacesTrashedSessions.test.ts`: after `setTrashed`, `sessions.list()` omits the row, `get(id)` returns it with `trashedAt`; an `upsert` of the same id leaves `trashed_at` set.
- same file: archive search by text and the listing by `projectPath` both omit a trashed session.
- same file: the indexer run on an archive file of a trashed session returns `unchanged` and writes no `session_fts` row.

90b:

- `tests/spacesDeleteModel.test.ts`: `trashQuestion` for the three rows of the table plus the singular; `gitWarning` for `null`, `none`, `ok` 0/0, `ok` 3/0, `ok` 1/1, `failed`; `failedFilesNote(0)`, `(1)`, `(4)`; `droppedByTrash` keeps `/a/b-other` and drops `/a/b` and `/a/b/sub`.

**Mutation (90a), `inFolder-prefix`:** in `sessions.inFolder` replace `= @path || '/'` by `= @path`. The test "a session in `<folder>-other` is not"
in `tests/spacesDelete.test.ts` must fail (or the sub-folder test, depending on the direction): a trash of `Spike` must never take `Spike4`.

**Mutation (90b), `drop-prefix`:** in `droppedByTrash` compare with `startsWith(path)` without the `/`; the `/a/b-other` assertion must fail.

## Smoke

Fake SDK, scratch home, scratch trash; the real Trash is never used.

```
H=$(mktemp -d); T=$(mktemp -d); P=$(mktemp -d)/Test-Spike; mkdir -p "$P"
scripts/build-app-copy.sh --adhoc          # prints the bundle path; use it as SMOKE_APP
CLAUNES_HOME=$H CLAUNES_TRASH_DIR=$T CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_APP="<bundle>" scripts/smoke.sh 9341
```

With `scripts/eval-window.mjs` on port 9341: create a `Test-A` profile, start a session in `$P`, mark it Done, hide the space, open Hidden
spaces. Check: the row shows `Unhide`, `Remove`, `Trash`; Trash opens `Move Test-Spike and its 1 session to the Trash?`; `Move to Trash` makes
the row disappear; `ls "$T"` shows `Test-Spike` and, once the archive copy existed, `Test-Spike chat history ...`; `ls "$P"` fails; the yellow
"Test copy" banner is visible. Repeat with a second folder and `Remove`: the folder still exists, the row is gone, and a new session in it
lists the space again. Stop only the pid `smoke.sh` printed.

Manual steps for waldo: M1, in the real app after the release, Trash one real spike space and look in the macOS Trash for the two items.

## Files

Owned and edited files are in the frontmatter. One-concern edits to shared files: `src/shared/contracts.ts` (the block under Interfaces),
`src/main/ipc/sessions.ts` (five handlers after `unhideSpace`, each `assertFolder` or `parseId` on its argument),
`src/main/db/migrations/index.ts` (one import, one entry), `spaces.css` (`.sp-warning`, `.sp-error`, the confirm row; appended at the end).

## Done when

Both parts: `npm test`, `npm run typecheck`, `npm run build` green; the mutation fails its named test and is reverted; the smoke of this spec
passes for 90b; `STATUS.md` rows `done`; `claunes-reviewer` returns LAND; then land on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
