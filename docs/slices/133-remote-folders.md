---
slice: 133
title: Folders in the Remote section
depends: 131
owns.133: src/renderer/src/remote/remoteFolders.ts, tests/remoteFolders.test.ts
edits.133: src/renderer/src/remote/RemoteSection.tsx, src/renderer/src/remote/remote.css, README.md, docs/slices/STATUS.md
---

# Slice 133: Folders in the Remote section

`queued`. Depends on: 131 (done). Decisions: 1491, 1495, 1496, 1498, 1530; P1-P6 below are decisions 1545-1550. Owns: `src/renderer/src/remote/remoteFolders.ts`,
`tests/remoteFolders.test.ts`. Renderer only.

## Goal

Inside each host group of the Remote section, the open sessions stand under a sub-header per folder (`HomeAssistant`, `waldo.wtf`), so
chats of different projects on the same Mac are told apart at a glance. The grouping is a pure function over `SessionSummary[]`, so the
later slice that merges matched remote chats into local spaces reuses it for the unmatched leftovers.

Out of scope, by name: merging remote chats into local spaces (a later slice: match on git origin URL, folder name as fallback); starting a
session on another Mac from a space (a later slice; would change decision 1511); folding a folder group; any click or menu on a folder
header; any change in main, the host, the open list (`openList.ts`), NEEDS ME, the quick switcher or notifications.

## Verified against the code (2026-12-01, commit c89ebab)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A host group renders its name, then its rows straight under it | `src/renderer/src/remote/RemoteSection.tsx:29-38` | The rows move inside a folder block; the host name stays |
| Each row is a `SessionSummary` with `projectPath: string` | `src/shared/contracts.ts:202-207`; `RemoteOpenGroup.sessions` at `src/shared/remote.ts:60-66` | Grouping needs no new data, no IPC, no host change |
| The host sends at most 20 rows, urgent first (needs me, working, rest by activity); `more` counts the cut | `src/main/remote/openList.ts:21-28`; decision 1498 | Folders follow the first-row order (P2); `and <n> more on <name>` stays one line per host, below all folders |
| `folderName(path)` gives the last segment, Windows-aware | `src/shared/folderName.ts:7-14`; used for space names at `src/main/spaces/buildSpaces.ts:134` | The folder label uses the same helper as space names |
| Spaces roll Claude worktrees (`<repo>/.claude/worktrees/<name>`) into the repo by a disk check | `src/main/spaces/buildSpaces.ts:52, 95-122` | The renderer cannot look at the other Mac's disk; it cuts the path at `/.claude/worktrees/` instead (P3) |
| Remote access is Mac only, so host paths are POSIX | slice 122 P23 (decision 1439) | Splitting on `/` is enough for the worktree cut and the parent label; the tests are pure string work and run on every platform, like `tests/remoteSection.test.ts` (no `skipIf`, `grep -n skipIf tests/remoteSection*.test.ts`: no hits) |
| `.remote-group-name` pads 14px, 12px, weight 600, `var(--muted)`; rows are `.sp-session` with `padding: 3px 6px 3px 14px` | `src/renderer/src/remote/remote.css:146-151`; `src/renderer/src/spaces/spaces.css:128-133` | Folder header and its rows get one indent step more (rule 6) |
| `groupBody` decides rows or one line per host; the `This Mac` group while attached is a group like any | `src/renderer/src/remote/remoteSectionModel.ts:25-30`; decision 1495 | Folders apply only when `groupBody(g).kind === 'rows'`, for every group including `This Mac` |
| Slice 131's tests render `RemoteSection` with mocked `useShell` and `useRemoteOpen` through `renderToStaticMarkup` | `tests/remoteSectionFold.test.ts:1-30`; helper `summary` in `tests/overviewHelpers` | The render tests here use the same mocks |

## Behaviour

1. **Folder key** (`remoteFolders.ts`, `folderKey(projectPath)`): strip trailing `/` (but `/` stays `/`); if the path contains
   `/.claude/worktrees/` at index `i > 0`, the key is `path.slice(0, i)` (the repo), else the path itself (P3).
2. **Groups** (`remoteFolders.ts`, `folderGroups(sessions)`): one `RemoteFolderGroup` per distinct key. Folder order = order of each key's
   first session in the input; rows inside a folder keep their input order (P2). Pure; the input is not changed. Empty input gives `[]`.
3. **Label** (`folderGroups`): `folderName(key)`. When two or more keys of the same call share that name, each of them gets
   `<parent>/<name>`, where `<parent>` is `folderName` of the key with its last segment removed; a key whose parent is `/` or empty keeps
   the plain name (P5). Labels that are still equal after this stay equal; the tooltip (rule 5) tells them apart.
4. **Always a header** (P4): every row stands under a folder header, also when the host has one folder.
5. **Header element** (`RemoteSection.tsx`): `<div className="remote-folder-name" title={f.key}>{f.label}</div>`, plain text: no button,
   no caret, no fold, no menu (P6). The tooltip is the folder's full path on that Mac (the repo path for worktree chats).
6. **Render** (`RemoteSection.tsx`, function `RemoteSection`): when `body.kind === 'rows'`, render
   `folderGroups(g.sessions).map(f => <div key={f.key} className="remote-folder">` header + the existing row buttons for `f.sessions` `</div>)`.
   Row buttons, their `title`, `selected` logic, badges and `onClick` are unchanged. The `body.line` and `moreLine(g)` paragraphs stay where
   they are, after all folders. Nothing else in the file changes.
7. **CSS** (`remote.css`), appended after `.remote-group-name`:
   ```css
   /* Slice 133: a folder sub-header inside a host group, one indent step deeper than the host name. */
   .remote-folder-name {
     padding: 2px 8px 1px 22px;
     font-size: 11px;
     color: var(--muted);
     overflow: hidden;
     text-overflow: ellipsis;
     white-space: nowrap;
   }
   .remote-folder .sp-session {
     padding-left: 22px;
   }
   ```

## Interfaces

```ts
// src/renderer/src/remote/remoteFolders.ts (new; no React, no imports from main)
import type { SessionSummary } from '../../../shared/contracts'
import { folderName } from '../../../shared/folderName'

/** Slice 133: one folder of a host group in the Remote section. `key` is the folder path on that Mac (worktrees cut to their repo). */
export interface RemoteFolderGroup {
  key: string
  label: string
  sessions: SessionSummary[]
}

/** Slice 133 (P3): the folder a session belongs to; a Claude worktree belongs to its repo. */
export function folderKey(projectPath: string): string

/** Slice 133 (P2, P4, P5): the sessions of one host grouped per folder, folders in order of their first session. */
export function folderGroups(sessions: readonly SessionSummary[]): RemoteFolderGroup[]
```

## Decisions

Follows 1491 (what the section lists), 1495 (`This Mac` group while attached), 1496 (wording, lines), 1498 (order, 20 rows, `more` line),
1530 (only the whole section folds). New, asked of waldo on 2026-12-01 (released as decisions 1545-1550):

- **P1** (decision 1545) Inside a host group, each folder gets an indented sub-header with its rows under it; the host name stays shown once. waldo: as recommended.
- **P2** (decision 1546) Folders stand in the order of their first row in the host's urgent-first order; rows inside keep that order. waldo: as recommended.
- **P3** (decision 1547) A chat in `<repo>/.claude/worktrees/<name>` is grouped under its repo, by cutting the path at `/.claude/worktrees/`. waldo: as recommended.
- **P4** (decision 1548) The folder sub-header is shown also when a host has one folder. waldo: as recommended.
- **P5** (decision 1549) Folders are grouped by full path; when names clash within a host the label gets its parent (`CustomerA/App`). waldo: as recommended.
- **P6** (decision 1550) The folder sub-header is plain text with the full path as tooltip; not clickable, not foldable. waldo: as recommended.

## Tests (Red first)

All in `tests/remoteFolders.test.ts`, no platform skip.
Sessions come from `summary({ id, title, projectPath })` in `tests/overviewHelpers`.

- T1: `folderKey('/Users/w/src/App')` → `'/Users/w/src/App'`; `folderKey('/Users/w/src/App/')` → `'/Users/w/src/App'`; `folderKey('/')` → `'/'`.
- T2: `folderKey('/Users/w/src/Repo/.claude/worktrees/spec-133')` → `'/Users/w/src/Repo'`.
- T3: `folderGroups([])` → `[]`.
- T4: sessions a(`/x/Home`), b(`/x/Wtf`), c(`/x/Home`) → two groups, keys `['/x/Home','/x/Wtf']`, labels `['Home','Wtf']`, sessions ids `[['a','c'],['b']]`.
- T5: sessions a(`/x/Wtf`), b(`/x/Home`) → first group key `/x/Wtf` (first-row order, not alphabetical).
- T6: a(`/x/Repo`), b(`/x/Repo/.claude/worktrees/w1`) → one group key `/x/Repo`, sessions `['a','b']`.
- T7: a(`/c/CustomerA/App`), b(`/c/CustomerB/App`), c(`/c/Home`) → labels `['CustomerA/App','CustomerB/App','Home']`.
- T8: a(`/App`), b(`/x/App`) → labels `['App','x/App']` (parent `/` keeps the plain name).
- T9: input array is unchanged after `folderGroups` (deep-equal to a copy taken before).
- T10: mock `useShell` (collapsed empty) and `useRemoteOpen` with one open group `MacMini1` holding a(`/x/Home`,`Alpha session`), b(`/x/Wtf`,`Beta session`); `renderToStaticMarkup(<RemoteSection/>)` contains `<div class="remote-folder-name" title="/x/Home">Home</div>` before `Alpha session`, and `title="/x/Wtf">Wtf</div>` before `Beta session`, and `MacMini1` once.
- T11: same with one folder only: the markup still contains `class="remote-folder-name"` (P4).
- T12: a group with `more: 3` and two folders: `and 3 more on MacMini1` appears after the last session title.
- T13: a group in state `unreachable` with no sessions: the markup contains `MacMini1 is not reachable.` and no `remote-folder-name`.
- T14: source of `remote.css` contains `.remote-folder-name` and `.remote-folder .sp-session`.

**Mutation:** in `folderGroups`, sort the groups by `label` (alphabetical) instead of first appearance; T5 must fail.

Existing `tests/remoteSection.test.ts` and `tests/remoteSectionFold.test.ts` stay green unchanged.

## Smoke

```
CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 scripts/smoke.sh
```

A smoke copy has no remote host, so the Remote section does not show; the smoke proves the app starts and the sidebar renders without
errors. The folder grouping is covered by T10-T13 and the manual steps. No `~/.claude`, no real account, no `/Applications`, never the
running app.

### Manual steps for waldo

1. In a build from `scripts/build-app-copy.sh`, with MacMini1 connected and two chats open there in different folders: the Remote section
   shows `MacMini1`, then `HomeAssistant` and its chat, then the other folder and its chat. Hover a folder header: its full path shows.
2. Open a chat in a worktree of a repo on the mini: it stands under the repo's folder.

## Files

- Owned: `src/renderer/src/remote/remoteFolders.ts`, `tests/remoteFolders.test.ts`.
- Edits: `src/renderer/src/remote/RemoteSection.tsx` (rule 6), `src/renderer/src/remote/remote.css` (rule 7), `README.md` (one line in
  the Remote section description: chats are grouped per folder), `docs/slices/STATUS.md` (row 133).

## Done when

`npm test`, `npm run typecheck`, smoke green; `STATUS.md` row 133 `done`; `claunes-reviewer` returns LAND; landed on main through the PR
(decision 1535).

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
