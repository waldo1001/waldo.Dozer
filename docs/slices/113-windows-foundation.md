---
slice: 113
title: Windows foundation: install, build, tests and the Claude binary
parts: 113
owns.113: .gitattributes, scripts/run-tests.mjs, scripts/postinstall.mjs, scripts/install-windows.mjs, scripts/ci-windows.mjs, scripts/lib/windowsKnownFailures.mjs, scripts/lib/windowsKnownFailures.d.mts, tests/windows-known-failures.txt, tests/windowsKnownFailures.test.ts, tests/npmScripts.test.ts, docs/WINDOWS-ROADMAP.md
edits.113: package.json, package-lock.json, vitest.config.mts, src/main/platform/bundledBinary.ts, src/main/codex/binary.ts, src/main/copilot/runtime.ts, tests/bundledBinary.test.ts, tests/codexBinary.test.ts, tests/copilotRuntime.test.ts, scripts/bump-agents.mjs, tests/bumpAgentsScript.test.ts, tests/fakes/fakeNpm.mjs, .github/workflows/ci.yml, .github/workflows/ci-windows.yml, docs/WINDOWS-ROADMAP.md, tests/ciWorkflow.test.ts, docs/SDK-FACTS.md, docs/slices/STATUS.md, README.md
---

# Slice 113: Windows foundation: install, build, tests and the Claude binary

`queued`, released by Gunter for waldo 2026-11-26. Depends on: nothing. Decisions: 6, 80, 83, 444, 447, 494, 623, 650, 705, 972 stand; 1298-1314 (P1-P17 below, in order) add to them (P7 makes an exception to
444 for one CI job). Owns: see the frontmatter. One part. Slices 86 and 87 (owners of `scripts/bump-agents.mjs`) are done, so no `notWith`.
First slice of the Windows port (`docs/WINDOWS-ROADMAP.md`, written by this slice).

## Goal

After this slice a developer on a Windows x64 PC, without Visual Studio, can run `node scripts/install-windows.mjs` (P17), `npm run typecheck`, `npm run build` and `npm test` in this repo, and the
Claude binary resolver returns the bundled `claude.exe`. A report-only GitHub-hosted Windows CI job shows on every push whether that still holds,
and `tests/windows-known-failures.txt` records the test files that do not pass on Windows yet (only ever shrinking).

Out of scope, by name: launching the app on Windows (no `npm run dev`, no smoke, no session: secret run files are only `0600`-protected until
slice (b), P4); Codex and Copilot on Windows (their resolvers keep refusing, P3); `win32-arm64` (P2); `electron-builder.yml`, packaging, the
Mac `ci-checks` action, `scripts/*.sh`, the updater, the terminal, fonts, the blocked file types of `src/main/files/boundary.ts` (later slices of
the roadmap); fixing any test on the known-failures list.

## Verified against the code (2026-11-26, main at 01753a0)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The Claude resolver accepts only `darwin`/`arm64` and throws "Claunes Agents runs on Apple Silicon Macs only." | `src/main/platform/bundledBinary.ts:8-13` | Add the `win32`/`x64` branch (B1). |
| `resolveBundledBinary` asks for `<package>/claude`, then `toUnpackedPath`; `toUnpackedPath` already matches `\` and `/` | `src/main/platform/bundledBinary.ts:1-6,15-21` | Only the file name changes per platform (`claude.exe`). |
| Callers use `resolveBundledBinary` / `bundledClaudePath()` only | `src/main/platform/cli.ts:20-21,28,39`, `src/main/platform/diagnostics.ts:30`, `src/main/sessions/singleton.ts:89,134,188` | No caller changes. |
| Codex and Copilot resolvers throw the same Mac text | `src/main/codex/binary.ts:10-15`, `src/main/copilot/runtime.ts:12-17` | Only their message changes (B2). |
| Codex and Copilot are resolved lazily, only when a connection opens | `src/main/index.ts:163,173` | Nothing throws at app start on Windows because of them. |
| `@anthropic-ai/claude-agent-sdk@0.3.327` lists `-win32-x64` (and the other platforms) as `optionalDependencies` | `npm view @anthropic-ai/claude-agent-sdk@0.3.327 optionalDependencies` | The Claude Windows binary needs no `package.json` change. |
| The lockfile already pins `claude-agent-sdk-win32-x64@0.3.327` with integrity | `package-lock.json:170-174` | `bump-agents.mjs bump claude` already keeps it in lockstep with the SDK (P8 needs no Claude change). |
| `claude-agent-sdk-win32-x64@0.3.327` holds `package/claude.exe` (379,536,544 bytes) and `package.json` with `"os":["win32"],"cpu":["x64"]`, no `exports` | `npm pack` + `tar -tzvf` / `tar -xzOf` in a scratch folder | `require.resolve('@anthropic-ai/claude-agent-sdk-win32-x64/claude.exe')` resolves. |
| `@github/copilot-sdk-darwin-arm64` and `@openai/codex-darwin-arm64` are plain `dependencies`, each with `os: ["darwin"]`, `cpu: ["arm64"]` | `package.json:21-22`, `package-lock.json:831-841,1451-1462`, `npm view @openai/codex@0.170.0-darwin-arm64 os cpu` | `npm ci` on Windows fails on them (EBADPLATFORM); they move to `optionalDependencies` (P13). |
| Windows packages exist for the pinned Codex and Copilot | `npm view @openai/codex versions` has `0.170.0-win32-x64`; `npm view @github/copilot-sdk@1.0.34 optionalDependencies` has `-win32-x64`; `codex.exe` at `vendor/x86_64-pc-windows-msvc/bin/`, `copilot-runtime.exe` at `prebuilds/win32-x64/` | Recorded in `docs/WINDOWS-ROADMAP.md` for the Codex/Copilot slice; not used here. |
| `bump-agents.mjs` reads pins from `pkg.dependencies` only and installs every spec with one `npm install --save-exact` | `scripts/bump-agents.mjs:104,194` | Must read `optionalDependencies` too and install the two platform packages with `--save-optional` (B6). |
| The fake npm writes every installed spec into `dependencies` | `tests/fakes/fakeNpm.mjs:33-47` | It must write a `--save-optional` install into `optionalDependencies` (B6). |
| `test` script is `ELECTRON_RUN_AS_NODE=1 electron node_modules/vitest/vitest.mjs run`; `postinstall` is `electron-builder install-app-deps && (chmod +x ... 2>/dev/null \|\| true)` | `package.json:13,15` | Both fail under cmd.exe, which npm uses on Windows; replaced by Node scripts (P6, B4). |
| The Mac CI action calls `npm test -- --exclude "$TEST_EXCLUDE"` | `.github/actions/ci-checks/action.yml:30-34` | `scripts/run-tests.mjs` passes every extra argument through to vitest. |
| `package-lock.json` marks `better-sqlite3@13.0.3` `"hasInstallScript": true` although its `package.json` says `"gypfile": false` and has no install script | `package-lock.json:2866-2869`; `npm view better-sqlite3@13.0.3 gypfile` → `false` | `npm ci` runs `node-gyp rebuild` for it on every platform (the Mac compiles it with Xcode). |
| A plain `npm ci --force` on a Windows PC without Visual Studio fails in `better-sqlite3`'s install step, before any `postinstall` | npm debug log 2026-11-26T12_21_15: `run better-sqlite3@13.0.3 install ... node-gyp rebuild` → `code: 1`, "Could not find any Visual Studio installation to use"; `node-pty@1.1.0 install` → `code: 0` | Windows installs with `--ignore-scripts` plus the needed scripts (P17, B4b). |
| `electron-builder install-app-deps` on that PC fails the same way (`@electron/rebuild` builds `better-sqlite3` from source) | `npx electron-builder install-app-deps` → "node-gyp failed to rebuild ... better-sqlite3" | `postinstall` skips it on Windows (P16). |
| `better-sqlite3@13.0.3` ships N-API binaries `prebuilds/{darwin,linux,linuxmusl,win32}-{x64,arm64}.node`; `node-pty@1.1.0` ships `prebuilds/{darwin,win32}-{x64,arm64}/` | `ls node_modules/better-sqlite3/prebuilds node_modules/node-pty/prebuilds` | No native rebuild is needed on Windows. |
| After `npm ci --force --ignore-scripts` and `node node_modules/electron/install.js`, both load under Electron 45.2.3 on Windows x64: `better-sqlite3` answers `select sqlite_version()` with `3.53.4`, `node-pty` exports `spawn` | `ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron.exe -e "..."` on Gunter's PC, 2026-11-26 | The install of B4b is enough for the main process. |
| `--ignore-scripts` also skips `electron`'s `install.js` (no `dist/electron.exe` without it) and `node-pty`'s `scripts/post-install.js`, which on win32 copies `third_party/conpty/<v>/win10-<arch>/{conpty.dll,OpenConsole.exe}` into `build/Release/conpty/` | `ls node_modules/electron/dist/electron.exe` before and after; `node_modules/node-pty/scripts/post-install.js:48-75` | B4b runs both explicitly. |
| With B1 applied by hand (uncommitted, reverted after), `npm run typecheck` and `npm run build` passed and the built app started on Windows as a test copy (scratch `CLAUNES_HOME` and `--user-data-dir`, `CLAUNES_TEST_COPY=1`, `CLAUNES_FAKE_SDK=1`, `CLAUNES_FAKE_LOGIN=1`) with no error; without B1 it logged "Unsupported platform: win32-x64" from `sessionManager` in `startOverview` | Gunter's PC, 2026-11-26; Gunter: "it works" | B1 is the only code change the main process needs to start on Windows. |
| `electron-builder@26.18.0` has bin `cli.js` | `npm view electron-builder@26.18.0 bin` | `postinstall.mjs` runs `node_modules/electron-builder/cli.js install-app-deps` with `process.execPath`. |
| The vitest config is `vitest.config.mts`, read as text by a test; it has no `exclude` today | `vitest.config.mts`, `tests/vitestConfig.test.ts:9-10` | Add `exclude` (B5) without touching the timeouts. |
| `tests/ciWorkflow.test.ts` asserts `ci.yml` does not contain `npm run typecheck` and that every non-local `uses:` is pinned to a SHA | `tests/ciWorkflow.test.ts:60-66,70-79` | The Windows job runs `node scripts/ci-windows.mjs` and reuses the pinned checkout/setup-node SHAs (B7). |
| CI today: one job `build` on `[self-hosted, claunes]`, node 24, `ci-checks` action | `.github/workflows/ci.yml:22-32` | The Windows job is added beside it; the Mac job is unchanged. |
| 144 of 486 test files use POSIX-only things (0600/0700 modes, chmod, zsh, /bin/sh, spawn-helper, osascript, codesign) | `grep -lE "0o[67]00\|0o755\|\.mode\b\|chmod\|zsh\|/bin/(sh\|bash)\|spawn-helper\|'/tmp\|osascript\|codesign" tests/*.test.ts \| wc -l` | Expect a long first baseline list (P5). |
| No `.gitattributes`; a Windows clone with `core.autocrlf=true` checks out CRLF (`file scripts/bump-agents.mjs`: "with CRLF line terminators") | `cat .gitattributes`, `git config core.autocrlf` on the Windows PC | Add `.gitattributes` (P15, B8). |
| Tracked binary extensions: `ttf` (5), `icns` (1) | `git ls-files \| sed ... \| uniq -c` | Listed as `binary` in `.gitattributes`. |
| Tests import `.mjs` from `scripts/lib` with a `.d.mts` beside it | `scripts/lib/sliceQueue.{mjs,d.mts}`, `tests/sliceQueue.test.ts:17` | Same pattern for `windowsKnownFailures`. |

## Behaviour

**B1. Claude resolver** (`src/main/platform/bundledBinary.ts`).
`bundledBinaryPackage('darwin','arm64')` returns `@anthropic-ai/claude-agent-sdk-darwin-arm64` (unchanged); `('win32','x64')` returns
`@anthropic-ai/claude-agent-sdk-win32-x64`; anything else throws `Error` with exactly
`Unsupported platform: <platform>-<arch>. Claunes Agents runs on Apple Silicon Macs and Windows x64 only.`
New `bundledBinaryFile(platform: string): string` returns `claude.exe` for `win32`, `claude` otherwise. `resolveBundledBinary` requests
`` `${bundledBinaryPackage(platform, arch)}/${bundledBinaryFile(platform)}` `` and returns it through `toUnpackedPath` (unchanged).

**B2. Codex and Copilot keep refusing Windows** (P3, P10). Only the messages change:
`codexBinaryPackage` throws `Unsupported platform: <platform>-<arch>. Codex runs on Apple Silicon Macs only.`;
`copilotRuntimePackage` throws `Unsupported platform: <platform>-<arch>. Copilot runs on Apple Silicon Macs only.`

**B3. Dependencies** (`package.json`, `package-lock.json`, P13). `@github/copilot-sdk-darwin-arm64: "1.0.34"` and
`@openai/codex-darwin-arm64: "npm:@openai/codex@0.170.0-darwin-arm64"` move from `dependencies` to a new `optionalDependencies` block, values
unchanged (exact pins). Regenerate the lockfile with `npm install` on the Mac; no other package changes version. Nothing else in `dependencies` moves.

**B4. npm scripts** (P6). `package.json` `scripts.test` becomes `node scripts/run-tests.mjs`, `scripts.postinstall` becomes `node scripts/postinstall.mjs`.
- `scripts/run-tests.mjs` exports `testCommand(electronPath, argv, env)` and, when run directly, spawns
  `electronPath` (the default export of the `electron` package, which is the executable path) with args
  `['node_modules/vitest/vitest.mjs', 'run', ...process.argv.slice(2)]`, env `{ ...process.env, ELECTRON_RUN_AS_NODE: '1' }`, `stdio: 'inherit'`,
  no shell, and exits with the child's status (1 when the status is null).
- `scripts/postinstall.mjs` exports `postinstallSteps(platform)` and, when run directly, runs the steps in order:
  1. `process.execPath node_modules/electron-builder/cli.js install-app-deps` (stdio inherit); a non-zero status ends the script with that status.
  2. darwin only: for each existing file among `node_modules/node-pty/prebuilds/darwin-*/spawn-helper` and
     `node_modules/node-pty/build/Release/spawn-helper`, `chmodSync(file, 0o755)`; errors are ignored (same as the `|| true` today).
  `postinstallSteps('darwin')` returns `['install-app-deps', 'chmod spawn-helper']`, `postinstallSteps('win32')` returns `[]` (P16: the shipped N-API
  binaries are used, nothing is rebuilt; the script prints `postinstall: nothing to do on Windows (prebuilt binaries)` and exits 0), every other
  platform `['install-app-deps']`.

**B4b. Windows install** (P17, `scripts/install-windows.mjs`). The documented way to install on Windows, used by `scripts/ci-windows.mjs` too.
On a platform other than `win32` it prints `install-windows: Windows only; use npm ci` to stderr and exits 2. On Windows it runs, in order, each with
`stdio: 'inherit'`, stopping with the first non-zero status:
1. `npm ci --ignore-scripts` (`shell: true`; skips the `node-gyp rebuild` of `better-sqlite3` that the lockfile asks for);
2. `process.execPath node_modules/electron/install.js` (downloads `dist/electron.exe`);
3. `process.execPath node_modules/node-pty/scripts/post-install.js` (copies `conpty.dll` and `OpenConsole.exe`; the terminal slice needs them).
It exports `installSteps()` returning the three `[command, args]` pairs. No `--force`: after B3 nothing needs it.
- `scripts.app` and every other script stay unchanged.

**B5. Known failures** (P5). `tests/windows-known-failures.txt` lists test files skipped on Windows only. Format: one repo-relative path per line
matching `^tests/[A-Za-z0-9_./-]+\.test\.ts$`; lines starting with `#` and blank lines are ignored; surrounding whitespace and a trailing `\r` are
trimmed. It starts with this header, then the paths sorted ascending:

```
# Test files that do not pass on Windows yet (slice 113, P5). Skipped on win32 only; the Mac runs them all.
# Only ever remove a line (when its file passes on Windows); never add one. docs/WINDOWS-ROADMAP.md names the slice that fixes each group.
```

`scripts/lib/windowsKnownFailures.mjs` exports:
- `parseKnownFailures(text)`: the paths in file order; a line that is not a comment, not blank and does not match the pattern throws
  `windows-known-failures.txt line <n>: not a test file: <line>` (n is 1-based).
- `knownFailureExcludes(platform, text)`: `[]` unless `platform === 'win32'`, else `parseKnownFailures(text)`.
- `failedFilesFromReport(report, root)`: from a vitest JSON report object, the `testResults[].name` whose `status === 'failed'`, made relative
  to `root`, with `\` turned into `/`, deduplicated, sorted ascending.
- `formatKnownFailuresBlock(files)`: `windows-known-failures: begin (<n> files)\n` + one path per line + `windows-known-failures: end\n`
  (n is `files.length`; with 0 files the two marker lines only).

`vitest.config.mts` gets `exclude: [...configDefaults.exclude, ...knownFailureExcludes(process.platform, readFileSync('tests/windows-known-failures.txt', 'utf8'))]`
(`configDefaults` from `vitest/config`, the path relative to the config's own folder). `testTimeout`/`hookTimeout` stay as they are.

**B6. bump-agents** (P8, P13; `scripts/bump-agents.mjs`, `tests/fakes/fakeNpm.mjs`).
- `readState` reads pins from `{ ...pkg.dependencies, ...pkg.optionalDependencies }`.
- `bump codex` runs `npm install --save-exact --save-optional <CODEX_ALIAS>@npm:@openai/codex@<v>-darwin-arm64` (one call).
- `bump copilot` runs two calls in this order: `npm install --save-exact @github/copilot-sdk@<v>`, then
  `npm install --save-exact --save-optional @github/copilot-sdk-darwin-arm64@<v>`. A failure of either is the existing refusal
  `npm install failed (exit <code>)`; the second call is not made when the first failed. `rewrite()` runs only after both succeeded.
- `bump claude` is unchanged (the SDK's optional platform packages, `win32-x64` included, follow it in the lockfile).
- `PIN_FILES`, the JSON output shape and the exit codes are unchanged.
- The fake npm: an `install` whose args contain `--save-optional` writes its specs into `optionalDependencies` and deletes the same names from
  `dependencies`; without it, into `dependencies` as today. Its header comment says so.

**B7. Windows CI job** (P7, P9, P14; `.github/workflows/ci.yml`, `scripts/ci-windows.mjs`). A second job beside `build`:

```yaml
  windows:
    # Slice 113 (P7, P9): GitHub-hosted, report only. Never blocks a land. No secrets, no artifact upload (decision 494).
    runs-on: windows-2025
    continue-on-error: true
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6.5.0
        with:
          node-version: 24
      - name: Windows checks
        run: node scripts/ci-windows.mjs
```

The image is pinned to `windows-2025`, not `windows-latest`, under CLAUDE.md's exact-pin rule. `scripts/ci-windows.mjs` runs, in this order, each with
`stdio: 'inherit'` and `shell: true` (npm is `npm.cmd` on Windows; the arguments are fixed literals):
`node scripts/install-windows.mjs`, `npm run typecheck`, `npm run build`, then `npm test -- --reporter=default --reporter=json --outputFile.json=<RUNNER_TEMP or os.tmpdir()>/vitest-windows.json`.
The first three stop the script with their status. After the test step it reads the JSON report (when present), prints
`formatKnownFailuresBlock(failedFilesFromReport(report, process.cwd()))` to stdout, and exits with the test step's status. A missing report prints
`windows-known-failures: no report` and exits 1. It exports `ciSteps(reportPath)` (the four `[command, args]` pairs) for the test.

**B8. Line endings** (P15). New `.gitattributes`:

```
* text=auto eol=lf
*.icns binary
*.ttf binary
*.png binary
*.node binary
*.exe binary
```

No file content changes beyond normalisation; if `git add --renormalize .` changes any tracked file, those files go in the same commit and are
listed in its body.

**B9. Baseline list** (P14). The coder pushes the branch, runs `gh workflow run ci.yml --ref <branch>`, waits for the `windows` job, reads its log
(`gh run view <id> --log --job <job id>`), and copies the block between the markers into `tests/windows-known-failures.txt` under the header. It
reruns the job once with the list in place: `npm test` on Windows must then exit 0. A file that still fails after it is on the list (a crash
outside a test file) is reported to Gunter, not hidden. When the install, `typecheck` or `build` fails on Windows, that is a defect of this slice and
is fixed, not listed.

**B10. Roadmap** (P11). `docs/WINDOWS-ROADMAP.md`, written in this spec session: not a spec, the cut of the Windows port. The coder only updates
its row for 113 when landing.

## Interfaces

```ts
// src/main/platform/bundledBinary.ts
export function toUnpackedPath(path: string): string // unchanged
export function bundledBinaryPackage(platform: string, arch: string): string
export function bundledBinaryFile(platform: string): string // 'claude.exe' on win32, else 'claude'
export function resolveBundledBinary(resolve: (request: string) => string, platform?: string, arch?: string): string
```

```ts
// scripts/lib/windowsKnownFailures.d.mts
export interface VitestJsonReport { testResults: { name: string; status: string }[] }
export function parseKnownFailures(text: string): string[]
export function knownFailureExcludes(platform: string, text: string): string[]
export function failedFilesFromReport(report: VitestJsonReport, root: string): string[]
export function formatKnownFailuresBlock(files: string[]): string
```

```js
// scripts/run-tests.mjs
export function testCommand(electronPath, argv, env) // -> { command: electronPath, args: ['node_modules/vitest/vitest.mjs', 'run', ...argv], env: { ...env, ELECTRON_RUN_AS_NODE: '1' } }
// scripts/postinstall.mjs
export function postinstallSteps(platform) // -> ['install-app-deps', 'chmod spawn-helper'] on darwin, [] on win32, ['install-app-deps'] otherwise
// scripts/install-windows.mjs
export function installSteps() // -> [['npm', ['ci', '--ignore-scripts']], [process.execPath, ['node_modules/electron/install.js']], [process.execPath, ['node_modules/node-pty/scripts/post-install.js']]]
// scripts/ci-windows.mjs
export function ciSteps(reportPath) // -> [[process.execPath, ['scripts/install-windows.mjs']], ['npm', ['run', 'typecheck']], ['npm', ['run', 'build']], ['npm', ['test', '--', '--reporter=default', '--reporter=json', `--outputFile.json=${reportPath}`]]]
```

Each script runs its main only when it is the entry file (`import.meta.url === pathToFileURL(process.argv[1]).href`), so tests can import it.

## Decisions

Followed: 6 (exact pins), 80 (secret run files; why no launch here), 83, 444 and 494 (CI), 447 (Electron from npm), 623, 650, 705, 972 (Codex and
Copilot pins). Answers by Gunter, acting for waldo (P1), 2026-11-26:

- **P1** Authority: Gunter answers this spec's choices as final, acting for waldo; the spec may be released in the same session.
- **P2** Architecture: Windows x64 only. `win32-arm64` keeps the unsupported-platform error.
- **P3** Engines: Claude only. Codex and Copilot keep refusing Windows until their credential-store guarantees are re-verified on Windows.
- **P4** Done target: `npm ci`, `typecheck`, `build`, `npm test` on Windows and the Windows resolver paths. No app launch on Windows before slice (b).
- **P5** Test bar: a baseline list `tests/windows-known-failures.txt`, skipped on win32 only; a line may only be removed, never added.
- **P6** npm scripts: small Node scripts (`run-tests.mjs`, `postinstall.mjs`), no new dependency.
- **P7** Windows proof: a job on a GitHub-hosted Windows runner in `ci.yml` (an exception to 444 for this job only).
- **P8** Pin lockstep: `bump-agents.mjs` keeps the Windows Claude package in lockstep. Verified while writing the spec: it already does, through
  the SDK's optional dependencies in the lockfile; `ci-checks` stays Mac-only until the packaging slice.
- **P9** The Windows job is report only (`continue-on-error: true`); it never blocks a land.
- **P10** Error text per engine (B1, B2 strings).
- **P11** `docs/WINDOWS-ROADMAP.md` is written with this spec.
- **P12** One part.
- **P13** The two darwin-only packages move to `optionalDependencies`; `bump-agents.mjs` reads and writes them there.
- **P14** The coder writes the first baseline from the Windows job's log (`gh workflow run` on the branch).
- **P15** `.gitattributes` with `* text=auto eol=lf`; existing Windows clones renormalise once (manual step M1).

Revision 2026-11-26 (after a local compile and test launch on Gunter's PC), Gunter for waldo:

- **P16** `postinstall` does nothing on Windows: no `electron-builder install-app-deps`, because it needs Visual Studio and the shipped N-API binaries work.
- **P17** Windows installs with `node scripts/install-windows.mjs` (`npm ci --ignore-scripts`, Electron's `install.js`, node-pty's `post-install.js`), not plain
  `npm ci`; Visual Studio Build Tools are not required. The Windows CI job uses the same script.

## Tests (Red first)

- `tests/bundledBinary.test.ts`: `bundledBinaryPackage('win32','x64')` → `'@anthropic-ai/claude-agent-sdk-win32-x64'`.
- `tests/bundledBinary.test.ts`: `bundledBinaryFile('win32')` → `'claude.exe'`; `bundledBinaryFile('darwin')` → `'claude'`.
- `tests/bundledBinary.test.ts`: `resolveBundledBinary(fake, 'win32', 'x64')` with a fake resolve that records requests and returns
  `'C:\\Claunes\\resources\\app.asar\\node_modules\\pkg\\claude.exe'` → requests `['@anthropic-ai/claude-agent-sdk-win32-x64/claude.exe']`, result
  `'C:\\Claunes\\resources\\app.asar.unpacked\\node_modules\\pkg\\claude.exe'`.
- `tests/bundledBinary.test.ts`: `it.each` over `win32-arm64`, `darwin-x64`, `linux-x64` → throws exactly
  `Unsupported platform: <p>-<a>. Claunes Agents runs on Apple Silicon Macs and Windows x64 only.` (the existing darwin-arm64 test stays).
- `tests/codexBinary.test.ts`: `codexBinaryPackage('win32','x64')` throws exactly `Unsupported platform: win32-x64. Codex runs on Apple Silicon Macs only.`
- `tests/copilotRuntime.test.ts`: `copilotRuntimePackage('win32','x64')` throws exactly `Unsupported platform: win32-x64. Copilot runs on Apple Silicon Macs only.`
- `tests/windowsKnownFailures.test.ts`: `parseKnownFailures('# c\n\ntests/a.test.ts\r\n  tests/b.test.ts  \n')` → `['tests/a.test.ts','tests/b.test.ts']`.
- `tests/windowsKnownFailures.test.ts`: `parseKnownFailures('# c\ntests/a.test.ts\nsrc/x.ts\n')` throws `windows-known-failures.txt line 3: not a test file: src/x.ts`.
- `tests/windowsKnownFailures.test.ts`: `knownFailureExcludes('darwin', 'tests/a.test.ts')` → `[]`; `('win32', 'tests/a.test.ts')` → `['tests/a.test.ts']`.
- `tests/windowsKnownFailures.test.ts`: `failedFilesFromReport({ testResults: [{ name: 'C:\\r\\tests\\b.test.ts', status: 'failed' }, { name: 'C:\\r\\tests\\a.test.ts', status: 'failed' }, { name: 'C:\\r\\tests\\c.test.ts', status: 'passed' }] }, 'C:\\r')` → `['tests/a.test.ts','tests/b.test.ts']` (path made relative with `node:path` `win32` helpers when the root has a drive letter, so the test passes on the Mac too).
- `tests/windowsKnownFailures.test.ts`: `formatKnownFailuresBlock(['tests/a.test.ts'])` → `'windows-known-failures: begin (1 files)\ntests/a.test.ts\nwindows-known-failures: end\n'`; with `[]` → the two marker lines.
- `tests/windowsKnownFailures.test.ts`: the committed `tests/windows-known-failures.txt` parses, starts with the two header lines of B5, is sorted ascending, and every path exists (`existsSync`).
- `tests/windowsKnownFailures.test.ts`: `vitest.config.mts` (read as text) contains `knownFailureExcludes(process.platform` and `configDefaults.exclude`.
- `tests/npmScripts.test.ts`: `package.json` `scripts.test === 'node scripts/run-tests.mjs'`, `scripts.postinstall === 'node scripts/postinstall.mjs'`.
- `tests/npmScripts.test.ts`: `Object.keys(package.json optionalDependencies).sort()` equals `['@github/copilot-sdk-darwin-arm64','@openai/codex-darwin-arm64']`, each value matches an exact pin (`/^(npm:@openai\/codex@)?\d+\.\d+\.\d+(-darwin-arm64)?$/`), and neither key is in `dependencies`. Values are not asserted, so an automated agents bump (slice 86b) never breaks this test.
- `tests/npmScripts.test.ts`: `testCommand('/e', ['--exclude', 'x'], { A: '1' })` → `{ command: '/e', args: ['node_modules/vitest/vitest.mjs','run','--exclude','x'], env: { A: '1', ELECTRON_RUN_AS_NODE: '1' } }`.
- `tests/npmScripts.test.ts`: `postinstallSteps('darwin')` → `['install-app-deps','chmod spawn-helper']`; `postinstallSteps('win32')` → `[]`; `postinstallSteps('linux')` → `['install-app-deps']`.
- `tests/npmScripts.test.ts`: `installSteps()` → exactly the three pairs of the Interfaces block (`process.execPath` for the last two).
- `tests/npmScripts.test.ts`: on a non-win32 host, `spawnSync(process.execPath, ['scripts/install-windows.mjs'])` → status 2, stderr `install-windows: Windows only; use npm ci` (`it.skipIf(process.platform === 'win32')`).
- `tests/npmScripts.test.ts`: `ciSteps('/t/v.json')` → exactly the four pairs of the Interfaces block, the first being `[process.execPath, ['scripts/install-windows.mjs']]`.
- `tests/npmScripts.test.ts`: `.gitattributes` contains the line `* text=auto eol=lf` and `*.icns binary`.
- `tests/bumpAgentsScript.test.ts`: the fixture puts `@github/copilot-sdk-darwin-arm64` and `@openai/codex-darwin-arm64` in `optionalDependencies`; `check --json` reports the codex and copilot pinned versions as before.
- `tests/bumpAgentsScript.test.ts`: `bump codex` → the fake npm log has exactly one install `['install','--save-exact','--save-optional','@openai/codex-darwin-arm64@npm:@openai/codex@<v>-darwin-arm64']`, and `package.json` has the new pin in `optionalDependencies`, not in `dependencies`.
- `tests/bumpAgentsScript.test.ts`: `bump copilot` → two installs in order, `['install','--save-exact','@github/copilot-sdk@<v>']` then `['install','--save-exact','--save-optional','@github/copilot-sdk-darwin-arm64@<v>']`.
- `tests/bumpAgentsScript.test.ts`: `bump copilot` with `FAKE_NPM_INSTALL_EXIT=1` → exit as today with `npm install failed (exit 1)`, exactly one install line in the log, `runtime.ts` unchanged.
- `tests/ciWorkflow.test.ts`: `ci.yml` has a job `windows` with `runs-on: windows-2025`, `continue-on-error: true`, and the step `run: node scripts/ci-windows.mjs`; the `build` job still `runs-on: [self-hosted, claunes]` (existing pin and `npm run typecheck` assertions stay green).

**Mutation M1:** in `bundledBinaryFile`, return `'claude'` for every platform. `tests/bundledBinary.test.ts` "resolveBundledBinary … win32" and
"bundledBinaryFile" must fail. Record the result in the commit body.

## Smoke

No app launch on Windows (P4). On the Mac (the coder's machine):

1. `rm -rf node_modules && npm ci` → exits 0; `test -x node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper` → true (postinstall step 2 ran).
2. `npm test`, `npm run typecheck`, `npm run build` → all exit 0 (the full Mac suite, nothing excluded on darwin).
3. `scripts/smoke.sh` as in every slice (scratch `CLAUNES_HOME`, `--user-data-dir` in scratch, `CLAUNES_TEST_COPY=1`, fake SDK): the test copy starts
   and a fake session runs. This proves the Mac app still resolves `claude` after B1.
4. Windows: B9 — the `windows` job of `gh workflow run ci.yml --ref <branch>` shows the install, `typecheck` and `build` passing and, on the second run with the
   list, `npm test` exiting 0. Paste the job URL and the block count into the commit body.

## Manual steps for Gunter

- **M1** (after landing, not blocking): in an existing Windows clone, `git rm --cached -r . && git reset --hard` once (renormalises to LF), then
  `node scripts/install-windows.mjs && npm test` on this PC (no Visual Studio) → exit 0 with the list in place.

## Files

Owned: `.gitattributes`, `scripts/run-tests.mjs`, `scripts/postinstall.mjs`, `scripts/install-windows.mjs`, `scripts/ci-windows.mjs`, `scripts/lib/windowsKnownFailures.mjs`,
`scripts/lib/windowsKnownFailures.d.mts`, `tests/windows-known-failures.txt`, `tests/windowsKnownFailures.test.ts`, `tests/npmScripts.test.ts`,
`docs/WINDOWS-ROADMAP.md`.

One-concern edits:
- `package.json`: `scripts.test`, `scripts.postinstall`, the `optionalDependencies` move (B3, B4). `package-lock.json`: regenerated by `npm install`.
- `vitest.config.mts`: the `exclude` line and its two imports (B5).
- `src/main/platform/bundledBinary.ts`, `src/main/codex/binary.ts`, `src/main/copilot/runtime.ts`: B1, B2 only; their three test files.
- `scripts/bump-agents.mjs`, `tests/fakes/fakeNpm.mjs`, `tests/bumpAgentsScript.test.ts`: B6 only.
- `.github/workflows/ci.yml`: the `windows` job (B7); `tests/ciWorkflow.test.ts`: its assertions.
- `docs/SDK-FACTS.md`: append a section "Windows packages (slice 113)" with the facts of the verification table rows on the win32 packages, plus what B9
  found, and the rows of the verification table on the Windows install (lockfile `hasInstallScript`, prebuilt N-API binaries, the two scripts `--ignore-scripts` skips).
- `README.md`: one line under development that Windows supports install (`node scripts/install-windows.mjs`), build and tests only (no app yet), pointing at `docs/WINDOWS-ROADMAP.md`.
- `docs/slices/STATUS.md`: the 113 row.

## Done when

The tests above are green on the Mac, the mutation fails its named tests, the Mac smoke passes, the Windows job passed B9, `STATUS.md` row 113 is
`review (branch <name>)`, `claunes-reviewer` returned LAND, then the coder lands on main and sets the row to `done`.

## Review round 1 (2026-11-27)

`claunes-reviewer` returned BLOCK on decisions the spec did not cover; Gunter, for waldo, answered them (decisions 1399-1401).

- Scope: about 20 Windows fixes made on Gunter's PC beyond the file list above (path, env and guard handling in `boundary.ts`, `regular.ts`, `homeGuard.ts`, `deleteGuard.ts`, `codex/env.ts`, `chatPaths.ts`, `updates/service.ts`, `renameWithRetry`, the New session dialog, tests) are accepted into 113 (decision 1399). `loginShell.ts` is the exception: its Windows skip was reverted, 116a B6 owns it. The win32 branches now run on the Mac through an injected `platform` (or path flavour): `tests/windowsGuards.test.ts`.
- Evidence: B9 is met by a local run (decision 1400); the first green `windows` job is a follow-up.
- Deviations to confirm: `scripts/ci-windows.mjs` uses a shell for the `npm` step only (a node path with spaces breaks `shell: true` for the others), where B7 says `shell: true` for every step (commit 29d6f68, tested). `src/main/files/regular.ts` refuses a link up front with `lstat` where Windows has no O_NOFOLLOW, which leaves a time-of-check gap that slice 17b's single O_NOFOLLOW open did not have; slices 114 and 115 decide the real substitute. Neither is a decision of waldo yet.
- Known leftover for a later slice: `src/main/archive/copy/watcher.ts:101` checks `name.split('/')` for `..`, but Windows `fs.watch` reports names with `\`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions. (P1: answered by Gunter for waldo.)
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
  (Two tool facts are checked by the coder as step 1 and recorded in SDK-FACTS: vitest 5.1.0 accepts `--outputFile.json=` beside two reporters
  (`node node_modules/vitest/vitest.mjs --help`), and its JSON report has `testResults[].name` and `.status`. If either differs, stop and report.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
