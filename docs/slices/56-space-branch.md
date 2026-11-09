---
slice: 56
title: Branch of a space
parts: 56
depends: 17b, 21b, 30, 51
owns.56: src/main/spaces/branch.ts, src/renderer/src/spaces/BranchLabel.tsx, tests/spacesBranch.test.ts, tests/spacesBranchView.test.ts
edits.56: src/shared/contracts.ts, src/main/spaces/service.ts, src/main/spaces/instance.ts, src/renderer/src/spaces/useSpaces.ts, src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/spaces/spaces.css, src/renderer/src/workspace/TabStrip.tsx, src/renderer/src/workspace/SpaceWorkspace.tsx, src/renderer/src/workspace/workspace.css
---

# Slice 56: Branch of a space

`now`, released by waldo 2026-11-09. Depends on: 17b (`readBranch`, `openRegular`), 21b (the tab strip), 30 (spaces are repos), 51 (the current space header), all done.
Decisions: 77, 99 (P2), 103 (P2), 112, 426, 427, 485-493 (P1-P9 below). Owns: `src/main/spaces/branch.ts`, `src/renderer/src/spaces/BranchLabel.tsx`,
`tests/spacesBranch.test.ts`, `tests/spacesBranchView.test.ts`. One part.

## Goal

Every space shows the git branch its folder is on: as a muted `⎇ main` line under the space's name in the Spaces sidebar, and as a
`⎇ main` label at the right of the space's workspace tab strip, before `+`. The branch is read again whenever the spaces list
refreshes and when the window gets focus.

Out of scope: a dirty marker, ahead/behind or any other git state (P2); running `git` in any form; a branch per session or per tab;
a session that moved into a worktree with `EnterWorktree` (the space's folder is what is read); the Chats workspace; Done and history
rows; the right panel's Environment > Branch (17b, unchanged); a click action on the label.

## Verified against the code (2026-11-09, 6195041)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `readBranch(projectPath, fs: GitFs)` reads `<path>/.git/HEAD`, else follows a `.git` pointer file (`gitdir: …`, relative or absolute) to that dir's `HEAD`; returns the branch after `refs/heads/`, `<7 hex> (detached)` for a 40/64-hex HEAD, null otherwise. Never runs `git` | `src/main/files/git.ts:3-28` | Reused as is; this slice only supplies the `readFile` |
| `openRegular(fs, path)` opens with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK`, returns null for a missing path, a directory, a symlink (last component), a FIFO or a device; other errors throw | `src/main/files/regular.ts:20-54` | The file reader of P3; a `.git` directory makes the HEAD-first path of `readBranch` work |
| 17b's reader caps at `ENV_READ_LIMIT = 4096` and goes through the session's boundary (`readSmall(summary)`) | `src/main/files/service.ts:60-61,214-235,370-375` | A space has no session: the same 4 KB cap, without the session boundary (P3) |
| `Space` has `path`, `name`, `lastActivityAt`, `lastProfileId`, `defaultProfileId`, `active`, `done`, `historyCount`, `hidden`, optional `worktreePaths`; no branch | `src/shared/contracts.ts:346-367` | Add `branch?: string | null` (add-only, P4) |
| `createSpacesService(deps).list()` returns `buildSpaces(...)` directly; `SpacesDeps` has injected `classifyFolder`, optional `isChat`, `now` | `src/main/spaces/service.ts:7-21,32-35` | Add an optional dep `readBranch?(path): string \| null`; `list()` maps every space to `{ ...space, branch }` |
| The app's one service is built in `spacesService()` with the real `classifyFolder` | `src/main/spaces/instance.ts:12-21` | Pass `readBranch: spaceBranch` there |
| The renderer gets spaces from `api.sessions.spaces()` → `spacesService().list()` | `src/main/ipc/sessions.ts:71` | No new IPC (P4) |
| `useSpaces` loads once, then reloads on `session:summary` (400 ms, replacing) and `archive:progress` (4000 ms, not replacing) | `src/renderer/src/spaces/useSpaces.ts:22-58` | Add a `window` `focus` listener: `schedule(400, true)` (P1); removed on unmount |
| The sidebar row: `.sp-name` holds `.sp-title` and, only when `hint !== null`, `<span className="sp-hint">{hint}</span>`; `hint` is `pathHint(path)` for duplicate names | `src/renderer/src/spaces/SpacesSection.tsx:63-66,157,202` | The second line becomes `SpaceSubline` (P5) |
| Hidden rows render their own `.sp-head.hidden-row` with the same title + hint | `src/renderer/src/spaces/SpacesSection.tsx:232-236` | Use `SpaceSubline` there too (P6: every listed space) |
| `.sp-hint` is 11px, muted, one line, `overflow: hidden; text-overflow: ellipsis; white-space: nowrap` | `src/renderer/src/spaces/spaces.css:48-54` | The combined line is cut with … by the existing rule |
| `TabStrip` renders `.ws-strip` (tabs, `flex: 1`), then the `+` button (`.ws-act`, `aria-label` `New session in <name>` or `newLabel`), then Split. It has no branch and does not show the space's name | `src/renderer/src/workspace/TabStrip.tsx:11-25,53-140`; `workspace.css:9-25,137-162` | New optional prop `branch`; the label goes between `.ws-strip` and `+` (P7) |
| `SpaceWorkspace` finds `space = spaces.find(s => normalizePath(s.path) === path)`, knows `isChat`, and always renders `TabStrip`, also with no live session | `src/renderer/src/workspace/SpaceWorkspace.tsx:31,63-66,163-224`; decision 99 P2 | Pass `branch={isChat ? null : space?.branch ?? null}` |
| View tests render with `renderToStaticMarkup` under `environment: 'node'`; effects do not run | `tests/sidebarActionsView.test.ts:4,12`; `vitest.config.mts` | The focus reload is checked in the smoke, the markup in unit tests |
| `tests/filesGit.test.ts` already covers `readBranch` parsing with a fake fs | `tests/filesGit.test.ts:1-8` | This slice tests only the regular-file reader and the wiring, on real temp files |

## Behaviour

1. **Reading (main)** `src/main/spaces/branch.ts`, `spaceBranch(path, fs = nodeFs)`: `readBranch(path, { readFile })` where `readFile(p)`
   opens `p` with `openRegular(fs, p)`; null → `undefined`; otherwise reads `Math.min(stat.size, 4096)` bytes as UTF-8, closes the file
   in `finally`, and returns the text. Any thrown error → `undefined`. `spaceBranch` itself never throws and never starts a process.
2. **List (main)** `createSpacesService(...).list()`: every space returned gets `branch: deps.readBranch?.(space.path) ?? null`.
   No caching: every `list()` reads again (P1). Hidden and non-active spaces included (P6). A folder that is not a repo, a symlinked
   `HEAD`, a `HEAD` that is not a ref or a hash: `null`.
3. **Refresh (renderer)** `useSpaces`: in the existing effect, `window.addEventListener('focus', onFocus)` with `onFocus = () => schedule(400, true)`;
   the cleanup removes it.
4. **Text** `src/renderer/src/spaces/BranchLabel.tsx`:
   - `branchText(branch: string): string` → `` `⎇ ${branch}` `` (U+2387, one space).
   - `branchTitle(branch: string): string` → `` `Branch: ${branch}` ``.
   - Detached shows what `readBranch` returns, e.g. `⎇ abc1234 (detached)`, title `Branch: abc1234 (detached)`.
5. **Sidebar** `SpaceSubline({ branch, hint })` in `BranchLabel.tsx`: renders `null` when both are null. Otherwise one
   `<span className="sp-hint">` holding, in order: when `branch !== null`, `<span className="sp-branch" title={branchTitle} aria-label={branchTitle}>{branchText}</span>`;
   when both are present, the text ` · ` (space, U+00B7, space); when `hint !== null`, the hint text. `SpacesSection.tsx` replaces
   `{hint !== null && <span className="sp-hint">{hint}</span>}` (line 65) with `<SpaceSubline branch={space.branch ?? null} hint={hint} />`, and the
   hidden row's `{dupes.has(space.name) && …}` (line 235) with `<SpaceSubline branch={space.branch ?? null} hint={dupes.has(space.name) ? pathHint(space.path) : null} />`.
   The `.sp-head` keeps `title={space.path}`; hovering the branch shows its own title.
6. **Tab strip** `TabStrip` gets `branch?: string | null`. When it is a non-empty string, it renders, directly after the `.ws-strip` div and before
   the `+` button: `<span className="ws-branch" title={branchTitle} aria-label={branchTitle}>{branchText}</span>`. Otherwise nothing.
   `SpaceWorkspace` passes `branch={isChat ? null : (space?.branch ?? null)}`.
7. **CSS**
   - `spaces.css`: `.sp-branch { color: inherit; }` (the line's ellipsis already cuts long text; no other change).
   - `workspace.css`: `.ws-branch { flex: none; max-width: 160px; margin: 0 6px; font-size: 12px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }`.
8. No new logging. Nothing written anywhere.

## Interfaces

```ts
// src/shared/contracts.ts (add-only, inside interface Space, after worktreePaths)
  /** Slice 56: the folder's current git branch from `.git/HEAD` (`<7 hex> (detached)` when detached); null when not a repo or unreadable. Set by `list()`; optional for fixtures. */
  branch?: string | null

// src/main/spaces/service.ts (SpacesDeps, add)
  /** Slice 56: the branch of a space folder; omitted in tests that do not care (branch is then null). */
  readBranch?: (path: string) => string | null

// src/main/spaces/branch.ts
import * as nodeFs from 'node:fs'
export function spaceBranch(path: string, fs: typeof nodeFs = nodeFs): string | null

// src/renderer/src/spaces/BranchLabel.tsx
export function branchText(branch: string): string
export function branchTitle(branch: string): string
export function SpaceSubline(props: { branch: string | null; hint: string | null }): React.JSX.Element | null

// src/renderer/src/workspace/TabStrip.tsx (TabStripProps, add)
  /** Slice 56: the space's branch, shown before +; null or absent shows nothing. */
  branch?: string | null
```

## Decisions

Follows 77/112 (what a space is), 99 P2 (the strip shows without live sessions), 103 P2 (the duplicate-name hint), 426/427 (which spaces are
listed). Choices by waldo, 2026-11-09:

- **P1 (decision 485) Freshness:** re-read on every spaces refresh (every `session:summary`, 400 ms debounce) and on window focus. No watcher, no timer. A checkout in the middle of a turn shows at the turn's next status change.
- **P2 (decision 486) Content:** the branch name only, read from `.git/HEAD` as 17b does; detached as `abc1234 (detached)`. No dirty marker, never runs `git`.
- **P3 (decision 487) Read gate:** `<space>/.git/HEAD`, or the `.git` pointer then its gitdir's `HEAD`, only as a regular file via `openRegular` (no symlink as last component), at most 4096 bytes. No session boundary (a space has no session).
- **P4 (decision 488) Data path:** an optional `branch` field on `Space`, filled in by `spacesService().list()`; no new IPC.
- **P5 (decision 489) Sidebar format:** one muted second line `⎇ <branch> · <hint>`, the hint only when it exists today; cut with … by `.sp-hint`.
- **P6 (decision 490) Which spaces:** every listed space: active, under "Show all", and in "Hidden spaces".
- **P7 (decision 491) Where:** the sidebar row and the workspace tab strip, the strip label right of the tabs and before `+`, at most 160 px, cut with ….
- **P8 (decision 492) Tooltip and label:** `Branch: <name>` as `title` and `aria-label`, on both.
- **P9 (decision 493) Parts:** one part (main + renderer; small, sequential).

## Tests (Red first)

`tests/spacesBranch.test.ts` (real temp dirs under `os.tmpdir()`, no Electron):

- T1 `<d>/.git/HEAD` = `ref: refs/heads/main\n` → `spaceBranch(d)` is `'main'`.
- T2 `<d>/.git/HEAD` = 40 × `a` + `\n` → `'aaaaaaa (detached)'`.
- T3 `<d>/.git` is a file `gitdir: ../real/.git/worktrees/w\n`, `<parent>/real/.git/worktrees/w/HEAD` = `ref: refs/heads/feat/x\n` → `'feat/x'`.
- T4 `<d>/.git/HEAD` is a symlink to `<other>/HEAD` holding `ref: refs/heads/evil\n` → `null` (O_NOFOLLOW).
- T5 `<d>` with no `.git` → `null`; `<d>/.git/HEAD` a directory → `null`.
- T6 `<d>/.git/HEAD` = `ref: refs/heads/big\n` followed by 10 000 `x` → `'big'`, and a spy `fs` (wrapping `node:fs`, counting `readSync` lengths) shows no read longer than 4096.
- T7 `createSpacesService({ ...fixture deps as in tests/spacesDb.test.ts:154, readBranch: (p) => p === '<repo>' ? 'main' : null })` with one session in `<repo>` and one in `<other>` → `list()` gives `branch: 'main'` for `<repo>` and `null` for `<other>`.
- T8 the same service without `readBranch` → every `list()` entry has `branch === null`.

`tests/spacesBranchView.test.ts` (`renderToStaticMarkup`, node environment):

- V1 `branchText('main')` is `'⎇ main'`; `branchTitle('main')` is `'Branch: main'`.
- V2 `SpaceSubline({ branch: 'main', hint: '~/Src' })` → one `class="sp-hint"`, containing `class="sp-branch"` with `title="Branch: main"` and `aria-label="Branch: main"`, text `⎇ main · ~/Src` in that order.
- V3 `SpaceSubline({ branch: null, hint: '~/Src' })` → `<span class="sp-hint">~/Src</span>`, no `sp-branch`, no `·`.
- V4 `SpaceSubline({ branch: 'main', hint: null })` → contains `⎇ main`, no `·`.
- V5 `SpaceSubline({ branch: null, hint: null })` → `''`.
- V6 `TabStrip` (props: `tabs: []`, `layout: EMPTY_LAYOUT` from `workspace/layout.ts:28`, `name: 'r'`, `width: 1000`, `splitDisabledReason: null`, no-op callbacks) with `branch: 'feat/x'` → contains `class="ws-branch"` with `title="Branch: feat/x"` and text `⎇ feat/x`, and its index is before `aria-label="New session in r"`.
- V7 the same with `branch: null`, and with `branch` omitted → no `ws-branch`.

**Mutation:** in `spaceBranch`, replace the `openRegular` read with `fs.readFileSync(p, 'utf8')` (follows symlinks, no size cap). T4 must fail (it returns `'evil'`), and T6 must fail.

## Smoke

Scratch only, fake SDK, `Test-*` profiles. Inside Claunes (`CLAUNES_AGENTS_SESSION=1`) build a copy first with `scripts/build-app-copy.sh --adhoc`
and `export SMOKE_APP=<bundle it prints>`; never touch the running app. The repo is faked by writing `.git/HEAD` by hand: no `git` runs.
Expected output after `#`.

```sh
CLAUNES_HOME=$(mktemp -d); export CLAUNES_HOME
R="$CLAUNES_HOME/My Repo"; mkdir -p "$R/.git"; printf 'ref: refs/heads/feat/smoke\n' > "$R/.git/HEAD"
mkdir -p "$CLAUNES_HOME/Plain"
CLAUNES_HOME="$CLAUNES_HOME" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9356     # TEST COPY banner; "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9356 "$1"; }
W='new Promise(r => setTimeout(r, 900))'
ACC=$(E "window.claunes.accounts.create({label:'Test-Acc'}).then(a => a.id)" | tr -d '"')
P=$(E "window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', accountId: '$ACC'}).then(p => p.id)" | tr -d '"')
E "window.claunes.sessions.start({profileId: '$P', projectPath: '$R'}).then(s => s.id)"
E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/Plain'}).then(s => s.id)"
E "$W.then(() => [...document.querySelectorAll('.sp-head')].map(h => [h.querySelector('.sp-title').textContent, h.querySelector('.sp-branch')?.textContent ?? null, h.querySelector('.sp-branch')?.title ?? null]))"
#   contains ["My Repo","⎇ feat/smoke","Branch: feat/smoke"] and ["Plain",null,null]
E "[...document.querySelectorAll('.sp-name')].find(n => n.textContent.startsWith('My Repo')).click(); $W.then(() => [document.querySelector('.ws-branch')?.textContent, document.querySelector('.ws-branch')?.nextElementSibling?.getAttribute('aria-label')])"
#   ["⎇ feat/smoke","New session in My Repo"]
printf 'ref: refs/heads/main\n' > "$R/.git/HEAD"
E "window.dispatchEvent(new Event('focus')); $W.then(() => [document.querySelector('.ws-branch')?.textContent, [...document.querySelectorAll('.sp-branch')].map(b => b.textContent)])"
#   ["⎇ main",["⎇ main"]]   the focus reload picked up the new HEAD
printf '%s\n' aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa > "$R/.git/HEAD"
E "window.dispatchEvent(new Event('focus')); $W.then(() => document.querySelector('.ws-branch')?.textContent)"   # "⎇ aaaaaaa (detached)"
E "[...document.querySelectorAll('.sp-name')].find(n => n.textContent.startsWith('Plain')).click(); $W.then(() => document.querySelector('.ws-branch'))"   # null
```

Stop the copy by its pid (the smoke prints it). No manual steps for waldo; optional: look at a real repo space after the release.

## Files

Owned: `src/main/spaces/branch.ts`, `src/renderer/src/spaces/BranchLabel.tsx`, `tests/spacesBranch.test.ts`, `tests/spacesBranchView.test.ts`.

Edits, one concern each:

- `src/shared/contracts.ts`: add `branch?: string | null` to `Space` (add-only).
- `src/main/spaces/service.ts`: the optional `readBranch` dep and the map in `list()`.
- `src/main/spaces/instance.ts`: pass `readBranch: spaceBranch`.
- `src/renderer/src/spaces/useSpaces.ts`: the `focus` listener.
- `src/renderer/src/spaces/SpacesSection.tsx`: the two `SpaceSubline` replacements (lines 65 and 235).
- `src/renderer/src/spaces/spaces.css`: `.sp-branch`.
- `src/renderer/src/workspace/TabStrip.tsx`: the `branch` prop and the label.
- `src/renderer/src/workspace/SpaceWorkspace.tsx`: pass `branch`.
- `src/renderer/src/workspace/workspace.css`: `.ws-branch`.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the mutation was run and T4 and T6 failed; the smoke above passed; README (Spaces
section: one line on the branch) and the `STATUS.md` row updated; `claunes-reviewer` returned `LAND`; landed on main with `Slice 56` in the title.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
