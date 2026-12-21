---
slice: 199
title: Windows update helper spawn fix
parts: 199a, 199b
depends: 194
owns.199a: tests/updatesWindowsSpawn.real.test.ts, scripts/probe-helper-survives.mjs
edits.199a: src/main/updates/helperWindows.ts, tests/updatesWindowsHelper.test.ts
owns.199b: tests/updatesNoResult.test.ts
edits.199b: src/main/updates/service.ts, src/main/ipc/updates.ts, src/shared/contracts.ts, src/renderer/src/updates/updateText.ts, src/renderer/src/updates/UpdatesCard.tsx, tests/updateTextWindows.test.ts, docs/user/updates.md, CHANGELOG.md
---

# Slice 199: Windows update helper spawn fix

`queued`, not approved yet: choices by Gunter on 2026-12-20; waldo approves by merging PR #139 (then P1-P10 get their numbers in `DECISIONS.md`). Depends on: 194 (done).
Nothing else edits the helper files now. Decisions: 1351 (update after quit), slice 118 B10, slice 130 B10/B11, slice 174 B3/B4, slice 193 B5/P6; P1-P10 below. Owns: see the frontmatter.
Two parts: 199a, then 199b.

## Goal

On Windows the update helper really runs: after a quit or a restart the new version is copied into the app's folder. Today
`spawnWindowsHelper` starts `powershell.exe` with `detached: true`, and on this Windows 11 PC (build 26300) PowerShell then exits right away
with code 0 without running one line; without `detached` it runs, but Node puts it in a job that ends it when Dozer exits. Nothing gets
installed, and nothing shows that it failed. 199a starts the helper in two stages: a short launcher PowerShell (not detached) starts the real
helper with `Start-Process` and exits, so the helper is no child of Dozer; a real spawn test proves that the script runs. 199b detects a helper that left no trace, and on Windows a failed install shows how to install by hand, with a
button that opens the staged folder. Out of scope: any other change to the helper script than B2a (the check that the app has exited), the Mac helper, the download and verification, and
the quit behaviour of decision 22 (closing the window keeps Dozer running).

## Verified against the code (2026-12-20 and 2026-12-21, dfef481b)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `spawnWindowsHelper` spawns `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand <b64>` with `{ detached: true, windowsHide: true, stdio: 'ignore', env: childEnv }`, then `child.unref()` | `src/main/updates/helperWindows.ts:199-215` (`detached: true` at 208) | 199a removes `detached: true` and keeps everything else |
| The unit test asserts `detached: true` | `tests/updatesWindowsHelper.test.ts:242-253` | 199a changes the assertion to "no `detached` key" |
| No test starts the helper the way the app does: the real tests use `spawnSync` without `detached` | `tests/updatesWindowsHelper.real.test.ts:31,112`, `tests/updatesWindowsElevate.real.test.ts:42,67` | 199a adds a real test through `spawnWindowsHelper` itself |
| Spawn matrix on this PC (Windows 11 Pro 10.0.26300, Node 24.22.3), the real script in test mode on temp folders, fake `Dozer.exe` without version, pid 999999: `detached`+`stdio:'ignore'`: exit 0, no log; `detached`+`stdio:'pipe'`: exit 0, no log, no output; not detached + `'ignore'`: exit 1 (`unverified`), log written; `detached` without `-WindowStyle Hidden`: exit 0, no log; `detached`, trivial `[IO.File]::WriteAllText`: exit 0, no file (with `-EncodedCommand` and with `-Command`, small and full environment); `cmd.exe /c echo` with `detached`: exit 0, file written | session of 2026-12-20, scratch scripts under `%TEMP%` (removed) | The fault is `detached` with `powershell.exe`, not the script, not `-WindowStyle Hidden`, not the environment |
| The generated script with the real paths parses without errors (`[Parser]::ParseFile`) and its `-EncodedCommand` is 23 552 characters (< `ENCODED_LIMIT` 30 000) | same session | The script itself needs no change |
| Real copy: the log says `update helper started` (version 1.0.2) at 11:59:53 and 12:09:19 UTC, and there is no `<home>\logs\update-helper.log` and no `<home>\updates\last-result.json`; `Programs\Dozer\Dozer.exe` is still FileVersion 1.0.0 | `~/.dozer/logs/dozer-2026-12-20.log`, `ls ~/.dozer/logs ~/.dozer/updates`, `(Get-Item …).VersionInfo` | Same symptom as the matrix: the helper was spawned and ran nothing |
| This session's shell is in a Windows job (`IsProcessInJob` = True), and a child it starts without `detached` dies with its parent; output from a Dozer Terminal tab showed the same | session of 2026-12-20 | A survival probe must start its run through `explorer.exe` (outside any job), as the helper's own `Reopen` does |
| Probes started through `explorer.exe` (outside Dozer), a throwaway Electron main spawning `powershell.exe` with `{ windowsHide: true, stdio: 'ignore', env: <five variables> }` and `unref()`: Electron exits at once → `PROBE survived: no`; Electron waits 10 s → `yes` (PowerShell runs, and is killed when Electron exits: Node/libuv puts a non-detached child in a kill-on-close job); two stages (that PowerShell runs `Start-Process … -WindowStyle Hidden` with the real work and exits; Electron exits after 2.2 s) → `yes` | session of 2026-12-20, scratch `probe-helper-survives.mjs`, `probe-delay.mjs`, `probe-twostage.mjs` under `%TEMP%` | Neither `detached` nor plain non-detached works; two stages do (P1) |
| Two stages with the real helper script (test mode, temp folders, pid 999999, fake exe) in the variable `DOZER_HELPER_SCRIPT` of the launcher, which passes `-EncodedCommand $env:DOZER_HELPER_SCRIPT` to `Start-Process`; Electron exits at once → `update-helper.log` ends with `unverified (version)` and `last-result.json` holds `"outcome": "unverified"` | same session, `probe199-real-*` under `%TEMP%` | The helper's command line is the same as today, so the elevation of slice 130 (which reads `-EncodedCommand` from its own command line) is unchanged (P9) |
| First run of the real packaged app (version 1.0.3 in a scratch folder, an update 1.0.4 staged, scratch `DOZER_HOME`; **Restart now** twice): attempt 1 wrote `update-helper.log` with `update helper: pid …` and, one second later, `waited (wait)` (outcome `waited`, exit 3) although the app was gone; attempt 2 logged `update helper started` in the app log and wrote nothing at all | `<scratch>\home\logs\update-helper.log`, `…\dozer-*.log` (scope `updates`), 2026-12-20 20:16 and 20:18 UTC | Two more faults, B1 and B2a. The two-stage start itself works (a log exists for the first time) |
| `Get-Process -Id` still finds a process that has exited while another process holds a handle to it (`HasExited` is `True`); Chromium's child processes hold such a handle to the browser process | same session: `Get-Process Dozer` listed killed scratch pids with `HasExited` True while `Win32_Process` listed none; harness trial 5 below | B2a: the helper asks `HasExited`, not only whether the pid is found |
| Harness (a throwaway Electron app with a hidden window, started through `explorer.exe`, calling the real `spawnWindowsHelper` with its own `process.pid` and `app.exit(0)` right after; fake staged exe, so the run ends `unverified`): before the fixes 8 trials gave 6 × `unverified/version`, 1 × `waited/wait` (after 0 s), 1 × a slow exit of 38 s; after B1 and B2a 12 trials gave 12 × `unverified/version` | session of 2026-12-20/21, harness under `%TEMP%` (removed) | B1 and B2a are measured fixes. The launcher race of B1 was not reproduced on its own (every trial, also before, logged at least the first line); B1 closes it by construction |
| Full run with the packaged app (1.0.3 with the fixes, in `C:\Users\Gunte\dozer-update-test\apps\Dozer`, 1.0.4 staged; **File > Exit**, no **Restart now**): `update-helper.log`: `the app has exited`, `copied`, `set aside`, `in place`, two × `moved to the Recycle Bin`, `installed (done)`; `last-result.json` `installed/done`; `Dozer.exe` is 1.0.4 | `<scratch>\home\logs\update-helper.log`, 2026-12-21 06:15 UTC | The fixed start installs for real. Not covered: `Programs\Dozer` itself (M2), the administrator-permission path, **Restart now** (reopen) |
| The Windows app menu has **File > Exit**, no **Quit** | Gunter, 2026-12-21 | The guide text names `File > Exit` |
| An environment variable holds at most 32 767 characters; the launcher command with the script inside would be about 63 000 (over the 32 767 of a command line) | Windows `SetEnvironmentVariable` and `CreateProcess` limits; `ENCODED_LIMIT` 30 000 at `helperWindows.ts:6` | The script goes through `DOZER_HELPER_SCRIPT`; `ENCODED_LIMIT` keeps it under both limits |
| `startWindowsHelper(pid, version)` returns `true` after `spawnWindowsHelper` returned, `false` after logging its error | `src/main/updates/service.ts:375-392` | 199b writes `helperStarted` right after a `true` |
| `State` holds `skipped`, `check`, `autoTried`; `writeState` keeps the file's `autoTried` unless the state has its own | `service.ts:45-49`, `service.ts:411-423` | 199b adds `helperStarted` and keeps it the same way |
| `start()` reads `last-result.json` (then deletes it), maps `unverified` and `failed`, then makes a staged folder `ready` only while the status is `idle` | `service.ts:100-124`, `readLastResult` at `service.ts:426-441` | 199b adds the no-result case between the `failed` branch and the `off` branch |
| `onWillQuit` starts the Windows helper when the status is `ready`; `installAtStart` starts it at app start | `service.ts:341-347`, `service.ts:160-169` | Both go through `startWindowsHelper`, so one write there covers both |
| `install-failed` is in `UpdateStatus` with `version` and `step`; a later check replaces it (slice 193 B5) | `src/shared/contracts.ts:771-772`, `service.ts:110-113` | 199b reuses the kind with step `no-result`; P6 keeps the replacement |
| `updateLineText(status, timeZone, windows)` returns for `install-failed`: `The update to ${version} failed. Your current version still works; Check now tries again.`; `sidebarLine` returns `Update ${version} failed` | `src/renderer/src/updates/updateText.ts:38-39,60` | 199b changes only the Windows line |
| `UpdatesCardView` shows **Restart now** only for `ready`, and gets the line as a prop; `UpdatesCard` knows Windows from `isWindowsRenderer` | `src/renderer/src/updates/UpdatesCard.tsx:21-57`, import at line 5 | 199b adds **Show update folder** the same way |
| `DozerApi['updates']` has `status`, `check`, `restart`; handlers in `updatesHandlers` | `contracts.ts:1020-1026`, `src/main/ipc/updates.ts:8-23` | 199b adds `showFolder()` (contracts are add-only) |
| Electron's `shell.openPath` is already used for folders (resolves `''` or an error message) | `src/main/files/service.ts:29,460` | `showFolder` uses `shell.openPath` |
| The app has no viewer for the guide: the guide is served only to sessions by the help server | `src/main/help/{guide,server}.ts`; no guide link in `src/renderer/src` (`grep -rn "openGuide\|docs/user" src/renderer/src`: no hit) | The message names the guide page in text (P4) |
| A test copy may not update (`windowsUpdateRefusal` reason `test`) | `src/main/updates/windowsAppFolder.ts:40` | Probe 1 is a plain Electron script, not a test copy of Dozer |

## Probes (199a, step 1, before any code)

1. **The helper outlives the app** (`scripts/probe-helper-survives.mjs`, new, 199a). Usage: `node scripts/probe-helper-survives.mjs`; the coder runs it
   from the session. It makes a temp folder under `os.tmpdir()` with a throwaway Electron main and a `run.cmd`, and starts `run.cmd` through
   `%SystemRoot%\explorer.exe`, so the run is outside the session's job. `run.cmd` starts the repo's `node_modules\electron\dist\electron.exe` on that
   main. The Electron main does exactly what the fixed `spawnWindowsHelper` does (B1: the launcher, `DOZER_HELPER_SCRIPT`, the same options and
   environment), with as helper script `Start-Sleep 5; [IO.File]::WriteAllText('<tmp>\survived.txt','ok')`, and calls `app.exit(0)` when the launcher
   exits (at most 10 s). The probe waits up to 40 s for `survived.txt` and prints exactly one line: `PROBE survived: yes` (exit 0) or
   `PROBE survived: no` (exit 1). It writes only under its own temp folder and deletes it at the end (temp data, like decision 80's run files).
   A console window of `run.cmd` may flash.
   - `yes`: go on with B1. The run of 2026-12-20 with a scratch copy said `yes`.
   - `no`: stop. Do not try another way to start the helper; report to the session with the probe output.

## Behaviour

### 199a: the spawn

**B1. Two stages, and the app waits for the launcher** (`spawnWindowsHelper` in `src/main/updates/helperWindows.ts`). `encoded` (the UTF-16LE base64 of `windowsHelperScript(rest)`)
and the `ENCODED_LIMIT` check stay. The child environment is the five variables of today plus `DOZER_HELPER_SCRIPT` = `encoded`. The launcher is run with
`spawnSync(<absolute powershell.exe>, ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', <UTF-16LE base64 of WINDOWS_LAUNCHER_SCRIPT>], { windowsHide: true, stdio: 'ignore', env: childEnv, timeout: LAUNCHER_WAIT_MS })`
with `export const LAUNCHER_WAIT_MS = 15_000`: no `detached` key, and the app does not go on (and so cannot exit) before the launcher has started the helper. The launcher is a
child of the app; one that is still starting when the app exits is ended with it, which is the second fault of the first scratch run. The helper itself is not waited for.
When `spawnSync` returns `error`, log `error updates 'the update helper did not start' { error }` and return; when `status !== 0`, log
`error updates 'the update helper launcher failed' { status }` and return; neither throws. Otherwise log `info updates 'update helper started' { version, reopen }` as today.
The doc comment says: `Two stages (slice 199): a detached powershell.exe exits 0 without running anything, and a non-detached one dies with the app; the launcher starts the helper with Start-Process and exits. The app waits for the launcher only.`

**B2. The launcher** (new exported constant in `helperWindows.ts`), exactly this TypeScript:
```ts
export const WINDOWS_LAUNCHER_SCRIPT = "Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe') -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-WindowStyle','Hidden','-EncodedCommand',$env:DOZER_HELPER_SCRIPT"
```
So the helper runs as `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand <encoded>`, the command line of today. Besides B1, B2 and B2a
nothing in `helperWindows.ts` changes (`validate`, the elevation, `recycleInUpdatesCommand`, every other line of the script). `spawnWindowsHelper` still passes no
`DOZER_TEST_*` variable.

**B2a. The app has exited** (`windowsHelperScript`, script text). A new line after `function Recycle …`: `$wait = ${WINDOWS_HELPER_WAIT_S}` and
`function AppAlive { $p = Get-Process -Id ([int]$appPid) -ErrorAction SilentlyContinue; return [bool]($p -and -not $p.HasExited) }`. Both places that ask whether the app still runs use it:
in `Refuse`, `if (-not (AppAlive)) { Reopen }`; in step 1, after the existing `Wait-Process …` line, the line
`$until = [DateTime]::UtcNow.AddSeconds($wait); while ((AppAlive) -and [DateTime]::UtcNow -lt $until) { Start-Sleep -Milliseconds 250 }` (so a `Wait-Process` that returns early does not end the wait), and
`if (AppAlive) { Result 'waited' 'wait'; exit 3 }`. The `Wait-Process` calls stay.

### 199b: no trace and install by hand

**B3. `helperStarted`** (`service.ts`). `State` gets `helperStarted?: string`. `readState` reads it like `autoTried` (a string or absent). `writeState`
keeps the file's `helperStarted` unless the state has its own key, exactly as for `autoTried`. In `startWindowsHelper`, right after
`spawnWindowsHelper` returned (before `return true`), write `{ ...this.readState(), helperStarted: version }`. A failed write does not change the return value.

**B4. No result at start** (`start()`). After `readLastResult()`:
- `result` present (any outcome): clear `helperStarted` (write the state without the key), then the existing branches as today.
- `result` absent, platform `win32`, `helperStarted` is a version `X.Y.Z` and `isNewer(helperStarted, this.deps.current)`: log
  `info updates 'the update helper left no result' { version }`, clear `helperStarted`, set
  `{ kind: 'install-failed', current, version: helperStarted, step: 'no-result' }`. No `skipped` is written (like slice 193 B5).
- `result` absent and `helperStarted` not newer than the current version (the install worked, or an older value): clear `helperStarted`, nothing else.
- On the Mac `helperStarted` is never written, so nothing changes there.

**B5. A later check replaces it** (P6). As for `install-failed` today: the next check (after 60 s, or **Check now**) sets `ready` again when the version
is still staged, and the next quit or **Restart now** tries again.

**B6. The Windows line** (`updateLineText` in `src/renderer/src/updates/updateText.ts`). For `install-failed` with `windows === true`, for every `step`
(`no-result` and the helper's own steps), the line is exactly:
`The update to ${version} did not install. Quit Dozer, then copy the folder ${version}\Dozer over your Dozer folder. See Updates in the guide.`
With `windows === false` the line stays `The update to ${version} failed. Your current version still works; Check now tries again.`
`sidebarLine` stays `Update ${version} failed` on both platforms.

**B7. Show update folder** (`UpdatesCardView`). Prop `windows: boolean` and `onShowFolder(): void`. When `status.kind === 'install-failed'` and
`windows`, a button `Show update folder` follows the line, like **Restart now** for `ready`. `UpdatesCard` passes `isWindowsRenderer()` and a handler
that calls `api.updates.showFolder()` and puts `ipcMessage(e)` in the card's `error` on a rejection.

**B8. `updates.showFolder()`** (`src/main/ipc/updates.ts`, `UpdateService.updateFolder()` in `service.ts`). `updateFolder(): string` returns
`join(this.updatesDir, version)` when the platform is `win32`, the status is `install-failed` and that folder exists; otherwise it throws
`No update folder to show.`. The handler calls `shell.openPath(folder)` and throws its message when it resolves to a non-empty string. Without a
service it throws `No update folder to show.`.

## Interfaces

```ts
// src/shared/contracts.ts, DozerApi['updates'] (add-only)
/** Slice 199: Windows only; opens <home>\updates\<version> in Explorer while the status is install-failed. Rejects `No update folder to show.` otherwise. */
showFolder(): Promise<void>

// src/main/updates/service.ts
interface State { skipped?: string; check?: string; autoTried?: string; helperStarted?: string }
updateFolder(): string

// src/renderer/src/updates/UpdatesCard.tsx
export interface UpdatesCardViewProps { /* existing */ windows: boolean; onShowFolder(): void }
```

```
node scripts/probe-helper-survives.mjs      # prints PROBE survived: yes|no; exit 0|1
```

## Decisions

Follows 1351 (update is a folder swap after quit), slice 118 B10 (helper environment, no wait), slice 130 B10/B11 (elevation reads its own
`-EncodedCommand`: unchanged, the command line stays the same), slice 174 B3/B4 (`autoTried`, unchanged), slice 193 B5/P6 (`install-failed` replaced by
the next check). Choices made by Gunter on 2026-12-20 (to be confirmed by waldo before release):

- **P1** Start the helper in two stages: a launcher PowerShell, not detached, starts the helper with `Start-Process` and exits. (The first answer, "without `detached`", was replaced after the probes of 2026-12-20 showed that a non-detached child dies with Electron.) Probe 1 first; when it says `no`, the coder stops and reports.
- **P9** The helper script reaches the launcher in the environment variable `DOZER_HELPER_SCRIPT`, not on its command line and not in a file, so the helper's own command line, and with it the elevation, stays as it is.
- **P10** (Gunter, 2026-12-21, after the first scratch run) The app waits for the launcher (`spawnSync`, 15 s at most) and the helper counts an app with `HasExited` as gone (B1, B2a). Both were found by running the packaged app for real, which the real test cannot do; the script change is allowed although the spec first said the script stays as it is.
- **P2** A real test starts the helper through `spawnWindowsHelper` itself (Windows only, in the Windows CI job) and waits up to 30 s for `last-result.json`.
- **P3** Windows users stuck on a broken helper also get a message in the app, not only a guide note.
- **P4** The message is text plus a button `Show update folder` that opens `<home>\updates\<version>` in Explorer.
- **P5** Shown for both a failed install and a helper that left no result (`install-failed`, step `no-result`).
- **P6** Detected with a new `helperStarted` field in `updates/state.json`, written after every successful spawn (quit and start).
- **P7** The message stays until the next check, as `install-failed` does today.
- **P8** The Windows line reads `The update to <version> did not install. Quit Dozer, then copy the folder <version>\Dozer over your Dozer folder. See Updates in the guide.`; two parts, 199a then 199b.

## Tests (Red first)

### 199a

- `tests/updatesWindowsHelper.test.ts` (the mock of `node:child_process` replaces `spawnSync`, returning `{ status: 0 }`; existing case at line 242): `spawnWindowsHelper(...)` → the file is the absolute `powershell.exe`; the last argument decodes (base64, UTF-16LE) to `WINDOWS_LAUNCHER_SCRIPT`; `options.env.DOZER_HELPER_SCRIPT` decodes to `windowsHelperScript(...)` of the same input; `options.env` has exactly the keys `SystemRoot`, `PATH`, `DOZER_HELPER_SCRIPT` and those of `LOCALAPPDATA`, `USERPROFILE`, `TEMP` that were set; `windowsHide: true`, `stdio: 'ignore'`, `timeout: 15000`, `'detached' in options` is `false`. Rename the case to `starts the launcher powershell.exe, hidden, not detached, with the helper in DOZER_HELPER_SCRIPT`. The two other cases of the block that read `spawn.mock.calls` and the 30 000-character case read `options.env.DOZER_HELPER_SCRIPT` instead of the last argument.
- same file: `waits for the launcher (spawnSync), so the app cannot exit before it has started the helper; a failed launcher is logged, not thrown`: `{ status: 1 }` and `{ status: null, error: new Error('spawn ENOENT') }` → `spawnWindowsHelper` does not throw, `spawnSync` called twice.
- same file: `the helper counts an exited app as gone even while a handle to it is still held (HasExited), and polls after Wait-Process`: the script contains `function AppAlive` and `-not $p.HasExited`, no `if (Get-Process -Id ([int]$appPid)`, holds `if (AppAlive) { Result 'waited' 'wait'; exit 3 }`, and its `Wait-Process -Id` of step 1 comes before `while ((AppAlive)`.
- `tests/updatesWindowsHelper.test.ts`: `WINDOWS_LAUNCHER_SCRIPT` contains `Start-Process` and `-WindowStyle Hidden`, and ends with `'-EncodedCommand',$env:DOZER_HELPER_SCRIPT`.
- `tests/updatesWindowsSpawn.real.test.ts` (new, `describe.skipIf(process.platform !== 'win32')`), case `runs the script when started like the app`: temp root under `os.tmpdir()` with `home\updates\7.7.7\Dozer\Dozer.exe` (a text file, so no version) and `target` = `<root>\apps\Dozer` holding `Dozer.exe`; pid of a child `process.execPath -e 0` that has exited; call the real `spawnWindowsHelper({ app: 'Dozer', pid, staged, target, version: '7.7.7', reopen: false, home, appEntries: [...WINDOWS_APP_ENTRIES], env: process.env })`; poll every 250 ms up to 30 s → `home\updates\last-result.json` holds `"outcome": "unverified"` and `"step": "version"`, and `home\logs\update-helper.log` holds `unverified (version)`; the target still holds its `Dozer.exe` unchanged. (No test switch is passed: `unverified` stops before step 3, so nothing is recycled, and `reopen: false` starts nothing.)
- **Mutation 199a:** put `detached: true` back in `spawnWindowsHelper` (as `spawnSync` option): `runs the script when started like the app` fails (no `last-result.json` after 30 s) on the Windows job, and the unit case fails on every platform. A second mutation: change `-not $p.HasExited` to `$true` in `AppAlive`: the `counts an exited app as gone` case fails.
- The real test cannot prove survival after the parent exits (vitest stays alive while it polls): that is probe 1.

### 199b

New file `tests/updatesNoResult.test.ts`, with the mocks and rig of `tests/updatesStartInstall.test.ts` (copy them: the rig is not exported), platform `win32`, current `1.0.0`:

- **N1** `installAtStart(4242)` with `1.0.2` staged → `true`; `state.json` holds `"helperStarted": "1.0.2"` and still `"autoTried": "1.0.2"`.
- **N2** `onWillQuit(7)` with status `ready` 1.0.2 → `state.json` holds `helperStarted` `1.0.2`.
- **N3** `spawnWindowsHelper` mocked to throw, `installAtStart(1)` → `false`; `state.json` has no `helperStarted`.
- **N4** `state.json` `{ "helperStarted": "1.0.2" }`, no `last-result.json`, new service `start()` → `status()` is `{ kind: 'install-failed', current: '1.0.0', version: '1.0.2', step: 'no-result' }`; `state.json` has no `helperStarted`; no `skipped`.
- **N5** N4 setup with `last-result.json` `{ version: '1.0.2', outcome: 'failed', step: 'copy' }` → status `install-failed` step `copy`; `helperStarted` cleared.
- **N6** `{ "helperStarted": "1.0.0" }` (equal to current) → status not `install-failed` (`idle` or `ready`); `helperStarted` cleared.
- **N7** N4 setup on platform `darwin` → status not `install-failed`.
- **N8** after N4, `check(true)` with the fake `gh` reporting 1.0.2 and the folder still staged → status `ready` 1.0.2.
- **N9** after N4, `updateFolder()` → `join(home, 'updates', '1.0.2')`; with status `ready` it throws `No update folder to show.`; on `darwin` it throws the same.
- `tests/updateTextWindows.test.ts`: `updateLineText({ kind: 'install-failed', current: '1.0.0', version: '1.0.2', step: 'no-result' }, TZ, true)` → the B6 Windows text exactly; same with step `copy` → same text; with `windows === false` → the existing Mac text; `sidebarLine` → `Update 1.0.2 failed`.
- `tests/updateTextWindows.test.ts` (render `UpdatesCardView` as the existing card tests do): `install-failed` + `windows: true` → a button named `Show update folder`, clicking it calls `onShowFolder` once; `windows: false` → no such button; `ready` + `windows: true` → no such button.
- **Mutation 199b:** in `start()`, drop the `isNewer(helperStarted, current)` test: N6 fails (status becomes `install-failed`).

## Smoke

199a: `npm test`, `npm run typecheck`, `npm run build` on this Windows PC; the Windows CI job runs the real test. Then
`DOZER_HOME=<scratch> node scripts/smoke-windows.mjs latest <port>` (scratch `DOZER_HOME`, test copy, hidden window, stops only its own pid): the
test copy starts and shows its banner. A test copy never updates (refusal `test`), so the install itself is M2.

199b: same commands, then the smoke-windows test copy with a scratch `DOZER_HOME`: Settings > Updates shows `This copy does not update itself: it is a test copy.`
(unchanged). The new line and button are covered by the render tests; the real copy is M2.

### Manual steps (Gunter or waldo)

- **M1 (done 2026-12-20/21, repeat before the release if `helperWindows.ts` changed again): the scratch install.** Two builds of the branch with `package.json` temporarily on 1.0.3 and 1.0.4 (`node scripts/build-windows.mjs`; the build needs a real `node_modules` in the worktree, not a junction: a junction left the Copilot SDK's dependencies out of `app.asar` and the app died at start with `Cannot find module 'vscode-jsonrpc/node'`). Build 1.0.3 goes to `<scratch>\apps\Dozer`; build 1.0.4 to `<scratch>\home\updates\1.0.4\Dozer` with a `staged.ok` holding `1.0.4`; `<scratch>\home\updates\state.json` holds `{ "autoTried": "1.0.4" }` so the app does not install at start (its reopen would use the real environment). A `.cmd` started from Explorer (not from a Dozer tab) sets `DOZER_HOME=<scratch>\home` and starts the app with `--user-data-dir=<scratch>\userdata`. In the app: **File > Exit** (not the window's close button: that keeps Dozer running, decision 22; not **Restart now**). Expect `update-helper.log` ending `installed (done)` and `Dozer.exe` 1.0.4.

- **M2 (after the release with 199a):** the copy on 1.0.0/1.0.2 cannot install that release itself (its own helper is the broken one): install it once by hand as the guide says. Then on the next release, choose File > Exit in Dozer and check that `Programs\Dozer\Dozer.exe` has the new version, and that `~/.dozer/logs/update-helper.log` ends with `installed (done)`.

## User guide and changelog

`docs/user/updates.md` (199b):
- In "The state line can also read", replace the `install-failed` bullet with: ``- `The update to <version> failed. Your current version still works; Check now tries again.`: the footer says `Update <version> failed`. On Windows the line reads `The update to <version> did not install. Quit Dozer, then copy the folder <version>\Dozer over your Dozer folder. See Updates in the guide.`, with a **Show update folder** button.``
- New section under Tips: `### Install an update by hand on Windows` with the steps: 1. Choose **File > Exit** (closing the window keeps Dozer running) and check in Task Manager that no `Dozer.exe` runs. 2. Open the folder `<your home>\.dozer\updates\<version>` (or use **Show update folder** before you quit). 3. Rename the folder of the app (usually `%LOCALAPPDATA%\Programs\Dozer`) to `Dozer.previous`. 4. Copy the folder `Dozer` from the update folder to where the app was. 5. Start Dozer; when the new version runs, move `Dozer.previous` to the Recycle Bin. And one sentence: `Dozer 1.0.0 to 1.0.2 cannot install the next version by themselves on Windows: install it once this way.`

`CHANGELOG.md`, under `## Unreleased`:
- 199a: `- On Windows, updates install again after a quit or a restart. If you run 1.0.0 to 1.0.2 on Windows, install this version once by hand: see Updates in the guide.`
- 199b: `- On Windows, when an update does not install, Settings > Updates says how to install it by hand and opens the update folder for you.`

## Files

- 199a owns `tests/updatesWindowsSpawn.real.test.ts`, `scripts/probe-helper-survives.mjs`; edits `src/main/updates/helperWindows.ts` (B1 only), `tests/updatesWindowsHelper.test.ts` (the one case), `CHANGELOG.md` (its line).
- 199b owns `tests/updatesNoResult.test.ts`; edits `src/main/updates/service.ts` (B3, B4, B8), `src/main/ipc/updates.ts` (one handler), `src/shared/contracts.ts` (one method, add-only), `src/renderer/src/updates/updateText.ts` (B6), `src/renderer/src/updates/UpdatesCard.tsx` (B7), `tests/updateTextWindows.test.ts`, `docs/user/updates.md`, `CHANGELOG.md` (its line).
- Shared: one `STATUS.md` row per part, one `docs/slices/README.md` row, a `docs/DEVELOPMENT.md` dev log line per part.

## Done when

The README rules hold, `npm test`, typecheck and build pass on Windows, the Windows CI job runs the real test green, probe 1 said `yes` (199a), the
`STATUS.md` row is `done`, `dozer-reviewer` returned LAND, then the coder lands (a collaborator: `gh pr merge --auto`, waldo approves).

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [ ] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions. (P1-P10 are Gunter's answers; waldo confirms them at release.)
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (Survival of the two-stage helper after the app exits: probe 1, already run once with a scratch copy.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
