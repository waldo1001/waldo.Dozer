---
slice: 57
title: Changes and diff of a space
parts: 57a, 57b
depends: 56
owns.57a: src/main/git/run.ts, src/main/git/changes.ts, src/main/ipc/git.ts, src/renderer/src/spaces/useSpaceChanges.ts, tests/gitRun.test.ts, tests/gitChanges.test.ts, tests/spaceChangesView.test.ts
edits.57a: src/shared/contracts.ts, src/shared/ipc.ts, src/main/ipc/index.ts, src/main/spaces/branch.ts, src/renderer/src/spaces/BranchLabel.tsx, src/renderer/src/workspace/TabStrip.tsx, src/renderer/src/workspace/SpaceWorkspace.tsx, src/renderer/src/workspace/workspace.css
owns.57b: src/main/git/diff.ts, src/main/git/diffWindow.ts, src/main/platform/mainWindow.ts, src/renderer/src/diff/**, tests/gitDiff.test.ts, tests/diffWindow.test.ts, tests/diffView.test.ts
edits.57b: src/shared/contracts.ts, src/main/ipc/git.ts, src/main/index.ts, src/main/overview/runtime.ts, src/main/appSettings/store.ts, src/main/appSettings/validate.ts, src/renderer/src/main.tsx, src/renderer/src/workspace/TabStrip.tsx, src/renderer/src/workspace/SpaceWorkspace.tsx, src/renderer/src/workspace/workspace.css, scripts/eval-window.mjs
---

# Slice 57: Changes and diff of a space

`now`, released by waldo 2026-11-09. Depends on: 56 (the `⎇ branch` label in the tab strip, decision 495), done. Decisions: 358-365 (VS Code opener, slice 47),
104 (app settings), 112, 485, 486 (amended here, P1), 487, 491, 492, 495, 496-512 (P1-P17 below). Owns: see the frontmatter. Two parts, 57b after 57a.

## Goal

The `⎇ main` label in a space's tab strip also shows how many files have uncommitted changes and how many local commits are not on any remote
(`⎇ main  ● 3  ↑2`). Clicking it opens a separate window, one per space, with every uncommitted change and every unpushed commit as a highlighted
diff (unified, or side by side), with Open in VS Code per file.

Out of scope: staging, committing, discarding, pushing, fetching or any other git command that writes or reaches the network (P5); behind counts
(P2); a branch or changes per session; the Chats workspace; the sidebar (decision 495: no branch there); a file watcher or timer (P3); submodule
contents (a changed submodule is one entry); word-level diff highlighting.

## Verified against the code (2026-11-09, 1990169)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Decision 486: the branch comes from `.git/HEAD`; "never runs `git`", because a repo's own config can make git run programs | `DECISIONS.md:711` | Amended by P1: git runs, hardened (B1), only for the open space and the diff window |
| The tab strip renders `⎇ <branch>` as `<span className="ws-branch" title aria-label>` directly after `.ws-strip` and before `+` | `src/renderer/src/workspace/TabStrip.tsx:130-134` | 57a adds the counts inside it; 57b turns it into a button |
| `.ws-branch` CSS: `flex: none; max-width: 160px; margin: 0 6px; font-size: 12px; color: var(--muted)`, ellipsis | `src/renderer/src/workspace/workspace.css:137-146` | The 160 px cap moves to the branch text only (B6) |
| `SpaceWorkspace` passes `branch={isChat ? null : (space?.branch ?? null)}` | `src/renderer/src/workspace/SpaceWorkspace.tsx:224` | It also passes `changes` (57a) and `onOpenChanges` (57b), both absent for the chat folder |
| `branchText`, `branchTitle` live in `BranchLabel.tsx`; `SpaceSubline` is gone | `src/renderer/src/spaces/BranchLabel.tsx:1-9` (after decision 495) | 57a adds `changesTitle` there |
| `readBranch(projectPath, fs)` resolves `<p>/.git/HEAD` or a `.git` pointer `gitdir: …` (relative or absolute) | `src/main/files/git.ts:20-28` | 57a adds `gitDirOf` beside `spaceBranch` with the same resolution, for the merge state (B4) |
| `spaceBranch` reads through `openRegular` at most 4096 bytes and never throws | `src/main/spaces/branch.ts:1-30` | `gitDirOf` reads the `.git` pointer the same way |
| The only child processes run through `execFile`/`spawn` with explicit env (e.g. `runGh` resolves the executable in a given PATH, no shell, keeps the first stderr line, SIGKILL on timeout) | `src/main/updates/gh.ts:37-96` | `runGit` follows this pattern (B1) |
| The login shell's PATH: `loginShellPathNow()` (sync, undefined until captured), `getLoginShellPath()` (async, cached) | `src/main/profiles/loginShell.ts:17-27` | git is resolved in that PATH, else `process.env.PATH` (Homebrew git is `/opt/homebrew/bin/git` here, `which git`) |
| `git --version` on waldo's Mac: `git version 2.56.0` | command | Porcelain v2 and every flag of B1 exist since git 2.11-2.32 |
| IPC groups are the fixed list `API_GROUPS`; `registerGroup(group, handlers)` registers `<group>:<method>`; the preload is generic and frozen | `src/shared/ipc.ts:4`, `src/main/ipc/registry.ts:12-17`, `src/preload/index.ts:1-21` | New group `git` (a shared one-line edit of `API_GROUPS`) and `src/main/ipc/git.ts`, added to `registerAllIpc` |
| `registerAllIpc` calls one `register<Group>()` per file | `src/main/ipc/index.ts:18-31` | Add `registerGit()` |
| `api.sessions.spaces()` → `spacesService().list()` returns `Space[]` with `path`, `name`, `branch` | `src/shared/contracts.ts:582`, `src/main/ipc/sessions.ts:71` | The `git` handlers accept a path only when it is a listed space (B2) |
| `openFolderInVsCode(folder, run)` runs `/usr/bin/open -b com.microsoft.VSCode <path>` with an empty env, 10 s timeout; rejects `VS Code is not installed.` / `VS Code could not be opened.` | `src/main/files/vscode.ts:20-33` | Reused for a file path (B12); `open -b` opens files as well as folders |
| The main window is created in `createWindow()` with `contextIsolation`, `sandbox`, the preload, `setWindowOpenHandler` → deny + external, `will-navigate` guard, and the renderer URL with `query { testCopy?, theme }` | `src/main/index.ts:44-84` | The diff window uses the same webPreferences and guards (extracted, B9) and adds `view=diff&space=<path>` |
| Code that takes `BrowserWindow.getAllWindows()[0]` as "the" window: `focusOrCreateWindow`, `activate` (`length === 0`), the overview's `focusWindow` and the quit dialog | `src/main/index.ts:91-100,202-203`; `src/main/overview/runtime.ts:27,69` | With diff windows open, index 0 can be a diff window. 57b adds `mainWindow()` and uses it in those four places (B10) |
| Events go to every window (`emitEvent(() => BrowserWindow.getAllWindows(), …)`) | e.g. `src/main/usage/instance.ts:13`, `src/main/ipc/settings.ts:27` | The diff window receives them too and ignores all but `settings:changed` (theme) |
| `windowTitle(testCopy)` is `TEST_COPY_TITLE` or `Claunes Agents`; a test copy blocks `page-title-updated` | `src/shared/testCopy.ts:14-16`, `src/main/index.ts:65` | Diff window title rule B9 |
| The renderer entry renders `<App />` after `startThemeRuntime()` (theme from the URL and `settings:changed`) | `src/renderer/src/main.tsx:1-17`, `src/renderer/src/theme/runtime.ts:81` | `main.tsx` renders `<DiffApp />` instead when `view=diff` (B11); the theme works unchanged |
| `highlight.js` 11.12.0 is a pinned dependency, used as `import hljs from 'highlight.js/lib/common'` | `package.json`, `src/renderer/src/panel/files/FilesTab.tsx:2` | The diff view uses the same import; no new dependency |
| App settings: `AppSettings` keys `usageMeter, theme, themeAnimations, keepAwake, autoUpdate`; `loadAppSettings` defaults per key; `saveAppSettings` keeps unknown keys; `validate.ts` has one branch per key | `src/main/appSettings/store.ts:8-40`, `src/main/appSettings/validate.ts:8-21`, `src/shared/contracts.ts:428-439` | Add `diffLayout: 'unified' \| 'split'`, default `'unified'` (P8) |
| `useSpaces` reloads on `session:summary` (400 ms) and window `focus` | `src/renderer/src/spaces/useSpaces.ts:50-56` | `useSpaceChanges` uses the same two triggers for the open space (P3) |
| `scripts/eval-window.mjs <port> <expr>` evaluates in the first CDP target of type `page` | `scripts/eval-window.mjs:10-12` | 57b adds an optional third argument: a substring the target's URL must contain (smoke of the diff window) |

## Behaviour

### 57a: git runner, changes, indicator

1. **Runner** `src/main/git/run.ts`, `runGit(cwd, args, opts, deps?)` (P1):
   - Executable: `git` resolved in `loginShellPathNow() ?? process.env.PATH` (first directory holding an executable regular file `git`); none →
     `{ kind: 'missing' }`. `deps.git` (a path) overrides it, for tests.
   - argv = `HARDEN` + `args`, where
     `HARDEN = ['-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-c', 'core.hooksPath=/dev/null', '-c', 'color.ui=false', '-c', 'core.quotePath=false', '-c', 'core.pager=cat', '--no-optional-locks']`.
     Every `diff`, `log` and `show` call in this slice also passes `--no-ext-diff --no-textconv --no-color`.
   - `spawn(exe, argv, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })`, no shell. env is exactly: `PATH` (as resolved above), `HOME`, `USER`,
     `LANG` and `TMPDIR` from `process.env` when set, plus `GIT_TERMINAL_PROMPT=0`, `GIT_OPTIONAL_LOCKS=0`, `GIT_PAGER=cat`, `LC_ALL=C`. Nothing
     else of the app's environment reaches git.
   - stdout is collected as a Buffer up to `opts.maxBytes`; past it the child gets `SIGKILL` and the result is `ok` with `truncated: true` and
     the bytes read so far. stderr keeps only its first non-empty line, at most 200 characters.
   - `opts.timeoutMs`: past it `SIGKILL` and `{ kind: 'failed', reason: 'timed out' }`.
   - Exit 0 → `{ kind: 'ok', stdout, truncated }`; other exit → `{ kind: 'failed', reason: <first stderr line> ?? 'git exited with code <n>', exitCode }`;
     ENOENT on spawn → `missing`. Never rejects, never throws.
   - Residual risk, accepted in P1: a repo-local `filter.<name>.clean` (e.g. git-lfs) can still run during `status`.
2. **Space guard** `src/main/ipc/git.ts`: every `git.*` handler takes `path: unknown`; it must be a string equal to the `path` of an entry of
   `spacesService().list()`, else it throws `Not a space: the path is not in the Spaces list` (no git runs). The chat folder is never a space.
3. **Changes** `src/main/git/changes.ts`, `spaceChanges(path, deps): Promise<SpaceChanges | null>`:
   1. `runGit(path, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'], { timeoutMs: 10_000, maxBytes: 5_000_000 })`.
      `missing` or `failed` → log B5, return `null`.
   2. `changed` = the number of entries whose line starts with `1 `, `2 `, `u ` or `? ` (`#` headers and `!` ignored entries never count;
      a `2 ` rename entry counts once: skip the NUL-separated original path that follows it).
   3. `unborn` = a header `# branch.oid (initial)`.
   4. `runGit(path, ['for-each-ref', '--count=1', '--format=%(refname)', 'refs/remotes'], …10 s, 64 KB)`: empty stdout → `hasRemote = false`.
   5. `ahead` = 0 when `unborn` or `!hasRemote`; else `runGit(path, ['rev-list', '--count', 'HEAD', '--not', '--remotes'], …10 s, 64 KB)`,
      the trimmed number (P9). A failure in 4 or 5 → log B5, return `null`.
   6. `state` (P16) = `'merging'` when `<gitdir>/MERGE_HEAD` exists, else `'rebasing'` when `<gitdir>/rebase-merge` or `<gitdir>/rebase-apply`
      exists, else `null`; `<gitdir>` from `gitDirOf(path)` (B4); `lstat` only, a missing gitdir gives `null`.
   7. Returns `{ changed, ahead, state }`.
4. **Git dir** `src/main/spaces/branch.ts`, `gitDirOf(path, fs = nodeFs): string | null`: `<path>/.git` when it is a directory (`lstat`, not a
   symlink); else the `gitdir:` target of a regular `.git` file read like `spaceBranch` (`openRegular`, 4096 bytes), resolved against `path` when
   relative; else `null`. Never throws.
5. **Log** (P11): a failed or missing git logs `log('warn', 'git', 'git failed' | 'git not found', { reason })` at most once per space path per
   distinct reason per app run (a `Set` of `path + '\0' + reason` in `changes.ts`). The path is never logged. Nothing else is logged.
6. **Indicator** `TabStrip` gets `changes?: SpaceChanges | null`. Inside the `.ws-branch` element, in order: `<span className="ws-branch-name">`
   with `branchText(branch)` plus ` (merging)` / ` (rebasing)` when `changes.state` is set; then, when `changes.changed > 0`,
   `<span className="ws-dirty">● {changed}</span>` (U+25CF); then, when `changes.ahead > 0`, `<span className="ws-ahead">↑{ahead}</span>` (U+2191).
   Missing, `null` or zero counts render nothing extra (P2, P11). `title` and `aria-label` of `.ws-branch` = `changesTitle(branch, changes)`.
7. **Tooltip** `BranchLabel.tsx`, `changesTitle(branch, changes)` (P15): `Branch: <branch>`, plus ` (merging)` / ` (rebasing)`, plus
   ` · <n> changed` when changed > 0, plus ` · <n> not pushed` when ahead > 0. `changes` null → exactly `branchTitle(branch)`.
8. **CSS** `workspace.css`: `.ws-branch` loses `max-width`, `overflow`, `text-overflow` and gets `display: inline-flex; gap: 6px; align-items: baseline;`.
   `.ws-branch-name { max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }`; `.ws-dirty, .ws-ahead { flex: none; }`.
9. **Freshness** `src/renderer/src/spaces/useSpaceChanges.ts`, `useSpaceChanges(path: string | null): SpaceChanges | null` (P3): `null` path →
   `null`, no call. Otherwise calls `api.git.changes(path)` on mount and path change, again 400 ms after the last `session:summary` event
   (debounced), and on window `focus`; a rejected call gives `null`. A result for a path that is no longer current is dropped. Listeners and the
   timer are removed on unmount. `SpaceWorkspace` calls it with `isChat ? null : path` and passes `changes` to `TabStrip`.

### 57b: diff, window, view

10. **Diff** `src/main/git/diff.ts`, `spaceDiff(path, deps): Promise<SpaceDiff>`:
    - Not a repo or git missing/failed in step 1 → `{ error: 'git not found' }` or `{ error: 'git failed: <reason>' }` (P11), nothing else.
    - **Uncommitted** (P4, P12): status as B3.1 gives the entries. Tracked changes: `runGit(path, ['diff', '--no-ext-diff', '--no-textconv',
      '--no-color', '-M', '--patch', base])` with `base` = `HEAD`, or the empty tree `4b825dc642cb6eb9a060e54bf8d69288fbee4904` when unborn;
      30 s, `maxBytes` 20 MB. Split into files at `diff --git `. Status letters: `M`, `A`, `D`, `R` (with `oldPath`), `U` for a `u ` entry,
      `?` for untracked. Untracked files (P13): read in TypeScript through `openRegular`, at most 1 MB + 1 byte; a NUL byte in the first
      8000 bytes → binary; else every line as `+`, hunk header `@@ -0,0 +1,<n> @@`. A symlink, FIFO or unreadable file → binary.
    - **Not pushed** (P4, P9, P14): only when `hasRemote` and not unborn. `runGit(path, ['log', '--no-ext-diff', '--no-textconv', '--no-color',
      '-M', '--patch', '--max-count=50', '--format=%x1e%H%x1f%h%x1f%an%x1f%aI%x1f%s%x1f', 'HEAD', '--not', '--remotes'])`, 30 s, 20 MB; split at
      `\x1e`. Newest first. `olderNotShown` = `ahead − 50` when positive, else 0.
    - **Caps** (P10), per file: a `Binary files … differ` patch or binary untracked file → `binary: true`, no patch. More than 3,000 patch lines
      or more than 1,000,000 bytes → `tooLarge: <line count>`, no patch. At most 500 files in total over both sections, uncommitted first; a
      truncated git output or a 501st file → `truncated: true`.
11. **Window** `src/main/git/diffWindow.ts`, `openDiffWindow(path, name, branch)` (P6, P7): a `Map<path, BrowserWindow>`. An open, not destroyed
    window for the path → `restore()` if minimised, `show()`, `focus()`, nothing else. Otherwise a new `BrowserWindow({ width: 1100, height: 760,
    minWidth: 700, minHeight: 400, title, backgroundColor: windowBackground(theme, …), webPreferences: same as the main window })` with the same
    `setWindowOpenHandler` and `will-navigate` guards (extract them from `createWindow` into `guardWebContents(window)` in `index.ts` and use it in
    both), `page-title-updated` always prevented, loading the renderer with `query { ...(testCopy ? { testCopy: '1' } : {}), theme, view: 'diff', space: path }`.
    Title: `Changes — <name> (⎇ <branch>)`, or `Changes — <name>` when branch is null; a test copy prefixes `windowTitle(true) + ' — '`. `closed`
    removes the map entry. Quitting the app closes it with every other window; nothing else closes it.
12. **IPC** (`src/main/ipc/git.ts`, guard B2): `git.diff(path)` → `spaceDiff`; `git.openDiffWindow(path)` → name and branch from the space's list
    entry; `git.openFile(path, file)` → `file` must be a string from the last `spaceDiff` result of that path (kept in a `Map`), joined to `path`,
    then `realpath` must stay inside `realpath(path)`, else throw `Not a changed file`; then `openFolderInVsCode(joined)` (P5).
13. **Main window** `src/main/platform/mainWindow.ts`: `setMainWindow(w)`, `mainWindow(): BrowserWindow | undefined` (undefined when unset or
    destroyed). `createWindow` calls `setMainWindow`. `focusOrCreateWindow`, `activate` (`mainWindow() === undefined` → `createWindow()`), and both
    `getAllWindows()[0]` uses in `overview/runtime.ts` use `mainWindow()`. `emitEvent` targets are unchanged.
14. **Renderer entry** `main.tsx`: when `new URLSearchParams(location.search).get('view') === 'diff'`, render
    `<DiffApp space={…get('space')} />` (from `src/renderer/src/diff/DiffApp.tsx`) instead of `<App />`. Theme runtime as today.
15. **View** `src/renderer/src/diff/`:
    - Toolbar: the window title text; a two-button toggle `Unified` / `Side by side` (`aria-pressed`) bound to `settings.diffLayout` through
      `api.settings.update({ diffLayout })` (P8); a `Refresh` button.
    - Left column (`src/renderer/src/diff/DiffList.tsx`), each section a `<section className="df-section">` whose first line is its label: `Uncommitted (<n>)` then `Not pushed (<ahead>)` (P15); a section with 0 entries is left out. Under Not pushed, per commit a
      header `<short hash> <subject>` with `<author> · <YYYY-MM-DD HH:MM local>` and its files. Each file row: status letter, path
      (`old → new` for a rename). `olderNotShown > 0` → a row `and <n> older commits not shown`. `truncated` → a row `Some changes are not shown`.
    - Right: the selected file (first file selected on load) with a header (path, `Open in VS Code` button → `api.git.openFile`; a rejection's
      message shows beside it). Body: binary → `Binary file changed`; `tooLarge` → `Diff too large (<n> lines)`; else the hunks, highlighted with
      `hljs.highlight(line, { language })` where `language` comes from `hljs.getLanguage(<extension>)`, plain text when unknown. Unified: one
      table, columns old number, new number, text; `-` lines `.df-del`, `+` lines `.df-add`, hunk headers `.df-hunk`. Side by side: old left,
      new right, deletions and additions of a hunk paired row by row, the shorter side padded with empty rows.
    - Empty (no sections): `No changes`. `error` → the error text only.
    - Reload (P7): on window `focus` and on `Refresh`; the selected file stays selected when it is still present.
    - `src/renderer/src/diff/parsePatch.ts`: `parsePatch(patch)` numbers the lines and `pairRows(lines)` pairs them for side by side; the view never parses in JSX.
16. **Tab strip click** (P6, P14): `.ws-branch` becomes `<button type="button" className="ws-branch">` with the same content, `title` and
    `aria-label`; `onClick` → `onOpenChanges()`. Also on a clean branch. `SpaceWorkspace` passes `onOpenChanges={() => void api.git.openDiffWindow(path)}`
    for a space and nothing for the chat folder; no `onOpenChanges` → it stays a `<span>`. CSS: the button has no border or background, `cursor: pointer`.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export interface SpaceChanges {
  /** Entries of `git status --porcelain=v2 --untracked-files=all` (tracked, conflicted, untracked); ignored files never. */
  changed: number
  /** Commits on HEAD that no remote-tracking branch contains; 0 without any `refs/remotes` ref or on an unborn branch. */
  ahead: number
  state: 'merging' | 'rebasing' | null
}
export type DiffStatus = 'M' | 'A' | 'D' | 'R' | 'U' | '?'
export interface DiffFile {
  path: string
  oldPath?: string
  status: DiffStatus
  binary: boolean
  /** Patch line count when over the cap; the patch is then omitted. */
  tooLarge: number | null
  /** The file's patch from its first `@@` line; '' when binary or tooLarge. */
  patch: string
}
export interface DiffCommit { hash: string; short: string; author: string; date: string; subject: string; files: DiffFile[] }
export type SpaceDiff =
  | { error: string }
  | { uncommitted: DiffFile[]; notPushed: DiffCommit[]; ahead: number; olderNotShown: number; truncated: boolean }
// AppSettings, add: /** Slice 57: the diff window's layout. Default 'unified'. */ diffLayout: 'unified' | 'split'
// ClaunesApi, add group (57a has `changes`; 57b adds the other three):
  git: {
    changes(path: string): Promise<SpaceChanges | null>
    diff(path: string): Promise<SpaceDiff>
    openDiffWindow(path: string): Promise<void>
    openFile(path: string, file: string): Promise<void>
  }

// src/main/git/run.ts
export type GitResult = { kind: 'ok'; stdout: Buffer; truncated: boolean } | { kind: 'missing' } | { kind: 'failed'; reason: string; exitCode?: number }
export const HARDEN: readonly string[]
export function runGit(cwd: string, args: string[], opts: { timeoutMs: number; maxBytes: number }, deps?: { git?: string; path?: string }): Promise<GitResult>
// src/main/git/changes.ts
export function spaceChanges(path: string, deps?: { run?: typeof runGit }): Promise<SpaceChanges | null>
// src/main/spaces/branch.ts (add)
export function gitDirOf(path: string, fs?: typeof nodeFs): string | null
// src/renderer/src/spaces/BranchLabel.tsx (add)
export function changesTitle(branch: string, changes: SpaceChanges | null): string
// src/renderer/src/spaces/useSpaceChanges.ts
export function useSpaceChanges(path: string | null): SpaceChanges | null
// TabStripProps (add): changes?: SpaceChanges | null (57a); onOpenChanges?: () => void (57b)

// src/main/git/diff.ts
export function spaceDiff(path: string, deps?: { run?: typeof runGit }): Promise<SpaceDiff>
// src/main/git/diffWindow.ts
export function openDiffWindow(path: string, name: string, branch: string | null): void
// src/main/platform/mainWindow.ts
export function setMainWindow(window: BrowserWindow): void
export function mainWindow(): BrowserWindow | undefined
// src/renderer/src/diff/parsePatch.ts
export interface DiffLine { kind: 'hunk' | 'ctx' | 'add' | 'del'; text: string; old: number | null; new: number | null }
export function parsePatch(patch: string): DiffLine[]
/** Side by side: per hunk, context lines pair with themselves; the k-th del pairs with the k-th add; the shorter side gets null. */
export function pairRows(lines: DiffLine[]): Array<[DiffLine | null, DiffLine | null]>
// src/renderer/src/diff/DiffList.tsx (pure, no api calls)
export function DiffList(props: { diff: SpaceDiff; selected: string | null; onSelect(key: string): void }): React.JSX.Element
// src/renderer/src/diff/DiffApp.tsx
export function DiffApp(props: { space: string }): React.JSX.Element
// scripts/eval-window.mjs: node scripts/eval-window.mjs <port> <expr> [urlSubstring]   (third argument optional: first page whose url contains it)
```

## Decisions

Follows 358-365 (VS Code opener, slice 47), 104 (app settings), 112 (what a space is), 485 (refresh triggers), 487 (gitdir reading limits), 491, 492, 495.
Amends 486 (P1). Waldo's answers (2026-11-09), released as decisions 496-512 (P1-P17):

- **P1** Git access: run the user's git, hardened (B1: fsmonitor, untracked cache, hooks off, no optional locks, `--no-ext-diff --no-textconv`,
  minimal env, timeout, output cap). Amends 486. Accepted residual risk: a repo-local clean filter can run during `status`.
- **P2** Indicator: changed files (`● n`, staged + unstaged + untracked) and ahead (`↑n`); each hidden at 0; no behind count.
- **P3** Freshness: only the space whose workspace is open, on `session:summary` (400 ms debounce) and window focus; no timer, no watcher.
- **P4** Diff scope: two sections, uncommitted (working tree vs HEAD) and each unpushed commit with its own diff.
- **P5** Actions: read-only, plus Open in VS Code per file and Refresh. Claunes never changes the repo.
- **P6** Form: a separate window, one per space; clicking again focuses it; all close when the app quits.
- **P7** Window refresh: on its focus and its Refresh button; it never reloads by itself otherwise.
- **P8** Layout: unified by default, a Side by side toggle, remembered in app settings (`diffLayout`); highlight.js.
- **P9** No upstream: ahead = commits on HEAD not on any remote-tracking branch; no `refs/remotes` at all → no ↑ and no Not pushed section.
- **P10** Limits: binary → `Binary file changed`; over 3,000 lines or 1 MB per file → `Diff too large (<n> lines)`; at most 500 files; git
  output capped at 20 MB; then `Some changes are not shown`.
- **P11** Errors: the strip shows only `⎇ <branch>`, one warn log line; the window shows `git not found` or `git failed: <reason>`; 10 s timeout for
  status, 30 s for the diff.
- **P12** Uncommitted: one list vs HEAD, status letters M A D R U ?, staged and unstaged together.
- **P13** Untracked files: full content as added lines, same caps; ignored files never.
- **P14** Click target: branch and counts are one button, also on a clean branch.
- **P15** Wording: title `Changes — <name> (⎇ <branch>)`; sections `Uncommitted (n)`, `Not pushed (n)`; `No changes`; tooltip
  `Branch: main · 3 changed · 2 not pushed` (zero parts left out). Unpushed commits: the 50 newest, then `and N older commits not shown`.
- **P16** Merge state: `⎇ main (merging)` / `(rebasing)` from `MERGE_HEAD`, `rebase-merge`, `rebase-apply` in the gitdir; conflicts as `U`.
- **P17** Parts: two, 57a (runner, changes, indicator) then 57b (diff, window, view).

## Tests (Red first)

All git tests run the real `git` in temp dirs under `os.tmpdir()` (`git init -q`, commits with `-c user.name=T -c user.email=t@example.invalid`);
never in the repo itself.

`tests/gitRun.test.ts` (57a):
- R1 `runGit(d, ['--version'], …)` → `ok`, stdout starts with `git version`.
- R2 `deps.git` = a missing path → `{ kind: 'missing' }`; `deps.path` = an empty temp dir and no `deps.git` → `missing`.
- R3 `deps.git` = a temp script `sleep 5` with `timeoutMs: 200` → `failed`, reason `timed out`, settles under 1 s.
- R4 `deps.git` = a script printing 100 KB with `maxBytes: 1000` → `ok`, `truncated: true`, `stdout.length` ≤ 1000 + one chunk (≤ 65,536).
- R5 `deps.git` = a script that writes its argv and `env` to a temp file → argv starts with `HARDEN`; env keys ⊆ {PATH, HOME, USER, LANG, TMPDIR,
  GIT_TERMINAL_PROMPT, GIT_OPTIONAL_LOCKS, GIT_PAGER, LC_ALL}; a `CLAUNES_TEST_SECRET` set on `process.env` is absent.
- R6 a script exiting 3 with stderr `\nboom\nmore` → `failed`, reason `boom`, exitCode 3.

`tests/gitChanges.test.ts` (57a):
- C1 fresh repo, one commit, no changes, no remote → `{ changed: 0, ahead: 0, state: null }`.
- C2 one modified, one staged new, one untracked file, one ignored (`.gitignore`) → `changed: 3`.
- C3 a rename (`git mv a b`) → counts 1.
- C4 `git clone` of C1's repo into a second temp dir, two new commits → `ahead: 2`; a never-pushed branch from that clone with one more commit → `ahead: 3`.
- C5 unborn repo (`git init`, one untracked file) → `{ changed: 1, ahead: 0, state: null }`.
- C6 a merge conflict (`git merge` of two branches editing the same line) → `state: 'merging'`, `changed ≥ 1`; `.git/rebase-merge` created as a directory instead → `'rebasing'`.
- C7 **fsmonitor**: `git config core.fsmonitor <temp script that touches <marker>>` in the repo → `spaceChanges` → marker file does not exist.
- C8 a folder that is not a repo → `null`, and the spy `log` got exactly one `git failed` warn; a second call → still one.
- C9 `gitDirOf`: directory `.git` → `<d>/.git`; `.git` file `gitdir: ../real/.git/worktrees/w` → that resolved dir; `.git` a symlink → `null`; none → `null`.
- C10 `ipc/git.ts` guard: `changes('/not/a/space')` with a stub `spacesService` listing `/a` → throws `Not a space: the path is not in the Spaces list`; the stub runner was not called.

`tests/spaceChangesView.test.ts` (57a, `renderToStaticMarkup`):
- V1 `changesTitle('main', null)` = `Branch: main`; `{changed: 3, ahead: 2, state: null}` → `Branch: main · 3 changed · 2 not pushed`; `{0, 2, 'merging'}` → `Branch: main (merging) · 2 not pushed`.
- V2 `TabStrip` (props as `tests/spacesBranchView.test.ts` V6) with `branch: 'main'`, `changes: {3, 2, null}` → `.ws-branch` contains `⎇ main`, `class="ws-dirty"` with `● 3`, `class="ws-ahead"` with `↑2`, title as V1, still before `New session in r`.
- V3 `changes: {0, 0, null}` and `changes: null` → no `ws-dirty`, no `ws-ahead`.
- V4 `changes: {0, 0, 'rebasing'}` → `⎇ main (rebasing)`.

`tests/gitDiff.test.ts` (57b):
- D1 repo with one commit; modify `a.ts`, delete `b.ts`, add untracked `c.ts` (2 lines) → `uncommitted` statuses `M`, `D`, `?`; `c.ts` patch is `@@ -0,0 +1,2 @@` + two `+` lines.
- D2 a binary file (bytes with NUL) changed and one untracked → both `binary: true`, `patch: ''`.
- D3 a file changed by 3,001 lines → `tooLarge: >3000`, `patch: ''`.
- D4 501 untracked files → 500 files, `truncated: true`.
- D5 clone with 52 local commits → `notPushed.length` 50, newest first, `olderNotShown` 2, each with `short`, `subject`, `files`.
- D6 no remote → `notPushed: []`, `ahead: 0`; unborn repo with a staged file → its diff against the empty tree, status `A`.
- D7 **external diff**: `git config diff.external <script touching marker>` and a `.gitattributes` `*.txt diff=x` with `diff.x.textconv <script touching marker2>` → `spaceDiff` → neither marker exists.
- D8 not a repo → `{ error: 'git failed: <first stderr line>' }`; runner stub returning `missing` → `{ error: 'git not found' }`.

`tests/diffWindow.test.ts` (57b, Electron's `BrowserWindow` mocked through an injected factory):
- W1 `openDiffWindow('/a', 'A', 'main')` twice → one window created; the second call calls `focus()`; title `Changes — A (⎇ main)`.
- W2 branch null → title `Changes — A`; test copy → title starts with `windowTitle(true) + ' — '`.
- W3 the load query contains `view=diff` and `space=/a`; `closed` then open → a new window.
- W4 `mainWindow()` returns the window passed to `setMainWindow`, and `undefined` after it is destroyed, while a diff window exists.
- W5 `openFile` with a file not in the last diff → throws `Not a changed file`; a symlink in the space pointing outside → throws `Not a changed file`.

`tests/diffView.test.ts` (57b):
- P1 `parsePatch('@@ -1,2 +1,3 @@\n a\n-b\n+c\n+d\n')` → hunk, ctx(1,1), del(2,null), add(null,2), add(null,3).
- P2 `DiffList` (`renderToStaticMarkup`) with uncommitted 3, notPushed 2 commits, `ahead` 6, `olderNotShown` 4, `truncated` → labels `Uncommitted (3)`, `Not pushed (6)`, `and 4 older commits not shown`, `Some changes are not shown`.
- P3 `DiffList` with an empty diff → `No changes`; with `{ error: 'git not found' }` → text is only `git not found`.
- P4 `pairRows(parsePatch('@@ -1 +1,3 @@\n-a\n+b\n+c\n+d\n'))` → after the hunk row, 3 rows; left is the del in row 1 and null in rows 2 and 3.
- P5 settings: `loadAppSettings` of a file without `diffLayout` → `'unified'`; `validate({ diffLayout: 'wide' })` throws `diffLayout must be unified or split`.

**Mutations:** 57a: remove `'-c', 'core.fsmonitor=false'` from `HARDEN` → C7 must fail (the marker exists). 57b: remove `--no-ext-diff` from
the uncommitted `diff` call → D7 must fail.

## Smoke

Scratch only, fake SDK, `Test-*` profiles. Inside Claunes (`CLAUNES_AGENTS_SESSION=1`) first `scripts/build-app-copy.sh --adhoc` and
`export SMOKE_APP=<bundle it prints>`; never touch the running app. git runs only in the scratch repo. Expected output after `#`. Waits are
3 s (a hidden test copy throttles timers; review of slice 56).

```sh
CLAUNES_HOME=$(mktemp -d); export CLAUNES_HOME
R="$CLAUNES_HOME/origin"; C="$CLAUNES_HOME/clone"; ID="-c user.name=T -c user.email=t@example.invalid"
git init -q -b main "$R"; echo a > "$R/a.ts"; git -C "$R" add a.ts; git -C "$R" $=ID commit -qm one     # zsh: $=ID splits
git clone -q "$R" "$C"; echo b >> "$C/a.ts"; git -C "$C" $=ID commit -qam two; echo x > "$C/new.ts"
CLAUNES_HOME="$CLAUNES_HOME" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9357     # TEST COPY banner; pid printed
E() { node scripts/eval-window.mjs 9357 "$1" "${2:-}"; }
W='new Promise(r => setTimeout(r, 3000))'
ACC=$(E "window.claunes.accounts.create({label:'Test-Acc'}).then(a => a.id)" | tr -d '"')
P=$(E "window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', accountId: '$ACC'}).then(p => p.id)" | tr -d '"')
E "window.claunes.sessions.start({profileId: '$P', projectPath: '$C'}).then(s => s.id)"
E "$W.then(() => { [...document.querySelectorAll('.sp-name')].find(n => n.textContent.startsWith('clone')).click() }).then(() => $W).then(() => [document.querySelector('.ws-branch')?.textContent, document.querySelector('.ws-branch')?.title])"
#   57a: ["⎇ main● 1↑1","Branch: main · 1 changed · 1 not pushed"]
echo y > "$C/other.ts"
E "window.dispatchEvent(new Event('focus')); $W.then(() => document.querySelector('.ws-dirty')?.textContent)"
#   "● 2"
# 57b only:
E "document.querySelector('.ws-branch').click(); $W.then(() => 'ok')"
E "document.title + ' | ' + [...document.querySelectorAll('.df-section')].map(s => s.textContent.split('\n')[0]).join(' / ')" "view=diff"
#   "TEST COPY — Changes — clone (⎇ main) | Uncommitted (2) / Not pushed (1)"   (title text as windowTitle(true) gives it)
E "document.querySelector('.ws-branch').click(); $W.then(() => 'again')"
node -e "fetch('http://127.0.0.1:9357/json').then(r=>r.json()).then(t=>console.log(t.filter(x=>x.type==='page'&&x.url.includes('view=diff')).length))"
#   1   (the second click focused the existing window)
```

Stop only the printed pid; remove `$CLAUNES_HOME`.

## Manual steps for waldo

- M1 (after release, not blocking): open a real repo space with uncommitted work; the strip shows `● n ↑m`; clicking opens the Changes window;
  Side by side and Open in VS Code work.

## Files

- 57a owns `src/main/git/run.ts`, `src/main/git/changes.ts`, `src/main/ipc/git.ts`, `src/renderer/src/spaces/useSpaceChanges.ts`,
  `tests/{gitRun,gitChanges,spaceChangesView}.test.ts`. Edits: `contracts.ts` (SpaceChanges, `git.changes`), `shared/ipc.ts` (`'git'` in
  `API_GROUPS`), `ipc/index.ts` (`registerGit()`), `spaces/branch.ts` (`gitDirOf`), `BranchLabel.tsx` (`changesTitle`), `TabStrip.tsx`,
  `SpaceWorkspace.tsx`, `workspace.css`.
- 57b owns `src/main/git/diff.ts`, `src/main/git/diffWindow.ts`, `src/main/platform/mainWindow.ts`, `src/renderer/src/diff/**`,
  `tests/{gitDiff,diffWindow,diffView}.test.ts`. Edits: `contracts.ts` (diff types, `diffLayout`, three `git` methods), `ipc/git.ts`,
  `index.ts` (`guardWebContents`, `setMainWindow`, `mainWindow()` uses), `overview/runtime.ts` (two `mainWindow()` uses),
  `appSettings/{store,validate}.ts` (`diffLayout`), `main.tsx`, `TabStrip.tsx`, `SpaceWorkspace.tsx`, `workspace.css`, `scripts/eval-window.mjs`.
- Shared one-line edits: `README.md` (one line per part in the Spaces section), `STATUS.md` rows, `DECISIONS.md` untouched by the coders.

## Done when

README describes the indicator (57a) and the Changes window (57b); `STATUS.md` rows `done`; each part reviewed by `claunes-reviewer` (LAND) and landed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
