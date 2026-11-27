---
slice: 98
title: Running tasks keep a session green
parts: 98a, 98b
depends: 17, 46, 97
owns.98a: scripts/probe-followup-turn.ts, tests/sessionsRunningTasks.test.ts, tests/sessionsFollowupTurn.test.ts
edits.98a: src/shared/contracts.ts, src/shared/sessionState.ts, src/main/sessions/manager.ts, src/main/overview/quitGuard.ts, tests/sessionState.test.ts, tests/overviewQuitGuard.test.ts, docs/SDK-FACTS.md
owns.98b: tests/runningBadge.test.ts, tests/quitDialogTasks.test.ts
edits.98b: src/renderer/src/overview/sessionTree.ts, src/renderer/src/overview/QuitDialog.tsx, src/renderer/src/overview/NeedsMe.tsx, src/renderer/src/overview/QuickSwitcher.tsx, src/renderer/src/overview/SessionView.tsx, src/renderer/src/workspace/TabStrip.tsx, src/renderer/src/schedules/ScheduledSection.tsx, src/renderer/src/chats/ChatsSection.tsx, src/renderer/src/nested/NestedRows.tsx, tests/overviewTree.test.ts
---

# Slice 98: Running tasks keep a session green

`queued`. Depends on: 17 (tasks), 46 (keep-awake rule, unchanged here), 97 (last slice that edited `manager.ts`; done). Decisions: 20, 22, 141,
348, 355, 1149-1160 (P1-P12 below). Owns: see the frontmatter.

## Goal

Today a session whose main turn ended shows ⚪/🔵 (`idle`) while a background subagent or other task it started is still running, and the
turn the SDK runs by itself when that task ends is invisible (no 🟢 while it writes, no unread after). Afterwards every session row, tab and
header shows 🟢 while an `idle` session has running tasks, its tooltip says how many, the Quit dialog lists it, and the follow-up turn moves
the session `idle → working → idle` with unread like any turn.

Out of scope: the session status itself for running tasks (stays `idle`, P1); keep-awake (unchanged, P8); Done, Stop and profile/account
delete while tasks run (unchanged, P9); Codex and Copilot sessions (they have no task tracker, `runningTasks` stays absent).

## Verified against the code (2026-11-24, 7eba5c3)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The status moves only through `transition()`; `turn_finished` goes `working`/`waiting` → `idle`, nothing has a running task as input | `src/shared/sessionState.ts:26-39` | A running task never shows in `status`; this slice adds a separate count (P1) |
| ⚪ is `idle`, ✅ is `done`; 🔵 is `idle` + unread | `src/renderer/src/overview/sessionTree.ts:14-19` | The screenshot's "done" is `idle`; the override is in `statusBadge` |
| Every badge goes through `statusBadge(status, unread)`: TabStrip 101, ScheduledSection 68, ChatsSection 54, NestedRows 37 (the Spaces rows), QuickSwitcher 73, NeedsMe 67, SessionView 197 | `grep -rn "statusBadge(" src/renderer/src` | 7 call sites pass the count; one function decides |
| `statusTitle(s)` gives `idle` / `idle (unread)`; used by ScheduledSection 67, ChatsSection 40, NestedRows 30 | `sessionTree.ts:22-24`, same grep | The tooltip suffix goes in `statusTitle` |
| Tasks live in main's `TaskTracker` per `LiveSession`; `list()` returns `TaskView[]` with `state` `'running' \| 'completed' \| 'failed' \| 'stopped' \| 'ended_with_session'` | `src/main/sessions/tasks.ts:56,90`; `src/shared/contracts.ts` `TaskView` | Running count = `list().filter(t => t.state === 'running').length` |
| Task changes arrive in `handleMessage` (`if (live.tasks.apply(message)) this.scheduleTasks(live)`) and at process end (`endTasks` → `endAll()`) | `manager.ts:1997`, `manager.ts:2363-2366` | The two places that resync the count |
| The renderer gets tasks only in the right panel of the open session | `src/renderer/src/panel/overview/Tasks.tsx:101` (`api.on('session:tasks')`) | The sidebar needs the count on `SessionSummary` |
| `upsert(s)` writes named columns; an unknown summary field is not stored | `src/main/db/repositories.ts:123` | `runningTasks` is in memory only; a stored or rehydrated summary has none (= 0), right because no process survives a restart |
| `publish(live)` writes, emits the summary and logs a `status` chat event only when status or waitingKind changed | `manager.ts:2896` | Publishing a count change adds no chat event |
| `planNotification` reads only `status`, `previous.status`, `unread`, `waitingKind`, `runSummary` | `src/main/overview/notifications.ts:47-68` | A count change notifies nothing; the follow-up turn's end (`working → idle` + unread) notifies `Finished` like any turn |
| `handleMessage` is called only from `pump` on the Claude SDK run | `manager.ts:1955`, `grep -n "this.handleMessage(" manager.ts` | The follow-up rule is Claude only by construction |
| Partial messages are on | `manager.ts:1871` (`includePartialMessages: true`) | A turn's first top-level frame can be a `stream_event` |
| A `result` while `idle` is dropped: `if (!canTransition(live.summary.status, kind)) return` | `manager.ts:2052-2056` | The follow-up turn today sets neither `working`, `turns`, unread nor Needs me |
| After Stop, `staleResults` counts the interrupted turn's leftover `result`s | `manager.ts:742`, `manager.ts:2039-2044` | Leftover frames of a stopped turn must not start a follow-up (B2.3) |
| The follow-up turn after a background task ends is an inference, not observed | `docs/SDK-FACTS.md:594` (Caveat 1) | Probe P-A (B5) must confirm before 98a lands |
| Quit asks only for `working`/`waiting` sessions; the dialog list is `busySessions()` | `src/main/overview/quitGuard.ts:4-6`, `src/main/overview/runtime.ts:69` | `busySessions` adds idle + running tasks (P6) |
| `quitAll` interrupts only `isBusy` sessions, then closes every run | `manager.ts:1152-1180`, `isBusy` at `manager.ts:339` | An idle session with tasks is not interrupted, its run is closed (tasks end); it stays `idle`. `quitAll` is unchanged |
| The Quit dialog row badge is `s.status === 'waiting' ? '🟠' : '🟢'`; the paragraph says "They stay in your list as interrupted…" | `src/renderer/src/overview/QuitDialog.tsx:31,35` | Idle rows are already 🟢; paragraph and suffix change (P7) |
| Keep-awake holds only running tasks with `subagentType` | `src/main/keepAwake/hold.ts:39`, decisions 348, 355 | Not touched (P8) |
| Renderer components are tested with `renderToStaticMarkup` | `tests/tasksPaneView.test.ts:2` | `QuitDialog` gets a stateless view to render in a test |

## Behaviour

### B1. The count (98a, `src/main/sessions/manager.ts`)

1. `SessionSummary.runningTasks?: number` (B4). Main sets it on the live summary of a Claude session; absent means 0.
2. `private syncRunningTasks(live: LiveSession): void` computes `n = live.tasks.list().filter((t) => t.state === 'running').length`. Every task
   type counts: subagents, background shells, monitors, workflows (P2). If `n !== (live.summary.runningTasks ?? 0)`, it sets
   `live.summary.runningTasks = n` and calls `this.publish(live)`; otherwise nothing.
3. Called right after `this.scheduleTasks(live)` in `handleMessage` (only when `live.tasks.apply(message)` returned true) and at the end of
   `endTasks`. No other call site; no timer.
4. Nothing else reads it in main except `busySessions` (B3). `isBusy`, `markDone`, `stop`, profile and account delete are unchanged (P9).

### B2. The follow-up turn (98a, `src/shared/sessionState.ts`, `manager.ts`)

1. New `SessionEvent` `'turn_started'`, table row `turn_started: { idle: 'working' }` (P10: from `idle` only; `error`, `done`,
   `interrupted`, `waiting`, `working` have no entry, so `canTransition` is false).
2. In `handleMessage`, before the `translate` loop: if `isFollowUpFrame(message)` and `live.summary.status === 'idle'` and
   `live.run !== null` and `live.staleResults === 0`, then `this.apply(live, 'turn_started')` and `this.publish(live)`.
   `unread`, `needsMeSince` and `endedAt` are not touched at the start.
3. `isFollowUpFrame(message)` (module function in `manager.ts`): true only when `message.type` is `'assistant'` or `'stream_event'` and its
   `parent_tool_use_id` is `null` or absent. A `system`, `user`, `result` or any frame with a `parent_tool_use_id` is false. The probe (B5)
   may narrow this; it may not widen it without a question to waldo.
4. The turn's `result` then goes through `onTurnResult` unchanged: success → `idle`, `turns += 1`, `unread = true`, `needsMeSince = now`,
   a `Finished` notification (when enabled and not viewed); failure → `error`, `needsMeSince = null`. Stop during the turn works as for any
   `working` session (`stop`, `manager.ts:733`).
5. A bare `result` while `idle` (Caveat 1's `#017`) stays dropped by the existing `canTransition` check.

### B3. Quit (98a, `src/main/overview/quitGuard.ts`)

1. `busySessions(summaries)` returns `s.status === 'working' || s.status === 'waiting' || (s.status === 'idle' && (s.runningTasks ?? 0) > 0)`,
   in input order. `shouldPreventQuit` follows it. The payload `app:quit-requested.workingSessions` keeps its name.

### B4. The badge and the tooltip (98b, `src/renderer/src/overview/sessionTree.ts`)

1. `statusBadge(status, unread = false, runningTasks = 0)`: `status === 'idle' && runningTasks > 0` → `'🟢'` (before the 🔵 rule, P3, P5);
   otherwise as today. Only `idle` is overridden: `error` stays 🔴, `waiting` 🟠.
2. `runningTasksSuffix(s: Pick<SessionSummary, 'status' | 'runningTasks'>): string`: `''` unless `s.status === 'idle'` and
   `n = s.runningTasks ?? 0` is > 0; then `` ` · 1 task running` `` for 1 and `` ` · ${n} tasks running` `` otherwise (P4, P11).
   The separator is ` · ` (space, U+00B7, space).
3. `statusTitle(s)` takes `Pick<SessionSummary, 'status' | 'unread' | 'runningTasks'>` and returns today's text plus the suffix:
   `idle · 1 task running`, `idle (unread) · 2 tasks running`, `working` (no suffix).
4. All 7 `statusBadge` call sites pass `s.runningTasks` (SessionView: `summary.runningTasks`) as the third argument.
5. Needs me is unchanged: an idle unread session with running tasks is still listed (`needsMe` reads `status` and `unread` only), with a 🟢
   badge (P3).

### B5. Probe P-A (98a, `scripts/probe-followup-turn.ts`; waldo runs it before 98a lands)

1. Usage: `node_modules/.bin/rolldown scripts/probe-followup-turn.ts --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/followup-turn.mjs`, then `node out/probe/followup-turn.mjs <configDir> <work> [model]` from the repo root, model default `haiku`. Same guards as
   `scripts/probe-panel-tasks.ts`: `refuseInSession()` and `refuseReal()` from `scripts/probe-panel-common.ts`, env from `buildSessionEnv`.
2. One `query()` with `includePartialMessages: true` and the prompt: `Start one background subagent (Agent tool, run_in_background) that runs
   the Bash command "sleep 20" and then replies "done". Do not wait for it. Reply "started" and end your turn.` It reads messages until the
   second top-level `result` or 120 s, then closes.
3. It prints one line per frame: index, `type`, `subtype`, `parent_tool_use_id` (`null` or `set`), for `assistant` the content block types,
   for `stream_event` the `event.type`, for `result` `is_error`. Never `prompt` or text content.
4. It ends with the answer to three questions, one line each: (a) after the first `result`, the first frame with
   `parent_tool_use_id` null that is `assistant` or `stream_event`, by index; (b) whether any such frame arrives between the first `result` and
   the `task_notification` of the subagent; (c) whether a second `result` follows. The coder records waldo's output under "P-A slice 98" in
   `docs/SDK-FACTS.md`.
5. Stop condition: if (a) is missing, (b) is yes, or (c) is no, B2 is wrong. The coder stops, does not land, and reports the output to the
   session; the rule goes back to waldo.

### B6. Quit dialog (98b, `src/renderer/src/overview/QuitDialog.tsx`)

1. Extract `export function QuitDialogView(props: { sessions: SessionSummary[]; quitting: boolean; onCancel(): void; onConfirm(): void }): React.JSX.Element`
   holding today's markup; `QuitDialog` keeps the state and renders it.
2. The paragraph becomes exactly: `Quitting interrupts these sessions and stops their running tasks. They resume when you send a message.` (P7).
   The heading is unchanged.
3. Each row shows, after `.qd-title`, a `<span className="nm-sub">` with `runningTasksSuffix(s)` when it is not empty (so only `idle` rows).
   The badge stays `s.status === 'waiting' ? '🟠' : '🟢'`.

## Interfaces

```ts
// src/shared/contracts.ts (add-only), in SessionSummary
  /** Slice 98: tasks of this session in state 'running' (every type). In memory only; absent = 0. Claude sessions only. */
  runningTasks?: number

// src/shared/sessionState.ts
export type SessionEvent = /* existing */ | 'turn_started' // slice 98: the SDK's own follow-up turn
// TABLE: turn_started: { idle: 'working' }

// src/main/sessions/manager.ts
function isFollowUpFrame(message: unknown): boolean
private syncRunningTasks(live: LiveSession): void

// src/main/overview/quitGuard.ts (signature unchanged)
export function busySessions(summaries: readonly SessionSummary[]): SessionSummary[]

// src/renderer/src/overview/sessionTree.ts
export function statusBadge(status: SessionStatus, unread?: boolean, runningTasks?: number): string
export function runningTasksSuffix(s: Pick<SessionSummary, 'status' | 'runningTasks'>): string
export function statusTitle(s: Pick<SessionSummary, 'status' | 'unread' | 'runningTasks'>): string

// src/renderer/src/overview/QuitDialog.tsx
export function QuitDialogView(props: { sessions: SessionSummary[]; quitting: boolean; onCancel(): void; onConfirm(): void }): React.JSX.Element
```

## Decisions

Followed: 20 (Needs me = waiting or idle unread), 22 (quit asks for busy sessions), 141 (task end through the background list), 348 and 355
(keep-awake, unchanged).

Asked of waldo on 2026-11-24, released as decisions 1149-1160 (P1 = 1149 ... P12 = 1160):

- **P1** Display only: the status stays `idle`; an add-only `runningTasks` count on the summary drives the badge. Send, Done, Stop and Needs me keep today's meaning.
- **P2** Every running task counts (subagents, background shells, monitors, workflows), not only subagents.
- **P3** 🟢 wins over 🔵 while a task runs; the session stays in Needs me when its main turn is unread.
- **P4** The tooltip appends ` · N task(s) running` to today's text (`idle (unread) · 2 tasks running`).
- **P5** The 🟢 override applies to `idle` only; `error` keeps 🔴.
- **P6** The Quit dialog lists an idle session with running tasks.
- **P7** Quit dialog: row suffix ` · N task(s) running` and the paragraph `Quitting interrupts these sessions and stops their running tasks. They resume when you send a message.`
- **P8** Keep-awake stays as decided in 348/355 (subagents only).
- **P9** Done on an idle session with running tasks is unchanged (it ends the process and the tasks).
- **P10** The SDK's follow-up turn is fixed in this slice: top-level assistant output while `idle` moves the session to `working`; from `idle` only. waldo runs probe P-A before 98a lands.
- **P11** The tooltip suffix appears on `idle` only, like the badge.
- **P12** Cut: 98a main, then 98b renderer.

## Tests (Red first)

98a:

- `tests/sessionState.test.ts`: `transition('idle', 'turn_started')` → `'working'`; `canTransition(s, 'turn_started')` is false for `working`, `waiting`, `error`, `interrupted`, `done`.
- `tests/sessionsRunningTasks.test.ts`: harness (`createHarness`), send, fake run emits `system/task_started` (subagent) then `result` success → the last emitted summary has `status: 'idle'`, `runningTasks: 1`.
- `tests/sessionsRunningTasks.test.ts`: same, plus a `local_bash` `task_started` with no `subagentType` → `runningTasks: 2` (P2).
- `tests/sessionsRunningTasks.test.ts`: after `runningTasks: 1`, the fake emits `task_notification` status completed → a summary with `runningTasks: 0` is emitted; count of `status` chat events unchanged.
- `tests/sessionsRunningTasks.test.ts`: a `task_progress` for the running task (count unchanged) → no extra `session:summary` emit.
- `tests/sessionsRunningTasks.test.ts`: the run's message stream ends while a task runs → `endTasks` → summary with `runningTasks: 0`.
- `tests/sessionsFollowupTurn.test.ts`: idle after a turn with a running background task; fake emits a top-level `stream_event` → status `working`; then `result` success → `idle`, `unread: true`, `needsMeSince` set, `turns` + 1.
- `tests/sessionsFollowupTurn.test.ts`: idle; fake emits an `assistant` frame with `parent_tool_use_id` set → status stays `idle`.
- `tests/sessionsFollowupTurn.test.ts`: idle; fake emits `system/task_notification` and a bare `result` → status stays `idle`, `turns` unchanged.
- `tests/sessionsFollowupTurn.test.ts`: `stop()` during a turn (so `staleResults` = 1), then a top-level `assistant` frame of the stopped turn → status stays `idle`.
- `tests/sessionsFollowupTurn.test.ts`: status `error` after a failed turn; a top-level `assistant` frame → status stays `error` (P10).
- `tests/overviewQuitGuard.test.ts`: `busySessions` of `[idle runningTasks 1, idle runningTasks 0, idle no field, working]` → the first and the last; `shouldPreventQuit([idle runningTasks 2])` → true.

98b:

- `tests/overviewTree.test.ts`: the existing badge line still passes; `statusBadge('idle', true, 1)` → `'🟢'`; `statusBadge('idle', true, 0)` → `'🔵'`; `statusBadge('error', false, 3)` → `'🔴'`; `statusBadge('waiting', false, 1)` → `'🟠'`.
- `tests/runningBadge.test.ts`: `runningTasksSuffix({status:'idle', runningTasks:1})` → `' · 1 task running'`; `runningTasks:3` → `' · 3 tasks running'`; `status:'working', runningTasks:2` → `''`; no field → `''`.
- `tests/runningBadge.test.ts`: `statusTitle({status:'idle', unread:true, runningTasks:2})` → `'idle (unread) · 2 tasks running'`; `{status:'working', unread:false, runningTasks:2}` → `'working'`.
- `tests/runningBadge.test.ts`: `renderToStaticMarkup(<NestedRows …>)` (`active=[one idle session, runningTasks: 1]`, `activeId={null}`, no-op handlers; the component is hook-free, `NestedRows.tsx:15-18`) contains `🟢` and `title="idle · 1 task running"`.
- `tests/quitDialogTasks.test.ts`: `renderToStaticMarkup(<QuitDialogView sessions={[idle runningTasks 2, working]} …/>)` contains the new paragraph exactly, contains ` · 2 tasks running` once, and no longer contains `stay in your list as interrupted`.

**Mutation (98a):** in `syncRunningTasks`, change the filter to `t.state === 'running' && t.subagentType !== null` → the `local_bash` test of `sessionsRunningTasks.test.ts` (expects 2) fails.
**Mutation (98b):** in `statusBadge`, swap the order so the 🔵 rule runs first → `statusBadge('idle', true, 1)` in `overviewTree.test.ts` fails.

## Smoke

Fake SDK only, scratch home, `Test-*` profile:

```
CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh
```

98a: the smoke must start and stop cleanly (the count is covered by the tests; the dev fake emits no background task). 98b: with the dev fake
(`npm run dev` with `CLAUNES_HOME` set on the same command to a scratch dir), open a `Test-*` session and check the rows still show ⚪/🔵 as
before. A visual 🟢 check needs a real background task: that is M1.

### Manual steps for waldo

- **M1 (before 98a lands, blocking):** run probe P-A from a normal Terminal (not a Claunes tab) on a scratch config dir of a logged-in `Test-*` account:
  `node_modules/.bin/rolldown scripts/probe-followup-turn.ts --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/followup-turn.mjs`, then `node out/probe/followup-turn.mjs <scratch configDir> <scratch work dir>`. Give the output to the coder; it goes into `docs/SDK-FACTS.md`.
- **M2 (after 98b, not blocking):** in the installed build, ask a session to start a background subagent and end its turn: the row turns 🟢 with
  tooltip `idle · 1 task running`; when the subagent ends, the follow-up turn shows 🟢 `working`, then 🔵 and a Finished notification.

## Files

98a owns `scripts/probe-followup-turn.ts`, `tests/sessionsRunningTasks.test.ts`, `tests/sessionsFollowupTurn.test.ts`. One-concern edits:
`contracts.ts` (one field), `sessionState.ts` (one event, one row), `manager.ts` (`syncRunningTasks`, `isFollowUpFrame`, two calls in
`handleMessage`, one in `endTasks`), `quitGuard.ts` (`busySessions`), `tests/sessionState.test.ts`, `tests/overviewQuitGuard.test.ts`,
`docs/SDK-FACTS.md` (P-A output).

98b owns `tests/runningBadge.test.ts`, `tests/quitDialogTasks.test.ts`. One-concern edits: `sessionTree.ts` (badge, suffix, title),
`QuitDialog.tsx` (view, paragraph, suffix), the 7 `statusBadge` call sites (third argument), `tests/overviewTree.test.ts`.

## Done when

All tests green (`npm test`, `npm run typecheck`), smoke clean, M1 output recorded in `SDK-FACTS.md` and not hitting the B5.5 stop condition
(98a), `STATUS.md` rows `done`, README row `done`, `claunes-reviewer` returns LAND for each part, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
