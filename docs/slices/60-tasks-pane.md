---
slice: 60
title: Tasks pane and compact usage
parts: 60a, 60b
depends: 17c, 24b, 33
owns.60a: src/renderer/src/panel/overview/Tasks.tsx, src/renderer/src/panel/overview/TasksRow.tsx, src/renderer/src/panel/overview/TasksModel.ts, src/renderer/src/panel/overview/Tasks.css, src/renderer/src/panel/overview/tasksFold.ts, tests/{tasksPane,tasksPaneView}.test.ts
edits.60a: src/renderer/src/panel/RightPanel.tsx, src/renderer/src/panel/overview/OverviewTab.tsx, src/renderer/src/overview/SessionView.tsx, tests/tasksJump.test.ts, tests/tasksModel.test.ts, tests/panelOverviewVsCode.test.ts
owns.60b: src/renderer/src/usage/UsageRing.tsx, tests/usageRings.test.ts
edits.60b: src/renderer/src/usage/UsageSection.tsx, src/renderer/src/usage/usage.css, src/renderer/src/usage/usageModel.ts, tests/usageSectionView.test.ts, tests/usageModel.test.ts
---

# Slice 60: Tasks pane and compact usage

`now`, released by waldo 2026-11-10 (decisions 550-570). Depends on: 17c (Tasks section, tree, jump), 24b (panel frame), 33 (Usage block pinned under the tab body), all done.
Decisions: 140, 141, 143 (replaced by P2), 156-170 (slice 33), 322; P1-P21 below. Two parts, 60a then 60b (the queue runs parts of one spec in order).
60a owns `src/renderer/src/panel/overview/{Tasks.tsx,TasksRow.tsx,TasksModel.ts,Tasks.css,tasksFold.ts}`, `tests/{tasksPane,tasksPaneView}.test.ts`;
60b owns `src/renderer/src/usage/UsageRing.tsx`, `tests/usageRings.test.ts`. Renderer only.

## Goal

The tasks of a session leave the Overview tab and become their own block pinned at the bottom of the right panel, directly above Usage, so
they are visible on every tab. The block starts folded to one line (`▸ Tasks   2 running · 5 finished`), remembers its fold, and grows with
its rows up to 3 rows before it scrolls. Every task that has children starts collapsed behind its own caret (60a). The opened Usage block shrinks from one full-width bar row per
limit to small rings side by side, the short label in the ring and the percent and reset countdown under it (60b).

Out of scope: any main-process change (`session:tasks`, `panel.tasks`, `stopTask` stay as they are), a Tasks tab, auto-opening, storing the
per-task carets, keyboard shortcuts, tasks in a plain chat (decision 322 keeps them out), the Usage card on the account and profile screens (slice 49 keeps its bars), the Usage head and fold, the task row's content (description, time, meta,
summary, Stop, jump: slice 17c).

## Verified against the code (2026-11-10, a798af3)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Tasks is a `<details open className="po-section">` with summary `Tasks` inside the Overview tab | `src/renderer/src/panel/overview/Tasks.tsx:91-103` | Becomes the pinned block |
| The Overview tab renders `<Tasks>` only when `!chat` | `src/renderer/src/panel/overview/OverviewTab.tsx:109` | Removed there; SessionView passes the block only when `!isChat` |
| `onJumpToTool` is an `OverviewTab` prop used only to feed `Tasks`; one test passes it | `grep -rn onJumpToTool src tests`: `OverviewTab.tsx:17,27,109`, `SessionView.tsx:269`, `tests/panelOverviewVsCode.test.ts:24` | Prop removed from `OverviewTab` and that test |
| `jumpToTool` lives in SessionView | `src/renderer/src/overview/SessionView.tsx:131-141` | Passed to the new block directly |
| `RightPanel` renders tab row, `.panel-body`, then the `usage` node, inside `<aside className="panel">` (flex column) | `src/renderer/src/panel/RightPanel.tsx:142-163`, `panel.css:1-7, 41-44` | New `tasks` prop rendered between `.panel-body` and `usage` |
| SessionView builds `<RightPanel usage={<UsageSection …/>} overview={…}>`; `isChat` known | `SessionView.tsx:58, 258-286` | One new `tasks=` prop |
| The Usage block: `<section className="usage-section">`, a `button.usage-head` with `aria-expanded`, caret `▸`/`▾`, title, right-aligned summary; CSS `flex: none; padding: 8px 12px 10px; border-top: 1px solid var(--line); background: var(--bg); font-size: 12px` | `src/renderer/src/usage/UsageSection.tsx:16-36`, `usage.css:1-6` | The Tasks block copies this head (P3, P8) |
| The Usage fold is stored in `localStorage['claunes.usageSection']` as `{"folded":bool}`, synced across panes by the window event `claunes:usage-fold`; default not folded | `src/renderer/src/usage/usageFold.ts:4-44` | `tasksFold.ts` follows the same pattern with its own key and default folded (P4) |
| The tree: `buildTaskTree(tasks)` gives `running`, `finished` (root nodes) and `finishedCount`; `flattenNode` flattens a node; `indentPx` 14 px per level, max 6 | `src/renderer/src/panel/overview/TasksModel.ts:26-112` | New pure helpers next to them |
| A row's meta line is `taskMetaParts(task).join(' · ')` | `TasksModel.ts:89-100`, `TasksRow.tsx:19` | Collapsed counts are appended as extra parts (P9) |
| `TaskRow` takes `{ task, depth, note, onJump, onStop }`, has no `api` import, renders `.task-row > .task-line > (.task-row-main, .task-stop)` | `TasksRow.tsx:20-58` | Gains a caret button before `.task-row-main` (P11) |
| The finished trees sit in a nested `<details className="task-finished">` with summary `{finishedCount} finished`, closed by default, not stored | `Tasks.tsx:95-100` | Kept inside the block (P7) |
| Tasks state: subscribes to `session:tasks`, fetches `api.panel.tasks` once, 1 s tick while anything runs, `Not in this chat.` note 4 s | `Tasks.tsx:9-89` | Unchanged; the component is now mounted whenever the panel is visible, not only on the Overview tab |
| Decision 143: the task tree is always expanded, no per-row collapse | `DECISIONS.md:328` | Replaced by P2 |
| Decision 322: a plain chat's panel has no Tasks | `DECISIONS.md:524` | Block not passed for a chat |
| The fake SDK prompt `subagent tree` makes four tasks: A, B under A, C with a lost parent, D with no card; they run 20 s | `src/main/sessions/devFakeSdk.ts:13-14, 309` | The smoke: 3 roots (A, C, D), A has one child |
| Tests render with `renderToStaticMarkup` (no DOM) | `tests/tasksJump.test.ts:1-2`, `tests/usageSectionView.test.ts:1-5` | The view is a pure component; height measuring is a pure function plus a thin effect |
| Test 19 of slice 33 asserts usage renders after the panel body | `tests/usageSectionView.test.ts:88-96` | Extended: tasks between body and usage |
| The open Usage body is `.usage-rows` with one `.usage-row tone-<tone>` per window: label, `valueText`, a `role="meter"` track, `resetText` with `title={resetTitle}` | `src/renderer/src/usage/UsageSection.tsx:37-56` | 60b replaces only this body |
| `usageRows(usage, nowMs)` gives `key, label, valueText, fill, resetText, resetTitle, tone`; `valueText` is `93%`, `Almost out · 93%` (90+) or `Limit reached · 100%` (100+) | `src/renderer/src/usage/usageModel.ts:10-18, 36-41, 67-81` | Tooltip text comes from it (P18) |
| `resetText` writes `Resets in 4h 48m`, `Resets in 5d 0h`, `Resets in 12m`, `Resetting…`, or null | `usageModel.ts:49-57` | 60b adds a short variant without `Resets in ` (P15) |
| Window labels from the adapter: `5h`, `7d`, and each `model_scoped` `display_name` (any number of them) | `src/main/usage/adapter.ts:30-46` | Ring label is `window.label` (P14); 4+ windows wrap (P16) |
| `usageLabel` maps `five_hour` → `5-hour`, `seven_day` → `Weekly`, else the label | `usageModel.ts:43-47` | Used in the tooltip and `aria-label` |
| Tones: `calm` < 70, `warn` 70-89, `failed` ≥ 90; CSS `--usage-fill` is `var(--muted)`, `var(--warn)`, `var(--failed)`; the track is `color-mix(in srgb, var(--usage-fill) 18%, transparent)` | `usageModel.ts:29-34`, `usage.css:8-10, 14` | Ring: calm becomes `var(--accent)` (P17), only under `.usage-ring` |
| `UsageCard` (slice 49) renders its own `.usage-row` markup from `usageRows` | `src/renderer/src/usage/UsageCard.tsx:35-37` | Untouched (P19); `.usage-row` CSS stays |
| Theme variable `--accent` exists in every theme | `src/renderer/src/styles.css:2` (comment), `:102` | Usable for the calm arc |
| Tests 13 and 14 assert the bar rows (`5-hour`, `Resets in`, `width:78%`, 3 meters, `usage-row tone-*`, `Almost out · 93%`) | `tests/usageSectionView.test.ts:29-42` | Rewritten in 60b; 15-17b stay |
| The queue runs the parts of one spec in order | `scripts/lib/sliceQueue.mjs:244` | 60b waits for 60a (P13) |

## Behaviour

**B1 Placement** (`RightPanel.tsx`). `RightPanel` gets an optional `tasks?: React.ReactNode`, rendered after `.panel-body` and before `usage`.
`SessionView.tsx` passes `tasks={isChat ? undefined : <TasksSection sessionId={id} onJumpToTool={jumpToTool} />}`. `OverviewTab` no longer renders
`Tasks` and loses the `onJumpToTool` prop (and the `Tasks` import). The block exists only while the panel is visible, on every tab.

**B2 Empty** (`Tasks.tsx`, `TasksSection`). With 0 tasks the block renders nothing (`null`); the subscription stays. `No tasks yet.` and `.task-empty`
are removed.

**B3 Head** (`TasksSectionView`). `<section className="tasks-section" aria-label="Tasks">` holding `<button className="tasks-head" aria-expanded={!folded}>`:
caret span `.tasks-caret` (`▸` folded, `▾` open, `aria-hidden`), `.tasks-title` text `Tasks`, `.tasks-summary` right-aligned with
`taskCountsText(tasks)`. The head shows the same summary folded and open (P8). Click toggles the fold.

**B4 Counts** (`TasksModel.ts`, `taskCountsText(tasks: TaskView[]): string`). running = tasks with `state === 'running'`; finished = every other task.
Parts `${running} running` and `${finished} finished`, each left out when 0, joined with ` · `. Examples: `2 running · 5 finished`, `5 finished`,
`1 running`. Counts tasks, not trees.

**B5 Block fold** (`tasksFold.ts`). Key `claunes.tasksSection`, value `{"folded":true|false}`. `parseTasksFold(raw)`: `null`, bad JSON, a non-object
or a non-boolean `folded` give `true` (folded). `useTasksFold(): [boolean, (folded: boolean) => void]` stores and broadcasts window event
`claunes:tasks-fold` so every pane follows, exactly as `useUsageFold`. Storage errors are swallowed. Nothing ever opens the block except a click (P6).

**B6 Open body**. When open: `<div className="tasks-scroll">` containing `.task-list` with the running trees' visible rows, then, if
`tree.finished.length > 0`, the existing `<details className="task-finished"><summary>{finishedCount} finished</summary><div className="task-list">…`
with the finished trees' visible rows, then the `.po-error` line if any. When folded, none of this renders.

**B7 Per-task carets** (`Tasks.tsx`, state `expanded: ReadonlySet<string>` of task ids, in memory only). Every task with at least one child, at any
depth, running or finished, gets a caret; all start collapsed. `expanded` resets to empty when `sessionId` changes (the component's existing
`useEffect` on `sessionId`). It is not stored and not shared between panes.

**B8 Visible rows** (`TasksModel.ts`, `visibleRows(nodes: TaskNode[], expanded: ReadonlySet<string>): TaskNode[]`). Depth-first like `flattenNode`,
but the children of a node are included only when its task id is in `expanded`. A collapsed node's descendants never render, also not their Stop.

**B9 Collapsed meta** (`TasksModel.ts`, `collapsedParts(node: TaskNode): string[]`). For a node with children that is collapsed: n = all descendants
at any depth, m = running ones among them. Parts: `1 subtask` or `${n} subtasks`, then `${m} running` when m > 0. `TaskRow` appends them to
`taskMetaParts(task)` before the join, so the line reads e.g. `general-purpose · last: Bash · 318.9k tokens · 101 tools · 4 subtasks · 1 running`.
Expanded or childless nodes get `[]`.

**B10 Height** (`TasksModel.ts`, `scrollCapPx(rowBottoms: number[]): number | null`; `Tasks.tsx`). The block grows with its rows up to 3 rows,
then `.tasks-scroll` scrolls vertically. A row is each element matching `.task-row, .task-finished > summary` inside `.tasks-scroll`, in document
order, with `offsetHeight > 0` (rows in a closed `details` have 0). `rowBottoms` are their `offsetTop + offsetHeight` relative to `.tasks-scroll`
(the scroller is `position: relative`). `scrollCapPx` returns `null` when `rowBottoms.length <= 3`, else `Math.ceil(rowBottoms[2])`. The component
measures in a `useLayoutEffect` after every render where the block is open and on a `ResizeObserver` of `.tasks-scroll`'s first child; it sets
`style.maxHeight` to `${cap}px` (or removes it for `null`). CSS: `.tasks-scroll { position: relative; overflow-y: auto; }`. Row heights differ
(2-line roots, 1-line children), so the cap varies (P5).

**B11 Caret button** (`TasksRow.tsx`). New props `caret: 'none' | 'collapsed' | 'expanded'` and `onToggle: () => void`, plus `extraMeta: string[]`.
Inside `.task-line`, before `.task-row-main`: for `collapsed`/`expanded` a `<button type="button" className="task-caret" aria-expanded={caret === 'expanded'} aria-label="Toggle subtasks">`
with `▸` or `▾`; for `none` a `<span className="task-caret-spacer" aria-hidden />` of the same width (14 px), so text lines up. A click on the
caret calls `onToggle` only (no jump). Row click still jumps (17c T9), Stop stays on the right.

**B12 CSS** (`Tasks.css`). `.tasks-section` copies `.usage-section` (`flex: none; padding: 8px 12px 10px; border-top: 1px solid var(--line); background: var(--bg); font-size: 12px`);
`.tasks-head`, `.tasks-caret`, `.tasks-title`, `.tasks-summary` copy `.usage-head`, `.usage-caret`, `.usage-title`, `.usage-summary` (summary
`margin-left: auto`, tabular numbers, muted not needed). `.task-caret` and `.task-caret-spacer`: `flex: none; width: 14px;` no border or background,
`color: var(--muted)`, cursor pointer on the button. Only theme variables, no literal colours.

**60b: compact Usage** (only the open body of `UsageSectionView`; head, folded summary, `useUsageFold` and `UsageSection` unchanged, P20).

**B13 Rings** (`UsageSection.tsx`). The open body is `<div className="usage-rings">` with one `<UsageRing>` per entry of `usage.windows`, in that order.
`.usage-rings { display: flex; flex-wrap: wrap; gap: 10px 12px; margin-top: 8px; }`: as many per line as fit, the rest wrap (P16). `.usage-rows`
stays in the CSS for `UsageCard`.

**B14 One ring** (`UsageRing.tsx`, `UsageRing({ window, nowMs })`). `<div className="usage-ring-item tone-<tone>" title={ringTitle(window)}>`, `width: 64px`,
a column centred:
1. `<svg className="usage-ring" width="44" height="44" viewBox="0 0 44 44" role="meter" aria-label={usageLabel(window)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={fill}>`
   with a track circle (`cx 22, cy 22, r 20, stroke-width 4, fill none`, stroke the track mix) and an arc circle (same geometry, `stroke: var(--usage-fill)`,
   `stroke-linecap: round`, `stroke-dasharray: ringDash(fill)`, `transform: rotate(-90 22 22)` so it starts at 12 o'clock); fill = `Math.max(0, Math.min(100, percent))`.
   At fill 0 the arc is not drawn.
2. The label centred over the ring (`position: absolute` in a 44 px box): `window.label` (`5h`, `7d`, `Fable`), 11 px, `max-width: 34px`, cut with
   `text-overflow: ellipsis` (P21).
3. `.usage-ring-pct`: `${displayPercent(percent)}%`, 12 px, tabular numbers, colour `var(--text)` for calm, `var(--usage-fill)` for warn and failed.
4. `.usage-ring-reset`: `shortResetText(resetsAt, nowMs)` when not null, 11 px, `var(--muted)`, one line, ellipsis.

**B15 Colour** (`usage.css`). `.usage-ring-item { --usage-fill: var(--accent); }`, `.usage-ring-item.tone-warn { --usage-fill: var(--warn); }`,
`.usage-ring-item.tone-failed { --usage-fill: var(--failed); }`. Track `color-mix(in srgb, var(--usage-fill) 18%, transparent)`. Arc
`transition: stroke-dasharray 300ms ease`. Only theme variables (P17).

**B16 Short reset** (`usageModel.ts`, `shortResetText(resetsAt, nowMs): string | null`): `resetText` without its leading `Resets in `:
`4h 48m`, `5d 0h`, `12m`; `Resetting…` and null unchanged (P15).

**B17 Tooltip** (`usageModel.ts`, `ringTitle(window: UsageWindow, locale?: string, timeZone?: string): string`):
`${usageLabel(window)}: ${valueText}` plus `, resets ${resetTitle(resetsAt, locale, timeZone)}` when `resetsAt` is not null, where `valueText`
is the same as in `usageRows` (`93%`, `Almost out · 93%`, `Limit reached · 100%`). Example: `Weekly: Almost out · 93%, resets Mon 17 Nov, 10:00`
(the date part is whatever `resetTitle` gives). The status words appear only here (P18).

**B18 Dash** (`usageModel.ts`, `ringDash(fill: number): string`): circumference `C = 2 × π × 20`; returns `${(fill / 100) * C} ${C}` with both
numbers rounded to 2 decimals. `ringDash(0)` → `'0 125.66'`, `ringDash(50)` → `'62.83 125.66'`, `ringDash(100)` → `'125.66 125.66'`.

## Interfaces

```ts
// src/renderer/src/panel/overview/tasksFold.ts
export const TASKS_FOLD_KEY = 'claunes.tasksSection'
export function parseTasksFold(raw: string | null): boolean
export function useTasksFold(): [boolean, (folded: boolean) => void]

// src/renderer/src/panel/overview/TasksModel.ts (added)
export function taskCountsText(tasks: TaskView[]): string
export function visibleRows(nodes: TaskNode[], expanded: ReadonlySet<string>): TaskNode[]
export function collapsedParts(node: TaskNode): string[]   // [] unless node has children
export const TASKS_MAX_ROWS = 3
export function scrollCapPx(rowBottoms: number[]): number | null

// src/renderer/src/panel/overview/Tasks.tsx (replaces `Tasks`)
export interface TasksSectionViewProps {
  tasks: TaskView[]
  folded: boolean
  onToggleFold: (folded: boolean) => void
  expanded: ReadonlySet<string>
  onToggleTask: (taskId: string) => void
  notes: ReadonlySet<string>
  error: string | null
  onJump: (task: TaskView) => void
  onStop: (task: TaskView) => void
}
export function TasksSectionView(props: TasksSectionViewProps): React.JSX.Element | null   // pure, no api import used
export function TasksSection(props: { sessionId: SessionId; onJumpToTool: (toolUseId: string) => boolean }): React.JSX.Element | null

// src/renderer/src/panel/overview/TasksRow.tsx (props added)
{ task, depth, note, onJump, onStop, caret: 'none' | 'collapsed' | 'expanded', onToggle: () => void, extraMeta: string[] }

// src/renderer/src/panel/RightPanel.tsx (prop added)
tasks?: React.ReactNode

// 60b: src/renderer/src/usage/usageModel.ts (added)
export const RING_RADIUS = 20
export function shortResetText(resetsAt: string | null, nowMs: number): string | null
export function ringTitle(window: UsageWindow, locale?: string, timeZone?: string): string
export function ringDash(fill: number): string

// 60b: src/renderer/src/usage/UsageRing.tsx (new, no api import)
export function UsageRing({ window, nowMs }: { window: UsageWindow; nowMs: number }): React.JSX.Element
```

`TasksSectionView` lives in `Tasks.tsx`, which imports `api` for `TasksSection`; the tests import it the same way `tests/usageSectionView.test.ts`
imports `UsageSection` (the module may import `api`; only the view is rendered). `NOTE_MS` and `NOT_IN_CHAT` stay exported.

## Decisions

Follows 140 (tree from `parentTaskId`), 141, 322 (no tasks in a chat). Replaces 143 by P2. Waldo's answers, 2026-11-10, released as decisions 550-570 (P<n> = 549 + n):

- **P1** Placement: a block pinned above Usage, visible on every tab, removed from the Overview tab. Not a tab.
- **P2** Collapsed by default means both: the block starts folded, and every task with children starts collapsed behind a caret. Replaces decision 143.
- **P3** The block's fold is remembered (own localStorage key, across panes and restarts, like Usage); first use is folded. Per-task carets are in memory only and start collapsed.
- **P4** No tasks: the block is not drawn.
- **P5** Height: grows up to 3 visible rows (any depth, as drawn; the `N finished` line counts as a row), then scrolls vertically inside the block. (waldo's message; replaces the 40 % cap first chosen.)
- **P6** Never opens by itself; only a click.
- **P7** The finished trees keep their nested `N finished` fold, closed, not remembered.
- **P8** The head shows `Tasks` and the counts `2 running · 5 finished` both folded and open; a 0 part is left out; tasks, not trees.
- **P9** Every row with children gets a caret, at any depth.
- **P10** A collapsed row's meta line adds `N subtasks` (all descendants) and `M running` (running descendants, when > 0).
- **P11** The caret is its own button left of the row; childless rows get a spacer; row click still jumps.
- **P12** Carets also apply inside the `N finished` fold.
- **P13** Two parts, 60a (Tasks) then 60b (Usage); one spec, so they run in order (waldo first chose one part, then two in parallel; parallel needs two specs, and he kept one spec).
- **P14** Usage rings: the short label (`5h`, `7d`, the model name) in the ring; the percent and the reset under it.
- **P15** The reset under a ring drops `Resets in `: `4h 48m`, `5d 0h`, `12m`; the full date stays in the tooltip.
- **P16** 4+ windows: rings keep their size and wrap to a next line.
- **P17** The calm arc uses the theme's `--accent`; warn and failed unchanged.
- **P18** `Almost out` / `Limit reached` only in the tooltip; the colour shows the state.
- **P19** Only the right panel changes; the Usage card on the account and profile screens keeps its bars.
- **P20** The Usage head, folded summary and stored fold stay as they are.
- **P21** 44 px ring, 4 px stroke, label cut with `…`, full label in the tooltip.

## Tests (Red first)

`tests/tasksPane.test.ts` (pure):
- `parseTasksFold(null)` → `true`; `'{"folded":false}'` → `false`; `'{"folded":true}'` → `true`; `'x'`, `'1'`, `'{"folded":"no"}'` → `true`.
- `taskCountsText` with 2 running, 5 other states → `'2 running · 5 finished'`; 0 running, 5 finished → `'5 finished'`; 1 running → `'1 running'`; `[]` → `''`.
- `visibleRows` on tree A(B(C)), D with `expanded` empty → ids `[A, D]`; with `{A}` → `[A, B, D]`; with `{A, B}` → `[A, B, C, D]`; with `{B}` only → `[A, D]`.
- `collapsedParts` of A(B running, C(E completed)) → `['3 subtasks', '1 running']`; of a node with one finished child → `['1 subtask']`; of a leaf → `[]`.
- `scrollCapPx([])` and `([20, 40, 60])` → `null`; `([44, 66, 110.4, 132])` → `111`.

`tests/tasksPaneView.test.ts` (`renderToStaticMarkup`):
- `TasksSectionView` with `tasks: []` → `''`.
- folded, 2 running + 1 completed → contains `tasks-section`, `aria-expanded="false"`, `▸`, `Tasks`, `2 running · 1 finished`; does not contain `task-row`.
- open, same tasks → `aria-expanded="true"`, `▾`, the same `2 running · 1 finished`, contains `tasks-scroll` and `task-row`.
- open, tree A(B) running with `expanded` empty → one `task-row` (A), A has a `task-caret` with `aria-expanded="false"` and its meta contains `1 subtask · 1 running` when B runs; no `data-task-id="B"`.
- open, same tree with `expanded={A}` → rows A and B, A's caret `aria-expanded="true"`, B has `task-caret-spacer`, A's meta has no `subtask`.
- open, a finished tree F(G) → `task-finished` with summary `2 finished`, F inside it with a caret, no `data-task-id="G"`.
- `RightPanel` with `overview` body, `tasks: <i id="t"/>`, `usage: <i id="u"/>` → `id="t"` after the end of `.panel-body` and before `id="u"`.
- No `Tasks` in the Overview: `OverviewTab` rendered (as in `tests/panelOverviewVsCode.test.ts`, with the `api` mock) contains no `Tasks` summary and no `task-`.

Existing tests to update: `tests/tasksJump.test.ts` `TaskRow` renders pass `caret: 'none', onToggle: () => {}, extraMeta: []`; add one: `caret: 'collapsed'` renders `button.task-caret` before `task-row-main` and not inside it.
`tests/panelOverviewVsCode.test.ts` drops `onJumpToTool`. `tests/usageSectionView.test.ts` test 19 stays green unchanged. `tests/tasksModel.test.ts` stays green.

`tests/usageRings.test.ts` (60b, pure and `renderToStaticMarkup`):
- `shortResetText` with resets 288 min ahead → `'4h 48m'`; 7200 min → `'5d 0h'`; 12 min → `'12m'`; past → `'Resetting…'`; null → `null`.
- `ringDash(0)` → `'0 125.66'`; `(50)` → `'62.83 125.66'`; `(100)` → `'125.66 125.66'`.
- `ringTitle` for `seven_day` at 93 with `resetsAt` null → `'Weekly: Almost out · 93%'`; at 100 → `'Weekly: Limit reached · 100%'`; `five_hour` at 9 with a reset, `locale 'en-GB'`, `timeZone 'UTC'` → starts with `'5-hour: 9%, resets '`.
- `UsageRing` for `{ key: 'five_hour', label: '5h', percent: 9, resetsAt: +288 min }` → contains `usage-ring-item tone-calm`, `>5h<`, `>9%<`, `>4h 48m<`, `role="meter"`, `aria-valuenow="9"`, `aria-label="5-hour"`, `stroke-dasharray`.
- `UsageRing` at percent 93 → `tone-failed`; at 0 → no arc circle (one `<circle`).

`tests/usageSectionView.test.ts` (60b rewrites 13 and 14): 13 open → contains `usage-rings`, `5h`, `7d`, `Fable`, `14%`, `Test-Acc`, `aria-expanded="true"`, exactly 3 `role="meter"`, no `usage-row`, no `Resets in`; 14 tones → `usage-ring-item tone-warn` (Fable 78), `tone-calm`, with 93 `tone-failed` and `Almost out · 93%` inside a `title=`. 15-20 unchanged.

**Named mutation (60b):** in `UsageRing`, draw `usageLabel(window)` instead of `window.label`: the `UsageRing` test expecting `>5h<` must fail.

**Named mutation (60a):** in `visibleRows`, include the children of every node regardless of `expanded`: the test "`visibleRows` … expanded empty → `[A, D]`" and the view test "no `data-task-id="B"`" must fail.

## Smoke

Test copy only, fake SDK, scratch home, `Test-*` profile.

```sh
SCRATCH=$(mktemp -d)
scripts/build-app-copy.sh --adhoc     # prints the bundle path
CLAUNES_HOME="$SCRATCH" CLAUNES_FAKE_SDK=1 SMOKE_APP="<printed bundle path>" SMOKE_KEEP=1 scripts/smoke.sh 9360
```

Create a `Test-Tasks` profile and a session in a scratch folder (as in slice 17c's smoke), open the panel (Cmd+\), send `subagent tree`. Then with
`node scripts/eval-window.mjs 9360 "<expr>"`, S2-S6 inside the 20 s the fake tasks run (one eval per step; send the prompt again if time runs out):

- S1 Before the prompt: `document.querySelector('.tasks-section')` is `null` (P4).
- S2 While the tasks run: `.tasks-section` exists, `.tasks-head` has `aria-expanded="false"`, its text contains `Tasks` and `4 running`; `document.querySelectorAll('.task-row').length` is 0.
- S3 The block sits after `.panel-body` and before `.usage-section` in `aside.panel` (compare `compareDocumentPosition`), on the Overview, Files and Terminal tabs; `.panel-overview` contains no `.task-row`.
- S4 Click `.tasks-head`: `.task-row` count is 3 (A, C, D), A's `.task-caret` has `aria-expanded="false"`, A's `.task-meta` contains `1 subtask · 1 running`; `.tasks-scroll` `style.maxHeight` is `''`.
- S5 Click A's `.task-caret`: 4 rows; `.tasks-scroll` `style.maxHeight` equals the bottom of the third row (±1 px) and `scrollHeight > clientHeight`.
- S6 `localStorage.getItem('claunes.tasksSection')` is `{"folded":false}`; press Cmd+\ twice (panel closes and reopens, the block remounts): the block is open, A is collapsed again (3 rows).
- S7 After the 20 s run ends: the head reads `4 finished`, the rows are inside `.task-finished` (closed).

60b, same test copy (the fake SDK's `usage()` gives 5h 24 %, 7d 60 %, Fable 0 %), Usage block open:
- S8 `.usage-rings` holds 3 `.usage-ring-item`; their labels read `5h`, `7d`, `Fable`; the texts under them `24%`, `60%`, `0%` and a reset line; no `.usage-row` in `aside.panel`.
- S9 Set the panel to 260 px (drag or `localStorage` `claunes.panel` width 260 and Cmd+\ twice): all 3 items share one `offsetTop`. Send `usage limit`: the 5h item has `tone-failed` and its `title` contains `Limit reached · 100%`.
- S10 Switch theme to iFacto and back to Dark in Settings: the calm arc's computed `stroke` equals the computed `--accent` of `.usage-ring-item`.
- S11 Open an account screen: its Usage card still shows `.usage-row` bars.

## Files

**60a** owned: `src/renderer/src/panel/overview/{Tasks.tsx,TasksRow.tsx,TasksModel.ts,Tasks.css,tasksFold.ts}`, `tests/{tasksPane,tasksPaneView}.test.ts`.

Edits, one concern each:
- `src/renderer/src/panel/RightPanel.tsx`: the `tasks` prop and its one render line.
- `src/renderer/src/panel/overview/OverviewTab.tsx`: drop the `Tasks` import, render and the `onJumpToTool` prop.
- `src/renderer/src/overview/SessionView.tsx`: the `tasks=` prop on `RightPanel`; drop `onJumpToTool` from `OverviewTab`.
- `tests/tasksJump.test.ts`, `tests/panelOverviewVsCode.test.ts`: the prop changes above.
**60b** owned: `src/renderer/src/usage/UsageRing.tsx`, `tests/usageRings.test.ts`. Edits: `src/renderer/src/usage/UsageSection.tsx` (open body only),
`usage.css` (ring rules appended), `usageModel.ts` (four exports added, nothing changed), `tests/usageSectionView.test.ts` (tests 13, 14).

Both: `docs/slices/STATUS.md` rows 60a and 60b, `README.md` (Tasks pinned in the panel; Usage as rings), `DECISIONS.md` (on release).

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the mutation was run and caught; smoke S1-S7 (60a) or S8-S11 (60b) pass on a test copy; README and the `STATUS.md`
row updated; `claunes-reviewer` returns LAND; landed on main with `Slice 60a` or `Slice 60b` in the title.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
