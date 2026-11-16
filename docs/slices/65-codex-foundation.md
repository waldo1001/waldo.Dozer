---
slice: 65
title: Codex foundation: pinned binary and probe
parts: 65a, 65b
owns.65a: src/main/codex/**, tests/fakes/fakeCodex.ts, tests/{codexBinary,codexEnv,codexStartArgs,codexRpc,codexProcess,codexFake}.test.ts
edits.65a: package.json, package-lock.json, electron-builder.yml, .github/workflows/ci.yml, scripts/release.sh, tests/ciWorkflow.test.ts, src/main/profiles/env.ts, src/main/platform/homeGuard.ts, CLAUDE.md, README.md
owns.65b: scripts/probe-codex.ts, scripts/probe-codex-common.ts, scripts/probe-codex-mcp-fixture.mjs, tests/probeCodexCommon.test.ts
edits.65b: docs/CODEX-FACTS.md, README.md
---

# Slice 65: Codex foundation: pinned binary and probe

`now`, released by waldo 2026-11-13. Depends on: nothing (foundations only). Decisions: 5, 6, 16, 38, 61, 62, 63, 65, 80, 114, 116;
623-653 (P1-P31 below). Owns: see the frontmatter.

This is the first spec of the Codex series (P22). The others are NOT written yet (P25): they wait for the real-account run of this
slice's probe (M1). The cut and every decision already taken for them are in `docs/CODEX-ROADMAP.md`; the facts read so far are in
`docs/CODEX-FACTS.md`.

## Goal

Claunes ships a pinned OpenAI Codex binary next to the Claude one, and has the three small pieces every later Codex slice builds on:
an environment builder that isolates a Codex home and scrubs credentials, a JSON-RPC peer that talks to `codex app-server`, and a
fake Codex for tests. A probe script then proves, without a login, the facts the later specs rest on, and has a live mode that waldo
runs once on his ChatGPT Go login to learn whether Go can run Codex and generate pictures outside the ChatGPT app.

Nothing is visible in the app after this slice. Out of scope, by name: Codex accounts, the provider field on an account, login in
the app, sessions, the chat, approvals, models, MCP servers, skills, pictures in the chat, usage, the archive, links, and generated
TypeScript protocol types (the Sessions spec decides how types are kept).

## Verified against the code (2026-11-13, commit ef0ae7e)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The Claude binary is resolved by `resolveBundledBinary(resolve, platform, arch)`, which asks for `<package>/claude` and maps `app.asar` to `app.asar.unpacked`; only `darwin`/`arm64` is accepted | `src/main/platform/bundledBinary.ts:1-20`; `tests/bundledBinary.test.ts` | `src/main/codex/binary.ts` mirrors it and reuses `toUnpackedPath` |
| `asarUnpack` lists the native packages, one line each | `electron-builder.yml:12-15` | 65a adds one line for the Codex package |
| CI's bundle check runs the bundled `claude --version` from `app.asar.unpacked` and compares it to the SDK's expected version | `.github/workflows/ci.yml:44-58` | 65a adds the same check for `codex` |
| `tests/ciWorkflow.test.ts` asserts the bundle-check strings | `tests/ciWorkflow.test.ts:31-33` | 65a adds one assertion |
| `scripts/release.sh` verifies the signature right after electron-builder | `scripts/release.sh:21-23` | 65a adds the signed-binary check after that line |
| `buildSessionEnv` keeps an allow-list `KEPT` (not exported), sets `CLAUDE_CONFIG_DIR` and the two session markers, then `assertScrubbed` | `src/main/profiles/env.ts:57-71`, `:74-82` | 65a exports the list as `KEPT_ENV_NAMES` and builds the Codex env from the same list |
| `SCRUBBED_ENV_NAMES`, `SCRUBBED_ENV_PREFIXES`, `SESSION_MARKER_ENV`, `SESSION_MARKER_APP`, `appBundleOf` are exported | `src/main/profiles/env.ts:7-41` | reused by `src/main/codex/env.ts` |
| `resolveDeep(path, realpath)` resolves through the deepest existing ancestor; it is not exported | `src/main/platform/homeGuard.ts:27-43` | 65a exports it (one word) and uses it for the `~/.codex` refusal |
| `loginHomes()` returns `os.homedir()` and the passwd home | `src/main/platform/homeGuard.ts:14-25` | the `~/.codex` refusal checks every login home |
| Probe helpers: `checkScratchPath`, `checkFixtureRoot`, `refuseInSession`, `check`, `exitCode`, `scrub`, `timed`, `hashTree`, `diffTrees`, `describeShape`, `isObject`; `defaultWhere()` lists the real folders `.claude`, `.claunes`, `.clauth`, `.claude.json` | `scripts/probe-panel-common.ts:54-266` | `scripts/probe-codex-common.ts` imports them and adds `.codex` to `Where.real` |
| Probes are bundled with rolldown into `out/probe/*.mjs` and run with plain `node` from the repo root | header of `scripts/probe-usage-noprompt.ts:1-25` | same for `probe-codex.ts` |
| Every dependency is pinned to an exact version | `package.json:17-44`; `CLAUDE.md` | the Codex package is pinned by an exact npm alias |
| No file in the repo mentions Codex or OpenAI | `grep -rniE 'codex\|openai' src tests scripts docs DECISIONS.md` (2026-11-13: no hit) | everything here is new; no existing behaviour changes |

## Verified about Codex (2026-11-13)

Read, not assumed. "npm" = the registry and the packed tarballs (unpacked into an empty temp folder, never executed); "source" =
`openai/codex` at tag `rust-v0.169.0`; "observed 0.167" = run on 2026-11-13 against the binary inside ChatGPT.app
(`0.167.0-alpha.4.1`, NOT the pinned version) with scratch `HOME` and `CODEX_HOME`, no login. Details and sources: `docs/CODEX-FACTS.md`.

| Fact | Source | Consequence |
|---|---|---|
| `@openai/codex` latest stable is `0.169.0`, Apache-2.0. Its platform binaries are npm aliases: `"@openai/codex-darwin-arm64": "npm:@openai/codex@0.169.0-darwin-arm64"` | npm | P1, P26: 65a depends on exactly that alias; the JS launcher package `@openai/codex` itself is not needed |
| The darwin-arm64 tarball unpacks to 376,541,102 bytes in 43 files: `vendor/aarch64-apple-darwin/bin/codex` (280,704,736), `bin/codex-code-mode-host` (70,426,256), `codex-path/rg`, `codex-resources/voice/**` (libraries with their licence files), `codex-package.json` (`"version": "0.169.0"`, `"entrypoint": "bin/codex"`) | npm | P28: the whole package ships; the binary path is `<package>/vendor/aarch64-apple-darwin/bin/codex` |
| `codex app-server` speaks JSON-RPC over stdio, one JSON object per line, without a `"jsonrpc"` member. The client sends `initialize` (`clientInfo { name, title, version }`, `capabilities { experimentalApi }`), then the notification `initialized`. Before that every request fails with `Not initialized` | docs (`app-server.md`); observed 0.167 | B3, B4 |
| There are three message kinds from the server: responses (`id`, `result` or `error`), notifications (`method`, no `id`) and server requests (`method` and `id`, e.g. `item/commandExecution/requestApproval`) that the client must answer | source (`app-server-protocol/src/protocol/common.rs`); generated types | B3: the peer must answer server requests |
| `CODEX_HOME` must exist and be a directory; it holds config, auth, sessions and SQLite state. Default `~/.codex` | source (`utils/home-dir/src/lib.rs`) | B2: the builder never creates it; the caller does |
| Auth precedence: `CODEX_API_KEY`, then an in-memory token, then `CODEX_ACCESS_TOKEN`, then the stored login. `CODEX_SQLITE_HOME` moves the SQLite state out of `CODEX_HOME` | source (`login/src/auth/manager.rs`, `state/src/sqlite.rs`) | B2: every `CODEX_*` except `CODEX_HOME`, and every `OPENAI_*`, is refused |
| `-c key=value` after `app-server` is accepted; `config/read` returns keys `analytics`, `mcp_oauth_credentials_store` and others | observed 0.167 (`app-server -c analytics.enabled=false -c check_for_update_on_startup=false`) | B5; the probe checks the pinned version (D-5) |
| The login is stored in `CODEX_HOME/auth.json` by default (`cli_auth_credentials_store = "file"`). MCP OAuth tokens default to the keychain, keyed by server name and URL, NOT by `CODEX_HOME` | source (`config/defaults.toml`, `rmcp-client/src/oauth.rs`) | B5 forces both stores to `file`, so accounts cannot share tokens |
| Logged out: `account/read` gives `{ account: null, requiresOpenaiAuth: true }`; `model/list`, `collaborationMode/list` (`plan`, `default`), `skills/list` and `thread/start` all answer; `account/rateLimits/read` fails with code -32600 | observed 0.167 | the default probe mode can check all of these without a login |
| `thread/start` accepts `config: { mcp_servers: { ... } }` without an error, and writes no `config.toml` | observed 0.167 (a server whose command exits at once did not show in `mcpServerStatus/list`) | D-6 must use a real fixture server to prove the servers load |
| After `initialize` + one `thread/start` the scratch `CODEX_HOME` held: `.sandbox_migration`, `.tmp/plugins-clone-*` (a git clone: the app-server's own network fetch), `installation_id`, `goals_1.sqlite`, `logs_2.sqlite`, `memories_1.sqlite`, `queue_1.sqlite`, `state_5.sqlite`, `shell_snapshots/`, `skills/.system/**`, `thread-writer-locks/`, `tmp/`. No `auth.json`, no `config.toml`, no `sessions/`. The scratch `HOME` stayed empty | observed 0.167 | D-12, D-13 record the same for 0.169.0 |
| Closing stdin ends the app-server with exit code 0 | observed 0.167; source (`single_client_mode`) | B4: `stop()` ends stdin first |
| A ChatGPT login listens on 127.0.0.1:1455 (fallback 1457) and first asks whatever holds the port to cancel | source (`login/src/server.rs`) | the default probe mode never starts a login; live mode warns first |
| `codex --version` with `CODEX_HOME` set writes a `tmp` folder into it | observed 0.167 | every `--version` call in CI and scripts sets `CODEX_HOME` to a fresh temp folder |
| OpenAI's pricing page lists the Codex CLI for Plus and up; Free and Go are named for the desktop app only. The Help Centre pages could not be read | docs (`pricing.md`); not verified beyond that | M1 decides (P3) |

## Behaviour

### B1. The pinned package (65a)

1. `package.json` `dependencies` gets exactly `"@openai/codex-darwin-arm64": "npm:@openai/codex@0.169.0-darwin-arm64"`; `package-lock.json`
   is updated by `npm install`. No other OpenAI package is added.
2. `electron-builder.yml` `asarUnpack` gets the line `- node_modules/@openai/codex-darwin-arm64/**`.
3. `src/main/codex/binary.ts`:
   - `PINNED_CODEX_VERSION = '0.169.0'`.
   - `codexBinaryPackage(platform, arch)`: `'@openai/codex-darwin-arm64'` for `darwin`/`arm64`; otherwise throws
     `Unsupported platform: <platform>-<arch>. Claunes Agents runs on Apple Silicon Macs only.` (the text of `bundledBinaryPackage`).
   - `resolveCodexBinary(resolve, platform = process.platform, arch = process.arch)`: resolves `<package>/package.json`, takes its
     folder, appends `vendor/aarch64-apple-darwin/bin/codex`, and returns `toUnpackedPath(...)` of that.
   - `bundledCodexPath()`: `resolveCodexBinary((r) => require.resolve(r))` with `createRequire(__filename)`, as `bundledClaudePath()`.
4. CI (`.github/workflows/ci.yml`, step "Bundle check", after the Claude CLI lines):
   ```
   CODEX="$APP/Contents/Resources/app.asar.unpacked/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex"
   test -x "$CODEX"
   WANT_CODEX=$(node -p "require('./node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/codex-package.json').version")
   GOT_CODEX=$(CODEX_HOME=$(mktemp -d) "$CODEX" --version)
   echo "bundled Codex: $GOT_CODEX (pinned $WANT_CODEX)"
   case "$GOT_CODEX" in *"$WANT_CODEX"*) ;; *) echo "::error::bundled Codex '$GOT_CODEX' is not $WANT_CODEX"; exit 1 ;; esac
   ```
5. `scripts/release.sh`, directly after `codesign --verify --deep --strict --verbose=2 "$APP"`: the same six lines with
   `echo "bundled Codex ..."` kept and `exit 1` plus the message `signed Codex binary does not run or is not <version>` on failure. This is
   the only automatic proof that the Developer ID signed binary still starts under the hardened runtime.
6. `CLAUDE.md`, section "Safety rules": one new bullet, verbatim:
   `- The real ~/.codex belongs to the ChatGPT app (decision 624): no sessions, no login, no logout and no file read on it. Codex runs only on a home that buildCodexEnv() accepted, and tests and probes use a scratch CODEX_HOME. Verified Codex facts live in docs/CODEX-FACTS.md.`
7. `README.md`: a section `## Codex (slice 65, decisions 623-653)` of at most 12 lines: what is bundled, that nothing is visible yet,
   where the facts and the roadmap are, and the probe commands (65b appends those two lines).

### B2. The Codex environment (65a, `src/main/codex/env.ts`)

1. `src/main/profiles/env.ts`: `const KEPT` becomes `export const KEPT_ENV_NAMES` (same values, same order); its one use is renamed.
   `src/main/platform/homeGuard.ts`: `function resolveDeep` becomes `export function resolveDeep`. Nothing else changes in either file.
2. `buildCodexEnv(input: CodexEnvInput): Record<string, string>`:
   - copies only `KEPT_ENV_NAMES` from `input.base`;
   - `PATH` = `input.loginShellPath ?? input.base.PATH` (omitted when both are missing);
   - `CODEX_HOME` = `input.codexHome`;
   - `CLAUNES_AGENTS_SESSION=1` and `CLAUNES_AGENTS_APP` = `input.appBundlePath ?? appBundleOf(process.execPath)`;
   - calls `assertCodexHome(input.codexHome, input.homes ?? loginHomes())`, then returns `assertCodexScrubbed(env)`.
3. `assertCodexScrubbed(env)` throws `Refusing to start Codex with <KEY> in its environment` for the first key that
   - starts with `CODEX_` and is not exactly `CODEX_HOME`, or
   - starts with `OPENAI_`, or
   - is in `SCRUBBED_ENV_NAMES`, or starts with one of `SCRUBBED_ENV_PREFIXES` (so `CLAUDE_CONFIG_DIR` is refused here too), or
   - is `RUST_LOG`.
   It also throws `Refusing to start Codex without CODEX_HOME` when `CODEX_HOME` is missing or empty. It returns `env`.
4. `assertCodexHome(codexHome, homes, realpath = realpathSync.native)`: both sides go through `resolveDeep` and are lowercased. It throws
   `Refusing to run Codex on <codexHome>: <real folder> is not a Claunes Codex home` when `codexHome` is, is inside, or contains
   `<home>/.codex` or `<home>/.claude` for any `home` in `homes`, comparing whole path segments. It does not check that the folder exists.

### B3. The JSON-RPC peer (65a, `src/main/codex/rpc.ts`)

1. One message is one line of JSON. Outgoing: a request `{ "id": <n>, "method", "params" }` (ids are integers from 1, `params` omitted
   when `undefined`), a notification `{ "method", "params" }`, a response `{ "id", "result" }` or `{ "id", "error": { "code", "message" } }`.
   No `"jsonrpc"` member is ever written.
2. Incoming, per line:
   - not valid JSON, or not an object: ignored; `log('debug', 'codex', 'unreadable line', { length })`. The line itself is never logged.
   - has `id` and no `method`: settles the pending request of that id. `error` rejects with `RpcError` (`code`, `message`, `data`);
     an unknown id is ignored.
   - has `method` and `id`: a server request. With a handler set (`onRequest`), its resolved value is sent as `result`; a thrown error is
     sent as `error` with code `-32603` and the error's message. Without a handler: `error` code `-32601`, message `Method not found`.
   - has `method` and no `id`: a notification, handed to every `onNotification` handler in registration order; a throwing handler is
     logged (`warn`, method name only) and does not stop the others.
3. `request()` rejects with `RpcTimeoutError` (`message`: `Codex did not answer <method> within <ms> ms`) after `options.timeoutMs`,
   default `30_000`; the late response is then ignored. A timeout does not close the peer.
4. When the transport closes, every pending request rejects with `RpcClosedError` (`Codex stopped: <reason>`), `closed` resolves with the
   reason, and later `request()` calls reject the same way; `notify()` after close does nothing.
5. The peer never logs params, results or error data: they hold prompts, file content and tokens.
6. `codexHandshake(peer, { version, experimentalApi = false })` sends `initialize` with
   `clientInfo: { name: 'claunes_agents', title: 'Claunes Agents', version }` and `capabilities: { experimentalApi }`, then the
   notification `initialized` with no params, and returns the `initialize` result typed as `CodexInitializeResult`.

### B4. The process (65a, `src/main/codex/process.ts`)

1. `startCodexServer({ binary, env, cwd, args = codexServerArgs(), spawn = child_process.spawn })` spawns `binary` with `args`, `env`
   (the result of `buildCodexEnv`; it is passed through `assertCodexScrubbed` again here) and `cwd`, stdio all pipes.
2. stdout is split into lines by `createLineSplitter(onLine, maxBytes = 64 * 1024 * 1024)`: UTF-8, split on `\n`, a trailing `\r` removed,
   empty lines dropped. A line that would exceed `maxBytes` (pictures arrive inline as base64) closes the transport with the reason
   `line too long` and the process is stopped.
3. stderr is handed to `onStderr` listeners in chunks; nothing in this slice logs it.
4. The transport closes with the reason `exit <code>` or `signal <name>` when the process ends, `spawn failed: <message>` on a spawn error.
5. `stop()`: ends stdin; if the process is alive after `STOP_GRACE_MS = 3000` sends `SIGTERM`; after another `3000` ms `SIGKILL`; resolves
   when the process has ended. Calling it twice returns the same promise.
6. stdin write errors (a pipe that closed first) are swallowed and never become an unhandled error event.

### B5. Start arguments (65a, `src/main/codex/startArgs.ts`)

`codexServerArgs()` returns exactly, in this order:

```
app-server
-c analytics.enabled=false
-c feedback.enabled=false
-c check_for_update_on_startup=false
-c cli_auth_credentials_store="file"
-c mcp_oauth_credentials_store="file"
```

(each `-c` and its value are two array elements). `codexArgvExposure(args)` returns the arguments joined by a space; a test fails when it
holds anything but these literals. No account, path, server config or other secret is ever put on this command line (decision 80): later
slices send configuration over stdin in `thread/start`.

### B6. The fake Codex (65a, `tests/fakes/fakeCodex.ts`)

`createFakeCodex(options?)` returns a scripted app-server on an in-memory `RpcTransport`, for this slice's tests and every later one:

- `transport`: what `createRpcPeer` takes.
- `received`: every client message in order, as `{ kind: 'request' | 'notification' | 'response', id?, method?, params?, result?, error? }`.
- `on(method, handler)`: answers client requests of that method (`handler(params)` returns the result or throws an `RpcError`). Preset:
  `initialize` answers `{ userAgent: 'fake', codexHome: '<fake>', platformFamily: 'unix', platformOs: 'macos' }`. A request with no
  handler gets `error` `-32601`.
- `notify(method, params)`: a server notification.
- `ask(method, params)`: a server request; resolves with the client's `result`, rejects with its `error`.
- `raw(line)`: one literal line (for broken input).
- `end(reason)`: closes the transport.
- Until the client has sent `initialize` AND `initialized`, every other request answers `error` `-32600`, message `Not initialized`
  (the real server's rule), unless `options.skipHandshake` is true.

### B7. The probe (65b)

`scripts/probe-codex.ts`, bundled as the other probes:

```
node_modules/.bin/rolldown scripts/probe-codex.ts --platform node --format esm --file out/probe/codex.mjs
S=$(mktemp -d /tmp/claunes-codex-probe.XXXXXX)
node out/probe/codex.mjs "$S"                 # default mode: no login, run by the coder
node out/probe/codex.mjs --live "$S"          # live mode (M1): waldo, from a normal Terminal
```

It uses the real `src/main/codex/{binary,env,startArgs,rpc,process}.ts`, so it also proves those. Both modes:

- take the binary from `node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex` (repo root);
- refuse a scratch folder that `checkCodexScratch` (below) refuses, and build inside it `home/`, `codex-home/`, `work/`, `fx/`;
- run the app-server with `buildCodexEnv({ base: { ...kept basics, HOME: <scratch>/home }, codexHome: <scratch>/codex-home })`;
- print one line per check through `check(name, ok, detail, fatal)`: `PASS <id> <detail>` or `FAIL <id> <detail>`, every path through
  `scrub()`; exit code 1 when a fatal check failed;
- never read, hash or print `auth.json` (existence and size only), never print a token, an email address in full, or a prompt answer
  longer than 40 characters.

`scripts/probe-codex-common.ts`: `codexWhere()` = `defaultWhere()` with `<home>/.codex` (and its resolved form) added to `real`;
`checkCodexScratch(p)` = `checkFixtureRoot(p, codexWhere())`; `maskEmail('waldo@example.com')` = `w***@example.com` (no `@`: `***`).

`scripts/probe-codex-mcp-fixture.mjs`: a dependency-free MCP server over stdio (newline-delimited JSON-RPC 2.0). It answers `initialize`
(protocol version echoed from the request, `capabilities: { tools: {} }`, `serverInfo: { name: 'fx', version: '1' }`), ignores
`notifications/initialized`, answers `tools/list` with one tool `fx_echo` (input `{ text: string }`) and `tools/call` by echoing the
text. At start it writes `<argv[2]>/fx-started.json` with `{ "secretSha256": sha256(process.env.FX_SECRET ?? '') }`, so the probe can
prove the environment arrived without the value appearing anywhere.

**Default mode** (run by the coder; a login is never started, so port 1455 is never touched). Timeout per request 20 s.

| Id | Check | PASS when | Fatal |
|---|---|---|---|
| D-1 | `codex --version` (with `CODEX_HOME` = the scratch home) | output holds `0.169.0` | yes |
| D-2 | `initialize`, then `initialized` | the result's `codexHome`, resolved, equals the scratch `codex-home`, resolved | yes |
| D-3 | `account/read { refreshToken: false }` | `account === null` and `requiresOpenaiAuth === true` | yes |
| D-4 | `model/list { limit: 100 }` | it answers; prints per model `id`, `defaultReasoningEffort`, the supported efforts, `isDefault`, `inputModalities` | no |
| D-5 | `config/read { includeLayers: false }` (the settings are under `config` in the result) | `analytics.enabled === false`, `feedback.enabled === false`, `check_for_update_on_startup === false`, `cli_auth_credentials_store === 'file'`, `mcp_oauth_credentials_store === 'file'`; prints each actual value | yes |
| D-6 | `thread/start { cwd: work, sandbox: 'read-only', approvalPolicy: 'on-request', config: { mcp_servers: { fx: { command: process.execPath, args: [fixture, fx], env: { FX_SECRET: <random 32 hex> } } } } }`, then poll `mcpServerStatus/list {}` every 500 ms for at most 20 s | a server `fx` with a tool `fx_echo` is listed; `fx-started.json` holds the sha256 of the secret; `codex-home/config.toml` does not exist or holds neither `fx_echo`, `FX_SECRET` nor the secret; the secret is not in `ps -o args= -p <app-server pid>` (the probe prints only PASS or FAIL, never that output) | yes |
| D-7 | `skills/extraRoots/set { extraRoots: [fx/skills] }` with `fx/skills/fx-skill/SKILL.md` (frontmatter `name: fx-skill`, `description: probe`) and `fx/skills/fx-claude/SKILL.md` (the same plus `allowed-tools: Read, Grep`), then `skills/list { cwds: [work] }` | `fx-skill` is listed; prints whether `fx-claude` is listed or reported as an error | no |
| D-8 | a second `thread/start` with `developerInstructions: 'probe'` and `config: { project_doc_fallback_filenames: ['CLAUDE.md'] }`, `work/` holding a `CLAUDE.md` and no `AGENTS.md` | no error; prints whether `instructionSources` names the `CLAUDE.md` | no |
| D-9 | a second app-server with `experimentalApi: true`: `collaborationMode/list {}` | prints the modes; PASS when one has `mode: 'plan'` | no |
| D-10 | same server: `thread/start` with `dynamicTools: [{ type: 'function', name: 'fx_dynamic', description: 'probe', inputSchema: { type: 'object', properties: {} } }]` | prints accepted or the error code and message | no |
| D-11 | after D-6 and D-8 (threads, no turn): `thread/list {}` and the files under `codex-home/sessions` | prints both counts | no |
| D-12 | file names (not content) written under `codex-home`, top two levels, `.tmp/` collapsed to one line; `diffTrees` of the scratch `home/` before and after | `home/` is unchanged; no `auth.json` exists | yes |
| D-13 | whether `codex-home/.tmp/plugins-clone-*` appeared (the app-server's own fetch) | prints yes or no | no |
| D-14 | `stop()` | the process ends with `exit 0` within 5 s, without a signal | yes |
| D-15 | `codex app-server generate-ts --out <scratch>/schema` and `--experimental` if the flag exists | prints the file count and, for each method in the list below, `present` or `missing` (searched in `ClientRequest.ts`, `ServerRequest.ts`, `ServerNotification.ts`) | no |

D-15's list: `thread/start`, `thread/resume`, `thread/fork`, `thread/read`, `thread/list`, `thread/turns/list`, `thread/items/list`,
`thread/name/set`, `turn/start`, `turn/steer`, `turn/interrupt`, `model/list`, `skills/list`, `skills/extraRoots/set`,
`mcpServerStatus/list`, `config/mcpServer/reload`, `account/read`, `account/login/start`, `account/login/cancel`, `account/logout`,
`account/rateLimits/read`, `item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, `item/permissions/requestApproval`,
`item/tool/requestUserInput`, `item/tool/call`, `mcpServer/elicitation/request`, `account/login/completed`, `account/updated`,
`account/rateLimits/updated`, `thread/name/updated`, `thread/tokenUsage/updated`, `thread/status/changed`, `turn/started`,
`turn/completed`, `turn/plan/updated`, `item/started`, `item/completed`, `item/agentMessage/delta`, `item/reasoning/summaryTextDelta`,
`item/commandExecution/outputDelta`, `item/plan/delta`, `serverRequest/resolved`, `mcpServer/startupStatus/updated`, `error`.

The coder runs default mode until every fatal check passes, then writes the output into `docs/CODEX-FACTS.md` under
`## Probe results, default mode (0.169.0, <date>)`: one line per check, with the printed detail. A fatal FAIL that is a fact about Codex
(not a bug in the probe) stops 65b with the question in its report; the coder does not work around it.

**Live mode** (M1: waldo, once, from a normal Terminal). It calls `refuseInSession()` first. It prints, before anything else:

```
This signs a scratch Codex home in to your ChatGPT account, runs three short turns (one of them a picture) and signs out again.
Close any sign-in window of the ChatGPT app first: Codex logins share port 1455 and cancel each other.
Press Enter to continue, Ctrl+C to stop.
```

Timeouts: login 5 minutes, a text turn 120 s, the picture turn 300 s. Checks, none fatal except L-1 (a failed check prints the error
`code` and `message`, which is the answer we need):

| Id | Check | Prints |
|---|---|---|
| L-1 | `account/login/start { type: 'chatgpt' }`; prints the `authUrl` and opens it with `/usr/bin/open`; waits for `account/login/completed` | `success`; on failure the `error` text. Fatal |
| L-2 | `account/read { refreshToken: false }` | `account.type`, `planType`, the email through `maskEmail`, whether `workspaceName` is set |
| L-3 | `account/rateLimits/read` | for `primary` and `secondary`: `usedPercent`, `windowDurationMins`, `resetsAt`; `credits` (`hasCredits`, `unlimited`); the keys of `rateLimitsByLimitId`; `rateLimitReachedType` |
| L-4 | `model/list { limit: 100 }` | as D-4 (which models the plan offers) |
| L-5 | thread A: `thread/start { cwd: work, sandbox: 'read-only', approvalPolicy: 'on-request' }`, `turn/start` with `Reply with the single word OK.` | the turn's final `status`; the count per notification method; whether `item/agentMessage/delta` arrived; the final agent text (40 characters at most); the `tokenUsage` numbers and `modelContextWindow`; whether `thread/name/updated` arrived within 30 s after `turn/completed` and the name's length |
| L-6 | thread A: `turn/start` with `Create a file named probe.txt that contains the word probe, in the current folder.` | each server request: its method, the names of its params and `availableDecisions`; the probe answers `{ decision: 'accept' }` to `item/fileChange/requestApproval` and `item/commandExecution/requestApproval` and declines anything else; whether `serverRequest/resolved` followed; whether `work/probe.txt` exists |
| L-7 | thread B: `turn/start` with `Generate a small picture of a red circle on a white background.` | whether an `imageGeneration` item completed; its `status`; the length of `result`; `savedPath` scrubbed; the file's size and whether it starts with the PNG signature; on refusal the error |
| L-8 | `thread/read { threadId: A, includeTurns: true }` and `thread/turns/list { threadId: A }` | turn and item counts of each; the rollout file's path below `codex-home` and a count per line `type` of that file |
| L-9 | `account/rateLimits/read` again | the change of each `usedPercent` against L-3 |
| L-10 | `account/logout`, then `account/read` | `account === null`; whether `codex-home/auth.json` still exists |

It writes the same lines to `<scratch>/probe-codex-live.txt` and ends with `Paste the lines above into the Claunes session, or send the file.`
If the run stops before L-10, it still tries `account/logout` once in a `finally` block.

## Interfaces

```ts
// src/main/codex/binary.ts
export const PINNED_CODEX_VERSION = '0.169.0'
export function codexBinaryPackage(platform: string, arch: string): string
export function resolveCodexBinary(resolve: (request: string) => string, platform?: string, arch?: string): string
export function bundledCodexPath(): string

// src/main/codex/env.ts
export interface CodexEnvInput {
  /** Usually process.env. Only KEPT_ENV_NAMES and PATH are taken from it. */
  base: NodeJS.ProcessEnv
  /** An existing folder that is not, inside or around ~/.codex or ~/.claude. */
  codexHome: string
  loginShellPath?: string
  appBundlePath?: string
  /** Login homes to protect; defaults to loginHomes(). Tests pass a temp folder. */
  homes?: string[]
}
export function buildCodexEnv(input: CodexEnvInput): Record<string, string>
export function assertCodexScrubbed(env: Record<string, string>): Record<string, string>
export function assertCodexHome(codexHome: string, homes: string[], realpath?: (path: string) => string): void

// src/main/codex/startArgs.ts
export function codexServerArgs(): string[]
export function codexArgvExposure(args: readonly string[]): string

// src/main/codex/rpc.ts
export interface RpcTransport {
  write(line: string): void
  onLine(listener: (line: string) => void): void
  onClose(listener: (reason: string) => void): void
  close(): void
}
export class RpcError extends Error { readonly code: number; readonly data: unknown }
export class RpcTimeoutError extends Error {}
export class RpcClosedError extends Error {}
export interface RpcPeer {
  request<T = unknown>(method: string, params?: unknown, options?: { timeoutMs?: number }): Promise<T>
  notify(method: string, params?: unknown): void
  onNotification(handler: (method: string, params: unknown) => void): void
  /** One handler; a second call replaces the first. */
  onRequest(handler: (method: string, params: unknown) => Promise<unknown>): void
  close(): void
  readonly closed: Promise<string>
}
export function createRpcPeer(transport: RpcTransport, options?: { defaultTimeoutMs?: number }): RpcPeer
export interface CodexInitializeResult { userAgent: string; codexHome: string; platformFamily?: string; platformOs?: string }
export function codexHandshake(peer: RpcPeer, client: { version: string; experimentalApi?: boolean }): Promise<CodexInitializeResult>

// src/main/codex/process.ts
export const STOP_GRACE_MS = 3000
export function createLineSplitter(onLine: (line: string) => void, maxBytes?: number): { push(chunk: Buffer | string): void; overflowed(): boolean }
export interface CodexServer {
  transport: RpcTransport
  pid: number | undefined
  onStderr(listener: (text: string) => void): void
  stop(): Promise<void>
}
export function startCodexServer(input: { binary: string; env: Record<string, string>; cwd: string; args?: string[]; spawn?: typeof import('node:child_process').spawn }): CodexServer

// tests/fakes/fakeCodex.ts
export interface FakeCodexMessage { kind: 'request' | 'notification' | 'response'; id?: number; method?: string; params?: unknown; result?: unknown; error?: { code: number; message: string } }
export interface FakeCodex {
  transport: RpcTransport
  received: FakeCodexMessage[]
  on(method: string, handler: (params: unknown) => unknown): void
  notify(method: string, params?: unknown): void
  ask(method: string, params?: unknown): Promise<unknown>
  raw(line: string): void
  end(reason?: string): void
}
export function createFakeCodex(options?: { skipHandshake?: boolean }): FakeCodex
```

## Decisions

Already numbered and followed: 5 (one process per session), 6 (a pinned bundled binary), 16 (subscription only, credentials scrubbed),
38 (a personal tool on a subscription login; OpenAI: app-server login is for local and open-source apps, never commercial or hosted),
61 (no account names in the code), 62 and 63 (Claunes writes nothing into an account's home), 65 (the vendor's own home is never a
target), 80 (no secret in process arguments), 114 (the real login is waldo's, never a session's), 116 (the vendor CLI's own network
traffic is not the app's).

Chosen by waldo on 2026-11-13 in this spec session; P<n> is decision 622 + n. P1-P24 shape the whole Codex series and are recorded here so the later specs can cite
them; P25-P31 are about this slice.

| P | Topic | waldo's answer |
|---|---|---|
| P1 | Which Codex binary | Pinned inside Claunes, like the Claude binary. Not the one inside ChatGPT.app. |
| P2 | `~/.codex` | Never touched: no sessions, login, logout or reads. Every Codex account gets its own home `~/.claunes/accounts/<id>/codex` and its own login. |
| P3 | ChatGPT Go | Check on the real Go account first; nothing after this slice is released before that. If Go cannot do it, waldo upgrades to Plus. |
| P4 | Where a Codex account lives | The same Accounts list, with a provider per account; profiles attach to a Codex account as to a Claude one. |
| P5 | Extras in the first series | All four: usage meter, archive, plain chat on a Codex account, session links and nested sessions. |
| P6 | Setup handed to a Codex session | The profile's and the account's MCP servers; `CLAUDE.md` as instructions (project file when there is no `AGENTS.md`, plus the shared `~/.claude/CLAUDE.md`); the skills of `~/.claude/skills`. |
| P7 | Default mode of a Codex session | Edit in the folder, ask for the rest (sandbox `workspace-write`, approvals on request, no network without asking). |
| P8 | Generated pictures | Inline in the chat with Reveal in Finder and Save as; the file stays in the account's `generated_images` and is archived with the session; nothing is written into the project. |
| P9 | Processes | One app-server per session (decision 5), not one per account. |
| P10 | Login | Browser login, one Codex login at a time, with a warning that a sign-in running in the ChatGPT app would be cancelled. No device code. |
| P11 | Modes in the picker | The default of P7, plus "Ask before every change" (read-only sandbox) and "Plan" (only if a probe confirms it). No network mode, no never-ask mode, never full access. |
| P12 | Reasoning effort | Inside the model picker, as a second choice per model; the profile's default model stores both. |
| P13 | `/` in a Codex session | The same popover, listing the skills Codex reports; a pick is sent as an explicit skill invocation. No built-in commands. |
| P14 | Right panel, Overview | Context (one bar), Connectors and Environment. No Tasks section. Files, Terminal and Usage as for Claude. |
| P15 | Titles | The first message until Codex sends its own thread name; a manual rename wins. No extra model call. |
| P16 | Reading old Codex conversations | Through the pinned Codex binary (a short process); the raw history files are copied byte-exact into the archive as a backup. |
| P17 | Continue on another account | Not offered on Codex sessions, and Codex accounts are never a target for a Claude session. Out of usage still shows in Needs me. |
| P18 | Links across providers | Allowed both ways, with the existing info notice naming the provider; masking as decision 370. |
| P19 | Plain chat on Codex | Web search and pictures; read-only in the shared chat folder, no edits, no commands; the account's MCP servers ask on each use. |
| P20 | Codex telemetry | Always off (analytics, feedback upload, update check), whatever the profile says; the profile's Telemetry switch stays Claude-only. |
| P21 | Who writes the probe | A first small slice released alone (this one), through the normal coder and reviewer. |
| P22 | Cut of the series | Seven specs by feature: Foundation, Sessions, Setup, Pictures and chat, Usage and panel, History and archive, Links and nested. (The Foundation is written in two halves: this slice, and accounts and login after M1; see `docs/CODEX-ROADMAP.md`.) |
| P23 | Provider in the UI | Add account asks `Claude` or `Codex (ChatGPT)` (Claude preselected); Codex accounts, profiles and sessions carry a muted text tag `Codex`; Claude rows are unchanged; no logos. |
| P24 | Moving a profile between providers | Allowed; its default model and default mode are reset to the new provider's defaults with a one-line note; everything else stays. |
| P25 | When the other Codex specs are written | After M1. Now: this spec, `docs/CODEX-FACTS.md` and `docs/CODEX-ROADMAP.md`. |
| P26 | Pinned version | `@openai/codex` 0.169.0, fixed in this spec. A bump reruns the probe. |
| P27 | Where Codex facts live | A new `docs/CODEX-FACTS.md`; `docs/SDK-FACTS.md` stays about Claude. |
| P28 | What is bundled | The whole darwin-arm64 package, unchanged (376 MB unpacked); the app grows to about 1 GB. |
| P29 | Live probe steps | One text turn, one picture, one command or file change with an approval. No plan-mode turn. |
| P30 | Parts | Two, in order: 65a (package, env, RPC, process, fake), 65b (probe and facts). |
| P31 | Details proposed by the spec session, accepted with the release | The client name `claunes_agents` / `Claunes Agents`; the five `-c` settings of B5; the refusal texts of B2; the 30 s request timeout, the 64 MiB line limit and the 3 s + 3 s stop of B3 and B4; `RUST_LOG` refused; the probe's timeouts and its three prompts; the live probe signs out at its end; 65b lands on the default mode alone and M1 follows the landing (it blocks the later Codex specs, not this slice). |

## Tests (Red first)

65a. Every test uses temp folders and the fake; none spawns the real binary.

- `tests/codexBinary.test.ts`: `codexBinaryPackage('darwin','arm64')` is `@openai/codex-darwin-arm64`.
- `tests/codexBinary.test.ts`: `codexBinaryPackage('darwin','x64')` and `('linux','arm64')` throw `/Unsupported platform/`.
- `tests/codexBinary.test.ts`: `resolveCodexBinary` with a resolver returning `/A.app/Contents/Resources/app.asar/node_modules/@openai/codex-darwin-arm64/package.json` returns `/A.app/Contents/Resources/app.asar.unpacked/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex`, and the resolver was asked for `@openai/codex-darwin-arm64/package.json`.
- `tests/codexBinary.test.ts`: `package.json` holds the dependency string of B1.1 exactly, and `PINNED_CODEX_VERSION` equals the `version` of `node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/codex-package.json`.
- `tests/codexBinary.test.ts`: `electron-builder.yml` holds the `asarUnpack` line of B1.2.
- `tests/codexEnv.test.ts`: with a base holding `HOME`, `PATH`, `LANG`, `FOO`, `OPENAI_API_KEY`, `CODEX_API_KEY`, `ANTHROPIC_API_KEY`, `CLAUDE_CONFIG_DIR` and a temp `codexHome`, the result has `HOME`, `PATH`, `LANG`, `CODEX_HOME`, the two markers, and none of the others.
- `tests/codexEnv.test.ts`: `loginShellPath` wins over `base.PATH`.
- `tests/codexEnv.test.ts`: `assertCodexScrubbed` throws, naming the key, for each of `CODEX_API_KEY`, `CODEX_ACCESS_TOKEN`, `CODEX_SQLITE_HOME`, `CODEX_MANAGED_BY_NPM`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `ANTHROPIC_API_KEY`, `CLAUDE_CONFIG_DIR`, `CLAUDECODE`, `RUST_LOG`.
- `tests/codexEnv.test.ts`: `assertCodexScrubbed` throws `Refusing to start Codex without CODEX_HOME` for a missing and for an empty value, and accepts `{ CODEX_HOME, HOME, PATH, CLAUNES_AGENTS_SESSION, CLAUNES_AGENTS_APP }`.
- `tests/codexEnv.test.ts`: with `homes = [<tmp>/h]`, `assertCodexHome` throws for `<tmp>/h/.codex`, `<tmp>/h/.codex/x`, `<tmp>/h`, `<tmp>/h/.CODEX` and `<tmp>/h/.claude/y`, and accepts `<tmp>/h/.claunes/accounts/a/codex` and `<tmp>/h/.codex2`.
- `tests/codexEnv.test.ts`: a symlink `<tmp>/link` to `<tmp>/h/.codex` is refused.
- `tests/codexEnv.test.ts`: `buildCodexEnv` throws for `codexHome = <tmp>/h/.codex` and sets no env.
- `tests/env.test.ts` (existing, unchanged): still green after the `KEPT_ENV_NAMES` rename.
- `tests/codexStartArgs.test.ts`: `codexServerArgs()` deep-equals the eleven elements of B5, and `codexArgvExposure` of it equals the literal joined string.
- `tests/codexRpc.test.ts`: `request('a', { x: 1 })` writes `{"id":1,"method":"a","params":{"x":1}}`, with no `jsonrpc` key; a second request has id 2; `params` undefined omits the key.
- `tests/codexRpc.test.ts`: a response line `{"id":1,"result":{"ok":true}}` resolves the request with `{ ok: true }`.
- `tests/codexRpc.test.ts`: `{"id":1,"error":{"code":-32600,"message":"m","data":{"r":1}}}` rejects with `RpcError` carrying all three.
- `tests/codexRpc.test.ts`: a response for an unknown id, a line `not json`, and a line `[1]` are ignored and nothing throws.
- `tests/codexRpc.test.ts`: a notification reaches two handlers in order; the first throwing does not stop the second.
- `tests/codexRpc.test.ts`: a server request with a handler is answered `{"id":7,"result":...}`; a throwing handler answers `error` `-32603`; no handler answers `-32601` `Method not found`.
- `tests/codexRpc.test.ts`: with fake timers, a request with `timeoutMs: 50` rejects with `RpcTimeoutError` (message `Codex did not answer a within 50 ms`), a later response is ignored, and the next request still works.
- `tests/codexRpc.test.ts`: closing the transport with `exit 1` rejects pending requests with `RpcClosedError` (`Codex stopped: exit 1`), resolves `closed` with `exit 1`, and a later `request` rejects the same way.
- `tests/codexRpc.test.ts`: `codexHandshake(peer, { version: '1.2.3' })` against the fake sends `initialize` with the client info of B3.6 and `capabilities.experimentalApi === false`, then the notification `initialized`, in that order.
- `tests/codexProcess.test.ts`: `createLineSplitter` yields `a`, `b` for chunks `a\nb`, `\n`; handles a multi-byte character split over two chunks; drops empty lines; strips one `\r`.
- `tests/codexProcess.test.ts`: with `maxBytes = 8`, pushing 9 bytes without a newline sets `overflowed()` and yields nothing.
- `tests/codexProcess.test.ts`: `startCodexServer` with a fake `spawn` passes the args of B5, the env and the cwd, and throws before spawning when the env holds `OPENAI_API_KEY`.
- `tests/codexProcess.test.ts`: with fake timers and a fake child that ignores stdin end, `stop()` calls `stdin.end()`, then `kill('SIGTERM')` after 3000 ms, then `kill('SIGKILL')` after 6000 ms, and resolves on the child's `exit`; a second `stop()` returns the same promise.
- `tests/codexProcess.test.ts`: the fake child exiting with code 0 closes the transport with `exit 0`; a `spawn` error closes it with `spawn failed: <message>`.
- `tests/codexFake.test.ts`: before `initialize` and `initialized`, a request to the fake answers `-32600` `Not initialized`; after both, `on('x', ...)` answers; an unknown method answers `-32601`.
- `tests/codexFake.test.ts`: `ask('item/commandExecution/requestApproval', p)` resolves with what the peer's `onRequest` handler returned, and `received` holds the response.
- `tests/ciWorkflow.test.ts`: the `ci` text holds `codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex` and `CODEX_HOME=$(mktemp -d)`; the release script text holds the same two strings.

**Mutation (65a)**: in `assertCodexScrubbed`, change the `CODEX_` rule so it no longer throws for `CODEX_ACCESS_TOKEN` (for example by
exempting every key that starts with `CODEX_A`). The test "`assertCodexScrubbed` throws, naming the key, for each of ..." must fail.

65b.

- `tests/probeCodexCommon.test.ts`: `checkCodexScratch` with a `Where` whose `real` holds `<tmp>/h/.codex` refuses `<tmp>/h/.codex/x` and a scratch folder that contains it, and accepts an empty folder strictly inside the scratch root.
- `tests/probeCodexCommon.test.ts`: `codexWhere().real` holds `join(homedir(), '.codex')`.
- `tests/probeCodexCommon.test.ts`: `maskEmail('waldo@example.com')` is `w***@example.com`; `maskEmail('x')` is `***`.
- `tests/probeCodexCommon.test.ts`: the fixture server, spawned with `node` and a temp folder, answers `initialize`, `tools/list` (one tool `fx_echo`) and `tools/call`, and writes `fx-started.json` whose `secretSha256` is the sha256 of the `FX_SECRET` it was given.

**Mutation (65b)**: remove `.codex` from `codexWhere()`. The test "`codexWhere().real` holds ..." must fail.

## Smoke

65a (no window change; the smoke proves the bundle):

```
scripts/build-app-copy.sh --adhoc
APP=$(ls -d builds/*/mac-arm64/Claunes\ Agents.app | tail -1)
CODEX="$APP/Contents/Resources/app.asar.unpacked/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex"
CODEX_HOME=$(mktemp -d) "$CODEX" --version                       # must print codex-cli 0.169.0
du -sh "$APP"                                                    # record the size in the report
CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 SMOKE_APP="$APP" scripts/smoke.sh 9333   # the app still starts; TEST COPY banner and Fake SDK badge
```

65b: the default mode of B7 on a fresh `mktemp -d /tmp/claunes-codex-probe.XXXXXX`; every fatal check PASS; the scratch `home/` unchanged.
The coder never runs `--live`, never passes a folder outside the temp dir, and never points anything at `~/.codex`, `~/.claude`,
`~/.claunes` or `~/.clauth`.

### Manual steps for waldo

- **M1 (after 65b landed; blocks the later Codex specs, P3):** from a normal Terminal in the repo:
  `node_modules/.bin/rolldown scripts/probe-codex.ts --platform node --format esm --file out/probe/codex.mjs`, then
  `S=$(mktemp -d /tmp/claunes-codex-probe.XXXXXX) && node out/probe/codex.mjs --live "$S"`. Paste the output into a Claunes session; it
  is recorded in `docs/CODEX-FACTS.md` under `## Probe results, live mode` and the next spec session starts from it.
- **M2 (at the next release):** the release workflow now fails if the signed Codex binary does not start (B1.5). If it fails, the
  entitlements need a look before any Codex slice ships; that comes back as a fix, not as part of this slice.

## Files

65a owns `src/main/codex/{binary,env,startArgs,rpc,process}.ts`, `tests/fakes/fakeCodex.ts` and the six test files. Its edits, one
concern each: `package.json` and `package-lock.json` (the dependency), `electron-builder.yml` (one `asarUnpack` line),
`.github/workflows/ci.yml` (six lines in "Bundle check"), `scripts/release.sh` (the same check after `codesign --verify`),
`tests/ciWorkflow.test.ts` (one test), `src/main/profiles/env.ts` (export and rename `KEPT`), `src/main/platform/homeGuard.ts` (export
`resolveDeep`), `CLAUDE.md` (one bullet), `README.md` (one section).

65b owns `scripts/probe-codex.ts`, `scripts/probe-codex-common.ts`, `scripts/probe-codex-mcp-fixture.mjs`,
`tests/probeCodexCommon.test.ts`. Its edits: `docs/CODEX-FACTS.md` (append the default-mode results), `README.md` (two command lines in
the Codex section).

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass; the smoke of the part passed; `README.md` and the part's `STATUS.md` row are
updated; `claunes-reviewer` returned LAND; then the part lands on main. 65b's report repeats M1 word for word, so waldo can run it.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs SDK, CLI or Electron behaviour that `docs/SDK-FACTS.md` or `docs/CODEX-FACTS.md` does not record; what is only read or only seen on 0.167 is a probe check of 65b, and 65a's code depends on none of it beyond the line protocol.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, `~/.codex`, a real account, `/Applications` or the running app.
