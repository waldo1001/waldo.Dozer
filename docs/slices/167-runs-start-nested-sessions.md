---
slice: 167
title: Scheduled runs start nested sessions
parts: 167a, 167b
depends: 166
owns.167a: tests/runsNestGate.test.ts, tests/runsNestManager.test.ts, tests/runsNestBusy.test.ts
edits.167a: src/main/sessions/manager.ts, src/main/sessionLinks/server.ts, src/main/nested/notice.ts, src/main/schedules/instance.ts, src/main/spaces/buildSpaces.ts, tests/schedulesGate.test.ts, tests/spacesBuild.test.ts, docs/user/schedules.md, docs/user/linking-sessions.md, CHANGELOG.md
owns.167b: tests/runsNestSection.test.ts
edits.167b: src/renderer/src/schedules/model.ts, src/renderer/src/schedules/ScheduledSection.tsx, src/renderer/src/schedules/schedules.css, src/renderer/src/workspace/layout.ts, tests/workspaceLayout.test.ts, tests/schedulesModel.test.ts
---

# Slice 167: Scheduled runs start nested sessions

`queued`. Released (decisions 1913-1925). Depends on: 166 (it edits `ScheduledSection.tsx`, `docs/user/schedules.md` and `CHANGELOG.md` first; P12). Decisions: 1913-1925, 583, 586, 1001,
1013, 1014 (replaced, P1), 1029, 1031, 1162-1171, 1387 (stands, P5). Owns: the three test files of 167a and the one of 167b.

## Goal

A scheduled run can start nested sessions, for example one per open pull request, each doing its own task. Its children show under the
run in the Scheduled section, never in Spaces or the tab strip. The run waits for them and reports. Afterwards a daily schedule can sweep a
list of items and hand each one to its own session, unattended when the account's **Start and message sessions without asking** is on.

Out of scope: `send_to_session` and `list_sessions` for runs (decision 1387 stands, P5); grandchildren (a run's child still cannot nest,
decision 62 P3); a per-schedule nesting switch (P1); Codex and Copilot runs (runs are Claude only, decision 1001); changing the cap of
project sessions (decision 583 stands for them).

## Verified against the code (2026-12-14, dd7f3f0)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A run gets no `start_session`: `nest = links !== undefined && !chat && !summary.parentSessionId && !scheduled` | `src/main/sessions/manager.ts:2268` | Drop `&& !scheduled` (B1.1) |
| Runs also get no message tools: `message = ... && !scheduled` | `manager.ts:2271` | Unchanged (P5) |
| The Codex/Copilot gate has the same rule | `manager.ts:3176` | Unchanged: runs are Claude only (decision 1001, slice 88 P9), so a Codex or Copilot session never has `scheduleId` |
| The run's instruction sentence is ` This is a scheduled run: call report_run before you finish.` | `src/main/sessionLinks/server.ts:26` | Replaced for a run that has `nest` (B1.2) |
| `startNested` refuses a chat or a session with a parent; a run has no parent | `manager.ts:1675` | A run passes; its children still cannot nest |
| The cap counts open (not Done) children: `openChildren` filters `status !== 'done'`, cap `NESTED_MAX_OPEN = 5` | `manager.ts:1659-1664`, `manager.ts:1680`, `manager.ts:1730`, `src/shared/nestedSessions.ts:3` | For a run, count working or waiting children only (B2) |
| The card is skipped by a session grant (`nestGrants`) or the account's `nestWithoutAsking`; else `broker.ask` with the tool call's signal | `manager.ts:1694-1728` | Unchanged; a run with the switch off waits on the card like any run permission (slice 88 B6.4, P1) |
| The tool call's cap is 660 s (`SERVER_TIMEOUT_MS`), so an unanswered card is cancelled after 11 minutes and returns `The user did not allow this nested session.` | `server.ts:18-19`, `manager.ts:1728` | Stated in the guide line (B6) |
| Success text says `You get a message when this task ends.` | `manager.ts:1755` | A run gets its own success text (B1.3) |
| A child's end is delivered by `deliverToParent`: queued while the parent is busy, sent as a new turn when idle, an info line otherwise | `manager.ts:2054-2079`, `settleNotices` `manager.ts:2134-2143` | A run always gets the info line (B3) |
| `renderNotSent(title, outcome, status, started, provider)` builds `Nested session "<t>" <outcome>. Not sent to <provider>: this session is <word>.` | `src/main/nested/notice.ts:51-54` | New `renderRunNotSent` beside it (B3) |
| The child's turn the parent started has `live.notifyParent === true` until `publish` sees a non-busy status | `manager.ts:292`, `manager.ts:2602`, `manager.ts:3520-3524` | `onTurnResult` can tell the parent-started turn before `publish` (B4) |
| A run's first turn: `quiet` closes it when it succeeded and reported `news: false`; else success sets `unread` and `needsMeSince` | `manager.ts:2516-2534` | Quiet also needs no busy child (B5.1); a run child's quiet finish (B4) |
| The finished banner needs `next.unread`; the error banner does not | `src/main/overview/notifications.ts:61-66` | Clearing `unread` drops the finished banner only (B4, P7) |
| `markDone` applies `mark_done` (throws while working or waiting), closes the run, publishes | `manager.ts:849-861` | Cascade to the run's idle children (B5.2) |
| The scheduler skips a slot while `deps.isBusy(previous run id)`; `isBusy` reads only that session | `src/main/schedules/scheduler.ts:105-117`, `scheduler.ts:183`, `src/main/schedules/instance.ts:190`, `instance.ts:208` | `isBusy` also checks the run's children (B5.3) |
| `sessionsRepo.list()` lists every non-trashed session summary | `src/main/db/repositories.ts:202`, `src/main/db/index.ts:466` | Used by B5.3 |
| `buildSpaces` skips a run (`if (s.scheduleId) continue`) but not its children | `src/main/spaces/buildSpaces.ts:76` | Also skip a child of a run (B6.1) |
| `isTab(summary)` excludes runs only; `tabsOf` and `routeTarget` are its only callers | `src/renderer/src/workspace/layout.ts:37-46`, `layout.ts:257-266`; `grep -rn "isTab" src/renderer/src` | Second parameter `runIds` (B7.4) |
| The Scheduled section lists `openRuns` (`status !== 'done'`) and, expanded, `doneRuns` | `src/renderer/src/schedules/model.ts:26-35`, `ScheduledSection.tsx:88-117` | Children rows, dimmed closed runs (B7) |
| `canMarkDone` / `DONE_FROM` = idle, error, interrupted | `src/renderer/src/schedules/doneChecks.ts:4-9` | Same rule for a child's check (B7.3) |
| The `gate` test asserts a run has no `NEST_TOOL` | `tests/schedulesGate.test.ts:73-86` | Flipped by 167a |
| The fake SDK calls `start_session` on `nest <title>\|<prompt>`, `wait_for_session` on `wait link <link>`, `report_run` on `report news\|<s>` / `report quiet` | `src/main/sessions/devFakeSdk.ts:5-7`, `devFakeSdk.ts:505-506`, slice 88 B10 | Smoke without a new trigger |
| Slice 166 (released, `todo`) edits `ScheduledSection.tsx`, `schedules.css`, `docs/user/schedules.md`, `CHANGELOG.md` | `docs/slices/166-scheduled-by-space.md:1-7` | 167a depends on 166 (P12) |

No SDK or CLI behaviour beyond `docs/SDK-FACTS.md` is needed: this slice only changes which in-process tools a run gets and how the manager
treats a run's children. No probe.

## Behaviour

A **run** is a session with `scheduleId`. A **run child** is a session whose `parentSessionId` is a run. `isRunChild(summary)` (private, in
`manager.ts`): `summary.parentSessionId` is set and the parent's summary (`this.sessions.get(id)?.summary ?? this.deps.repository.get(id)`)
has `scheduleId`. **Busy** = status `working` or `waiting`.

### B1. The tool (167a)

1. `manager.ts:2268`: `const nest = links !== undefined && !chat && !summary.parentSessionId` (the `&& !scheduled` goes). A run's
   `allowedTools` becomes `[...LINK_TOOLS, NEST_TOOL, UPDATE_SCHEDULE_TOOL, REPORT_RUN_TOOL]`. `message` is unchanged (P5).
2. `linkInstructions` (`server.ts:24-31`): when `opts.schedule?.report` and `opts.nest` are both true, the report sentence is exactly
   ` This is a scheduled run: wait for your nested sessions with wait_for_session, then call report_run before you finish.`; with `report` and
   no `nest` it stays ` This is a scheduled run: call report_run before you finish.` (P10).
3. `startNested` success for a run parent (`parent.summary.scheduleId` set), exactly:
   `Started nested session "<title>": claunes://session/<id>. Wait for it with wait_for_session before report_run.` Other parents keep the text
   of `manager.ts:1755` (P10).
4. The card and its skips are unchanged (P1): a session grant or the account's `nestWithoutAsking` skips it with the resolved line; otherwise
   the card waits, the run shows `waiting` in Needs me with sound, and the 660 s tool timeout cancels it.
5. The child is made as today (decision 586): the run's profile, account, folder, model and permission mode. It gets no `start_session`
   (it has a parent), it does get `send_to_session`, `list_sessions` and `schedule_prompt` as any nested child (decisions 1387, slice 88 P18).

### B2. The cap for a run (167a, P2)

1. New private `busyChildren(parentId): SessionSummary[]` = `openChildren(parentId)` filtered to busy.
2. In `startNested`, both cap checks (`manager.ts:1680` and `manager.ts:1730`) use, for a run parent,
   `this.busyChildren(parentId).length >= NESTED_MAX_OPEN` with the refusal text exactly
   `This run already has 5 nested sessions working. Wait for one with wait_for_session, then start the next.` (P10).
   For any other parent the check and text are unchanged.

### B3. Notices to a run (167a, P6)

1. `notice.ts`: `export function renderRunNotSent(childTitle: string, outcome: string): string` returns exactly
   `Nested session "<childTitle>" <outcome>. Not sent to Claude: this is a scheduled run.`
2. `deliverToParent`: after the target is resolved and `outcome` computed, when `parent.summary.scheduleId` is set:
   `this.notice(parent, 'info', renderRunNotSent(child.summary.title, outcome))` and return. Never `pendingNotices`, never `sendNotice`,
   whatever the run's status. A run therefore never takes a turn for a child.

### B4. A run child's finish (167a, P3, P7, P8)

In `onTurnResult`, in the branch `else if (event.success)` (`manager.ts:2530`): when `live.notifyParent === true` and `isRunChild(live.summary)`
and the parent run's status is not `done`, set `unread = false` and `needsMeSince = null` instead of `true` / now. Effects:
- no unread, no Needs me, no finished banner (`notifications.ts:62` needs `unread`);
- a failed turn is untouched: the silent error banner stays (P7);
- a `waiting` child still notifies (that path is not `onTurnResult`);
- a child of a run that is already `done` finishes as today: unread, Needs me, banner (P8);
- a later turn you send in the child is untouched (`notifyParent` is false then).

### B5. Closing and the scheduler (167a)

1. Quiet close (`manager.ts:2522`): `quiet` additionally requires `this.busyChildren(live.summary.id).length === 0`. A run that reported
   `news: false` with a busy child goes the `event.success` way: idle, unread, Needs me, finished banner (body `Finished`, `runSummary` is null) (P4).
2. Cascade (P3): new private `closeRunChildren(runId)`. For every `openChildren(runId)` whose status is `idle`, `error` or `interrupted`, call
   `this.markDone(child.id)`; a throw is logged `warn` (`'sessions'`, `'closing a nested session of a run failed'`, `{ sessionId }`) and the loop goes
   on. Called at the end of `markDone(id)` when the summary has `scheduleId`, and right after the quiet close in `onTurnResult`. A busy child is
   left open.
3. Busy check (P9): new export in `instance.ts`:
   `export function runIsBusy(run: SessionSummary | undefined, sessions: readonly SessionSummary[]): boolean` = `busy(run) || (run !== undefined && sessions.some((s) => s.parentSessionId === run.id && busy(s)))`,
   and `instance.ts:208` becomes `isBusy: (sessionId) => runIsBusy(summaryOf(sessionId), sessionsRepo.list())`. This covers both the slot skip (`Previous run still busy`) and Run now (`The previous run is still busy.`); no text changes.

### B6. Spaces (167a)

1. `buildSpaces`: before the loop at `buildSpaces.ts:74`, `const runIds = new Set(sessions.filter((s) => s.scheduleId).map((s) => s.id))`; in
   the loop, after the `scheduleId` skip: `if (s.parentSessionId && runIds.has(s.parentSessionId)) continue`. A run child is in no space, not in
   active, not in history.

### B7. The Scheduled section (167b, P3 sidebar, P11)

1. `model.ts`: `ScheduledEntry` gains `children: ReadonlyMap<string, SessionSummary[]>` (run id to its non-Done children, `startedAt` ascending,
   then `id`). `openRuns` becomes: runs with `status !== 'done'`, plus runs with `status === 'done'` that have at least one non-Done child; the
   sort stays newest `startedAt` first. Those runs are not in `doneRuns` and not in `doneCount`. `openRunCount` counts `openRuns` (children not
   counted).
2. `ScheduledSection.tsx`: after each run row, its children, each a `sch-run-row` with a button of class `sp-session sch-run child` holding
   `<span className="sp-child-mark" aria-hidden>↳</span>`, the status badge (`statusBadge(s.status, s.unread, s.runningTasks)`) and the title
   (`unread` class when unread); click calls `onSelectRun(child.id)`, right click `onRunMenu`. A run row whose run is `done` gets the extra class
   `done-parent` (opacity 0.6 in `schedules.css`, as `nested.css` does) and its click calls `onSelectDone(run.id)`.
3. Each child row has its own check button, as a run row: enabled when `canMarkDone(child.status)` and the schedule is not busy, tooltip and
   aria-label `Mark done`, `NOT_DONE_REASON` or `BUSY_LABEL`, click `onMarkDone(schedule.id, child.id)`. The schedule's
   `Mark N finished runs done` still counts runs only (`finishedRunIds(openRuns)`, a dimmed Done run is not finished).
4. `layout.ts`: `isTab(summary, runIds: ReadonlySet<string> = new Set())` also requires `!(summary.parentSessionId && runIds.has(summary.parentSessionId))`.
   `tabsOf` and `routeTarget` build `runIds` from their `summaries` (ids with `scheduleId`) and pass it. A run child therefore opens full width
   (`single`), as a run does.

## Interfaces

```ts
// src/main/nested/notice.ts (167a)
export function renderRunNotSent(childTitle: string, outcome: string): string

// src/main/schedules/instance.ts (167a)
export function runIsBusy(run: SessionSummary | undefined, sessions: readonly SessionSummary[]): boolean

// src/main/sessions/manager.ts (167a), private
private isRunChild(summary: SessionSummary): boolean
private busyChildren(parentId: SessionId): SessionSummary[]
private closeRunChildren(runId: SessionId): void

// src/renderer/src/schedules/model.ts (167b)
export interface ScheduledEntry {
  // ...as today, plus
  children: ReadonlyMap<string, SessionSummary[]>
}

// src/renderer/src/workspace/layout.ts (167b)
export function isTab(summary: SessionSummary, runIds?: ReadonlySet<string>): boolean
```

No change to `src/shared/contracts.ts`, IPC, the database or the preload.

## Decisions

Followed: 583 (cap 5 for project sessions), 586 (child mode), 1001 (runs are Claude only), 1013 (run modes), 1029 and 1031 (done runs under a
schedule), 1162-1171 (grant and account switch), 1387 (no message tools in runs).

Asked of waldo on 2026-12-14, released as decisions 1913-1925 (P1 = 1913 ... P13 = 1925):

- **P1** Approval of a run's `start_session`: decision 1014 ("Runs get no `start_session`") is replaced. Runs get the tool; the account switch
  "Start and message sessions without asking" or a session grant skips the card, otherwise the card waits in Needs me. No per-schedule switch.
- **P2** Cap for a run: at most 5 children working or waiting at once; finished children do not count; no total. Project sessions keep 5 open.
- **P3** Sidebar: a run's children show under it in the Scheduled section, indented with `↳`; never in Spaces or the tab strip.
- **P4** Run end: the run is told to wait for its children with `wait_for_session` before `report_run`; a run with a busy child never closes quietly.
- **P5** Messages: runs still get no `send_to_session` or `list_sessions`; decision 1387 stands.
- **P6** Notices: a run never gets a child's notice as a turn; each becomes the info line `Nested session "<title>" <outcome>. Not sent to Claude: this is a scheduled run.`
- **P7** A run child whose parent-started turn finishes is quiet (no unread, Needs me or finished banner); a failed one keeps its error banner; a waiting one notifies.
- **P8** A child of a run that is already closed finishes as any session: unread, Needs me, banner.
- **P9** The slot skip and Run now also count the previous run's busy children.
- **P10** The four strings of B1.2, B1.3, B2.2 and B3.1 as drafted.
- **P11** Closing a run (quiet close, Done, the section's checks) marks its idle, failed and stopped children Done; a busy child stays and keeps the
  closed run listed, dimmed. Each child row has its own Done check.
- **P12** Two parts, 167a main then 167b renderer; 167a depends on 166.
- **P13** Guide and changelog as in the section below, with the Tip.

## Tests (Red first)

167a, fake SDK and temp `CLAUNES_HOME` as in `tests/schedulesManager.test.ts` and `tests/nestedManager.test.ts`:

- `tests/schedulesGate.test.ts` (the test at :73): a run's `allowedTools` equals `[...LINK_TOOLS, NEST_TOOL, UPDATE_SCHEDULE_TOOL, REPORT_RUN_TOOL]` and `linkHandlersOf(...).start` is defined; `MESSAGE_TOOLS` still absent.
- `tests/runsNestGate.test.ts`: `linkInstructions({ nest: true, schedule: { create: false, update: true, report: true } })` contains the B1.2 sentence; with `nest: false` it contains ` This is a scheduled run: call report_run before you finish.`
- `tests/runsNestGate.test.ts`: a run's child (started through the run's `start` handler, account `nestWithoutAsking: true`) has no `NEST_TOOL` and does have `MESSAGE_TOOLS`.
- `tests/runsNestManager.test.ts`: run, account switch on, `start` -> no pending request, a resolved line with `autoAllowed: 'account'`, the B1.3 text, the child has `parentSessionId` = run id and the run's `permissionMode`.
- `tests/runsNestManager.test.ts`: run, switch off, `start` -> one pending request on the run with the B7 reason of slice 62; run status `waiting`.
- `tests/runsNestManager.test.ts`: run with 5 working children -> the 6th gives the B2.2 text; after one child's turn ends (idle, not Done) a 6th starts.
- `tests/runsNestManager.test.ts`: a project session with 5 idle children still gets `This session already has 5 open nested sessions. Ask the user to mark one Done first.`
- `tests/runsNestManager.test.ts`: a run child's first turn ends successfully while the run is working -> child `unread === false`, `needsMeSince === null`; the run's events gain an `info` notice equal to `renderRunNotSent(title, 'finished')`; the run's `pendingNotices` stays empty and after the run's turn ends no new turn starts in the run.
- `tests/runsNestManager.test.ts`: a run child's first turn fails -> the child's notification plan (`planNotification(prev, next, null, all on)`) is `kind: 'error'`.
- `tests/runsNestManager.test.ts`: a child's second turn (sent with `send`) ends -> `unread === true`.
- `tests/runsNestManager.test.ts`: run reports `news: false` with one working child -> the run is `idle`, `unread`, not `done`; with no busy child it is `done`.
- `tests/runsNestManager.test.ts`: `markDone(run)` with one idle, one failed and one working child -> the first two are `done`, the working one is not; a quiet close does the same.
- `tests/runsNestManager.test.ts`: a child of a `done` run finishes -> `unread === true`, `needsMeSince` set.
- `tests/runsNestBusy.test.ts`: `runIsBusy(idle run, [run, working child])` is true; with the child `idle` it is false; `runIsBusy(undefined, [])` is false; a working session whose parent is another run does not count.
- `tests/spacesBuild.test.ts`: a session whose `parentSessionId` is a run is in no space (`active`, history and `historyCount`); a child of a project session still is.

167b, renderer pure functions and the view, as `tests/schedulesModel.test.ts` and `tests/schedulesSection.test.ts` do:

- `tests/schedulesModel.test.ts`: `scheduledOf` puts a run's non-Done children in `children` in `startedAt` order; a Done run with a non-Done child is in `openRuns`, not in `doneRuns` or `doneCount`; `openRunCount` does not count children.
- `tests/runsNestSection.test.ts`: the view renders a child row with `↳`, class `child`, after its run; its check is enabled for `idle` and disabled for `working` with `Only a session that is not working can be marked done`; a Done run row has `done-parent`.
- `tests/workspaceLayout.test.ts`: `tabsOf` leaves out a run child; `routeTarget` for a run child gives `{ kind: 'single' }`; a project session's child is still a tab.

**Mutation (167a):** remove `&& this.busyChildren(live.summary.id).length === 0` from `quiet` -> the test "run reports `news: false` with one working child" fails.
**Mutation (167b):** drop the `runIds` check from `isTab` -> the `tabsOf` run-child test fails.

## Smoke

Fake SDK, scratch home, test copy, as `scripts/smoke.sh` does (`CLAUNES_HOME` and `--user-data-dir` in a new `mktemp -d`, `CLAUNES_TEST_COPY=1`,
set on the launch command itself). A `Test-Nest` profile on a fake account with **Start and message sessions without asking** on, folder a
scratch git repo.

1. In a session of that folder send `schedule Sweep|0 8 * * *|nest Check A|say done` and allow the card.
2. Open the schedule and press **Run now**. Expect, through `scripts/eval-window.mjs`: under `Sweep` a run row and under it a row `↳ Check A`;
   no `Check A` row in Spaces and no tab for it; in the run an info line `Nested session "Check A" finished. Not sent to Claude: this is a scheduled run.`
   and no second user turn; no finished banner for `Check A`.
3. Mark the run Done with its check: `Check A` is Done too and both rows leave the open list.
4. Stop only the test copy's own pid.

Manual steps for waldo: after release, a real run on his own account with the switch on, for example the PR sweep of the Tip.

## User guide and changelog

`docs/user/schedules.md`, Limits: replace `- A scheduled run does not get the tools to message other sessions.` with
`- A scheduled run can start nested sessions, at most 5 working at once, but cannot message other sessions. Turn on **Start and message sessions without asking** on the account, or each start waits for your card.`

`docs/user/schedules.md`, Tips, a new last section:

```
### A daily sweep with one nested session per item

Ask a session in the project to create this schedule:

    Create a schedule called "PR sweep" every day at 7:00. Each run: list the open pull requests with gh pr list. Start one nested session per pull request with the task to check whether it is valid and take the actions it can. Wait for each with wait_for_session, then report news with a one-line summary, or no news when there are no open pull requests.

The nested sessions show under the run in the Scheduled section. One that finishes stays quiet; the run's report sums them up. Marking the run Done also closes its finished nested sessions.
```

`docs/user/linking-sessions.md`, Limits: `- A session can have at most 5 open nested sessions.` becomes
`- A session can have at most 5 open nested sessions, a scheduled run at most 5 working at once.`

`CHANGELOG.md` under `## Unreleased`:
`- New: a scheduled run can start nested sessions, for example one per open pull request. They show under the run in the Scheduled section.`

All of it in 167a.

## Files

- 167a owns `tests/runsNestGate.test.ts`, `tests/runsNestManager.test.ts`, `tests/runsNestBusy.test.ts`; edits `src/main/sessions/manager.ts`
  (the `nest` gate, `startNested` cap and success text, `deliverToParent`, `onTurnResult`, `markDone`, three private helpers),
  `src/main/sessionLinks/server.ts` (`linkInstructions`), `src/main/nested/notice.ts` (one export), `src/main/schedules/instance.ts` (`runIsBusy`, `isBusy`),
  `src/main/spaces/buildSpaces.ts` (one skip), `tests/schedulesGate.test.ts`, `tests/spacesBuild.test.ts`, the two guide pages and `CHANGELOG.md`.
- 167b owns `tests/runsNestSection.test.ts`; edits `src/renderer/src/schedules/{model.ts,ScheduledSection.tsx,schedules.css}`,
  `src/renderer/src/workspace/layout.ts`, `tests/{workspaceLayout,schedulesModel}.test.ts`.
- Shared: one `STATUS.md` row per part.

## Done when

The rules of `docs/slices/README.md`, the `STATUS.md` rows, `npm test`, `npm run typecheck` and the smoke pass, `claunes-reviewer` says LAND,
then land 167a and after it 167b.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
