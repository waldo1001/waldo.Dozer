---
slice: 130
title: Windows updates from any folder
parts: 130a, 130b
depends: 118
owns.130a: src/main/updates/windowsAppFolder.ts, tests/updatesWindowsFolder.test.ts
edits.130a: src/main/updates/version.ts, src/main/updates/instance.ts, src/main/updates/service.ts, src/shared/contracts.ts, src/renderer/src/updates/updateText.ts, tests/updatesVersionWindows.test.ts, tests/updateTextWindows.test.ts, README.md, docs/SDK-FACTS.md, docs/slices/STATUS.md
owns.130b: tests/updatesWindowsElevate.real.test.ts
edits.130b: src/main/updates/helperWindows.ts, src/main/updates/service.ts, tests/updatesWindowsHelper.test.ts, tests/updatesWindowsHelper.real.test.ts, tests/updatesWindowsStage.test.ts, README.md, docs/slices/STATUS.md
---

# Slice 130: Windows updates from any folder

`queued`, released by waldo 2026-12-01 (P1-P9 = decisions 1519-1527). Depends on: 118 (Windows updates, done). Decisions: 406-421 (slice 50), 1406-1414 (slice 118) stand except where the P-decisions below amend 1409 (which copy
updates), 1410 (sibling names) and 1413 (the unsupported line). Owns: see the frontmatter. Parts 130a (the app side), then 130b (the helper), never in parallel (P9).

## Goal

A Windows copy updates itself from Settings wherever the user put it: `%LOCALAPPDATA%\Programs\Claunes Agents`, `D:\Tools\Claunes`, or `C:\Program Files\Claunes Agents` (where waldo's copy
runs today; the install there asks once for administrator permission through UAC). The folder may have any name, as long as it holds only the app. When a copy may not update, Settings says why.

Out of scope, by name: the Mac (keeps `/Applications` only, P4); mapped network drives (a drive letter is treated as local; only `\\server\share` paths are refused); an installer or a
Start-menu shortcut; moving the app for the user; any change to the download, verify or release side of slice 118 (asset, `gh`, SHA-256, version probe).

## Verified against the code (2026-12-01, main at 7d626a6)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `updatesAllowed` on `win32` is true only when the exe lies under `windowsInstallDir(env)` = `<LOCALAPPDATA>\Programs\Claunes Agents` (case-insensitive) | `src/main/updates/version.ts:14-29` | Replaced by `windowsUpdateRefusal` (B1). |
| The service's Windows target is `windowsInstallDir(env) ?? APP_TARGET` | `src/main/updates/instance.ts:83` | Becomes `win32.dirname(exe)` (B3). |
| `updatesAllowed` has one more caller, Chrome, already short-circuited off on Windows | `src/main/sessions/singleton.ts:137` | Unchanged; `updatesAllowed` on `win32` now returns `false` (B1). |
| The service sets `{ kind: 'unsupported' }` when not `usable` (allowed and an asset exists for the arch) | `src/main/updates/service.ts:70,73-76,92-95` | Carries the refusal (B4). |
| `UpdateStatus` `unsupported` has no fields | `src/shared/contracts.ts:672` | Optional `reason` and `detail` added (add-only, B5). |
| The Windows unsupported line is `Updates only for the copy in %LOCALAPPDATA%\Programs\Claunes Agents.` | `src/renderer/src/updates/updateText.ts:30-31` | Replaced by the reason lines (B6). |
| `validate()` throws unless the target ends in `\Programs\Claunes Agents` | `src/main/updates/helperWindows.ts:34-37` | Any absolute local folder (B8). |
| The script checks the target against `$env:LOCALAPPDATA\Programs\Claunes Agents`; test mode requires LOCALAPPDATA under the temp folder | `src/main/updates/helperWindows.ts:77-81` | Target is the literal passed in; test mode requires the target under temp (B8). |
| Sibling and rename names are the literal `Claunes Agents.previous/.failed/.new` and `Rename-Item … 'Claunes Agents'` | `src/main/updates/helperWindows.ts:73-75,83,119,124,131` | Built from the target's leaf (B9). |
| Step 4 copy failure goes straight to `failed copy`; the script reopens the app only after success (step 8) | `src/main/updates/helperWindows.ts:102-111,143-144` | Access denied leads to elevation instead (B10); a refused UAC reopens the old app (B11). |
| `startWindowsHelper` passes home, pid, staged, target, version, reopen, env | `src/main/updates/service.ts:264-276` | 130b adds `appEntries` (B12). |
| Top-level entries of a packaged Windows copy: `Claunes Agents.exe`, `LICENSE.electron.txt`, `LICENSES.chromium.html`, `chrome_100_percent.pak`, `chrome_200_percent.pak`, `d3dcompiler_47.dll`, `dxcompiler.dll`, `electron_wer.dll`, `ffmpeg.dll`, `icudtl.dat`, `locales`, `resources`, `resources.pak`, `snapshot_blob.bin`, `v8_context_snapshot.bin`, `version`, `vk_swiftshader.dll`, `vk_swiftshader_icd.json`, `vulkan-1.dll` (19) | `ls builds/20261130-125146/win-unpacked` and `ls "$CLAUNES_AGENTS_APP"` (`C:\Program Files\Claunes Agents`, running 0.19.x): identical | `WINDOWS_APP_ENTRIES` (B2). Whether the running app adds files to its own folder: probe 1. |
| waldo's running copy lives in `C:\Program Files\Claunes Agents` | `echo $CLAUNES_AGENTS_APP` | Needs admin rights: the elevation of B10. |
| Elevation (`Start-Process -Verb RunAs`), reading `-EncodedCommand` back from `[Environment]::GetCommandLineArgs()`, and whether Explorer reopens un-elevated from an elevated process | not in `docs/SDK-FACTS.md` | Probes 2 and 3; M1. |

## Probes (before coding; answers go to `docs/SDK-FACTS.md`, section "Windows updates from any folder (slice 130)")

1. **130a step 1** (on this Windows PC): `node scripts/build-windows.mjs`, then `node scripts/smoke-windows.mjs latest <port>` with a scratch `CLAUNES_HOME`; after the smoke ends, list
   `builds\<stamp>\win-unpacked`. It must hold exactly the 19 names of `WINDOWS_APP_ENTRIES`. A new name: stop and ask waldo (it decides whether the list grows or the guard changes).
2. **130b step 1**: a PowerShell started as `powershell.exe -NoProfile -NonInteractive -EncodedCommand <b64>` finds `<b64>` as the element after `-EncodedCommand` in
   `[Environment]::GetCommandLineArgs()` (compare case-insensitively). Record the exact array. If it is not there, stop and ask waldo.
3. **130b, manual M1** (no UAC in CI): the elevated run works, and Explorer started from it opens the app un-elevated.

## Behaviour

### 130a: the app side

**B1. Which copy updates** (`windowsUpdateRefusal` in the new `src/main/updates/windowsAppFolder.ts`). Input `{ isPackaged, exePath, env, arch, entries }`; `dir = win32.dirname(win32.normalize(exePath))`.
The first matching check returns its refusal, otherwise `null`:
1. not `isPackaged` → `{ reason: 'unpackaged' }`
2. `isTestCopy(env)` → `{ reason: 'test' }`
3. `arch !== 'x64'` → `{ reason: 'arch', detail: arch }`
4. `isWindowsBuildFolder(dir)`: the leaf of `dir` is `win-unpacked` (case-insensitive) → `{ reason: 'build' }` (our own `builds\<stamp>\win-unpacked`, `builds\release\win-unpacked`, `dist\win-unpacked`)
5. `dir` starts with `\\` (UNC), or `dir` is a drive root (`win32.parse(dir).root === dir` or `dir + '\\'`) → `{ reason: 'location' }`
6. `entries === null` (the folder could not be read) → `{ reason: 'location' }`
7. an entry whose name (case-insensitive) is not in `WINDOWS_APP_ENTRIES` → `{ reason: 'foreign', detail: <the first such name, after sorting the foreign names with `a < b ? -1 : 1` on the original names> }`

`updatesAllowed` (`version.ts`) on `win32` returns `false` (its only Windows-relevant caller is Chrome, already off); `windowsInstallDir` and its tests are removed. darwin unchanged.

**B2. The app's own entries** (`windowsAppFolder.ts`): `export const WINDOWS_APP_ENTRIES: readonly string[]` = the 19 names of the verification table, in that order.

**B3. Instance** (`src/main/updates/instance.ts`, `startUpdates`). On `win32`: `entries = readdirSync(win32.dirname(exe))` (names only; any error → `null`),
`refusal = windowsUpdateRefusal({ isPackaged: app.isPackaged, exePath: exe, env, arch: process.arch, entries })`, `allowed = refusal === null`, `target = win32.dirname(exe)`, and the deps get
`refusal: refusal ?? undefined`. Log `info updates 'windows refusal' { reason, detail }` when not null. darwin unchanged (`APP_TARGET`, seams).

**B4. Service** (`service.ts`). `UpdateDeps` gains `refusal?: WindowsUpdateRefusal`. Every place that sets `{ kind: 'unsupported' }` (constructor, `start()`) sets
`{ kind: 'unsupported', ...(deps.refusal ?? {}) }`. Nothing else changes.

**B5. Contract** (`src/shared/contracts.ts`, add-only): the `unsupported` member becomes
`{ kind: 'unsupported'; reason?: 'unpackaged' | 'test' | 'arch' | 'build' | 'location' | 'foreign'; detail?: string }`. The Mac never sets them.

**B6. Wording** (`updateText.ts`, `updateLineText`). `unsupported` with `windows === true`: `This copy does not update itself: <reason text>.`, reason texts literally:

| reason | text |
|---|---|
| `build` | `it is a build from builds\` |
| `test` | `it is a test copy` |
| `unpackaged` | `it is not a packaged app` |
| `location` | `it lies in a drive root or on a network folder` |
| `foreign` | `its folder holds other files too (<detail>)` |
| `arch` | `there is no Windows release for <detail>` |

So e.g. `This copy does not update itself: its folder holds other files too (notes.txt).` With no `reason` on Windows: `This copy does not update itself.` The Mac line
(`Updates only for the copy in /Applications.`) and every other line are unchanged.

**B7. README** (the slice 118 paragraph, `README.md:487`): replace `Only that copy updates itself (builds under \`builds\\\` never do).` by: `Any folder works: the example above, another
drive, or C:\Program Files (which asks for administrator permission through UAC at each update); the folder must hold only the app, and builds (a folder named win-unpacked), a drive
root and a network folder never update. Settings > Updates says why a copy does not.` The `Expand-Archive … %LOCALAPPDATA%\Programs` example stays. The `Claunes Agents.previous` rollback
hint becomes `<folder>.previous` back to `<folder>`.

Between 130a and 130b landing, a copy outside `%LOCALAPPDATA%\Programs\Claunes Agents` downloads and stages, but the old helper refuses the target (`validate` throws, logged by
`startWindowsHelper`): no release between the two parts.

### 130b: the helper

**B8. Target guard** (`helperWindows.ts`). `validate()` (TS): `target` absolute, not starting with `\\`, not a drive root, leaf not `win-unpacked` (case-insensitive), else throw
`the update helper refuses this target`. `appEntries` non-empty, each a plain name (no `\ / : * ? " < > |`, not `.` or `..`), else throw `the update helper needs the app's entries`.
Script step 0 (inside the existing guard try/catch): drop `$local`/`$wantTarget`; the target is the literal. It must exist as a folder and not be a reparse point, else `refused target`, exit 4.
Test mode (`CLAUNES_TEST_COPY=1`): `Full $target` must start with the temp folder (as LOCALAPPDATA did), else `refused target`, exit 4. The staged check is unchanged.

**B9. Names from the leaf**: `$leaf = Split-Path $target -Leaf`; `$prev`, `$failed`, `$new` are `$target + '.previous' / '.failed' / '.new'`; the sibling check compares
`Split-Path $side -Leaf` with `$leaf + '.'` prefix; every `Rename-Item … -NewName 'Claunes Agents…'` uses `($leaf + '.previous')` and `$leaf`. The staged folder name stays `Claunes Agents`.

**B9a. App-files guard** (step 0, after B8): `$allowed` = the `appEntries` literals ∪ the top-level names of `$staged`; every top-level entry of the target (`Get-ChildItem -LiteralPath $target -Force`)
must be in `$allowed` (case-insensitive), else `Say ('foreign entry: ' + <name>)`, `refused target`, exit 4. The appEntries are written into the script as one `@('…','…')` array of `psQuote`d names.

**B10. Try, then elevate** (P2). `$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)`.
An access-denied error (`$_.Exception` or its `InnerException` is `[UnauthorizedAccessException]`) in step 3 (leftovers) or step 4 (copy), when not `$isAdmin`: recycle a partial `$new` if present
(errors only logged), `Say 'access denied: asking for administrator permission'`, then:
- `$encoded` = the element after `-EncodedCommand` (case-insensitive) in `[Environment]::GetCommandLineArgs()`; missing → `failed elevate`, exit 5.
- Test mode with `CLAUNES_TEST_ELEVATE_FILE` set (must lie under temp, else `refused target`, exit 4): write `$encoded` to that file (UTF-8, no BOM), `Result 'failed' 'elevate'`, exit 5 (no UAC in tests).
- Else `$p = Start-Process -FilePath <the absolute powershell.exe path> -Verb RunAs -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-WindowStyle','Hidden','-EncodedCommand',$encoded -Wait -PassThru`;
  `Say ('elevated run ended: ' + $p.ExitCode)`; `exit $p.ExitCode`. The elevated run is the same script: it writes the result file and log itself, and its own reopen does the reopen.
- An elevated run (`$isAdmin`) never elevates again: an access-denied there is the normal `failed recycle` / `failed copy`.
Access denied elsewhere (step 5 rename and later) stays the normal failure.

**B11. UAC refused** (P5). `Start-Process -Verb RunAs` throws (No, timeout, no admin account): `Say ('elevation refused: ' + message)`, `Result 'failed' 'elevate'`, then when reopen is `1`
the old app reopens through Explorer exactly as step 8, then exit 5. The stage stays; the app at its next start offers the same ready update and the next quit asks again (no skip).

**B12. Service** (`service.ts:startWindowsHelper`): passes `appEntries: [...WINDOWS_APP_ENTRIES]`. `HelperInput` gains `appEntries: string[]`.

Result steps after 130b: `refused` (target, stage, guard), `waited` (wait), `unverified` (version), `failed` (recycle, copy, rename, rollback, elevate), `installed` (done). Exit codes unchanged.

## Interfaces

```ts
// src/main/updates/windowsAppFolder.ts (130a)
export const WINDOWS_APP_ENTRIES: readonly string[]
export type WindowsUpdateRefusal = { reason: 'unpackaged' | 'test' | 'arch' | 'build' | 'location' | 'foreign'; detail?: string }
export function isWindowsBuildFolder(dir: string): boolean
export function windowsUpdateRefusal(input: { isPackaged: boolean; exePath: string; env: NodeJS.ProcessEnv; arch: string; entries: string[] | null }): WindowsUpdateRefusal | null
// src/shared/contracts.ts (130a, add-only)
| { kind: 'unsupported'; reason?: 'unpackaged' | 'test' | 'arch' | 'build' | 'location' | 'foreign'; detail?: string }
// src/main/updates/service.ts UpdateDeps (130a)
refusal?: WindowsUpdateRefusal
// src/main/updates/helperWindows.ts (130b)
type HelperInput = { pid: number; staged: string; target: string; version: string; reopen: boolean; home: string; appEntries: string[] }
```

## Decisions

Followed: 406-421, 1406-1408, 1410-1412, 1414. New, answered by waldo 2026-12-01; released as decisions 1519-1527 in order:

- **P1** Any folder holding the packaged exe updates itself, whatever its name, except our own builds (a folder named `win-unpacked`), a drive root and a network (UNC) path. Amends 1409.
- **P2** A folder the user cannot write (e.g. `C:\Program Files`): the helper tries un-elevated; on access denied while copying it starts itself again elevated (one UAC prompt) and that run does
  the swap and reopens the app through Explorer. The app writes nothing into the parent folder to test.
- **P3** Guard: the app folder may hold only the app's own top-level entries (the known list plus the new version's); anything else refuses the update and Settings names the first such entry.
- **P4** Windows only; the Mac keeps `/Applications` (406-421).
- **P5** UAC refused or timed out: result `failed` step `elevate`, exit 5, old app untouched and reopened after Restart now; the update stays ready and the next quit asks again.
- **P6** Settings line per reason: `This copy does not update itself: <reason>.` with the texts of B6. Amends 1413.
- **P7** README keeps `%LOCALAPPDATA%\Programs` as the example and says any folder works (Program Files asks for administrator permission at each update; the folder must hold only the app).
- **P8** ARM64 Windows: `there is no Windows release for <arch>`.
- **P9** Two parts, 130a (app side) then 130b (helper), not in parallel: b needs a's entries list and type.

## Tests (Red first)

130a, `tests/updatesWindowsFolder.test.ts` (pure, every host):
- `windowsUpdateRefusal({ isPackaged: true, exePath: 'D:\\Tools\\Claunes\\Claunes Agents.exe', env: {}, arch: 'x64', entries: [...WINDOWS_APP_ENTRIES] })` is `null`; same with `C:\\Program Files\\Claunes Agents\\…` and with entries in upper case.
- `isPackaged: false` → `unpackaged`; `env: { CLAUNES_TEST_COPY: '1' }` → `test`; `arch: 'arm64'` → `{ reason: 'arch', detail: 'arm64' }`; the order holds (unpackaged + test copy → `unpackaged`).
- `…\\builds\\20261201-101010\\win-unpacked\\Claunes Agents.exe` and `…\\dist\\WIN-UNPACKED\\x.exe` → `build`.
- `C:\\Claunes Agents.exe` → `location`; `\\\\server\\share\\Claunes\\Claunes Agents.exe` → `location`; `entries: null` → `location`.
- entries + `zeta.txt`, `notes.txt` → `{ reason: 'foreign', detail: 'notes.txt' }`.
- `WINDOWS_APP_ENTRIES` has the 19 names of the spec.
- service: `new UpdateService({ ...helpers deps, allowed: false, platform: 'win32', refusal: { reason: 'foreign', detail: 'a' } })` then `start()`: `status()` is `{ kind: 'unsupported', reason: 'foreign', detail: 'a' }`; without `refusal` it is `{ kind: 'unsupported' }`.
- `updatesAllowed({ …, platform: 'win32' })` is false for the former `%LOCALAPPDATA%` path (in `tests/updatesVersionWindows.test.ts`; its `windowsInstallDir` cases go).
`tests/updateTextWindows.test.ts`: each reason with `windows: true` gives its literal line of B6; no reason on Windows gives `This copy does not update itself.`; `windows: false` with a reason still gives the Mac line.
Mutation 130a: drop the case-insensitive compare in check 7: the upper-case entries test fails.

130b:
- `tests/updatesWindowsHelper.test.ts` (script text): `validate` accepts `D:\\Tools\\Claunes` and `C:\\Program Files\\Claunes Agents`, throws for `C:\\`, `\\\\s\\x`, `…\\win-unpacked`, a relative path, empty `appEntries`, an entry with `\\` or `..`; the script holds `$leaf`, no literal `'Claunes Agents.previous'`, no `LOCALAPPDATA`; the entries appear quoted; `-Verb RunAs` appears once, after the copy step and only behind `-not $isAdmin`; `GetCommandLineArgs` is used; the elevate-failure branch reopens through `explorer.exe` before `exit 5`; every test switch line holds `$testMode`, now also `CLAUNES_TEST_ELEVATE_FILE`; still no `Remove-Item` and no `rd /s`.
- `tests/updatesWindowsHelper.real.test.ts` (existing cases, `skipIf(process.platform !== 'win32')`): run with target `<tmp>\\Any Name` (not `Claunes Agents`): install works, `<tmp>\\Any Name.previous` recycled into the test Recycle folder; a foreign file `notes.txt` in the target = exit 4 `refused target`, target untouched; a target outside temp in test mode = exit 4.
- `tests/updatesWindowsElevate.real.test.ts` (new, win32 only, temp only): parent folder `<tmp>\\ro` with `icacls <tmp>\\ro /deny "<USERNAME>:(OI)(CI)(W,D,DC)"` (removed in `afterEach` with `/remove:d`); target `<tmp>\\ro\\App`; `CLAUNES_TEST_COPY=1`, `CLAUNES_TEST_ELEVATE_FILE=<tmp>\\elev.txt`: exit 5, result `failed` / `elevate`, the file decodes (base64 → UTF-16LE) to exactly the script; the target is untouched; with reopen 1 the log holds `opening`.
- `tests/updatesWindowsStage.test.ts`: the spawned helper input holds `appEntries` equal to `WINDOWS_APP_ENTRIES`.
Mutation 130b: remove `-not $isAdmin` from the elevate condition: the script-text test fails.

## Smoke

Both parts: `npm test`, `npm run typecheck`, `npm run build` on this Windows PC and in the Windows CI job. 130a: `node scripts/smoke-windows.mjs latest <port>` with a scratch
`CLAUNES_HOME` and `CLAUNES_TEST_COPY=1`: Settings > Updates reads `This copy does not update itself: it is a test copy.` Never touch `CLAUNES_AGENTS_APP` (`C:\Program Files\Claunes Agents`)
or the real `%LOCALAPPDATA%\Programs`.

## Manual steps for waldo and Gunter

- **M1 (after both parts and a release):** with the copy in `C:\Program Files\Claunes Agents`, wait for `Update X ready`, click Restart now: one UAC prompt; Yes → the new version opens un-elevated
  (Task Manager, column Elevated = No) and `update-helper.log` shows `access denied: asking for administrator permission` then `installed (done)`. Record in SDK-FACTS. If the admin account differs
  from the user (over-the-shoulder credentials), note where the old folder went (that account's Recycle Bin).
- **M2:** next update, click No in the UAC prompt: the old version reopens, Settings still shows the update ready; the next quit asks again.
- **M3:** copy the app to `D:\…\Anything` and to a folder with an extra `notes.txt`: the first updates without UAC, the second shows `… its folder holds other files too (notes.txt).`

## Files

130a owns `src/main/updates/windowsAppFolder.ts`, `tests/updatesWindowsFolder.test.ts`; edits `version.ts` (win32 branch, `windowsInstallDir` removed), `instance.ts` (B3), `service.ts`
(`refusal` dep, two status lines), `contracts.ts` (one member), `updateText.ts` (unsupported case), the two named tests, `README.md` (the slice 118 paragraph), `docs/SDK-FACTS.md` (probe 1), STATUS.
130b owns `tests/updatesWindowsElevate.real.test.ts`; edits `helperWindows.ts`, `service.ts` (`startWindowsHelper`, one field), the three named tests, `README.md` (the rollback hint, if 130a did not),
`docs/SDK-FACTS.md` (probe 2), STATUS.

## Done when

README rules, the `STATUS.md` rows, the review by `claunes-reviewer` for each part, then land. Probe 1 before 130a codes, probe 2 before 130b codes; M1-M3 are waldo's and Gunter's.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1 (entries at runtime, the encoded command, elevation).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
