---
slice: 53
title: Intel build
parts: 53a, 53b
depends: 18, 50
owns.53a: src/main/updates/asset.ts, tests/updatesAsset.test.ts
edits.53a: src/main/platform/bundledBinary.ts, src/main/updates/service.ts, src/main/updates/verify.ts, src/main/updates/instance.ts, tests/bundledBinary.test.ts, tests/updatesService.test.ts, tests/updatesVerify.test.ts, tests/updatesIpc.test.ts
owns.53b: scripts/check-bundle-arch.sh, tests/checkBundleArchScript.test.ts
edits.53b: electron-builder.yml, .github/workflows/ci.yml, .github/workflows/release.yml, scripts/release.sh, scripts/deploy.sh, scripts/smoke.sh, scripts/build-app-copy.sh, .claude/skills/claunes-release/SKILL.md, .claude/skills/claunes-deploy/SKILL.md, tests/ciWorkflow.test.ts, tests/deployScript.test.ts, tests/fakes/fakeAppBundle.ts
---

# Slice 53: Intel build

Queued. Depends on: 18 (harness), 50 (auto-update). Decisions: 81, 82, 83, 406, 412, 413, 414; P1-P13 below. Owns:
`src/main/updates/asset.ts`, `scripts/check-bundle-arch.sh` and their tests; edits listed per part.

53a and 53b own disjoint files and may run in parallel (P4). The release of a version with both zips needs both landed.

## Goal

Someone with an Intel Mac (Gunter's i9-9900K, `uname -m` = `x86_64`, is the first) can install Claunes Agents from a GitHub release (`waldo.Claunes.Agents-X.Y.Z-intel.zip`) or with
`scripts/deploy.sh`, run it, and receive updates in the app like an Apple Silicon copy. Every release tag builds, signs, notarizes and
publishes both zips, or none.

Out of scope: a universal build (P1), cross-building (`build-app-copy.sh`, `npm run app` and `smoke.sh` build the host's own arch: arm64
on an Apple Silicon Mac, x64 on an Intel Mac, P7), moving a Rosetta-translated x64 copy to arm64 (P6), any renderer or UI change, Linux and Windows.

## Verified against the code (2026-11-08, e3dca7c)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The CLI resolver throws for anything but darwin-arm64 with "Claunes Agents runs on Apple Silicon Macs only." | `src/main/platform/bundledBinary.ts:8-13` | 53a: accept darwin-x64 → `@anthropic-ai/claude-agent-sdk-darwin-x64`, new message (P9). |
| `resolveBundledBinary` is used by the CLI runner and the diagnostics check | `src/main/platform/cli.ts:21`, `src/main/platform/diagnostics.ts:30` | No change there; they follow `bundledBinary.ts`. |
| `tests/bundledBinary.test.ts` asserts `darwin-x64` throws | `tests/bundledBinary.test.ts:26-37` | 53a rewrites that case. |
| The SDK 0.3.318 declares `@anthropic-ai/claude-agent-sdk-darwin-x64` 0.3.318 as an optional dependency, locked with `os: darwin` | `package-lock.json:47-49`, `:76-88` | `npm ci` on an Intel runner installs it; no `package.json` change. |
| Only the arm64 SDK package is unpacked from the asar | `electron-builder.yml:9-12` | 53b adds `node_modules/@anthropic-ai/claude-agent-sdk-darwin-x64/**`. |
| node-pty ships `prebuilds/darwin-x64/` and both arches are packaged; the loaded binaries are rebuilt by `postinstall` (`electron-builder install-app-deps`) | `docs/SDK-FACTS.md:474-475`, `package.json` `postinstall` | On the Intel runner `npm ci` builds native modules for x64; the arch check (P12) proves it. |
| The updater downloads exactly `waldo.Claunes.Agents-<v>.zip` and `.sha256` | `src/main/updates/service.ts:170-171` | 53a: name by arch (`asset.ts`); arm64 name unchanged so installed copies keep updating (P1, P8). |
| `verifyRelease` builds the zip path from the version alone | `src/main/updates/verify.ts:43` | 53a: it takes the arch and uses `releaseZipName`. |
| `UpdateDeps` has no arch; `instance.ts` wires it | `src/main/updates/service.ts:15-29`, `src/main/updates/instance.ts:54-77` | 53a adds `arch: string`, wired to `process.arch`. |
| `UpdateService` starts as `{ kind: 'unsupported' }` when not allowed | `src/main/updates/service.ts:62` | An arch with no zip name is treated the same (B5). |
| Tests assert the arm64 zip name | `tests/updatesService.test.ts:211-212`, `tests/updatesVerify.test.ts:22-69` | 53a passes `arch: 'arm64'` in those rigs and adds x64 cases. |
| `release.sh` hardcodes `dist/mac-arm64/` and the unsuffixed zip | `scripts/release.sh:14-15` | 53b: by arch (B9). |
| `build-app-copy.sh` hardcodes `$OUT/mac-arm64/Claunes Agents.app` and prints `built (...): $APP` | `scripts/build-app-copy.sh:76` | 53b: folder by arch, so the Intel CI job finds its bundle (B11). |
| `smoke.sh` defaults to `dist/mac-arm64/` when no `SMOKE_APP` | `scripts/smoke.sh:18` | 53b: folder by arch (B11). |
| `deploy.sh` stages under `release-<v>/mac-arm64/` and downloads the unsuffixed zip | `scripts/deploy.sh:12`, `:171`, `:178-181`, `:203-208` | 53b: arch from `uname -m` or `DEPLOY_ARCH` (B10). |
| `deploy.sh` refuses its test switches for a real install location | `scripts/deploy.sh:58-64` | `DEPLOY_ARCH` joins that list (B10). |
| `deploy.sh` does not need node | `grep -n "node " scripts/deploy.sh` → no match | B10 uses `uname -m`, not `node -p process.arch`. |
| CI runs one job on `macos-15`, checks the bundled CLI at the arm64 path, uploads `waldo.Claunes.Agents-unsigned` | `.github/workflows/ci.yml:20-71` | 53b: a matrix over arm64 and x64 (B12). |
| Release runs one job on `macos-15` and verifies `dist/mac-arm64/` | `.github/workflows/release.yml:23-114` | 53b: build matrix + one publish job (B13). |
| Every action is pinned to a 40-char SHA with `# v` | `tests/ciWorkflow.test.ts:38-44` | A new `actions/download-artifact` use is pinned the same way (B13). |
| Coders push their branch before review | `.claude/agents/claunes-coder.md:20-21` | 53b can dispatch CI on its branch: `gh workflow run ci.yml --ref <branch>` (probe P-1). |
| The release skill lists the expected assets | `.claude/skills/claunes-release/SKILL.md:39` | 53b adds the `-intel` pair. |
| The Mac this spec was written on is Intel | `uname -m` → `x86_64`, `sysctl -n machdep.cpu.brand_string` → `Intel(R) Core(TM) i9-9900K` | Local builds and smokes here are x64; M1 runs here (P2). |
| better-sqlite3 13.0.3 loads prebuilds/darwin-<arch>.node, has no build/Release *.node | node_modules/better-sqlite3/lib/darwin-x64.js:2, lib/binding.js:44 | B14 checks the prebuild (P14) |
| The GitHub Intel runner label and the x64 output folder name are not recorded anywhere | `grep -n "intel\|mac/" docs/SDK-FACTS.md` → no match | Probe P-1 before 53b relies on them. |

## Behaviour

### 53a: app code

B1. `src/main/platform/bundledBinary.ts` `bundledBinaryPackage(platform, arch)`: `darwin`+`arm64` → `@anthropic-ai/claude-agent-sdk-darwin-arm64`;
`darwin`+`x64` → `@anthropic-ai/claude-agent-sdk-darwin-x64`; anything else throws
`Unsupported platform: <platform>-<arch>. Claunes Agents runs on Macs (Apple Silicon or Intel) only.` (P9).

B2. New `src/main/updates/asset.ts`, `releaseZipName(version: string, arch: string): string | undefined`:
`arm64` → `waldo.Claunes.Agents-<version>.zip`; `x64` → `waldo.Claunes.Agents-<version>-intel.zip` (P8); anything else → `undefined`.
The `.sha256` is always `<zip name>.sha256`.

B3. `src/main/updates/service.ts` `download(version)`: the two `-p` patterns are `releaseZipName(version, this.deps.arch)` and that name +
`.sha256`. Nothing else in the download flow changes.

B4. `src/main/updates/verify.ts` `verifyRelease(dir, version, opts)`: `opts` gains `arch: string`; the zip path is
`join(dir, releaseZipName(version, opts.arch))`. An arch with no name returns `{ ok: false, check: 'unpack' }` without running anything.
The checks and their order are unchanged (decision 412).

B5. `UpdateService` constructor: when `releaseZipName(deps.current, deps.arch) === undefined`, the service starts as `{ kind: 'unsupported' }`
exactly as when `allowed` is false, and never calls `gh`.

B6. The updater follows `process.arch` (P6): an x64 copy under Rosetta downloads the `-intel` zip. `instance.ts` passes `arch: process.arch` to
the service and to `verifyRelease`. No test seam for the arch: unit tests set `deps.arch` directly.

B7. A release always has both zips (P3), so there is no "release has no asset for this arch" state: a missing asset is the existing `gh`
download failure path (`service.ts:172-175`), unchanged.

### 53b: packaging, CI, release, deploy

B8. `electron-builder.yml` `asarUnpack` adds `node_modules/@anthropic-ai/claude-agent-sdk-darwin-x64/**` after the arm64 line. No other
change: electron-builder builds for the host arch, so an arm64 runner makes `mac-arm64/` and the Intel runner makes `mac/` (P10, confirmed by
probe P-1).

B9. `scripts/release.sh`: `ARCH=$(node -p process.arch)`. `arm64` → `APP="$ROOT/dist/mac-arm64/Claunes Agents.app"`,
`ZIP="$ROOT/dist/waldo.Claunes.Agents-$VERSION.zip"`; `x64` → `APP="$ROOT/dist/mac/Claunes Agents.app"`,
`ZIP="$ROOT/dist/waldo.Claunes.Agents-$VERSION-intel.zip"`; anything else: print `unsupported arch: <arch>` and exit 1 before building.
Everything after is unchanged.

B10. `scripts/deploy.sh`:
- `ARCH=${DEPLOY_ARCH:-$(uname -m)}`. Allowed values `arm64` and `x86_64`; anything else: `unsupported arch: <value> (want arm64 or x86_64)`, exit 2.
- `DEPLOY_ARCH` is a test switch: with `--dest` `/Applications` or `~/Applications` it is refused like the others; the message becomes
  `test switches are not allowed for a real install (DEPLOY_TEAM_ID / DEPLOY_SKIP_GATEKEEPER / DEPLOY_ARCH with --dest <dest>)`, exit 2.
- Zip name: `arm64` → `waldo.Claunes.Agents-$VERSION.zip`; `x86_64` → `waldo.Claunes.Agents-$VERSION-intel.zip`.
- Bundle folder (stage path, the `mkdir`, the staged-bundle lookup): `arm64` → `mac-arm64`; `x86_64` → `mac` (P10). The header comment's
  "stage" line says `<builds>/release-<version>/<mac-arm64 or mac>/Claunes Agents.app`, and the "Test switches" line names `DEPLOY_ARCH=<arm64|x86_64>`.
- `--zip <file>` and `--local` do not look at the arch for the name; they stage under the arch folder.

B11. `scripts/build-app-copy.sh` and `scripts/smoke.sh`: the bundle folder is `mac-arm64` when `node -p process.arch` is `arm64`, `mac` when
`x64`; anything else exits 1 with `unsupported arch: <arch>`. `build-app-copy.sh` prints the same `built (...): <path>` line with that
path. The header comment of `build-app-copy.sh` says `builds/<YYYYMMDD-HHMMSS>/<mac-arm64 or mac>/Claunes Agents.app`. No `--x64` flag (P7).

B12. `.github/workflows/ci.yml`: the `build` job gets
```yaml
strategy:
  fail-fast: false
  matrix:
    include:
      - { arch: arm64, runner: macos-15, lipo: arm64 }
      - { arch: x64, runner: macos-15-intel, lipo: x86_64 }
runs-on: ${{ matrix.runner }}
```
Every existing step runs on both. `APP=$(ls -d builds/*/mac*/Claunes\ Agents.app)`. The CLI path is
`.../@anthropic-ai/claude-agent-sdk-darwin-${{ matrix.arch }}/claude`. A new step `Arch check` after `Bundle check` runs
`scripts/check-bundle-arch.sh "$APP" ${{ matrix.lipo }}`. The zip is `builds/waldo.Claunes.Agents-$(cat VERSION)-${GITHUB_SHA::7}-unsigned-${{ matrix.arch }}.zip`,
the artifact name `waldo.Claunes.Agents-unsigned-${{ matrix.arch }}`. The runner label `macos-15-intel` is the one probe P-1 confirms.

B13. `.github/workflows/release.yml`: two jobs.
- `build`: the same matrix as B12 (`fail-fast: false`), each running today's steps up to and including "Build, sign and notarize". `Verify`
  uses `APP="dist/mac-arm64/Claunes Agents.app"` for arm64 and `APP="dist/mac/Claunes Agents.app"` for x64, runs `xcrun stapler validate`,
  `spctl -a -vv -t exec`, then `scripts/check-bundle-arch.sh "$APP" ${{ matrix.lipo }}`, then writes `<zip>.sha256` for that arch's zip name
  (B9). It uploads the zip and `.sha256` with `actions/upload-artifact` (same pin as ci.yml) as `release-${{ matrix.arch }}`,
  `retention-days: 1`. The keychain clean-up step stays in this job (`if: always()`).
- `publish`: `needs: build`, `runs-on: macos-15`, `permissions: contents: write`. Downloads both artifacts with `actions/download-artifact`
  into `dist/` (`merge-multiple: true`), sets `VERSION=${TAG#v}` in `$GITHUB_ENV` first, pinned to the 40-char SHA of the latest `v`-release of `actions/download-artifact`
  (`gh api repos/actions/download-artifact/releases/latest --jq .tag_name`, then the tag's commit SHA), with `# v<tag>`. Then today's
  "Publish GitHub Release" step with four files: `waldo.Claunes.Agents-$VERSION.zip`, `.zip.sha256`, `waldo.Claunes.Agents-$VERSION-intel.zip`,
  `-intel.zip.sha256`. It runs only when both build jobs succeeded (the default for `needs`), so a failing arch publishes nothing (P3).
- `concurrency`, the tag check, `workflow_dispatch` and `--clobber` stay as they are. `TAG` is set at workflow level so both jobs see it.

B14. New `scripts/check-bundle-arch.sh <app> <arm64|x86_64>` (zsh, `set -euo pipefail`):
- Usage error (missing args or second arg not `arm64`/`x86_64`): `usage: scripts/check-bundle-arch.sh <app> <arm64|x86_64>`, exit 2.
- Package name for the CLI: `arm64` → `claude-agent-sdk-darwin-arm64`, `x86_64` → `claude-agent-sdk-darwin-x64`.
- Exactly-one-arch files: `<app>/Contents/MacOS/Claunes Agents` and
  `<app>/Contents/Resources/app.asar.unpacked/node_modules/@anthropic-ai/<package>/claude`, and
  `<app>/Contents/Resources/app.asar.unpacked/node_modules/better-sqlite3/prebuilds/darwin-arm64.node` (arm64) or `.../prebuilds/darwin-x64.node`
  (x86_64), the file `lib/darwin-<arch>.js:2` loads (P14). `lipo -archs` must print exactly the wanted arch.
- Includes-the-arch files: every `*.node` under `<app>/Contents/Resources/app.asar.unpacked/node_modules/node-pty/build/Release/`;
  at least one. `lipo -archs` output must contain the wanted arch as a word.
- A missing file or a module folder with no `*.node`: `missing: <path>`, exit 1. A wrong arch: `wrong arch: <path> has '<lipo output>', want <arch>`, exit 1.
  It checks every file and reports every failure before exiting 1.
- All good: `arch ok: <arch> (<n> files)`, exit 0.

B15. `README.md`: "Apple Silicon Mac and Node 24" becomes "a Mac (Apple Silicon or Intel) and Node 24; the scripts build the Mac's own arch, never the other one".
`.claude/skills/claunes-release/SKILL.md:39` lists all four assets. `.claude/skills/claunes-deploy/SKILL.md`: one line that `deploy.sh` picks
the `-intel` zip on an Intel Mac (`uname -m` = `x86_64`).

## Interfaces

```ts
// src/main/updates/asset.ts (new, 53a)
export function releaseZipName(version: string, arch: string): string | undefined

// src/main/updates/service.ts (53a)
export interface UpdateDeps {
  // ...existing fields unchanged
  arch: string
}

// src/main/updates/verify.ts (53a)
export async function verifyRelease(
  dir: string,
  version: string,
  opts: { team: string; skipGatekeeper: boolean; arch: string }
): Promise<{ ok: true; app: string } | { ok: false; check: VerifyCheck }>
```

```
scripts/check-bundle-arch.sh <app> <arm64|x86_64>      # 53b, exit 0 ok / 1 wrong or missing / 2 usage
DEPLOY_ARCH=<arm64|x86_64> scripts/deploy.sh ...        # 53b, test switch, refused for a real --dest
```

## Probes (53b, step 1, before Green)

- **P-1 Intel runner and x64 folder.** Push the branch with only the B12 matrix plus a temporary step `uname -m; ls dist builds/*` and
  dispatch it: `gh workflow run ci.yml --ref <branch>`, then `gh run watch` and `gh run view --log`. Record in `docs/SDK-FACTS.md` under
  "Intel build (slice 53b, P-1)": the runner label that started (`macos-15-intel`), `uname -m` = `x86_64`, the electron-builder output folder
  for x64 (`mac`), and whether `node-pty/build/Release/pty.node` and `better-sqlite3/prebuilds/darwin-x64.node` exist in the x64
  bundle. Remove the temporary step. If the label is refused, or the folder is not `mac`, or a `build/Release` folder is missing: stop and
  report it to waldo with the evidence; do not pick another label or folder yourself. On an Intel Mac the coder may record the folder name
  and the `build/Release` facts from a local `scripts/build-app-copy.sh --adhoc` as well; the runner label still needs the CI run.
- **P-2 x64 smoke.** The same dispatched run must pass `Smoke (launch on the fake SDK)` on the x64 job; quote its `Test copy — not your
  real app` and `Fake SDK` lines in the commit body.

## Decisions

Follows 81 and 83 (release and CI shape), 82 (deploy never quits or kills), 406 and 413-414 (updates from `gh`, packaged copy only,
newer only), 412 (verification order).

| P | Question | waldo's answer (2026-11-08) |
|---|---|---|
| P1 | Build shape | Two zips: arm64 keeps `waldo.Claunes.Agents-X.Y.Z.zip`, Intel gets its own zip. Not universal. |
| P2 | Who checks on Intel | Gunter runs the manual check (M1) on his own Intel Mac (i9-9900K, `x86_64`, checked 2026-11-08). |
| P3 | x64 fails during a release | The whole release fails; a tag publishes both zips or none. |
| P4 | Parts | Two parts, in parallel: 53a app code, 53b packaging. |
| P5 | Where CI proves x64 | A job on GitHub's Intel macOS runner in ci.yml and release.yml: tests, build, package, smoke. |
| P6 | Rosetta | The updater follows `process.arch`; a translated x64 copy stays x64. |
| P7 | Local x64 builds | No cross-build: local scripts build the host's own arch, so an Intel Mac builds x64 natively and an Apple Silicon Mac arm64. |
| P8 | Intel asset name | `waldo.Claunes.Agents-X.Y.Z-intel.zip` and `.zip.sha256`. |
| P9 | Unsupported-platform text | `Unsupported platform: <platform>-<arch>. Claunes Agents runs on Macs (Apple Silicon or Intel) only.` |
| P10 | x64 bundle folder | electron-builder's `mac/` (arm64 stays `mac-arm64/`), also under `builds/<stamp>/` and `builds/release-X.Y.Z/`. |
| P11 | Install path on Intel | First install from the release zip or `scripts/deploy.sh`; then the in-app updater, by arch. |
| P12 | Arch check | Yes, in CI and release, on both arches: main executable, bundled `claude`, better-sqlite3 and node-pty `.node` files. |
| P13 | `DEPLOY_ARCH` | A test switch like `DEPLOY_TEAM_ID`, refused for a real install location (follows the rule at `deploy.sh:58-64`). |
| P14 | better-sqlite3 in the arch check | The exact prebuild the app loads, prebuilds/darwin-<arch>.node, exactly that arch; node-pty stays on build/Release. (Gunter, 2026-11-08) |

## Tests (Red first)

Every test must pass on both runners (arm64 and x64): a test whose result depends on the host arch sets the arch itself.

### 53a

- `tests/bundledBinary.test.ts`: `bundledBinaryPackage('darwin', 'x64')` → `'@anthropic-ai/claude-agent-sdk-darwin-x64'`.
- `tests/bundledBinary.test.ts`: `bundledBinaryPackage('linux', 'arm64')` and `('darwin', 'ia32')` throw exactly the P9 text with `linux-arm64` / `darwin-ia32`.
- `tests/bundledBinary.test.ts`: `resolveBundledBinary` with a recording resolver and `('darwin', 'x64')` requests `@anthropic-ai/claude-agent-sdk-darwin-x64/claude`.
- `tests/updatesAsset.test.ts`: `releaseZipName('1.2.3', 'arm64')` → `'waldo.Claunes.Agents-1.2.3.zip'`.
- `tests/updatesAsset.test.ts`: `releaseZipName('1.2.3', 'x64')` → `'waldo.Claunes.Agents-1.2.3-intel.zip'`.
- `tests/updatesAsset.test.ts`: `releaseZipName('1.2.3', 'ia32')` → `undefined`.
- `tests/updatesService.test.ts`: existing rig gets `arch: 'arm64'`; the download test still asserts `waldo.Claunes.Agents-0.7.3.zip` and `.sha256`.
- `tests/updatesService.test.ts`: rig with `arch: 'x64'`, tag `v0.7.3` → the `release download` call contains `-p waldo.Claunes.Agents-0.7.3-intel.zip` and `-p waldo.Claunes.Agents-0.7.3-intel.zip.sha256` and not `waldo.Claunes.Agents-0.7.3.zip` as a pattern.
- `tests/updatesService.test.ts`: rig with `arch: 'ia32'` → status is `{ kind: 'unsupported' }` after `start()` and the timers firing, and `ghCalls` is empty.
- `tests/updatesVerify.test.ts`: existing tests pass `arch: 'arm64'` in `OPTS` and are unchanged otherwise.
- `tests/updatesVerify.test.ts`: a valid fake release written as `waldo.Claunes.Agents-9.9.9-intel.zip` (+ `.sha256`), `verifyRelease(dir, '9.9.9', { ...OPTS, arch: 'x64' })` gets past `SHA-256` and `unpack` (same assertion as the arm64 equivalent).
- `tests/updatesVerify.test.ts`: only the arm64-named zip in `dir`, `arch: 'x64'` → `{ ok: false, check: 'SHA-256' }`.

**Mutation 53a:** in `asset.ts` return the arm64 name for `x64` too. `tests/updatesAsset.test.ts` "x64 → -intel" and the x64 download test
in `tests/updatesService.test.ts` must fail.

### 53b

- `tests/checkBundleArchScript.test.ts`: helper builds a fake app in a temp dir: `Contents/MacOS/Claunes Agents`, the CLI at the package path for the host, `better-sqlite3/prebuilds/darwin-<arch>.node` and one `*.node` in node-pty `build/Release/`, all copies of `process.execPath` (single-arch, the host's). Run with the host's lipo arch (`process.arch === 'arm64' ? 'arm64' : 'x86_64'`) → exit 0, stdout `arch ok: <arch> (4 files)`.
- same fake app, the other arch → exit 1, 4 failure lines: `wrong arch: ` for the main executable and `pty.node`, `missing: ` for the CLI and the better-sqlite3 prebuild (named for the host, P14).
- fake app whose CLI and better-sqlite3 prebuild sit at the other arch's names but hold host binaries, run with the other arch → exit 1, 4 `wrong arch: ` lines.
- fake app without node-pty's `build/Release/*.node` → exit 1, a `missing: ` line naming `node-pty/build/Release`.
- fake app with the CLI at the other arch's package path only → exit 1, `missing: ` naming the wanted package's `claude`.
- no args, and `<app> ppc` → exit 2, stdout or stderr has `usage: scripts/check-bundle-arch.sh <app> <arm64|x86_64>`.
- `tests/deployScript.test.ts`: `BASE_ENV` gains `DEPLOY_ARCH: 'arm64'`; all existing tests unchanged and green on both runners.
- `tests/deployScript.test.ts`: happy path with `DEPLOY_ARCH: 'x86_64'` and `--zip` → `release-1.2.3/mac/Claunes Agents.app/Contents/Info.plist` exists, no `mac-arm64` folder.
- `tests/deployScript.test.ts`: `--version 1.2.3` without stage or network, `DEPLOY_ARCH: 'x86_64'` → output names `waldo.Claunes.Agents-1.2.3-intel.zip` (the test 8 counterpart).
- `tests/deployScript.test.ts`: `DEPLOY_ARCH: 'ppc'` → exit 2, `unsupported arch: ppc (want arm64 or x86_64)`.
- `tests/deployScript.test.ts`: `DEPLOY_ARCH` set with `--dest /Applications` → exit 2 with the B10 message, nothing created (test 5b counterpart).
- `tests/ciWorkflow.test.ts`: ci.yml contains `macos-15-intel`, `matrix.runner`, `claude-agent-sdk-darwin-${{ matrix.arch }}`, `scripts/check-bundle-arch.sh`, `unsigned-${{ matrix.arch }}`.
- `tests/ciWorkflow.test.ts`: release.yml contains `macos-15-intel`, `needs: build`, `scripts/check-bundle-arch.sh`, `-intel.zip`, `download-artifact`; the publish job lists all four files; the existing SHA-pin test covers the new `uses:` lines.
- `tests/ciWorkflow.test.ts`: release.sh contains `node -p process.arch`, `dist/mac/`, `-intel.zip`, `unsupported arch`.

**Mutation 53b:** in `check-bundle-arch.sh` drop `node-pty` from the modules it checks. The test "fake app without node-pty's
`build/Release/*.node` → exit 1, `missing: `" must fail (it exits 0), on either runner.

## Smoke

53a (on the coder's Mac, its own arch; on Gunter's Intel Mac that is x64 and also exercises B1):
```
CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh 9333
```
Window text has `Test copy — not your real app`; Settings → Updates shows the test copy's unsupported state as before (decision 413).
`npm test` green.

53b:
- Local (host arch; `x86_64` on Gunter's Intel Mac, `arm64` on waldo's): `scripts/build-app-copy.sh --adhoc`, then
  `scripts/check-bundle-arch.sh "<printed path>" $(uname -m)` → `arch ok: <arch> (n files)`;
  `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 SMOKE_APP="<printed path>" scripts/smoke.sh 9333` shows the banner and `Fake SDK`.
- CI: probes P-1 and P-2 on the dispatched branch run; both matrix jobs green. Quote the run URL in the commit body.
- Release is not run by the coder. `tests/deployScript.test.ts` covers deploy on both arches with `--dest` in a temp dir.

## Manual steps for waldo

- **M1 (P2, after the first release with both zips).** Gunter on his Intel Mac: download `waldo.Claunes.Agents-X.Y.Z-intel.zip`
  from the release (or `scripts/deploy.sh` in a clone with `gh` logged in), open it, create a `Test-Intel` profile, log in, start one
  session in a scratch folder, send "hello". Then Settings → Updates → Check now shows "up to date". Not blocking the land; blocking
  telling other Intel users about it. This replaces nothing in his own setup: a test install uses `scripts/deploy.sh --dest <scratch dir>`
  or a scratch `CLAUNES_HOME` until he decides to install into `/Applications`.
- **M2.** After the next release, Gunter's copy in `/Applications` updates itself (the `-intel` zip) with nothing but Restart now.

## Files

| Part | Owns | Edits |
|---|---|---|
| 53a | `src/main/updates/asset.ts`, `tests/updatesAsset.test.ts` | `tests/updatesIpc.test.ts` (`arch: 'arm64'` in its rig), `src/main/platform/bundledBinary.ts` (B1), `src/main/updates/service.ts` (`UpdateDeps.arch`, constructor B5, `download` B3), `src/main/updates/verify.ts` (B4), `src/main/updates/instance.ts` (pass `process.arch`, two lines), `tests/bundledBinary.test.ts`, `tests/updatesService.test.ts`, `tests/updatesVerify.test.ts` |
| 53b | `scripts/check-bundle-arch.sh`, `tests/checkBundleArchScript.test.ts` | `electron-builder.yml` (one line), `.github/workflows/{ci,release}.yml`, `scripts/{release,deploy,smoke,build-app-copy}.sh`, `.claude/skills/claunes-{release,deploy}/SKILL.md` (one line each), `tests/ciWorkflow.test.ts`, `tests/deployScript.test.ts`, `tests/fakes/fakeAppBundle.ts` (only if the x64 fake release needs the `-intel` name) |

Shared: `docs/SDK-FACTS.md` (53b appends P-1), `README.md` (53b, B15), `docs/slices/STATUS.md` (own row). Nothing in `src/shared` or the renderer.

## Done when

Both parts: `npm test`, `npm run typecheck`, `npm run build` green; 53b also both CI matrix jobs green on the branch (P-1, P-2). README updated
(B15). `STATUS.md` rows `done`. `claunes-reviewer` returned LAND for each part, then the coder lands. The first release after both parts landed
publishes four assets (`claunes-release` checks it); M1 follows.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
