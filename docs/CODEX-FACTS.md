# Verified facts: OpenAI Codex (pinned 0.169.0)

The Codex counterpart of `docs/SDK-FACTS.md` (decision of slice 65, P27). Never build on memory of Codex: build on a line here, or
add a probe check first. Codex ships several releases a day, so every fact is tied to a version and a way of knowing:

- **[source]** read in `openai/codex` at tag `rust-v0.169.0` (the file is named).
- **[docs]** read in OpenAI's Codex docs (`learn.chatgpt.com/docs/<page>.md`, where `developers.openai.com/codex/*` now redirects).
- **[npm]** read from the npm registry or a packed tarball (unpacked into an empty temp folder, never executed).
- **[observed 0.167]** run on 2026-11-13 against the binary inside ChatGPT.app (`0.167.0-alpha.4.1`), scratch `HOME` and `CODEX_HOME`,
  no login. This is NOT the pinned version: slice 65b's probe repeats each of these on 0.169.0.
- **[inferred]** concluded from source, not stated by OpenAI and not run. Treat as a hypothesis until a probe line replaces it.
- **[not verified]** could not be read or run.

All of it was gathered on 2026-11-13. When the pin changes, rerun `scripts/probe-codex.ts` (default mode) and re-read what a slice relies on.

## Package and binary

- [npm] `@openai/codex` latest stable `0.169.0` (published 2026-11-13), licence Apache-2.0. `@openai/codex-sdk` has the same version and
  wraps `codex exec`; Dozer does not use it.
- [npm] The launcher package holds only `bin/codex.js`. The binaries are npm aliases of the same package at platform versions:
  `"@openai/codex-darwin-arm64": "npm:@openai/codex@0.169.0-darwin-arm64"` (also darwin-x64, linux, win32).
- [npm] `0.169.0-darwin-arm64` unpacks to 376,541,102 bytes, 43 files, under `vendor/aarch64-apple-darwin/`: `bin/codex` (280,704,736),
  `bin/codex-code-mode-host` (70,426,256), `codex-path/rg`, `codex-resources/voice/**` (GStreamer and friends, with `NOTICE.md` and
  `licenses/`), `codex-package.json` (`version`, `entrypoint: "bin/codex"`, `resourcesDir`, `pathDir`).
- [npm] `0.169.0-darwin-x64` (2026-11-17, `npm pack`) has the same layout under `vendor/x86_64-apple-darwin/` (`bin`, `codex-path`, `codex-resources`,
  `codex-package.json`). The root `package.json` pins both aliases as `optionalDependencies` (decision 1404); `codexBinaryPackage` picks one by `process.arch`.
- [npm] The launcher runs the binary with `CODEX_MANAGED_PACKAGE_ROOT` and one `CODEX_MANAGED_BY_<manager>=1`; it does not change `PATH`.
  Dozer starts the binary directly and sets neither.
- [observed 0.167] ChatGPT.app carries its own copy at `/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex`. Dozer never
  runs it for sessions (P1).
- [observed 0.167] `codex --version` prints `codex-cli <version>` and creates `tmp/` in `CODEX_HOME`.

## Which interface

- [docs] `app-server.md`: "Codex app-server is the interface Codex uses to power rich clients ... authentication, conversation history,
  approvals, and streamed agent events." For CI the docs point to the SDK instead.
- [source] `sdk/typescript/src/exec.ts`: the TypeScript SDK runs `codex exec --experimental-json`, turns `config` into `--config key=value`
  arguments (argv), and has no approval callback. Not usable under decision 80, and it cannot ask the user anything.
- [docs] `codex mcp-server` was removed (2026-09-05).

## The app-server protocol

- [docs][observed 0.167] JSON-RPC over stdio, one JSON object per line, no `"jsonrpc"` member. Other transports (`ws://`, `unix://`) exist;
  `ws` is "experimental and unsupported".
- [docs][observed 0.167] Handshake: request `initialize { clientInfo: { name, title, version }, capabilities: { experimentalApi } }`, result
  `{ userAgent, codexHome, platformFamily, platformOs }`; then the notification `initialized`. Earlier requests fail with `Not initialized`.
  `clientInfo.name` is what OpenAI's compliance logs identify the client by.
- [docs] `codex app-server generate-ts --out <dir>` and `generate-json-schema --out <dir>` write the protocol types of that exact version
  (on 0.167: 97 files at the top level, 678 under `v2/`). Fields marked experimental need `capabilities.experimentalApi: true`.
- [observed 0.178] The pin of these types is `docs/codex-protocol/` (`VERSION`, `files.sha256` of all generated files, `scope.json` and the files in scope: what the method names in `src/main/codex/**`, `src/main/sessions/codex/**` and `src/main/archive/codexReplay.ts` reach, decision 2615 as amended on 2026-12-23; `thread/backgroundTerminals/*` is experimental, so not generated and not covered); `node scripts/codex-protocol.mjs check` (CI `bump-codex-protocol` on a Codex bump) compares it with the current binary, `pin` rewrites it.
- [source] `app-server-protocol/src/protocol/common.rs`. Client requests used by the planned slices: `thread/start`, `thread/resume`,
  `thread/fork`, `thread/read`, `thread/list`, `thread/turns/list`, `thread/items/list`, `thread/name/set`, `thread/archive`,
  `turn/start`, `turn/steer`, `turn/interrupt`, `model/list`, `skills/list`, `skills/extraRoots/set`, `mcpServerStatus/list`,
  `config/mcpServer/reload`, `mcpServer/oauth/login`, `config/read`, `account/read`, `account/login/start`, `account/login/cancel`,
  `account/logout`, `account/rateLimits/read`, `account/usage/read`. `thread/delete` deletes for good: Dozer never calls it.
- [source] Server requests (the client must answer): `item/commandExecution/requestApproval`, `item/fileChange/requestApproval`,
  `item/permissions/requestApproval`, `item/tool/requestUserInput`, `item/tool/call` (dynamic tools), `mcpServer/elicitation/request`,
  `account/chatgptAuthTokens/refresh`, `attestation/generate`.
- [source] Notifications: `thread/started`, `thread/status/changed`, `thread/name/updated`, `thread/tokenUsage/updated`, `thread/closed`,
  `turn/started`, `turn/completed`, `turn/diff/updated`, `turn/plan/updated`, `item/started`, `item/completed`, `item/agentMessage/delta`,
  `item/plan/delta`, `item/reasoning/summaryTextDelta`, `item/reasoning/textDelta`, `item/commandExecution/outputDelta`,
  `item/fileChange/patchUpdated`, `item/mcpToolCall/progress`, `serverRequest/resolved`, `mcpServer/startupStatus/updated`,
  `account/updated`, `account/rateLimits/updated`, `account/login/completed`, `error`, `warning`, `configWarning`.
- [observed 0.167, generated types] `thread/start` params: `model`, `cwd`, `approvalPolicy`, `sandbox`, `config` (a map merged like `-c`),
  `baseInstructions`, `developerInstructions`, `ephemeral`. Its result: `thread`, `model`, `cwd`, `instructionSources`, `approvalPolicy`,
  `sandbox`, `reasoningEffort`.
- [observed 0.167, generated types] `turn/start` params: `threadId`, `input: UserInput[]`, and per-turn overrides that stick for later
  turns: `cwd`, `approvalPolicy`, `sandboxPolicy`, `model`, `effort`, `summary`. `UserInput` is `{ type: 'text', text, text_elements }`,
  `{ type: 'image', url }`, `{ type: 'localImage', path }`, `{ type: 'skill', name, path }`, `{ type: 'mention', name, path }` (and audio).
  There is no document or PDF input.
- [generated types] Thread items: `userMessage`, `agentMessage`, `plan`, `reasoning`, `commandExecution`, `fileChange`, `mcpToolCall`,
  `dynamicToolCall`, `collabAgentToolCall`, `subAgentActivity`, `webSearch`, `imageView`, `imageGeneration`, `contextCompaction`,
  `enteredReviewMode`, `exitedReviewMode`, `functionCallOutput`, `hookPrompt`, `sleep`.
- [generated types] `Turn`: `id`, `items`, `status` (`completed`, `interrupted`, `failed`, `inProgress`), `error`, `durationMs`.
- [source][inferred] One app-server process is bound to the `CODEX_HOME` it started with and can serve many threads; Dozer still runs
  one per session (P9). On stdio it is single-client: closing stdin ends it. [observed 0.167] exit code 0.

## Home folder, auth and precedence

- [source] `utils/home-dir/src/lib.rs`: `CODEX_HOME` defaults to `~/.codex`; when set it "must exist and be a directory".
- [source] Not everything is inside it: user skills in `$HOME/.agents/skills`, admin skills in `/etc/codex/skills`, system config
  `/etc/codex/config.toml`, cloud-managed config, and (by default) MCP OAuth tokens in the keychain. `CODEX_SQLITE_HOME` or the config
  key `sqlite_home` move the SQLite files out.
- [source] `config/defaults.toml`: `cli_auth_credentials_store = "file"`, so the login is `CODEX_HOME/auth.json` in plain text
  (`file | keyring | auto | ephemeral`). Keyring entries would be service `Codex Auth`, key `cli|<16 hex of sha256(home path)>`.
- [source] `login/src/auth/manager.rs`, order: `CODEX_API_KEY` (exec and SDK), an in-memory external token, `CODEX_ACCESS_TOKEN`
  (CLI and app-server), then the stored login. `forced_login_method` and `forced_chatgpt_workspace_id` can log a user out.
- [inferred] `OPENAI_API_KEY` is read only by onboarding and a few side features, and no `OPENAI_BASE_URL` env was found. Dozer refuses
  every `OPENAI_*` and every `CODEX_*` except `CODEX_HOME` anyway (slice 65, B2).
- [source] `login/src/server.rs`: a ChatGPT login listens on 127.0.0.1:1455, fallback 1457; when the port is taken it sends `GET /cancel`
  to whatever holds it and retries. Two logins on one Mac cancel each other, the ChatGPT app's included.
- [source] `codex login` first logs out and revokes what was stored in that home (`logout_with_revoke`). Never point a login at a home
  that holds another login.
- [source] App-server login: `account/login/start { type: 'chatgpt' }` returns `{ loginId, authUrl }` and does NOT open the browser
  (`open_browser: false`); the client opens `authUrl`; then `account/login/completed { loginId, success, error }` and `account/updated`.
  `{ type: 'chatgptDeviceCode' }` returns `{ verificationUrl, userCode }` and needs "device code login" enabled in the ChatGPT security
  settings. `{ type: 'chatgptAuthTokens' }` is marked "FOR OPENAI INTERNAL USE ONLY - DO NOT USE": Dozer never uses it.
- [source] `account/read { refreshToken }` returns `{ account, requiresOpenaiAuth }`; `account` is `null` or
  `{ type: 'chatgpt', email, planType, workspaceName }`. Plan values include `free`, `go`, `plus`, `pro`, `team`, `business`,
  `enterprise`, `edu`, `unknown`.
- [observed 0.167] Logged out: `account/read` gives `account: null, requiresOpenaiAuth: true`; `account/rateLimits/read` fails with code
  `-32600` ("codex account authentication required to read rate limits").

## Plans and terms

- [docs] `pricing.md`: Plus lists "Codex on the web, in the CLI, in the IDE extension, and on iOS". Free and Go list a model "in the
  desktop app, subject to rollout", and the feature table's CLI rows name only Plus and up.
- [docs] `pricing.md`: "Image generation isn't available on the Free plan"; pictures "use included limits 3-5x faster". Go is not named.
- [observed 0.169.0, live probe 2026-11-13] The app-server works on a Go login outside the ChatGPT app: login, turns and pictures all
  succeed (see `## Probe results, live mode`). Before the probe this was not verified; the Help Centre pages refused to load.
- [docs] `app-server.md`: "If you've built a local or open-source application using Codex app-server authentication, you can continue
  using it ... App-server authentication has never been permitted for commercial or hosted services." Dozer is a personal tool
  (decision 38); distributing it needs the "Sign in with ChatGPT" route first.

## Config

- [docs] Precedence, highest first: `-c` overrides, project `.codex/config.toml` (trusted projects), profile files, `CODEX_HOME/config.toml`,
  cloud-managed defaults, `/etc/codex/config.toml`, built-ins. No flag or variable points at another config file.
- [source][observed 0.167] `thread/start.config` and `thread/resume.config` are merged like `-c` overrides
  (`app-server/src/config_manager.rs`): sent over stdin, written nowhere. On 0.167 a `mcp_servers` map there raised no error and no
  `config.toml` appeared. **Whether such a server really starts is check D-6 of the probe.**
- [source] `config/value/write` and `config/batchWrite` write `CODEX_HOME/config.toml`: Dozer never calls them (decisions 62, 63).
- [observed 0.167] `-c key=value` after `app-server` is accepted; `config/read { includeLayers: false }` answers under `config`.
- [docs] Telemetry: the app-server's analytics are off unless opted in; `[analytics] enabled = false` and `feedback.enabled = false` make
  it explicit; `check_for_update_on_startup` defaults to `true`. OTel export is off unless `[otel]` is set.
- [observed 0.167] At start the app-server fetches its plugin list itself (a git clone under `CODEX_HOME/.tmp/plugins-clone-*`) and tries
  a WebSocket to the Responses API. That is Codex's own traffic (the rule of decision 116), not the app's.

## MCP servers

- [source] `config/src/mcp_types.rs`, `[mcp_servers.<name>]`: stdio `command`, `args`, `env`, `env_vars` (names forwarded from the
  process env), `cwd`; HTTP `url`, `bearer_token_env_var`, `http_headers`, `env_http_headers`; shared `enabled`, `startup_timeout_sec`
  (default 10), `tool_timeout_sec` (default 60), `enabled_tools`, `disabled_tools`. An inline `bearer_token` is rejected.
- [docs] `codex mcp add` stores into `config.toml`: Dozer never runs it.
- [source] `rmcp-client/src/oauth.rs`: MCP OAuth tokens default to the keychain (`mcp_oauth_credentials_store = "auto"`), service
  `Codex MCP Credentials`, keyed by server name and URL: "The OS keyring is shared across homes". With `"file"` they go to
  `CODEX_HOME/.credentials.json`. Dozer always starts Codex with `"file"` (slice 65, B5).
- [observed 0.167] `mcpServerStatus/list {}` returns `{ data: [], nextCursor }`; entries carry `name`, `tools`, `authStatus`,
  `runtimeStatus`.

## Instructions, skills, modes

- [docs] `AGENTS.md`: `CODEX_HOME/AGENTS.override.md` or `AGENTS.md` globally; per directory `AGENTS.override.md`, `AGENTS.md`, then
  the names in `project_doc_fallback_filenames` (default `[]`); one file per directory, 32 KiB in total by default.
- [inferred] `project_doc_fallback_filenames = ["CLAUDE.md"]` makes Codex read a project's `CLAUDE.md` where there is no `AGENTS.md`
  (probe D-8). `developerInstructions` on `thread/start` carries extra instructions without a file.
- [docs] A skill is a folder with `SKILL.md` (frontmatter `name`, `description`). Locations: `.agents/skills` from the cwd up to the repo
  root, `$HOME/.agents/skills`, `/etc/codex/skills`. `skills/extraRoots/set` adds process-level roots without persisting them. A skill is
  invoked as `$name` in text or as a `{ type: 'skill', name, path }` input.
- [observed 0.167] `skills/list { cwds }` on an empty home lists Codex's own system skills (`imagegen`, `openai-docs`, `review-agent`,
  `skill-creator`, `skill-installer`), which it unpacks into `CODEX_HOME/skills/.system/`.
- [source][generated types] Sandbox: `read-only`, `workspace-write`, `danger-full-access`. Approval policy on the wire: `untrusted`,
  `on-request`, `never`, and a `granular` object. The docs call `untrusted` retired ("can prevent either client from starting").
  A turn's `sandboxPolicy` is `{ type: 'readOnly', networkAccess }` or `{ type: 'workspaceWrite', writableRoots, networkAccess, ... }`.
- [source] Approval answers: `{ decision }` with `accept`, `acceptForSession`, `decline` (the turn goes on) or `cancel` (the turn is
  interrupted); commands also offer `acceptWithExecpolicyAmendment` and `applyNetworkPolicyAmendment`, which persist rules. The request
  carries `availableDecisions`.
- [observed 0.167] `collaborationMode/list` (needs `experimentalApi`) returns `Plan` (`mode: 'plan'`) and `Default`. Plan output is a
  `plan` item with `item/plan/delta`. Experimental: confirm on the pin before building the Plan mode (P11).
- [generated types] `item/tool/requestUserInput { questions, isBlocking, autoResolutionMs }`, answered with `{ answers }`: Codex's
  counterpart of a question card.

## Models, usage, pictures

- [observed 0.167] `model/list` answers logged out. Models then: `gpt-6.1-sol` (default), `gpt-6-astra`, `gpt-6-sol`, `gpt-6-luna`,
  `gpt-5.6-sol`, `gpt-6.1-terra`, `gpt-5.6-terra`, `gpt-5.6-luna`, `gpt-5.5`; each with `defaultReasoningEffort` and
  `supportedReasoningEfforts` (`low`, `medium`, `high`, `xhigh`, `max`, some `ultra`). What a Go login may use is L-4 of the probe.
- [generated types] `thread/tokenUsage/updated { tokenUsage: { total, last, modelContextWindow } }`; a breakdown has `totalTokens`,
  `inputTokens`, `cachedInputTokens`, `outputTokens`, `reasoningOutputTokens`. One total, no per-category split.
- [generated types] `account/rateLimits/read` returns `rateLimits` and `rateLimitsByLimitId`; a snapshot has `primary` and `secondary`
  windows (`usedPercent`, `windowDurationMins`, `resetsAt` in Unix seconds), `credits`, `planType`, `rateLimitReachedType`.
  `account/rateLimits/updated` is sparse: merge it into what is known.
- [source] Pictures: feature `image_generation` is stable and on; model `gpt-image-2`; available with a ChatGPT login, no API key
  (`ext/image-generation/src/extension.rs`). The item `imageGeneration` carries `status`, `revisedPrompt`, `result` (inline base64) or
  `fileId`, `savedPath`. The file is saved to `CODEX_HOME/generated_images/<session id>/<call id>.png`. The base64 also rides in the
  notification, so one line can be megabytes long.

## History on disk

- [source] `CODEX_HOME/sessions/<yyyy>/<mm>/<dd>/rollout-<timestamp>-<thread id>.jsonl`; archived threads move to `archived_sessions/`.
  Lines are `{ timestamp, type, payload }` with types such as `session_meta` (holds `cwd`), `response_item`, `event_msg`, `turn_context`,
  `compacted`. The source says readers "must use codex_rollout's canonical parser", new threads use "paginated history", and optional
  `.jsonl.zst` compression exists. Hence P16: read through `thread/read`, `thread/turns/list` and `thread/items/list`, copy files as backup.
- [source] SQLite next to it: `state_5.sqlite`, `logs_2.sqlite`, `goals_1.sqlite`, `memories_1.sqlite`, `queue_1.sqlite`,
  `thread_history_1.sqlite`. `history.jsonl` is the prompt history (`[history] persistence`).
- [observed 0.167] `thread/start` without a turn wrote no `sessions/` folder.
- [not verified] No automatic cleanup of old sessions was found.
- [source] A thread id is made by Codex (a UUID). Dozer cannot choose it, unlike a Claude session id.

## Probe results

Appended by slice 65b: `## Probe results, default mode (0.169.0, <date>)`, then waldo's `## Probe results, live mode (<plan>, <date>)`;
slice 67 adds waldo's `## Probe results, session mode (<plan>, <date>)`.

## Probe results, default mode (0.169.0, 2026-11-13)

`scripts/probe-codex.ts` (no login, scratch `HOME` and `CODEX_HOME`, the real `src/main/codex/*`), run by the slice 65b coder on the pinned
binary: 15 checks, every one PASS, exit 0, the scratch `home/` unchanged. All of these are now [observed 0.169.0] and replace the
[observed 0.167] lines above where they overlap.

- D-1 `codex --version` (with `CODEX_HOME` = the scratch home): `codex-cli 0.169.0`.
- D-2 `initialize` + `initialized`: the result's `codexHome` is the scratch `codex-home`; `userAgent` is
  `claunes_agents/0.169.0 (Mac OS 26.6.2; arm64) unknown (claunes_agents; 0.0.0-probe)` (the client name is in the user agent);
  `platformFamily` `unix`, `platformOs` `macos`.
- D-3 `account/read { refreshToken: false }` logged out: `account` null, `requiresOpenaiAuth` true.
- D-4 `model/list { limit: 100 }` logged out: 9 models, `gpt-6.1-sol` the default (`isDefault`), all with `inputModalities` `[text, image]`.
  `defaultReasoningEffort` `low` for `gpt-6.1-sol`, `gpt-6-astra`, `gpt-5.6-sol`, `gpt-6.1-terra`, `medium` for `gpt-6-sol`, `gpt-6-luna`,
  `gpt-5.6-terra`, `gpt-5.6-luna`, `gpt-5.5`. Supported efforts: `low, medium, high, xhigh, max, ultra` for the `sol`, `astra` and `terra`
  models, `low, medium, high, xhigh, max` for the two `luna` models, `low, medium, high, xhigh` for `gpt-5.5`.
- D-5 `config/read { includeLayers: false }` (the settings are under `config`): `analytics.enabled=false`, `feedback.enabled=false`,
  `check_for_update_on_startup=false`, `cli_auth_credentials_store=file`, `mcp_oauth_credentials_store=file`. The five `-c` settings of
  `codexServerArgs()` take effect.
- D-6 `thread/start` with `config.mcp_servers.fx` (a node fixture, env `FX_SECRET`): the server started and received the secret
  (`fx-started.json` holds its sha256), `codex-home/config.toml` was not written, the secret is not in the app-server's argv, and
  `mcpServerStatus/list { threadId }` lists `fx` with the tool `fx_echo`. **Correction to the spec:** `mcpServerStatus/list {}` (no
  `threadId`) answers `{ data: [], nextCursor: null }` for the same server: servers set in a thread's `config` are listed for that
  thread only: `ListMcpServerStatusParams` has an optional `threadId` (no doc of its own), and the doc of its `serverName` says "With a
  thread ID, reuse that thread's MCP connection". The later spec must pass the `threadId`.
- D-7 `skills/extraRoots/set { extraRoots: [<dir>] }` then `skills/list { cwds: [work] }`: `fx-skill` is listed, and so is `fx-claude`
  (a `SKILL.md` with the Claude field `allowed-tools: Read, Grep`) with no error; 7 skills in all (5 system skills and the two probe skills).
- D-8 a second `thread/start` with `developerInstructions: 'probe'` and `config.project_doc_fallback_filenames: ['CLAUDE.md']`, `work/` holding
  a `CLAUDE.md` and no `AGENTS.md`: no error; `instructionSources` holds one entry, the `CLAUDE.md`. So a project `CLAUDE.md` is read as
  instructions through that setting.
- D-9 with `experimentalApi: true`, `collaborationMode/list {}`: modes `plan` and `default`.
- D-10 with `experimentalApi: true`, `thread/start` with `dynamicTools: [{ type: 'function', name: 'fx_dynamic', ... }]`: accepted.
- D-11 after the threads of D-6 and D-8 (no turn): `thread/list {}` 0 threads and 0 files under `codex-home/sessions`. A thread without a turn is not
  persisted.
- D-14 `stop()` (stdin closed): the process ends with `exit 0` within a few milliseconds, no signal.
- D-12 files in the scratch `codex-home` after the whole run (names only): `.sandbox_migration`, `.tmp/` (2 entries), `goals_1.sqlite`,
  `installation_id`, `logs_2.sqlite`, `memories_1.sqlite`, `queue_1.sqlite`, `state_5.sqlite` (each with `-shm` and `-wal`, still there after `stop()`), `shell_snapshots/`
  (empty), `skills/.system`, `thread-writer-locks/`, `tmp/arg0-macos`. No `auth.json`, no `config.toml`, no `sessions/`. The scratch `home/`
  stayed empty: nothing is written to `HOME`.
- D-13 `.tmp/plugins-clone-*` did NOT appear on 0.169.0; `.tmp` held `git-<random>` (a git clone in progress or left over, thousands of files
  while it ran) and `plugins.sync.lock`. The app-server still fetches from the network on its own at start (decision 116).
- D-15 `codex app-server generate-ts --out <dir>`: 784 files; the flag `--experimental` exists (951 files). All 45 methods of the list in
  the slice (`thread/*`, `turn/*`, `model/list`, `skills/*`, `mcpServerStatus/list`, `config/mcpServer/reload`, `account/*`, the approval and
  user-input server requests, `item/*` and `turn/*` notifications, `serverRequest/resolved`, `mcpServer/startupStatus/updated`, `error`)
  are present as `"method": "<name>"` in `ClientRequest.ts`, `ServerRequest.ts` or `ServerNotification.ts`, with and without `--experimental`.
- Probe mechanics: the probe bundles with `--format cjs` (`out/probe/codex.cjs`), not esm: `src/main/codex/binary.ts` uses `__filename`,
  which an ES module does not have. The probe sets `DOZER_HOME` to a scratch folder before anything logs, so `rpc.ts` never writes to `~/.dozer`.

## Probe results, live mode (Go, 2026-11-13)

`node out/probe/codex.cjs --live <scratch>` (bundle of `f06a64f`), run by waldo from Terminal on his ChatGPT Go login, scratch `HOME` and
`CODEX_HOME`: L-1 to L-10 all PASS. **Go can run Codex through the app-server and generate pictures outside the ChatGPT app, so the
later Codex specs are written against Go (roadmap gate met).** All of these are [observed 0.169.0, Go].

- L-1 `account/login/start { type: chatgpt }`: the browser login on `127.0.0.1:1455` completes with `account/login/completed { success: true }`.
  The authorize URL carries `originator=claunes_agents` (the `clientInfo.name`).
- L-2 `account/read`: `type` `chatgpt`, `planType` `go`, the email is present, no workspace name.
- L-3 `account/rateLimits/read` on Go: one window only. `primary` `usedPercent` 2, `windowDurationMins` 43200 (30 days), `resetsAt` in
  Unix seconds; `secondary` empty (all fields undefined); `credits` `hasCredits` false, `unlimited` false; `rateLimitsByLimitId` has the
  one key `codex`; `rateLimitReachedType` null. A usage meter for Go shows one monthly window, not a 5-hour and a weekly one.
- L-4 `model/list` logged in on Go: 3 models (9 logged out, D-4). `gpt-6-luna` (default), `gpt-5.6-terra`, `gpt-5.6-luna`; all
  `defaultReasoningEffort` `medium`, inputs `[text, image]`; efforts `low..max`, plus `ultra` for `gpt-5.6-terra`. The model list depends
  on the login: read it after login, never cache the logged-out list.
- L-5 a text turn (thread A, `sandbox: read-only`, `approvalPolicy: on-request`): `completed`, text `OK`. Notifications, in order of
  kind: `thread/started`, `mcpServer/startupStatus/updated` (2), `thread/status/changed` (2), `turn/started`, `item/started` (2),
  `item/completed` (2), `item/agentMessage/delta`, `thread/tokenUsage/updated`, `account/rateLimits/updated`, `turn/completed`.
  `tokenUsage.total` = `last` on the first turn: 14,238 total, 14,233 input of which 11,264 cached, 5 output, 0 reasoning; the breakdown
  also has `cacheWriteInputTokens` (not in the generated-types line above). `modelContextWindow` 258,400. No `thread/name/updated` within
  30 s: Codex did not name the thread.
- L-6 **inconclusive, the approval flow is NOT verified.** Thread A, `Create a file named probe.txt ...`, with `sandbox: read-only` and
  `approvalPolicy: on-request`: the turn completed, but no server request came (no `requestApproval`, no `serverRequest/resolved`) and
  `probe.txt` was not created. The probe did not record the agent's answer, so whether the model refused, tried and failed silently, or
  only described the change is unknown. The spec that builds approvals must probe them first, at least with `sandbox: workspace-write`
  and with `approvalPolicy: untrusted`, and must record the agent text and every item of the turn.
- L-7 a picture turn (thread B) on Go: `completed`, one `imageGeneration` item with `status` `completed`, inline `result` of 1,366,212
  base64 characters, and `savedPath` `CODEX_HOME/generated_images/<thread id>/exec-<call id>.png` (note the `exec-` prefix), a 1,024,659-byte
  PNG. Pictures work on Go.
- L-8 `thread/read { includeTurns: true }` on thread A: 2 turns, 5 items; `thread/turns/list` on the same thread: 2 turns, 4 items (one
  item fewer, cause not checked). The rollout is `CODEX_HOME/sessions/YYYY/MM/DD/rollout-<timestamp>-<thread id>.jsonl`, below the
  Codex home; line types `session_meta` 1, `event_msg` 13, `response_item` 13, `world_state` 1, `turn_context` 2, `token_usage_record` 3.
  [inferred, slice 77b] The answer is `{ thread: { id, model?, turns } }` with `turns` oldest first and every item of each turn; the probe counted turns and items
  (L-8) but did not record their order or whether `itemsView` is `full`. The archive replay (`codexReplay`) assumes both; confirm in the 0.8.4 M1.
- L-9 `account/rateLimits/read` after the three turns, including the picture: `primary.usedPercent` unchanged (still 2). A few small
  turns do not move the monthly percentage visibly.
- L-10 `account/logout` then `account/read`: `account` null and `auth.json` removed from the scratch Codex home.

## Probe results, session mode (Go, 2026-11-13)

`node out/probe/codex.cjs --live-sessions <scratch>` (bundle of `1006531`, slice 67 plus its follow-up), run by waldo from Terminal on
his ChatGPT Go login, scratch `HOME` and `CODEX_HOME`, every server with `experimentalApi: true`: S-0 to S-15 all PASS (PASS means the
step ran and Codex answered; the facts are below). The probe answers only `accept`, `acceptForSession`, `decline` and `cancel`; every
other server request is refused (slice 67 B4). All of these are [observed 0.169.0, Go].

**Read first, for the Sessions spec:**

- **`acceptForSession` does not cover a different command (S-5).** Turn 2 asked again for `printf 'gamma' > c.txt` after turn 1's
  `printf 'beta' > b.txt` was answered `acceptForSession`. Whether it covers a repeat of the *same* command was not tested.
- **`availableDecisions` of a command approval was `[accept, {acceptWithExecpolicyAmendment: {execpolicy_amendment: [argv]}}, cancel]`**:
  no `acceptForSession` and no `decline` listed, yet `acceptForSession` was taken (the file was written). Do not build the approval
  buttons only from `availableDecisions` without checking this again.
- **No network approval exists in the default sandbox (S-3, S-4).** `curl -I https://example.com` ran without any approval request and
  failed `Could not resolve host` (`exitCode` 6): the sandbox blocks the network silently. `accept` and `decline` behaved the same.
- **An MCP tool call asks through `mcpServer/elicitation/request`, not a `requestApproval` (S-12).** The probe refused it, so the call
  ended `status: failed`, agent text "user rejected MCP tool call". An *accepted* MCP call and the elicitation answer shape are NOT
  verified: the spec that builds MCP approvals must probe them first.
- **A turn without a login starts and fails late (S-15).** `turn/start` succeeds; then 9 `error` notifications
  `{ responseStreamDisconnected: { httpStatusCode: 401 } }`, `willRetry: true` ("Reconnecting... n/5", two rounds), then one
  `{ httpConnectionFailed: { httpStatusCode: 401 } }`, `willRetry: false`, message `unexpected status 401 Unauthorized: Missing bearer or
  basic authentication in header, url: https://api.openai.com/v1/responses, ...`; the turn ends `failed`. Plus one `warning`. Not
  `codexErrorInfo: unauthorized`. A session must check the login before the first turn rather than wait for this.

Per check:

- S-0 login as L-1: `success: true`.
- S-1 Codex does not name a thread: no `thread/name/updated` after the turn. After `thread/name/set { name: 'probe name' }` it came,
  name `probe name`.
- S-2 default thread (`workspace-write`, `on-request`): `Create a file named a.txt ...` ran a `commandExecution` with no approval
  request; `a.txt` exists. Writes inside the workspace need no approval in the default mode (decision 629).
- S-3 / S-4: see above. Items `commandExecution`, `agentMessage`; no `networkApprovalContext`.
- S-5 `sandbox: read-only`: each write asked one `item/commandExecution/requestApproval` with params `[availableDecisions, command,
  commandActions, cwd, environmentId, itemId, kind, proposedExecpolicyAmendment, reason, startedAtMs, threadId, turnId]`, `kind`
  `command`, `command` `/bin/zsh -lc "printf 'beta' > b.txt"`, a `reason` sentence written by the model ("May I write b.txt in the
  workspace with the requested text?"); `serverRequest/resolved` followed each. Both files exist. A `reasoning` item appeared in turn 1.
- S-6 `sandbox: read-only`, answer `cancel`: the turn ends `interrupted` (as the docs say) and `d.txt` is not written.
- S-7 `turn/interrupt` answers `{}`; the turn ends `interrupted` 106 ms later.
- S-8 `turn/steer` answers `{ turnId }` with the **same** turn id: no new turn (`turn/started` 1, `turn/completed` 1, no other turn id).
  The steered turn's final text was `STEERED`.
- S-9 `thread/resume` on a new server works and the thread remembers (`NAME-PROBE`). Answer keys `[activePermissionProfile,
  approvalPolicy, approvalsReviewer, collaborationMode, cwd, disabledPluginIds, initialTurnsPage, instructionSources,
  itemsBackwardsCursor, model, modelProvider, multiAgentMode, reasoningEffort, runtimeWorkspaceRoots, sandbox, serviceTier, thread,
  turnsBackwardsCursor]`; `model` `gpt-6-luna`, `approvalPolicy` `on-request`, `sandbox.type` `readOnly`. The resumed turn also sent
  `account/updated` and `thread/goal/cleared`.
- S-10 **the model is a thread setting, not a turn field.** Turn 1 with `model: gpt-5.6-terra, effort: low`: `thread/started` showed
  the default (`gpt-6-luna`, `reasoningEffort` null), then `thread/settings/updated.threadSettings` `model gpt-5.6-terra`, `effort low`
  (also under `collaborationMode.settings`). Turn 2 with no model: no model field at all, and `thread/read` shows the thread at
  `gpt-5.6-terra` / `low`: a per-turn model sticks for later turns. No turn in `thread/read` carries a model or effort field.
- S-11 Plan mode (`collaborationMode: plan`): one `plan` item (fields `[completedAtMs, id, startedAtMs, text, type]`) streamed as 132
  `item/plan/delta`; no `turn/plan/updated`. The model ran one read-only `commandExecution` to inspect the folder and asked one
  `item/tool/requestUserInput` (params `[autoResolutionMs, isBlocking, itemId, questions, threadId, turnId]`, 1 question; refused by the
  probe). No file was written. `thread/settings/updated` arrived once.
- S-12 `mcpToolCall` item fields `[appContext, arguments, completedAtMs, durationMs, error, id, mcpAppUi, pluginId, readOnlyHint,
  result, server, startedAtMs, status, tool, type]`; `server` `fx`, `tool` `fx_echo`, `readOnlyHint` null; elicitation params `[_meta,
  message, mode, requestedSchema, serverName, threadId, turnId]`. `mcpServer/startupStatus/updated` came 4 times.
- S-13 web search runs without any approval; item `webSearch` fields `[action, completedAtMs, id, query, results, startedAtMs, type]`.
- S-14 a `localImage` input works: a 16x16 red PNG was answered `Red`.
- Every logged-in turn sent `account/rateLimits/updated` (1 to 4 per turn) and `turn/moderationMetadata`; the `agentMessage` item
  has fields `[completedAtMs, delivery, id, memoryCitation, moderation, phase, questions, startedAtMs, text, type]`, the
  `commandExecution` item `[aggregatedOutput, command, commandActions, completedAtMs, cwd, durationMs, exitCode, id, pluginId, processId,
  scriptPath, source, startedAtMs, status, type]`.

Slice 68a: the session runner (`src/main/sessions/codex/`) follows these facts: modes are `workspace-write`/`read-only` sandboxes with
`on-request` approvals, Plan is `collaborationMode.mode: plan`, a message while a turn runs is `turn/steer` with the running turn id (S-8),
Stop is `turn/interrupt` (S-7), a card answers one of `accept`, `acceptForSession`, `decline`, `cancel` and never an amendment (S-5, S-6),
no network for commands (S-3, S-4), the model and effort ride on `turn/start` and stick (S-10), a stored thread is resumed with
`thread/resume` (S-9), and the first 401 of S-15 ends the turn at once. [Wire shapes re-read from `codex app-server generate-ts --experimental`
of 0.169.0 for 68a: `turn/started` and `turn/completed` carry `{ threadId, turn }`, `item/started` and `item/completed` carry
`{ item, threadId, turnId }`, `error` carries `{ error: { message, codexErrorInfo }, willRetry, threadId, turnId }`, `thread/name/updated`
carries `{ threadId, threadName? }`, and a file change item holds `changes: [{ path, kind: { type: add|delete|update }, diff }]`.]

**Approvals reviewer (slice 233).** Since 0.180.0 (#68884) a `workspace-write` thread on the OpenAI endpoint without `approvalsReviewer`
defaults to `auto_review` (Codex's own reviewer decides approvals, announced as `item/autoApprovalReview/started|completed`);
`guardian_approval` is on by default (Stable) in 0.178.0 and 0.180.0. Dozer sends `approvalsReviewer: 'user'` on every `thread/start` and
`thread/resume`; both versions accept it and answer it back. Probe D-16 checks it, D-17 prints Codex's own default.

Slice 68 fix, history of a reopened session: `thread/resume`'s `initialTurnsPage` is `ThreadResumeInitialTurnsPageParams` `{ limit?, sortDirection?, itemsView? }`
(`sortDirection` defaults to descending) and `itemsView` is `TurnItemsView` `"notLoaded" | "summary" | "full"`, **defaulting to `summary`** [generated types
0.169.0, `v2/ThreadResumeInitialTurnsPageParams.ts`, `v2/TurnItemsView.ts`, `codex app-server generate-ts --experimental` on a scratch home]. Without `itemsView`
the resume answered only the user messages plus the last agent message of each turn: after a quit and reopen a session showed no plan, no earlier agent
text and no Bash card [observed 0.8.0, Go, waldo's M1]. Claunes now sends `itemsView: 'full'`. One resume answer with 30 full turns can be large; a line past
64 MiB (`MAX_LINE_BYTES`) closes the transport, the history then fails with its notice (B8.3) and the next send resumes without a page [by the code, not observed].

Slice 68 follow-up (decision 703), Stop and running commands: `turn/interrupt` ends the turn, not the shell command it started: on a real Go account a
30-second `for n in $(seq 1 30); do echo $n >> count.txt; sleep 1; done` stopped after about 5 s kept appending until `wc -l count.txt` reached 30, and the
reopened history showed the command completed with all 30 lines [observed 0.8.1, Go, waldo]. The protocol has `thread/backgroundTerminals/list { threadId,
cursor?, limit? }` answering `{ data: [{ itemId, processId, command, cwd, osPid, cpuPercent, rssKb }], nextCursor }`, `thread/backgroundTerminals/terminate
{ threadId, processId }` answering `{ terminated: boolean }` and `thread/backgroundTerminals/clean { threadId }` answering `{}` (its effect is undocumented),
and a `commandExecution` item has `processId: string | null` [generated types 0.169.0]. After the interrupt Dozer lists the terminals and terminates those whose `itemId` belongs to the stopped
turn (a terminal of an earlier turn keeps running), within 10 s; Done lists and terminates every terminal of the thread, then cleans, and Dozer ends the
app-server's whole process group when it stops it. Whether a foreground command of a running turn appears in the list, and whether
`terminate` ends it, is [not verified live]: waldo's `count.txt` test on the next release confirms.

## Account shapes (generated types, 0.169.0)

Slice 66a. All [observed 0.169.0] from `codex app-server generate-ts` of the pinned binary on a scratch home (2026-11-13), except where a probe line is named.

- `account/login/start` takes `{ type: 'chatgpt' }` and answers `{ type: 'chatgpt', loginId: string, authUrl: string }` (`v2/LoginAccountParams.ts`,
  `v2/LoginAccountResponse.ts`). The server does not open a browser. Live probe L-1: the `authUrl` is on `https://auth.openai.com/oauth/authorize` with
  `redirect_uri=http://127.0.0.1:1455/auth/callback`, then `account/login/completed { success: true }`.
- `account/login/completed` is `{ loginId: string | null, success: boolean, error: string | null, onboardingEntrypoint }`
  (`v2/AccountLoginCompletedNotification.ts`).
- `account/login/cancel` takes `{ loginId }` and answers `{ status }` (`v2/CancelLoginAccountParams.ts`, `v2/CancelLoginAccountResponse.ts`).
- `account/read` takes `{ refreshToken?: boolean }` and answers `{ account, userId, requiresOpenaiAuth }`; `account` is `null` or
  `{ type: 'chatgpt', email: string | null, planType, workspaceName: string | null }` (other types: `apiKey`, `amazonBedrock`, `gcp`)
  (`v2/GetAccountParams.ts`, `v2/GetAccountResponse.ts`, `v2/Account.ts`). Logged out, `refreshToken: false` gives `account: null` (probe D-3);
  logged in on Go it gives `type` `chatgpt`, `planType` `go`, the email, no workspace name (live probe L-2).
- `account/logout` answers `{}`; afterwards `account/read` gives `account: null` and `auth.json` is gone from the Codex home (`v2/LogoutAccountResponse.ts`,
  live probe L-10).
- A ChatGPT login listens on `127.0.0.1:1455` (fallback `1457`) and cancels whatever holds the port, the ChatGPT app's login included [source]
  (`login/src/server.rs`). Dozer therefore runs one Codex login at a time (decisions 632, 658).
- What `account/read { refreshToken: true }` answers for a revoked login: [not verified]. Slice 66 never sends it (decision 659).

## Manual check, Codex accounts in the app (slice 66 M1, Go, 2026-11-14)

Release 0.7.17 (`b288fb2`, notarized), installed in `/Applications`, run by waldo on his real `~/.claunes`. All of these are
[observed 0.7.17, codex-cli 0.169.0, Go].

- Add account, Codex (ChatGPT), browser login: the account screen shows the email and Subscription `Go`, with no Organization row, and
  the cards Login, Folder (`~/.claunes/accounts/<id>/codex`), Profiles, Delete; no Usage and no Plugins card. Delete is refused while
  a profile uses the account.
- After the login the account's Codex home holds `auth.json` (mode 0600, checked by name only) plus what Codex itself creates:
  `auth.json.lock`, `auth.lock`, `installation_id`, `models_cache.json`, `goals_1`, `logs_2`, `memories_1`, `queue_1`, `state_5` SQLite
  files, `skills/`, `tmp/`, `.tmp/`.
- Quit and reopen: still logged in, same email and plan.
- Log out: `auth.json` is gone; `auth.json.lock` and `auth.lock` stay (Codex's own lock files, no login).
- The ChatGPT app stays signed in throughout, on a different ChatGPT account than the one in Claunes; `~/.codex/auth.json` is present
  and unchanged (last modified 2026-11-11, before slice 66). Two Codex logins coexist, one per Codex home.
- Open for a later spec: a Codex profile's row says "shares 6 of 6 items", the Claude setup count, which Codex does not use yet.

## Probe results, setup mode (Go, 2026-11-16)

`node out/probe/codex.cjs --live-setup <scratch>` (slice 71, bundle of `697605b`), run by waldo from Terminal on his ChatGPT Go login:
X-0 to X-10 all PASS. All of these are [observed 0.169.0, Go].

- X-1 **An MCP tool call asks through `mcpServer/elicitation/request` and an accept runs it.** Params: `message` `Allow the fx MCP server
  to run tool "fx_echo"?`, `mode` `form`, `requestedSchema` `{"type":"object","properties":{}}`, `serverName` `fx`, `_meta` keys
  `[codex_approval_kind, persist, tool_description, tool_name, tool_params, tool_params_display]`. The answer `{ action: 'accept',
  content: {}, _meta: null }` ran the tool: `mcpToolCall` `status: completed`, result `hello`. (A `decline` fails the call, probe S-12.)
- X-2 **Every call asks again.** A second call on the same thread raised one more elicitation; one accept does not cover later calls.
  What `_meta.persist` offers (a way to remember an approval) was not shown and is [not verified].
- X-3 `approvalPolicy: { granular: { ..., mcp_elicitations: false } }` changes nothing: the call still asked and ran after accept.
- X-4 `skills/extraRoots/set { extraRoots: [<dir>] }` then `skills/list { cwds }`: response `{ data }`; entries carry `name`,
  `description`, `path` (the `SKILL.md`), `scope` (`user` for an extra root), `enabled`, `pluginId`, some `interface` and
  `shortDescription`. A Claude-format `SKILL.md` (with `allowed-tools`) is listed. 6 skills in all (the probe skill and Codex's own).
- X-5, X-6 **A skill runs both ways:** as an input item `{ type: 'skill', name, path }` and as `$probe-skill` in the text; both replies
  were the skill's code word.
- X-7 `developerInstructions` and `config.project_doc_fallback_filenames: ['CLAUDE.md']` work together: `instructionSources` lists the
  project `CLAUDE.md`, and the reply held both code words.
- X-8 `developerInstructions` of 40 KiB: accepted, no warning, the code word at its end was used.
- X-9 `mcpServerStatus/list { threadId }`: response `{ data, nextCursor }`; entry keys `[authStatus, httpOrigin, name, pluginId,
  resourceTemplates, resources, runtimeStatus, serverCapabilities, serverInfo, toolListMeta, tools, toolsError]`; `fx`
  `runtimeStatus: connected`, `authStatus: unsupported`, tools `[fx_echo]`. **A built-in server `codex_apps` (ChatGPT's connectors)
  is listed in every thread next to the configured ones.**
- X-10 **An HTTP MCP server works** as `config.mcp_servers.fxh = { url, http_headers }`: Codex sent `initialize`,
  `notifications/initialized`, `tools/list`, `tools/call`, each with the header; the call asked one elicitation and returned `hi`;
  status `connected`, `httpOrigin` set, `authStatus: unsupported`.

## Slice 73a notes (generated types of 0.169.0, 2026-11-16)

From `codex app-server generate-ts --experimental` run on a scratch `CODEX_HOME` (no login), [source 0.169.0]:

- `skills/list` answers `{ data: Array<{ cwd, skills: Array<SkillMetadata>, errors }> }`; `SkillMetadata` is `{ name, description, shortDescription?, interface?,
  dependencies?, path, scope: 'user' | 'repo' | 'system' | 'admin', enabled, pluginId }`. Params: `{ cwds?, forceReload? }`. `skills/extraRoots/set { extraRoots }`.
- `mcpServer/startupStatus/updated` params are `{ threadId: string | null, name, status: 'starting' | 'ready' | 'failed' | 'cancelled', error: string | null,
  failureReason: 'reauthenticationRequired' | null }`. Dozer shows its login notice when `failureReason` is `reauthenticationRequired`, or when a completed
  `mcpToolCall` item's `error.message` names a login, for a server it configured itself (not `codex_apps`). [Not observed live: no OAuth server was tried.]
- `UserInput` has the variants `text`, `image`, `localImage`, `audio`, `localAudio`, `skill { name, path }` and `mention { name, path }`.
- The elicitation of an MCP call is answered by `{ action: 'accept' | 'decline' | 'cancel', content, _meta }` (X-1); Dozer never offers a remembered approval (X-2).

## Slice 76a notes (2026-11-16)

- [inferred] The context size of a Codex session is `thread/tokenUsage/updated` `tokenUsage.last.totalTokens` (the last turn's total: with the history it sent, so it
  grows with the conversation; L-5 saw `total` = `last` on the first turn only) against `modelContextWindow` (258,400 in L-5). Not verified that `last` and not `total`
  is the figure that matches what the model holds; Codex's own compaction figure is not read. Dozer shows one bar and no "until compaction" number.
- [inferred] `mcpServerStatus/list` `tools` is read as a map keyed by tool name (an array of names or `{ name }` rows works too); `authStatus` that says not logged
  in (`notLoggedIn`) shows as `needs-auth`. Only `unsupported` was observed (X-9).
- [inferred] `account/rateLimits/read` answers `{ rateLimits, rateLimitsByLimitId }`; the update carries `rateLimits`. A login with `credits.unlimited` true has no plan limits.
- A window without `windowDurationMins` is labelled `Usage` (primary) or `Secondary`. The meter's `publishFigures` (shared with the Claude path) now clears
  `state.unavailable` when figures arrive; before, only a new `fetch` did (arguably a fix). `UsageMeter.ingest` also sets `lastCallAt`, so a `fetch('open')` right after
  an ingest is skipped by the 60 s rule.

## Slice 77a notes (2026-11-16): the archive and the rollout text shape

- [source] Dozer copies only `sessions/**` and `archived_sessions/**` files named `rollout-*.jsonl` or `rollout-*.jsonl.zst`, and `generated_images/**` files named
  `*.png`, `*.jpg`, `*.jpeg`, `*.webp`, byte-exact, to `<archive>/<account id>/codex/<path below the Codex home>`. Never `auth.json`, SQLite files, locks,
  `history.jsonl`, `installation_id` or caches. A `.zst` file is copied as it is, not gzipped again and not indexed.
- [inferred] Search text of a rollout, read best effort from the lines `{ timestamp, type, payload }`: `session_meta` `payload.cwd`; `event_msg` with
  `payload.type` `user_message` or `agent_message` and `payload.message` (a string). Every other line (`response_item`, `turn_context`, `compacted`, token counts, tool
  calls) is skipped, and so is a line of another shape. Not run against a real rollout: OpenAI says readers must use its own parser and the format still changes,
  so a later probe may refine this (a thread's `thread/read` is what the window shows, decision 638).
- [inferred] The thread id is the UUID at the end of the file name `rollout-<timestamp>-<thread id>.jsonl`.

## Slice 78a notes (2026-11-16): link tools as dynamic tools [generated types 0.169.0, not verified live]

- [generated types] `DynamicToolSpec = { type: 'function', name, description, inputSchema }`; `thread/start` takes `dynamicTools: DynamicToolSpec[]` (experimental API), `thread/resume`
  does not. The server request `item/tool/call` has params `{ threadId, turnId, callId, namespace, tool, arguments }` and is answered `{ contentItems: [{ type: 'inputText', text }], success }`.
  Probe D-10 saw `thread/start` accept `dynamicTools`; a call back was never seen. Everything below the acceptance is therefore [not verified live].
- [inferred] A `dynamicToolCall` item is read as `{ type: 'dynamicToolCall', id, namespace, tool, arguments, status, contentItems, success, durationMs }`; `success === false` or
  `status === 'failed'` is an error result, the text is the `text` of the `contentItems`. Not seen live.
- [inferred] Whether the tools stay available after `thread/resume` (a restart of Dozer, a new process) is unknown; Dozer sends them on `thread/start` only and retries nothing. A
  resumed thread whose tools are gone simply never calls them.
- [inferred] Codex may time out a dynamic tool call of its own (a `wait_for_session` of up to 10 minutes); Dozer answers the call when the other session stops. On Stop the call's signal
  aborts: a wait answers `Wait cancelled.` and a waiting start card is answered as denied, and the turn is interrupted.
- [inferred] A `thread/start` that answers an RPC error while it carried `dynamicTools` is repeated once without them (an error of the transport or a timeout is not repeated).
- [Dozer] A link read of a Codex session that is not open uses the read-only route of slice 77b (a short `thread/read` process on its account, stopped after; the archive copy when that fails), never `thread/resume`: no lasting process starts for the one who reads.

## Remote hosts (slice 122)

Probe C1 of slice 122a (`scripts/probe-codex-cloud.ts`, no login, scratch HOME and CODEX_HOME, 2026-11-29, observed on the pinned Codex 0.170.0; all three commands exit 0):

- `codex --help` lists the subcommands `remote-control` ("[experimental] Manage the app-server daemon with remote control enabled") and `cloud` ("[EXPERIMENTAL] Browse tasks from Codex Cloud and apply changes locally"), and the TUI options `--remote <ADDR>` ("Connect the TUI to a remote app server endpoint.") and `--remote-auth-token-env <ENV_VAR>` ("Name of the environment variable containing the bearer token to send to a remote app server").
- `codex cloud --help`: subcommands `exec` ("Submit a new Codex Cloud task without launching the TUI"), `status`, `list`, `apply` ("Apply the diff for a Codex Cloud task locally") and `diff`.
- `codex app-server --help`: `--listen <URL>` (stdio is `--listen stdio://`), `--cloud-skills-snapshot <PATH>` ("Load frozen cloud skills from a JSON snapshot instead of a live skill service") and an option that connects to a remote code-mode host instead of starting a local one.
- No `--live` mode exists for C1; nothing here says what a cloud task needs to run (login, repository). That is for the cloud follow-up spec.

## Observed in slice 182

Probe P-1 (scratch folder under `mktemp`, never the repo; arm64 Mac, Node 24.22.1, npm 11.19.1, 2026-12-16): `npm init -y`, then
`npm install --save-exact --save-optional '@openai/codex-darwin-x64@npm:@openai/codex@0.177.4-darwin-x64'`.

- Exit code 0, with no extra flag. npm printed `up to date, audited 1 package`.
- `package.json` got `optionalDependencies["@openai/codex-darwin-x64"] = "npm:@openai/codex@0.177.4-darwin-x64"`.
- `package-lock.json` got the entry `node_modules/@openai/codex-darwin-x64` with `name: "@openai/codex"`, `version: "0.177.4-darwin-x64"`, `resolved`
  `https://registry.npmjs.org/@openai/codex/-/codex-0.177.4-darwin-x64.tgz`, an `integrity` (sha512), `cpu: ["x64"]`, `os: ["darwin"]`, `optional: true`.
- No `node_modules` folder appeared: npm skips an optional package whose cpu does not match, but still records it in the lock. So the plain
  install works on the arm64 runner and `--cpu=x64 --os=darwin` is not needed (decision 2057, P5, does not apply): the bump installs the x64 twin with the
  same flags as the arm64 one.
- Note: npm also lists the package under the lock root's `dependencies` next to `optionalDependencies`. The smoke of slice 182 showed the same in the repo's own lock, for whichever
  platform-skipped install runs last (before slice 182 the arm64 alias sat there the same way); package.json is not affected. `npm ci --dry-run --ignore-scripts` passes on such a lock
  for arm64, `--cpu=x64 --os=darwin` and `--cpu=x64 --os=win32`.

## Dynamic tools, live (slices 213 and 214; `node out/probe/codex-tools.cjs --live-tools <scratch>`, run by waldo on 2026-12-23, `@openai/codex` 0.178.0-darwin-arm64 as installed, his ChatGPT account on a scratch `CODEX_HOME`)

This is the live check the notes of slice 78a did not have.

- **T1 PASS: a dynamic tool call comes back and its answer is taken.** `thread/start` with one dynamic tool `fx_report` and the prompt `Call the tool fx_report with news false, then say done.`: one `item/tool/call` arrived with the params `arguments`, `callId`, `namespace`, `supportedResultFormat`, `threadId`, `tool`, `turnId` and the argument `news: false`; the answer `{ contentItems: [{ type: 'inputText', text: 'ok' }], success: true }` was followed by a turn with status `completed`.
- **O1 PASS: `thread/start` takes 30 dynamic tools and `developerInstructions` of 60,000 characters.**
- **O2 PASS: nothing of that is cut off.** Asked `What is the word?`, the model called `fx_tool_30` (the last tool) once with `PINEAPPLE` (named in the last line of the instructions), and no other tool.
- **T2 CALLED (informational): after `thread/resume` on a fresh server without `dynamicTools`, `fx_report` was still called once.** One run; Dozer passes the tools only on thread/start; a call after a resume is still answered (runner.ts linksOn stays true), but the model is not told the tools (slice 218).
- The mode signs the scratch home out again after the checks.

## Operators on Codex (slice 214a; as built, [not verified live beyond the checks above])

- An operator's text (its name line and instructions, the memory block, the reach block) is appended to `developerInstructions` through `codexSetupFor`, after the setup's own text and before the sentence of the link tools. `thread/resume` sends the setup's instructions, so a reopened thread gets the current text.
- The 20 tools of an operator (9 memory, 11 reach) are `dynamicTools` of `thread/start` beside the link tools, under bare names. A call goes to the handlers of the Claude servers (cards included); the answer is `{ contentItems: [{ type: 'inputText', text }], success }` as for the link tools.
- `thread/resume` is sent without `dynamicTools`, so Dozer tells the user that the tools are off in a reopened conversation (decision P6 of slice 214). The one run of T2 above called a tool after a resume without the list; that is not relied on.
- Codex sends Dozer no request for a read, so nothing makes the memory folder readable: a file in the inbox that is not text answers `<name> is not text and cannot be read here.`
