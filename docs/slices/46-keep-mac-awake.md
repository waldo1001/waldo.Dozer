---
slice: 46
title: Keep the Mac awake
depends: 17c, 27, 37c
owns.46: src/main/keepAwake/**, tests/keepAwake.test.ts
edits.46: src/main/index.ts, src/main/sessions/singleton.ts, src/main/ipc/settings.ts, src/main/appSettings/store.ts, src/main/appSettings/validate.ts, src/renderer/src/shell/SettingsScreen.tsx, src/shared/contracts.ts, tests/appSettings.test.ts, tests/themeRuntime.test.ts, README.md, docs/SDK-FACTS.md, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 46: Keep the Mac awake

`now`, released by waldo 2026-11-06. Depends on: 17c (task rows), 27 (app settings), 37c (last change to `AppSettings`), all done. Decisions: 22, 80, 104; 345-357 (P1-P13 below, in order). Owns: `src/main/keepAwake/**`, `tests/keepAwake.test.ts`. One part, main process plus one Settings card.

## Goal

With one app-wide setting, on by default, the Mac does not go to idle sleep while a session or one of its subagents is working, so the work finishes. Thirty seconds after everything is finished or waiting for waldo, the Mac may sleep again.

Out of scope: keeping the screen on, surviving a closed lid, busy Terminal tab shells, background shell, workflow, MCP and monitor tasks, any time or battery limit, any on-screen indicator of the hold, per-profile or per-account settings.

## Verified against the code (2026-11-06, commit 0237870)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| No sleep prevention exists in the app, and no decision covers it | `grep -rli "powerSaveBlocker\|powerMonitor\|caffeinate" src scripts docs DECISIONS.md` printed nothing | Everything here is new |
| The bundled CLI starts `caffeinate -i -t 300` only from its interactive UI (when `busy`) and its Remote Control bridge | Bundled binary 0.3.318, `getSpawnArgs`; the callers of its `acquire` wrapper. Read from minified code. `pmset -g assertions` showed no `caffeinate` during an active turn | Do not rely on the CLI. The hold is the app's own |
| The CLI waits 30 s before it lets go | Same code: `pendingKillTimeout`, `os=30000` | Precedent for P8 |
| Electron has the API, and `prevent-display-sleep` takes precedence over `prevent-app-suspension` | `node_modules/electron/electron.d.ts:11838-11856` (Electron 45.2.3) | Use `start('prevent-app-suspension')`, `stop(id)`. The assertion macOS shows for it is checked in Smoke S1, not assumed |
| Statuses are `working`, `waiting`, `idle`, `error`, `interrupted`, `done` | `src/shared/contracts.ts:157` | Only `working` holds through status |
| A permission, plan or question card moves `working` to `waiting`; an answer moves it back | `src/shared/sessionState.ts:27-28`; `manager.ts:1349-1354` | P1 needs no new state |
| Every summary reaches main-process listeners | `src/main/sessions/singleton.ts:32,44-47,80-87` (`onSessionSummary`) | Subscribe to it |
| Tasks reach the renderer only: `emit` forwards `session:tasks` to windows, and no main-process listener exists | `singleton.ts:78-88`; `manager.ts:1322` | Add `onSessionTasks`, mirroring `onSessionSummary` |
| `session:tasks` goes out at most every 500 ms per session; the first change goes at once; each message that changes a row schedules it | `manager.ts:1095,1316-1331` | Fine with a 30 s release; the logic takes the latest list per session |
| When a run ends, every running task becomes `ended_with_session` and the list is emitted, in both paths | `manager.ts:1219-1224` (`closeRun`), `manager.ts:1064` (`pump` calls `endTasks`), `manager.ts:1311-1314`; `tasks.ts:95-105` | A subagent never holds beyond its process |
| Marking a session Done closes its run | `manager.ts:450-451` | Covered by the row above |
| `subagent_type` is set only on `local_agent` tasks ("Not set on other tasks"), and may be `main-session` for a backgrounded main session | `sdk.d.ts:3855-3856` | `subagentType !== null` means subagent. Only `TaskView.subagentType` is needed, not `task_type`. A backgrounded main session counts |
| Ambient tasks are filtered out of the list | `src/main/sessions/tasks.ts:90-92` | They never hold, with no extra rule |
| The end of a nested background Bash has not been observed; no such gap is recorded for subagents, whose `task_updated` and `task_notification` were seen | `docs/SDK-FACTS.md:586,595` | Shell tasks do not count anyway (P4) |
| Stale `working` and `waiting` rows become `interrupted` before the manager exists | `singleton.ts:50-54`; `sqliteRepository.ts:28-32` | No seed needed if wiring precedes the first window |
| Boot order: `onSessionSummary` wiring, then `createWindow()` | `src/main/index.ts:157-158` | Start the hold at line 157, so no session can run before it. The `createWindow()` at line 95 is the second-instance path, not boot |
| `will-quit` is the place for final cleanup | `src/main/index.ts:105-108` | Stop the hold there |
| `quitAll` interrupts and publishes during a quit | `manager.ts:677-694`; `overview/quitGuard.ts` | Events after `stop()` must be ignored |
| Settings are loaded with a default per key, saved with unknown keys kept, validated by name, applied in the `update` handler | `appSettings/store.ts:8,25-41`; `appSettings/validate.ts:4-22`; `ipc/settings.ts:17-24` | One line in each |
| `UsageMeterCard` is the pattern for a switch card, rendered at line 86 | `src/renderer/src/shell/SettingsScreen.tsx:18-55,86` | Copy it |
| `dockBadge` filters on `origin === 'claunes'` | `src/main/overview/dockBadge.ts:5` | Same filter |
| Exact settings literals exist in tests | `tests/appSettings.test.ts:14-45,76-78`, `tests/themeRuntime.test.ts:16,28`; `grep -rn "usageMeter: " src tests` shows no others outside `appSettings/store.ts` | Update them |
| Test copies are identified by pid in `smoke.sh`, which prints it | `scripts/smoke.sh:63,91` (`app left running, pid $PID` with `SMOKE_KEEP=1`) | The `pmset` check matches this pid, never the app name, because the real app may hold its own |

## Behaviour

Implemented in `src/main/keepAwake/hold.ts` (class `KeepAwake`, no Electron import) unless named otherwise.

1. **B1 What is running work.** A session is running work when `origin === 'claunes'` and either its latest summary has `status === 'working'`, or its latest task list holds a row with `state === 'running' && subagentType !== null`. Status `waiting` alone is not running work (P1). A running subagent holds even when its session is `idle` or `waiting` (P4). Shell tasks, workflows, MCP tasks and monitors do not hold (P4, P11). Busy Terminal tab shells are not looked at (P5).
2. **B2 Taking the hold.** With the setting on, the first running work calls `deps.start()` once. More running work takes no second blocker. Type: `prevent-app-suspension` (P3).
3. **B3 Letting go.** When no session has running work, a timer of `RELEASE_DELAY_MS` = 30,000 ms starts (P8). When it fires, `deps.stop(id)` runs once. New running work inside the delay cancels the timer and keeps the same blocker, with no stop and no second start. The next time running work ends, a full 30,000 ms starts again.
4. **B4 Waiting sessions.** One session waiting and one working: held. When the working one ends, B3 applies although the other still waits (P1).
5. **B5 The setting.** `AppSettings.keepAwake`, default `true` (P2). `settings.update` with `keepAwake` applies at once (decision 104's pattern), through `setKeepAwakeEnabled` in `src/main/ipc/settings.ts`.
   - Turned off: any timer is cancelled and any blocker stops at once, with no 30 s. Later events take no hold, but B1's state keeps being tracked.
   - Turned on: `deps.start()` runs at once when running work exists; otherwise nothing.
6. **B6 Quit.** `stop()` in `app.on('will-quit')` cancels the timer, stops any blocker, and makes every later call a no-op (the events `quitAll` publishes must not take a new hold). Calling it twice is safe.
7. **B7 No limits.** No time limit, no silence limit, no battery check (P6, P7). A hung session holds until it is stopped or its process ends.
8. **B8 A failing call.** `deps.start()` or `deps.stop()` throwing never escapes. Log `log('warn', 'keepAwake', 'start failed' | 'stop failed', { error: String(error) })`. After a failed start the class is not holding, and the next summary or task update that finds running work tries again. After a failed stop the id is dropped.
9. **B9 No session state or secrets in logs.** Only those two warnings and, at `info`, `log('info', 'keepAwake', 'hold taken')` and `'hold released'`. Never a session id, title or path.
10. **B10 Settings card.** `KeepAwakeCard` in `SettingsScreen.tsx`, directly after `<UsageMeterCard />` (P10), a copy of `UsageMeterCard`'s structure and error handling:
    - `aria-label` and heading: `Keep Mac awake`
    - Description: `Keeps this Mac from going to sleep while a session or subagent is working, so the work finishes. It may sleep again 30 seconds after everything is done or waiting for you. The screen still turns off as usual, and closing the lid can still put the Mac to sleep.`
    - Checkbox: `Keep this Mac awake while sessions work`; disabled until main answered; `checked={settings?.keepAwake ?? true}`
    - Save error: `Could not save the setting: <message>`, the same way as `UsageMeterCard`
11. **B11 No indicator.** Nothing else in the UI changes (P9). No new IPC group, method or event. `settings:changed` already carries the new value.
12. **B12 Test copies.** No special case: a test copy holds like the real app (P12). Automated tests use fake deps and never call Electron.

## Interfaces

`src/shared/contracts.ts`, added to `AppSettings`:

```ts
  /** Slice 46: keep the Mac from idle sleep while a session or subagent works. Default true. */
  keepAwake: boolean
```

`src/main/keepAwake/hold.ts`:

```ts
import type { SessionId, SessionSummary, TaskView } from '../../shared/contracts'

export const RELEASE_DELAY_MS = 30_000
export const BLOCKER_TYPE = 'prevent-app-suspension' as const

export interface KeepAwakeDeps {
  start(): number
  stop(id: number): void
  setTimer(fn: () => void, ms: number): unknown
  clearTimer(timer: unknown): void
}

export class KeepAwake {
  constructor(deps: KeepAwakeDeps, enabled: boolean)
  onSummary(summary: SessionSummary): void
  onTasks(sessionId: SessionId, tasks: readonly TaskView[]): void
  setEnabled(enabled: boolean): void
  stop(): void
  isHolding(): boolean
}
```

`src/main/keepAwake/instance.ts` (imports `powerSaveBlocker` from `electron`):

```ts
/** Creates the KeepAwake with `appSettings().keepAwake`, subscribes to onSessionSummary and onSessionTasks. Calling it twice is a no-op. */
export function startKeepAwake(): void
/** No-op before startKeepAwake. */
export function setKeepAwakeEnabled(enabled: boolean): void
/** No-op before startKeepAwake. */
export function stopKeepAwake(): void
```

`deps` there: `start: () => powerSaveBlocker.start(BLOCKER_TYPE)`, `stop: (id) => { powerSaveBlocker.stop(id) }`, `setTimer` is `setTimeout` plus `unref?.()`, `clearTimer` is `clearTimeout`.

`src/main/sessions/singleton.ts`, mirroring `onSessionSummary` with its own `Set` and a `try/catch` that logs `'task listener failed'`:

```ts
export function onSessionTasks(listener: (payload: ClaunesEvents['session:tasks']) => void): () => void
```

The `emit` wrapper calls those listeners when `event === 'session:tasks'`; `manager.ts` is not edited.

`src/main/appSettings/store.ts`: `keepAwake: true` in `DEFAULT_APP_SETTINGS`, the same `typeof … === 'boolean'` line in `loadAppSettings`, and the key in `saveAppSettings`.

`src/main/appSettings/validate.ts`: a `keepAwake` branch that throws `keepAwake must be true or false`.

`src/main/ipc/settings.ts`, next to `getUsageMeter().setEnabled`: `setKeepAwakeEnabled(next.keepAwake)`.

`src/main/index.ts`: `startKeepAwake()` directly before the boot `createWindow()` (line 158), and `stopKeepAwake()` as the first line of the `will-quit` handler (line 105).

## Decisions

Follows 22 (quit), 80 (nothing here touches argv or run files), 104 (app-wide setting applied without restart). Choices by waldo, 2026-11-06, in the grill of this spec:

- **P1 The rule.** The Mac is kept awake while a session runs. When all are complete or all remaining ones wait for input, it may sleep. A `waiting` session does not hold by status.
- **P2 Default.** On.
- **P3 Screen.** `prevent-app-suspension`: the screen turns off and locks on the normal timer.
- **P4 Background work.** A running subagent holds, also in an `idle` or `waiting` session. Background shell tasks do not hold.
- **P5 Terminal tab.** Busy shells do not hold. Sessions only.
- **P6 Battery.** Holds on battery too; no power-source check.
- **P7 Stuck work.** No limit of any kind.
- **P8 Release.** 30 seconds after the last running work ends or waits; new work inside that time cancels the release.
- **P9 Indicator.** None.
- **P10 Card.** The heading, description and checkbox of B10, directly under the Usage meter card.
- **P11 Other task types.** Workflows, MCP tasks and monitors do not hold. Only a running task with `subagentType` set.
- **P12 Test copies.** They hold like the real app, so the smoke can prove the real assertion. Automated tests use fake deps.
- **P13 Parts.** One part.

## Tests (Red first)

`tests/keepAwake.test.ts` (new). Fake deps: `start` returns 1, 2, … and counts; `stop` records ids; `setTimer` stores `{fn, ms}`; `clearTimer` removes it. Summaries from `summary()` in `tests/overviewHelpers.ts`. Tasks built as `TaskView` literals.

- T1: `enabled=true`; `onSummary(a working)`, then `onSummary(b working)`: `start` called once, `isHolding()` true.
- T2: a working, then a waiting: `stop` not called, one timer with `ms === 30000`; fire it: `stop` called once with id 1, `isHolding()` false.
- T3: a working, then a idle: same as T2.
- T4: `onSummary(a waiting)` with nothing else: `start` never called, no timer.
- T5: a working, a idle, then b working inside the delay: timer removed, `stop` not called, `start` still once; then b idle: a new timer with `ms === 30000`.
- T6: a idle, `onTasks(a, [running, subagentType 'general-purpose'])`: `start` once; `onTasks(a, [completed, same])`: timer set; fire: `stop` once.
- T7: a waiting, `onTasks(a, [running subagent])`: `start` once.
- T8: a idle, `onTasks(a, [running, subagentType null])`: `start` never called.
- T9: for each of `completed`, `failed`, `stopped`, `ended_with_session` with subagentType set: `start` never called.
- T10: `onSummary(a working, origin 'external')`: `start` never called.
- T11: a working, b waiting, then a idle: timer set although b waits; fire: `stop` once.
- T12: a working, `setEnabled(false)`: `stop` at once, no timer; `onSummary(b working)`: `start` not called again.
- T13: `enabled=false`; a working: `start` never called; `setEnabled(true)`: `start` once. Separately, `enabled=false`, no work, `setEnabled(true)`: `start` never called.
- T14: a working, a idle (timer pending), `setEnabled(false)`: timer removed, `stop` once at once.
- T15: a working, `stop()`: `stop` once; `onSummary(b working)` and `setEnabled(true)`: `start` not called again; a second `stop()`: nothing more.
- T16: `start` throws once; `onSummary(a working)` does not throw, `isHolding()` false; `onSummary(a working)` again: `start` called a second time, `isHolding()` true.
- T17: `stop` throws: firing the timer does not throw and `isHolding()` is false.
- T18: `onSummary(a idle)` then `onTasks` with a running subagent, then `onSummary(a working)`, then `onTasks` with none, then `onSummary(a idle)`: `start` once, and a timer only after the last call.
- T19: `RELEASE_DELAY_MS === 30000` and `BLOCKER_TYPE === 'prevent-app-suspension'`.

`tests/appSettings.test.ts` (edit, adding `keepAwake: true` to the existing literals):

- T20: a missing file, `{"keepAwake":"x"}` and `{}` give `keepAwake === true`; `{"keepAwake":false}` gives `false`.
- T21: `saveAppSettings` writes `keepAwake` and keeps an unknown key.
- T22: `parseSettingsChanges({keepAwake:false})` returns it; `{keepAwake:'x'}` throws `keepAwake must be true or false`.

**Mutation:** in `hold.ts` remove `subagentType !== null` from B1's test, so any running task holds. T8 must fail.

## Smoke

Fake SDK, scratch home, `Test-*` only. Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app (`CLAUNES_AGENTS_APP`). Build a copy first with `scripts/build-app-copy.sh --adhoc`, then pass its path as `SMOKE_APP`.

```sh
export CLAUNES_HOME=$(mktemp -d); mkdir -p "$CLAUNES_HOME/alpha"
CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_STEP_MS=50 SMOKE_KEEP=1 SMOKE_APP="<bundle>" scripts/smoke.sh 9346   # prints "app left running, pid N"
PID=<N>   # that pid
E() { node scripts/eval-window.mjs 9346 "$1"; }
H() { pmset -g assertions | grep -E "pid $PID\(" | grep -c PreventUserIdleSystemSleep; }   # by pid only: the real app may hold its own
E "window.claunes.accounts.create({label:'Test-Awake-Acc'}).then(a => (window.__acc = a.id))"
E "window.claunes.profiles.create({name:'Test-Awake', color:'#336699', icon:'T', accountId: window.__acc}).then(p => (window.__p = p.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/alpha'}).then(s => (window.__s = s.id))"
H                                                                  # S0: 0 before any work
E "window.claunes.sessions.send(window.__s, 'subagent tree')"      # working for about 20 s
sleep 3; H                                                         # S1: 1
sleep 25; H                                                        # S2: 1, the turn ended less than 30 s ago
sleep 25; H                                                        # S3: 0
E "window.claunes.sessions.send(window.__s, 'permission')"         # stops on a card, status waiting
sleep 35; H                                                        # S4: 0 while it waits
E "window.claunes.sessions.stop(window.__s)"
E "window.claunes.sessions.send(window.__s, 'subagent tree')"
sleep 3; H                                                         # S5: 1
E "window.claunes.settings.update({keepAwake:false})"
sleep 2; H                                                         # S6: 0, no 30 s after switching off
grep keepAwake "$CLAUNES_HOME/app-settings.json"                   # S7: "keepAwake": false
E "window.claunes.settings.update({keepAwake:true})"
sleep 2; H                                                         # S8: 1 if the turn still runs; otherwise send again and check
E "document.body.innerText.includes('Keep Mac awake')"             # S9, with the Settings screen open: true
kill $PID
pmset -g assertions | grep -cE "pid $PID\("                        # S10: 0 after the process has ended
```

Adjust the sleeps if the fake's timing differs, not the expected values.

**S1 is also the probe (P-1).** It is the first evidence of how macOS shows this Electron call. Append the line it finds (with the pid removed) and the Electron version to `docs/SDK-FACTS.md`. If S1 finds no line for this pid, look at the whole `pmset -g assertions` output once for a line naming another process of this copy, record it, and correct `H` when the assertion is clearly this copy's. If there is still none, stop as `blocked (S1: no assertion)`: the mechanism is not proven, so do not land.

Keep `pmset` output out of reports except that one line. Do not use `pgrep -l` or `ps` output (CLAUDE.md).

The Settings card is checked visually once, with a screenshot of the hidden test copy or through `document.body.innerText` for all three strings of B10.

### Manual steps for waldo (not blocking)

- **M1.** In a real build, with a short Energy timer, start a long session and leave the Mac alone with the lid open: the Mac stays awake, the screen turns off, and the session finishes. Afterwards the Mac sleeps on its normal timer.
- **M2.** With a session waiting on a card and nothing else running, the Mac sleeps on its normal timer.

## Files

Owned: `src/main/keepAwake/hold.ts`, `src/main/keepAwake/instance.ts`, `tests/keepAwake.test.ts`.

One-concern edits:

- `src/main/index.ts`: one import, one `startKeepAwake()`, one `stopKeepAwake()`.
- `src/main/sessions/singleton.ts`: `onSessionTasks`, plus its call in `emit`.
- `src/main/ipc/settings.ts`: one import, one call.
- `src/main/appSettings/store.ts`, `validate.ts`: the key.
- `src/renderer/src/shell/SettingsScreen.tsx`: `KeepAwakeCard`, one element.
- `src/shared/contracts.ts`: one field, add only.
- `tests/appSettings.test.ts`, `tests/themeRuntime.test.ts`: the literals.
- `README.md`: one line near the usage meter text (line 114): `While a session or subagent works, Claunes keeps the Mac from idle sleep (Settings, Keep Mac awake; on by default). The screen still turns off, and a closed lid can still put it to sleep.`
- `docs/SDK-FACTS.md`: the S1 line, appended.
- `docs/slices/STATUS.md`, `docs/slices/README.md`: this slice's rows.

`src/main/sessions/manager.ts` and `src/preload` are not edited.

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass; the mutation made T8 fail; S0-S10 passed; README and the `STATUS.md` row updated; `claunes-reviewer` returned `LAND`; then landed on main with the slice number in the commit title.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (S1 is P-1: how macOS shows the assertion.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
