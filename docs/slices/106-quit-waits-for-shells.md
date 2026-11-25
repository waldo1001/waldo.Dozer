---
slice: 106
title: Quit waits for Terminal shells (node-pty abort fix)
parts: 106
depends: 24
owns.106: src/main/quit/**, scripts/probe-quit-shells.mjs, scripts/probe-quit-shells.sh, tests/quitSequence.test.ts
edits.106: src/main/index.ts, src/main/terminal/quit.ts, src/main/terminal/service.ts, tests/terminalQuit.test.ts, tests/terminalService.test.ts, docs/slices/24-terminal.md
---

# Slice 106: Quit waits for Terminal shells (node-pty abort fix)

`now`. Depends on: 24 (done). Decisions: 22, 94, slice 24 P11, 1227-1234. Owns: `src/main/quit/**`, `scripts/probe-quit-shells.{mjs,sh}`,
`tests/quitSequence.test.ts`. Main process only; never in parallel with another slice that edits `src/main/index.ts` or `src/main/terminal/**`.

## Goal

Quitting Claunes (also "Restart now" for an update) sometimes ends in a SIGABRT crash report when a Terminal tab shell is open. After
this slice a quit with live shells ends them and waits for their exit (at most 4 s) before any other quit step runs, so no shell exits
while Node tears down. Out of scope: listing busy shells in the quit dialog (slice 24 P11 stays), `app.exit()` and crash paths (they
keep the immediate SIGHUP), any renderer change.

## Root cause (crash report 0.14.0, 2026-11-25, thread 0)

`node::FreeEnvironment` → `Environment::RunCleanup` → `CleanupHandles` → `uv_run` → `uv__async_io` →
`Napi::ThreadSafeFunction::CallJS` (pty.node) → `WrapVoidCallback` → `Napi::Error::ThrowAsJavaScriptException` → `__cxa_throw` →
`std::terminate` → `abort()`. node-pty's exit-watcher thread delivered a shell's exit to JS after JS was shut down; calling JS fails, the
C++ exception (node-pty is built with `node_addon_api_except`) has no handler, the process aborts. The shell was there to exit because
`endShellsOnQuit` sends SIGHUP at `will-quit` and does not wait (slice 24 B6.3: "no wait").

## Verified against the code (2026-11-25, commit 2afc226)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| node-pty starts one thread per pty that waits (kqueue `NOTE_EXIT`, then `waitpid`) and delivers the exit with `tsfn.BlockingCall(exit_event, callback)`; the TSFN finalizer `th->join()`s that thread | `node_modules/node-pty/src/unix/pty.cc:113-212` | An exit after JS shut down aborts; a shell still alive at teardown would make the finalizer join a blocked thread (hang). Only "end and wait" is safe. |
| node-pty is compiled with C++ exceptions | `node_modules/node-pty/binding.gyp:4` (`node_addon_api_except`) | A failed JS call becomes a C++ throw, hence `std::terminate`. |
| `endShellsOnQuit` registers on `will-quit` and `process` `exit`, calls `endAll()` once | `src/main/terminal/quit.ts:9-17` | The `will-quit` half moves into the quit sequence; the `exit` half stays. |
| `endAll()` SIGHUPs every non-exited shell, drops captures and idle watches, returns at once | `src/main/terminal/service.ts:395-407`, interface `:44` | New `endAllAndWait` next to it. |
| `restart` already does SIGHUP, 2000 ms, SIGKILL, 2000 ms fallback with `exitWaiters` | `src/main/terminal/service.ts:356-380`, `RESTART_WAIT_MS = 2000` at `:78` | Same pattern and constant for quit (P2). |
| `startShell` awaits `deps.loginShellPath()` and then spawns synchronously | `src/main/terminal/service.ts:194-202` | The quitting check goes between the await and `deps.spawnPty` (P7). |
| Every `onExit` calls `exitWaiters` after flush and emit | `src/main/terminal/service.ts:241-256` | The wait resolves through `exitWaiters`, no new hook in the pty. |
| `index.ts` registers four separate `will-quit` listeners: the inline block (stopKeepAwake, stopSchedules, closeDb, sweepRunFiles('quit')), `installUpdateOnQuit`, `killLoginsOnQuit`, `endShellsOnQuit` | `src/main/index.ts:110-121` | Cancelling `will-quit` in one listener would still run the others in the same pass (closeDb, update helper start, login kill), then the app would run up to 4 s with its database closed. Hence one sequence (P1). |
| `installUpdateOnQuit(app, pid, service)` and `killLoginsOnQuit(app, proc, service)` take an emitter with `on('will-quit')` and guard themselves with `done` | `src/main/updates/quit.ts:10-16`, `src/main/auth/quit.ts:15-22` | They are passed the sequence's `steps` emitter instead of `app`; their files do not change. |
| `before-quit` listeners: archive flush/index stop (`index.ts:235`) and the quit guard (`overview/runtime.ts:84`, `QuitGuard.onBeforeQuit` in `overview/quitGuard.ts`) | as cited | The second `app.quit()` after the wait emits `before-quit` again: the guard passes when `confirmed` or nothing is busy; `flush()` and the index `stop()` run a second time (both tolerate it: `archive/copy/service.ts:117`, index `stopped` flag `archive/index/service.ts:109`). |
| The update helper polls the app pid and swaps the bundle after the pid is gone | `docs/SDK-FACTS.md:661-664` | A quit up to 4 s longer only delays the swap; nothing else changes for updates. |
| Existing tests | `tests/terminalQuit.test.ts` (T22), `tests/updatesService.test.ts:406` (`installUpdateOnQuit`), `tests/authQuit.test.ts`, fake pty `tests/fakes/fakePty.ts` (`kills`, `exit(code)`) | T22's first test changes (will-quit no longer calls `endAll`); the others stay green untouched. |
| Electron `will-quit` `preventDefault()` and a later `app.quit()` from a windowless app are NOT recorded in `docs/SDK-FACTS.md` | `grep -n will-quit docs/SDK-FACTS.md` | Probe step 1 (P-Q2) before coding. |

## Behaviour

### B1 Probe first (`scripts/probe-quit-shells.mjs`, `scripts/probe-quit-shells.sh`; P5)

1. `probe-quit-shells.mjs` is an Electron main script: `node_modules/.bin/electron scripts/probe-quit-shells.mjs --user-data-dir=<scratch> --mode=nowait|wait`.
   Refuses without `--user-data-dir` (exit 2, like `scripts/probe-detached-helper.mjs`). On ready it spawns 8 node-pty shells
   (`/bin/zsh -f`, scratch `HOME` = `<scratch>/home`, cwd `<scratch>`), waits 500 ms, then `app.quit()`.
   - `nowait`: at `will-quit` SIGHUP all 8, nothing else (today's behaviour).
   - `wait`: at the first `will-quit` `preventDefault()`, SIGHUP all, await every `onExit` (2000 ms, SIGKILL, 2000 ms), then `app.quit()`;
     prints `Q2 before-quit=<n> will-quit=<n> exits=<n> ms=<n>` at the second `will-quit`.
2. `probe-quit-shells.sh <runs>` (default 20) runs each mode `<runs>` times with a fresh `mktemp -d` scratch and prints one line per
   mode: `Q1 mode=<m> runs=<n> sigabrt=<n> other=<n> clean=<n>` (clean = exit 0; sigabrt = killed by signal 6 / exit 134).
3. Results go to `docs/SDK-FACTS.md` under a new heading `## Quit with live ptys (slice 106; probed <date>, Electron 45.2.3, node-pty 1.1.0)`:
   Q1 for both modes, Q2 (expected: `before-quit=2 will-quit=2 exits=8`). If `nowait` never aborts in 20 runs, record that; the slice
   still lands on the unit tests. If `wait` aborts even once, or Q2 shows `will-quit` not re-emitted, stop and report to waldo.
4. macOS writes an `.ips` report per abort and may show a "quit unexpectedly" dialog for the unpackaged `Electron`; the probe never
   touches the running Claunes, `~/.claude` or any account.

### B2 Terminal service (`src/main/terminal/service.ts`)

1. `liveCount(): number` = shells whose `state !== 'exited'` plus starts in flight (`starts.size`).
2. `endAllAndWait(limits?: { hupMs: number; killMs: number }): Promise<{ ended: number; killed: number }>`, default
   `{ hupMs: RESTART_WAIT_MS, killMs: RESTART_WAIT_MS }` (P2):
   1. Sets `quitting = true` (module-local in the closure). From then on `startShell` throws `new Error('The app is quitting.')` after
      `await deps.loginShellPath()` and before `deps.spawnPty` (P7); no pty is ever spawned after this point.
   2. Awaits every in-flight start (`Promise.allSettled([...starts.values()])`).
   3. For every entry: `stopIdleWatch`, `dropCapture` (as `endAll`). Every entry not `exited` gets `pty.kill('SIGHUP')` (errors ignored)
      and a waiter in `exitWaiters`.
   4. After `hupMs`: every entry still not `exited` gets `pty.kill('SIGKILL')` (errors ignored) and counts in `killed`.
   5. Resolves when every waited entry fired its exit, or `killMs` after the SIGKILL step, whichever first. `ended` = number of shells
      that were not `exited` at step 3. With nothing to end it resolves at once with `{ ended: 0, killed: 0 }`.
   6. A second call while one runs returns the same promise.
3. `endAll()` stays as is (SIGHUP, no wait) for `process` `exit`.

### B3 Quit sequence (`src/main/quit/sequence.ts`; P1, P4)

1. `createQuitSequence(deps)` registers the only `will-quit` listener on `deps.app` and returns `{ steps }`, a Node `EventEmitter` on which
   the other quit modules register `'will-quit'` exactly as they did on `app`.
2. On `will-quit` (`event`):
   - state `waiting` → `event.preventDefault()`; nothing else (P4: a second quit keeps waiting).
   - state `idle`, `deps.shells()?.liveCount() ?? 0` is 0 → state `done`, emit `steps` `'will-quit'` once.
   - state `idle`, live > 0 → state `waiting`, `event.preventDefault()`, log `info` `terminal` `waiting for shells before quit` `{ count }`,
     then `endAllAndWait()`; when it settles (resolve or reject) log `info` `terminal` `shells ended before quit` `{ ms, killed }`
     (`ms` = elapsed, rounded; on reject also `error`), state `done`, `deps.app.quit()` (P6).
   - state `done` → emit `steps` `'will-quit'` if not emitted yet; else nothing.
3. `steps` listeners therefore run once, in registration order, only in the pass that really quits, after every shell has exited or
   been SIGKILLed. A second `before-quit` follows from `app.quit()`; the quit guard applies to it as to any quit (decision 22). If that
   quit is cancelled (a session became busy and waldo cancels the dialog), the app keeps running with its shells ended; a Terminal tab
   then shows the shell as exited and Restart or Run starts a new one (slice 24 B6.1). The next quit finds state `done` and quits.
4. `app.exit()` and a crash do not emit `will-quit`; `process` `exit` still runs `endAll()` through `endShellsOnQuit` (immediate SIGHUP,
   unchanged, P4).

### B4 Wiring (`src/main/index.ts`, `src/main/terminal/quit.ts`)

1. `index.ts` `main()`: `const quit = createQuitSequence({ app, shells: runningTerminalService })` before the current line 110; the
   inline block and `installUpdateOnQuit` and `killLoginsOnQuit` register on `quit.steps` instead of `app`, in today's order
   (inline block, update, logins). `endShellsOnQuit(process, runningTerminalService)` with the new signature.
2. `terminal/quit.ts`: `endShellsOnQuit(proc, service)` registers only `proc.on('exit', ...)`; doc comment says `will-quit` is the
   quit sequence's job (slice 106).
3. `docs/slices/24-terminal.md` B6.3: replace "SIGHUP to every shell, no wait." with "on `will-quit` the quit sequence (slice 106) ends
   every shell and waits for it (2 s, SIGKILL, 2 s) before other quit steps; on `process` `exit` SIGHUP, no wait." and update the
   `TerminalService.endAll` doc comment at `service.ts:44` accordingly.

## Interfaces

```ts
// src/main/terminal/service.ts (TerminalService, added)
/** Slice 106: shells not exited plus starts in flight. */
liveCount(): number
/** Slice 106: SIGHUP all, wait up to hupMs, SIGKILL the rest, wait up to killMs; refuses new starts from the first call on. */
endAllAndWait(limits?: { hupMs: number; killMs: number }): Promise<{ ended: number; killed: number }>

// src/main/terminal/quit.ts (changed)
export function endShellsOnQuit(proc: Emitter, service: () => Pick<TerminalService, 'endAll'> | null): void

// src/main/quit/sequence.ts (new)
import { EventEmitter } from 'node:events'
export interface QuitSequenceDeps {
  app: Pick<NodeJS.EventEmitter, 'on'> & { quit(): void }
  shells: () => Pick<TerminalService, 'liveCount' | 'endAllAndWait'> | null
  now?: () => number
  log?: typeof import('../platform/log').log
}
export function createQuitSequence(deps: QuitSequenceDeps): { steps: EventEmitter }
```

`src/shared/contracts.ts` is not touched.

## Decisions

Followed: 22 (quit guard), 94 (shell ends when the app quits; now with a wait), slice 24 P11 (quit dialog does not list shells).

Asked of waldo on 2026-11-25, released as decisions 1227-1234 (P1-P8 in order):

| P | Question | waldo's answer |
|---|---|---|
| P1 | How the wait fits into the quit | One quit sequence: a single `will-quit` listener waits for shells first, then runs the other quit steps once, in order (`src/main/quit/sequence.ts`). |
| P2 | Wait limits | SIGHUP, 2 s, SIGKILL, at most 2 s more; worst case 4 s (same as Terminal restart). |
| P3 | Busy shells at quit | Unchanged: SIGHUP ends them; the quit dialog still does not list them (slice 24 P11). |
| P4 | A second quit during the wait | Keeps waiting; `app.exit()` and crashes keep the immediate SIGHUP on `process` `exit`. |
| P5 | Proof | Probe first: 20 runs without the wait vs 20 with it, counting SIGABRT; results in SDK-FACTS. |
| P6 | Logging | Two info lines: `waiting for shells before quit` `{count}` and `shells ended before quit` `{ms, killed}`. |
| P7 | A shell start during the quit wait | Refused with `The app is quitting.` before spawning. |
| P8 | Cut | One part, main process only. |

## Tests (Red first)

`tests/quitSequence.test.ts` (fake `app` = `EventEmitter` + `quit: vi.fn()`, fake `shells`, events as `{ preventDefault: vi.fn() }`):
- T1: `liveCount` 0 → emit `will-quit` → `preventDefault` not called, a `steps` listener ran once, `app.quit` not called.
- T2: `liveCount` 2, `endAllAndWait` a deferred promise → `will-quit` → `preventDefault` called, `steps` listener not run, `endAllAndWait` called once; resolve it, flush microtasks → `app.quit` called once, still no `steps` run; emit `will-quit` again → `steps` listener ran once, no `preventDefault` on that event.
- T3: during the wait (T2 before resolve) a second `will-quit` → `preventDefault` called on it, `endAllAndWait` still called once.
- T4: `endAllAndWait` rejects → `app.quit` called; next `will-quit` runs `steps` once; log got `shells ended before quit` with level `info` and an `error` field.
- T5: three `steps` listeners registered in order A, B, C → final `will-quit` runs A, B, C in that order; a fourth `will-quit` runs none again.
- T6: `shells` returns null → behaves as T1.
- T7: log calls in T2: `('info','terminal','waiting for shells before quit',{count:2})` then `('info','terminal','shells ended before quit',{ms:<number>,killed:<from result>})` with `now` faked.

`tests/terminalService.test.ts` (fake spawn from `tests/fakes/fakePty.ts`, fake timers as the existing restart tests):
- T8: two attached shells → `endAllAndWait()` → both `kills` equal `['SIGHUP']`; promise pending; `ptys[0].exit(0)`, `ptys[1].exit(0)` → resolves `{ ended: 2, killed: 0 }` without advancing timers.
- T9: one shell that never exits → advance 2000 ms → `kills` `['SIGHUP','SIGKILL']`; advance 1999 ms → still pending; advance 1 ms → resolves `{ ended: 1, killed: 1 }`.
- T10: one exited shell and one live → `endAllAndWait()` → exited one has `kills` `[]`; `liveCount()` before was 1.
- T11: after `endAllAndWait()` started, `attach('s3')` rejects with `The app is quitting.` and `createFakeSpawn().calls` did not grow.
- T12: a start in flight (`loginShellPath` deferred) → `liveCount()` is 1 → `endAllAndWait()` → resolve `loginShellPath` → that start rejects with `The app is quitting.`, no spawn; `endAllAndWait` resolves `{ ended: 0, killed: 0 }`.
- T13: two calls to `endAllAndWait()` return the same promise (`toBe`).
- T14: no shells → `endAllAndWait()` resolves `{ ended: 0, killed: 0 }` immediately.

`tests/terminalQuit.test.ts` (T22, rewritten first test):
- T15: `endShellsOnQuit(proc, () => ({ endAll }))` → `proc.emit('exit', 0)` twice → `endAll` called once; there is no `app` argument any more.

Unchanged and must stay green: `tests/updatesService.test.ts` `installUpdateOnQuit` (`:406`), `tests/authQuit.test.ts`.

Integration regression (in `tests/quitSequence.test.ts`):
- T16: `createQuitSequence` with a real `createTerminalService` on the fake spawn (one attached shell) and `installUpdateOnQuit(quit.steps, 77, () => ({ onWillQuit }))` → first `will-quit` → `onWillQuit` not called; `ptys[0].exit(0)` → `app.quit` called; second `will-quit` → `onWillQuit` called once with `77`. Proves the update helper starts only after the shells ended.

**Mutation:** in `sequence.ts`, emit `steps` `'will-quit'` in the `idle, live > 0` branch before starting the wait (the old "run everything in the cancelled pass"). T2 and T16 must fail.

## Smoke

1. Probe: `scripts/probe-quit-shells.sh 20` → record both `Q1` lines and `Q2` in `docs/SDK-FACTS.md` (B1.3).
2. Build a test copy: `scripts/build-app-copy.sh --adhoc`.
3. Launch the copy: `CLAUNES_HOME=$(mktemp -d) SMOKE_KEEP=1 CLAUNES_FAKE_SDK=1 SMOKE_APP=<the printed builds/... .app> scripts/smoke.sh 9341`
   (note the home and the printed pid). Create a `Test-Quit` profile and one fake session in a scratch folder through the window or
   `scripts/eval-window.mjs`, then open a shell: `node scripts/eval-window.mjs 9341 "claunesBridge.invoke('terminal:attach', '<sessionId>')"`.
4. Quit gracefully: `node scripts/eval-window.mjs 9341 "claunesBridge.invoke('sessions:confirmQuit')"` (`ipc/sessions.ts:63`, the quit
   guard's `confirm()`, which ends in `app.quit()`). Never `kill` for this step: a signal is not the quit path under test. Look for: the pid
   exits within 5 s; `<home>/logs` holds `waiting for shells before quit` and then `shells ended before quit`; no new
   `Claunes Agents*.ips` in `~/Library/Logs/DiagnosticReports` newer than the launch; `pgrep -P <pid>` printed nothing just before the exit.
5. Repeat steps 3-4 five times, each with a fresh home.

Only the test copy's own pid is quit; never the app at `CLAUNES_AGENTS_APP`.

### Manual steps for waldo

- M1: after the release, with a Terminal tab open in two sessions, "Restart now" for the next update 5 times over a few days; no crash report.

## Files

Owned: `src/main/quit/sequence.ts`, `scripts/probe-quit-shells.mjs`, `scripts/probe-quit-shells.sh`, `tests/quitSequence.test.ts`.
Edits (one concern each): `src/main/terminal/service.ts` (`liveCount`, `endAllAndWait`, quitting check in `startShell`, `endAll` doc comment),
`src/main/terminal/quit.ts` (exit only), `src/main/index.ts` (sequence wiring, B4.1), `tests/terminalQuit.test.ts` (T15),
`tests/terminalService.test.ts` (T8-T14), `docs/slices/24-terminal.md` (B6.3 sentence), `docs/SDK-FACTS.md` (new section),
`docs/slices/STATUS.md` (own row).

## Done when

The README rules, the `STATUS.md` row `106` done, `npm test` and `npm run typecheck` green, the probe recorded, the smoke passed,
`claunes-reviewer` returned LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
