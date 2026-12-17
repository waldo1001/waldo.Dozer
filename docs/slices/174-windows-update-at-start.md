---
slice: 174
title: Windows update installs at next start
parts: 174
depends: 130
owns.174: tests/updatesStartInstall.test.ts
edits.174: src/main/updates/service.ts, src/main/index.ts, docs/user/updates.md, CHANGELOG.md, docs/SDK-FACTS.md, README.md, docs/slices/STATUS.md
---

# Slice 174: Windows update installs at next start

Released by waldo 2026-12-14 (P1-P8 = decisions 1960-1967). Depends on: 130 (done), 118 (done). Decisions: 406-421 (slice 50), 1406-1414 (slice 118), 1519-1527 (slice 130) stand; 22 (closing the window keeps the app
running) stands. Owns: see the frontmatter. One part.

## Goal

On Windows a downloaded update now installs even when the user never uses Restart now or Quit: when the app starts with an update staged, and when Claunes is launched again while its window is
closed. Out of scope, by name: the Mac (its flow is unchanged); the helper script (`helperWindows.ts` is not edited); the 0.29.0 download failure seen on 2026-12-14 (P7); any new window, dialog
or Settings text (P5); the download, verify and release side.

## Verified against the code (2026-12-14, main at 4765f3a)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The swap helper starts only from `will-quit` (`installUpdateOnQuit`) or never | `src/main/updates/quit.ts:9-16`, `src/main/updates/service.ts:260-262` | Two new triggers (B3, B4) call the same `startWindowsHelper`. |
| Closing the window does not quit the app (decision 22) | `src/main/index.ts:281-282` (`window-all-closed` does nothing) | The process runs for days: waldo's log shows 0.25.0 and 0.26.0 ready on 2026-12-10 and never installed, 0.27.0 installed only on 2026-12-12 21:52 UTC (`update helper started`). |
| Launching the exe again only focuses the running process | `src/main/index.ts:110,112-121,283` (`requestSingleInstanceLock`, `focusOrCreateWindow` on `second-instance`) | A real "start" never happens for a user who closes the window; hence the relaunch trigger (B4). |
| Evidence on this PC, 2026-12-14: installed exe is 0.27.0, `C:\Users\Gunte\.claunes\updates\0.28.0` is staged, the process started 09:42 and still runs, no `update-helper.log` and no `last-result.json` exist | `Get-Process Claunes*`, `(Get-Item "$env:LOCALAPPDATA\Programs\Claunes Agents\Claunes Agents.exe").VersionInfo.ProductVersion` = `0.27.0.0`, `Get-ChildItem ~\.claunes -Recurse -Filter update-helper*` = nothing, `~\.claunes\logs\claunes-2026-12-14.log` | The stage works; nothing triggered the swap. Probe 1: the missing `update-helper.log`. |
| The ready state lives only in memory: `start()` never looks at a staged folder, so a restart re-downloads the same version | `src/main/updates/service.ts:95-109`, `:169`, `:178`; log 2026-12-14 08:42 start then 08:43 `latest release v0.28.0`, `update ready` | B2 reads the staged folder at start. |
| `stage()` trashes every `<X>` folder, creates `<updates>/<X>/`, then `copyApp` into `Claunes Agents`; nothing marks the copy complete | `src/main/updates/service.ts:217-224` | A crash mid-copy leaves a partial folder: B1 adds the completion marker, B2 requires it. |
| The helper copies only `$staged` (the `Claunes Agents` subfolder), so a file beside it in `<updates>\<X>\` is never installed | `src/main/updates/helperWindows.ts:98,124` | The marker `staged.ok` lives in `<updates>\<X>\`, outside the app folder. |
| The helper re-checks the staged exe's ProductVersion/FileVersion, the app-files guard, waits for the pid, reopens through Explorer, and reopens the old app when UAC is refused | `src/main/updates/helperWindows.ts:101-114,133-139,179-180` | The start path gets those guards for free; this slice adds none. |
| `spawnWindowsHelper` never waits and the child is unref'd, so the app may exit right after it | `src/main/updates/helperWindows.ts:199-206` | `app.exit(0)` right after a successful spawn is safe; probe 2 / M1 confirm on the real copy. |
| `start()` is the only place that reads `last-result.json` (deleted when read) and `state.json` (`skipped`, `check`); `writeState` rewrites the whole file and swallows errors | `src/main/updates/service.ts:95-109,307-325,328-342` | `autoTried` is added to `State`; `writeState` keeps it (B5). |
| `unsupported` (test copy, `win-unpacked` build, foreign files, arch) is `not usable`: no `start()` work, no `gh` | `src/main/updates/service.ts:77-79,95-99`, `src/main/updates/windowsAppFolder.ts` | A test copy, a build and every smoke can never reach B2-B4: no real install can happen from tests. |
| The quit guard handles "no window open" (opens one, shows the busy-sessions dialog); a cancelled dialog clears a pending reopen | `src/main/overview/runtime.ts:161-175`, `src/main/overview/quitGuard.ts:34-60` | The relaunch path just calls `app.quit()`. |
| `main()` order: `registerAllIpc`, `recordHelpRun`, `startUpdates`, then `getDb()`; `startUpdates()` already calls `appSettings()` (via `autoUpdate`) | `src/main/index.ts:123-130`, `src/main/updates/instance.ts:93,113` | The start hook goes right after `startUpdates()` and before `getDb()`. |
| Tests mock `spawnWindowsHelper` and `log` and build a rig with fake deps and real temp dirs | `tests/updatesWindowsStage.test.ts:1-68` | The new test file copies that rig (it is not exported). |

## Probes (before coding; answers go to `docs/SDK-FACTS.md`, section "Windows update at start (slice 174)")

1. **The missing `update-helper.log`.** The helper writes `<home>\logs\update-helper.log` (`helperWindows.ts:65`) and that file does not exist under `C:\Users\Gunte\.claunes`, although the app
   logged `update helper started` on 2026-12-09 and 2026-12-12 and the folder was swapped on 2026-12-12 22:53 local. Run `npx vitest run tests/updatesWindowsHelper.real.test.ts` (check how `npm test`
   runs it, `CLAUDE.md`) and look whether that test's `<tmp>\logs\update-helper.log` appears. Record the result. If a real helper run writes the file in the test but the installed copy's never
   appears, **stop and ask waldo**: the helper may be killed early on a real quit, which changes this slice.
2. Nothing else to probe: `app.exit(0)` after the detached spawn is the same pattern as `will-quit` (decision 1351 flow); M1 observes it on the real copy.

## Behaviour

**B1. Staged marker** (`UpdateService.stage`, `service.ts`). After `copyApp` returns, write `join(folder, 'staged.ok')` with the content `<version>\n` (UTF-8, `writeFileSync`). Both platforms; a
write error makes `stage` throw like a copy error (the existing catch in `download` reports `failed`).

**B2. Staged folder at start** (`UpdateService.start`, `service.ts`). New private `stagedOnDisk(): string | undefined`: only on `platform === 'win32'`; reads `readdirSync(updatesDir)` (any error →
`undefined`); keeps the names matching `VERSION_DIR` for which `isNewer(name, current)` is true, `existsSync(join(updatesDir, name, 'staged.ok'))` and
`existsSync(join(updatesDir, name, 'Claunes Agents', 'Claunes Agents.exe'))`; returns the newest (by `isNewer`). In `start()`, after `readLastResult` and the `unverified`/`off` assignment, when the
current status `kind` is `'idle'` (so `autoUpdate()` is on and the last run was not `unverified`) and `stagedOnDisk()` returns `v`: `this.staged = v` and
`this.current = { kind: 'ready', current: this.deps.current, version: v }` (no emit, as the other assignments in `start()`). The periodic check then does not download that version again
(`service.ts:169`). A folder without `staged.ok` is ignored (a partial copy); the next successful `stage` trashes it as an older `<X>` folder.

**B3. Install at start** (`UpdateService.installAtStart(pid: number): boolean`, `service.ts`; called from `index.ts`, B6). Returns `false`, doing nothing, unless all hold: `platform === 'win32'`,
`usable`, `deps.autoUpdate()` is true, `current.kind === 'ready'`, `readState().autoTried !== current.version`. Then, in this order:
1. write `state.json` with `autoTried: <version>` (the same file, `skipped` and `check` kept). If the write fails, return `false` (without the guard the loop cannot be stopped);
2. `this.reopen = true`; log `info updates 'installing the staged update at start' { version }`;
3. call `startWindowsHelper(pid, version)` (the existing private method, which now returns `boolean`: `true` after `spawnWindowsHelper` returned, `false` after logging its error);
4. return that boolean. A `false` after step 1 leaves `autoTried` written (a helper that cannot start is not retried at every start) and `reopen` reset to `false`.
When the guard stops it (`autoTried === version`), log `info updates 'staged update already tried at start' { version }` and return `false`.

**B4. Install on relaunch** (`UpdateService.installOnRelaunch(): boolean`, `service.ts`; called from `index.ts`, B6). Returns `true`, with `this.reopen = true` and nothing else, exactly when:
`platform === 'win32'`, `usable`, `deps.autoUpdate()`, `current.kind === 'ready'` and `readState().autoTried !== current.version`; otherwise `false`. It writes no state: the caller quits through the normal
quit path (`will-quit` then starts the helper, `onWillQuit`), where the busy-sessions guard (decision 22) may ask first; cancelling that dialog clears `reopen` (`runtime.ts:174`) and installs nothing.

**B5. State file** (`readState`/`writeState`, `service.ts`). `State` gains `autoTried?: string`; `readState` returns it when it is a string; `writeState(state)` keeps the file's existing `autoTried`
unless `state` has its own `autoTried` key, so the existing `writeState({})`, `writeState({ skipped, check })` calls never drop it. Nothing else about `skipped`/`check` changes.

**B6. Main process** (`src/main/index.ts`).
- In `main()`, right after `startUpdates()` (line 128) and before `getDb()`: `if (updateService()?.installAtStart(process.pid)) { app.exit(0); return }` with the comment `Slice 174: an update is staged: the helper swaps it after this process ends and reopens the app.` `updateService` is imported from `./updates/instance` (already the module of `startUpdates`).
- The `second-instance` listener (line 283) becomes: `app.on('second-instance', () => { if (mainWindow() === undefined && updateService()?.installOnRelaunch()) { app.quit(); return } focusOrCreateWindow() })`.
  With a window open, a relaunch only focuses it, as today (P8).
Everything else in `main()` and in the quit path stays.

**B7. Unchanged on purpose.** Restart now (`ipc/updates.ts`), the quit-time install (`onWillQuit`, also when `autoTried` is set), the Mac, `helperWindows.ts`, every Settings and footer text.

## Interfaces

```ts
// src/main/updates/service.ts (UpdateService; added)
installAtStart(pid: number): boolean
installOnRelaunch(): boolean
private stagedOnDisk(): string | undefined
private startWindowsHelper(pid: number, version: string): boolean   // was void
// State (private interface): { skipped?: string; check?: string; autoTried?: string }
// state.json after B3: { "skipped"?: "X", "check"?: "...", "autoTried": "X.Y.Z" }
// <updates>\<X>\staged.ok: "<X>\n"
```

## Decisions

Followed: 22, 406-421, 1406-1414, 1519-1527. New, answered by waldo 2026-12-14; each gets its number when waldo releases the slice:

- **P1** The cause is that the app is never really quit (closing the window keeps it running); the fix is a trigger for the swap, not a change of the helper. Windows only; the Mac keeps today's flow.
- **P2** "At next start": a staged update installs when the app starts (before any window or the database opens); one automatic try per version, recorded as `autoTried` in `state.json`; a version still
  staged at the next start opens normally and stays `ready` (Restart now still works). A newer version is tried again.
- **P3** Only with **Check for updates automatically** on. Off: nothing is discovered or installed by itself.
- **P4** A relaunch with no window open and an update ready installs it (through the quit guard: busy sessions get the usual dialog, cancelling it installs nothing). Same `autoTried` guard.
- **P5** No new UI: no splash, no dialog, no new string; a log line only.
- **P6** User texts: `docs/user/updates.md` and one `## Unreleased` changelog line (below).
- **P7** The failed download of 0.29.0 on 2026-12-14 (`gh release download` exit 1 at 17:53 and 17:54 UTC) is out of scope.
- **P8** With a window open, a relaunch only focuses it (no install).

## Tests (Red first)

New file `tests/updatesStartInstall.test.ts`, copying the mocks (`log`, `spawnWindowsHelper`, `spawnHelper`) and the `rig(platform)` of `tests/updatesWindowsStage.test.ts`, with `autoUpdate` read
from a variable the test sets (default `true`); every folder under `useScratch()`; `current: '0.7.2'`.
- **T1** win32 rig, `start()`, `check(true)`: `<home>/updates/0.7.3/staged.ok` exists and reads `0.7.3\n`.
- **T2** Mac rig, same: `staged.ok` exists too (both platforms).
- **T3** win32: pre-create `<home>/updates/0.7.3/Claunes Agents/Claunes Agents.exe` and `staged.ok`; `start()`; `status()` equals `{ kind: 'ready', current: '0.7.2', version: '0.7.3' }`.
- **T4** same without `staged.ok`: `status().kind` is `'idle'`; `installAtStart(9)` is `false`; `spawnWindowsHelper` not called.
- **T5** same without the exe (only `staged.ok`): `idle`.
- **T6** two staged folders `0.7.3` and `0.7.10` (both complete): `status().version` is `0.7.10`; `0.7.2` and `0.7.1` (not newer) are ignored.
- **T7** T3 setup, `installAtStart(4242)`: returns `true`; `spawnWindowsHelper` called once with `pid: 4242`, `staged: join(home,'updates','0.7.3','Claunes Agents')`, `version: '0.7.3'`, `reopen: true`, `appEntries` equal to `WINDOWS_APP_ENTRIES`; `state.json` parses to include `autoTried: '0.7.3'`.
- **T8** T7 then a new `UpdateService` on the same home and `start()`: `status()` is `ready`; `installAtStart(5)` is `false`; `spawnWindowsHelper` still called once in total.
- **T9** T8 then `requestRestart()` + `onWillQuit(6)` on the second service: the helper is called (a quit-time install ignores `autoTried`).
- **T10** `state.json` holding `{ "autoTried": "0.7.2" }` before `start()` with `0.7.3` staged: `installAtStart` is `true` (a different version is tried).
- **T11** T3 setup with `autoUpdate` false: `status()` is `{ kind: 'off', current: '0.7.2' }`; `installAtStart(1)` and `installOnRelaunch()` are `false`.
- **T12** `last-result.json` `{ version: '0.7.3', outcome: 'unverified', step: 'version' }` and the T3 setup: `status().kind` is `'unverified'`; `installAtStart(1)` is `false`.
- **T13** Mac rig with `<home>/updates/0.7.3/Claunes Agents.app` and `staged.ok`: `start()` leaves `idle`; `installAtStart(1)` and `installOnRelaunch()` are `false`; neither helper is called.
- **T14** `spawnWindowsHelper` mocked to throw: `installAtStart(1)` is `false`, does not throw, `state.json` still holds `autoTried`; a following `onWillQuit` without `requestRestart` does not reopen (`reopen` was reset: the second call's input, if any, has `reopen: false`).
- **T15** a directory named `state.json` in `<home>/updates/` (so the write fails): `installAtStart(1)` is `false` and `spawnWindowsHelper` is not called.
- **T16** T3 setup, then `check(true)` with `gh` answering `v0.7.3`: `gh` is never called with `release` (no second download).
- **T17** T3 setup: `installOnRelaunch()` is `true`; `readdirSync(home/updates)` has no `state.json` (nothing written); then `onWillQuit(7)` starts the helper with `reopen: true`; a second service on a home whose `state.json` holds `autoTried: '0.7.3'`: `installOnRelaunch()` is `false`; with no staged update (`idle`): `false`.
- **T18** source order (`readFileSync('src/main/index.ts','utf8')`): `startUpdates()` < `installAtStart(process.pid)` < `getDb()` (first occurrences inside `function main()`), and the `second-instance` line contains `installOnRelaunch()` and `mainWindow() === undefined`.
Mutation: in `installAtStart` drop the `autoTried !== current.version` comparison: **T8** fails (it would spawn a second time).

## Smoke

`npm test`, `npm run typecheck`, `npm run build`; `node scripts/build-windows.mjs` then `node scripts/smoke-windows.mjs latest <port>` with a scratch `CLAUNES_HOME` and `CLAUNES_TEST_COPY=1`
(Settings > Updates still reads `This copy does not update itself: it is a test copy.`, the test copy never reaches the new code: `unsupported`). Never touch `CLAUNES_AGENTS_APP`, the real
`%LOCALAPPDATA%\Programs` or the real `~\.claunes`.

## Manual steps for waldo and Gunter

- **M1 (Gunter, first install of the release with this slice):** the running version does not have the new triggers, so use **Restart now** (or Quit from the menu) once; it installs through the old path.
- **M2 (Gunter, the update after that):** wait for `Update X ready`, close the window (do not quit), launch Claunes Agents again from the Start menu: with no busy session the app quits and
  reopens on the new version within about 15 s (`~\.claunes\logs\claunes-<date>.log`: `update helper started`; `update-helper.log`: `installed (done)`). With a busy session the usual quit dialog shows;
  Cancel leaves everything as it was.
- **M3 (Gunter):** with an update ready, end the app from Task Manager, start it: it reopens on the new version once; if the swap is made to fail, the next start opens normally with `Update X ready`.

## User guide and changelog

`docs/user/updates.md`: in "What it is" replace `If you do nothing, it installs at your next quit, without reopening the app.` by `If you do nothing, it installs at your next quit, without reopening the app. On Windows it also installs the next time Claunes starts, and when you open Claunes again after closing its window while the update is ready; it then reopens by itself.` In "How to use it" step 3, after `or just keep working: the update installs at your next quit.` add `On Windows, closing the window does not quit Claunes: open it again and the update installs, or choose Quit.` (Writing for users: no file names or state words.)
`CHANGELOG.md` under `## Unreleased`: `- Fixed: on Windows a downloaded update is now installed the next time Claunes starts, and when you open Claunes again after closing its window, instead of waiting for a quit that never came.`

## Files

Owns `tests/updatesStartInstall.test.ts`. Edits `src/main/updates/service.ts` (B1-B5), `src/main/index.ts` (B6, two spots), `docs/user/updates.md`, `CHANGELOG.md`, `docs/SDK-FACTS.md` (probe 1),
`README.md` (the slice 118 paragraph, one sentence: a staged update also installs at start and on a relaunch with no window open), `docs/slices/STATUS.md`.

## Done when

README rules, the `STATUS.md` row, the review by `claunes-reviewer`, then land. Probe 1 before coding; M1-M3 are Gunter's and waldo's.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1 (the missing helper log).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
