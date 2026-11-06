---
slice: 30
title: Spaces are repos
parts: 30
depends: 20, 23, 25
notWith: 21b
owns.30: src/main/spaces/folderClass.ts, src/main/spaces/buildSpaces.ts, src/main/spaces/service.ts, src/main/spaces/instance.ts, tests/spacesFolderClass.test.ts, tests/spacesBuild.test.ts, tests/spacesDb.test.ts
edits.30: src/shared/contracts.ts, src/main/archive/index/search.ts, src/main/archive/index/validate.ts, src/renderer/src/spaces/model.ts, src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/archive/model.ts, src/renderer/src/archive/ArchiveBrowser.tsx, tests/spacesArchiveList.test.ts, tests/spacesModel.test.ts, tests/archiveBrowser.model.test.ts, README.md, DECISIONS.md, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 30: Spaces are repos

`released` 2026-11-06: P1-P4 all as recommended, recorded as decision 112. One slice, one Sonnet session: `buildSpaces.ts`, the archive filter and the
sidebar link are one rule and only make sense together. Depends on: 20, 23, 25 (all on `main`). Decisions: 77, 78, 88, 92, 99, 102, 103,
107, 43, 86, plus waldo's A and B below (text under "Decisions"). Owns: see "Files". Never in parallel with 21b (both edit
`SpacesSection.tsx`).

waldo's request (verbatim): "There are far too many spaces. I'm only interested in the repos, to be honest." His sidebar is full of names
like `run99-v7a1`, `s11-v7a3`, `s05a-v7a2`.

## Goal

Afterwards the Spaces sidebar lists real repos and the folders waldo started a session in from Claunes, nothing else. Sessions of Claude
worktree folders show in the Done group of the parent repo, and "Show all in Archive" lists the repo plus those worktrees. Every session
stays in the Archive, exactly as today.

**Out of scope, by name:** any change to the import or the indexer; removing or rewriting a `sessions` or `projects` row; a migration; a
setting to turn the rule off; a marker on a Done row saying which worktree it came from; merging `.git`-file worktrees outside
`.claude/worktrees` into their repo (P2); changing the Cmd+K list, Needs me, the New session dialog's recent folders or the archive's own
search scope; the name of a space (still the folder name).

## Evidence (read-only query of waldo's real DB by the session, 2026-11-06; 290 distinct paths)

| Paths | Where | Facts | Result under this spec |
|---|---|---|---|
| 174 | `/private/tmp/...` (e.g. `/private/tmp/claude-501/directions-rec/clones/run99-v7a1`) | all `origin = import`, 212 sessions; 116 still have a real `.git` DIRECTORY, 56 gone, 2 without a repo | Archive only (temp rule, B2) |
| 26 | `.../AICodeReview/Replay/.cache/repos/...` | `origin = import`, real `.git` dirs, outside temp | Archive only (`.cache` rule, B2) |
| 41 | `<repo>/.claude/worktrees/<name>` | `origin = import`, 44 sessions; many gone from disk; `.git` is a FILE where they exist | Done group of the parent (B4) |
| 30 | real repos | | A space each |
| 22 | non-repo paths: `Temp/iFactoAI` (28 sessions, 2 from Claunes), `Temp/waldoAI` (6, none from Claunes), parents such as `SourceCode/iFacto/iFactoApps`, `/Users/waldo`, repo subfolders such as `D Engels/D Engels/App`, a Claude scratch workspace, repos that no longer exist such as `WhereIsWaldo` | | `Temp/iFactoAI` stays (rule 2), the rest is archive only |

Also: 38 of 44 `projects` rows have `hidden_at` set (waldo hid spaces by hand). Folders with a Claunes session today: waldo.BCObservatory,
waldo.Claunes.Agents, waldo.Jarvis, Amelia/Amelia, DevOps Templates, Temp/iFactoAI.

## Verified against the code (2026-11-06, `main` at `cf530bf`, clean)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `buildSpaces` makes one space per distinct normalised path over sessions and `projects` rows, and is pure | `src/main/spaces/buildSpaces.ts:50-97` (normalise `:61, :69`) | The rule goes here, the filesystem is injected (B3) |
| `active` = `origin === 'claunes' && status !== 'done'`; everything else is `finished` | `buildSpaces.ts:78-79` | Rolled-up sessions (never `claunes`, B4) can only land in `done` |
| `hidden` comes only from the path's own `projects` row, and `splitSpaces` / "Hidden spaces (n)" read only the returned list | `buildSpaces.ts:93`; `src/renderer/src/spaces/model.ts:15-17`; `SpacesSection.tsx:149, 218` | A hidden row of a folder that does not qualify vanishes from the group and its count with no renderer change |
| `touch` is the only writer of a non-empty `last_used_at`; it also clears `hidden_at`. `setHidden` and `setDefaultProfile` insert `last_used_at = ''` | `src/main/db/repositories.ts:188-193, 219-232`; `grep -rn "touch(" src/main` | "A row written by `recordStart`" = `lastUsedAt !== ''`. No migration needed. A start in a hidden folder unhides it as today |
| `touch` is called only from `recordStart`, which runs on `sessions.start` and `continueOnAccount` | `src/main/spaces/service.ts:45-47`; `src/main/ipc/sessions.ts:30, 75` | Same |
| `sessions.start` refuses a folder that does not exist | `src/main/ipc/sessions.ts:12-20, 27` | A Resume from a gone worktree still errors as today; not changed |
| The archive's Resume calls `sessions.start` with `hit.projectPath` | `src/renderer/src/archive/ArchiveBrowser.tsx:104` | A Resume in an excluded folder makes it a space through rule 2, as waldo's A says |
| The indexer keeps `origin` and `projectPath` of an existing row, a new outside row gets `import` or `external`; it never writes a `claunes` row | `src/main/archive/index/indexer.ts:179, 337, 343` | Rule 2 is stable through imports; nothing in the import changes |
| `projectPath` of an import is the first `cwd` of the transcript | `src/main/archive/index/parse.ts:160-161`, `indexer.ts:343` | The smoke fixture sets `cwd` to any path; the folder need not exist |
| Archive filter is `s.project_path = ?` | `src/main/archive/index/search.ts:77-80` | A rolled-up space needs more than one path (B6) |
| `parseSearchQuery` is the IPC gate and drops unknown keys | `src/main/archive/index/validate.ts:19-46`; `src/main/ipc/archive.ts:19` | The new query key must be added there or it never arrives (B6) |
| `buildQuery` and `SearchForm` | `src/renderer/src/archive/model.ts:84-107` | The new form key is optional, the literals at `tests/archiveBrowser.model.test.ts:103-109` keep compiling |
| `ArchiveBrowser` reads `route['projectPath']` and sets the form in an effect; the search effect has an explicit dependency list | `src/renderer/src/archive/ArchiveBrowser.tsx:190-194, 233`; project select `:274` | B7 |
| Routes are string-keyed with free fields | `src/renderer/src/shell/store.ts:7-12` | No route type change |
| The link shows when `historyCount > done.length`, its text is `Show all {historyCount} in Archive` | `src/renderer/src/spaces/model.ts:39-41`; `SpacesSection.tsx:122-126` | `historyCount` counts the rollups, so the list must too (B6, B7) |
| `autoExpand` finds a space through its `done` list; `HistoryRoute` looks in `summaries`, then all `done`, and loads by `sessionIds` | `model.ts:100-105`; `src/renderer/src/spaces/HistoryRoute.tsx:34, 39` | A rolled-up row opens and expands its parent with no change |
| `filterSpacesBySession` spreads the space and blanks `done` and `historyCount` | `src/renderer/src/spaces/sessionFilter.ts:25` | Link hidden while filtered; no change |
| The dialog's profile maps are keyed by space path and `pinnedFor` returns null for an unknown path; `pinActionOnStart` writes nothing for an unchecked box without a pin | `OverviewProvider.tsx:139-140`; `src/renderer/src/overview/pinDefault.ts:10-13, 25-29` | A folder that stops being a space shows no pin and keeps its row; the next start brings it back |
| Cmd+K lists live Claunes sessions, Needs me Claunes sessions; `recentProjects` reads `projectsRepo.recent` | `docs/slices/21-session-tabs.md:67` (`QuickSwitcher.tsx:35`, `needsMe.ts:32-36`); `src/main/ipc/sessions.ts:52-63` | Unaffected |
| `createSpacesService` is built in `instance.ts` and in `tests/spacesDb.test.ts:153` only; that test expects an imported `/w/beta` in the list | `grep -rn createSpacesService src tests`; `tests/spacesDb.test.ts:152, 156-159` | The new required dep needs a stub in that test helper |
| `tests/spacesBuild.test.ts` calls `buildSpaces` with 3 arguments on `/w/...` import paths | `tests/spacesBuild.test.ts:11-20, 99` | `options.classify` is optional and defaults to "repo" so those tests keep meaning grouping only (B3) |
| The `space()` test helper is a full `Space` literal; `tsconfig.json` includes `tests` | `tests/spacesModel.test.ts:9-11`; `tsconfig.json:15` | `Space.worktreePaths` is optional, so neither this helper nor 21b's fixtures break |
| Cost: 290 `statSync` on `.git`: 0.43 ms existing, 0.65 ms missing, on this Mac | `node -e` loop on `<repo>/.git` and `/nonexistent/x<i>/.git`, 2026-11-06 | No cache needed. `useSpaces` refreshes at most every 400 ms (`useSpaces.ts:50`) and B2's lexical rules cut the stats to about 50. Precedent: `recentProjects`, `isPlainFile` stat with no cache |
| `CLAUNES_ARCHIVE_FIXTURE_ROOT` adds a fixture root only with `CLAUNES_HOME`; only `<root>/projects/<slug>/<file>.jsonl` is indexed, the id is the file's base name | `src/main/archive/copy/roots.ts:33-34`; `src/main/archive/index/service.ts:51, 62`; `indexer.ts:65-67` | The smoke seeds its history with it |
| Next free decision is 112; 111 is the last row | `grep -n "^| 11[0-9]" DECISIONS.md`, `DECISIONS.md:279` | Draft below |

Line numbers are those of `cf530bf`. Anchor on the quoted code, not on the number.

### Conflicts with open specs

- **21b (`21-session-tabs.md`).** B1 and B2 assume a live session's tab lives at `normalizePath(summary.projectPath)`. That holds: rule 2 makes
  every folder with a live Claunes session its own space (B1 below, test T13). B8's Done count reads `historyCount`, which now includes rollups:
  fine. B8's "This folder is not a space." already covers a route path with no space and no summary. A Done row of a rolled-up session uses the
  `history` route, never a workspace. Real overlap: `SpacesSection.tsx` only, hence `notWith`. A note is added to 21's coordination section.
- **22, 28, 29, 17, 24.** They use `summary.projectPath` of one session as a folder, never a space path: no conflict. `grep -n "space\.path\|spaces()" docs/slices/{17,24,28,29}-*.md` finds none.
- **`spaces/sessionFilter.ts`, `overview/prefill.ts`, `pinDefault.ts`:** no assumption breaks (table above); not edited.

## Behaviour

"Normalised" is the existing rule of `buildSpaces.ts:61`: `p.length > 1 ? p.replace(/\/+$/, '') : p`.

1. **B1 What is a space** (`buildSpaces`, decision draft below). For each normalised path, in this order:
   1. **Rule 2 first.** Any session of the path has `origin === 'claunes'`, or its `projects` row has `lastUsedAt !== ''`: the path is a space. This
      needs no filesystem call. It covers every live session, because a live session is by definition `origin === 'claunes'`. So a session can never be
      unreachable, in temp, `.cache`, a gone folder or a worktree (P1).
   2. Otherwise `classify(path)`: `repo` → a space. `worktree` → B4. `other` → no space.
2. **B2 Classification** (`classifyFolder` in `src/main/spaces/folderClass.ts`), lexical checks first, in this order, the first match wins:
   1. `claudeWorktreeParent(path)` not null → `{ kind: 'worktree', parent }`. The match is the regex `/^(.+)\/\.claude\/worktrees\/[^/]+$/` on the normalised path, exactly one
      segment after `worktrees`. A subfolder of a worktree (`.../worktrees/x/App`) does not match and falls through like any other repo subfolder. No filesystem call: a gone worktree classifies the same.
   2. `isTempOrCache(path, tempRoots)` → `{ kind: 'other' }`. True when the path equals a temp root or starts with `root + '/'`, or when one of its `/`-separated segments is exactly `.cache`. Case-sensitive. Symlinks are not resolved.
   3. `hasGitDir(path)` → `{ kind: 'repo' }`. True only when `<path>/.git` exists and `statSync` says it is a directory (a symlink is followed). A `.git` FILE is not a repo root (P2), so a `.git`-file worktree outside `.claude/worktrees` and a submodule are `other`. Any stat error is false. This is the only filesystem call; it runs at most once per path per `list()` (B3).
   4. `{ kind: 'other' }`.
3. **B3 Temp roots and injection.** `defaultTempRoots(tmp, home)` returns, in order and without duplicates, `/private/tmp`, `/tmp`, `/private/var/folders`, `/var/folders` and `tmp` with trailing slashes removed, leaving `tmp` out when that is `''`, `/` or equal to `home` (a broken `TMPDIR` must not exclude everything). `instance.ts` calls it once with `os.tmpdir()` and `os.homedir()`. `buildSpaces` takes `options.classify`; absent means every path is `repo` (the grouping tests). `createSpacesService` requires `classifyFolder` in its deps and always passes it, so forgetting it is a type error. `buildSpaces` calls `classify` at most once per path per call (a local `Map`).
4. **B4 Rollup** (`buildSpaces`). A path classified `worktree` with no session (only a `projects` row) is dropped: it joins nothing and makes no parent a space. A path classified `worktree` with at least one session joins `parent` when `parent` is a space under B1 **or** `classify(parent).kind === 'repo'`; in the second case the repo becomes a space even with no session or row of its own (P3). Otherwise its sessions are archive only: a gone parent with no Claunes session, a parent in temp or `.cache`, a parent that is itself a worktree (no chaining). A parent that is a rule-2 space joins too, even when the folder is gone or in temp (P4).
   The parent's space then has:
   - `done` and `historyCount` over its own finished sessions plus the rolled-up ones, newest first (`newestFirst`), cut at `HISTORY_LIMIT`. Rolled-up sessions are never `claunes` (rule 2 came first), so `active` stays its own.
   - `lastActivityAt` over both (decision 102, history included). `lastProfileId`, `defaultProfileId`, `hidden`, `name`, `path` only from the parent.
   - `worktreePaths`: the normalised paths that joined, sorted with `localeCompare`; `[]` when none. It holds every joined path, not only those in the cut `done`.
   The worktree's own `projects` row (hide flag, pin) is ignored and left in the database.
5. **B5 Hidden.** No new code: `hidden` still comes from the path's own row. A hidden row of a folder that does not qualify produces no space, so it is not in "Hidden spaces (n)" and not counted; the row stays. A hidden repo or rule-2 folder stays hidden. A hidden parent keeps its rollups in the hidden space. If the folder qualifies again (a start, `git init`, a remounted disk) its old hidden state applies; a start clears it through `touch` as today.
6. **B6 Archive query** (`search.ts`, `validate.ts`). `ArchiveSearchQuery` gains `alsoProjectPaths?: string[]`, used only together with `projectPath`: the filter becomes `s.project_path IN (?, ?, ...)` over `[projectPath, ...alsoProjectPaths]`, for text searches and listings alike. Without `projectPath` it is ignored. `parseSearchQuery` accepts `undefined`/`null`, or an array of at most 500 non-empty strings of at most 4000 characters; anything else throws `Invalid project paths`. Without it the query behaves exactly as today.
7. **B7 Sidebar link and archive form.**
   - `archiveRouteOf(space)` in `spaces/model.ts` returns `{ kind: 'archive', projectPath: space.path, alsoProjectPaths: space.worktreePaths ?? [] }`; `SpacesSection.tsx:123` becomes `select(archiveRouteOf(space))`. The text stays `Show all {space.historyCount} in Archive`.
   - `routeArchiveFilter(route)` in `archive/model.ts` reads both keys: `projectPath` a string else `''`, `alsoProjectPaths` the string items of an array else `[]`; for a route with `kind !== 'archive'` both are empty.
   - `SearchForm` gains `alsoProjectPaths?: string[]`. `buildQuery` sets `query.alsoProjectPaths = form.alsoProjectPaths.slice(0, 500)` only when `form.projectPath` is set and the list is non-empty. `limit: 500` for a listing stays.
   - `ArchiveBrowser`: the initial form and the route effect set both keys, with the effect's dependencies `[routeProject, routeAlso]` where `routeAlso = alsoProjectPaths.join('\n')` (a new array on each render must not re-run it). The search effect's dependency list gains `form.alsoProjectPaths?.join('\n')`. The Project select's `onChange` becomes `set({ projectPath: e.target.value, alsoProjectPaths: [] })`, so picking a folder by hand is exact, as today.
   - `worktreesNote(count)` in `archive/model.ts`: `0` → `null`, `1` → `Includes 1 Claude worktree of this folder`, `n` → `Includes n Claude worktrees of this folder`. `ArchiveBrowser` renders it inside `.ar-heading`, right after `<h1>`, as `<span className="muted small">`, from `form.alsoProjectPaths?.length ?? 0`.
8. **B8 Nothing else changes.** No `sessions` or `projects` row is written, removed or rewritten by this rule. No migration. The Archive with no folder filter, with one folder picked by hand, and every session's replay, Export and Resume behave as today. `hide`, `unhide`, `setDefaultProfile`, `recordStart` and `recentProjects` are untouched. The empty-state strings of `SpacesSection.tsx:210` stay. `SPACES_SHOWN` stays 15.

## Interfaces

`src/main/spaces/folderClass.ts` (new; imports `node:fs` only for `hasGitDirectory`):

```ts
export type FolderClass = { kind: 'repo' } | { kind: 'worktree'; parent: string } | { kind: 'other' }

export interface ClassifyDeps {
  hasGitDir(path: string): boolean
  tempRoots: readonly string[]
}

/** `<parent>/.claude/worktrees/<name>`, exactly one segment after `worktrees`; null otherwise. Lexical, the folder may be gone. */
export function claudeWorktreeParent(path: string): string | null
/** Equal to or under a temp root, or a `.cache` path segment. Lexical. */
export function isTempOrCache(path: string, tempRoots: readonly string[]): boolean
/** B2. `path` is normalised. Only `hasGitDir` touches the filesystem, and only after the lexical rules. */
export function classifyFolder(path: string, deps: ClassifyDeps): FolderClass
/** `<path>/.git` is a directory; false on any error. */
export function hasGitDirectory(path: string): boolean
/** B3. */
export function defaultTempRoots(tmp: string, home: string): string[]
```

`src/main/spaces/buildSpaces.ts`: the fourth argument becomes `options: { historyLimit?: number; classify?: (path: string) => FolderClass } = {}`. Add the doc comment "Decision draft of slice 30: a space is a repo root or a folder Claunes started in; Claude worktrees roll up into the parent". The body, in order: group as today; decide each path (B1) with a local memo around `classify`; resolve rollups (B4) into `rolled: Map<parent, string[]>`; build one `Space` per kept path from `[...own, ...rolled sessions]`; `return spaces.sort(compareSpaces)`. `compareSpaces` is untouched.

`src/main/spaces/service.ts`: `SpacesDeps` gains `classifyFolder(path: string): FolderClass` (required); `list()` passes `{ classify: deps.classifyFolder }`.

`src/main/spaces/instance.ts`:

```ts
const tempRoots = defaultTempRoots(tmpdir(), homedir())
instance ??= createSpacesService({ sessions: sessionsRepo, projects: projectsRepo, profiles: () => getProfileStore().list(), classifyFolder: (path) => classifyFolder(path, { hasGitDir: hasGitDirectory, tempRoots }) })
```

`src/shared/contracts.ts` (add-only):

```ts
// on Space, after `hidden`:
/** Claude worktree folders (`<path>/.claude/worktrees/<name>`) whose sessions are in this space's Done group; `buildSpaces` always sets it. Optional for fixtures. */
worktreePaths?: string[]
// on ArchiveSearchQuery, after `projectPath`:
/** Add-only: more folders, used only together with `projectPath` (a space's "Show all in Archive"). At most 500. */
alsoProjectPaths?: string[]
```

The comment on `sessions.spaces()` (`contracts.ts:454`) gets "A space is a repo root or a folder Claunes started in (decision draft, slice 30)."

`src/renderer/src/spaces/model.ts` (appended):

```ts
export function archiveRouteOf(space: Pick<Space, 'path' | 'worktreePaths'>): { kind: 'archive'; projectPath: string; alsoProjectPaths: string[] }
```

`src/renderer/src/archive/model.ts` (appended):

```ts
export function routeArchiveFilter(route: { kind: string; [key: string]: unknown }): { projectPath: string; alsoProjectPaths: string[] }
export function worktreesNote(count: number): string | null
```

## Decisions

Followed: 77 (hide deletes nothing, a start unhides, 15 + Show all + filter, the remembered profile), 78 (Done group bounded at 50, history marker, read-only route), 88, 92, 99, 102, 103, 107, 43, 86, and the safety rules (no hard deletes, archive code only copies, tests on temp dirs).

**Already decided by waldo, not open:**

- **A.** A space is (1) a real git repo root outside temp locations and outside `.cache`, or (2) any folder where a session was started from Claunes (`origin = 'claunes'`, or a `projects` row written by `recordStart`). Everything else leaves the sidebar and stays in the Archive. A new start in such a folder makes it a space.
- **B.** Claude worktree folders roll up: sessions in `<repo>/.claude/worktrees/<name>` appear in the Done group of the parent repo's space, not as their own space.

**Released by waldo 2026-11-06, every P as recommended (decision 112):**

| # | Choice | Recommended | Alternative and what it costs |
|---|---|---|---|
| P1 | **A Claude worktree where a session was started from Claunes.** A says "any folder", B says worktrees roll up. | (a) A wins: the worktree is its own space, with all its sessions, live or done, for as long as a Claunes session exists there. One rule, nothing moves when a session ends, 21b's tabs and the strip keep a stable path. Zero such folders today. Cost: a finished worktree stays in the sidebar until hidden; a gone one's "+" gives today's "folder does not exist". | (b) Own space only while a session is live; once none is, everything rolls up into the parent (own space again when the parent is not a space). Fewer spaces, but a space disappears the moment its last tab is marked Done, so 21b lands on "This folder is not a space." |
| P2 | **A `.git` FILE outside `.claude/worktrees`** (`../waldo.Claunes.Agents-wt/x`; zero in the DB today) **and submodules.** | Not a repo root: archive only, unless Claunes started a session there. Conservative: the coder worktrees of `/dev-loop` cannot flood the sidebar. | Roll them up by reading `gitdir:` from the file. More code and more reads, and gone ones cannot be resolved at all. |
| P3 | **A real repo known only through its worktrees** (no session of its own). | It becomes a space: it is a real repo and B wants its worktree sessions in its Done group. Cost: the sidebar can show a few more than the expected 30 repos. | Worktree sessions are archive only until the repo has its own session. Those sessions leave the sidebar with no visible home. |
| P4 | **A worktree whose parent is a space only through rule 2** (gone, or in temp, with a Claunes session). | Roll up into that space: the space is there anyway, and it is the most findable place. A gone parent with no Claunes session stays archive only, as asked. | Require a live repo for every rollup. Slightly stricter, one more stat, and those sessions lose their sidebar home for no gain. |

Reversible choices of this spec, not for waldo: an explicit path list in the query rather than a lexical `LIKE` on `/.claude/worktrees/%` (the count on the link and the list agree on which folders are included, also with P1 (a), and `LIKE` is case-insensitive; the listing can exceed the count by the live sessions of the parent, as on main before this slice, and it stops at the existing limit of 500); no cache of the stat (measured, table above; a new `git init` or a removed repo shows at the next refresh); exact `.cache` segment, not `.cache*`; a subfolder of a worktree is not a rollup (none in the evidence).

### Decision text for `DECISIONS.md`

Next free number today is **112** (confirmed: 111 is the last row at `cf530bf`). The session numbers it and fills in the P answers at release; the coder appends it only if it is not there yet, in a new section `## Spaces are repos (waldo, 2026-11-06)` at the end of the file, with the same table header as the other sections:

> | 112 | A space is a repo or a folder Claunes started in (slice 30; refines 77) | A space is (1) a real git repo root (`<path>/.git` is a directory) outside the temp locations (`/private/tmp`, `/tmp`, `/private/var/folders`, `/var/folders`, `os.tmpdir()`) and without a `.cache` path segment, or (2) any folder with a session whose origin is `claunes` or a `projects` row written by `recordStart` (`last_used_at` not empty). Rule 2 goes first, so a live session always has a space. Everything else leaves the sidebar and stays in the Archive; a new start in such a folder makes it a space. Sessions in `<repo>/.claude/worktrees/<name>` roll up into the Done group of the parent's space and do not make a space; when the parent is not a space they are archive only. "Show all in Archive" lists the space plus its rolled-up worktrees. A hidden row of a folder that does not qualify is not listed or counted; the row stays. Nothing is deleted, imported differently or migrated. (P1-P4 of `docs/slices/30-spaces-are-repos.md`: <answers>.) Affects: **77** ("Spaces are the distinct project paths of ALL sessions ... plus the projects table" no longer holds; hide, unhide-on-start, the remembered profile and the 15 + Show all stay); **78** (history of an excluded folder is in the Archive only; a space's Done group can hold rolled-up worktree sessions; "Show all in Archive" covers those too; "about 300 imported folders" is history); **102** ("history included" counts rolled-up sessions; "Hidden spaces keep their group" holds for folders that qualify). | waldo: "There are far too many spaces. I'm only interested in the repos, to be honest." 174 of 290 paths were temp clones, many with a real `.git`, so "has .git" alone is not enough. | 2026-11-06 |

## Tests (Red first)

`tests/spacesFolderClass.test.ts` (new). Lexical tests use `const deps = { hasGitDir: vi.fn(() => true), tempRoots: ['/private/tmp', '/tmp', '/private/var/folders', '/var/folders'] }`. Real-filesystem tests use `mkdtempSync(join(tmpdir(), 'claunes-s30-'))` with `tempRoots: ['/nowhere']`, because the fixture itself lives under the real temp root.

- T1 "a temp clone with a real .git directory is not a repo": `classifyFolder('/private/tmp/claude-501/directions-rec/clones/run99-v7a1', deps)` → `{ kind: 'other' }` and `deps.hasGitDir` not called. The same for `/tmp/x`, `/private/var/folders/ab/T/x`, `/var/folders/ab/T/x`.
- T2 a sibling of a temp root is not temp: `classifyFolder('/tmpfiles/x', deps)` → `repo`; `isTempOrCache('/private/tmp', roots)` → true.
- T3 "a .cache segment excludes": `/Users/w/AICodeReview/Replay/.cache/repos/x` → `other`, `hasGitDir` not called; `/Users/w/.cachefoo/x` and `/Users/w/cache/x` → `repo`.
- T4 "a Claude worktree classifies lexically": `/Users/w/repo/.claude/worktrees/x` with `hasGitDir: () => false` → `{ kind: 'worktree', parent: '/Users/w/repo' }` and `hasGitDir` not called. Also under temp: `/private/tmp/r/.claude/worktrees/x` → `{ kind: 'worktree', parent: '/private/tmp/r' }`.
- T5 `claudeWorktreeParent`: `/r/.claude/worktrees/x/App` → null; `/r/.claude/worktrees` → null; `/.claude/worktrees/x` → null; `/a/.claude/worktrees/b/.claude/worktrees/c` → `/a/.claude/worktrees/b`.
- T6 real fs: `<tmp>/repo/.git/` directory → `hasGitDirectory` true and `classifyFolder` → `repo`; `<tmp>/wt/.git` a FILE with `gitdir: /x` → false and `other`; `<tmp>/plain/` → false; `<tmp>/gone` (never created) → false, no throw.
- T7 `defaultTempRoots('/var/folders/ab/T/', '/Users/w')` → `['/private/tmp', '/tmp', '/private/var/folders', '/var/folders', '/var/folders/ab/T']`; `('/tmp', '/Users/w')` → the four fixed roots, no duplicate; `('/', '/Users/w')`, `('', '/Users/w')` and `('/Users/w', '/Users/w')` → the four.

`tests/spacesBuild.test.ts`, new `describe('buildSpaces: spaces are repos (slice 30)')`, with `const cls = (repos: string[]) => (p: string) => classifyFolder(p, { hasGitDir: (x) => repos.includes(x), tempRoots: ['/private/tmp', '/tmp'] })`:

- T8 "only qualifying folders are spaces" (the evidence as a fixture): import sessions at `/private/tmp/c/clones/run99-v7a1`, `/Users/w/R/.cache/repos/x`, `/Users/w/repo`, `/Users/w/Temp/waldoAI`, `/Users/w/WhereIsWaldo`, `/Users/w/repo/App`; `/Users/w/Temp/iFactoAI` with one import and one `summary({ status: 'done' })`; `cls(['/private/tmp/c/clones/run99-v7a1', '/Users/w/R/.cache/repos/x', '/Users/w/repo'])` → paths are exactly `/Users/w/repo` and `/Users/w/Temp/iFactoAI`.
- T9 "an external session in a repo counts, in temp it does not": origin `external` at `/Users/w/repo` and at `/tmp/x`, `cls` with both → only `/Users/w/repo`.
- T10 "a row written by recordStart makes a space, a hide-only or pin-only row does not": no sessions; `project('/w/started')`, `project('/w/hideonly', { lastUsedAt: '', hiddenAt: 'x' })`, `project('/w/pinonly', { lastUsedAt: '', defaultProfileId: 'p1' })`, `cls([])` → only `/w/started`.
- T11 "a live session in an excluded folder keeps a space": `summary({ id: 'l', projectPath: '/tmp/x' })`, `cls([])` → one space, `active` ids `['l']`.
- T12 "a done Claunes session keeps a space, with its import neighbours": `summary({ id: 'c', projectPath: '/tmp/x', status: 'done' })` and an import at `/tmp/x` → one space, `historyCount` 2.
- T13 "a live Claunes session in a Claude worktree has its own space (P1)": `summary({ id: 'l', projectPath: '/w/repo/.claude/worktrees/x' })`, an import at `/w/repo`, `cls(['/w/repo'])` → a space at the worktree path with `active` ids `['l']`, the repo space has `worktreePaths: []`.
- T14 "worktree sessions roll up into the parent": imports `a` at `/w/repo` (started 11-01), `b` at `/w/repo/.claude/worktrees/x` (started 11-03), `c` at `.../worktrees/y` (started 11-02); `cls(['/w/repo'])` → one space `/w/repo`, `done` ids `['b','c','a']`, `historyCount` 3, `worktreePaths` `['/w/repo/.claude/worktrees/x','/w/repo/.claude/worktrees/y']`, `lastActivityAt` of `b`, `name` `repo`.
- T15 "rollup works for a gone worktree and needs a real parent": import at `/w/gone/.claude/worktrees/x`, `cls([])` → `[]`; `cls(['/w/gone'])` → one space (P3) with `active` `[]`, `historyCount` 1.
- T16 "a parent in temp or .cache takes no rollup": import at `/tmp/r/.claude/worktrees/x` and at `/w/.cache/r/.claude/worktrees/x`, `cls(['/tmp/r', '/w/.cache/r'])` → `[]`.
- T17 "a rule-2 parent takes the rollup (P4)": `summary({ id: 's', projectPath: '/tmp/r', status: 'done' })` and an import at `/tmp/r/.claude/worktrees/x`, `cls([])` → one space `/tmp/r`, `historyCount` 2, `worktreePaths` length 1.
- T18 "no chaining": import at `/w/a/.claude/worktrees/b/.claude/worktrees/c`, `cls(['/w/a', '/w/a/.claude/worktrees/b'])` → `[]`.
- T19 "the 50 cut and the total span the rollup": 30 imports at `/w/repo`, 30 at its worktree `x`, `cls(['/w/repo'])` → `done` length 50, `historyCount` 60, `done[0]` is the newest of the 60.
- T20 "a hidden row of a folder that does not qualify is gone": import at `/tmp/x`, an import at `/w/repo`, `project('/tmp/x', { lastUsedAt: '', hiddenAt: 'x' })`, `project('/w/repo/.claude/worktrees/y', { lastUsedAt: '', hiddenAt: 'x' })`, `cls(['/w/repo'])` → `splitSpaces(spaces).hidden` is `[]` and the repo's `worktreePaths` is `[]` (a row without a session joins nothing).
- T21 "a hidden repo stays hidden, with its rollups": import at `/w/repo` and at its worktree, `project('/w/repo', { lastUsedAt: '', hiddenAt: 'x' })` → `hidden: true`, `historyCount` 2; a hidden worktree row does not hide the parent.
- T22 "classify runs at most once per path": a spy over two worktrees of one repo with no own session → called 3 times (`x`, `y`, the repo).
- T23 "without classify every path stays": the existing grouping tests stay unchanged and green.

`tests/spacesDb.test.ts`: `service()` passes `classifyFolder: () => ({ kind: 'repo' })` (`:153`), so the existing tests keep their meaning. New in `describe('the spaces service')`:

- T24 "list applies the injected classifier": a helper with `classifyFolder: (p) => (p === '/w/beta' ? { kind: 'other' } : { kind: 'repo' })` → `list()` paths `['/w/alpha']`, and `makeSessionsRepo(cdb).list()` still has `s2` (nothing removed).
- T25 "a new start makes an excluded folder a space": that helper, `hide('/w/beta')`, `list()` has no `/w/beta`; `recordStart({ projectPath: '/w/beta', profileId: 'p1' })` → `/w/beta` listed, `hidden: false`.

`tests/spacesArchiveList.test.ts`:

- T26 "alsoProjectPaths widens the folder": sessions `a` at `/w/r`, `b` at `/w/r/.claude/worktrees/x`, `c` at `/w/other`; `search(cdb(), { text: '', projectPath: '/w/r', alsoProjectPaths: ['/w/r/.claude/worktrees/x'] })` → ids `a`, `b` newest first; without the key → only `a`.
- T27 "alsoProjectPaths without a folder is ignored": `search(cdb(), { text: '', alsoProjectPaths: ['/w/r'] })` → `[]`.
- T28 the validator: `parseSearchQuery({ text: '', projectPath: '/w', alsoProjectPaths: ['/a'] }).alsoProjectPaths` → `['/a']`; `[1]`, `['']`, `'x'`, 501 items → throws `Invalid project paths`.

`tests/spacesModel.test.ts`:

- T29 `archiveRouteOf(space('a', { worktreePaths: ['/w/a/.claude/worktrees/x'] }))` → `{ kind: 'archive', projectPath: '/w/a', alsoProjectPaths: ['/w/a/.claude/worktrees/x'] }`; `archiveRouteOf(space('a'))` → `alsoProjectPaths: []`.
- T30 `filterSpacesBySession` keeps `worktreePaths` and gives `historyCount: 0`, so `shouldOfferArchiveLink` is false.

`tests/archiveBrowser.model.test.ts`:

- T31 `buildQuery({ ...EMPTY_FORM, projectPath: '/w', alsoProjectPaths: ['/w/x'] })` → `{ text: '', projectPath: '/w', alsoProjectPaths: ['/w/x'], limit: 500 }`; `alsoProjectPaths: []` → the key is absent; `projectPath: ''` with extras → the key is absent; 501 extras → 500.
- T32 `routeArchiveFilter`: `{ kind: 'archive', projectPath: '/w', alsoProjectPaths: ['/x', 3] }` → `{ projectPath: '/w', alsoProjectPaths: ['/x'] }`; `{ kind: 'archive' }` and `{ kind: 'home', projectPath: '/w' }` → both empty.
- T33 `worktreesNote`: `0` → null, `1` → `Includes 1 Claude worktree of this folder`, `2` → `Includes 2 Claude worktrees of this folder`.

**Mutation M1 (required):** in `classifyFolder` remove the `isTempOrCache` check. Must fail T1 "a temp clone with a real .git directory is not a repo" and T8 "only qualifying folders are spaces". Revert.

**Mutation M2 (required):** in `search.ts` filter on `query.projectPath` alone. Must fail T26 "alsoProjectPaths widens the folder". Revert.

## Smoke

Fake SDK, scratch home, `Test-*` only, no real `~/.claude`, no real `~/.claunes`, no `/Applications`, never the running app (`CLAUNES_AGENTS_APP`). Inside Claunes (`CLAUNES_AGENTS_SESSION=1`) build a copy first: `scripts/build-app-copy.sh --adhoc`, then `export SMOKE_APP=<the bundle it prints>`.

The repo fixtures sit in a scratch folder under `$HOME`, because a fixture in `mktemp -d`'s default location is under `/var/folders` and could never be rule 1. Nothing else under `$HOME` is touched. The temp path in transcript `cwd`s need not exist. Expected outputs follow `#`.

```sh
export CLAUNES_HOME=$(mktemp -d)
REPOS=$(mktemp -d "$HOME/claunes-slice30-XXXXXX")
mkdir -p "$REPOS/repoA/.git" "$REPOS/repoB/.git" "$REPOS/repoB/.claude/worktrees/live" "$REPOS/plain" "$REPOS/Replay/.cache/repos/x/.git" "$CLAUNES_HOME/started"
FIX="$CLAUNES_HOME/fixture/projects/s30"; mkdir -p "$FIX"
t() { id=$(printf 'aaaaaaaa-0000-4000-8000-%012d' "$1"); printf '{"type":"user","uuid":"u","sessionId":"%s","timestamp":"2026-03-01T10:00:%02d.000Z","cwd":"%s","isSidechain":false,"message":{"role":"user","content":"hello %s"}}\n' "$id" "$(( $1 % 60 ))" "$2" "$1" > "$FIX/$id.jsonl"; }
t 1 "$REPOS/repoA"
for i in {2..61}; do t $i "$REPOS/repoA/.claude/worktrees/wt1"; done
t 62 /private/tmp/claunes-s30/clones/run1
t 63 "$REPOS/Replay/.cache/repos/x"
t 64 "$REPOS/plain"
t 65 "$REPOS/gone/.claude/worktrees/wt2"
CLAUNES_ARCHIVE_FIXTURE_ROOT="$CLAUNES_HOME/fixture" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333   # TEST COPY banner, "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9333 "$1"; }
W='new Promise(r => setTimeout(r, 1500))'
for i in {1..30}; do n=$(E "window.claunes.archive.search({text:'',projectPath:'$REPOS/repoA',alsoProjectPaths:['$REPOS/repoA/.claude/worktrees/wt1'],limit:500}).then(h => h.length)"); [ "$n" = 61 ] && break; sleep 2; done; echo "$n"   # 61 (if it never reaches 61 the fixture was not indexed: stop and report)
ACC=$(E "window.claunes.accounts.create({label:'Test-Acc'}).then(a => a.id)" | tr -d '"')
P=$(E "window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', accountId: '$ACC'}).then(p => p.id)" | tr -d '"')
E "location.reload()"; sleep 2
E "window.claunes.sessions.spaces().then(l => l.map(s => [s.name, s.active.length, s.historyCount, (s.worktreePaths || []).length]))"
#   [["repoA",0,61,1]]: run1, x, plain, wt2 and repoB are gone from the sidebar (P3: repoB has no worktree session from outside; wt2's parent is gone)
E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/started'}).then(() => window.claunes.sessions.start({profileId: '$P', projectPath: '$REPOS/repoB/.claude/worktrees/live'})).then(() => window.claunes.sessions.spaces()).then(l => l.map(s => [s.name, s.active.length]))"
#   [["live",1],["started",1],["repoA",0]]: rule 2 in temp and in a worktree (P1 a); both started now (either order of the two if in one millisecond)
for p in /private/tmp/claunes-s30/clones/run1 "$REPOS/Replay/.cache/repos/x" "$REPOS/plain" "$REPOS/gone/.claude/worktrees/wt2"; do E "window.claunes.archive.search({text:'',projectPath:'$p'}).then(h => h.length)"; done   # 1 four times: the Archive has them all
E "window.claunes.archive.search({text:'hello 62',projectPath:''}).then(h => h.length > 0)"   # true (searching with no folder still finds an excluded session; if the index is mid-pass, repeat once)
E "$W.then(() => { document.querySelector('[aria-label=\"Expand repoA\"]').click(); return $W }).then(() => [document.body.innerText.includes('Done (61)'), [...document.querySelectorAll('.sp-link')].map(b => b.textContent).includes('Show all 61 in Archive')])"   # [true,true]
E "[...document.querySelectorAll('.sp-link')].find(b => b.textContent === 'Show all 61 in Archive').click(); $W.then(() => [document.querySelectorAll('.ar-list li').length, document.body.innerText.includes('Includes 1 Claude worktree of this folder')])"   # [61,true]
E "window.claunes.sessions.hideSpace('$REPOS/plain').then(() => location.reload())"; sleep 2
E "document.body.innerText.includes('Hidden spaces')"                 # false: the hidden row of a folder that does not qualify is not counted
E "window.claunes.sessions.hideSpace('$REPOS/repoA').then(() => location.reload())"; sleep 2
E "document.body.innerText.includes('Hidden spaces (1)')"             # true: a hidden repo stays hidden
E "window.claunes.sessions.unhideSpace('$REPOS/repoA').then(() => window.claunes.sessions.start({profileId: '$P', projectPath: '$REPOS/plain'})).then(() => window.claunes.sessions.spaces()).then(l => l.map(s => [s.name, s.hidden]).filter(x => x[0] === 'plain'))"   # [["plain",false]]: a new start makes it a space and clears the old hide
node scripts/read-window.mjs 9333                                     # still shows the TEST COPY banner
kill <PID>                                                            # only the pid smoke.sh printed
rm -rf "$CLAUNES_HOME" "$REPOS"
```

If `.ar-list li` counts differently because of list markup, count the result rows and adapt the selector, not the code. Record the outputs in the commit message.

### Manual steps for waldo

None for the slice. After the deploy, in the real app: (1) check that a repo under `~/Documents` (or `~/Desktop`, or on a network or removable volume) still shows as a space and that no macOS privacy prompt appears. `hasGitDirectory` in `src/main/spaces/folderClass.ts` stats inside imported folders and any stat error reads as false, which would silently drop that repo from the sidebar; this could not be tested on a scratch folder. (2) The rest: the sidebar lists about 30 repos minus those he hid, plus `Temp/iFactoAI` and any repo known only through a worktree (P3); `Hidden spaces (n)` drops from 38 to the hidden rows that still qualify; "Archive" with a search still finds a `run99-v7a1` session.

## Files

Owned: `src/main/spaces/folderClass.ts` (new), `src/main/spaces/buildSpaces.ts`, `src/main/spaces/service.ts`, `src/main/spaces/instance.ts`, `tests/spacesFolderClass.test.ts` (new), `tests/spacesBuild.test.ts`, `tests/spacesDb.test.ts`.

One-concern edits to files of done slices:

- `src/main/archive/index/search.ts`: the `projectPath` block (`:77-80`) only.
- `src/main/archive/index/validate.ts`: the `alsoProjectPaths` block after `projectPath` (`:45-46`) only.
- `src/renderer/src/spaces/model.ts`: append `archiveRouteOf`.
- `src/renderer/src/spaces/SpacesSection.tsx`: the `onClick` of the archive link (`:123`) and one import name, nothing else.
- `src/renderer/src/archive/model.ts`: the `SearchForm` key, `buildQuery`, append `routeArchiveFilter`, `worktreesNote`.
- `src/renderer/src/archive/ArchiveBrowser.tsx`: `:190-194`, `:233`, the Project select's `onChange` (`:274`), the note in `.ar-heading` (`:248-249`).
- `tests/spacesArchiveList.test.ts`, `tests/spacesModel.test.ts`, `tests/archiveBrowser.model.test.ts`: the tests above.

Shared, one line each: `src/shared/contracts.ts` (the two fields and the comment, add-only); `DECISIONS.md` (only if the session has not appended the decision at release); `docs/slices/STATUS.md` (row 30 only); `docs/slices/README.md` (row 30 only); `README.md` section "Spaces" first paragraph, replaced by:

> A space is a git repo, or a folder you started a session in from Claunes. The **Spaces** section of the sidebar lists those, open spaces first, then newest activity: the name, its live sessions with their badges and, when expanded, **Done (n)**. Temp clones, `.cache` folders, repo subfolders, parents of repos and repos that no longer exist stay out of the sidebar and remain in the **Archive**; starting a session in such a folder makes it a space. Sessions in a Claude worktree (`<repo>/.claude/worktrees/<name>`) show in the Done group of the repo. Done sessions stay under their space, newest first, with the imported and outside-Claunes ones marked "history". Click one to read it read-only (the archive replay), then Resume it or, for a Done Claunes session, Open session. The group shows the newest 50; "Show all in Archive" opens the archive listing that folder and its worktrees.

The heading becomes `## Spaces (decisions 77, 78, 88, <number of the decision>)`.

Not touched: `src/main/sessions/**`, `src/main/archive/copy/**`, `src/main/archive/index/indexer.ts`, `src/main/db/**`, `src/main/ipc/**`, `src/preload/**`, `src/renderer/src/overview/**`, `src/renderer/src/spaces/{sessionFilter.ts,useSpaces.ts,HistoryRoute.tsx,spaces.css}`.

## Done when

`npm test`, `npm run typecheck`, `npm run build` green; M1 and M2 shown failing then reverted; the Smoke run on a test copy with the outputs in the commit message; `STATUS.md` row `done (<commit>)` and the waves row updated; reviewed by `claunes-reviewer` (`LAND`); landed on `main` with "Slice 30" in the commit title (decision 43).

## Sonnet-codeable checklist (the spec agent ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every open choice is a `P<n>` with a recommendation, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (No SDK or CLI behaviour; one `statSync`; the smoke reuses `eval-window.mjs`, `smoke.sh` and the fixture root.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
