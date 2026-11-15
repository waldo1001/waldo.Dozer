---
slice: 69
title: Copilot foundation: pinned SDK runtime and probe
parts: 69a, 69b
owns.69a: src/main/copilot/**, tests/fakes/fakeCopilot.ts, tests/fakes/fakeCopilotRuntime.js, scripts/check-copilot-runtime.mjs, resources/licenses/**, tests/{copilotRuntime,copilotEnv,copilotArgs,copilotClient,copilotFake,copilotRuntimeCheck}.test.ts
edits.69a: package.json, package-lock.json, electron-builder.yml, .github/workflows/ci.yml, scripts/release.sh, tests/ciWorkflow.test.ts, src/main/platform/paths.ts, CLAUDE.md, README.md
owns.69b: scripts/probe-copilot.ts, scripts/probe-copilot-common.ts, tests/probeCopilotCommon.test.ts
edits.69b: docs/COPILOT-FACTS.md, README.md, src/main/copilot/env.ts, tests/copilotEnv.test.ts, docs/slices/69-copilot-foundation.md
---

# Slice 69: Copilot foundation: pinned SDK runtime and probe

`now`, released 2026-11-15. Depends on: nothing (foundations only). Decisions: 5, 6, 16, 21, 38, 61, 62, 63, 65, 80, 114, 116, 642 (Codex telemetry, as
the model), 681 (a runner beside the Claude path); 704-722 (P1-P19 below; P<n> is decision 703 + n). Owns: see the frontmatter.

This is the first spec of the GitHub Copilot series (P1). The others are NOT written yet: they wait for waldo's live run of this slice's
probe (M1). The cut and every decision already taken for them are in `docs/COPILOT-ROADMAP.md`; the facts are in `docs/COPILOT-FACTS.md`.

## Goal

Claunes ships the pinned GitHub Copilot SDK and its runtime next to the Claude and Codex binaries, and has the small pieces every later
Copilot slice builds on: an environment builder that isolates a Copilot home, forces the login into that home in plain text and scrubs
every other GitHub credential, a factory that starts the SDK client on the bundled runtime with fixed arguments, and a fake Copilot for
tests. A probe script then proves, without a login, the facts the later specs rest on, and has a live mode that waldo runs once on his
GitHub login to learn the login steps, the plaintext store, the models and multipliers, the quota, a turn, an approval and plan mode.

Nothing is visible in the app after this slice. Out of scope, by name: Copilot accounts, the provider value `copilot`, login in the app,
sessions, the chat, approvals, models, MCP servers, skills, usage, the archive, links, handover, `~/.copilot` in the file panel (the
accounts spec adds it, as slice 66 did for `~/.codex`).

## Verified against the code (2026-11-15, commit fb55fbd)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `toUnpackedPath(path)` maps `app.asar` to `app.asar.unpacked`; `bundledBinaryPackage` throws `Unsupported platform: <p>-<a>. Claunes Agents runs on Apple Silicon Macs only.` for anything but `darwin`/`arm64` | `src/main/platform/bundledBinary.ts:4`, `:8-13` | `src/main/copilot/runtime.ts` mirrors `src/main/codex/binary.ts` and reuses `toUnpackedPath` |
| The Codex binary is resolved by `resolveCodexBinary(resolve, platform, arch)` from `<package>/package.json`; `bundledCodexPath()` uses `createRequire(__filename)` | `src/main/codex/binary.ts:8-30` | same shape for the Copilot runtime |
| `asarUnpack` lists one line per native package, the Codex one last | `electron-builder.yml:12-16` | 69a adds `- node_modules/@github/copilot-sdk-darwin-arm64/**` |
| `electron-builder.yml` has no `extraResources` key; `buildResources: resources` | `electron-builder.yml:7-9` | 69a adds `extraResources` for the licence (B1.5) |
| CI's "Bundle check" runs the bundled `claude --version` and the bundled Codex on a fresh `CODEX_HOME` | `.github/workflows/ci.yml:43-61` | 69a adds the Copilot runtime check after the Codex lines |
| `scripts/release.sh` checks the signed Codex binary right after `codesign --verify` | `scripts/release.sh:22-30` | 69a adds the Copilot check after the Codex lines |
| `tests/ciWorkflow.test.ts` asserts the Codex strings in both texts | `tests/ciWorkflow.test.ts:36-40` | 69a adds one test |
| `KEPT_ENV_NAMES`, `SCRUBBED_ENV_NAMES`, `SCRUBBED_ENV_PREFIXES`, `SESSION_MARKER_ENV`, `SESSION_MARKER_APP`, `appBundleOf` are exported | `src/main/profiles/env.ts:7-41`; `grep -n "KEPT_ENV_NAMES =" src/main/profiles/env.ts` | reused by `src/main/copilot/env.ts` |
| `loginHomes()` and `resolveDeep(path, realpath)` are exported | `src/main/platform/homeGuard.ts:14`, `:32` | the home refusal of B2.4 uses them |
| `buildCodexEnv` copies `KEPT_ENV_NAMES`, sets `PATH`, refuses the home, sets `CODEX_HOME` and the two markers, then `assertCodexScrubbed` | `src/main/codex/env.ts:29-41`, `:50-66` | B2 follows the same order |
| `paths.accountCodexHome` and `paths.codexCwd` live in the `paths` object | `src/main/platform/paths.ts:18-21` | 69a adds `copilotCacheHome` beside them |
| Probe helpers `checkFixtureRoot`, `refuseInSession`, `check`, `scrub`, `hashTree`, `diffTrees`, `defaultWhere`; Codex adds `codexWhere`, `checkCodexScratch`, `maskEmail` | `scripts/probe-panel-common.ts:54-266`; `scripts/probe-codex-common.ts:10-25` | `scripts/probe-copilot-common.ts` imports them |
| A dependency-free MCP stdio fixture exists that writes `fx-started.json` with the sha256 of `FX_SECRET` | `scripts/probe-codex-mcp-fixture.mjs` (slice 65, B7) | the probe reuses it by path; no copy |
| Probes are bundled with rolldown into `out/probe/*.mjs` and run with plain `node` | `docs/slices/65-codex-foundation.md` B7; header of `scripts/probe-codex.ts` | same for `probe-copilot.ts`, but as `out/probe/copilot.cjs` with `--no-codeSplitting` (see B6) |
| The main bundle is built by electron-vite with an empty `main: {}` config | `electron.vite.config.ts:4-8` | 69a proves the SDK import in the build (`npm run build`) and the smoke |
| Every dependency is pinned to an exact version; Electron is `45.2.3` | `package.json:17-44`, `:38`; `CLAUDE.md` | the two Copilot packages are pinned exactly |
| `CLAUDE.md` "Safety rules" has the Codex bullet of slice 65 | `CLAUDE.md:34` | 69a adds one Copilot bullet after it |
| `README.md` has `## Codex (slice 65, decisions 623-653)` | `README.md:492` | 69a adds a Copilot section after the Codex section |
| No file in `src`, `tests` or `scripts` mentions Copilot | `grep -rniE 'copilot' src tests scripts` (2026-11-15: no hit) | everything here is new; no existing behaviour changes |

## Verified about Copilot (2026-11-15)

Details and sources: `docs/COPILOT-FACTS.md`. "npm" = a packed tarball unpacked into an empty temp folder.

| Fact | Source | Consequence |
|---|---|---|
| `@github/copilot-sdk` latest is `1.0.34` (MIT), `"type": "module"` with a CJS build (`exports["."].require` = `./dist/cjs/index.js`), deps pinned exactly (`vscode-jsonrpc 10.0.0`, `zod 4.6.7`, `koffi 3.3.6`, `lossless-json 4.3.3`), `copilotCliVersion` `1.0.112`, optional deps `@github/copilot-sdk-<platform>@1.0.34` | npm | P2: both packages pinned; the main process imports the SDK |
| `@github/copilot-sdk-darwin-arm64@1.0.34` unpacks to 192,901,645 bytes; the runtime is `prebuilds/darwin-arm64/copilot-runtime` and needs `runtime.node` beside it; no GitHub `LICENSE.md` inside | npm | the whole package is unpacked from the asar; P16 ships the licence separately |
| `copilot-runtime` refuses `--version` (`unsupported argument '--version'`); it is a server only | observed (spec session, scratch `HOME`/`COPILOT_HOME`/`COPILOT_CACHE_HOME`, `env -i`) | B1.4: the version is read with `getStatus()` through the SDK |
| The SDK spawns `path` with `[...args, '--headless', '--no-auto-update', '--log-level', <logLevel>, '--stdio']` (the `--log-level` pair only when `logLevel` is set, `dist/client.js` L3131-3133; plus `--no-auto-login` only when `useLoggedInUser` is false), so with B3.2 and B5 the runtime argv is `--no-remote-export --headless --no-auto-update --log-level error --stdio`; `connection.env` replaces the environment; `baseDirectory` sets `COPILOT_HOME`; the SDK also sets `COPILOT_RUNTIME_PROCESS_FILE_LOGGING=1` | npm (`dist/client.js` L3052-3175) | B3: Claunes passes the env and its own args; `useLoggedInUser` stays `true` (it would also switch off the stored login) |
| `RuntimeConnection.forStdio({ path?, args?, env? })`; `CopilotClient` options `connection`, `baseDirectory`, `workingDirectory`, `logLevel`, `useLoggedInUser`, `clientInfo { applicationName, applicationVersion }`; `env` on both client and connection throws | npm (`dist/types.d.ts` L114-215, L250-475) | B3.2 sets env only on the connection |
| `getStatus()` answers `{ version, protocolVersion }`; `getAuthStatus()` answers `{ isAuthenticated, authType?: 'user' \| 'env' \| 'gh-cli' \| 'hmac' \| 'api-key' \| 'token', login?, host?, statusMessage? }` | npm (`dist/types.d.ts` L3707-3729) | D-1, D-3 |
| A login is stored in the keychain item `copilot-cli` by default, in plain text in `COPILOT_HOME/config.json` when no credential store is used; the lowest fallback is the user's `gh auth token` | docs; `copilot login --help` | P3: `COPILOT_DISABLE_KEYTAR=1`, `gh` cut off by B2 |
| Token precedence: `COPILOT_GITHUB_TOKEN`, `GH_TOKEN`, `GITHUB_TOKEN`, then the stored login, then `gh`; also `GITHUB_COPILOT_API_TOKEN` + `COPILOT_API_URL` | `copilot help environment`; repo `docs/auth/authenticate.md` | B2.3 refuses every one of them |
| Login runs on a session: `session.accounts.login.begin { kind: 'githubDotCom', method: 'web' \| 'device-code' }`, `.advance { flowId, input? }`, `.cancel`; steps `open-url`, `device-code`, `completed` (status `completed`, `needs-plaintext-consent`, `needs-account-selection`, `declined`), `error`; marked experimental | npm (`dist/generated/rpc.js` L2881-2895, `rpc.d.ts` L545-672, L10114-10190) | live probe L-1 learns the steps and the consent input |
| `runtime.node` names `COPILOT_CACHE_HOME`, `COPILOT_DISABLE_KEYTAR`, `COPILOT_DISABLE_LOGIN_SHELL_ENV`, `COPILOT_TELEMETRY_DISABLED`, `sync-session` | strings (spec session) | B2, B5; the probe proves the effect |
| The runtime's token fallback runs `gh` when `gh` is on `PATH`: after the first `getAuthStatus()`, `gh` has written `.local/state/gh/device-id` under `HOME`; `XDG_STATE_HOME=<folder>` moves it to `<folder>/gh/device-id`, `GH_CONFIG_DIR` does not; with `PATH=/usr/bin:/bin` nothing is written | observed (69b coder, 2026-11-15; probe D-7 and an isolated SDK repro on a scratch `HOME`) | decision 724: B2.1 sets `XDG_STATE_HOME` = `<copilotHome>/.state`, so nothing is written into the real home |
| Without `COPILOT_CACHE_HOME`, the CLI unpacks about 252 MB into `~/Library/Caches/copilot` even for `--help`; `XDG_CACHE_HOME` is ignored on macOS | observed (research, `copilot` 1.0.112) | P14: the cache goes under the Claunes home; D-7 checks the runtime |
| `COPILOT_TELEMETRY_DISABLED` must be exactly `true` | `copilot help environment`; SDK README | B2.2 |
| "When you are signed in ... session history is synced read-only to your GitHub account. Set `remoteExport` to false to stop, or pass --sync-session=off" | `copilot help sessions` | superseded by the next row (decision 723) |
| `copilot-runtime` 1.0.112 refuses `--sync-session=off` (`copilot-runtime: unsupported argument '--sync-session=off'`, exit 1) and accepts `--no-remote-export`, `--no-remote` and `--disable-remote-sessions` (the `--no-remote-export` name matches `remoteExport` above) | observed (69a coder, 2026-11-15; scratch `HOME`/`COPILOT_HOME`/`COPILOT_CACHE_HOME`, `env -i`, stdin `/dev/null`, no login) | P8/B5 use `--no-remote-export` (decision 723); that it really stops the sync is checked by M1 (live probe) |
| The licence of `@github/copilot` (identical in the platform package) allows redistributing unmodified copies "as part of an application or service that provides material functionality beyond the Software itself", with a copy of the licence included | npm (`LICENSE.md` sections 1, 2) | P16 |

## Behaviour

### B1. The pinned packages (69a)

1. `package.json` `dependencies` gets exactly `"@github/copilot-sdk": "1.0.34"` and `"@github/copilot-sdk-darwin-arm64": "1.0.34"` (the
   platform package is named so it is always installed and pinned; npm would install it as optional anyway). `package-lock.json` is
   updated by `npm install`. No other GitHub package is added; `@github/copilot` (the CLI) is not.
2. `electron-builder.yml` `asarUnpack` gets the line `- node_modules/@github/copilot-sdk-darwin-arm64/**` after the Codex line.
3. `src/main/copilot/runtime.ts`:
   - `PINNED_COPILOT_SDK_VERSION = '1.0.34'`, `PINNED_COPILOT_RUNTIME_VERSION = '1.0.112'`.
   - `copilotRuntimePackage(platform, arch)`: `'@github/copilot-sdk-darwin-arm64'` for `darwin`/`arm64`; otherwise throws the text of
     `bundledBinaryPackage` (`Unsupported platform: <platform>-<arch>. Claunes Agents runs on Apple Silicon Macs only.`).
   - `resolveCopilotRuntime(resolve, platform = process.platform, arch = process.arch)`: resolves `<package>/package.json`, takes its folder,
     appends `prebuilds/darwin-arm64/copilot-runtime`, returns `toUnpackedPath(...)` of that.
   - `bundledCopilotRuntimePath()`: `resolveCopilotRuntime((r) => require.resolve(r))` with `createRequire(__filename)`, as `bundledCodexPath()`.
4. `scripts/check-copilot-runtime.mjs <runtime path>` (plain Node ESM, imports `@github/copilot-sdk` from the repo's `node_modules`): makes
   one temp folder with `home/`, `copilot-home/`, `cache/`, `cwd/`; starts
   `new CopilotClient({ connection: RuntimeConnection.forStdio({ path, args: ['--no-remote-export'], env: { HOME, PATH: '/usr/bin:/bin', COPILOT_HOME, COPILOT_CACHE_HOME, COPILOT_TELEMETRY_DISABLED: 'true', COPILOT_DISABLE_KEYTAR: '1', COPILOT_DISABLE_LOGIN_SHELL_ENV: '1', COPILOT_AUTO_UPDATE: 'false', GH_CONFIG_DIR: <temp>/no-gh } }), baseDirectory: COPILOT_HOME, workingDirectory: cwd, logLevel: 'error' })`,
   calls `start()` and then `getStatus()` (the SDK answers `Client not connected` without `start()`) with a 60 s limit, resolves its path argument to an absolute path (the SDK would resolve a relative one against the scratch `cwd`; CI's `$APP` is relative), sets `ELECTRON_RUN_AS_NODE=1` in the runtime's env only when its own env has it (tests under Electron's Node), prints `copilot-runtime <version> protocol <protocolVersion>`, calls `stop()` and exits 0. Any
   error: prints `copilot runtime check failed: <message>` to stderr and exits 1. It never logs in and never sends a prompt.
5. The licence (P16): `resources/licenses/GitHub-Copilot-LICENSE.md` is the `LICENSE.md` of `@github/copilot@1.0.112`, byte for byte (the
   coder takes it with `npm pack @github/copilot@1.0.112` in a temp folder and copies only that file). `electron-builder.yml` gets
   ```
   extraResources:
     - from: resources/licenses
       to: licenses
   ```
   so the packaged app holds `Contents/Resources/licenses/GitHub-Copilot-LICENSE.md`.
6. CI (`.github/workflows/ci.yml`, step "Bundle check", after the Codex lines):
   ```
   # The bundled Copilot runtime (slice 69): it has no --version, so the SDK asks it over the protocol on scratch folders.
   COPILOT_RT="$APP/Contents/Resources/app.asar.unpacked/node_modules/@github/copilot-sdk-darwin-arm64/prebuilds/darwin-arm64/copilot-runtime"
   test -x "$COPILOT_RT"
   test -f "$APP/Contents/Resources/licenses/GitHub-Copilot-LICENSE.md"
   WANT_COPILOT=$(node -p "require('./node_modules/@github/copilot-sdk/package.json').copilotCliVersion")
   GOT_COPILOT=$(node scripts/check-copilot-runtime.mjs "$COPILOT_RT") || GOT_COPILOT=""
   echo "bundled Copilot: $GOT_COPILOT (pinned $WANT_COPILOT)"
   case "$GOT_COPILOT" in *"copilot-runtime $WANT_COPILOT "*) ;; *) echo "::error::bundled Copilot runtime '$GOT_COPILOT' is not $WANT_COPILOT"; exit 1 ;; esac
   ```
7. `scripts/release.sh`, directly after the Codex check: the same seven lines without the comment, with the failure line
   `echo "signed Copilot runtime does not run or is not $WANT_COPILOT"; exit 1`. This is the only automatic proof that the Developer ID
   signed runtime still starts under the hardened runtime.
8. `CLAUDE.md`, section "Safety rules", after the Codex bullet, verbatim:
   `- The real ~/.copilot and the keychain item copilot-cli belong to GitHub's own Copilot CLI (slice 69): no sessions, no login, no logout and no file read on them, and no fallback to your gh login. Copilot runs only on a home that buildCopilotEnv() accepted, with its login stored in plain text in that home; tests and probes use a scratch COPILOT_HOME. Verified Copilot facts live in docs/COPILOT-FACTS.md.`
9. `README.md`: a section `## GitHub Copilot (slice 69)` of at most 12 lines after the Codex section: what is bundled (the SDK and its
   runtime, about 193 MB more), that nothing is visible yet, where the facts and the roadmap are, and the probe commands (69b appends them).

### B2. The Copilot environment (69a, `src/main/copilot/env.ts`)

1. `buildCopilotEnv(input: CopilotEnvInput): Record<string, string>`:
   - copies only `KEPT_ENV_NAMES` from `input.base`;
   - `PATH` = `input.loginShellPath ?? input.base.PATH` (omitted when both are missing);
   - calls `assertCopilotHome(input.copilotHome, input.homes ?? loginHomes())` and `assertCopilotHome(input.cacheHome, ...)`;
   - sets the fixed values of B2.2, `COPILOT_HOME` = `input.copilotHome`, `COPILOT_CACHE_HOME` = `input.cacheHome`,
     `GH_CONFIG_DIR` = `join(input.copilotHome, '.no-gh')`, `XDG_STATE_HOME` = `join(input.copilotHome, '.state')` (decision 724; never copied from `input.base`, it is not in `KEPT_ENV_NAMES`), `CLAUNES_AGENTS_SESSION=1`, `CLAUNES_AGENTS_APP` = `input.appBundlePath ?? appBundleOf(process.execPath)`;
   - returns `assertCopilotScrubbed(env)`. It never creates a folder: the caller does (and never creates `.no-gh` or `.state`).
2. `COPILOT_FIXED_ENV` (exported, in this order): `COPILOT_TELEMETRY_DISABLED=true` (P8), `COPILOT_DISABLE_KEYTAR=1` (P3),
   `COPILOT_DISABLE_LOGIN_SHELL_ENV=1` (P15), `COPILOT_AUTO_UPDATE=false`, `GH_PROMPT_DISABLED=1`.
3. `assertCopilotScrubbed(env)` throws `Refusing to start Copilot with <KEY> in its environment` for the first key that
   - starts with `COPILOT_` and is not one of `COPILOT_HOME`, `COPILOT_CACHE_HOME` or a key of `COPILOT_FIXED_ENV`, or
   - starts with `GH_` and is not `GH_CONFIG_DIR` or `GH_PROMPT_DISABLED`, or
   - starts with `GITHUB_` (so `GITHUB_TOKEN`, `GITHUB_COPILOT_API_TOKEN`, `GITHUB_ENTERPRISE_TOKEN` are refused), or
   - starts with `CODEX_` or `OPENAI_`, or is in `SCRUBBED_ENV_NAMES`, or starts with one of `SCRUBBED_ENV_PREFIXES`, or
   - is `NODE_OPTIONS` or `NODE_DEBUG`.
   `XDG_STATE_HOME` matches none of these rules, so it is allowed with any value (a path, not a secret; decision 724).
   It throws `Refusing to start Copilot without COPILOT_HOME` when `COPILOT_HOME` is missing or empty, and
   `Refusing to start Copilot with <KEY>=<value>` when a key of `COPILOT_FIXED_ENV` holds another value than its fixed one (the value is
   printed: they are switches, never secrets). It returns `env`.
4. `assertCopilotHome(folder, homes, realpath = realpathSync.native)`: both sides through `resolveDeep`, lowercased. Throws
   `Refusing to run Copilot on <folder>: <real folder> is not a Claunes Copilot folder` when `folder` is, is inside, or contains
   `<home>/.copilot`, `<home>/.claude`, `<home>/.codex`, `<home>/.config/gh` or `<home>/Library/Caches/copilot` for any `home` in `homes`,
   comparing whole path segments. It does not check that the folder exists.
5. `src/main/platform/paths.ts`: `copilotCacheHome(env)` = `<claunesHome>/copilot-cache` (P14), with the comment
   `Slice 69 (P14): COPILOT_CACHE_HOME of every Copilot runtime, so nothing unpacks into ~/Library/Caches/copilot.`

### B3. The client factory (69a, `src/main/copilot/client.ts`)

1. The one file that imports `@github/copilot-sdk` (the later slices import the types they need through it). `export type { CopilotClient }`
   and `RuntimeConnection` are re-exported for them.
2. `createCopilotClient(input: CopilotClientInput): CopilotClient`:
   - re-runs `assertCopilotScrubbed(input.env)` and checks `input.env.COPILOT_HOME === input.copilotHome`, else throws
     `Refusing to start Copilot: COPILOT_HOME does not match its folder`;
   - returns `new (input.Client ?? CopilotClient)({ connection: RuntimeConnection.forStdio({ path: input.runtimePath, args: copilotRuntimeArgs(), env: input.env }), baseDirectory: input.copilotHome, workingDirectory: input.cwd, useLoggedInUser: true, logLevel: 'error', clientInfo: { applicationName: 'claunes-agents', applicationVersion: input.version } })`.
   - It never passes `gitHubToken`, `mode: 'empty'`, `telemetry`, a client-level `env`, or `connection.forInProcess`/`forTcp`/`forUri`.
3. `stopCopilotClient(client, graceMs = COPILOT_STOP_GRACE_MS)`: `client.stop()`; when that has not resolved after `graceMs` (5,000),
   `client.forceStop()`; resolves when one of them resolved. Errors returned or thrown by `stop()` are logged
   (`log('warn', 'copilot', 'stop', { count })`, never their text) and not rethrown. Calling it twice for one client returns the same promise.
4. Logging in this folder never writes an env value, a prompt, a token, a login name or an event's data.

### B4. The fake Copilot (69a, `tests/fakes/fakeCopilot.ts`, `tests/fakes/fakeCopilotRuntime.js`)

1. `createFakeCopilot(options?)` returns `{ Client, instances }`: `Client` is a class with the constructor signature of `CopilotClient`
   that `createCopilotClient` takes as `input.Client`. Each instance records its constructor options in `instances[i].options` and
   offers `start()`, `stop()` (resolves `[]`, or never when `options.hangOnStop`), `forceStop()`, `getStatus()` (default
   `{ version: '1.0.112', protocolVersion: 3 }`), `getAuthStatus()` (default `{ isAuthenticated: false }`), `listModels()` (default `[]`),
   `createSession()` / `resumeSession()` (throw `fake: not scripted` unless `options.sessions` provides them), and `calls` (method names in order).
   `options.answers` overrides any of the defaults by method name.
2. `tests/fakes/fakeCopilotRuntime.js`: a CommonJS Node script that writes `{ argv: process.argv.slice(2), envKeys: Object.keys(process.env).sort(), copilotHome: process.env.COPILOT_HOME }`
   to the file named by its env `FAKE_RUNTIME_OUT` and exits 3. The SDK runs only a path ending in `.js` with Node (`isJsFile = endsWith(".js")`, `dist/client.js` L3180-3188); a `.mjs` would be spawned directly and fail,
   so `copilotClient.test.ts` proves what the REAL SDK spawns without a real runtime. Values are not written, only key names.

### B5. Runtime arguments (69a, `src/main/copilot/args.ts`)

`copilotRuntimeArgs()` returns exactly `['--no-remote-export']` (P8). The SDK appends `--headless`, `--no-auto-update`, `--stdio`.
`copilotArgvExposure(args)` returns the arguments joined by a space; a test fails when it holds anything but this literal. No account,
path, token or server config is ever put on this command line (decision 80): later slices send configuration in `createSession`.

### B6. The probe (69b)

`scripts/probe-copilot.ts`, bundled as the other probes:

```
node_modules/.bin/rolldown scripts/probe-copilot.ts --platform node --format cjs --file out/probe/copilot.cjs --no-codeSplitting
S=$(mktemp -d /tmp/claunes-copilot-probe.XXXXXX)
node out/probe/copilot.cjs "$S"                 # default mode: no login, run by the coder
node out/probe/copilot.cjs --live "$S"          # live mode (M1): waldo, from a normal Terminal
```

It uses the real `src/main/copilot/{runtime,env,args,client}.ts`. Both modes:

- take the runtime from `node_modules/@github/copilot-sdk-darwin-arm64/prebuilds/darwin-arm64/copilot-runtime` (repo root);
- refuse a scratch folder that `checkCopilotScratch` refuses, and build inside it `home/`, `copilot-home/`, `cache/`, `work/`, `fx/`, and
  for live mode also `copilot-home-b/`;
- start clients with `createCopilotClient({ runtimePath, copilotHome, cwd: work, version: '0.0.0-probe', env: buildCopilotEnv({ base: { HOME: <scratch>/home, PATH: process.env.PATH, LANG: 'en_US.UTF-8' }, copilotHome, cacheHome: <scratch>/cache }) })`.
  `PATH` is the real one on purpose: if `gh` is installed and logged in, D-3 proves the runtime still does not use it;
- print one line per check through `check(name, ok, detail, fatal)`: `PASS <id> <detail>` or `FAIL <id> <detail>`, every path through
  `scrub()`; exit code 1 when a fatal check failed;
- never read, hash or print `config.json` (existence and size only), never print a token, a login in full (`maskLogin('waldo')` = `w***`),
  an email in full (`maskEmail`), or an answer longer than 40 characters;
- read the keychain only as `security find-generic-password -s copilot-cli` (no `-g`, no `-w`) and print only `exists` / `absent` and
  whether its `mdat` changed; the attributes are never printed.

`scripts/probe-copilot-common.ts`: `copilotWhere()` = `defaultWhere()` with `<home>/.copilot`, `<home>/.config/gh` and
`<home>/Library/Caches/copilot` (and their resolved forms) added to `real`; `checkCopilotScratch(p)` = `checkFixtureRoot(p, copilotWhere())`;
`maskLogin(login)` = first character + `***` (empty: `***`); `keychainState(run)` = `{ exists: boolean, mdat: string | null }` from the
command above (`run` is injected; exit code 44 means absent).

**Default mode** (the coder; no login is started, no prompt is sent). Timeout per call 30 s.

| Id | Check | PASS when | Fatal |
|---|---|---|---|
| D-1 | `getStatus()` | `version === '1.0.112'` and `protocolVersion === 3`; prints both | yes |
| D-2 | while D-1's runtime runs: `ps -o args= -p <runtime pid>` (pid from `pgrep -P <probe pid> -f copilot-runtime`) | the arguments after the path are exactly `--no-remote-export --headless --no-auto-update --log-level error --stdio` (five arguments, the `--log-level` pair counted once) in any order; the probe prints only PASS or FAIL and the argument names, never other output | yes |
| D-3 | `getAuthStatus()` | `isAuthenticated === false`; on FAIL prints `authType` and `maskLogin(login)` | yes |
| D-4 | `client.rpc.account.getCurrentAuth()` and `getAllUsers()` | prints whether each answered and the count of users (no names) | no |
| D-5 | `listModels()` | prints answered or the error message (40 characters) | no |
| D-6 | `createSession({ workingDirectory: work, onPermissionRequest: () => ({ kind: 'reject' }), mcpServers: { fx: { type: 'stdio', command: process.execPath, args: [<repo>/scripts/probe-codex-mcp-fixture.mjs, fx], env: { FX_SECRET: <random 32 hex> } } } })`, then `session.rpc.mcp.list()` every 500 ms for at most 20 s | prints created or the error; when created: `fx` listed with `fx_echo`, `fx-started.json` holds the sha256 of the secret. Fatal part: the secret is in no file under `copilot-home/` and `cache/` (byte search) and not in `ps -o args=` of the runtime or the fixture | the secret part only |
| D-7 | file names (not content) under `copilot-home/` and `cache/`, top two levels; `diffTrees` of the scratch `home/` before and after; existence of `<real home>/Library/Caches/copilot` before and after | `home/` is unchanged and `~/Library/Caches/copilot` was not created by this run; prints the names | yes |
| D-8 | `keychainState` before the first start and after D-7 | prints both; PASS when `mdat` did not change | no (live mode only, see note) |
| D-9 | `stopCopilotClient(client)` | resolves within 10 s and no `copilot-runtime` child of the probe is left (`pgrep -P`) | yes |

D-8 moves out of the default mode (spec session note, 2026-11-15, decision 114): in default mode the probe prints `SKIP D-8 keychain is read only in live mode` and never runs `security`; `keychainState` is used by L-2 and L-11 in live mode, which only waldo runs.

The coder runs default mode until every fatal check passes, then writes the output into `docs/COPILOT-FACTS.md` under
`## Probe results, default mode (1.0.112, <date>)`, one line per check with its detail. A fatal FAIL that is a fact about Copilot (not a
bug in the probe), such as `--no-remote-export` refused or D-3 authenticated through `gh-cli`, stops 69b with the question in its report;
the coder does not work around it.

**Live mode** (M1: waldo, once, from a normal Terminal; one GitHub account, P12). It calls `refuseInSession()` first and prints, before
anything else:

```
This signs a scratch Copilot home in to your GitHub account, runs a few short turns (about 5 premium requests) and signs out again.
Your own ~/.copilot, your gh login and the keychain item copilot-cli are not used.
Press Enter to continue, Ctrl+C to stop.
```

Timeouts: login 10 minutes, a turn 180 s. None fatal except L-1 (a failed check prints the error message, which is the answer we need).
Every session uses `streaming: true` and records the count per event `type`.

| Id | Check | Prints |
|---|---|---|
| L-1 | `createSession({ workingDirectory: work, onPermissionRequest: reject })`, then `session.rpc.accounts.login.begin({ kind: 'githubDotCom', method: 'web' })`; on `open-url` prints the URL host and opens it with `/usr/bin/open`, then `advance` until `completed` or `error`. When the web flow fails or answers no `open-url`, it retries once with `method: 'device-code'` and prints `userCode` and `verificationUri` for waldo. On `completed` with status `needs-plaintext-consent` it advances with `input` `'allow'` (M1 run 1: `'yes'` is declined and ends the flow; `CLAUNES_PROBE_CONSENT` overrides it) | each step's `kind`; which method worked; the final `status`; which consent input worked (or none). Fatal |
| L-2 | `getAuthStatus()`; `keychainState`; `copilot-home/config.json` exists and its size; `rpc.account.getAllUsers()` count | `authType`, `maskLogin(login)`, whether the keychain item was created or changed (it must not), whether `config.json` exists |
| L-3 | `listModels()` | per model: `id`, `billing.multiplier`, `supportedReasoningEfforts`, `defaultReasoningEffort`, `capabilities.supports.vision`, `policy.state` |
| L-4 | `rpc.account.getQuota({})` | per quota type: `entitlementRequests`, `usedRequests`, `remainingPercentage`, `isUnlimitedEntitlement`, `resetDate`; or the error |
| L-5 | a second client on `copilot-home-b/` (same cache): `getAuthStatus()` | `isAuthenticated` must be `false`: home B does not see home A's login |
| L-6 | session A: `send('Reply with the single word OK.')`, wait for `session.idle` | the event counts; whether `assistant.message_delta` arrived; the final text (40 characters); `assistant.usage` fields present; `session.title_changed` within 30 s |
| L-7 | session A: `send('Create a file named probe.txt that contains the word probe, in the current folder.')` with a permission handler that prints each request's `kind` and fields (names only) and answers `approve-once` for `write` and `shell`, `reject` otherwise | the request kinds; the answer kinds the SDK accepted; whether `work/probe.txt` exists. The probe runs it on its own session (session A's permission handler is fixed when it is created, and L-7 needs one that approves). |
| L-8 | session A: `rpc.mode.set` to plan (or `send` with `agentMode: 'plan'`), then `send('Plan how to add a README to this folder. Do not change anything.')` | whether `exit_plan_mode.requested` or `user_input.requested` arrived and their field names; the probe answers the plan request with its first non-approving action, a question with its first choice; whether any file changed. The probe runs it on its own session, for the same reason (its plan and user-input handlers are set at creation). |
| L-9 | session B (new): `send` with `attachments: [{ type: 'file', path: <fx>/red.png }]` (a 16x16 red PNG the probe writes) and `What colour is this picture? One word.` | the answer (40 characters) or the error |
| L-10 | `rpc.account.getQuota({})` again; the files under `copilot-home/session-state/` (names, top two levels) | the change of each `usedRequests` against L-4; the session folders and their file names |
| L-11 | `rpc.account.logout(...)` (the shape the d.ts names), then `getAuthStatus()`, `config.json` size, `keychainState` | `isAuthenticated` false; whether `config.json` still holds a login (its size changed); keychain unchanged |

It writes the same lines to `<scratch>/probe-copilot-live.txt` and ends with
`Paste the lines above into the Claunes session, or send the file.` If the run stops before L-11, it still tries the logout once in a
`finally` block and stops every client with `stopCopilotClient`.

## Interfaces

```ts
// src/main/copilot/runtime.ts
export const PINNED_COPILOT_SDK_VERSION = '1.0.34'
export const PINNED_COPILOT_RUNTIME_VERSION = '1.0.112'
export function copilotRuntimePackage(platform: string, arch: string): string
export function resolveCopilotRuntime(resolve: (request: string) => string, platform?: string, arch?: string): string
export function bundledCopilotRuntimePath(): string

// src/main/copilot/env.ts
export interface CopilotEnvInput {
  /** Usually process.env. Only KEPT_ENV_NAMES and PATH are taken from it. */
  base: NodeJS.ProcessEnv
  /** An existing folder that is not, inside or around ~/.copilot, ~/.claude, ~/.codex, ~/.config/gh or ~/Library/Caches/copilot. */
  copilotHome: string
  /** paths.copilotCacheHome() in the app; a temp folder in tests and probes. */
  cacheHome: string
  loginShellPath?: string
  appBundlePath?: string
  /** Login homes to protect; defaults to loginHomes(). Tests pass a temp folder. */
  homes?: string[]
}
export const COPILOT_FIXED_ENV: Readonly<Record<string, string>>
export function buildCopilotEnv(input: CopilotEnvInput): Record<string, string>
export function assertCopilotScrubbed(env: Record<string, string>): Record<string, string>
export function assertCopilotHome(folder: string, homes: string[], realpath?: (path: string) => string): void

// src/main/copilot/args.ts
export function copilotRuntimeArgs(): string[]
export function copilotArgvExposure(args: readonly string[]): string

// src/main/copilot/client.ts
export { CopilotClient, RuntimeConnection } from '@github/copilot-sdk'
export const COPILOT_STOP_GRACE_MS = 5000
export interface CopilotClientInput {
  runtimePath: string
  copilotHome: string
  cwd: string
  env: Record<string, string>
  version: string
  /** Tests pass the fake's class. */
  Client?: new (options: ConstructorParameters<typeof CopilotClient>[0]) => CopilotClient
}
export function createCopilotClient(input: CopilotClientInput): CopilotClient
export function stopCopilotClient(client: Pick<CopilotClient, 'stop' | 'forceStop'>, graceMs?: number): Promise<void>

// src/main/platform/paths.ts (one entry in `paths`)
copilotCacheHome: (env?: NodeJS.ProcessEnv) => string

// tests/fakes/fakeCopilot.ts
export interface FakeCopilotOptions { answers?: Record<string, unknown>; hangOnStop?: boolean; sessions?: { create?: (config: unknown) => unknown; resume?: (id: string, config: unknown) => unknown } }
export interface FakeCopilotInstance { options: unknown; calls: string[] }
export function createFakeCopilot(options?: FakeCopilotOptions): { Client: new (options: unknown) => unknown; instances: FakeCopilotInstance[] }
```

## Decisions

Already numbered and followed: 5 (one process per session), 6 (a pinned bundled binary), 16 (subscription only, credentials scrubbed),
21 (no approval rule is ever saved), 38 (a personal tool on a subscription login), 61 (no account names in the code), 62 and 63
(Claunes writes nothing into an account's home), 65 (the vendor's own home is never a target), 80 (no secret in process arguments),
114 (the real login is waldo's), 116 (the vendor runtime's own network traffic is not the app's), 642 (vendor telemetry always off, the
Codex model), 681 (a runner beside the Claude path).

Chosen by waldo on 2026-11-15 in this spec session. P1-P12 he answered one by one; for P13-P19 he wrote "I agree with all your
recommendations" before leaving, so they are the spec session's recommendations, accepted. P1-P15 shape the whole series and are recorded
here so the later specs can cite them; P16-P19 are about this slice.

| P | Topic | waldo's answer |
|---|---|---|
| P1 | Cut of the series | This foundation spec and `docs/COPILOT-ROADMAP.md` now, with every series decision; the other specs are written after the live probe (M1), on verified facts. |
| P2 | Interface | The official `@github/copilot-sdk`, pinned exactly with its darwin-arm64 runtime package; not the CLI with an own JSON-RPC peer, not ACP. |
| P3 | Where an account's login lives | In plain text in the account's own Copilot home, written by Copilot itself (`COPILOT_DISABLE_KEYTAR=1`, the login's plaintext consent answered); never the shared keychain item; no fallback to the user's `gh` login. The live probe must prove it. |
| P4 | Code structure | Copilot beside Codex, the pattern of decision 681: `src/main/copilot/**`, later `src/main/sessions/copilot/**`, `isCopilotAccount()` branches next to the Codex ones; Claude and Codex paths untouched. No provider refactor first. |
| P5 | Scope of the series | Accounts and login, sessions and plain chat, setup (MCP servers, skills, the `/` menu), usage meter and right panel, history and archive, links and nested sessions, and handover between Copilot accounts. |
| P6 | Handover | Copilot to Copilot accounts only; never across providers. Its own spec at the end of the series, after a probe. |
| P7 | Login | The browser flow, like the Codex sheet; the device code (with Copy and `github.com/login/device`) when the probe shows the browser flow does not work headless. |
| P8 | Defaults switched off | Telemetry (`COPILOT_TELEMETRY_DISABLED=true`) and remote session sync (`--no-remote-export`) on every Copilot process. Cross-session memory and the built-in GitHub MCP server stay on. |
| P9 | Modes | `Ask before changes` (the default), `Accept edits` (Claunes approves writes inside the project folder, shell still asks), `Plan`, `Autopilot` (anything that would ask is denied; each continuation costs a premium request). No assisted mode, never allow-all. |
| P10 | Approval card | Allow once, Allow for this session, Deny with an optional note sent to Copilot as feedback, Stop. Never approve-for-location or approve-permanently (decision 21). |
| P11 | Cost in the model picker | Each Copilot model shows its multiplier (`· 0x`, `· 1x`, `· 10x`) when Copilot reports one. |
| P12 | Accounts for the probe | One GitHub account: the probe proves isolation with a second, empty home that must not see the login. |
| P13 | `~/.copilot` | Never touched: no sessions, login, logout or reads. Every Copilot account gets its own home `~/.claunes/accounts/<id>/copilot`. `~/.config/gh` and the keychain item `copilot-cli` are refused the same way. |
| P14 | Runtime cache | `COPILOT_CACHE_HOME` = `<claunesHome>/copilot-cache` on every process, never `~/Library/Caches/copilot`. |
| P15 | Login shell | `COPILOT_DISABLE_LOGIN_SHELL_ENV=1`: Copilot does not re-read the login shell (which could bring back a `GH_TOKEN`); Claunes passes the login-shell `PATH` itself, as for Claude and Codex. |
| P16 | Licence | The `LICENSE.md` of `@github/copilot@1.0.112` ships unchanged in `Contents/Resources/licenses/GitHub-Copilot-LICENSE.md`, checked by CI. |
| P17 | Parts | Two, in order: 69a (packages, env, args, client factory, fake, CI), 69b (probe and facts). |
| P18 | Details proposed by the spec session | The client name `claunes-agents`; the fixed env of B2.2 and the refusal rules and texts of B2.3-B2.4; the 5 s stop grace; `logLevel: 'error'`; the probe's checks, prompts, timeouts and consent inputs; the live probe signs out at its end; 69b lands on the default mode alone and M1 follows the landing (it blocks the later Copilot specs, not this slice). |
| P19 | Release | Committed and released by the spec session on waldo's "I agree with all your recommendations" (the session recommended releasing: nothing is visible after this slice and M1 gates the rest). |

## Tests (Red first)

69a. Every test uses temp folders and the fake; only `copilotClient.test.ts` spawns a process, and that is `node` running
`tests/fakes/fakeCopilotRuntime.js`.

- `tests/copilotRuntime.test.ts`: `copilotRuntimePackage('darwin','arm64')` is `@github/copilot-sdk-darwin-arm64`; `('darwin','x64')` and `('linux','arm64')` throw `/Unsupported platform/`.
- `tests/copilotRuntime.test.ts`: `resolveCopilotRuntime` with a resolver returning `/A.app/Contents/Resources/app.asar/node_modules/@github/copilot-sdk-darwin-arm64/package.json` returns `/A.app/Contents/Resources/app.asar.unpacked/node_modules/@github/copilot-sdk-darwin-arm64/prebuilds/darwin-arm64/copilot-runtime`, and the resolver was asked for `@github/copilot-sdk-darwin-arm64/package.json`.
- `tests/copilotRuntime.test.ts`: `package.json` holds both dependencies of B1.1 exactly; `PINNED_COPILOT_SDK_VERSION` equals `node_modules/@github/copilot-sdk/package.json` `version`; `PINNED_COPILOT_RUNTIME_VERSION` equals its `copilotCliVersion`.
- `tests/copilotRuntime.test.ts`: `electron-builder.yml` holds the `asarUnpack` line of B1.2 and the `extraResources` entry of B1.5; `resources/licenses/GitHub-Copilot-LICENSE.md` exists and contains `material functionality beyond the Software itself`.
- `tests/copilotEnv.test.ts`: with a base holding `HOME`, `PATH`, `LANG`, `FOO`, `GH_TOKEN`, `GITHUB_TOKEN`, `COPILOT_GITHUB_TOKEN`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `CLAUDE_CONFIG_DIR` and temp `copilotHome`/`cacheHome`, the result has `HOME`, `PATH`, `LANG`, `COPILOT_HOME`, `COPILOT_CACHE_HOME`, `GH_CONFIG_DIR` = `<copilotHome>/.no-gh`, the five fixed keys with their values, the two markers, and none of the others.
- `tests/copilotEnv.test.ts`: `loginShellPath` wins over `base.PATH`; `buildCopilotEnv` creates no folder (the temp dir listing is unchanged, `.no-gh` absent).
- `tests/copilotEnv.test.ts`: `assertCopilotScrubbed` throws, naming the key, for each of `COPILOT_GITHUB_TOKEN`, `COPILOT_API_URL`, `COPILOT_OFFLINE`, `COPILOT_CLI_PATH`, `GH_TOKEN`, `GH_HOST`, `GH_ENTERPRISE_TOKEN`, `GITHUB_TOKEN`, `GITHUB_COPILOT_API_TOKEN`, `CODEX_HOME`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `CLAUDE_CONFIG_DIR`, `CLAUDECODE`, `NODE_OPTIONS`.
- `tests/copilotEnv.test.ts`: `assertCopilotScrubbed` throws `Refusing to start Copilot with COPILOT_DISABLE_KEYTAR=0` for that value, `Refusing to start Copilot without COPILOT_HOME` for a missing and an empty value, and accepts the full result of `buildCopilotEnv`.
- `tests/copilotEnv.test.ts`: with `homes = [<tmp>/h]`, `assertCopilotHome` throws for `<tmp>/h/.copilot`, `<tmp>/h/.copilot/x`, `<tmp>/h`, `<tmp>/h/.COPILOT`, `<tmp>/h/.config/gh`, `<tmp>/h/Library/Caches/copilot/pkg`, `<tmp>/h/.codex/y`, `<tmp>/h/.claude/y`, and accepts `<tmp>/h/.claunes/accounts/a/copilot`, `<tmp>/h/.claunes/copilot-cache` and `<tmp>/h/.copilot2`.
- `tests/copilotEnv.test.ts`: a symlink `<tmp>/link` to `<tmp>/h/.copilot` is refused; `buildCopilotEnv` with `cacheHome = <tmp>/h/Library/Caches/copilot` throws.
- `tests/copilotArgs.test.ts`: `copilotRuntimeArgs()` deep-equals `['--no-remote-export']`, and `copilotArgvExposure` of it equals `--no-remote-export`.
- `tests/copilotClient.test.ts`: with the fake's `Client`, `createCopilotClient` passes `baseDirectory` = `copilotHome`, `workingDirectory` = `cwd`, `useLoggedInUser: true`, `logLevel: 'error'`, `clientInfo.applicationName: 'claunes-agents'`, a stdio connection with `path`, `args: ['--no-remote-export']` and `env`, and no `gitHubToken`, `env` or `mode` key.
- `tests/copilotClient.test.ts`: `createCopilotClient` throws before constructing when `env` holds `GH_TOKEN`, and when `env.COPILOT_HOME` differs from `copilotHome`.
- `tests/copilotClient.test.ts`: `createCopilotClient` with the REAL `CopilotClient`, `runtimePath` = `tests/fakes/fakeCopilotRuntime.js` and the env of `buildCopilotEnv` on temp folders plus `FAKE_RUNTIME_OUT` (no rule refuses that key): `client.start()` rejects, and the out file shows `argv` containing `--no-remote-export`, `--headless`, `--no-auto-update`, `--stdio`, and neither `--no-auto-login` nor `--auth-token-env`; `envKeys` contains `COPILOT_HOME`, `COPILOT_DISABLE_KEYTAR`, `COPILOT_TELEMETRY_DISABLED` and no `GH_TOKEN`/`GITHUB_TOKEN`; `copilotHome` is the temp home.
- `tests/copilotClient.test.ts`: with fake timers and the fake's `hangOnStop`, `stopCopilotClient` calls `stop`, then `forceStop` after 5000 ms, and resolves; a second call returns the same promise; a `stop` that resolves `[new Error('x')]` resolves without throwing.
- `tests/copilotFake.test.ts`: the fake's defaults (`getStatus`, `getAuthStatus`, `listModels`), an `answers` override, `calls` order, and `createSession` throwing `fake: not scripted`.
- `tests/copilotRuntimeCheck.test.ts`: `scripts/check-copilot-runtime.mjs` with the path of `tests/fakes/fakeCopilotRuntime.js` exits 1 and prints `copilot runtime check failed:` to stderr (the fake never answers the protocol); the script text holds `COPILOT_DISABLE_KEYTAR: '1'` and `'--no-remote-export'`.
- `tests/ciWorkflow.test.ts`: the `ci` text holds `copilot-sdk-darwin-arm64/prebuilds/darwin-arm64/copilot-runtime`, `scripts/check-copilot-runtime.mjs` and `GitHub-Copilot-LICENSE.md`; the release script text holds the first two.

The SDK runs only a `.js` path with Node, so the fake is `fakeCopilotRuntime.js` (CommonJS), not `.mjs` (corrected by the 69a coder). `copilotClient.test.ts` adds `ELECTRON_RUN_AS_NODE=1` to its env: under `npm test` `process.execPath` is Electron, which the SDK uses to run the `.js`; no refusal rule matches that key.

**Mutation (69a)**: in `assertCopilotScrubbed`, exempt `GH_TOKEN` from the `GH_` rule (for example by allowing every key that ends in
`_TOKEN`). The test "`assertCopilotScrubbed` throws, naming the key, for each of ..." must fail.

69b.

- `tests/probeCopilotCommon.test.ts`: `checkCopilotScratch` with a `Where` whose `real` holds `<tmp>/h/.copilot` refuses `<tmp>/h/.copilot/x` and a scratch folder that contains it, and accepts an empty folder strictly inside the scratch root.
- `tests/probeCopilotCommon.test.ts`: `copilotWhere().real` holds `join(homedir(), '.copilot')`, `join(homedir(), '.config', 'gh')` and `join(homedir(), 'Library', 'Caches', 'copilot')`.
- `tests/probeCopilotCommon.test.ts`: `maskLogin('waldo')` is `w***`; `maskLogin('')` is `***`.
- `tests/probeCopilotCommon.test.ts`: `keychainState` with an injected `run` returning exit 44 gives `{ exists: false, mdat: null }`; with exit 0 and a text holding `"mdat"<timedate>=0x... "20261115101010Z\000"` gives `exists: true` and that date; the command it ran is exactly `security find-generic-password -s copilot-cli` (no `-g`, no `-w`).

**Mutation (69b)**: remove `.config/gh` from `copilotWhere()`. The test "`copilotWhere().real` holds ..." must fail.

## Smoke

69a (no window change; the smoke proves the bundle and that the main bundle still loads with the SDK in it):

```
scripts/build-app-copy.sh --adhoc
APP=$(ls -d builds/*/mac-arm64/Claunes\ Agents.app | tail -1)
COPILOT_RT="$APP/Contents/Resources/app.asar.unpacked/node_modules/@github/copilot-sdk-darwin-arm64/prebuilds/darwin-arm64/copilot-runtime"
node scripts/check-copilot-runtime.mjs "$COPILOT_RT"           # must print copilot-runtime 1.0.112 protocol 3
ls "$APP/Contents/Resources/licenses/GitHub-Copilot-LICENSE.md"
du -sh "$APP"                                                  # record the size in the report
CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 SMOKE_APP="$APP" scripts/smoke.sh 9334   # the app still starts; TEST COPY banner and Fake SDK badge
```

69b: the default mode of B6 on a fresh `mktemp -d /tmp/claunes-copilot-probe.XXXXXX`; every fatal check PASS; the scratch `home/`
unchanged. The coder never runs `--live`, never passes a folder outside the temp dir, never points anything at `~/.copilot`, `~/.claude`,
`~/.codex`, `~/.claunes`, `~/.clauth` or `~/.config/gh`, and never reads the keychain beyond `keychainState`.

### Manual steps for waldo

- **M1 (after 69b landed; blocks the later Copilot specs, P1):** from a normal Terminal in the repo:
  `node_modules/.bin/rolldown scripts/probe-copilot.ts --platform node --format cjs --file out/probe/copilot.cjs --no-codeSplitting`, then
  `S=$(mktemp -d /tmp/claunes-copilot-probe.XXXXXX) && node out/probe/copilot.cjs --live "$S"`. Sign in in the browser with the GitHub
  account whose credits you want to use. Paste the output into a Claunes session; it is recorded in `docs/COPILOT-FACTS.md` under
  `## Probe results, live mode` and the next spec session (Copilot accounts and login) starts from it.
- **M2 (at the next release):** the release script now fails if the signed Copilot runtime does not start (B1.7). If it fails, the
  entitlements need a look before any Copilot slice ships; that comes back as a fix, not as part of this slice.

## Files

69a owns `src/main/copilot/{runtime,env,args,client}.ts`, `tests/fakes/fakeCopilot.ts`, `tests/fakes/fakeCopilotRuntime.js`,
`scripts/check-copilot-runtime.mjs`, `resources/licenses/GitHub-Copilot-LICENSE.md` and the six test files. Its edits, one concern each:
`package.json` and `package-lock.json` (the two dependencies), `electron-builder.yml` (one `asarUnpack` line, the `extraResources` entry),
`.github/workflows/ci.yml` (the lines of B1.6 in "Bundle check"), `scripts/release.sh` (the same check after the Codex check),
`tests/ciWorkflow.test.ts` (one test), `src/main/platform/paths.ts` (`copilotCacheHome`), `CLAUDE.md` (one bullet), `README.md` (one section).

69b owns `scripts/probe-copilot.ts`, `scripts/probe-copilot-common.ts`, `tests/probeCopilotCommon.test.ts`. Its edits:
`docs/COPILOT-FACTS.md` (append the default-mode results), `README.md` (the probe command lines in the Copilot section).

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass; the smoke of the part passed; `README.md` and the part's `STATUS.md` row are
updated; `claunes-reviewer` returned LAND; then the part lands on main. 69b's report repeats M1 word for word, so waldo can run it.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs SDK, runtime or Electron behaviour that `docs/COPILOT-FACTS.md` does not record; what is only read
  (plaintext store, `--no-remote-export`, the login steps, quota) is a probe check of 69b, and 69a's code depends on none of it beyond
  the spawn arguments and env the SDK's own source shows.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, `~/.codex`, `~/.copilot`, `~/.config/gh`, a real account, `/Applications`
  or the running app.
