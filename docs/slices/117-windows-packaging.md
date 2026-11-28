---
slice: 117
title: Windows packaging and launch
parts: 117a, 117b
depends: 113, 114a
owns.117a: tests/envWindows.test.ts, tests/windowWindows.test.ts
edits.117a: src/main/profiles/env.ts, src/main/index.ts, docs/slices/STATUS.md
owns.117b: scripts/build-windows.mjs, scripts/smoke-windows.mjs, scripts/lib/windowsBuilds.mjs, scripts/lib/windowsBuilds.d.mts, resources/icon.png, tests/buildWindows.test.ts, tests/smokeWindows.test.ts
edits.117b: electron-builder.yml, scripts/build-icon.sh, scripts/ci-windows.mjs, tests/npmScripts.test.ts, docs/SDK-FACTS.md, docs/WINDOWS-ROADMAP.md, CLAUDE.md, README.md, docs/slices/STATUS.md
---

# Slice 117: Windows packaging and launch

`queued`, released by Gunter for waldo 2026-11-26. Depends on: 113 (Windows install, Claude binary, Windows CI job) and 114a (private home). Decisions: 6, 40, 62, 80, 84, 444, 494 and the Windows
decisions 1298-1339 stand; 1340-1349 (P1-P10 below, in order) add to them. Owns: see the frontmatter. Parts 117a (main), then 117b (packaging). Fourth slice of the Windows port
(`docs/WINDOWS-ROADMAP.md`, row d); it also adds roadmap row g (P1).

## Goal

After this slice Gunter builds a Windows copy with `node scripts/build-windows.mjs`, unzips or opens `builds\<stamp>\win-unpacked\` and starts
`Claunes Agents.exe`: it has the Claunes icon, a native title bar and no menu bar (Alt shows it), and its Claude sessions get the Windows system variables
they need. The report-only Windows CI job also packages and smoke-launches a test copy.

Out of scope, by name (P1): Cmd→Ctrl shortcuts and the ⌘ labels, a taskbar badge instead of the Dock badge, "Keep Mac awake" wording, fonts (new roadmap
row g); signing, an installer and updates (row e); Claude in Chrome and auto-update on Windows (both stay off: `updatesAllowed` requires `/Applications`,
`src/main/updates/version.ts:14-15`); Codex and Copilot (row f); the terminal (slice 116).

## Verified against the code (2026-11-26, main at 3e1fcd5)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Sessions get only `KEPT_ENV_NAMES` (`HOME USER LOGNAME SHELL LANG LC_ALL LC_CTYPE TMPDIR TERM SSH_AUTH_SOCK XDG_CONFIG_HOME`) plus `PATH`, `CLAUDE_CONFIG_DIR` and the two markers | `src/main/profiles/env.ts:52-70` | On Windows `SystemRoot`, `USERPROFILE`, `APPDATA`, `TEMP` and the rest are dropped; B1 adds them (P4). |
| Codex and Copilot envs reuse `KEPT_ENV_NAMES` | `src/main/codex/env.ts:30`, `src/main/copilot/env.ts` | Unchanged: both refuse Windows (decision 1300). B1 adds a separate Windows list so they stay as they are. |
| `process.env` on Windows looks names up case-insensitively (`base['PATH']` finds `Path`) | Node docs, `process.env` on Windows; `base['PATH']` in `env.ts:63` | B1 reads Windows names through `base[name]` and writes them under the spelling of the list. |
| `appBundleOf` cuts at `.app/`, else returns the path itself | `src/main/profiles/env.ts:37-41`; users `codex/env.ts:39`, `copilot/env.ts:63`, `env.ts:68`; test `tests/env.test.ts:87` | B2 adds the Windows case (the exe's folder, P5). |
| The window is created with `titleBarStyle: 'hiddenInset'` and no menu code exists in main | `src/main/index.ts:58-72`; `grep -rn "Menu\." src/main` → none | On Windows: a test copy of this checkout showed a native title bar with Electron's default icon and Electron's default menu bar `File Edit View Window` (screenshot by PrintWindow of the window "Claunes Agents — TEST COPY", Gunter's PC, 2026-11-26; window style `0x16CF0000`, caption bit set). B3 hides the bar (P6), the native title bar stays (P7). |
| `electron-builder.yml` has only a `mac:` section (`target: dir`, `icon: resources/icon.icns`) and unpacks the darwin packages | `electron-builder.yml:12-29` | B5 adds `win:` and the win32 Claude package. |
| `resources/` holds `icon.icns`, `icon.svg`, `entitlements.mac.plist`, `licenses`; no PNG or ICO | `ls resources` | B6 adds `resources/icon.png` (512 px) from the SVG. |
| `scripts/build-icon.sh` renders the SVG with `rsvg-convert` and builds the icns with `iconutil` | `scripts/build-icon.sh:1-17` | B6 adds one `rsvg-convert -w 512 -h 512 … -o resources/icon.png` line (Mac only, as today). |
| The Mac smoke launches a test copy with a remote debugging port, hides its window, prints the window text and stops only its own pid | `scripts/smoke.sh:2-9,62,86` | `smoke-windows.mjs` (B8) does the same on Windows. |
| node-pty is unpacked whole (`node_modules/node-pty/**`), which includes `build/Release/conpty/` after 113's install | `electron-builder.yml:13`, `node_modules/node-pty/scripts/post-install.js:48-75` | Decision 1339 (bundled ConPTY) is met by the existing glob. |
| `claude-agent-sdk-win32-x64` holds `claude.exe` (379,536,544 bytes) | slice 113 verification table | B5 unpacks it; a copy is ~450 MB unpacked. |
| Decision 494: CI uploads no artifacts | `.github/workflows/ci.yml:4` | The Windows job packages and smokes, uploads nothing (P3). |

## Behaviour

### 117a: main

**B1. Session env on Windows** (`src/main/profiles/env.ts`, P4). New `WINDOWS_KEPT_ENV_NAMES`, exactly:
`SystemRoot windir SystemDrive USERPROFILE HOMEDRIVE HOMEPATH APPDATA LOCALAPPDATA ProgramData ProgramFiles ProgramFiles(x86) ProgramW6432 CommonProgramFiles CommonProgramFiles(x86) CommonProgramW6432 TEMP TMP ComSpec PATHEXT OS PROCESSOR_ARCHITECTURE NUMBER_OF_PROCESSORS USERNAME USERDOMAIN COMPUTERNAME PSModulePath`.
`buildSessionEnv` gets an optional `platform` (default `process.platform`); on `win32` it also copies each of these names that has a value in `base`, under the
spelling of the list. `assertScrubbed` still runs last. Codex and Copilot envs are unchanged.

**B2. `CLAUNES_AGENTS_APP` on Windows** (P5). `appBundleOf(executablePath, platform = process.platform)`: unchanged on other platforms; on `win32`
`path.win32.dirname(executablePath)` (the folder holding `Claunes Agents.exe`).

**B3. Window on Windows** (`src/main/index.ts` `createWindow`, P6, P7). On `win32` the `BrowserWindow` options get `autoHideMenuBar: true` and
`icon: join(__dirname, '../../resources/icon.png')` only when that file exists (dev runs; a packaged copy takes the exe's icon); `titleBarStyle` stays
`'hiddenInset'` (ignored by Windows, which keeps its native title bar). Nothing changes on macOS. The application menu is Electron's default; Alt shows it.

**B4. CLAUDE.md** (edited by 117b, which lands later; listed here for the reviewer of 117b): the "Working on Claunes from inside Claunes" section gets one line:
on Windows `CLAUNES_AGENTS_APP` is the folder of `Claunes Agents.exe`, and `scripts/build-windows.mjs` is the Windows `build-app-copy.sh`.

### 117b: packaging, build script, smoke, CI

**B5. `electron-builder.yml`.** `asarUnpack` gains `node_modules/@anthropic-ai/claude-agent-sdk-win32-x64/**`. A new section:

```yaml
win:
  target:
    - target: dir
    - target: zip
  icon: resources/icon.png
  artifactName: Claunes-Agents-${version}-win-${arch}.${ext}
```

The `mac:` section is unchanged. (`electronDist: node_modules/electron/dist` holds the Windows Electron on Windows.)

**B6. Icon.** `resources/icon.png`, 512 × 512, rendered from `resources/icon.svg` by `scripts/build-icon.sh` (new line, Mac) and committed. Probe step 1 (in the
Windows job, B9): electron-builder 26.18.0 turns `icon.png` into the exe's icon. Check: `[System.Drawing.Icon]::ExtractAssociatedIcon(<exe>)` saved as PNG
has a different SHA-256 from the same call on `node_modules\electron\dist\electron.exe`; print both hashes in the log. Equal hashes: stop and report.

**B7. `scripts/build-windows.mjs`** (P2, P3, P8). Windows only: elsewhere it prints `build-windows: Windows only` to stderr and exits 2. Steps:
1. `npm run build`.
2. `npx electron-builder --win --x64 --publish never -c.directories.output=builds\<stamp>` with `<stamp>` = local time `YYYYMMDD-HHMMSS`; `shell: true`.
3. Old builds (P8, `scripts/lib/windowsBuilds.mjs`): the folders of `builds\` whose names match `^\d{8}-\d{6}$`, sorted by name descending; every one after the
   first 3 goes to the Recycle Bin through
   `powershell.exe -NoProfile -Command "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory('<path>','OnlyErrorDialogs','SendToRecycleBin')"`
   (path single-quoted, `'` doubled). A folder that fails (in use by a running copy) is skipped with `build-windows: kept <path> (in use?)`; nothing is ever
   hard-deleted.
4. Prints `Built: <abs>\builds\<stamp>\win-unpacked\Claunes Agents.exe` and `Zip: <abs>\builds\<stamp>\Claunes-Agents-<version>-win-x64.zip`.
`windowsBuilds.mjs` exports `buildStamp(date)`, `oldBuilds(names, keep = 3)` and `recycleCommand(path)` for the tests.

**B8. `scripts/smoke-windows.mjs`** (P3). Usage `node scripts/smoke-windows.mjs <exe|latest> <port>` (as coded, P12: `latest` is the newest `builds\<stamp>\win-unpacked\Claunes Agents.exe`, so `ciSteps` needs no stamp), env `CLAUNES_HOME` required (refuses with exit 2 and
`smoke-windows: set CLAUNES_HOME to a scratch folder` when unset or inside `%USERPROFILE%\.claunes`, `\.claude` or `\.clauth`). It launches `<exe>` with
`--remote-debugging-port=<port> --user-data-dir=<CLAUNES_HOME>\electron-user-data` and env `CLAUNES_TEST_COPY=1`, `CLAUNES_FAKE_SDK=1`, `CLAUNES_FAKE_LOGIN=1`;
polls `http://127.0.0.1:<port>/json/version` for up to 30 s; minimises the window through the browser target (`Browser.getWindowForTarget` +
`Browser.setWindowBounds { windowState: 'minimized' }`); reads `document.body.innerText` of the page target within 30 s until it contains
`Test copy — not your real app`; prints the first 400 characters; then ends only its own child with `taskkill /PID <pid> /T /F`. Exit 0 on success, 1 when the
text never appears (also a 90 s watchdog), 3 when the port never answers. It never stops a process it did not start, and runs `taskkill` only while its child has not exited (a reused PID).

**B9. CI** (`scripts/ci-windows.mjs` of 113, P3). After the test step, the Windows job also runs `node scripts/build-windows.mjs` and
`node scripts/smoke-windows.mjs builds\<stamp>\win-unpacked\Claunes Agents.exe 9400` with `CLAUNES_HOME=<RUNNER_TEMP>\claunes-smoke`. Still report only
(decision 1306), still no artifact upload (494). `ciSteps` gets the two pairs (the smoke's exe argument is `latest`, P12); 113's test of `ciSteps` follows.

**B10. Docs.** `docs/SDK-FACTS.md`: "Windows packaging (slice 117)" with the window facts of the table and what B6 and B9 found. `docs/WINDOWS-ROADMAP.md`:
row d gets "slice 117, done" when it lands (row g was added in the spec session). `README.md`: how to build and start on Windows. `CLAUDE.md`: B4.

## Interfaces

```ts
// src/main/profiles/env.ts
export const WINDOWS_KEPT_ENV_NAMES: readonly string[]
export function appBundleOf(executablePath: string, platform?: NodeJS.Platform): string
export interface SessionEnvInput { /* …existing… */ platform?: NodeJS.Platform }
// scripts/lib/windowsBuilds.d.mts
export function buildStamp(date: Date): string // 'YYYYMMDD-HHMMSS', local time
export function oldBuilds(names: string[], keep?: number): string[] // stamp-named only, newest first kept, rest returned
export function recycleCommand(path: string): { file: string; args: string[] }
```

## Decisions

Followed: 6, 40, 62, 80, 84, 444, 494, 1298-1339. Answers by Gunter for waldo (decision 1298), 2026-11-26:

- **P1** Scope: (d) is run and package; Ctrl shortcuts and labels, taskbar badge, keep-awake wording and fonts become roadmap row g, a later spec.
- **P2** The Windows build is an unpacked folder plus a zip; unsigned, no installer (SmartScreen warns on first start).
- **P3** Builds are made locally with `scripts/build-windows.mjs`; the report-only Windows CI job packages and smokes too, uploads nothing (494 stands).
- **P4** Sessions on Windows keep a Windows allowlist of system variables (B1); credentials stay scrubbed.
- **P5** On Windows `CLAUNES_AGENTS_APP` is the folder of `Claunes Agents.exe`.
- **P6** The menu bar is hidden on Windows; Alt shows Electron's default menu.
- **P7** Windows keeps its native title bar.
- **P8** `build-windows.mjs` keeps the newest 3 builds and moves older ones to the Recycle Bin, skipping one in use.
- **P9** Two parts: 117a (main), then 117b (packaging, build script, smoke, CI).
- **P10** Depends on 113 and 114a; may run beside 116.

## Tests (Red first)

117a:
- `tests/envWindows.test.ts`: `buildSessionEnv({ base: { SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\Users\\t', TEMP: 'C:\\T', PATH: 'C:\\bin', FOO: 'x' }, configDir: 'C:\\c', platform: 'win32' })` → has `SystemRoot`, `USERPROFILE`, `TEMP`, `PATH`, `CLAUDE_CONFIG_DIR`; no `FOO`.
- same with `platform: 'darwin'` → no `SystemRoot`, `USERPROFILE` or `TEMP`.
- `WINDOWS_KEPT_ENV_NAMES` equals the 26 names of B1 in that order, and contains no name of `SCRUBBED_ENV_NAMES` and none starting with a scrubbed prefix.
- `buildSessionEnv` on `win32` with `base` also holding `ANTHROPIC_API_KEY` → the key is absent (it is not on either list) and no throw.
- `appBundleOf('C:\\b\\20261126-120000\\win-unpacked\\Claunes Agents.exe', 'win32')` → `'C:\\b\\20261126-120000\\win-unpacked'`; the Mac case of `tests/env.test.ts:87` still passes with `'darwin'`.
- `tests/windowWindows.test.ts` (reads `src/main/index.ts` as text): the window options contain `autoHideMenuBar` only under a `win32` condition, and `titleBarStyle: 'hiddenInset'` is still there.

117b:
- `tests/buildWindows.test.ts`: `buildStamp(new Date(2026, 10, 26, 9, 5, 7))` → `'20261126-090507'`.
- `oldBuilds(['20261126-090507','20261125-100000','x','20261124-000000','20261126-120000'])` → `['20261124-000000']` (4 stamps, keep 3 leaves one; as coded, P11); with `keep = 2` → `['20261125-100000','20261124-000000']`.
- `recycleCommand("C:\\b\\it's")` → `file` ends with `powershell.exe`, args contain `SendToRecycleBin` and `'C:\\b\\it''s'`.
- `spawnSync(process.execPath, ['scripts/build-windows.mjs'])` on a non-win32 host → status 2, stderr `build-windows: Windows only` (`it.skipIf(win32)`).
- `electron-builder.yml` (parsed as text): has `win:` with targets `dir` and `zip`, `icon: resources/icon.png`, the `artifactName`, and `asarUnpack` lists the win32 Claude package; the `mac:` block is byte-identical to before.
- `resources/icon.png` exists and its PNG header says 512 × 512.
- `tests/smokeWindows.test.ts`: without `CLAUNES_HOME` → exit 2 with the B8 text; with `CLAUNES_HOME` = `<homedir>\\.claunes` → exit 2.
- `tests/npmScripts.test.ts`: `ciSteps` now ends with the build and smoke pairs of B9.

**Mutations.** 117a M1: drop `SystemRoot` from `WINDOWS_KEPT_ENV_NAMES`; the first test must fail. 117b M2: make `oldBuilds` keep 2; the `oldBuilds` test must fail.

## Smoke

On the Mac (each part): `scripts/smoke.sh` as in every slice (scratch home, scratch `--user-data-dir`, `CLAUNES_TEST_COPY=1`, fake SDK): the test copy starts and
a fake session runs (no Mac regression from B1-B3). 117b on Windows: B9 in the Windows job (`gh workflow run ci.yml --ref <branch>`), its log shows the
build, the smoke's 400 characters with `Test copy — not your real app`, exit 0.

## Manual steps for Gunter

- **M1** (after 117b, not blocking): on Windows, `node scripts/install-windows.mjs && node scripts/build-windows.mjs`; start
  `builds\<stamp>\win-unpacked\Claunes Agents.exe` from Explorer (SmartScreen: More info → Run anyway). The window has the Claunes icon, a native title bar
  and no menu bar; Alt shows the menu. Log in a `Test-` account and start a real Claude session in a scratch project: it answers (the env of B1 works).
  This is the first real session on Windows; it needs 114a's private home.

## Files

117a owns `tests/envWindows.test.ts`, `tests/windowWindows.test.ts`; one-concern edits: `src/main/profiles/env.ts` (B1, B2), `src/main/index.ts`
(`createWindow`, B3), `docs/slices/STATUS.md` (row 117a).
117b owns `scripts/build-windows.mjs`, `scripts/smoke-windows.mjs`, `scripts/lib/windowsBuilds.{mjs,d.mts}`, `resources/icon.png`, `tests/buildWindows.test.ts`,
`tests/smokeWindows.test.ts`; one-concern edits: `electron-builder.yml` (B5), `scripts/build-icon.sh` (one line), `scripts/ci-windows.mjs` (B9),
`tests/npmScripts.test.ts` (`ciSteps`), `docs/SDK-FACTS.md`, `docs/WINDOWS-ROADMAP.md`, `CLAUDE.md` (B4), `README.md`, `docs/slices/STATUS.md` (row 117b).

## Done when

Each part: tests green on the Mac, its mutation fails its named test, the Mac smoke passes, B9 passed in the Windows job (117b), `STATUS.md` row
`review (branch <name>)`, `claunes-reviewer` returned LAND, then the coder lands and sets the row to `done`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions. (Gunter for waldo, decision 1298.)
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (The window
  facts were observed on Windows for this spec; the PNG→exe icon is probe step 1 of B6.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
