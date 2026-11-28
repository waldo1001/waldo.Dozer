---
slice: 118
title: Windows updates: zip from the release
parts: 118a, 118b, 118c
depends: 117, 119a
owns.118a: scripts/package-windows-release.mjs, scripts/lib/windowsRelease.mjs, scripts/lib/windowsRelease.d.mts, tests/releaseWindows.test.ts
edits.118a: .github/workflows/release.yml, tests/ciWorkflow.test.ts, scripts/ci-windows.mjs, tests/npmScripts.test.ts, .claude/skills/claunes-release/SKILL.md, docs/SDK-FACTS.md, docs/slices/STATUS.md
owns.118b: src/main/updates/verifyWindows.ts, tests/updatesAssetWindows.test.ts, tests/updatesGhWindows.test.ts, tests/updatesVerifyWindows.test.ts, tests/updatesVerifyWindows.real.test.ts, tests/updatesVersionWindows.test.ts, tests/updateTextWindows.test.ts
edits.118b: src/main/updates/asset.ts, src/main/updates/gh.ts, src/main/updates/version.ts, src/main/updates/verify.ts, src/main/updates/instance.ts, src/main/sessions/singleton.ts, src/renderer/src/updates/updateText.ts, tests/updatesAsset.test.ts, tests/updatesVersion.test.ts, tests/updatesGh.test.ts, tests/updatesText.test.ts, tests/updatesVerify.test.ts, tests/updatesHelpers.ts, docs/slices/STATUS.md
owns.118c: src/main/updates/helperWindows.ts, tests/updatesWindowsHelper.test.ts, tests/updatesWindowsHelper.real.test.ts, tests/updatesWindowsStage.test.ts
edits.118c: src/main/updates/service.ts, src/main/updates/instance.ts, tests/updatesService.test.ts, tests/updatesHelpers.ts, docs/WINDOWS-ROADMAP.md, README.md, docs/SDK-FACTS.md, docs/slices/STATUS.md
---

# Slice 118: Windows updates: zip from the release

`queued`, released by Gunter for waldo 2026-11-26, revised by waldo 2026-11-28 (no installer, no signing: P1). Depends on: 117 (Windows packaging, done) and 119a (the renderer's Windows detection,
`src/renderer/src/lib/platformKeys.ts`). Decisions: 406-421 (slice 50, updates), 1298-1349 (Windows), 1354 (Chrome stays off), 1356 (the user's `gh`) and 1357 (no-gh line) stand; the P-decisions
below, now decisions 1406-1414 (P1 = 1406 … P9 = 1414), amend 1350, 1351, 1352, 1353, 1355 and 1358 (the signed-installer plan). Owns: see the frontmatter. Parts 118a (release), 118b (the download side of the app), 118c (the install side).
Fifth slice of the Windows port (`docs/WINDOWS-ROADMAP.md`, row e).

## Goal

Windows gets updates the way the Mac does: every release tag also attaches an unsigned Windows zip, and a Windows copy that lives in `%LOCALAPPDATA%\Programs\Claunes Agents` looks for it with the
user's own `gh` (decisions 406-421), checks its SHA-256 and version, stages it, and after Claunes quits swaps the folder (old folder renamed aside, new one copied in, rolled back on failure).
Restart now reopens it. There is no installer, no code signing, no Azure account and no publisher check.

Out of scope, by name: any signature (so a malicious asset from the waldo1001 GitHub account would be installed: the trust is the account and the user's `gh` login, P2); an installer or winget package;
Windows arm64 (no asset; the app is x64 only); an in-app rollback (415 stands: download an older zip by hand); Claude in Chrome on Windows (stays off, 1354); the update test seams on Windows
(`CLAUNES_UPDATE_*` stay Mac-only: they are Mac paths); Codex and Copilot (row f).

## Verified against the code (2026-11-28, main at 577e6d9)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Updates use the user's `gh`: `api repos/waldo1001/waldo.Claunes.Agents/releases/latest --jq .tag_name`, then `release download v<X> -R … -p <zip> -p <zip>.sha256 -D <dir>`; nothing else leaves the app | `src/main/updates/service.ts:141,170-171`, `version.ts:6` | Windows downloads its own two assets the same way (B6). |
| `gh.ts` is POSIX-only: `resolveExecutable` splits PATH on `:`, joins `name` without `.exe`, and a bare name must not contain `/`; `updateGhEnv` passes only `HOME USER LOGNAME LANG TMPDIR` + `PATH` | `src/main/updates/gh.ts:12-19,43-50` | On Windows `gh` would never be found and `gh` itself (config in `%APPDATA%`, token in the Credential Manager) would not run: B7 adapts both. The previous spec missed this. |
| `releaseZipName(version, arch)` maps `x64` to the Mac Intel zip `waldo.Claunes.Agents-<X>-intel.zip`; its callers pass `process.arch` only | `src/main/updates/asset.ts:1-5`, `service.ts:171`, `verify.ts:45` | A Windows x64 app would ask for the Intel Mac asset: B5 adds a platform argument. |
| `updatesAllowed` takes `{ isPackaged, exePath, env }` and tests `exePath.startsWith('/Applications/Claunes Agents.app/Contents/MacOS/')`; two production callers | `src/main/updates/version.ts:8-16`, `instance.ts:55`, `src/main/sessions/singleton.ts:137` | Windows rule in B8; a `platform` input, required, so no host default can leak into the existing Mac tests (the slice 117a lesson: a default of `process.platform` made `tests/env.test.ts` fail on the Windows job). |
| `updateSeams` only honours Mac paths (`target.startsWith('/')`) | `src/main/updates/version.ts:76-91` | On Windows it returns the no-seam value (B8). |
| The Mac verify order: SHA-256, unpack (`ditto`), codesign, team, Gatekeeper, version; `sha256Matches` is private | `src/main/updates/verify.ts:6,28-54` | Windows: SHA-256, unpack, version (B7); `sha256Matches` is exported. |
| `stage()` copies the bundle with `ditto` to `<home>/updates/<X>/Claunes Agents.app`, after sending every other `<X>` folder to the Trash | `src/main/updates/service.ts:155-161` | Windows copies the folder with `fs.cp` to `<home>\updates\<X>\Claunes Agents` (B11). |
| At a real quit with an update ready (`will-quit`, not `exit`), `onWillQuit(pid)` starts a detached helper with an env of PATH/HOME/USER only | `src/main/updates/quit.ts:9-17`, `service.ts:184-205`, `helper.ts:130-146` | Windows starts its own helper (B10); the Mac path is unchanged. |
| The Mac helper's contract: arguments checked, wait for the pid (120 s), stage must be `<home>/updates/<X>/Claunes Agents.app`, target leaf and no symlink, exit 0 installed / 1 unverified / 2 refused arguments / 3 waited / 4 refused target or stage / 5 failed; writes `<home>/updates/last-result.json` and appends `<home>/logs/update-helper.log` | `src/main/updates/helper.ts:6-128` | Windows keeps those exit codes, files and result words (B10). |
| Old downloads go to the Trash through Finder, only inside `<home>/updates/`; the one hard delete is our own `.download-xxxxxx` folder (decision 87) | `src/main/updates/instance.ts:35-40`, `service.ts:164-168` | Windows: the Recycle Bin, same guard (B12); the hard delete is unchanged. |
| Texts: `no-gh` = `gh is not installed. Install it with Homebrew, then run gh auth login.`, `unsupported` = `Updates only for the copy in /Applications.` | `src/renderer/src/updates/updateText.ts:26-31` | Windows lines (B13). |
| Claude in Chrome is allowed by the same rule | `src/main/sessions/singleton.ts:136-137` | Stays off on Windows (B8, 1354). |
| The Windows env the Claude sessions get has 26 named variables; `WINDOWS_KEPT_ENV_NAMES` is exported | `src/main/profiles/env.ts:57-78` (slice 117a) | `gh` on Windows gets that list too (B7). |
| `electron-builder.yml` `win:` builds `dir` + `zip`, `artifactName: Claunes-Agents-${version}-win-${arch}.${ext}`, no signing; `builderArgs(stamp)` passes `-c.npmRebuild=false` and `-c.directories.output=builds\<stamp>` | `electron-builder.yml` (win), `scripts/lib/windowsBuilds.mjs:51-53` | The release job reuses `builderArgs`; the release asset is not electron-builder's zip (B2, P6). |
| The report-only Windows job on `[self-hosted, Windows, X64]` already builds `builds\<stamp>\win-unpacked` and smoke-launches it | `scripts/ci-windows.mjs:12-24`, `.github/workflows/ci-windows.yml:21-41` | B3 adds the packaging there as a report-only step. The runner service is NETWORK SERVICE (SDK-FACTS, 117b). |
| `release.yml` jobs: `build-arm64`, `build-x64`, `sign-x64`, `publish`, `publish-x64`; `publish` creates the release; `publish-x64` adds the Intel assets with `gh release upload --clobber` and may wait up to 24 h for its runner; tag check `[ "$TAG" = "v$VERSION" ]`; triggers are tags and `workflow_dispatch` only | `.github/workflows/release.yml:14-30,129,168,272,306,331` | The `windows` job is a sibling of `publish-x64` (B1). |
| This PC has no `gh` (`gh --version`: command not found); the runner has none either | spec 113 verification, 117b diagnostic runs | M0: waldo installs it machine-wide; the job prints `gh --version` first. |
| `System32\tar.exe`, PowerShell `Expand-Archive` and the version resource of the packaged exe | not recorded in `docs/SDK-FACTS.md` | **Probe, step 1 of 118a** (B3 prints it in the Windows CI log): see "Probes". |

## Behaviour

### 118a: release

**B1. `windows` job** (`.github/workflows/release.yml`). After the existing jobs, `needs: publish`, `runs-on: [self-hosted, Windows, X64]`, `timeout-minutes: 45`, `permissions: contents: write`,
`defaults.run.shell: cmd`. No secret and no `vars.*` are used; `GH_TOKEN: ${{ github.token }}` and `GH_REPO: ${{ github.repository }}` only in the upload step's `env:`. Steps in order: the pinned checkout
(`ref: ${{ env.TAG }}`, SHA as the other jobs), the pinned setup-node 24 (SHAs as `ci-windows.yml`), `gh --version` (fails the job; its message in the log comes from gh/cmd), `node scripts/install-windows.mjs`,
`node scripts/package-windows-release.mjs %TAG%`, then `gh release upload %TAG% dist-windows\waldo.Claunes.Agents-<X>-win.zip dist-windows\waldo.Claunes.Agents-<X>-win.zip.sha256 --clobber` (`<X>` from the
script's last output line `VERSION=<X>` written to `%GITHUB_ENV%` by a step before). No other job `needs: windows`; the Mac jobs are byte-for-byte unchanged. Like `publish-x64` it can wait for the PC
(GitHub drops a run queued 24 h): the release is complete with the Mac assets, the Release run can stay open up to 24 h while the PC is offline, and the next tag's Release run then waits behind it (cancel or re-run the old run); a failed or dropped `windows` job is re-run alone with `gh run rerun <id> --failed` (P3).

**B2. `scripts/package-windows-release.mjs`** (Windows only; elsewhere prints `package-windows-release: Windows only` and exits 2). Usage lines:
`node scripts/package-windows-release.mjs <tag>` (full) and `node scripts/package-windows-release.mjs --from <win-unpacked folder | latest> --out <dir>` (steps 4-7 only; `latest` is
`dirname(latestBuildExe(cwd))`). Steps, the first failure stops with its exit code:
1. (full only) `<tag>` must equal `v<VERSION file content>` and `package.json` version equals the file; otherwise `package-windows-release: tag <tag> does not match VERSION <X>`, exit 2.
2. (full only) `npm run build`, then `npx electron-builder` with `builderArgs('release')` (output `builds\release`), exit 3 on failure. The folder is `builds\release\win-unpacked`.
3. Output folder `dist-windows` (or `--out`) is created.
4. Version probe: `powershell.exe -NoProfile -NonInteractive -Command "(Get-Item -LiteralPath '<exe>').VersionInfo | ConvertTo-Json -Compress"` (absolute path, `'` and U+2018 U+2019 U+201A U+201B in the
   path doubled, no shell, 120 s); `ProductVersion` must equal `<X>` (observed: it is four-part `X.Y.Z.0`, so in practice `FileVersion` = `X.Y.Z` is the field that matches; both stay accepted); if only `FileVersion` does, that is accepted and both are printed; neither: `package-windows-release: the exe says <v>, expected <X>`, exit 4.
5. Stage `<out>\stage\Claunes Agents` = a copy of the win-unpacked folder (`fs.cpSync`, recursive), then the zip with `%SystemRoot%\System32\tar.exe -a -c -f <out>\waldo.Claunes.Agents-<X>-win.zip -C <out>\stage "Claunes Agents"`
   (exit 5 on failure). The zip holds one top-level folder `Claunes Agents` with `Claunes Agents.exe` in it.
6. Re-read: `tar.exe -xf <zip> -C <out>\check` must give `check\Claunes Agents\Claunes Agents.exe` (exit 6 otherwise); `<out>\stage` and `<out>\check` are moved to the Recycle Bin with `recycleCommand` of
   `scripts/lib/windowsBuilds.mjs` (a failure only prints `kept <path>`).
7. `<zip>.sha256` = `<64 hex>  waldo.Claunes.Agents-<X>-win.zip\n` (node `crypto`, as the Mac assets); prints `Zip: <path>`, `Sha: <path>`, and the last line `VERSION=<X>`.
Pure helpers in `scripts/lib/windowsRelease.mjs`: `windowsZipName(version)`, `checkTag(tag, version)`, `shaLine(hex, name)`, `tarCreateArgs(zip, stage)`, `versionProbeScript(exe)`, `judgeVersion(info, version)`.

**B3. Packaging in the report-only Windows CI job** (`scripts/ci-windows.mjs`). `ciSteps` gets a last step `[process.execPath, ['scripts/package-windows-release.mjs', '--from', 'latest', '--out', 'dist-windows']]`
after the smoke. The job stays `continue-on-error: true`, and the exit code is still the first non-zero. This runs B2 steps 4-7 on the real build of every push, so the version resource, `tar.exe` and the layout
are observed before any tag exists (the "Probes" answers come from this log).

### 118b: the download side of the app

**B5. Asset** (`src/main/updates/asset.ts`). `releaseZipName(version, arch, platform)`: `darwin` as today; `win32` + `x64` gives `waldo.Claunes.Agents-<X>-win.zip`; any other combination `undefined`.
`UpdateDeps` (`service.ts`) gets a required `platform: NodeJS.Platform` passed to every `releaseZipName` call (`service.ts:171`, `verify.ts:45`); `tests/updatesHelpers.ts` sets `platform: 'darwin'` and every
existing test that calls these functions passes `'darwin'` explicitly (no default may depend on the host).

**B6. Download.** Unchanged flow (lookup, timers, skip rules, numbers of 406-421). On Windows the two assets are `waldo.Claunes.Agents-<X>-win.zip` and its `.sha256`.

**B7. `gh` on Windows** (`src/main/updates/gh.ts`). `updateGhEnv(loginPath, base, platform)`: on `win32` the env holds exactly the names of `WINDOWS_KEPT_ENV_NAMES` (`src/main/profiles/env.ts`) that
have a value in `base`, then `PATH` (from `base.PATH ?? base.Path`; `loginPath` is undefined there), `GH_PROMPT_DISABLED=1`, `GH_NO_UPDATE_NOTIFIER=1`, `NO_COLOR=1`. Never `GH_TOKEN`, `GITHUB_TOKEN` or any
credential variable; `gh` uses its own login. `resolveExecutable(name, path, platform)` on `win32`: PATH split on `;`, a name with `\`, `/` or a drive letter is used as given, a bare name is tried as `<dir>\<name>.exe`
(`.exe` only); not found is `missing` as today. darwin behaviour unchanged. Callers pass the platform (`instance.ts:57-60`).

**B8. Which copy updates** (`version.ts`). `windowsInstallDir(env)` = `<LOCALAPPDATA>\Programs\Claunes Agents` (`LOCALAPPDATA` missing or empty: `null`).
`updatesAllowed({ isPackaged, exePath, env, platform })`: `darwin` as today; `win32`: `isPackaged`, not a test copy, `windowsInstallDir(env)` not null, and `win32.normalize(exePath).toLowerCase()` starts with
`<dir lower-cased>\`. Other platforms: false. `UPDATE_TARGET` for the service on Windows is `windowsInstallDir(env)`; `updateSeams(env, home, platform)` returns the no-seam value on `win32`.
`src/main/sessions/singleton.ts:137`: `chromeAllowed: process.platform !== 'win32' && updatesAllowed({ …, platform: process.platform })` (1354).

**B9. Verify** (`verifyWindowsRelease(dir, version, opts?)` in `src/main/updates/verifyWindows.ts`; `verify.ts` exports `sha256Matches`). In this order, the first failure names its check
(`VerifyCheck` is unchanged: only `'SHA-256'`, `'unpack'`, `'version'` occur):
1. `SHA-256`: `waldo.Claunes.Agents-<X>-win.zip` hashed itself equals the first field of the `.sha256` (`sha256Matches`).
2. `unpack`: `%SystemRoot%\System32\tar.exe -xf <zip> -C <dir>\x` exits 0 (600 s: the zip is about 417 MB; the version probe stays 120 s) and `<dir>\x\Claunes Agents\Claunes Agents.exe` exists.
3. `version`: the version probe of 118a B2 step 4 (the same PowerShell text, own copy) on that exe: `ProductVersion` or, failing that, `FileVersion` equals `<X>`. Observed (SDK-FACTS): `ProductVersion` is `X.Y.Z.0`, `FileVersion` is `X.Y.Z`; the check passes on either field equal to `<X>`.
Returns `{ ok: true, app: '<dir>\x\Claunes Agents' }` or `{ ok: false, check }`.

**B13. Wording** (`updateText.ts`). When the caller says Windows (`isWindowsRenderer()` of `src/renderer/src/lib/platformKeys.ts`, 119a): `no-gh` →
`gh is not installed. Install it with winget install GitHub.cli, then run gh auth login.`; `unsupported` → `Updates only for the copy in %LOCALAPPDATA%\Programs\Claunes Agents.` Every other line and every Mac line unchanged.

### 118c: the install side

**B11. Stage** (`service.ts`). On `win32`, `stage()` sends every other `<home>\updates\<X>` folder to the Recycle Bin (`deps.trash`), creates `<home>\updates\<X>` and copies `verified.app` to
`<home>\updates\<X>\Claunes Agents` with `fs.cp` (recursive), through an injected `deps.copyApp(from, to)` (darwin: `ditto`, as today). Everything else in `UpdateService` is platform-neutral already.

**B10. Install after quit** (`windowsHelperScript`, `spawnWindowsHelper` in `src/main/updates/helperWindows.ts`; `onWillQuit` calls it on `win32`, `spawnHelper` otherwise). Starts
`%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand <UTF-16LE base64 of the script>` detached (`windowsHide`, stdio ignored, `unref`),
env of only `SystemRoot`, `LOCALAPPDATA`, `USERPROFILE`, `TEMP` and `PATH=<SystemRoot>\System32;<SystemRoot>` (those with a value); the encoded argument must be shorter than 30 000 characters. The script holds
pid, staged path, target, version, reopen flag and home as single-quoted literals (`'` and U+2018 U+2019 U+201A U+201B doubled; none of them is a secret). Each step appends a line to `<home>\logs\update-helper.log`
and writes `<home>\updates\last-result.json` (`{ "version", "outcome", "step", "at" }`, the Mac's shape). Exit codes as the Mac helper. In order:
0. Arguments: pid integer, version `X.Y.Z`, reopen 0/1, all paths non-empty, else exit 2 (`refused arguments`). Guards, inside a try/catch that on an unexpected error writes result `refused` step `guard` and exits 4: `target` must be
   `<LOCALAPPDATA>\Programs\Claunes Agents` (compared case-insensitively, as `windowsInstallDir`), not a reparse point; the siblings `.previous`, `.failed` and `.new` must be in the same folder with the target's name plus the suffix and not
   reparse points; `staged` must be `<home>\updates\<version>\Claunes Agents`, a folder, not a reparse point; otherwise exit 4 (`refused` step `target` / `stage`). Test switches (only with `CLAUNES_TEST_COPY=1`; LOCALAPPDATA and the test
   Recycle folder must then lie under the temp folder): `CLAUNES_TEST_RENAME_SECONDS`, `CLAUNES_TEST_RECYCLE_DIR` (a Move into that folder instead of the Recycle Bin).
1. Wait: `Wait-Process -Id <pid> -Timeout 120`; the process still exists → result `waited` step `wait`, exit 3.
2. Re-check: `staged\Claunes Agents.exe` exists and its `ProductVersion` (or `FileVersion`) equals the version, else result `unverified` step `version`, exit 1.
3. Leftovers: a `Claunes Agents.previous`, `.failed` or `.new` next to the target is moved to the Recycle Bin first (a reparse point is refused; failure: result `failed` step `recycle`, exit 5).
4. Copy first: `Copy-Item -LiteralPath staged -Destination 'Claunes Agents.new' -Recurse` next to the target; the old app is not touched. On failure the partial `.new` goes to the Recycle Bin, result `failed` step `copy`, exit 5.
5. Rename aside: when the target exists, `Rename-Item target 'Claunes Agents.previous'`, retried every 500 ms for up to 30 s (P5); still failing → `.new` to the Recycle Bin, result `failed` step `rename`, exit 5, nothing has changed.
6. Put in place: `Rename-Item 'Claunes Agents.new' 'Claunes Agents'`. If that fails: `.previous` is renamed back to the target and `.new` recycled, result `failed` step `rename`, exit 5; if the rename back fails too, result `failed`
   step `rollback`, exit 5, the log says where the old version is (`.previous`; README: rename `Claunes Agents.previous` back to `Claunes Agents`).
7. Success: `.previous` and the stage folder `<home>\updates\<version>` go to the Recycle Bin (`DeleteDirectory(…,'OnlyErrorDialogs','SendToRecycleBin')`, a reparse point refused); a failure only logs `warning: could not recycle <path>`.
   Result `installed` step `done`.
8. Reopen (Restart now only, 411): `Start-Process -FilePath <SystemRoot>\explorer.exe -ArgumentList '"<target>\Claunes Agents.exe"'`: Explorer hands the launch to the running shell, so the app gets the user's real environment, not the
   helper's five variables (like `open` on the Mac); exit 0.
Result steps: `refused` (target, stage, guard; a bad-arguments exit 2 only logs, like the Mac helper), `waited` (wait), `unverified` (version), `failed` (recycle, copy, rename, rollback), `installed` (done). Disk: an update needs about three times the app size free while it installs (the stage, `Claunes Agents.new` and the old app exist at the same time); on a full disk the copy fails and the old app stays untouched with result `failed` step `copy`. Amended by waldo 2026-11-28 after the 118c review (swap order, rollback step, reopen).

**B12. Recycle Bin** (`instance.ts`). On `win32` `trashInUpdates` refuses any path not inside `<home>\updates\` (case-insensitive, `\` separators, no `..` segment) and moves it with the same
`DeleteDirectory` PowerShell as `recycleCommand`, path single-quoted as above. Only a folder directly inside `<home>\updates\` whose name is exactly `X.Y.Z` or `.download-xxxxxx` (6 hex) passes (amended after the 118c review: `...`, a trailing space or dot and deeper paths are refused).

**B14. Docs.** `docs/WINDOWS-ROADMAP.md` row e: `slice 118, done`. `README.md`, "Windows": `winget install GitHub.cli` and `gh auth login` once; first install
`gh release download -R waldo1001/waldo.Claunes.Agents -p "*-win.zip" -D %TEMP%\claunes`, then `Expand-Archive %TEMP%\claunes\*-win.zip -DestinationPath %LOCALAPPDATA%\Programs` (the folder `Claunes Agents` appears
there), and start `%LOCALAPPDATA%\Programs\Claunes Agents\Claunes Agents.exe`; after that updates come by themselves. If the probe M3 shows a Mark of the Web, add `Get-ChildItem -Recurse "%LOCALAPPDATA%\Programs\Claunes Agents" | Unblock-File`.

## Probes (before coding; answers go to `docs/SDK-FACTS.md`, section "Windows release zip (slice 118)")

Answered 2026-11-28 (CI Windows run 46146300424, SDK-FACTS): `ProductVersion=0.17.0.0`, `FileVersion=0.17.0` (the FileVersion fallback is what passes); `tar.exe` writes and reads the zip with forward-slash entries and the single top-level folder `Claunes Agents/`. The asset is about 417 MB (437,654,181 bytes), so every Windows update downloads that much (the Mac zip of 0.17.0 is 530,811,380 bytes, about 506 MB).

1. 118a step 1: run the B3 step in the Windows CI job (push a branch PR or dispatch `ci-windows.yml`): prints `ProductVersion` and `FileVersion` of the packaged exe, that `tar.exe -a -c -f x.zip` writes
   forward-slash entry names, and that `tar.exe -xf` reads them back. If `ProductVersion` differs from the app version the spec's B2 step 4 / B9 step 3 already fall back to `FileVersion`; record which one is right.
   If `tar.exe` cannot write or read the zip, stop and ask waldo (the alternative would be `Compress-Archive`/`Expand-Archive`).
2. 118c, by waldo or Gunter (manual M3): a file fetched with `gh release download` has no `Zone.Identifier` stream (`Get-Item <file> -Stream *`), and neither has what `Expand-Archive` writes. Decides whether the README's `Unblock-File` line stays.

## Interfaces

```ts
// src/main/updates/asset.ts
export function releaseZipName(version: string, arch: string, platform: NodeJS.Platform): string | undefined
// src/main/updates/gh.ts
export function updateGhEnv(loginPath: string | undefined, base: NodeJS.ProcessEnv, platform: NodeJS.Platform): Record<string, string>
// src/main/updates/version.ts
export function windowsInstallDir(env: NodeJS.ProcessEnv): string | null
export function updatesAllowed(input: { isPackaged: boolean; exePath: string; env: NodeJS.ProcessEnv; platform: NodeJS.Platform }): boolean
export function updateSeams(env: NodeJS.ProcessEnv, home: string, platform: NodeJS.Platform): UpdateSeams
// src/main/updates/verify.ts
export function sha256Matches(zip: string): boolean // was private
// src/main/updates/verifyWindows.ts
export function versionProbeScript(exe: string): string
export function judgeVersion(info: { ProductVersion?: string; FileVersion?: string }, version: string): boolean
export function verifyWindowsRelease(dir: string, version: string, opts?: { run?: (file: string, args: string[]) => Promise<{ code: number; out: string }> }): Promise<{ ok: true; app: string } | { ok: false; check: VerifyCheck }>
// src/main/updates/service.ts (UpdateDeps gains)
platform: NodeJS.Platform
copyApp(from: string, to: string): Promise<void>
// src/main/updates/helperWindows.ts
export function windowsHelperScript(input: { pid: number; staged: string; target: string; version: string; reopen: boolean; home: string }): string
export function spawnWindowsHelper(input: { home: string; pid: number; staged: string; target: string; version: string; reopen: boolean; env: NodeJS.ProcessEnv }): void
// scripts/lib/windowsRelease.mjs
export function windowsZipName(version: string): string
export function checkTag(tag: string, version: string): boolean
export function shaLine(hex: string, name: string): string
export function tarCreateArgs(zip: string, stage: string): string[]
export function versionProbeScript(exe: string): string
export function judgeVersion(info: { ProductVersion?: string; FileVersion?: string }, version: string): boolean
```

## Decisions

Followed: 406-421, 1298-1349, 1354, 1356, 1357. New, answered by waldo 2026-11-28; released as decisions 1406-1414 in order:

- **P1** The Windows version updates like the Mac, directly from the GitHub release: no installer, no Azure Trusted Signing, no signing job, no publisher check. Amends 1350 (signing), 1351 (NSIS installer; an update is a folder swap), 1352
  (job on `windows-2025`), 1353 (assets are a zip, not an installer) and 1355 (three parts).
- **P2** What the Windows updater verifies: the SHA-256 from the `.sha256` of the same release, the unpacked layout, and the exe's version equals the release version. There is no signature, so the trust is the waldo1001 account and the
  user's `gh` login (stated in the goal and README).
- **P3** The Windows zip is built and uploaded by a `windows` job of `release.yml` after `publish`, on the self-hosted `gunter-win` runner (no billed minutes), like the Intel Mac (decision 464 and docs/ci-runner.md): the release is complete with the Mac assets; the `windows` job (like `publish-x64`) can keep the Release run open while the PC is offline, up to 24 h, and the next tag's Release run then waits behind it (cancel or re-run the old run); the zip
  follows when the PC picks the job up; a dropped or failed job is re-run alone. `gh` must be installed on the runner (M0).
- **P4** Only a packaged, non-test copy whose exe lies in `%LOCALAPPDATA%\Programs\Claunes Agents\` updates itself; builds under `builds\` and any other folder never do.
- **P5** The helper copies the new folder next to the target as `Claunes Agents.new` first, then renames the old folder to `Claunes Agents.previous` and `.new` to the target, rolls back on failure, and only then recycles the old one; the rename is retried every 500 ms for up to 30 s (amended by waldo 2026-11-28 after the 118c review).
- **P6** The asset is `waldo.Claunes.Agents-<X>-win.zip` with its `.sha256`; inside is one folder `Claunes Agents` with the app. x64 only.
- **P7** First install: `gh release download` then `Expand-Archive` into `%LOCALAPPDATA%\Programs`, in the README; the Mark of the Web probe (M3) decides one extra `Unblock-File` line.
- **P8** The Windows unsupported line is `Updates only for the copy in %LOCALAPPDATA%\Programs\Claunes Agents.` (amends 1358).
- **P9** Three parts: 118a (release), 118b (download side of the app), 118c (install side), in that order; 118b also after 119a.

## Tests (Red first)

118a, `tests/releaseWindows.test.ts` (text files and pure helpers; it must pass on a Windows host too):
- `windowsZipName('0.19.0')` is `waldo.Claunes.Agents-0.19.0-win.zip`; `shaLine('ab…', name)` is `<hex>  <name>\n`; `checkTag('v0.19.0','0.19.0')` true, `checkTag('v0.19.1','0.19.0')` and `checkTag('0.19.0','0.19.0')` false.
- `tarCreateArgs(zip, stage)` is `['-a','-c','-f', zip, '-C', stage, 'Claunes Agents']`.
- `judgeVersion({ ProductVersion: '0.19.0' }, '0.19.0')` true; `{ FileVersion: '0.19.0' }` true; `{ ProductVersion: '1.0.0', FileVersion: '0.19.0' }` true; `{}` and a different version false.
- `versionProbeScript("C:\\a'b\\x.exe")` doubles `'` and U+2019, uses `-LiteralPath`.
- `release.yml` has a job `windows` with `needs: publish`, `runs-on: [self-hosted, Windows, X64]`, `timeout-minutes: 45`; no other job lists `windows` in its `needs`; no line of the job holds `secrets.` or `vars.`; the upload line names exactly the `.zip` and `.zip.sha256` and `--clobber`; every `uses:` of the job is pinned by a 40-hex SHA; the job has no `pull_request` trigger (the file's `on:` is unchanged).
- the Mac jobs of `release.yml` are unchanged: `tests/ciWorkflow.test.ts` keeps all its rules and gets one for the sixth job.
- `node scripts/package-windows-release.mjs` off Windows exits 2 with `package-windows-release: Windows only` (`it.skipIf(process.platform === 'win32')`).
- `tests/npmScripts.test.ts`: `ciSteps` ends with the packaging step.
- Real (`describe.skipIf(process.platform !== 'win32')`, runs in the Windows job): `--from <a temp folder with a copy of node.exe named 'Claunes Agents.exe'> --out <temp>` creates the zip and `.sha256`; the sha line matches the file. (The version probe of a copied node.exe answers node's own version; the test passes that version through an env var `CLAUNES_RELEASE_TEST_VERSION` that the script honours only together with `--from`.)
Mutation 118a: remove `needs: publish` from the `windows` job: the `needs` test fails.

118b:
- `tests/updatesAssetWindows.test.ts`: `releaseZipName('1.2.3','x64','win32')` is `waldo.Claunes.Agents-1.2.3-win.zip`; `('1.2.3','arm64','win32')` undefined; `('1.2.3','x64','darwin')` the `-intel.zip`; `('1.2.3','arm64','darwin')` the plain zip; `('1.2.3','x64','linux')` undefined.
- `tests/updatesGhWindows.test.ts`: `updateGhEnv(undefined, { Path: 'C:\\g', SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\U', GH_TOKEN: 'x', GITHUB_TOKEN: 'y', ANTHROPIC_API_KEY: 'z' }, 'win32')` holds `SystemRoot`, `USERPROFILE`, `PATH='C:\\g'`, the three GH flags and none of the three secrets; the darwin result for the old input is unchanged. `runGh` with a temp folder holding `gh.exe` (an empty file) on a `;`-PATH resolves it (skip on non-win32: it runs the real process; the resolution part is a pure function `resolveExecutable` tested on every host with `platform` passed).
- `tests/updatesVersionWindows.test.ts`: `windowsInstallDir({ LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' })` is `C:\\Users\\a\\AppData\\Local\\Programs\\Claunes Agents`; empty env null. `updatesAllowed` win32 true for `C:\\Users\\a\\AppData\\Local\\Programs\\Claunes Agents\\Claunes Agents.exe`, true in other case (`c:\\users\\A\\appdata\\local\\programs\\claunes agents\\x.exe`), false for `C:\\Users\\a\\AppData\\Local\\Programs\\Claunes Agents2\\x.exe`, false for `...\\builds\\20261128-010101\\win-unpacked\\Claunes Agents.exe`, false for a test copy, false when not packaged, false with no `LOCALAPPDATA`; `'linux'` false; darwin cases as before with `platform: 'darwin'`. `updateSeams({ CLAUNES_TEST_COPY: '1', CLAUNES_UPDATE_TARGET: 'C:\\x', … }, home, 'win32')` is the no-seam value.
- `tests/updatesVerifyWindows.test.ts` (fake `run`): a correct zip + sha with a fake runner answering the extract (creating the exe file in a temp dir) and a version probe JSON `{"ProductVersion":"1.2.3"}` gives `{ ok: true }`; wrong sha gives `SHA-256`; extract exit 1 gives `unpack`; extract ok but no exe gives `unpack`; probe `{"ProductVersion":"1.2.4"}` gives `version`; the result order is SHA-256 before unpack before version.
- `tests/updatesVerifyWindows.real.test.ts` (`skipIf(process.platform !== 'win32')`): builds a real zip with `tar.exe` from a temp `Claunes Agents` folder holding a copy of `node.exe` as `Claunes Agents.exe`, then `verifyWindowsRelease(dir, <node's ProductVersion read by the probe>)` is ok.
- `tests/updateTextWindows.test.ts`: `no-gh` and `unsupported` lines on `windows: true` are the literal strings of B13; with `windows: false` the Mac lines; every other kind is the same in both.
- Existing tests that call changed functions pass `platform: 'darwin'` explicitly: `tests/updatesAsset.test.ts`, `updatesVersion.test.ts`, `updatesGh.test.ts`, `updatesVerify.test.ts`, `updatesText.test.ts`, `updatesHelpers.ts` (they must give the same results as before).
Mutation 118b: make `updatesAllowed` case-sensitive on win32: the upper/lower-case test fails.

118c:
- `tests/updatesWindowsStage.test.ts` (fake `copyApp`, fake `trash`, real temp dirs, `platform: 'win32'` in the deps): after a download that verifies, `<home>/updates/<X>/Claunes Agents` is the staged folder; an older `<X>` folder was passed to `trash`; `onWillQuit` calls the Windows spawn with `staged` = that path, not `Claunes Agents.app`; with `platform: 'darwin'` the Mac path (`.app`, `ditto`) is unchanged (the existing `updatesService.test.ts` passes untouched except `platform`).
- `tests/updatesWindowsHelper.test.ts` (text of the script and `spawnWindowsHelper` with a fake `spawn`): the script holds pid/version/paths as literals; a path with `'` and one with U+2019 are doubled; `windowsHelperScript` throws for a pid that is not an integer, a version that is not `X.Y.Z`, a `target` that is not `<LOCALAPPDATA>\\Programs\\Claunes Agents`; the steps appear in the order of B10 (copy to `.new` before the first rename; the copy never targets the target itself; the rollback step is distinct); reopen through `explorer.exe`; the script reads only `CLAUNES_TEST_COPY`, `CLAUNES_TEST_RENAME_SECONDS`, `CLAUNES_TEST_RECYCLE_DIR`, `LOCALAPPDATA`, `SystemRoot`, and every test switch line holds `$testMode`; it never contains `Remove-Item` or `rd /s` (no hard delete); the spawn gets `powershell.exe` (absolute path), `-NoProfile`, `-NonInteractive`, `-EncodedCommand` with a base64 shorter than 30 000 characters that decodes (UTF-16LE) to the script, `windowsHide: true`, `detached: true`, stdio `ignore`, and an env of only the five names (the reopen does not rely on it). The B12 guard test covers `...`, a trailing space or dot, deeper paths and non-version names.
- `tests/updatesWindowsHelper.real.test.ts` (`skipIf(process.platform !== 'win32')`, temp dirs only, never the real `%LOCALAPPDATA%\Programs`; amended by waldo 2026-11-28 after the 118c review): the exe is a tiny console exe the test compiles with Windows PowerShell 5.1 `Add-Type -OutputAssembly` (AssemblyFileVersion and AssemblyInformationalVersion 7.7.7), no copy of electron.exe. The script accepts the `LOCALAPPDATA` override, `CLAUNES_TEST_RENAME_SECONDS=2` and `CLAUNES_TEST_RECYCLE_DIR` (a Move into a test folder instead of the Bin) only when `CLAUNES_TEST_COPY=1` and the folders are under `os.tmpdir()`. Exactly ONE case uses the real Recycle Bin: the success install run without `CLAUNES_TEST_COPY` (with the test switches set, which it must ignore): exit 0, `installed`, new exe in the target, `.previous` gone, nothing in the test Recycle folder. All other cases use the stub: install, no old target, leftovers `.previous`/`.failed`/`.new` recycled first, a locked target (a child whose cwd is the target) = `failed rename`, exit 5, old app untouched, `.new` recycled; version mismatch = `unverified`, exit 1; wrong stage, LOCALAPPDATA or Recycle folder outside tmp, wrong target = exit 4. The rollback step is covered by the script-text test only (not reproducible in a real run).
Mutation 118c: change the rename-aside step so it deletes instead of renaming (`Remove-Item` in place of `Rename-Item`): the "never contains Remove-Item" and the step-order tests fail (and the real test).

## Smoke

All parts: `npm test`, typecheck, build on the Mac; the report-only Windows CI job after landing (118a adds the packaging step, 118b/118c their real tests). Mac smoke of 118b/118c: `scripts/smoke.sh` on a test copy with a scratch `CLAUNES_HOME`
shows the app starts and Settings still reads `Updates only for the copy in /Applications.` (no Windows text on the Mac).

## Manual steps for waldo and Gunter

- **M0 (waldo, before the first Windows asset):** install `gh` machine-wide on the Windows PC so the runner service (NETWORK SERVICE) sees it: `winget install --id GitHub.cli --scope machine`, then restart the runner service. The `windows` job fails at its first step with gh's own error until then.
- **M1 (after the first release with 118a):** `gh release view vX.Y.Z -R waldo1001/waldo.Claunes.Agents` lists six assets (the four Mac ones, `waldo.Claunes.Agents-X.Y.Z-win.zip` and `.sha256`); the Windows CI log of 118a shows the probe answers (record them in SDK-FACTS).
- **M2 (Gunter, Windows):** install the previous release by the README steps, start it, publish the next release; within about an hour (or Settings > check now) the sidebar says `Update X ready`; Restart now reopens the new version and that app finds `gh` (the reopen goes through Explorer, so it should have the user's real PATH; Settings must not say no-gh; if `explorer.exe <exe>` does not hand the launch to the running shell, because of the setting 'Launch folder windows in a separate process' or no Explorer shell, the app may still lack the user's environment: check that). Watch for a failed `.new` to target rename caused by a Defender scan: it is a safe `failed` step `rename` with rollback, but note if it is frequent; `%LOCALAPPDATA%\Programs` holds no `Claunes Agents.previous` or `.new`; `%USERPROFILE%\.claunes\logs\update-helper.log` (or the Claunes home) shows the steps.
- **M3 (Gunter):** `Get-Item <zip fetched by gh> -Stream *` shows no `Zone.Identifier`; after `Expand-Archive`, `Claunes Agents.exe` starts without a SmartScreen prompt. If not, keep the `Unblock-File` line in the README.

## Files

118a owns `scripts/package-windows-release.mjs`, `scripts/lib/windowsRelease.mjs` and `.d.mts`, `tests/releaseWindows.test.ts`; edits `.github/workflows/release.yml` (the new job and its header line only), `tests/ciWorkflow.test.ts` (one rule),
`scripts/ci-windows.mjs` (one step), `tests/npmScripts.test.ts`, `.claude/skills/claunes-release/SKILL.md` (section 4: the Windows pair of assets is added after `publish` by the `windows` job and may come late; failure steps: a lone failed `windows` job is
re-run with `gh run rerun <id> --failed`), `docs/SDK-FACTS.md`, `docs/slices/STATUS.md`. 118b and 118c: see the frontmatter. `src/shared/contracts.ts` is not touched (`UpdateStatus` is unchanged).

## Done when

README rules, the `STATUS.md` rows, the review by `claunes-reviewer` for each part, then land. 118a's probe (SDK-FACTS) is recorded before 118b/118c start coding on it; M0 to M3 are waldo's and Gunter's.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1 (tar.exe, the exe version resource, Mark of the Web).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
