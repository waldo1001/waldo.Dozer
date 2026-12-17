---
slice: 166
title: Scheduled grouped by space
parts: 166
depends: 160
owns.166: src/renderer/src/schedules/groups.ts, tests/schedulesGroups.test.ts
edits.166: src/renderer/src/schedules/ScheduledSection.tsx, src/renderer/src/schedules/schedules.css, tests/schedulesSection.test.ts, docs/user/schedules.md, CHANGELOG.md
---

# Slice 166: Scheduled grouped by space

`queued`. Depends on: 160 (done; last slice that edited `ScheduledSection.tsx`). Decisions: 1028, 1029, 1031, 1238, 1252, 1612. Owns:
`src/renderer/src/schedules/groups.ts`, `tests/schedulesGroups.test.ts`.

## Goal

The Scheduled section of the sidebar is one flat list sorted by name; with a dozen schedules over five folders it no longer reads. After this
slice the schedules sit under a foldable header per space (the folder they run in, a Claude worktree counted as its repo), groups A-Z,
folded by default and the fold remembered. A folded group still says how many runs are open and whether a schedule has a warning.

Out of scope: the order of schedules inside a group (stays by name), the schedule screen, the Spaces section, Needs me, the main process, any
IPC or contract change, opening a space from the group header.

## Verified against the code (2026-12-14, dd7f3f0)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The section renders `entries` flat, one `sch-block` per schedule | `src/renderer/src/schedules/ScheduledSection.tsx:45-120` (`ScheduledSectionView`) | The groups wrap the existing `sch-block` markup; the block itself is unchanged. |
| `scheduledOf` sorts entries by name, case-insensitive (`localeCompare`, `sensitivity: 'base'`) | `src/renderer/src/schedules/model.ts:22,34` | Groups keep that order of their entries; nothing new sorts schedules. |
| A schedule has one folder: `ScheduleView.projectPath: string` | `src/shared/contracts.ts:332` | Grouping key comes from `projectPath`; no contract change. |
| The section header count is `openRunCount(entries)`, the sum of open runs | `src/renderer/src/schedules/model.ts:38-40`, `ScheduledSection.tsx:49` | Unchanged; the group pill counts the same thing per group. |
| The amber count pill is `<span className="section-count" title="<n> open" aria-label="<n> open">` | `src/renderer/src/shell/Sidebar.tsx:34-37`, CSS `src/renderer/src/styles.css:215` | The folded group header reuses that class and those texts (decision 1252). |
| The warning pill is `<span className="sch-warn" title={attention}>!</span>` | `ScheduledSection.tsx:73-77`, `schedules.css:40-50` | The folded group header reuses `sch-warn`. |
| Fold toggles in Spaces use `.sp-done-toggle` with a `▾`/`▸` caret (`sp-caret`) | `src/renderer/src/spaces/spaces.css:233-245`; decision 1612 | Group header is a `sp-done-toggle` button. |
| Remote groups cut a worktree path at `/.claude/worktrees/` and use `parent/name` when two folder names clash | `src/renderer/src/remote/remoteFolders.ts:11-44` (`folderKey`, `parentName`, `folderGroups`) | Same rule here, but `folderKey` is POSIX only (host paths, slice 122 P23); local schedules can be Windows paths (slice 117), so `groups.ts` has its own `spaceKeyOf` handling both separators. `remoteFolders.ts` is not edited. |
| `folderName(path)` returns the last segment, Windows aware | `src/shared/folderName.ts:7-14` | Group label = `folderName(key)`. |
| Remembered folds live in renderer `localStorage` under `claunes.sidebar.*` keys | `src/renderer/src/shell/sidebarSections.ts:5`, `src/renderer/src/spaces/favorites.ts:20`, read/written in `SpacesSection.tsx:214-216,235-236,302` | New key `claunes.sidebar.scheduledOpen`, same pattern (try/catch read, write on change). |
| A schedule's done caret opens by itself when one of its closed runs is selected | `ScheduledSection.tsx:56` (decision 1029) | Selecting a run must unfold its group too, else that rule is hidden behind the fold. |
| Existing view tests render `ScheduledSectionView` without any group prop | `tests/schedulesSection.test.ts:14,90,106,143` | `openGroups` undefined = every group expanded, so those tests stay as they are (except the markup assertions that change, see Tests). |
| Only `Slots.tsx` mounts `ScheduledSection` | `src/renderer/src/overview/Slots.tsx:40` | No other caller to update. |

## Behaviour

B1. **Grouping key** (`groups.ts`, `spaceKeyOf(projectPath)`): strip trailing `/` and `\` while the length is above 1; then if the path contains
`/.claude/worktrees/` or `\.claude\worktrees\` at an index above 0, cut it there. The result is the group key. (P1)

B2. **Groups** (`groups.ts`, `scheduledGroups(entries)`): one group per distinct key over the entries the section already shows (`scheduledOf`, so
deleted schedules with an open run included). Each group keeps its entries in input order (by name). Label = `folderName(key)`; when two or more
groups have the same `folderName`, each of those gets `<parent name>/<name>` where parent name = `folderName` of the key without its last segment,
unless that parent is empty or the root (then just `<name>`). Groups sorted by label, `localeCompare(..., undefined, { sensitivity: 'base' })`, then
by key. (P1, P3)

B3. **Always headers**: every schedule sits under a group header, also when there is only one group. (P4)

B4. **Header** (`ScheduledSectionView`): one `<button className="sp-done-toggle sch-group-head">` per group, first in a `<div className="sch-group">`:
caret `<span className="sp-caret" aria-hidden>` `▾` expanded / `▸` folded, then `<span className="sch-group-name">{label}</span>`. `title` = the
group key (full folder path). `aria-expanded` = expanded. `aria-label` = `Collapse <label>` when expanded, `Expand <label>` when folded. A click
anywhere on the button toggles the fold. No other action (it does not open the space). (P2, P10, P12)

B5. **Folded header signals**: only while folded, after the name: the open-run pill `<span className="section-count" title="<n> open"
aria-label="<n> open">{n}</span>` when n > 0 (n = sum of `openRuns.length` of the group's entries), then `<span className="sch-warn" title={...}>!</span>`
when at least one entry has `schedule.attention` neither null nor `''`; its title is one line per such schedule, `<label>: <attention>`, joined
with `\n`, in group order (label = the entry's `label`, so `(deleted)` included). Expanded: neither on the header. (P7, P11)

B6. **Body**: expanded, the group's `sch-block`s render under the header inside `<div className="sch-group-body">`, exactly as today. Folded, the
body is not rendered. CSS: `.sch-group-body { padding-left: 14px; }`. (P8)

B7. **Default and memory** (`ScheduledSection` container): a group is folded unless its key is in the open set. The open set is read once at mount
from `localStorage['claunes.sidebar.scheduledOpen']` (`parseOpenGroups`; anything not a JSON array of strings, or a throwing `localStorage`, gives
an empty set) and written with `serializeOpenGroups` (JSON array, sorted) on every change, inside try/catch. Keys of groups that no longer exist stay
stored (harmless, no clean-up). (P5, P6)

B8. **Unfold on selection** (container, `groupOfSelection(groups, activeId, activeScheduleId)`): returns the key of the group that holds the
schedule `activeScheduleId`, or a schedule with an open or closed run (`openRuns`, `doneRuns`) whose id is `activeId`; else null. A `useEffect`
on `[groups, activeId, activeScheduleId]`: when the result is not null and not in the open set, add it (and so store it). It stays open after the
selection moves; only the user folds it again. (P9)

B9. **Unchanged**: the section header and its count, the schedule rows, runs, done carets, check marks, busy state and notes, the section fold.

## Interfaces

```ts
// src/renderer/src/schedules/groups.ts (new)
import type { ScheduledEntry } from './model'

export interface ScheduledGroup {
  /** spaceKeyOf(projectPath): the folder, a Claude worktree cut to its repo. */
  key: string
  /** folderName(key), or `<parent>/<name>` on a name clash (B2). */
  label: string
  entries: ScheduledEntry[]
  /** Sum of openRuns.length of the entries. */
  openRuns: number
  /** `<entry label>: <attention>` per entry with a warning, in entry order. */
  warnings: string[]
}

export const SCHEDULED_OPEN_KEY = 'claunes.sidebar.scheduledOpen'
export function spaceKeyOf(projectPath: string): string
export function scheduledGroups(entries: readonly ScheduledEntry[]): ScheduledGroup[]
export function parseOpenGroups(raw: string | null): Set<string>
export function serializeOpenGroups(open: ReadonlySet<string>): string
export function groupOfSelection(groups: readonly ScheduledGroup[], activeId: string | null, activeScheduleId: string | null): string | null
export function groupLabelText(label: string, expanded: boolean): string // `Collapse <label>` / `Expand <label>`
```

`ScheduledSectionViewProps` gains (add-only):

```ts
  /** Slice 166: the keys of the expanded space groups; undefined = all expanded (fixtures only; the container always passes a set). */
  openGroups?: ReadonlySet<string>
  onToggleGroup?(key: string): void
```

No change to `src/shared/contracts.ts`, IPC or main.

## Decisions

Follows 1028 (place of the section), 1029 and 1031 (schedule caret, done runs, auto-open on selection), 1238 (the count counts open runs only),
1252 (amber pill look), 1612 (fold toggle look).

Asked of waldo on 2026-12-14; released as decisions 1901-1912 (P<n> = 1900 + n):

- P1 Group key: the folder, a Claude worktree rolled up to its repo; label = folder name, `parent/name` on a clash. (as recommended)
- P2 Header: a foldable header with a caret. (as recommended)
- P3 Group order: space name A-Z. (as recommended)
- P4 One group: headers always, also with a single space. (as recommended)
- P5 Fold memory: remembered across restarts in renderer localStorage. (as recommended)
- P6 Default: **collapsed** (waldo chose this over the recommended expanded).
- P7 Folded group shows the header plus the amber open-run count. (as recommended)
- P8 Indent: schedules one step (14 px) deeper than the header. (as recommended)
- P9 Unfold on selection: selecting a run or schedule screen of a folded group unfolds it and stores that; it stays open. (as recommended)
- P10 Name click: the whole header folds; it does not open the space. (as recommended)
- P11 Signals: folded, the open-run pill and a `!` when a schedule has a warning (tooltip `<name>: <warning>` per line); expanded, neither. (as recommended)
- P12 Texts: tooltip = full folder path; `Expand <space>` / `Collapse <space>`; the changelog and guide texts below, literally. (as recommended)

## Tests (Red first)

`tests/schedulesGroups.test.ts` (pure, fixtures via `tests/schedulesHelpers.ts` where it fits, else inline `ScheduleView`/`SessionSummary` objects):

- `spaceKeyOf('/Users/w/repo/')` → `'/Users/w/repo'`; `spaceKeyOf('/Users/w/repo/.claude/worktrees/x')` → `'/Users/w/repo'`; `spaceKeyOf('C:\\src\\repo\\.claude\\worktrees\\x')` → `'C:\\src\\repo'`; `spaceKeyOf('/')` → `'/'`.
- worktree joins repo: entries in `/a/repo` and `/a/repo/.claude/worktrees/w1` → one group, key `/a/repo`, both entries.
- order: groups for folders `zeta`, `Alpha`, `beta` → labels `Alpha`, `beta`, `zeta`; entries inside keep the input order.
- clash: `/x/one/app` and `/y/two/app` → labels `one/app` and `two/app`; a lone `/z/web` stays `web`.
- counts: a group with entries of 2 and 1 open runs → `openRuns` 3; with none → 0.
- warnings: two entries, one with attention `Folder not found` and label `Nightly` → `warnings` `['Nightly: Folder not found']`; attention `''` adds nothing.
- `parseOpenGroups(null)`, `('nope')`, `('{"a":1}')`, `('[1,"a"]')` → empty, empty, empty, `{'a'}` (non-strings dropped); `serializeOpenGroups(new Set(['b','a']))` → `'["a","b"]'`.
- `groupOfSelection`: by `activeScheduleId`; by an open run id; by a done run id; unknown ids → null.
- `groupLabelText('repo', true)` → `'Collapse repo'`; `false` → `'Expand repo'`.

`tests/schedulesSection.test.ts` (static markup, as the existing tests):

- two schedules in two folders, `openGroups` undefined → two `sch-group-head` buttons with `aria-expanded="true"`, both schedule names rendered, header `title` = folder path.
- `openGroups: new Set()` with a group of 2 open runs and an attention schedule → header `aria-label="Expand <label>"`, `▸`, `section-count` with `2` and `title="2 open"`, an `sch-warn` whose title is `<name>: <attention>`, and no `sch-block` in the markup.
- `openGroups` holding the key → `▾`, no `section-count` and no `sch-warn` inside the header, the `sch-block`s inside `sch-group-body`.
- existing tests keep passing unchanged; the one that splits on `class="sch-block"` (line 134) still finds both blocks with `openGroups` undefined.

**Mutation:** in `spaceKeyOf`, remove the worktree cut. The test `worktree joins repo` must fail.

## Smoke

```
S=$(mktemp -d)
CLAUNES_HOME=$S/home CLAUNES_FAKE_SDK=1 CLAUNES_TEST_COPY=1 scripts/smoke.sh   # scratch --user-data-dir, TEST COPY banner
```

1. Profile `Test-Sched` (fake SDK). Make scratch folders `$S/alpha` and `$S/beta`. In a session in `$S/alpha` send
   `schedule A one|*/30 * * * *|say hi report quiet`, allow; then `schedule A two|*/30 * * * *|report news|Found it`, allow. In a session in
   `$S/beta` send `schedule B one|*/30 * * * *|say hi report quiet`, allow.
2. Scheduled shows two headers, `alpha` then `beta`, both folded (`▸`), no schedule rows. Hover `alpha`: tooltip `$S/alpha`.
3. Click `alpha`: it unfolds (`▾`), `A one` and `A two` indented under it. Press `Run now` on `A two` in its screen: the run appears under it; fold
   `alpha`: its header shows the amber `1`.
4. Click the `Scheduled · Found it` row in Needs me: `alpha` unfolds and the run is selected.
5. Restart with `SMOKE_RESTART=<pid>` (same `$S`): `alpha` is still open, `beta` still folded.

**Manual steps for waldo:** none required.

## User guide and changelog

`docs/user/schedules.md`: in the paragraph that starts `The **Scheduled** section of the sidebar` (line 11), after its second sentence, add:

> Schedules are grouped under the space (folder) they run in; a Claude worktree counts as its repo. A group starts folded and Claunes remembers the fold. Folded, it shows the number of open runs and a ! when one of its schedules has a warning. Selecting one of its runs elsewhere unfolds it.

`CHANGELOG.md`, under `## Unreleased`:

```
- Schedules in the sidebar are grouped by space. Each space starts folded and remembers its fold; folded, it shows how many runs are open and a ! when a schedule could not run.
```

## Files

- Owned: `src/renderer/src/schedules/groups.ts` (new), `tests/schedulesGroups.test.ts` (new).
- Edits: `src/renderer/src/schedules/ScheduledSection.tsx` (view: group wrapper, header, body; container: open set, storage, unfold effect),
  `src/renderer/src/schedules/schedules.css` (append `.sch-group`, `.sch-group-head`, `.sch-group-name` (ellipsis), `.sch-group-body`),
  `tests/schedulesSection.test.ts` (append the tests above), `docs/user/schedules.md` (one sentence block), `CHANGELOG.md` (one line).
- Shared files: `docs/slices/STATUS.md` (its row), `docs/slices/README.md` (its row). Renderer only.

## Done when

README rules, `STATUS.md` row `done`, the review by `claunes-reviewer` returned LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
