---
slice: 134
title: Remote chats in local spaces
parts: 134a, 134b
depends: 133
owns.134a: src/shared/gitOrigin.ts, src/main/spaces/origin.ts, tests/gitOrigin.test.ts, tests/spaceOrigin.test.ts, tests/remoteHostOrigin.test.ts
edits.134a: src/shared/contracts.ts, src/main/spaces/service.ts, src/main/spaces/instance.ts, src/main/remote/host.ts, src/main/remote/hostInstance.ts, docs/slices/STATUS.md
owns.134b: src/renderer/src/remote/spaceMatch.ts, tests/spaceMatch.test.ts, tests/spacesRemoteRows.test.ts
edits.134b: src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/spaces/model.ts, src/renderer/src/nested/NestedRows.tsx, src/renderer/src/remote/RemoteSection.tsx, src/renderer/src/remote/remoteSectionModel.ts, src/renderer/src/remote/useRemoteOpen.ts, src/renderer/src/remote/remote.css, tests/remoteSection.test.ts, README.md, docs/slices/STATUS.md
---

# Slice 134: Remote chats in local spaces

`queued`. Depends on: 133 (done). Decisions: 62, 77, 78, 80, 102, 1490, 1491, 1495-1498, 1503, 1505, 1506, 1545-1550; P1-P15 below are decisions 1551-1565.
Two parts, strictly in order (P11): 134a (main: repo identity), 134b (renderer: merge). Owns: see the frontmatter.

## Goal

In a window that shows This Mac, the open chats of another Mac (MacMini1) stand inside the matching local space in the Spaces section,
mixed with the local chats and labelled `MacMini1`; a click opens them inline (slice 128). A chat matches a space on its repo (the
normalised git `origin` URL), else on the folder name. The Remote section keeps only what did not match, per folder (slice 133).

Out of scope, by name: starting a session on another Mac from a space (a later slice; decision 1511 stands); merging while the window is
attached (P4); the mini's finished chats (only the open list crosses, decision 1491); a row menu on remote rows (P9); remote chats in
hidden spaces (P3); any change to NEEDS ME, the quick switcher, notifications, the archive or the space workspace.

## Verified against the code (2026-12-02, commit fa79fff)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `Space` has `path`, `name`, `active`, `lastActivityAt`, `hidden`, `branch?`, `favorite?`; no repo identity | `src/shared/contracts.ts:565-590` | 134a adds `originKey?: string \| null` (add-only) |
| `SessionSummary` has `projectPath`; no repo identity | `src/shared/contracts.ts:202-207` | 134a adds `originKey?: string \| null` (add-only), set only by a host on what it sends |
| `list()` decorates spaces with `branch` from an injected `readBranch`; the instance injects `spaceBranch` | `src/main/spaces/service.ts:22, 34-37`; `src/main/spaces/instance.ts:29` | `originKey` is added the same way (`readOrigin`, `spaceOriginKey`) |
| The branch is read from `.git` files, never by running git (a repo's config can run programs); `gitDirOf` resolves `.git` dir or the `gitdir:` file; reads go through `openRegular` with a byte cap | `src/main/files/git.ts:3`; `src/main/spaces/branch.ts:13-51` | The origin is read from the config FILE, never `git config`; reuse `gitDirOf` |
| No code reads `.git/config` or a remote URL today | `grep -rn "\.git/config\|\[remote\|get-url" src/main` (no hits) | New reader in `src/main/spaces/origin.ts` |
| A watch client may invoke only `sessions:listOpen`; the host forwards `session:summary` of Claunes sessions to it | `src/main/remote/host.ts:40, 164, 278-280`; decision 1497 | `originKey` rides on those two; 1497 is unchanged (P5) |
| The host answers an invoke with `deps.dispatch` then encodes; events go through `send(event, payload)` once for all clients | `src/main/remote/host.ts:156-188, 268-281` | A new optional dep `decorate` is applied there |
| `sessions:listOpen` returns `openSessions(...)` = `{ sessions, more }` | `src/main/ipc/sessions.ts:38`; `src/main/remote/openList.ts:21` | `decorate` maps `value.sessions` |
| The watch client keeps summaries as received; its guard checks only `id` and `status` | `src/main/remote/watch.ts:127-129, 476, 497` | An extra field reaches the renderer unchanged; no edit in `watch.ts` |
| A remote URL can hold credentials (`https://user:token@host/...`) | git URL syntax | Only the normalised `host/path` key is ever kept or sent; never the raw URL (safety rule: never read, log or copy tokens) |
| The renderer gets the groups from `useOverview().remoteGroups` | `src/renderer/src/overview/OverviewProvider.tsx:36, 169` | Spaces and Remote sections both read it |
| `useRemoteOpen()` subscribes to `remote:open-session`; a second caller would open a notification twice | `src/renderer/src/remote/useRemoteOpen.ts:34-35` | `SpacesSection` must NOT call it; it uses `openRemoteRow(target, status, select)` (`inlineModel.ts:38`) |
| The selected remote row comes from route `remote-session` (`hostId`, `sessionId`) inside the hook | `src/renderer/src/remote/useRemoteOpen.ts:40-41` | 134b moves it into a pure `selectedRemoteOf(route)` used by both |
| `useRemote().status.showsHost` is true while the window shows another Mac | `src/shared/remote.ts:47-56` | Merge only when `showsHost` is false (P4) |
| The Spaces list shows only spaces with `active.length > 0` (or the kept path) until Show all | `src/renderer/src/spaces/model.ts:23-30` | `visibleSpaces` gets an `alsoOpen` set (P2) |
| Space order: open first, then `lastActivityAt` desc, then name, then path | `src/main/spaces/buildSpaces.ts:23-30` (`compareSpaces`) | The renderer re-sorts `others` with remote activity (P6) |
| Favorites are sorted by name, apart from the rest | `src/renderer/src/spaces/favorites.ts:8-12` | Favorites keep their order; they do get remote rows |
| A space's open rows render through `NestedRows` (children under parents), with `onContextMenu` | `src/renderer/src/nested/NestedRows.tsx:6-40`; `SpacesSection.tsx:136` | `NestedRows` gets optional remote rows, mixed by activity (P1) |
| NEEDS ME shows a remote row's Mac as `<span className="nm-host" title={name}>{name}</span>`; the style is in `remote.css` | `src/renderer/src/overview/NeedsMe.tsx:83-85`; `src/renderer/src/remote/remote.css:218-226` | Space rows use `sp-host`, added to that same CSS rule (P10) |
| `folderKey` cuts worktrees to their repo; `folderGroups` groups leftovers | `src/renderer/src/remote/remoteFolders.ts:14-44` (slice 133) | Matching uses `folderKey`; leftovers render through slice 133 unchanged |
| `groupBody` says `Nothing open on <name>.` for an open group with no sessions | `src/renderer/src/remote/remoteSectionModel.ts:24-30` | 134b: an open group with no sessions but `more > 0` shows only the more line (P15) |

## Behaviour

### Part 134a: repo identity (main)

1. **Normalise** (`src/shared/gitOrigin.ts`, `normalizeOrigin(url)`), pure (P7):
   1. `s = url.trim()`; empty: `null`.
   2. URL form (`/^[a-z][a-z0-9+.-]*:\/\//i`): `new URL(s)` inside try (a throw: `null`); protocol `file:`: `null`; `host = hostname`
      (no user, password or port), `path = pathname`.
   3. Else scp form `/^(?:[^@/\s]+@)?([^:/\s]{2,}):(.+)$/`: `host = m[1]`, `path = m[2]`. (`{2,}` keeps `C:\x` out.)
   4. Else `null` (a local path).
   5. `path`: drop leading `/`; drop trailing `/` (repeated), then a trailing `.git`, then trailing `/` again; empty: `null`.
   6. Return `` `${host}/${path}`.toLowerCase() ``.
2. **Config** (`src/main/spaces/origin.ts`, `originUrlOf(configText)`), pure: the first `url = <value>` line inside the section
   `[remote "origin"]` (header regex `/^\s*\[\s*remote\s+"origin"\s*\]\s*$/`), up to the next line starting with `[`; the value trimmed and
   surrounding double quotes removed; none: `null`. Only `origin` counts (P8).
3. **Read** (`origin.ts`, `spaceOriginKey(path, fs = nodeFs)`): `gitDir = gitDirOf(path, fs)` (`branch.ts`); null: `null`. If
   `<gitDir>/commondir` reads as a regular file, the config dir is `resolve(gitDir, <its first line trimmed>)` (a worktree), else `gitDir`.
   Read `<configDir>/config` through `openRegular`, at most 65536 bytes. Return `normalizeOrigin(originUrlOf(text))` (null when either is
   null). Never throws, never starts a process, never logs the text or the URL.
4. **Spaces** (`service.ts`): `SpacesDeps.readOrigin?: (path: string) => string | null`; `list()` sets
   `originKey: deps.readOrigin?.(space.path) ?? null` beside `branch`. `instance.ts` injects `readOrigin: spaceOriginKey`.
5. **Host** (`host.ts`): `RemoteHostDeps.decorate?: (summary: SessionSummary) => SessionSummary`.
   - In `onInvoke`, after `deps.dispatch`, when `frame.channel === 'sessions:listOpen'` and `value.sessions` is an array:
     `value = { ...value, sessions: value.sessions.map(safeDecorate) }`.
   - In `send`, when `event === 'session:summary'` and `isClaunesSummary(payload)`: `payload = safeDecorate(payload)` before encoding.
   - `safeDecorate(s)` returns `deps.decorate ? deps.decorate(s) : s`, and `s` unchanged when `decorate` throws.
   - Nothing else is decorated (`sessions:list`, other events unchanged).
6. **Host instance** (`hostInstance.ts`): `decorate: (s) => ({ ...s, originKey: spaceOriginKey(s.projectPath) })`. Read at each send, no
   cache (a changed origin shows at the next summary).
7. **Never the raw URL:** only the normalised key is stored on a `Space`, put on a summary or crosses the socket.

### Part 134b: the merge (renderer)

8. **When** (P4): only while `useRemote().status.showsHost === false`. Attached: `mergeRemote` returns no rows and the groups unchanged.
9. **Match** (`src/renderer/src/remote/spaceMatch.ts`, `matchSpace(spaces, remoteFolder, originKey)`), candidates = spaces with
   `hidden !== true` (P3), `name = folderName(remoteFolder)`, `originKey` `undefined` counts as `null`:
   - `originKey !== null`: `same` = candidates with `s.originKey === originKey`. One: that space. Several: the one of them whose `name`
     equals `name` when exactly one does, else `null` (P13). None: fall to the name rule below, among candidates whose `originKey` is
     `null` or `undefined` only (P12: different origins never match by name).
   - `originKey === null`: the name rule among all candidates.
   - Name rule: candidates with `s.name === name`; exactly one: that space's `path`; else `null`.
10. **Merge** (`mergeRemote(spaces, groups, attached)` → `{ bySpace: Map<string, RemoteRow[]>, leftovers: RemoteOpenGroup[] }`): for each
    group with `hostId !== null` and `state === 'open'`, each session: `matchSpace(spaces, folderKey(s.projectPath), s.originKey ?? null)`;
    a match goes to `bySpace[path]` as `{ hostId, hostName: group.name, session }` in group order; the rest stays. The leftover group is
    `{ ...g, sessions: kept }`; it is dropped when `kept.length === 0 && g.more === 0` (P14). Groups not `open` and the `This Mac` group are
    passed through unchanged.
11. **Rows in a space** (P1): `NestedRows` gets optional `remote?: readonly RemoteRow[]`, `selectedRemote?: { hostId: string | null;
    sessionId: string } | null`, `onSelectRemote?(row: RemoteRow): void`. `mixRows(nestRows(active), remote)` (in `spaceMatch.ts`) orders
    units newest activity first: a local unit is a depth-0 row with its depth-1 rows (activity of the depth-0 row), a remote row is its own
    unit; activity = the newest of `startedAt` and `endedAt`; a tie puts local first. Remote row markup:
    `<button key={`${hostId}:${id}`} className="sp-session remote{ selected}" onClick={() => onSelectRemote(row)} title={`${statusTitle(s)} · ${hostName}`}>`
    with the status badge, the title (`Untitled` when empty) and `<span className="sp-host" title={hostName}>{hostName}</span>`. No
    `onContextMenu` (P9).
12. **Click** (`SpacesSection.tsx`): `openRemoteRow({ hostId, sessionId: s.id }, status, select)` from `inlineModel.ts`; never
    `useRemoteOpen()` there. The highlight is `selectedRemoteOf(state.route)`.
13. **Visibility** (P2): `visibleSpaces` option `alsoOpen?: ReadonlySet<string>`; `inView` is `active.length > 0 || alsoOpen.has(path) ||
    path === keepPath`. `SpacesSection` passes the keys of `bySpace`.
14. **Order** (P6): `sortWithRemote(spaces, bySpace)` sorts `others` before `visibleSpaces`: open on any Mac first, then activity desc
    (the newer of `lastActivityAt` and the newest remote row's activity), then name, then path. Favorites keep their name order.
15. **Remote section** (`RemoteSection.tsx`): after `useRemoteOpen()` and `useShell()`, `const { spaces } = useOverview()` and
    `useRemote().status`; `leftovers = mergeRemote(spaces, groups, status.showsHost).leftovers` (memoised). Visibility, the count pill and
    the groups use `leftovers` (P14: the pill counts what the section lists).
16. **Cut rows** (P15, `groupBody`): `state === 'open' && sessions.length === 0 && more > 0` gives `{ kind: 'rows', line: null, retry:
    false }`, so only `and <n> more on <name>` shows.
17. **Selected** (`remoteSectionModel.ts`): `selectedRemoteOf(route)` returns `{ hostId, sessionId }` for route `remote-session`, else
    `null`; `useRemoteOpen` uses it instead of its inline code.
18. **CSS** (`remote.css`): the selector `.nm-host,\n.sw-host {` becomes `.nm-host,\n.sw-host,\n.sp-host {`. Nothing else.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
// in interface Space:
  /** Slice 134 (P7): the normalised `origin` URL of the folder's repo (`host/path`, lowercase), null when none. Set by `list()`. Never the raw URL. */
  originKey?: string | null
// in interface SessionSummary:
  /** Slice 134 (P5): set only by a host on what it sends to another Mac: the normalised origin of the session's repo; absent locally. */
  originKey?: string | null

// src/shared/gitOrigin.ts
export function normalizeOrigin(url: string | null): string | null

// src/main/spaces/origin.ts
export function originUrlOf(configText: string): string | null
export function spaceOriginKey(path: string, fs?: typeof import('node:fs')): string | null

// src/main/remote/host.ts, in RemoteHostDeps
  /** Slice 134: adds `originKey` to the summaries of `sessions:listOpen` and `session:summary`. A throw leaves the summary as is. */
  decorate?(summary: SessionSummary): SessionSummary

// src/renderer/src/remote/spaceMatch.ts
export interface RemoteRow { hostId: string; hostName: string; session: SessionSummary }
export interface RemoteMerge { bySpace: Map<string, RemoteRow[]>; leftovers: RemoteOpenGroup[] }
export function matchSpace(spaces: readonly Space[], remoteFolder: string, originKey: string | null): string | null
export function mergeRemote(spaces: readonly Space[], groups: readonly RemoteOpenGroup[], attached: boolean): RemoteMerge
export type MixedRow = { kind: 'local'; session: SessionSummary; depth: number } | { kind: 'remote'; row: RemoteRow }
export function mixRows(local: readonly { session: SessionSummary; depth: number }[], remote: readonly RemoteRow[]): MixedRow[]
export function sortWithRemote(spaces: readonly Space[], bySpace: ReadonlyMap<string, readonly RemoteRow[]>): Space[]

// src/renderer/src/remote/remoteSectionModel.ts
export function selectedRemoteOf(route: { kind: string; [key: string]: unknown }): { hostId: string | null; sessionId: string } | null

// src/renderer/src/spaces/model.ts
export function visibleSpaces(spaces: readonly Space[], options: { query: string; showAll: boolean; keepPath?: string | null; alsoOpen?: ReadonlySet<string> }): { shown: Space[]; more: number; collapsible: boolean }
```

## Decisions

Follows 62, 77, 78, 80 (no secrets cross), 102 (open spaces first), 1490, 1491 (only open Claunes chats cross), 1495, 1496, 1497 (watch
channels unchanged), 1498, 1503 (inline open), 1505, 1506, 1511 (start on another Mac stays out), 1545-1550 (slice 133). New, asked of
waldo on 2026-12-01 and 2026-12-02 (released as decisions 1551-1565):

- **P1** (decision 1551) In a matched space the mini's open chats are mixed among the local open rows by activity, each labelled with its Mac. waldo: as recommended.
- **P2** (decision 1552) A space whose only open chats run on another Mac counts as open and shows in the short list. waldo: as recommended.
- **P3** (decision 1553) A chat matching a hidden space stays in the Remote section; hidden spaces get no remote rows. waldo: as recommended.
- **P4** (decision 1554) Merging happens only in a window that shows This Mac; while attached the Remote section stays as slice 133 makes it. waldo: as recommended.
- **P5** (decision 1555) The host adds an optional `originKey` to the summaries it sends (`sessions:listOpen`, `session:summary`), read from the repo's config file; decision 1497 is unchanged. waldo: as recommended.
- **P6** (decision 1556) Spaces with an open chat on any Mac sort first, then newest activity including remote activity. waldo: as recommended.
- **P7** (decision 1557) Origins compare normalised: host and path only, without scheme, user, password, port, trailing `.git` and `/`, lowercase. waldo: as recommended.
- **P8** (decision 1558) Only the remote named `origin` counts; without it a folder has no origin. waldo: as recommended.
- **P9** (decision 1559) A right-click on a remote row in Spaces does nothing. waldo: as recommended.
- **P10** (decision 1560) A remote row shows its Mac like NEEDS ME does (`sp-host`, the `nm-host` style). waldo: as recommended.
- **P11** (decision 1561) Two parts in order: 134a (main) then 134b (renderer). waldo: as recommended.
- **P12** (decision 1562) The folder-name fallback applies when either side has no origin; different origins never match by name; two visible local spaces with that name: no match. waldo: as recommended.
- **P13** (decision 1563) Several local spaces with the same origin: the one with the mini's folder name wins, else no match (Remote section). waldo: as recommended.
- **P14** (decision 1564) A host group whose open chats all merged is hidden; the count pill counts only what the Remote section lists. waldo: as recommended.
- **P15** (decision 1565) A host group with nothing left but cut rows shows only `and <n> more on <name>`. waldo: as recommended.

## Tests (Red first)

### 134a

- `tests/gitOrigin.test.ts` G1: `normalizeOrigin('git@github.com:waldo1001/X.git')` → `'github.com/waldo1001/x'`.
- G2: `normalizeOrigin('https://user:tok@GitHub.com:443/waldo1001/x/')` → `'github.com/waldo1001/x'`.
- G3: `normalizeOrigin('ssh://git@github.com:22/waldo1001/x.git')` → `'github.com/waldo1001/x'`.
- G4: `normalizeOrigin('/Users/w/repo')`, `('file:///x')`, `('')`, `(null)`, `('C:\\x')` → each `null`.
- `tests/spaceOrigin.test.ts` O1: `originUrlOf('[core]\n\tbare = false\n[remote "origin"]\n\turl = git@github.com:a/b.git\n')` → `'git@github.com:a/b.git'`.
- O2: `originUrlOf('[remote "upstream"]\n\turl = x\n')` → `null`; `originUrlOf('[remote "origin"]\n[branch "m"]\n\turl = y\n')` → `null`.
- O3: temp dir with `.git/config` holding origin `https://u:secret@github.com/a/B.git`: `spaceOriginKey(dir)` → `'github.com/a/b'`.
- O4: temp worktree: `wt/.git` file `gitdir: <repo>/.git/worktrees/wt`, `<repo>/.git/worktrees/wt/commondir` = `../..`, `<repo>/.git/config` with origin: `spaceOriginKey(wt)` → the key.
- O5: temp dir without `.git`, and one whose `.git/config` is a symlink: both → `null`, no throw.
- O6: `createSpacesService` with fake deps and `readOrigin: () => 'h/p'`: every `list()` space has `originKey: 'h/p'`; without `readOrigin`: `null`.
- `tests/remoteHostOrigin.test.ts` H1: a host in a temp socket dir (as `tests/remoteHost.test.ts`) with `decorate: s => ({ ...s, originKey: 'k' })` and `dispatch` returning `{ sessions: [claunesSummary], more: 0 }`; a watch client's `sessions:listOpen` answer has `sessions[0].originKey === 'k'`.
- H2: same host, `send('session:summary', claunesSummary)`: the watch client's event payload has `originKey: 'k'`.
- H3: `decorate` that throws: the answer and the event still arrive, without `originKey`.
- H4: `sessions:list` over a full client: no `originKey` on its items.
- H5: the frames a client receives never contain `secret` when the repo's origin URL holds `u:secret@` (end to end with `spaceOriginKey` on a temp repo).

**Mutation 134a:** in `normalizeOrigin` remove `.toLowerCase()`; G2 must fail.

### 134b

- `tests/spaceMatch.test.ts` M1: spaces `[{path:'/l/x', name:'x', originKey:'g/a/x'}]`, `matchSpace(spaces, '/r/other', 'g/a/x')` → `'/l/x'`.
- M2: origin differs (`'g/a/y'`) and names equal (`/r/x`): → `null`.
- M3: remote `originKey` null, one space named `x` with an origin: → `'/l/x'`.
- M4: remote origin `'g/a/x'`, no space with it, one space `x` with `originKey` null: → `'/l/x'`; the same space with `originKey:'g/b/x'`: → `null`.
- M5: two spaces with origin `'g/a/x'` named `x` and `x-review`, remote folder `/r/x` → `'/l/x'`; remote folder `/r/z` → `null`.
- M6: two spaces named `x` without origin, remote origin null → `null`.
- M7: the only match is `hidden: true` → `null`.
- M8: `mergeRemote` with a worktree session `/r/x/.claude/worktrees/w` and space `x` (no origins) → the row is in `bySpace['/l/x']`.
- M9: `mergeRemote(..., attached = true)` → `bySpace.size === 0`, leftovers deep-equal the input groups.
- M10: one open group, all sessions matched, `more: 0` → leftovers `[]`; with `more: 5` → one group, `sessions: []`, `more: 5`.
- M11: groups in state `connecting` / `unreachable` and a `hostId: null` group pass through unchanged.
- M12: `mixRows` with local parent P (activity 10:00) + child C, and remote R (10:30) → order `R, P, C`; R at 10:00 → `P, C, R`.
- M13: `sortWithRemote`: space A no local active but a remote row at 12:00, space B local active at 11:00, space C nothing → `A, B, C`.
- M14: `visibleSpaces([A no active], { query:'', showAll:false, alsoOpen: new Set([A.path]) })` shows A; without `alsoOpen`, A is cut.
- M15: `selectedRemoteOf({ kind:'remote-session', hostId:'h', sessionId:'s' })` → `{ hostId:'h', sessionId:'s' }`; `{ kind:'session' }` → `null`.
- `tests/remoteSection.test.ts` (edit) R1: `groupBody({ state:'open', sessions:[], more:3, ... })` → `{ kind:'rows', line:null, retry:false }`.
- `tests/spacesRemoteRows.test.ts` V1: `renderToStaticMarkup(NestedRows)` with one local and one remote row: the remote button has class `sp-session remote`, contains `<span class="sp-host" title="MacMini1">MacMini1</span>`, and has no `oncontextmenu` handler (source check: the remote branch of `NestedRows.tsx` contains no `onContextMenu`).
- V2: source of `SpacesSection.tsx` contains `openRemoteRow(` and `mergeRemote(` and does NOT contain `useRemoteOpen(`.
- V3: mocks as `tests/remoteSectionFold.test.ts` plus `useOverview` returning a space `x` and `useRemote` with `showsHost:false`; one group whose only session is in `/r/x`: `RemoteSection` renders `''`.
- V4: same with `showsHost: true`: the section renders and contains the session title.
- V5: `remote.css` contains `.sp-host {` as part of the `.nm-host` rule (regex `/\.sw-host,\s*\.sp-host\s*\{/`).

**Mutation 134b:** in `matchSpace`, with several same-origin spaces return the first instead of the name tiebreak; M5's second assertion must fail.

## Smoke

134a and 134b each:

```
CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 scripts/smoke.sh
```

A smoke copy has no remote host: the smoke proves the app starts, Spaces render, and (134a) `list()` with `originKey` does not break the
Spaces section. Merging is covered by the tests and the manual steps. No `~/.claude`, no real account, no `/Applications`, never the
running app. 134a's host tests run on a socket in scratch only, as `tests/remoteHost.test.ts` does.

### Manual steps for waldo (after 134b, on both Macs)

1. Laptop and MacMini1 on builds with 134. Open a chat on the mini in a repo that is also a space on the laptop: it shows inside that
   space on the laptop, labelled `MacMini1`; a click opens it inline. It no longer shows in the Remote section.
2. Open a chat on the mini in a folder the laptop has no space for: it stays in the Remote section under its folder.
3. Hide that matching space on the laptop: the chat moves back to the Remote section.
4. Attach the laptop to the mini (host switch): no merging; the Remote section shows `This Mac` as before.
5. A mini on an older build (no `originKey`): matching falls back to folder names.

## Files

- 134a owned: `src/shared/gitOrigin.ts`, `src/main/spaces/origin.ts`, `tests/gitOrigin.test.ts`, `tests/spaceOrigin.test.ts`,
  `tests/remoteHostOrigin.test.ts`. Edits: `src/shared/contracts.ts` (two optional fields), `src/main/spaces/service.ts` (rule 4),
  `src/main/spaces/instance.ts` (one line), `src/main/remote/host.ts` (rule 5), `src/main/remote/hostInstance.ts` (rule 6), `STATUS.md`.
- 134b owned: `src/renderer/src/remote/spaceMatch.ts`, `tests/spaceMatch.test.ts`, `tests/spacesRemoteRows.test.ts`. Edits:
  `SpacesSection.tsx` (rules 12-14), `spaces/model.ts` (`alsoOpen`), `nested/NestedRows.tsx` (rule 11), `RemoteSection.tsx` (rule 15),
  `remoteSectionModel.ts` (rules 16-17), `useRemoteOpen.ts` (use `selectedRemoteOf`), `remote.css` (rule 18), `tests/remoteSection.test.ts`
  (R1), `README.md` (one paragraph: remote chats in spaces), `STATUS.md`.

## Done when

Per part: `npm test`, `npm run typecheck`, smoke green; its `STATUS.md` row `done`; `claunes-reviewer` returns LAND; landed through a PR
after `CI` (decision 1535). 134b only after 134a is `done`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
