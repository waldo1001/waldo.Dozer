---
slice: 101
title: Running tasks in the session list
depends: 98
owns.101: tests/sessionsListRunningTasks.test.ts
edits.101: src/main/sessions/manager.ts
---

# Slice 101: Running tasks in the session list

`queued`. Depends on: 98 (done, released in 0.13.1). Decisions: 1149, 1153, 1154 (slice 98); 1172-1173 (P1-P2 below). Owns:
`tests/sessionsListRunningTasks.test.ts`. One part; may run beside 100b.

## Goal

A bug fix for slice 98. In 0.13.1 an `idle` session with a running subagent still shows ⚪ in the Spaces sidebar, and the Quit dialog does
not list it, because both read `SessionManager.list()`, which returns the stored rows without the in-memory `runningTasks`. Afterwards
`list()` carries the open session's `runningTasks`, so the sidebar shows 🟢 with `idle · N task(s) running` and the Quit dialog lists the
session. Out of scope: every other field of the summary (P1), the renderer (unchanged), persisting `runningTasks`.

## Verified against the code (2026-11-24, 06bd393)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| waldo's 0.13.1 shows "Start Session Approval Card Explanation" ⚪ while `read_session` reports `Status: idle`, `Subagents running: 1` | screenshot 2026-11-24; `defaults read "/Applications/Claunes Agents.app/Contents/Info.plist" CFBundleShortVersionString` = 0.13.1 | The bug is in the released build |
| `SessionManager.list()` returns `this.deps.repository.list()` | `src/main/sessions/manager.ts:397-399` | The one place to fix |
| `upsert` writes named columns; `runningTasks` is not one | `src/main/db/repositories.ts:123` | Stored rows never have it (slice 98 by design) |
| The live summary holds the count: `syncRunningTasks` sets `live.summary.runningTasks` | `manager.ts:2411-2414` | Source of the overlay |
| The Spaces sidebar re-reads `api.sessions.spaces()` 400 ms after every `session:summary`, ignoring the payload | `src/renderer/src/spaces/useSpaces.ts:25-33,53` | The event's count never reaches the sidebar |
| `spaces()` → `spacesService().list()` → `buildSpaces(deps.sessions.list(), …)`; `deps.sessions` is the manager | `src/main/ipc/sessions.ts:78`, `src/main/spaces/service.ts:8,35` | Fixing `list()` fixes the sidebar. **Wrong (hotfix 2026-11-25):** the app's `spacesService()` (`src/main/spaces/instance.ts`) passed `sessionsRepo`, not the manager, so the sidebar stayed ⚪ in 0.14.0; it now reads `sessionManager().list()`, guarded by `tests/spacesInstanceRunningTasks.test.ts` |
| `buildSpaces` keeps the summary objects in `Space.active` (filter and sort only) | `src/main/spaces/buildSpaces.ts:124-140` | The overlaid field reaches `NestedRows` |
| The quit guard lists from `manager.list()` | `src/main/overview/runtime.ts:66` | Fixing `list()` fixes the Quit dialog (decision 1154) |
| Tabs, Needs me, quick switcher, header, Chats and Scheduled read the Overview store, which upserts the event payloads | `src/renderer/src/overview/OverviewProvider.tsx:104-106`; `ChatsSection.tsx:23`, `ScheduledSection.tsx:90` (`useOverview`) | Not affected; no renderer change |
| Other callers of `list()`: terminal, profile/account busy, files, brain, `sessions.list` IPC, dock badge | `grep -rn "manager.list()\|sessionManager().list()\|deps.sessions.list()" src/main` | They see one more optional field; none reads it |
| Test helpers exist for task frames | `tests/sessionsRunningTasks.test.ts:17-18` (`subagent`, `shell`) | Copy the pattern |

## Behaviour

1. `SessionManager.list()` (`manager.ts`) returns `this.deps.repository.list().map(...)`: for a row whose id is in `this.sessions` and whose
   live `summary.runningTasks` is not `undefined`, a copy `{ ...row, runningTasks: live.summary.runningTasks }`; every other row as returned
   (P1). It never writes the repository and never mutates the row object it got.
2. A session that is not open (not in `this.sessions`) is unchanged: no process, no running tasks.
3. Nothing else changes: `publish`, `syncRunningTasks`, the renderer, `busySessions`.

## Interfaces

No signature changes. `list(): SessionSummary[]` keeps its type.

## Decisions

Followed: 1149 (display only, in-memory count), 1153 (badge on idle), 1154 (Quit dialog lists idle + running tasks).

Asked of waldo on 2026-11-24, released as decisions 1172 (P1) and 1173 (P2):

- **P1** Only `runningTasks` is copied from the open session onto its stored row; no other live field.
- **P2** Slice 101 may run beside 100b (no shared file).

## Tests (Red first)

All in `tests/sessionsListRunningTasks.test.ts`, with `createHarness` and the fake SDK, task frames as in `tests/sessionsRunningTasks.test.ts:17-18`:

- send, fake emits a `subagent` `task_started` then `result` success → `manager.list().find(s => s.id === id)` has `status: 'idle'`, `runningTasks: 1`.
- same with a `shell` task added → `runningTasks: 2`.
- the task's `task_notification` completed → `list()` row has `runningTasks: 0`.
- a session with no task frames → its `list()` row has no `runningTasks` key (`'runningTasks' in row` is false).
- after `list()`, the repository's own `list()` row for that id still has no `runningTasks` (no write, no mutation).
- `createSpacesService({ sessions: manager, ... })` built as `tests/spacesDb.test.ts:154` does (`makeProjectsRepo` on an in-memory db, that file's `classify`, the harness profile), with the session's `projectPath` a folder outside the temp roots (temp folders are not spaces) → `.list()` gives the session's space with `active[0].runningTasks === 1`.
- `busySessions(manager.list())` (from `src/main/overview/quitGuard.ts`) contains the idle session with a running subagent.

**Mutation:** make `list()` return `this.deps.repository.list()` again → the first test (`runningTasks: 1`) fails.

## Smoke

`CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh` on a build copy: starts and stops cleanly. The dev fake emits no background task, so the
visible 🟢 is M1.

### Manual steps for waldo

- **M1 (after release, not blocking):** in the installed build, a session that started a background subagent and ended its turn shows 🟢 in
  the Spaces sidebar with tooltip `idle · 1 task running`; Cmd+Q while it runs lists it in the Quit dialog with ` · 1 task running`.

## Files

Owns `tests/sessionsListRunningTasks.test.ts`. One-concern edit: `src/main/sessions/manager.ts` (`list()` only).

## Done when

Tests green (`npm test`, `npm run typecheck`, `npm run build`), smoke clean, `STATUS.md` row `done`, README row `done`, `claunes-reviewer`
LAND, landed; then release.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
