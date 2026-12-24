---
slice: 209
title: Schedules tab in the right panel
parts: 209
owns.209: src/renderer/src/schedules/panelModel.ts, src/renderer/src/schedules/SchedulesTab.tsx, tests/schedulesPanelModel.test.ts, tests/schedulesPanelTab.test.ts, tests/schedulesLastRun.test.ts
edits.209: src/shared/contracts.ts, src/main/schedules/instance.ts, src/renderer/src/panel/panelState.ts, src/renderer/src/panel/RightPanel.tsx, src/renderer/src/browser/browserModel.ts, src/renderer/src/overview/SessionView.tsx, src/renderer/src/chat/Composer.tsx, src/renderer/src/schedules/schedules.css, tests/schedulesHelpers.ts, tests/browserPanelTabs.test.ts, tests/panelState.test.ts, docs/user/right-panel.md, docs/user/schedules.md, CHANGELOG.md
---

# Slice 209: Schedules tab in the right panel

`queued`. Depends on: nothing open (88, 112, 166 and 167 are done). Decisions: 133-155, 993-1031 (1001, 1002, 1011, 1022), 1502, 1901, and P1-P10
below (decisions 2334-2343). Owns: see the frontmatter.

First of seven specs for Operators (waldo, 2026-12-22). This one stands alone: it knows nothing of operators. The later spec "Operator reach"
makes the same tab show an operator's schedules in an operator conversation.

## Goal

The right panel of a session gets a fifth tab, **Schedules**, that lists the schedules of the session's space: name, timing, next run, last run,
a warning when one could not start, and its open runs. From the tab the user pauses, resumes or runs a schedule, opens its screen or one of its
runs, and starts a new schedule by a button that prefills the message box.

Out of scope: a form that creates a schedule (P4), schedules of another Mac for a session shown inline (P7), a tab in a chat (P1), the children
of a run and the Done check marks (they stay in the sidebar's Scheduled section), a schedule's history beyond its last run (the schedule screen
has it), operators.

## Verified against the code (2026-12-22, bfb2119)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The panel tabs are `PANEL_TABS = ['overview', 'files', 'terminal', 'browser']`; a stored tab not in the list falls back to `overview` | `src/renderer/src/panel/panelState.ts:11`, `:48` | Add `'schedules'` at the end. |
| Tab labels are a fixed map `TAB_LABELS`; the Browser tab draws a dot from the prop `browserDot`; `overview` and `terminal` render only while shown, `files` and `browser` stay mounted | `src/renderer/src/panel/RightPanel.tsx:98`, `:154`, `:160-171` | A label override and a dot for `schedules`; its body renders only while shown. |
| `panelTabsFor({ chat, claude, terminal, browserEnabled })` decides the tabs; a chat gets `overview` and, on Claude, `browser` | `src/renderer/src/browser/browserModel.ts:16-20` | New optional input `schedules`. |
| `SessionView` calls `panelTabsFor`; `inline` is set for a session of another Mac shown inline; `isChat`, `codex`, `copilot` are known there | `src/renderer/src/overview/SessionView.tsx:56`, `:81-96` | `schedules: !isChat && inline === undefined`. |
| The panel exists only for a live Dozer session: `hasPanel = summary.origin === 'dozer' && summary.status !== 'done'` | `SessionView.tsx:93` | A Done session has no panel, so the tab needs no "session is done" state. |
| `useSchedules()` gives every schedule (deleted too), kept fresh by `schedules:changed` | `src/renderer/src/schedules/useSchedules.ts:6-27` | The tab uses it; no new IPC call. |
| `scheduledOf(schedules, summaries)` gives per schedule its label, `openRuns` (newest first) and sorts by name; a deleted schedule stays only while a run is open | `src/renderer/src/schedules/model.ts:30-46` | Reused as is. |
| `spaceKeyOf(projectPath)` is the folder, a Claude worktree cut to its repo | `src/renderer/src/schedules/groups.ts:22-30` | The tab's filter. |
| `ScheduleView` has `nextRunAt`, `attention`, `paused`, `deleted`, `timing`; no last run | `src/shared/contracts.ts:357-375` | Add `lastRun` (add-only). |
| `store.runs(scheduleId, limit)` returns the newest rows first with `id, slotAt, kind, outcome, reason, sessionId` | `src/main/schedules/store.ts:170-178` | `view()` reads `store.runs(r.id, 1)[0]`; no store change. |
| `view(r)` builds a `ScheduleView`; `views()` feeds `list()` and the `schedules:changed` event | `src/main/schedules/instance.ts:60-80`, `:89`, `:205` | `lastRun` is set in `view`. |
| Every run row written is followed by `deps.onChanged()` (started, failed, skipped) | `src/main/schedules/scheduler.ts:72-79`, `:92-95`, `:116-119` | `lastRun` in the renderer is current without a new event. |
| The schedule screen joins a run row with its session: `news = session.runNews`, `sessionDone = session.status === 'done'` | `instance.ts:96-108` | The tab makes the same join in the renderer from `summaries`. |
| `runLabel(row)` gives `News`, `No change`, `Open`, `Closed`, `Failed: <reason>`, `Skipped: previous run still busy`, plus ` (catch-up)` or ` (run now)` | `model.ts:54-64` | Reused for the last run line. |
| `formatSlot(date)` gives `18 Nov 2026 10:07`; the screen shows `Next run <formatSlot>` or `Paused` | `src/main/schedules/format.ts:4-8`, `src/renderer/src/schedules/ScheduleScreen.tsx:72` | Reused. |
| `api.schedules.setPaused(id, paused)` returns the view; `runNow(id)` returns `{ ok: true, sessionId }` or `{ ok: false, reason }` | `contracts.ts:1089-1090` | The row buttons. |
| The sidebar opens a schedule with `select(scheduleRoute(id))` and a run with `selectSession(id)`; both come from `useShell()` and `useOverview()` | `ScheduledSection.tsx:181-183`, `:262-263`, `model.ts:77` | The same two calls. |
| A run row is drawn with `statusBadge(s.status, s.unread, s.runningTasks)` and `s.title \|\| 'Untitled'` | `ScheduledSection.tsx:71-72`; `src/renderer/src/overview/sessionTree` | Reused. |
| `schedule_prompt` is offered when `create: !chat && !scheduled`; Codex and Copilot sessions get no schedule tools | `src/main/sessions/manager.ts:2540`; decision 1001; `src/main/sessions/codex/linkTools.ts:10` | The button is off in a Codex or Copilot session and in a scheduled run. |
| A session started by a schedule has `summary.scheduleId` | `contracts.ts:287` | How the tab knows a scheduled run. |
| The message box text lives in `draftStore` under the session id; `setText(key, text)` notifies, `setSelection` does not | `src/renderer/src/chat/drafts.ts:22-27`, `:77-84`; `SessionView.tsx:317` (`draftKey={id}`) | The button writes through `draftStore`. |
| The composer focuses its textarea only on mount (`autoFocus`) and after a menu pick; nothing outside can focus it | `src/renderer/src/chat/Composer.tsx:100`, `:112-138` | New optional prop `focusSignal`. |
| Status `waiting` means a session waits for a permission or an answer | `contracts.ts:181-182` | The dot rule. |
| Fake SDK: a message `schedule <name>\|<cron>\|<prompt>` raises the schedule card | `docs/slices/166-scheduled-by-space.md` (Smoke, step 1) | The smoke uses it. |

## Behaviour

### B1 The last run on a schedule (main)

1. `src/shared/contracts.ts`: new type `ScheduleLastRun` and the optional field `ScheduleView.lastRun` (Interfaces).
2. `src/main/schedules/instance.ts`, `view(r)`: `lastRun` is `store.runs(r.id, 1)[0]` mapped to `{ slotAt, kind, outcome, reason, sessionId }`, or
   `null` when the schedule has no run row. Set for deleted and paused schedules too.

### B2 Which panel has the tab

1. `panelTabsFor` (`src/renderer/src/browser/browserModel.ts`) gets the optional input `schedules?: boolean` (default `false`). When `true`,
   `'schedules'` is appended as the last tab. A chat never has it, whatever the input (P1).
2. `SessionView` passes `schedules: !isChat && inline === undefined` (P1, P7). So every local session of a space has the tab, a scheduled run
   included; a chat and a session of another Mac shown inline have none.
3. Order (P2): `overview`, `files`, `terminal`, `browser` (when offered), `schedules`.

### B3 The tab label and dot (`RightPanel.tsx`)

1. New props `schedules?: React.ReactNode`, `schedulesCount?: number` (default `0`) and `schedulesDot?: boolean` (default `false`).
2. The label of the tab is `Schedules` when `schedulesCount` is `0`, else `Schedules (<n>)`, for example `Schedules (3)` (P1).
3. With `schedulesDot` the label is followed by `<span className="panel-tab-dot" aria-label="Needs attention" />` (P6).
4. The body renders only while the tab is shown: `{shown === 'schedules' && <div className="panel-pane">{schedules}</div>}`.

### B4 The pure rules (`src/renderer/src/schedules/panelModel.ts`, new)

1. `spaceEntries(entries, projectPath)`: the entries whose `spaceKeyOf(entry.schedule.projectPath) === spaceKeyOf(projectPath)`, in the order
   given (`scheduledOf` already sorts by name).
2. `scheduleCount(entries)`: the number of entries whose schedule is not deleted. Paused ones count.
3. `tabLabel(count)`: `'Schedules'` for `0`, else `` `Schedules (${count})` ``.
4. `needsAttention(entries)`: `true` when an entry's schedule is not deleted and has a non-empty `attention`, or when one of an entry's
   `openRuns` has `status === 'waiting'`. It follows the data: it does not clear when the tab is shown (P6).
5. `lastRunRow(lastRun, summaries)`: `null` for `null` or `undefined`; else a `ScheduleRunRow` with `id: ''`, the five fields of `lastRun`,
   `news = session?.runNews ?? null`, `summary = session?.runSummary ?? null`, `sessionDone = session?.status === 'done'`, where `session` is the
   summary whose `id === lastRun.sessionId`.
6. `timingLine(schedule)`: `schedule.timing`, followed by `` ` · Paused` `` when paused, else by `` ` · Next run ${formatSlot(new Date(nextRunAt))}` ``
   when `nextRunAt` is not null, else nothing.
7. `lastRunLine(lastRun, summaries)`: `'Not run yet'` when `lastRunRow` is null, else
   `` `Last run: ${runLabel(row)} · ${formatSlot(new Date(row.slotAt))}` ``.
8. `newScheduleState({ codex, copilot, scheduledRun })`: `{ enabled: true, reason: null }`, or `enabled: false` with the first reason that
   applies, in this order (P5): Codex or Copilot `'Schedules are made from a Claude session.'`; a scheduled run
   `'A scheduled run cannot make a schedule.'`.
9. `prefillDraft(text)`: `NEW_SCHEDULE_PREFIX + text` where `NEW_SCHEDULE_PREFIX = 'Run this on a schedule: '` (P4). An empty box becomes the
   prefix alone; text already typed stays, after the prefix.

### B5 The tab body (`src/renderer/src/schedules/SchedulesTab.tsx`, new)

`SchedulesTabView` is pure markup (props in Interfaces); `SchedulesTab` is the container.

1. Top row: a button `New schedule` (`className="button"`). Disabled when `newSchedule.enabled` is `false`; then the reason is shown under it in
   `<p className="schp-note">`. A click calls `onNewSchedule()`.
2. No entries: `<p className="schp-empty">No schedules in this space yet.</p>` and
   `<p className="schp-empty">A schedule runs a prompt here at set times, each time as a new session.</p>`.
3. Else one `<div className="schp-block">` per entry, in order:
   - line 1: a button `className="sch-name"` with the entry's `label`, which calls `onOpenSchedule(id)`; then `<span className="sch-pill">Paused</span>`
     when paused;
   - line 2: `<div className="schp-line">` with `timingLine(schedule)`;
   - line 3: `<div className="schp-line">` with `lastRunLine(schedule.lastRun, summaries)`;
   - a warning `<div className="schp-warn" role="alert">` with `schedule.attention` when it is not null and not empty;
   - buttons, not for a deleted schedule: `Pause` or `Resume` (by `schedule.paused`) and `Run now`, both `className="button"`, both disabled
     while this schedule's id is in `busy`;
   - a note `<p className="form-error">` with `notes.get(schedule.id)` when present;
   - its open runs, each a button `className="sp-session sch-run"` with `<span className="tr-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>`
     and the title (`s.title || 'Untitled'`), `title={statusTitle(s)}`, which calls `onSelectRun(s.id)`. Newest first, as `openRuns` is. No
     children, no Done check mark.
4. Container `SchedulesTab({ projectPath, codex, copilot, scheduledRun, onNewSchedule })`:
   - `entries = spaceEntries(scheduledOf(useSchedules().schedules, useOverview().summaries), projectPath)`;
   - `onOpenSchedule = (id) => select(scheduleRoute(id))` with `select` from `useShell()`; `onSelectRun = selectSession` from `useOverview()`;
   - Pause or Resume: add the id to `busy`, call `api.schedules.setPaused(id, !schedule.paused)`; on success remove the note of that id; on a
     throw set the note to `friendlyError(error)`; always remove the id from `busy`;
   - Run now: add the id to `busy`, call `api.schedules.runNow(id)`; `{ ok: true }` removes the note; `{ ok: false, reason }` sets the note to
     `reason`; a throw sets it to `friendlyError(error)`; always remove the id from `busy`.
5. `SessionView` computes the same `entries` once (`useSchedules`, `summaries`, `summary.projectPath`) for `schedulesCount={scheduleCount(entries)}`
   and `schedulesDot={needsAttention(entries)}`, and renders `<SchedulesTab ... />` as the `schedules` prop when `tabs.includes('schedules')`.

### B6 New schedule prefills the message box (P4)

1. `Composer` gets the optional prop `focusSignal?: number`. In an effect on `[focusSignal]` that skips the first render and `undefined`: focus
   the textarea, set its selection to the end of its value, and store it with `draftStore.setSelection(draftKey, end, end)`.
2. `SessionView` keeps `const [focusSignal, setFocusSignal] = useState(0)` and passes it to the composer. Its `onNewSchedule`:
   `draftStore.setText(id, prefillDraft(draftStore.get(id).text))`, then `setFocusSignal((n) => n + 1)`.
3. Nothing is sent. Attachments of the draft stay.

### B7 Styles (`schedules.css`, appended)

`.schp-block` (bottom border, 8px padding), `.schp-line` (the small secondary text of `.sch-row` titles), `.schp-warn` (the colour of
`.sch-warn`), `.schp-empty` and `.schp-note` (secondary text). No new colours: reuse the variables the file already uses.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
/** Slice 209: the newest run row of a schedule, as stored (the session's news is joined in the renderer). */
export interface ScheduleLastRun {
  slotAt: IsoDate
  kind: ScheduleRunKind
  outcome: ScheduleRunOutcome
  reason: string | null
  sessionId: SessionId | null
}
// in ScheduleView:
  /** Slice 209: null when the schedule never had a run row. */
  lastRun?: ScheduleLastRun | null

// src/renderer/src/panel/panelState.ts
export const PANEL_TABS = ['overview', 'files', 'terminal', 'browser', 'schedules'] as const

// src/renderer/src/browser/browserModel.ts
export function panelTabsFor(input: { chat: boolean; claude: boolean; terminal: boolean; browserEnabled: boolean; schedules?: boolean }): PanelTab[]

// src/renderer/src/schedules/panelModel.ts
export const NEW_SCHEDULE_PREFIX = 'Run this on a schedule: '
export function spaceEntries(entries: readonly ScheduledEntry[], projectPath: string): ScheduledEntry[]
export function scheduleCount(entries: readonly ScheduledEntry[]): number
export function tabLabel(count: number): string
export function needsAttention(entries: readonly ScheduledEntry[]): boolean
export function lastRunRow(lastRun: ScheduleLastRun | null | undefined, summaries: readonly SessionSummary[]): ScheduleRunRow | null
export function timingLine(schedule: ScheduleView): string
export function lastRunLine(lastRun: ScheduleLastRun | null | undefined, summaries: readonly SessionSummary[]): string
export function newScheduleState(input: { codex: boolean; copilot: boolean; scheduledRun: boolean }): { enabled: boolean; reason: string | null }
export function prefillDraft(text: string): string

// src/renderer/src/schedules/SchedulesTab.tsx
export interface SchedulesTabViewProps {
  entries: readonly ScheduledEntry[]
  summaries: readonly SessionSummary[]
  newSchedule: { enabled: boolean; reason: string | null }
  busy: ReadonlySet<string>
  notes: ReadonlyMap<string, string>
  onNewSchedule(): void
  onOpenSchedule(id: string): void
  onSelectRun(sessionId: string): void
  onTogglePause(schedule: ScheduleView): void
  onRunNow(id: string): void
}
export function SchedulesTabView(props: SchedulesTabViewProps): React.JSX.Element
export function SchedulesTab(props: { projectPath: string; codex: boolean; copilot: boolean; scheduledRun: boolean; onNewSchedule(): void }): React.JSX.Element
```

## Decisions

Followed: 133-155 (right panel), 1001 (schedules are for Claude sessions), 1002 (row actions Pause or Resume and Run now), 1011 (attention), 1022
(profile and folder of a schedule are fixed), 1502 (inline sessions), 1901 (a worktree counts as its repo).

Asked of waldo (2026-12-22), released as decisions 2334-2343 (P1 = 2334 ... P10 = 2343):

- **P1** The tab is offered to every session of a space, always, labelled `Schedules` or `Schedules (<n>)`. A chat has no space and no tab.
- **P2** The tab is the last one: Overview, Files, Terminal, Browser, Schedules.
- **P3** A schedule shows its name, timing with next run, last run, its warning, and under it its open runs (state and title, newest first).
- **P4** There is no form. A `New schedule` button puts `Run this on a schedule: ` in the session's message box and focuses it; text already
  there stays, behind the prefix.
- **P5** Where a session cannot make a schedule the button is disabled and says why: `Schedules are made from a Claude session.` or
  `A scheduled run cannot make a schedule.` (A Done session has no panel, so it needs no text.)
- **P6** The tab's label has a dot while a schedule of the space could not start or one of its open runs waits for a permission or an answer.
  Looking at the tab does not clear it.
- **P7** A session of another Mac shown inline has no Schedules tab.
- **P8** One part.
- **P9** The literal texts of B3, B4 and B5, the sort by name, and the changelog line below.
- **P10** A schedule can be part of an operator and of a space; this tab is the space's view. The operator's view is a later spec.

## Tests (Red first)

`tests/schedulesLastRun.test.ts` (the fake store and deps of `tests/schedulesInstance.test.ts`):

- no run row: `api.list()` gives the schedule with `lastRun === null`.
- two run rows, the older `started` and the newer `skipped_busy` with reason `Previous run still busy`: `lastRun` is
  `{ slotAt: <newer>, kind: 'scheduled', outcome: 'skipped_busy', reason: 'Previous run still busy', sessionId: null }`.
- a deleted schedule with one row still has its `lastRun`.

`tests/schedulesPanelModel.test.ts` (pure; fixtures `schedule()`, `summary()`, `scheduledOf`):

- `spaceEntries`: schedules in `/a/repo`, `/a/repo/.claude/worktrees/w1` and `/a/other`, project `/a/repo/` → the first two, in order.
- `scheduleCount`: one live, one paused, one deleted with an open run → `2`.
- `tabLabel(0)` → `'Schedules'`; `tabLabel(3)` → `'Schedules (3)'`.
- `needsAttention`: attention `'Account needs login'` → true; attention `''` → false; an open run with `status: 'waiting'` → true; an open run
  `working` → false; a deleted schedule with attention and no waiting run → false.
- `lastRunRow`: `null` → null; a row with `sessionId: 'run1'` and a summary `run1` with `runNews: true`, `status: 'done'` → `news: true`,
  `sessionDone: true`; no matching summary → `news: null`, `sessionDone: false`.
- `timingLine`: paused → `'Every 30 minutes · Paused'`; `nextRunAt` set → ends with `` ` · Next run ${formatSlot(...)}` ``; `nextRunAt: null`
  → `'Every 30 minutes'`.
- `lastRunLine`: no run → `'Not run yet'`; a failed row with reason `Folder not found` at local 18 Nov 2026 10:07 →
  `'Last run: Failed: Folder not found · 18 Nov 2026 10:07'`.
- `newScheduleState`: all false → `{ enabled: true, reason: null }`; `codex: true` → the Claude text; `copilot: true` → the Claude text;
  `scheduledRun: true` → `'A scheduled run cannot make a schedule.'`; `codex` and `scheduledRun` both true → the Claude text.
- `prefillDraft('')` → `'Run this on a schedule: '`; `prefillDraft('check the build')` → `'Run this on a schedule: check the build'`.

`tests/schedulesPanelTab.test.ts` (static markup of `SchedulesTabView`, mocks as in `tests/schedulesSection.test.ts`):

- no entries: both empty-state sentences and an enabled `New schedule` button.
- `newSchedule: { enabled: false, reason: 'Schedules are made from a Claude session.' }`: the button has `disabled` and the reason is in the markup.
- one schedule with `lastRun: null`: its name, `Not run yet`, the buttons `Pause` and `Run now`.
- a paused schedule: the pill `Paused` and a `Resume` button, no `Pause` button.
- attention `Account needs login`: an element with `role="alert"` holding that text.
- a deleted schedule with an open run titled `Morning run`: label `Watch (deleted)`, the run title, and neither `Run now` nor `Pause`.
- `busy` holding the schedule's id: both row buttons have `disabled`.
- `notes` with `Previous run still busy` for the id: the text is in the markup.
- an open run without a title shows `Untitled`.

`tests/browserPanelTabs.test.ts` (appended):

- `panelTabsFor({ chat: false, claude: true, terminal: true, browserEnabled: true, schedules: true })` →
  `['overview', 'files', 'terminal', 'browser', 'schedules']`; with `claude: false` → `['overview', 'files', 'terminal', 'schedules']`.
- `chat: true` with `schedules: true` → `['overview', 'browser']`.
- the existing tests pass unchanged (no `schedules` input → no tab).

`tests/panelState.test.ts` (appended): `parsePanelState('{"open":true,"width":340,"tab":"schedules"}').tab` → `'schedules'`.

**Mutation:** in `spaceEntries`, compare `entry.schedule.projectPath === projectPath` instead of the two `spaceKeyOf` values. The test
`spaceEntries` must fail (the worktree schedule and the trailing slash drop out).

## Smoke

```
S=$(mktemp -d)
DOZER_HOME=$S/home DOZER_FAKE_SDK=1 DOZER_TEST_COPY=1 scripts/smoke.sh   # scratch --user-data-dir, TEST COPY banner
```

1. Profile `Test-Sched` (fake SDK). Scratch folders `$S/alpha` and `$S/beta`. Start a session in `$S/alpha`, open the panel (`⌘\`): the tabs end
   with `Schedules`; its body shows the two empty-state sentences and `New schedule`.
2. Type `check the build` in the message box, press `New schedule`: the box holds `Run this on a schedule: check the build`, the cursor is at
   the end, nothing was sent. Clear the box.
3. Send `schedule A one|*/30 * * * *|say hi report news|hello`, allow the card. The tab label is `Schedules (1)`; the row shows `A one`, a line that
   starts `Every 30 minutes · Next run`, and `Not run yet`. (slice 218: a quiet run closes by itself, so it would not show as an open run.)
4. Press `Run now`: a run appears under the row; the last run line starts `Last run:` and ends with ` (run now)` and a date. Click the run: it
   opens. Its own panel has the Schedules tab with the same row and a disabled `New schedule` with `A scheduled run cannot make a schedule.`
5. Back in the first session press `Pause`: the pill `Paused`, the line `Every 30 minutes · Paused`, the button `Resume`. Press `Resume`.
6. Click the name `A one`: the schedule screen opens.
7. Start a session in `$S/beta`: its tab is `Schedules` with the empty state. A chat has no Schedules tab.

**Manual steps for waldo:** none required.

## User guide and changelog

`docs/user/right-panel.md`:

- In "What it is", the tab sentence becomes: `Its tabs are **Overview**, **Files**, **Terminal**, (when the session has the built-in browser)
  **Browser**, and **Schedules**.`
- Add to the list under it:
  `- **Schedules** lists the schedules of the session's space: when each runs next, how its last run ended, and its open runs. **Pause**,
  **Resume** and **Run now** work from here; click a name for the schedule's screen, or a run to open it. **New schedule** puts
  "Run this on a schedule: " in your message box so you can finish the sentence. The tab shows a dot while a schedule could not start or a
  run waits for you. A chat has no Schedules tab.`
- Add to "Limits": `- **New schedule** is off in a Codex or Copilot session and in a scheduled run. A session of another Mac shown in your
  window has no Schedules tab.`

`docs/user/schedules.md`: after the paragraph that starts `The **Scheduled** section of the sidebar`, add:
`The **Schedules** tab of the right panel shows the schedules of the space you are working in (see the page on the right panel).`

`CHANGELOG.md`, under `## Unreleased`:

```
- The right panel of a session has a Schedules tab: it lists the schedules of the session's space with their next and last run, and you can pause, resume or run one from there.
```

## Files

- Owned (new): `src/renderer/src/schedules/panelModel.ts`, `src/renderer/src/schedules/SchedulesTab.tsx`, `tests/schedulesPanelModel.test.ts`,
  `tests/schedulesPanelTab.test.ts`, `tests/schedulesLastRun.test.ts`.
- Edits: `src/main/schedules/instance.ts` (`view`: `lastRun`), `src/renderer/src/panel/panelState.ts` (`PANEL_TABS`),
  `src/renderer/src/panel/RightPanel.tsx` (three props, label, dot, body), `src/renderer/src/browser/browserModel.ts` (`panelTabsFor`),
  `src/renderer/src/overview/SessionView.tsx` (tabs input, entries, the tab, `focusSignal`, `onNewSchedule`),
  `src/renderer/src/chat/Composer.tsx` (`focusSignal`), `src/renderer/src/schedules/schedules.css` (append), `tests/schedulesHelpers.ts`
  (nothing required: `lastRun` is optional; add it to the fixture only if a test needs it), `tests/browserPanelTabs.test.ts`,
  `tests/panelState.test.ts`, `docs/user/right-panel.md`, `docs/user/schedules.md`, `CHANGELOG.md`.
- Shared files: `src/shared/contracts.ts` (add-only: `ScheduleLastRun`, `ScheduleView.lastRun`), `docs/slices/STATUS.md` (its row),
  `docs/slices/README.md` (its row).

## Done when

README rules, `STATUS.md` row `done`, the review by `dozer-reviewer` returned LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
