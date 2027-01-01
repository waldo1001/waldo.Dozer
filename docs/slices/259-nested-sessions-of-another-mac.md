---
slice: 259
title: Nested sessions of another Mac
parts: 259
depends: 62, 134, 215
notWith:
owns.259: tests/remoteNested.test.ts
edits.259: src/renderer/src/nested/tree.ts, src/renderer/src/nested/NestedRows.tsx, src/renderer/src/remote/spaceMatch.ts, src/renderer/src/remote/RemoteSection.tsx, src/renderer/src/remote/remote.css, src/renderer/src/operators/remote/RemoteOperatorRows.tsx, src/renderer/src/operators/operators.css, docs/user/remote.md, CHANGELOG.md, docs/DEVELOPMENT.md, docs/slices/STATUS.md
---

# Slice 259: Nested sessions of another Mac

`queued`. Depends on: 62, 134, 215 (all done). Decisions: 595, 596, 597, 1498, 1551, 1559, 1560 stand; P1 to P5 below are decisions 2825-2829. Owns: `tests/remoteNested.test.ts`. One part, renderer only.

## Goal

A nested session that runs on another Mac stands indented with a `↳` under its parent in this Mac's sidebar, as it does on that Mac: inside a matching
space, in the Remote section and under that Mac's operator. Today all three lists are flat.

Out of scope, by name: what the Macs send each other (no change in `src/main` or `src/shared`); showing a Done parent of another Mac (P2); the host's
cut at 20 rows and the counts (P4); NEEDS ME, the quick switcher, the tab strip and the brain; a row menu or a Done check on remote rows (1559).

## Verified against the code (2027-01-01, d6c08be)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A summary carries its parent: `parentSessionId?: SessionId \| null` | `src/shared/contracts.ts:329` | The tree can be made from the summary. |
| The host sends whole summaries (it only adds `originKey`), and the client keeps each object as it came | `src/main/remote/hostInstance.ts:71`; `src/main/remote/watch.ts:152` (`isSummary`), `onList`, `applySummary` | `parentSessionId` already arrives. Nothing to change in main. |
| `nestRows(active)` makes the local tree: children after their parent in start order, depth 1; a child without its parent in the list stays at depth 0 | `src/renderer/src/nested/tree.ts:14` | Reused for remote rows; it also gives P2 and P4. |
| `NestedRows` calls `mixRows(nestRows(active), remote)`: only local rows pass through `nestRows` | `src/renderer/src/nested/NestedRows.tsx:49` | The cause of the flat list. |
| `mixRows` sorts each remote row on its own activity and has no depth for it | `src/renderer/src/remote/spaceMatch.ts:74-101` | B2. |
| `mixRows` has one caller in `src` and one test file | `grep -rn mixRows src tests`: `NestedRows.tsx`, `tests/spaceMatch.test.ts` | Its type may change. |
| The Remote section maps `folderGroups(g.sessions)` to flat buttons; `folderGroups` keeps the row order, and folders go in order of their first session | `src/renderer/src/remote/RemoteSection.tsx`; `src/renderer/src/remote/remoteFolders.ts` | B3 works on the rows of one folder; the folder order stays. |
| A remote operator maps `entry.live` to flat buttons, in the open group's order | `src/renderer/src/operators/remote/RemoteOperatorRows.tsx`; `operators/remote/model.ts` (`remoteOperatorEntries`) | B4. |
| The host's list goes needs me, working, rest; it leaves out Done sessions and holds at most 20 rows | `src/main/remote/openList.ts:22-29`; `MAX_OPEN_ROWS = 20` in `src/shared/remote.ts:9` | A parent can be missing (P2, P4); the order matters for P3. |
| A nested session starts in its parent's folder | `src/main/sessions/manager.ts`, `startNested`: `projectPath: p.projectPath` | Parent and child land in the same space, folder and operator. |
| The indent is `.sp-session.child { padding-left: 30px }` on a base of 14 px. `.remote-folder .sp-session` (22 px) and `.operators-section .sp-session` (26 px) have the same specificity, so for a child the stylesheet order decides | `src/renderer/src/nested/nested.css:2`; `src/renderer/src/remote/remote.css:161`; `src/renderer/src/operators/operators.css:32`; `src/renderer/src/spaces/spaces.css:180` | B5: both need a rule of their own for `.child`. |

## Behaviour

**B1. The tree of an urgent-first list** (`nested/tree.ts`, new `nestRowsByFirst`). It takes the rows of `nestRows(list)` as units (a parent with its
children, or a single row) and sorts the units by the lowest index any member has in `list` (P3). Inside a unit: the parent, then its children in start
order (596). Without nested sessions the result has the order of `list`.

**B2. Inside a space** (`remote/spaceMatch.ts`, `mixRows`).
1. The remote rows are split per `hostId`, hosts in order of first appearance. Each host's sessions go through `nestRows`. A parent is only found on the same host.
2. Each remote unit counts with the activity (`activityOf`) of its first row, the parent, as local units do. Units sort newest first; a tie keeps the order of step 1.
3. A remote unit goes, whole, before the first local unit that is older than it; on a tie the local unit goes first (as today).
4. `sortWithRemote` and `mergeRemote` do not change.

**B3. In the Remote section** (`remote/RemoteSection.tsx`): the rows of each folder are `nestRowsByFirst(f.sessions)`. Folder headers, folder order, counts and the
`and <n> more on <name>` line do not change.

**B4. Under a remote operator** (`operators/remote/RemoteOperatorRows.tsx`): the rows are `nestRowsByFirst(entry.live)`. The badge keeps counting `entry.live`.

**B5. The look of a child row**, the same in all three places (597): the class `child` right after the existing classes and before ` selected`, and
`<span className="sp-child-mark" aria-hidden>↳</span>` as the first element in the button, before `tr-badge`. In a space the class reads
`sp-session remote child` and the row keeps its Mac label (1551, 1560). Title, click and highlight do not change. The indent is 16 px more than a normal row of the same list:
- `remote.css`, after `.remote-folder .sp-session`: `.remote-folder .sp-session.child { padding-left: 38px; }`
- `operators.css`, after `.operators-section .sp-session`: `.operators-section .sp-session.child { padding-left: 42px; }`. This rule also gives a nested session under a local operator the full 16 px of 597.
- `nested.css` already covers a space (30 px).

**B6. A parent that is not in the list** (it is Done, or cut off by the 20 rows): the child is a normal row, without `child` and `↳` (P2, P4). `nestRows` already does this; no extra code.

## Interfaces

```ts
// src/renderer/src/nested/tree.ts
/** Slice 259 (P3): `nestRows` for a list that is sorted by urgency: a parent with its children stands where the first of them stood. */
export function nestRowsByFirst(list: readonly SessionSummary[]): NestRow[]

// src/renderer/src/remote/spaceMatch.ts
export type MixedRow = { kind: 'local'; session: SessionSummary; depth: number } | { kind: 'remote'; row: RemoteRow; depth: number }
// mixRows keeps its signature.

// src/renderer/src/nested/NestedRows.tsx
function RemoteRowButton(props: { row: RemoteRow; depth: number; selected: boolean; onSelect(row: RemoteRow): void }): React.JSX.Element
```

Nothing in `src/shared` changes.

## Decisions

Followed: 595 to 597 (the local tree), 1498 (order in a Remote group; P3 refines it), 1551 (mixed by activity, labelled), 1559, 1560.

- **P1** Where: remote nested sessions are indented in all three places: spaces, the Remote section, remote operators. (waldo, 2027-01-01)
- **P2** Done parent: a remote child whose parent is Done on its Mac shows as a normal row; the Macs send nothing new. (waldo, 2027-01-01)
- **P3** Order: in the Remote section and under a remote operator, a parent and its children move together to the place of the one that comes first in the host's order. Refines 1498. (waldo, 2027-01-01)
- **P4** Cut parent: a remote child whose parent falls outside the 20 rows shows as a normal row; the cut stays as it is. (waldo, 2027-01-01)
- **P5** Changelog: the short line below. (waldo, 2027-01-01)

## Tests (Red first)

All in the new `tests/remoteNested.test.ts`, with `summary` from `./overviewHelpers`. For T9 use the `vi.mock` block of `tests/spacesRemoteRows.test.ts` (api, OverviewProvider,
ShellProvider, useRemoteOpen, useRemote) with `state.spaces = []`. Sessions: `P` starts 10:00, `C` has `parentSessionId: 'P'` and starts 10:05, all on `2026-12-01`, `endedAt: null`. Host rows are `{ hostId, hostName, session }`.

- T1 `mixRows([], [C, P])` on host `h1`: ids `['P', 'C']`, depths `[0, 1]`.
- T2 `mixRows([], [C on h2, P on h1])`: both depth 0.
- T3 a local row `L` of 10:30 (depth 0), remote `P` and a child `C` of 11:00: ids `['L', 'P', 'C']` (the parent's activity counts).
- T4 `mixRows([], [C])` without `P`: depth 0.
- T5 `mixRows([], [C2 of 10:10, C of 10:05, P])`: ids `['P', 'C', 'C2']`.
- T6 `nestRowsByFirst([C, X, P])`, `X` a single session: ids `['P', 'C', 'X']`, depths `[0, 1, 0]`.
- T7 `nestRowsByFirst([X, Y])` without parents: ids `['X', 'Y']`, both depth 0; `nestRowsByFirst([])` is `[]`.
- T8 `renderToStaticMarkup(NestedRows)` with `active: []`, `remote: [C, P]`, `selectedRemote: { hostId: 'h1', sessionId: 'C' }`: contains `class="sp-session remote child selected"`; after that text, `sp-child-mark` comes before `tr-badge`; `class="sp-host"` occurs twice; `sp-child-mark` occurs once.
- T9 `renderToStaticMarkup(RemoteSection)` with one open group `h1` holding `[C, P]` in one folder: P's title comes before C's; contains `class="sp-session child"` once and `sp-child-mark` once.
- T10 `renderToStaticMarkup(RemoteOperatorRows)` with one open entry, `live: [C, P]` (props as `rowProps` in `tests/remoteOperatorsSection.test.ts`): P's title comes before C's; contains `class="sp-session child"` once and `sp-child-mark` once.
- T11 reads the stylesheets: `remote.css` matches `/\.remote-folder \.sp-session\.child\s*\{\s*padding-left: 38px;/`, `operators.css` matches `/\.operators-section \.sp-session\.child\s*\{\s*padding-left: 42px;/`.

Existing tests stay green unchanged: `spaceMatch`, `spacesRemoteRows`, `nestedTree`, `nestedTreeView`, `remoteFolders`, `remoteSectionFold`, `remoteOperatorsSection`.

**Mutation:** in `nestRowsByFirst`, sort a unit by the index of its parent instead of the lowest index of its members. T6 must fail (`['X', 'P', 'C']`).

## Smoke

Two test copies on the fake SDK, the recipe of `docs/DEVELOPMENT.md` ("Try it in a test copy"). Set the variables on the launch command itself. No real ssh, no real host.

```
H=$(mktemp -d); DOZER_HOME=$H DOZER_FAKE_SDK=1 DOZER_REMOTE_HOST=1 SMOKE_KEEP=1 scripts/smoke.sh 9341
C=$(mktemp -d); DOZER_HOME=$C DOZER_FAKE_SDK=1 DOZER_REMOTE_SSH="$PWD/scripts/fake-ssh.sh" DOZER_FAKE_SSH_SOCKET="$H/remote/host.sock" SMOKE_KEEP=1 scripts/smoke.sh 9342
```

1. Host copy: profile `Test-Mini`, a session in a scratch folder `proj`, send `nest Child one|hello`, allow the card. The host shows `↳ Child one` under its parent.
2. Client copy: add the host `Test-Mini` (target `test@mini`), stay on This Mac. The Remote section shows, under `proj`, the parent with `↳ Child one` indented below it.
3. Client copy: profile `Test-Client`, start a session in the same folder `proj`. Parent and child move into the space `proj`, still nested, both labelled `Test-Mini`. A click on the child opens it inline and highlights it.
4. Host copy: mark the parent Done. On the client `Child one` becomes a normal row without `↳`.
5. Stop both copies by their own pid. Attach a screenshot of step 2 and of step 3 to the report.

Manual steps for waldo: none needed. After an update on both Macs, his PaintPilot orchestrator case shows it with real sessions.

## User guide and changelog

`docs/user/remote.md`, step 5: after the sentence that ends with `labelled with the Mac.` add
`A nested session shows under its parent with a ↳; when the parent is Done or not in the list, it shows as a normal row.`

`CHANGELOG.md`, under `## Unreleased`:

```
- Nested sessions of another Mac now show under their parent in the sidebar, as they do on that Mac.
```

## Files

Owned: `tests/remoteNested.test.ts`. Edited, for the rule named only: `nested/tree.ts` (B1), `remote/spaceMatch.ts` (B2), `nested/NestedRows.tsx` (B2, B5), `remote/RemoteSection.tsx`
(B3, B5), `operators/remote/RemoteOperatorRows.tsx` (B4, B5), `remote/remote.css` and `operators/operators.css` (B5), all under `src/renderer/src`; `docs/user/remote.md`, `CHANGELOG.md`.
Shared: the `STATUS.md` row and one line in `docs/DEVELOPMENT.md`.

## Done when

The rules of the slices README, the `STATUS.md` row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
