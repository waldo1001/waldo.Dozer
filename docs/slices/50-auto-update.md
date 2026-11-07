---
slice: 50
title: Auto-update
parts: 50a, 50b
depends: 18b, 46
owns.50a: src/main/updates/**, src/main/ipc/updates.ts, scripts/probe-detached-helper.mjs, tests/updates{Version,Gh,Verify,Helper,Service,Ipc}.test.ts
edits.50a: src/main/index.ts, src/main/ipc/index.ts, src/main/ipc/settings.ts, src/main/appSettings/store.ts, src/main/appSettings/validate.ts, src/main/overview/quitGuard.ts, src/main/overview/runtime.ts, src/shared/contracts.ts, src/shared/ipc.ts, tests/appSettings.test.ts
owns.50b: src/renderer/src/updates/**, tests/updates{Text,Line}.test.ts
edits.50b: src/renderer/src/shell/Sidebar.tsx, src/renderer/src/shell/SettingsScreen.tsx, README.md
---

# Slice 50: Auto-update

`now`, released by waldo 2026-11-07. Depends on: 18b (release, deploy, single instance), 46 (the settings-card pattern), both done. Decisions: 4, 22, 67, 81, 82, 84, 87, 114; 406-421 (P1-P16 below). Owns: see the frontmatter.

## Goal

The installed app in `/Applications` notices a new release by itself. It downloads the release with waldo's own `gh`, verifies it as `scripts/deploy.sh` does and stages it. A line in the sidebar then says `Update 0.7.3 ready` with `Restart now`; if waldo doesn't click, the update installs at his next quit. A detached helper swaps the bundle once the app has exited, moves the old one to the Trash and, after Restart now, reopens the app.

Out of scope: rollback inside the app (Trash and `scripts/deploy.sh --version` stay the way back), prereleases and downgrades, updating any copy other than `/Applications/Claunes Agents.app`, changes to `/claunes-release`, `/claunes-deploy` or `scripts/deploy.sh`, and `electron-updater` / Squirrel.

## Verified against the code (2026-11-07, commit 98f943b)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The app may make no network call of its own | `CLAUDE.md:30` | P1 adds a written exception: running `gh` for this repo's releases only. 50a adds that line to `CLAUDE.md` |
| The repo is private; `deploy.sh` reaches it only through `gh` | `DECISIONS.md:12` (4); `scripts/deploy.sh:7`, `:167`, `:180` | The same two `gh` calls: `gh api repos/<repo>/releases/latest --jq .tag_name` and `gh release download v<X> -R <repo> -p <zip> -p <zip>.sha256 -D <dir>` |
| The release assets are `waldo.Claunes.Agents-<X>.zip` and `.zip.sha256` | `.github/workflows/release.yml:94`, `:100` | The names the updater asks for |
| deploy.sh's checks: SHA-256 of the zip against the first field of `.sha256`, `ditto -x -k`, `codesign --verify --deep --strict`, `TeamIdentifier=92A2K3Q7NH`, `spctl -a -t exec`, plist `CFBundleShortVersionString` | `scripts/deploy.sh:123-140`, `:194-209` | Ported to TypeScript in `verify.ts`; the helper repeats the bundle checks before the swap |
| The previous install goes to the Trash through Finder, never as a symlink, only `Claunes Agents.app`; LaunchServices is registered for `/Applications` | `scripts/deploy.sh:89-101`, `:252-259` | The helper does the same |
| deploy.sh's test switches (team override, skipping Gatekeeper) are refused for `/Applications` | `scripts/deploy.sh:57-63` | The updater's test switches follow the same rule (B14) |
| Hard delete of the deploy's own `mktemp` download folder only | `DECISIONS.md:215` (87), `scripts/deploy.sh:117-119` | The updater's own download folder follows the same rule (P13) |
| The quit guard prevents `before-quit` while sessions work; its `cancel()` is called by IPC `sessions.cancelQuit` | `src/main/overview/quitGuard.ts:32-57`, `src/main/overview/runtime.ts:79-80`, `src/main/ipc/sessions.ts:57` | Restart now goes through `app.quit()`; a cancelled dialog must clear the reopen flag, so `QuitGuardDeps` gets an optional `onCancel` |
| `will-quit` fires only when a quit really goes ahead | `src/main/index.ts:106`, `src/main/auth/quit.ts:8` | The helper starts there |
| A test copy is `CLAUNES_TEST_COPY=1` or the fake SDK | `src/shared/testCopy.ts` `isTestCopy` | It never updates (P11); only it may use the test switches |
| The login shell's PATH is available | `src/main/profiles/loginShell.ts:17` `getLoginShellPath` | `gh` (at `/opt/homebrew/bin/gh` on waldo's Mac, `which gh`) is found through it |
| App settings live in `<CLAUNES_HOME>/app-settings.json`; unknown keys are kept; `parseSettingsChanges` rejects unknown keys | `src/main/appSettings/store.ts`, `validate.ts` | New key `autoUpdate`, default `true` |
| The settings cards are `<section className="card" aria-label=...>` with `card-head` | `src/renderer/src/shell/SettingsScreen.tsx:42`, `:82` | Same structure for `Updates` |
| The sidebar footer holds the Settings button | `src/renderer/src/shell/Sidebar.tsx:130-134` | The update line goes above it |
| The preload is generic: a group must be in `API_GROUPS`; events pass by name | `src/shared/ipc.ts:4`, `src/preload/index.ts:9-17` | Add `updates` to `API_GROUPS`; no preload change |
| `tests/fakes/fakeAppBundle.ts` has `writeFakeApp(dir, version)` and `writeFakeRelease(dir, version)` | `tests/fakes/fakeAppBundle.ts:18`, `:43` | Tests and smoke use these, never a real release |
| **Not recorded anywhere:** that a child spawned `detached` from Electron's `will-quit` outlives the app, and what `app.getPath('exe')` and `app.isPackaged` return in an installed copy | `docs/SDK-FACTS.md` has no such fact | Step 1 of 50a is a probe |

## Behaviour

### Which copy (`src/main/updates/version.ts`)

1. `updatesAllowed({ isPackaged, exePath, env })` is true only when `isPackaged`, `exePath` starts with `/Applications/Claunes Agents.app/Contents/MacOS/`, and `isTestCopy(env)` is false. Otherwise the status is `unsupported`, no timer runs and no `gh` ever starts. The one exception is the test seam of B14.
2. `isNewer(candidate, current)`: both `X.Y.Z` (digits only); true only when candidate > current numerically. A tag that is not `vX.Y.Z` is not an update.

### Checking (`src/main/updates/service.ts`, `gh.ts`)

3. With `autoUpdate` on: the first check runs 60,000 ms after `start()`, then every 21,600,000 ms (6 h). Timers are `unref`'d. Switching `autoUpdate` off clears them; switching it on schedules a check after 60,000 ms. `Check now` runs a check at any time, also when the switch is off. While a check runs, another is ignored.
4. A check runs `gh api repos/waldo1001/waldo.Claunes.Agents/releases/latest --jq .tag_name` with a 30,000 ms limit.
5. The environment of `gh` comes from `updateGhEnv(loginPath)`: `HOME`, `USER`, `LOGNAME`, `LANG`, `TMPDIR` from `process.env`, `PATH` = the login shell PATH (else `process.env.PATH`), plus `GH_PROMPT_DISABLED=1`, `GH_NO_UPDATE_NOTIFIER=1`, `NO_COLOR=1`. Nothing else. Claunes never reads, logs or passes a token; `gh` uses its own login. Only the tag and the exit code are logged, never stdout or the environment.
6. Outcomes:
   - Spawn `ENOENT`: status `no-gh`.
   - Non-zero exit or timeout: status `failed` with the first non-empty stderr line, cut to 200 characters, or `timed out` on a timeout.
   - Tag not newer: status `idle` with `checkedAt`.
   - Tag newer and equal to the skipped version (B9) on an automatic check: `idle`.
   - Otherwise: download (B7).
7. Download: `gh release download v<X> -R waldo1001/waldo.Claunes.Agents -p waldo.Claunes.Agents-<X>.zip -p waldo.Claunes.Agents-<X>.zip.sha256 -D <dir>`, limit 900,000 ms (15 min), into `<CLAUNES_HOME>/updates/.download-<6 random [a-z0-9]>/`. Status `downloading` with the version.
8. Verify (`verify.ts`, `verifyRelease(dir, version, opts)`), in this order. The first failure names its check:

   | Check | Name in the status |
   |---|---|
   | SHA-256 of the zip (Node `crypto`) equals the first field of the `.sha256` | `SHA-256` |
   | `ditto -x -k <zip> <dir>/x` succeeds and `<dir>/x/Claunes Agents.app` exists | `unpack` |
   | `codesign --verify --deep --strict` | `signature` |
   | `codesign -dv` output has the line `TeamIdentifier=92A2K3Q7NH` | `team` |
   | `spctl -a -t exec` | `Gatekeeper` |
   | `plutil -extract CFBundleShortVersionString raw -o - <app>/Contents/Info.plist` equals `<X>` | `version` |

   Every command runs through `execFile`, never a shell.
9. A failed verification: the download folder goes to the Trash. Status `unverified` with version and check. `<CLAUNES_HOME>/updates/state.json` records `{ "skipped": "<X>", "check": "<name>" }`, so automatic checks don't download `<X>` again, also after a restart. `Check now` ignores and clears `skipped`. A newer version clears it too.
10. A passed verification: `ditto` the bundle to `<CLAUNES_HOME>/updates/<X>/Claunes Agents.app`, hard-delete the download folder (P13), and move any other `<CLAUNES_HOME>/updates/<version>/` folder to the Trash. Status `ready` with the version. A later check that finds an even newer version replaces it, the same way. A check does not change a `ready` status unless it makes a newer version ready.

### Installing (`src/main/updates/helper.ts`, `quit.ts`)

11. On `will-quit` with status `ready`, the app writes `HELPER_SCRIPT` to `<CLAUNES_HOME>/updates/install.zsh` (mode 0700). It then spawns `/bin/zsh <script> <pid> <staged app> <target> <X> <reopen 0|1>` with `detached: true` and `stdio: 'ignore'`, calls `unref()`, and writes `<CLAUNES_HOME>/logs/update-helper.log` through the script's own output redirect. `target` is `/Applications/Claunes Agents.app` (or the test seam). `reopen` is 1 only after Restart now.
12. `HELPER_SCRIPT` steps. Each one appends a line to the log and writes `<CLAUNES_HOME>/updates/last-result.json` as `{ "version", "outcome", "step", "at" }`:
    1. Wait while `kill -0 <pid>` succeeds (signal 0 only tests that the process exists), checking every 0.5 s, for at most 120 s. On timeout: outcome `waited`, exit 3; the stage stays for the next quit.
    2. Repeat checks 3-6 of B8 on the staged bundle. A failure gives outcome `unverified`, `step` = the check name, exit 1.
    3. Refuse unless the target's last path part is `Claunes Agents.app` and the target is not a symlink. Move the target to the Trash through `osascript -e 'tell application "Finder" to delete POSIX file "<target>"'`.
    4. `ditto <staged> <target>`. When the target's folder is `/Applications`, register it with `lsregister -f`, the same path as `deploy.sh:257`.
    5. Move `<CLAUNES_HOME>/updates/<X>` to the Trash. Outcome `installed`.
    6. With `reopen` 1: `open <target>`, unless `CLAUNES_UPDATE_NO_OPEN=1` (test seam, B14). Then it prints `would open`.
13. At start, the service reads `last-result.json`:
    - `unverified`: status `unverified` with that version and check, and the version is skipped (B9).
    - Any other outcome: log only.
    - It then removes `last-result.json`. This is a Claunes-owned state file, not data, so it's a hard delete in the same class as P13.

### Restart now

14. `updates.restart()` only works in `ready`; otherwise it rejects with `No update is ready.` It sets `reopen = true` and calls `app.quit()`. Through the quit guard, busy sessions get the existing dialog (decision 22). If the dialog is cancelled (`QuitGuard.cancel()` calls the new optional `deps.onCancel`), the service clears `reopen`, so a later ordinary quit installs without reopening (P6).

### Test seams (`src/main/updates/version.ts` `updateSeams(env)`)

15. These are honoured only when `isTestCopy(env)` is true and the target's folder is neither `/Applications` nor `~/Applications`. Otherwise they are ignored, and set while not a test copy, each one is logged as a warning:
    - `CLAUNES_UPDATE_TARGET=<scratch>/Claunes Agents.app`: the copy counts as allowed (B1) with this target.
    - `CLAUNES_UPDATE_GH=<path>`: the `gh` executable.
    - `CLAUNES_UPDATE_TEAM=<id>`: the team checked instead of 92A2K3Q7NH.
    - `CLAUNES_UPDATE_SKIP_GATEKEEPER=1`: no `spctl`.
    - `CLAUNES_UPDATE_NO_OPEN=1`: the helper does not open the app.
    - `CLAUNES_UPDATE_FIRST_MS=<n>`: the first-check delay.
    - `CLAUNES_UPDATE_VERSION=<X.Y.Z>`: the running version, instead of `app.getVersion()`.

    The helper gets the team, Gatekeeper and no-open seams through its environment, with the same guard inside the script: it refuses with exit 2 when they are set and the target is in `/Applications` or `~/Applications`, like `deploy.sh:57-63`.

### UI (50b)

16. Sidebar (`src/renderer/src/updates/UpdateLine.tsx`, above the Settings button in `.sidebar-footer`):
    - `ready`: the text `Update <X> ready` and a button `Restart now`, which calls `updates.restart()`.
    - `unverified`: a button `Update <X> could not be verified` that opens Settings.
    - Any other status: nothing.
17. Settings card `Updates` (`UpdatesCard.tsx`, after the Keep Mac awake card; P16):
    - `Version <current>`
    - The checkbox `Check for updates automatically`, bound to `autoUpdate`.
    - The button `Check now`, which reads `Checking…` and is disabled while `checking` or `downloading`.
    - One state line, from `updateLineText(status, timeZone)` in `updateText.ts`:

    | Status | Line |
    |---|---|
    | `idle` with `checkedAt` | `Up to date · checked HH:MM` (24 h, local time) |
    | `idle` without | nothing |
    | `checking` | the previous line is kept |
    | `downloading` | `Downloading <X>…` |
    | `ready` | `<X> is ready. It installs when you restart or quit.` plus a `Restart now` button |
    | `unverified` | `<X> could not be verified: <check>` |
    | `failed` | `Could not check: <reason>` |
    | `no-gh` | `gh is not installed. Install it with Homebrew, then run gh auth login.` |
    | `off` (switch off, nothing else known) | `Automatic checks are off.` |
    | `unsupported` | `Updates only for the copy in /Applications.`, with the checkbox and Check now hidden |

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export type UpdateStatus =
  | { kind: 'unsupported' }
  | { kind: 'off'; current: string }
  | { kind: 'idle'; current: string; checkedAt: IsoDate | null }
  | { kind: 'checking'; current: string }
  | { kind: 'downloading'; current: string; version: string }
  | { kind: 'ready'; current: string; version: string }
  | { kind: 'unverified'; current: string; version: string; check: string }
  | { kind: 'failed'; current: string; reason: string; checkedAt: IsoDate }
  | { kind: 'no-gh'; current: string }
// AppSettings gains:  autoUpdate: boolean   (default true; parseSettingsChanges: 'autoUpdate must be true or false')
// ClaunesApi gains:
updates: {
  status(): Promise<UpdateStatus>
  check(): Promise<void>      // resolves when the check (and any download) ends; never rejects; outcome is in the status
  restart(): Promise<void>    // rejects 'No update is ready.' unless ready
}
// ClaunesEvents gains:  'updates:status': UpdateStatus
// src/shared/ipc.ts: 'updates' added to API_GROUPS.

// src/main/updates/version.ts
export const UPDATE_REPO = 'waldo1001/waldo.Claunes.Agents'
export const UPDATE_TEAM = '92A2K3Q7NH'
export const APP_TARGET = '/Applications/Claunes Agents.app'
export function updatesAllowed(input: { isPackaged: boolean; exePath: string; env: NodeJS.ProcessEnv }): boolean
export function isNewer(candidate: string, current: string): boolean
export function tagVersion(tag: string): string | null          // 'v1.2.3' -> '1.2.3'
export interface UpdateSeams { target?: string; gh?: string; team?: string; skipGatekeeper: boolean; noOpen: boolean; firstMs?: number; version?: string }
export function updateSeams(env: NodeJS.ProcessEnv, home: string): UpdateSeams

// src/main/updates/gh.ts
export const GH_LOOKUP_MS = 30_000
export const GH_DOWNLOAD_MS = 900_000
export function updateGhEnv(loginPath: string | undefined, base?: NodeJS.ProcessEnv): Record<string, string>
export type GhResult = { kind: 'ok'; stdout: string } | { kind: 'missing' } | { kind: 'failed'; reason: string }
export function runGh(args: string[], opts: { gh: string; env: Record<string, string>; timeoutMs: number; cwd: string }): Promise<GhResult>

// src/main/updates/verify.ts
export type VerifyCheck = 'SHA-256' | 'unpack' | 'signature' | 'team' | 'Gatekeeper' | 'version'
export function verifyRelease(dir: string, version: string, opts: { team: string; skipGatekeeper: boolean }): Promise<{ ok: true; app: string } | { ok: false; check: VerifyCheck }>

// src/main/updates/helper.ts
export const HELPER_WAIT_S = 120
export const HELPER_SCRIPT: string
export function spawnHelper(input: { home: string; pid: number; staged: string; target: string; version: string; reopen: boolean; env: Record<string, string> }): void

// src/main/updates/service.ts
export const FIRST_CHECK_MS = 60_000
export const CHECK_EVERY_MS = 21_600_000
export interface UpdateDeps {
  home: string; current: string; allowed: boolean; target: string; seams: UpdateSeams
  autoUpdate(): boolean
  loginPath(): Promise<string | undefined>
  gh(args: string[], timeoutMs: number): Promise<GhResult>
  verify(dir: string, version: string): ReturnType<typeof verifyRelease>
  trash(path: string): Promise<void>
  emit(status: UpdateStatus): void
  now(): Date
  setTimer(fn: () => void, ms: number): { clear(): void }
}
export class UpdateService {
  constructor(deps: UpdateDeps)
  start(): void
  status(): UpdateStatus
  check(manual: boolean): Promise<void>
  setAuto(on: boolean): void
  requestRestart(): void            // throws 'No update is ready.'
  clearReopen(): void
  onWillQuit(pid: number): void     // spawns the helper when ready
}

// src/main/overview/quitGuard.ts
// QuitGuardDeps gains:  onCancel?(): void   — called by cancel()

// src/renderer/src/updates/updateText.ts
export function updateLineText(status: UpdateStatus, timeZone?: string): string | null
export function sidebarLine(status: UpdateStatus): { text: string; action: 'restart' | 'settings' } | null
```

## Step 1 of 50a: the probe

`scripts/probe-detached-helper.mjs`, run as `npx electron scripts/probe-detached-helper.mjs --user-data-dir=<scratch>` (like `scripts/probe-menu-accelerators.mjs`), with a scratch folder only. Results go into `docs/SDK-FACTS.md`.

- **A.** At `will-quit` it spawns `/bin/zsh -c 'while kill -0 <pid> 2>/dev/null; do sleep 0.2; done; echo done > <scratch>/marker'` with `detached: true`, `stdio: 'ignore'` and `unref()`, then calls `app.quit()`. The marker must appear within 5 s of the app's exit.
- **B.** It records `app.isPackaged` and `app.getPath('exe')` (unpackaged here). The packaged values come from the 50a smoke: the test copy logs them once at start.

**If A fails, the slice stops:** report to waldo, no workaround.

## Decisions

Already numbered and followed: 4 (private repo, so `gh`), 22 (quit guard), 67 (scratch `--user-data-dir`), 81 and 82 (release and deploy; nothing kills the app), 84 (single instance), 87 (the deploy's own temp folder is the one hard delete), 114 (no agent touches the real keychain: tests use a fake `gh`).

Asked of waldo on 2026-11-07, numbered 406-421 in the order below at release:

- **P1** Source: the app runs waldo's own `gh` against this repo's releases only. This is a written exception to "no network calls of the app's own" (`CLAUDE.md`), and 50a adds it there in one line. As recommended.
- **P2** Install moment: Restart now on a click, or at the next quit without a click. As recommended.
- **P3** Checks: at start (after 60 s) and every 6 h. As recommended.
- **P4** Notice: one line in the sidebar footer, above Settings. As recommended.
- **P5** Settings: an `Updates` card with the version, the switch (default on), Check now, and the state line. As recommended.
- **P6** After a quit without Restart now, the app stays closed after the swap. Restart now reopens it. As recommended.
- **P7** A failed check refuses the update, moves the download to the Trash, says which check failed, and skips that version for automatic checks until a newer one appears or Check now is pressed. As recommended.
- **P8** Only the packaged copy in `/Applications` updates; test copies, `builds/` copies and `npm run dev` never run `gh`. As recommended.
- **P9** Only a newer `X.Y.Z` than the running version, from GitHub's latest release: no downgrade, no prerelease. As recommended.
- **P10** Rollback: the Trash and `scripts/deploy.sh --version`; no in-app rollback. As recommended.
- **P11** The real `gh` login from the app is checked by waldo after landing (M1), not blocking; the coders use a fake `gh`. As recommended.
- **P12** Two parts: 50a main, then 50b renderer. As recommended.
- **P13** The UI strings of B16 and B17, word for word. As recommended.
- **P14** Numbers: first check after 60 s, every 6 h, lookup limit 30 s, download limit 15 min, the helper waits up to 120 s, one staged version kept. As recommended.
- **P15** The spec session's own detailing, put to waldo with the release question: the updater's download folder and `last-result.json` are hard-deleted under the same rule as decision 87; the test seams of B15; `gh`'s environment of B5; the stderr reason is cut to 200 characters.
- **P16** The spec session's placement, put to waldo with the release question: the `Updates` card goes after the Keep Mac awake card.

## Tests (Red first)

50a (temp dirs, a fake `gh` script, `writeFakeApp`/`writeFakeRelease`, a fake `osascript` first on PATH that moves the file into `<scratch>/trash`; no real `gh`, keychain, Finder or `/Applications`):

- `tests/updatesVersion.test.ts`:
  - `isNewer('0.7.3','0.7.2')`, `('0.10.0','0.9.9')` and `('1.0.0','0.99.99')` are true; `('0.7.2','0.7.2')`, `('0.7.1','0.7.2')` and `('0.7.3-beta','0.7.2')` are false.
  - `tagVersion('v0.7.3')` is `0.7.3`; `tagVersion('0.7.3')` and `tagVersion('v0.7')` are null.
  - `updatesAllowed`: packaged and under `/Applications/Claunes Agents.app/Contents/MacOS/` gives true; not packaged, a `builds/` path, `CLAUNES_TEST_COPY=1` or `CLAUNES_FAKE_SDK=1` gives false.
  - `updateSeams`: every seam is ignored without a test copy, and ignored with a target in `/Applications` or `~/Applications`. All are honoured for a test copy with a scratch target.
- `tests/updatesGh.test.ts`:
  - `updateGhEnv('/x/bin', { HOME, USER, LANG, TMPDIR, ANTHROPIC_API_KEY, GITHUB_TOKEN, GH_TOKEN, CLAUDE_CONFIG_DIR })` holds exactly the B5 keys, with `PATH` `/x/bin` and no token variable.
  - `runGh` with a missing executable gives `missing`.
  - A fake that exits 1 with stderr `\n  HTTP 404: Not Found\n` gives `failed` with `HTTP 404: Not Found`.
  - A fake that sleeps past `timeoutMs` gives `failed` with `timed out`.
  - A 500-character stderr line is cut to 200.
- `tests/updatesVerify.test.ts` (`writeFakeRelease`, `team` = the fake's team, `skipGatekeeper: true`):
  - A good release gives `ok`.
  - A changed `.sha256` gives `SHA-256`.
  - A zip without the app gives `unpack`.
  - A wrong team gives `team`.
  - A plist version `9.9.8` for the asked `9.9.9` gives `version`.
- `tests/updatesHelper.test.ts` (runs `HELPER_SCRIPT` under `/bin/zsh` against a scratch target, the fake `osascript`, `CLAUNES_UPDATE_NO_OPEN=1` and the team and Gatekeeper seams):
  - With a dead pid: the old target is in `<scratch>/trash`, the target's plist reads the new version, the staged folder is in the trash, the outcome is `installed`, and `would open` is logged with reopen 1 and not with reopen 0.
  - With a live pid (`sleep 300` started by the test, killed by the test in `afterEach`) and the wait cut to 1 s: outcome `waited`, exit 3, target unchanged.
  - A staged bundle with the wrong version: outcome `unverified`, step `version`, target unchanged.
  - A target that is a symlink, or not named `Claunes Agents.app`: refused, target unchanged.
  - Test seams with the target in `/Applications`: exit 2 before any step.
- `tests/updatesService.test.ts` (fake deps, fake timers):
  - `start()` with `allowed: false` gives `unsupported` and never calls `gh`, even on `check(true)`.
  - With `autoUpdate` on, the first `gh` call comes at 60,000 ms, then every 21,600,000 ms; `setAuto(false)` stops further calls; `check(true)` still calls.
  - `missing` gives `no-gh`; `failed` gives `failed` with the reason; an older or equal tag gives `idle` with `checkedAt`.
  - A newer tag with a verify `ok` gives `downloading`, then `ready`; the stage exists; another staged version is trashed; the download folder no longer exists.
  - A verify `{ ok: false, check: 'team' }` gives `unverified` with `team`; `state.json` has `skipped`; the next automatic check makes no download call; `check(true)` downloads again.
  - A second `check` while one runs makes no second `gh` call.
  - `requestRestart()` outside `ready` throws `No update is ready.`; in `ready` it sets reopen. `clearReopen()` then `onWillQuit(pid)` spawns with reopen 0.
  - `onWillQuit` outside `ready` spawns nothing.
  - At start, `last-result.json` with outcome `unverified` gives status `unverified` with the skip set, and the file is gone.
- `tests/updatesIpc.test.ts`: `updates` is in `API_GROUPS`; `restart` outside `ready` rejects with `No update is ready.`; `settings.update({ autoUpdate: 'x' })` rejects `autoUpdate must be true or false`; `settings.update({ autoUpdate: false })` calls `setAuto(false)`.
- `tests/appSettings.test.ts`: a missing `autoUpdate` loads as `true`, and a save keeps it.
- QuitGuard case, also in `tests/updatesService.test.ts`: `new QuitGuard({ ..., onCancel })`, then `cancel()`, calls `onCancel` once.

50b:

- `tests/updatesText.test.ts`: every row of B17 gives its exact line (`timeZone: 'Europe/Brussels'`, `checkedAt` `2026-11-07T13:32:00Z` gives `Up to date · checked 14:32`); `sidebarLine` gives `Update 0.7.3 ready` / `restart` for `ready`, `Update 0.7.3 could not be verified` / `settings` for `unverified`, and null for every other kind.
- `tests/updatesLine.test.ts` (static markup, as `tests/sessionLinksMenu.test.ts` does; `lib/api` mocked): `UpdateLine` with `ready` renders the text and a `Restart now` button and calls `updates.restart` on its click handler. `UpdatesCard` with `unsupported` renders the line and no checkbox; with `checking`, `Check now` reads `Checking…` and is disabled. A source check confirms `Sidebar.tsx` renders `UpdateLine` before the Settings button.

**Mutation (50a):** in `updateSeams`, drop the `/Applications` refusal so seams are honoured for any target. "every seam is ignored ... with a target in `/Applications`" in `tests/updatesVersion.test.ts` must fail. **Mutation (50b):** in `sidebarLine`, return a line for `downloading` too. "null for every other kind" must fail.

## Smoke

Build with `scripts/build-app-copy.sh --adhoc`. Scratch home, scratch `--user-data-dir`, fake SDK; never `/Applications`, the real `gh`, `~/.claude`, `~/.clauth` or the running app. Check that the CDP page URL points into this worktree's build before driving the port.

Prepare `<scratch>/target/Claunes Agents.app` with `writeFakeApp` (version `0.0.1`) and a fake release `9.9.9` with `writeFakeRelease`. Also make a fake `gh` (a zsh script) that answers `api ...` with `v9.9.9` and `release download ...` by copying the fake zip and its `.sha256` into `-D`, and a fake `osascript` first on PATH that moves into `<scratch>/trash`.

```sh
CLAUNES_HOME="$S/home" CLAUNES_FAKE_SDK=1 CLAUNES_UPDATE_TARGET="$S/target/Claunes Agents.app" CLAUNES_UPDATE_GH="$S/bin/gh" \
CLAUNES_UPDATE_TEAM=<fake team> CLAUNES_UPDATE_SKIP_GATEKEEPER=1 CLAUNES_UPDATE_NO_OPEN=1 CLAUNES_UPDATE_FIRST_MS=2000 \
CLAUNES_UPDATE_VERSION=0.7.2 PATH="$S/bin:$PATH" SMOKE_KEEP=1 SMOKE_APP="<bundle>" scripts/smoke.sh 9420
```

- **S1 (50a).** Within 10 s, `updates.status()` is `ready` with `9.9.9`, and `$S/home/updates/9.9.9/Claunes Agents.app` exists.
- **S2 (50a).** The log has one line each with `app.isPackaged` and `app.getPath('exe')` (B of the probe).
- **S3 (50a).** `updates.restart()`: the app exits. Within 10 s, `last-result.json` says `installed`, the target's plist is `9.9.9`, the old target is in `$S/trash`, and the helper log has `would open`.
- **S4 (50a).** Relaunch the same way with a fake `gh` whose `.sha256` is wrong: status `unverified` / `SHA-256`, the download folder in `$S/trash`. `updates.check()` downloads again (the fake gh logs each call).
- **S5 (50b).** In the S1 state, the sidebar footer shows `Update 9.9.9 ready` and `Restart now` above Settings. The Settings card shows `Version 0.7.2`, the checkbox, `Check now` and `9.9.9 is ready. It installs when you restart or quit.`
- **S6 (50b).** Launch without the seams: the card shows `Updates only for the copy in /Applications.` and no sidebar line. The fake `gh` log is empty.

Stop only the pid `smoke.sh` printed.

### Manual steps for waldo (not blocking)

- **M1 (after release).** In the installed copy, Settings → Updates → `Check now` shows `Up to date · checked HH:MM`. That is the real `gh` login found from the app; this check touches the real keychain, so only waldo runs it. On failure, the line shows `gh`'s error.
- **M2 (the next release after that).** It appears by itself within 6 h, or at once with Check now. `Restart now` reopens the new version with sessions resumable, and the old app is in the Trash.

## Files

Created, 50a: `src/main/updates/{version,gh,verify,helper,service,instance,quit}.ts`, `src/main/ipc/updates.ts`, `scripts/probe-detached-helper.mjs`, `tests/updates{Version,Gh,Verify,Helper,Service,Ipc}.test.ts`.

Created, 50b: `src/renderer/src/updates/{UpdateLine.tsx,UpdatesCard.tsx,updateText.ts,useUpdateStatus.ts,updates.css}`, `tests/updates{Text,Line}.test.ts`.

Edited, one concern each:

- 50a `src/main/index.ts`: start the service after `registerAllIpc` and call `onWillQuit(process.pid)` in `will-quit`.
- 50a `src/main/ipc/index.ts`: one import, one call.
- 50a `src/main/ipc/settings.ts`: `setAuto(next.autoUpdate)`.
- 50a `src/main/appSettings/{store,validate}.ts`: the `autoUpdate` key.
- 50a `src/main/overview/quitGuard.ts`: `onCancel?` in the deps, called by `cancel()`.
- 50a `src/main/overview/runtime.ts`: passes `onCancel: () => updates.clearReopen()`.
- 50a `src/shared/contracts.ts` (add-only), `src/shared/ipc.ts`: `updates` in `API_GROUPS`.
- 50a `tests/appSettings.test.ts`: the default case.
- 50a shared: `CLAUDE.md` (one line under the safety rules: the update check and download through the user's `gh` are the one allowed network action of the app), `docs/SDK-FACTS.md` (the probe).
- 50b `src/renderer/src/shell/Sidebar.tsx`: one import, `<UpdateLine />` before the Settings button.
- 50b `src/renderer/src/shell/SettingsScreen.tsx`: one import, `<UpdatesCard />` after the Keep Mac awake card.
- 50b `README.md`: one line.

## Done when

The README rules hold: `npm test`, `npm run typecheck` and `npm run build` pass, the mutation of each part is recorded, its smoke passes, the probe is in `docs/SDK-FACTS.md`, the `STATUS.md` row is done, `claunes-reviewer` returns LAND, then land on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
