---
slice: 118
title: Windows updates: signed installer
parts: 118a, 118b
depends: 117
owns.118a: tests/releaseWindows.test.ts, scripts/check-windows-signature.mjs
edits.118a: electron-builder.yml, .github/workflows/release.yml, tests/ciWorkflow.test.ts, docs/SDK-FACTS.md, docs/slices/STATUS.md
owns.118b: src/main/updates/verifyWindows.ts, src/main/updates/helperWindows.ts, tests/updatesWindows.test.ts, tests/updatesWindowsHelper.test.ts, tests/updateTextWindows.test.ts
edits.118b: src/main/updates/version.ts, src/main/updates/service.ts, src/main/updates/instance.ts, src/main/updates/verify.ts, src/main/sessions/singleton.ts, src/shared/contracts.ts, src/renderer/src/updates/updateText.ts, docs/WINDOWS-ROADMAP.md, README.md, docs/slices/STATUS.md
---

# Slice 118: Windows updates: signed installer

`queued`, released by Gunter for waldo 2026-11-26. Depends on: 117 (Windows packaging). Decisions: 406-421 (slice 50, updates) and 1298-1349 (Windows) stand; 1350-1358 (P1-P9 below, in order) add to them. Owns: see the
frontmatter. Parts 118a (release), then 118b (the app's Windows update path). Fifth slice of the Windows port (`docs/WINDOWS-ROADMAP.md`, row e).

## Goal

Every release tag also builds, signs (Azure Trusted Signing, publisher waldo) and attaches a per-user Windows installer. A Windows copy installed with it
looks for updates with the user's own `gh` like the Mac (decisions 406-421), accepts an update only when its Authenticode signature is valid and names the
pinned publisher, and installs it silently after Claunes quits (Restart now reopens it).

Out of scope, by name: Claude in Chrome on Windows (stays off, P5); an in-app rollback (415 stands: install an older Setup from the release page); signing the
local builds of `scripts/build-windows.mjs` (unsigned, 117); Codex and Copilot (row f); the Windows UI wording of row g.

## Verified against the code (2026-11-26, main at d535f5a)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Updates use the user's `gh`: `api repos/waldo1001/waldo.Claunes.Agents/releases/latest`, then `release download v<X> -p <zip> -p <zip>.sha256` | `src/main/updates/service.ts:141,170-171`, `version.ts:6` | Windows downloads its own two assets the same way (B5). |
| The Mac check order is SHA-256, unpack, codesign, team (`UPDATE_TEAM = '92A2K3Q7NH'`), Gatekeeper, version; `VerifyCheck` names the failed check | `src/main/updates/verify.ts:6,38-54`, `version.ts:7` | Windows: SHA-256, signature, publisher, version (B6). `VerifyCheck` gains `'publisher'`. |
| Only the packaged copy under `/Applications/Claunes Agents.app/Contents/MacOS/` that is not a test copy may update | `src/main/updates/version.ts:8-16` | Windows rule in B4. |
| Claude in Chrome is allowed by the same rule | `src/main/sessions/singleton.ts:136-137` | B9 keeps it off on Windows (P5). |
| At a real quit with an update ready, a detached zsh helper (`<home>/updates/install.zsh`) waits for the pid, verifies, swaps, reopens on Restart now; exit 0/1/4/5 | `src/main/updates/quit.ts`, `helper.ts:13,100-128`, `service.ts:16-37` | Windows gets its own helper (B7). |
| Old downloads go to the Trash through Finder, only inside `<home>/updates/` | `src/main/updates/instance.ts` (`trashInUpdates`) | Windows: the Recycle Bin, same guard (B8). |
| Update texts, among them `gh is not installed. Install it with Homebrew, then run gh auth login.` and `Updates only for the copy in /Applications.` | `src/renderer/src/updates/updateText.ts:26-31` | Windows variants (P8, P9). |
| `release.yml` has one job `release` on `[self-hosted, claunes]` that signs, notarizes and uploads the Mac zip and `.sha256` with `gh release create/upload`; secrets reach steps only through `env:` | `.github/workflows/release.yml:26-116`; `tests/ciWorkflow.test.ts:96-104` | A second job `windows` (B2), the same secret rule. |
| electron-builder 26.18.0 signs with Azure Trusted Signing through `win.azureSignOptions` (`publisherName`, `endpoint`, `certificateProfileName`, `codeSigningAccountName`), authenticating with Entra ID environment variables, by installing and calling the `TrustedSigning` PowerShell module | `node_modules/app-builder-lib/out/options/winOptions.d.ts:121-150`, `out/codeSign/windowsSignAzureManager.js:29-68` | B1, B2: no key file anywhere. |
| This PC has no `gh` | `gh --version` → command not found | The no-gh line matters on Windows (P8). |

## Behaviour

### 118a: release

**B1. Installer** (`electron-builder.yml`). A new section, used only by the release job (117's local `win.target` stays `dir` + `zip`):

```yaml
nsis:
  oneClick: true
  perMachine: false
  deleteAppDataOnUninstall: false
  artifactName: Claunes-Agents-Setup-${version}-win-${arch}.${ext}
```

It installs per user into `%LOCALAPPDATA%\Programs\Claunes Agents\` without admin rights, with a Start menu entry and an uninstaller. The uninstaller never
touches `~/.claunes` or `%APPDATA%\Claunes Agents` (no hard deletes of user data).

**B2. Release job** (`.github/workflows/release.yml`, P3). A second job `windows`, `needs: release`, `runs-on: windows-2025`, the same pinned checkout and
setup-node SHAs, node 24, checkout of the tag. Steps:
1. `node scripts/install-windows.mjs`, `npm run build`.
2. `npx electron-builder --win nsis --x64 --publish never -c.win.azureSignOptions.publisherName="$WINDOWS_PUBLISHER" -c.win.azureSignOptions.endpoint="$AZURE_SIGN_ENDPOINT" -c.win.azureSignOptions.codeSigningAccountName="$AZURE_SIGN_ACCOUNT" -c.win.azureSignOptions.certificateProfileName="$AZURE_SIGN_PROFILE"`,
   with `env:` `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` from `secrets.*` and the four others from `vars.*`. Bash shell.
3. `node scripts/check-windows-signature.mjs dist/Claunes-Agents-Setup-<X>-win-x64.exe "$WINDOWS_PUBLISHER" <X>`: B6's three signature checks on the
   built installer; a failure ends the job before anything is uploaded.
4. `dist/Claunes-Agents-Setup-<X>-win-x64.exe.sha256`, one line `<hex>  Claunes-Agents-Setup-<X>-win-x64.exe` (node crypto).
5. `gh release upload "$TAG" <exe> <exe>.sha256 --clobber` with `GH_TOKEN: ${{ github.token }}` (the Mac job created the release).
Only these two Windows assets (P4).

**B3. `scripts/check-windows-signature.mjs <file> <publisher> <version>`.** Runs the PowerShell query of B6.2 and the three rules of B6.2-B6.4 on one file.
It carries its own copy of the query and the rules (118a lands before 118b's `verifyWindows.ts` exists, and the main process does not import from
`scripts/`); 118b's test checks that both give the same verdict on the same fixtures. Exit 0 when the status is `Valid`, the publisher equal and the version
equal; else exit 1 and print `check-windows-signature: <check> failed` (`<check>` one of `signature`, `publisher`, `version`). It exports
`judge(info, publisher, version)` for the tests and runs its main only as the entry file.

### 118b: the app's Windows update path

**B4. Which copy updates** (`updatesAllowed` in `version.ts`). On `win32`: `isPackaged`, not a test copy, and the lower-cased `exePath` starts with the
lower-cased `<LOCALAPPDATA>\Programs\Claunes Agents\` (`LOCALAPPDATA` from the env; missing → false). macOS unchanged.

**B5. Download.** On Windows the assets are `Claunes-Agents-Setup-<X>-win-x64.exe` and its `.sha256` (`gh release download v<X> -R … -p <exe> -p <exe>.sha256 -D <dir>`);
lookup, timers, skip rules and numbers stay those of 406-421.

**B6. Verify** (`verifyWindowsRelease(dir, version, { publisher })` in `src/main/updates/verifyWindows.ts`), in this order, the first failure names its check:
1. `SHA-256`: the exe hashed itself equals the first field of the `.sha256` (as `sha256Matches`).
2. `signature`: `powershell.exe` (absolute, `%SystemRoot%\System32\WindowsPowerShell\v1.0\`) `-NoProfile -NonInteractive -Command` with the query
   `$s = Get-AuthenticodeSignature -LiteralPath '<path>'; [pscustomobject]@{ status = [string]$s.Status; subject = [string]$s.SignerCertificate.Subject; version = [string](Get-Item -LiteralPath '<path>').VersionInfo.ProductVersion } | ConvertTo-Json -Compress`
   (`'` in the path doubled; no shell; 120 s timeout). `status` must be `Valid`.
3. `publisher`: the `CN=` value of `subject` (up to the next `,` outside quotes) equals `WINDOWS_PUBLISHER` exactly.
4. `version`: `version` equals `<X>` (probe step 1: the installer's ProductVersion is the app version; if not, compare `FileVersion` and record it).
`VerifyCheck` (in `verify.ts`) gains `'publisher'`. `WINDOWS_PUBLISHER` is a constant in `version.ts`, set to the name M0 records (P1); before M0 it is
not known, so 118b's coder stops at step 0 when `docs/SDK-FACTS.md` has no section "Windows publisher (slice 118)" and asks for it.

**B7. Install after quit** (`spawnWindowsHelper` in `src/main/updates/helperWindows.ts`; wired where `service.ts` calls `spawnHelper`, by platform). Starts
`powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand <script>` detached (stdio ignored, unref), with an env of only
`SystemRoot`, `LOCALAPPDATA`, `USERPROFILE`, `TEMP` and `PATH` (those that have a value). The script holds the pid, staged path, version, reopen flag and the pinned publisher
as literals (no secret), and:
1. `Wait-Process -Id <pid> -Timeout 120`; still running → result `failed` step `wait`, exit 5.
2. Re-checks the staged installer with B6.2-B6.4 (closes the gap between download and install); a failure → result `unverified` step `<check>`, exit 1.
3. `Start-Process -FilePath <staged> -ArgumentList '/S' -Wait -PassThru`; exit code not 0 → result `failed` step `install`, exit 5.
4. Moves `<home>\updates\<X>\` to the Recycle Bin (B8); a failure only logs `warning: could not recycle <path>`.
5. Writes the same `last-result.json` the Mac helper writes (`{ version, outcome: 'installed', step: 'done' }`), exit 0.
6. Reopen (Restart now only, decision 411): `Start-Process '<LOCALAPPDATA>\Programs\Claunes Agents\Claunes Agents.exe'`.

**B8. Recycle Bin** (`instance.ts`). On Windows `trashInUpdates` refuses any path not inside `<home>\updates\` (case-insensitive, `\` separators) and uses
`[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory(<path>,'OnlyErrorDialogs','SendToRecycleBin')` (or `DeleteFile` for a file) through
`powershell.exe -NoProfile -Command`, path single-quoted with `'` doubled.

**B9. Claude in Chrome stays off on Windows** (P5, `singleton.ts:137`): `chromeAllowed: process.platform !== 'win32' && updatesAllowed(...)`.

**B10. Wording** (`updateText.ts`, P8, P9). On Windows (`navigator.userAgent` contains `Windows`): `no-gh` →
`gh is not installed. Install it with winget install GitHub.cli, then run gh auth login.`; `unsupported` →
`Updates only for the installed copy (Claunes Agents Setup).` Every other line and the Mac lines unchanged; `unverified` shows the check name, now possibly `publisher`.

**B11. Docs.** `docs/WINDOWS-ROADMAP.md` row e: "slice 118". `README.md`: how to install on Windows (Setup from the release page, `winget install GitHub.cli`,
`gh auth login`).

## Interfaces

```ts
// src/main/updates/version.ts
export const WINDOWS_PUBLISHER: string // the CN M0 records
export function windowsInstallDir(env: NodeJS.ProcessEnv): string | null // `${LOCALAPPDATA}\\Programs\\Claunes Agents`
export function updatesAllowed(input: { isPackaged: boolean; exePath: string; env: NodeJS.ProcessEnv; platform?: NodeJS.Platform }): boolean
export function updateAssets(version: string, platform?: NodeJS.Platform): { file: string; sha: string }
// src/main/updates/verify.ts
export type VerifyCheck = 'SHA-256' | 'unpack' | 'signature' | 'team' | 'Gatekeeper' | 'version' | 'publisher'
// src/main/updates/verifyWindows.ts
export function windowsSignatureQuery(path: string): string
export function commonName(subject: string): string | null
export function judgeWindowsSignature(info: { status: string; subject: string; version: string }, publisher: string, version: string): VerifyCheck | null
export function verifyWindowsRelease(dir: string, version: string, opts: { publisher: string; run?: (file: string, args: string[]) => Promise<{ code: number; out: string }> }): Promise<{ ok: true; app: string } | { ok: false; check: VerifyCheck }>
// src/main/updates/helperWindows.ts
export function windowsHelperScript(input: { pid: number; staged: string; version: string; reopen: boolean; publisher: string; home: string; installDir: string }): string
export function spawnWindowsHelper(input: { home: string; pid: number; staged: string; version: string; reopen: boolean; env: NodeJS.ProcessEnv }): void
```

## Decisions

Followed: 406-421, 1298-1349. Answers by Gunter for waldo (decision 1298), 2026-11-26:

- **P1** Windows releases are signed with Azure Trusted Signing; the updater accepts only a valid Authenticode signature whose publisher is pinned in the code; the
  validated identity is waldo's own (individual).
- **P2** Windows installs with a per-user NSIS installer into `%LOCALAPPDATA%\Programs\Claunes Agents`; an update runs the new installer silently after quit;
  only that copy updates itself.
- **P3** The Windows release is built, signed and attached by a second job of `release.yml` on GitHub's `windows-2025` runner, after the Mac job.
- **P4** Windows release assets: the signed installer and its `.sha256` only; local builds keep the folder and zip.
- **P5** Claude in Chrome stays off on Windows until a later slice tests it.
- **P6** Two parts, 118a (release) then 118b (app), after 117.
- **P7** Windows downloads with the user's `gh`, as decision 406.
- **P8** Windows no-gh line: `gh is not installed. Install it with winget install GitHub.cli, then run gh auth login.`
- **P9** Windows unsupported line: `Updates only for the installed copy (Claunes Agents Setup).`

The exact publisher name follows from P1: M0 records it and `WINDOWS_PUBLISHER` pins it; 118b does not land without it.

## Tests (Red first)

118a, `tests/releaseWindows.test.ts` (reads files as text):
- `release.yml` has a job `windows` with `needs: release`, `runs-on: windows-2025`, steps in the order of B2, and `--publish never`.
- `AZURE_CLIENT_SECRET`, `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` appear only as `env:` values `${{ secrets.* }}`, never in a `run:` line; the four signing values come from `vars.*`.
- the upload line uploads exactly the `.exe` and its `.exe.sha256`.
- `electron-builder.yml` has the `nsis:` block of B1 (`oneClick: true`, `perMachine: false`, `deleteAppDataOnUninstall: false`, the artifactName), and 117's `win.target` is unchanged.
- `scripts/check-windows-signature.mjs` with a fake runner answering `{"status":"Valid","subject":"CN=W, O=W","version":"1.2.3"}` for publisher `W` and `1.2.3` → exit 0; `status` `NotSigned` → exit 1 and `signature failed`.
- `tests/ciWorkflow.test.ts`'s existing release rules still pass (no secret echoed, SHAs pinned).

118b:
- `tests/updatesWindows.test.ts`: `updatesAllowed({ isPackaged: true, exePath: 'C:\\Users\\t\\AppData\\Local\\Programs\\Claunes Agents\\Claunes Agents.exe', env: { LOCALAPPDATA: 'C:\\Users\\t\\AppData\\Local' }, platform: 'win32' })` → true; same with `CLAUNES_TEST_COPY: '1'` → false; exe under `builds\\` → false; no `LOCALAPPDATA` → false; lower-case path → true.
- `updateAssets('1.2.3', 'win32')` → `{ file: 'Claunes-Agents-Setup-1.2.3-win-x64.exe', sha: 'Claunes-Agents-Setup-1.2.3-win-x64.exe.sha256' }`; on darwin the existing zip names.
- `commonName('CN="waldo, x", O=y')` → `'waldo, x'`; `commonName('CN=waldo, O=y')` → `'waldo'`; `commonName('O=y')` → null.
- `judgeWindowsSignature({ status: 'Valid', subject: 'CN=P', version: '1.2.3' }, 'P', '1.2.3')` → null; `status: 'HashMismatch'` → `'signature'`; `CN=Q` → `'publisher'`; version `1.2.2` → `'version'`.
- `verifyWindowsRelease` with a temp dir, an exe whose `.sha256` is wrong → `{ ok: false, check: 'SHA-256' }` and the fake runner was not called.
- `windowsSignatureQuery("C:\\a\\it's.exe")` contains `'C:\\a\\it''s.exe'` twice and `ConvertTo-Json -Compress`.
- the Windows assets and check code are byte-identical in verdict to `scripts/check-windows-signature.mjs` on the four fixtures above (imported both).
- `tests/updatesWindowsHelper.test.ts`: `windowsHelperScript({...})` contains `Wait-Process -Id 4242 -Timeout 120`, the re-check before `Start-Process`, `-ArgumentList '/S'`, `SendToRecycleBin`, writes `last-result.json`; with `reopen: false` there is no `Start-Process` of `Claunes Agents.exe`.
- `spawnWindowsHelper` with a fake spawn: `powershell.exe` by absolute path, args start `['-NoProfile','-NonInteractive','-WindowStyle','Hidden','-EncodedCommand']`, `detached: true`, `stdio: 'ignore'`, `unref` called; env keys exactly the five of B7 that have values.
- `trashInUpdates` on Windows refuses `C:\\other\\x` and accepts `C:\\h\\updates\\1.2.3` (case-insensitive).
- `chromeAllowed` is false on `win32` even when `updatesAllowed` is true.
- `tests/updateTextWindows.test.ts`: the two Windows strings of B10 for a Windows user agent; the Mac strings for a Mac user agent; `unverified` with `publisher` → `1.2.3 could not be verified: publisher`.

**Mutations.** 118a M1: drop `needs: release` from the `windows` job; the job test must fail. 118b M2: make `judgeWindowsSignature` skip the publisher
check; the `CN=Q` case must fail.

## Smoke

On the Mac (118b): `scripts/smoke.sh` as in every slice (scratch home and `--user-data-dir`, `CLAUNES_TEST_COPY=1`, fake SDK, fake `gh` through
`CLAUNES_UPDATE_*` as slice 50 does): the Updates card shows the Mac lines, no regression. 118a: `gh workflow run release.yml` is NOT run by the coder (a release
is waldo's); the job is checked by its tests and by M1.

## Manual steps for waldo and Gunter

- **M0** (waldo, blocking: before 118a's first real release and before 118b lands): create an Azure Trusted Signing account and a certificate profile with
  individual identity validation; an Entra app registration with the role "Trusted Signing Certificate Profile Signer"; repo secrets `AZURE_TENANT_ID`,
  `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`; repo variables `AZURE_SIGN_ENDPOINT`, `AZURE_SIGN_ACCOUNT`, `AZURE_SIGN_PROFILE`, `WINDOWS_PUBLISHER` (the exact
  CN of the profile's certificate). Record that CN in `docs/SDK-FACTS.md` under "Windows publisher (slice 118)".
- **M1** (after both parts, with the next release): on Windows install `Claunes-Agents-Setup-<X>-win-x64.exe` from the release page; `winget install GitHub.cli`
  and `gh auth login`; the Updates card says up to date. At the following release the card shows `<Y> is ready`; Restart now installs it silently and reopens
  `<Y>`. Probe step 1 of B6.4 (ProductVersion) is confirmed or corrected here.

## Files

118a owns `scripts/check-windows-signature.mjs`, `tests/releaseWindows.test.ts`; one-concern edits: `electron-builder.yml` (`nsis:`), `.github/workflows/release.yml`
(job `windows`), `tests/ciWorkflow.test.ts` (if a rule must name the new job), `docs/SDK-FACTS.md`, `docs/slices/STATUS.md` (row 118a).
118b owns `src/main/updates/verifyWindows.ts`, `src/main/updates/helperWindows.ts`, `tests/updatesWindows.test.ts`, `tests/updatesWindowsHelper.test.ts`,
`tests/updateTextWindows.test.ts`; one-concern edits: `version.ts` (B4, assets, `WINDOWS_PUBLISHER`), `service.ts` (assets, verify and helper by platform),
`instance.ts` (B8, platform wiring), `verify.ts` (`VerifyCheck`), `singleton.ts` (B9), `src/shared/contracts.ts` (add-only, if the check type lives there),
`updateText.ts` (B10), `docs/WINDOWS-ROADMAP.md` (row e), `README.md`, `docs/slices/STATUS.md` (row 118b).

## Done when

Each part: tests green on the Mac, its mutation fails its named test, the Mac smoke passes, `STATUS.md` row `review (branch <name>)`, `claunes-reviewer`
returned LAND, then the coder lands and sets the row to `done`. 118b lands only after M0 (from P1). M1 follows with the next release.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions. (Gunter for waldo, decision 1298; the
  publisher's exact name is a recorded fact from M0, not a choice.)
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (Installer
  ProductVersion: B6.4 probe; Azure signing: electron-builder's own code, cited.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.

> Note (slice 113 review round 1, decision 1381): slice 113 already changed `src/main/updates/service.ts` where it assumed POSIX (`basename`, the `join` check of the one guarded hard delete). Read the file as it is on main before the 118b edits; re-check any line number above.
