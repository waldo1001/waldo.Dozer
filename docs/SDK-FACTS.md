# Verified facts: Agent SDK 0.3.318, Claude Code CLI 2.1.318, config files

Everything here was read from `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts` (line numbers below),
from the installed CLI's `--help`, from code.claude.com docs, or from real files on waldo's Mac, on 2026-11-05.
When the SDK version changes, re-verify the line references before trusting them. Never build on memory of the SDK.

## Starting a session

- `query({ prompt, options })` returns a `Query` (sdk.d.ts:3371). `prompt` is a string for one turn or an
  `AsyncIterable<SDKUserMessage>` for a live session that stays open across turns. Dozer always uses the
  iterable: one `query()` per Dozer session, pushing each user message into the iterable.
- `SDKUserMessage` (sdk.d.ts:6655): `{ type: 'user', message: { role: 'user', content: string | ContentBlockParam[] }, parent_tool_use_id: null, session_id: string }`.
  Attachments go in as content blocks (image or document) next to the text block. Checked against `@anthropic-ai/sdk` 1.5.0
  `messages.d.ts` (decision 79): image `{ type: 'image', source: { type: 'base64', media_type: 'image/png'|'image/jpeg'|'image/gif'|'image/webp', data } }`;
  PDF `{ type: 'document', title?, source: { type: 'base64', media_type: 'application/pdf', data } }`. Types only: no real model call has accepted them yet.
- Useful `Options` (sdk.d.ts: Options type): `cwd`, `env`, `pathToClaudeCodeExecutable`, `canUseTool`,
  `includePartialMessages`, `permissionMode`, `model`, `resume`, `sessionId`, `forkSession`, `settings`,
  `settingSources`, `abortController`, `stderr`, `title`, `maxTurns`, `persistSession`, `onUserDialog`.
- `Query` methods (sdk.d.ts:2974 onward): `interrupt()`, `setPermissionMode(mode)`, `setModel(model?)`,
  `supportedModels()`, `supportedCommands()`, `accountInfo()`, `initializationResult()`, `close()`.
- `initializationResult()` resolves with `commands`, `agents`, `models`, `account` (AccountInfo, sdk.d.ts:23:
  `email?`, `organization?`, `subscriptionType?`, `apiProvider?`), `output_style`.

## env option

`options.env` REPLACES the child environment; nothing is merged from `process.env` (sdk.d.ts:1724, docs
"Options" table). Build it with `buildSessionEnv()` in `src/main/profiles/env.ts`, which sets
`CLAUDE_CONFIG_DIR` and keeps only HOME, USER, PATH, SHELL and a few locale variables.

## Auth precedence (docs: authentication)

Above the subscription login, in order: cloud provider variables (`CLAUDE_CODE_USE_BEDROCK|VERTEX|FOUNDRY`),
`ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_API_KEY`, `apiKeyHelper` (a settings key), `CLAUDE_CODE_OAUTH_TOKEN`,
Anthropic profiles (`ANTHROPIC_PROFILE`, federation variables). The env builder scrubs all variables.
`apiKeyHelper` cannot be scrubbed from the env: the health check reads the resolved settings and warns.

Keychain: on macOS the login lives in the Keychain, keyed to the config dir. Item "Claude Code-credentials"
for the plain default, "Claude Code-credentials-<hash>" for each `CLAUDE_CONFIG_DIR`. `~/.claude` is logged
in only with `CLAUDE_CONFIG_DIR=$HOME/.claude` set (decision 41).

## CLI commands Dozer runs (bundled binary, with the profile env)

| Purpose | Command | Output |
|---|---|---|
| Account check | `claude auth status --json` | `{ loggedIn, authMethod ('claude.ai' or 'none'), apiProvider, configDirectory, projectsDirectory, email?, orgName?, subscriptionType?, loginExpiresAt? }` |
| Login | `claude auth login --claudeai` (also `--email <email>` to prefill) | Opens the browser; exits when done |
| Logout | `claude auth logout` | |
| Servers | `claude mcp list` (human text), `claude mcp get <name>` | Text; parse names from `list` lines "name: ..." or read the config file (below) |
| Add server | `claude mcp add-json <name> '<json>' --scope user` | Writes to the config dir's `.claude.json`. Dozer does not run it (decision 113): it is the terminal hint for a server that needs a login |
| Version | `claude --version` | `2.1.318 (Claude Code)` |

### Login output and stdin (verified 2026-11-05, CLI 2.1.318)

Read, not run: `claude auth login --help` (options `--claudeai`, `--console`, `--email <email>`, `--sso`; nothing about stdin), the
authentication page at code.claude.com (browser login, "If the browser doesn't open automatically, press `c` to copy the login URL",
"If your browser shows a login code instead of redirecting back after you sign in, paste it into the terminal at the
`Paste code here if prompted` prompt"), and the JavaScript of the `authLogin` handler, which is stored as plain text inside the
binary (`strings -a .../claude-agent-sdk-darwin-arm64/claude`, search `Paste code here if prompted`). No real login was started.

- Output, with stdout and stdin piped (not a TTY): `Opening browser to sign in…` newline, then
  `If the browser didn't open, visit: <url>` newline, then `Paste code here if prompted > ` WITHOUT a newline (a prompt).
  On success `Login successful.` and exit 0. The URL is the first `https://` URL in the output (an `https://claude.ai/oauth/authorize?...` link
  with the OAuth state in its query). It is written through a hyperlink helper that only wraps it in an OSC 8 escape when stdout is a TTY
  or the terminal is detected as supporting links; with a pipe it is plain text. `extractSignInUrl` (src/shared/loginUrl.ts) strips
  escapes anyway.
- stdin: the handler opens `readline` on `process.stdin` before the flow starts, whatever the stdin kind. Each line is split at `#`
  (`code#state`); a line without both parts prints `Invalid code. Please make sure the full code was copied.` to stderr and the
  login keeps waiting; a valid line is handed to the OAuth flow (`handleManualAuthCodeInput`) and finishes the login without the
  browser callback. So the code the browser shows has the form `code#state` and is accepted as ONE line on stdin. Dozer writes
  `code\n` and nothing else.
- stdin closing (EOF) does not end the login unless stdin is a TTY whose local callback listener could not start (then it fails with
  "Input ended before a code was pasted", exit 130). With `stdio: 'ignore'` the CLI therefore still ran, but no code could ever reach it.
- A login that nobody ends keeps running (a callback listener and the flow wait for the browser): it is NOT tied to the parent. Two
  `claude auth login --claudeai` processes were found orphaned (parent pid 1) after app restarts, each started by a separate run of the
  app (log lines "login started" 70 s apart, each right after an app start); they are why Dozer kills its login process on cancel,
  on closing the sheet and on quit.
- Not verified (needs a real login): that the browser really shows `code#state` for an account that cannot be redirected back, and what
  the CLI prints on a successful manual code. The fake used by the smoke test (`DOZER_FAKE_LOGIN=1`) follows the strings above.

## Config files per config dir

| Path | Content | Dozer |
|---|---|---|
| `<dir>/.credentials.json` or Keychain | login | never read, never linked |
| `<dir>/.claude.json` (when CLAUDE_CONFIG_DIR is set), `~/.claude.json` (when unset) | user-scope MCP servers under `mcpServers`, per-project trust under `projects`, account state | read for MCP names only; never written except through `claude mcp` |
| `<dir>/settings.json` | user settings, incl. `env`, `permissions`, `hooks`, `enabledPlugins`, `cleanupPeriodDays` | linkable (decision 11); written only by decision 31 |
| `<dir>/skills`, `agents`, `commands`, `plugins`, `CLAUDE.md` | linkable | symlink whole entries (verified: skills, commands and agents load through whole-folder links and item links; plugin installs keep the links) |
| `<dir>/projects/<slug>/<session>.jsonl` | transcripts | read and copied by the archive; never modified |
| `<dir>/projects/<slug>/<session>/subagents/*.jsonl`, `tool-results/`, `mcp-tasks/` | per-session extras | copied with the session |

Project slug = the absolute project path with every `/` and `.` replaced by `-` (observed:
`/Users/waldo/SourceCode/Community/waldo.Claunes` → `-Users-waldo-SourceCode-Community-waldo-Claunes`).
Not spec, so slice 09 resolves the project path from the `cwd` field inside the transcript, not from the slug.

`cleanupPeriodDays`: default 30, "any file" scope, background sweep at session start, minimum 1 (docs: settings
reference). On waldo's Mac 1,040 transcripts older than 30 days survive with no setting: unexplained, so the
archive never assumes either behaviour.

## Message shapes the session manager reads

`SDKMessage` union (sdk.d.ts:5644). The manager handles these and ignores the rest by `type`/`subtype`:

| Message | Fields used | Chat event |
|---|---|---|
| `system` / `init` (sdk.d.ts:6310) | `session_id`, `model`, `tools`, `claude_code_version`, `mcp_servers` | `session_init` |
| `stream_event` (sdk.d.ts:5805), only with `includePartialMessages: true` | `event.type === 'content_block_delta'`, `event.index`, `event.delta.type` (`text_delta` or `thinking_delta`), `event.delta.text` / `.thinking` | `text_delta`, `thinking_delta` |
| `assistant` (sdk.d.ts:3737) | `message.id`, `message.model`, `message.content[]` blocks of type `text`, `thinking`, `tool_use` | `assistant_message` (replaces deltas of the same message id) |
| `user` with `tool_result` blocks (sdk.d.ts:6655) | `message.content[].tool_use_id`, `.content` (string or blocks), `.is_error` | `tool_result` |
| `result` success (sdk.d.ts:6070) | `num_turns`, `total_cost_usd`, `duration_ms` | `turn_result` success, status `turn_finished` |
| `result` error (sdk.d.ts:5996) | `subtype`, `errors[]`, `is_error` | `turn_result` failure, status `turn_failed` |
| `system` / `session_state_changed` (sdk.d.ts:6237) | `state: 'idle' | 'running' | 'requires_action'` | informational only; the manager's own state machine is the source of truth |
| `system` / `status` (sdk.d.ts:6292) | `permissionMode?` | updates the summary's permission mode |

Messages from subagents carry `parent_tool_use_id !== null`; render them inside the parent tool card (slice 07),
collapsed.

## Permissions and questions

- `canUseTool(toolName, input, options)` (sdk.d.ts:228): `options.signal`, `options.suggestions?`
  (`PermissionUpdate[]`), `options.blockedPath?`, `options.decisionReason?`, `options.toolUseID?`.
- Return `PermissionResult` (sdk.d.ts:2616): `{ behavior: 'allow', updatedInput?, updatedPermissions? }` or
  `{ behavior: 'deny', message, interrupt? }`.
- "Allow for this session": return `updatedPermissions: options.suggestions` filtered to
  `destination === 'session'` (decision 21). Never pass `userSettings`, `projectSettings` or `localSettings`.
- `AskUserQuestion` arrives through `canUseTool` with `toolName === 'AskUserQuestion'` and
  `input.questions[]` (each: `question`, `header`, `options[{label, description}]`, `multiSelect`). Answer with
  `{ behavior: 'allow', updatedInput: { ...input, answers: { [question]: 'label' } } }` (docs: user-input).
  Verify the exact `answers` shape in slice 06 with one real call and record it here.
- Deny with a note: `{ behavior: 'deny', message: note }`; the model sees the message.
- Permission modes (sdk.d.ts:2593): `default`, `acceptEdits`, `bypassPermissions`, `plan`, `dontAsk`, `auto`.
  Dozer never offers `bypassPermissions`.

## Session files and the SDK session API

- `listSessions({ dir?, limit?, offset? })` (sdk.d.ts:1151) and `getSessionInfo(id)` return `SDKSessionInfo`
  (sdk.d.ts:6195): `sessionId`, `summary`, `lastModified`, `fileSize?`, `customTitle?`, `firstPrompt?`, `gitBranch?`.
  They read the config dir of the current process env, so call them with `CLAUDE_CONFIG_DIR` set per profile,
  or parse transcripts directly (slice 10 parses; it must not depend on the SDK reading the right dir).
- `getSessionMessages(id, { dir? })` (sdk.d.ts:936) returns `SessionMessage[]`: `type`, `uuid`, `session_id`, `message`, `parent_tool_use_id`.
- `renameSession(id, title, { dir? })` (sdk.d.ts:3382) appends a `custom-title` line to the transcript.

## Transcript JSONL (observed on a 2.1.318 session)

One JSON object per line. `type` values seen: `user`, `assistant`, `system`, `attachment`, `queue-operation`,
`custom-title`, `last-prompt`, `agent-name`, `tools-used`, `file-history-snapshot`, `file-history-delta`,
`api-request`, `api-request-blob`, `api-request-shape`, `atis-latch`.
Fields of `user` and `assistant` lines: `uuid`, `parentUuid`, `sessionId`, `timestamp`, `cwd`, `gitBranch`,
`version`, `isSidechain`, `message` (the API message: `role`, `content`), plus for user lines `toolUseResult`
when the content is a tool result. The first `user` line with `isSidechain: false` and string content is the
first prompt. `custom-title` lines carry `customTitle`. Unknown types must be ignored, not rejected.
- A fork (`resume` + `forkSession` + `sessionId`) writes the whole conversation into the new `<newId>.jsonl`, every line with the new
  `sessionId`: observed read-only on two continuations on waldo's Mac (2026-11-05; `turns` 1 in Claunes; 142 and 112 lines, 26 and 20
  `user` lines, one distinct `sessionId` each).

## Settings precedence (docs: settings)

Managed > `--settings` / SDK `settings` option > project local > shared project > user. A session-level
`settings` override with `env.CLAUDE_CODE_ENABLE_TELEMETRY = '0'` stopped the OTel export that user settings
enabled (phase 0 probe). `permissions.allow` lists merge across files.

## `claude mcp add-json` (verified by slice 04, 2026-11-05, CLI 2.1.318)

`claude mcp add-json <name> '<json>' --scope user` run through the bundled binary with only `CLAUDE_CONFIG_DIR=<dir>` set
(scrubbed env) exits 0 and writes `<dir>/.claude.json` with `mcpServers.<name>` holding the JSON as given (env and headers
intact), creating the file and a `backups/` folder in an empty config dir. Nothing outside `<dir>` was written. The command
passes the JSON as an argument, so it is visible in the process list while it runs.

## Account extensions (slice 19a; CLI 2.1.318, SDK 0.3.318, observed 2026-11-05 with `scripts/probe-account-install.ts`)

Fixtures only: a local-path marketplace, a scratch HOME, TMPDIR and config dir, the env of `buildSessionEnv()`, no Claude login, no model call. Every P-1 and P-4
CLI command ran with the network denied (macOS `sandbox-exec`, `(deny network*)`); the P-2 sessions and the P-3 steps did not (the fixture OAuth server is on localhost).
Every CLI step ran with a stub `security` first on PATH (see P-3, "Storage"), so the real keychain was never called. The probe's checks pass on every run in its default
mode. Everything below is observed unless it says "read".

**P-1: `claude plugin ...` under `CLAUDE_CONFIG_DIR=<dir>`**
- `plugin marketplace add <path> --json`, `plugin install <id> --json`, `plugin uninstall <id> --json`, `plugin list [--available] --json`,
  `plugin marketplace list --json` and `plugin configure ... --json` all work without a TTY, **logged out**, with stdin closed. They wrote **nothing outside the
  config dir** (scratch HOME, TMPDIR, the fixture folders and the cwd compared before and after). A local marketplace needs no network: all of these commands, `list --available --json`
  included, work with the network denied, and the listing then holds only the fixture marketplace. (The CLI still tries its telemetry: `telemetry/1p_failed_events.*.json` appears in the config dir.
  An exploratory run with the network allowed also listed the CLI's built-in `anthropic-plugin-directory` and cached it under `<dir>/plugins/`, so a listing may use the network; it only runs on a user action.)
- Files in the config dir after marketplace add and install: `settings.json` (`extraKnownMarketplaces.<name>.source`, `enabledPlugins.<id>: true`),
  `plugins/known_marketplaces.json`, `plugins/installed_plugins.json`, `plugins/cache/<marketplace>/<plugin>/<version>/`, `plugins/.last_inuse_sweep`,
  `.claude.json` and `backups/`, `telemetry/1p_failed_events.*.json`.
- `installed_plugins.json` is `{ version: 2, plugins: { "<name>@<marketplace>": [ { scope: "user", installPath, version, installedAt, lastUpdated } ] } }`;
  a command-source plugin has two more keys, `sourceCommand` and `sourceProducerPath`. The real `installedPlugins` reader (`src/main/setups/options.ts`,
  called through `sessionSetupContent` with `sourceDir` = the account dir) passes exactly that `installPath`. **The reader matches the shape; only a `sourceDir`
  parameter is needed.** `plugin list --json` entries: `id, version, scope, enabled, installPath, readFromFolder, folderVersion, installedAt, lastUpdated,
  mcpServers?, projectEnabled, hasUserConfig`. `list --available --json`: `{ installed: [...], available: [ { pluginId, name, description, marketplaceName, version?,
  source } ] }` where `source` is a string (relative path) or an object (`{ source: 'command', command }`, `url`, `git-subdir`, ...).
- `--json` prints **one JSON line as the last line of stdout**; on a refusal stdout holds human lines before it and stderr repeats the message. Parse the last
  stdout line that starts with `{`. Install result: `{ command, outcome: 'ok'|'failed', plugin, pluginId, scope, message, failureCode?, shownCommand? }`.
  `plugin install` with an option not set adds "1 userConfig option not yet set" to `message`; it still succeeds.
- A marketplace-declared command (`source: { source: 'command', command }`): `install --json` exits **1**, `outcome: 'failed'`, `failureCode: 'command_source_refused'`,
  `shownCommand: { kind: 'command_source', pluginId, command, mode: 'copy', catalogRevision, sha256 }`; the command did not run. The `sha256` is the same on a second
  run. `--accept-command <sha256>` with the shown value installs it (exit 0). A wrong value is refused again with `shownCommand.acceptCommandMatched: false`.
  **`--accept-command` is ignored when the env carries `CLAUDECODE`**: it prints "--accept-command is ignored inside a Claude Code session" and refuses even with the right
  sha256. So the env must come from `buildSessionEnv()` (it scrubs `CLAUDECODE*`); a plain `process.env` of a session started from Claude Code breaks installs of these plugins.
- `uninstall --json` exits 0 and removes the `enabledPlugins` entry and the `installed_plugins.json` entry; it leaves `pluginConfigs: {}` in `settings.json`.
- Install of a plugin from a **remote** marketplace (git, GitHub) is not probed: it needs the network and git; the PATH of `buildSessionEnv` decides whether git is found.

**P-2: the installed plugin in a session**
- A plugin passed as `plugins: [{ type: 'local', path: <installPath> }]` (`pluginDelivery: 'initialize'`, `settingSources: ['project','local']`) loads: its command is listed
  as `fx-plugin:fx-cmd`, `plugins_applied` is true, and its MCP server (`plugin:fx-plugin:fx-server`) starts with `CLAUDE_CONFIG_DIR` set to the account dir and
  `CLAUDE_PLUGIN_ROOT` to the install path. No login is needed.
- **A `userConfig` value saved by `claude plugin configure` does NOT reach it**, with or without the account's user settings source: `${user_config.greeting}` was the empty
  string in the production variant, in a control with `settingSources: ['user','project','local']`, and with `pluginConfigs` keyed by the marketplace id injected through `settings`.
  Cause (read in the CLI): a plugin passed by path is an `@inline` plugin, so its id is `<name>@inline` ("name@inline for --plugin-dir" in the CLI's own schema text), not `<name>@<marketplace>`.
  **It does resolve when `pluginConfigs: { "<name>@inline": { options: { <key>: <value> } } }` is part of the `settings` the session gets** (the value was `hello`). A plugin with
  no value anywhere starts and sees an empty string for the option.
- Every path-loaded plugin is `<name>@inline` (read in the CLI), whatever marketplace it came from. Two plugins with the same name from different marketplaces on one account collide in `pluginConfigs`
  (one `<name>@inline` key) and in the session's plugin dedupe; 19c must refuse, or disambiguate, a second install of a name that is already installed from another marketplace.
- Consequence for 19c: read-only, take the non-sensitive `pluginConfigs[<id>].options` of the account's `settings.json` and put them under `<name>@inline` into the session settings (the run file of decision 80, 0600). Sensitive options (the schema says `sensitive: true`) are
  stored by the CLI in the keychain; **not probed** (a write would leave the config dir), so plugins that need one get a terminal hint.

**P-3: `claude mcp login <name> [--no-browser]` against a fixture OAuth `http` server (401 with `WWW-Authenticate: Bearer resource_metadata=...`, discovery, dynamic client registration, token endpoint)**
- A server that is only in a `.mcp.json` of the cwd **cannot be logged in to**: "`<name>` is from .mcp.json and awaiting approval. Run `claude` in this directory to review it first." A
  `.claude/settings.json` or `settings.local.json` with `enabledMcpjsonServers` or `enableAllProjectMcpServers` in that cwd does not approve it. `mcp login` has no `--mcp-config` option, so a server
  that only arrives through `--mcp-config` (every Dozer server) is unknown to it.
- A server registered with `claude mcp add-json <name> '{"type":"http","url":...}' --scope user` (no env, no headers, so no secret in argv) **can** be logged in to.
- **It needs a TTY, also with `--no-browser`**: over pipes it exits 1 with "stdin isn't a terminal, so authentication can't be completed here". In a pty it prints the authorization URL
  (`client_id, code_challenge, code_challenge_method, redirect_uri (http://localhost:<port>/callback), resource, response_type, state`), waits, and accepts the redirect URL pasted
  into the pty (`<redirect_uri>?code=...&state=...`), then prints "Authenticated with <name>". The probe drives it with python3's `pty`; slice 24's node-pty is the in-app way.
- Before the login a session with `--mcp-config` of that server shows `needs-auth`. After a finished login the same config through `--mcp-config` shows **`connected`**, and a session
  without `--mcp-config` does not list the server at all (the user-scope entry stays unloaded, decision 63). So **tokens apply to a server that arrives through `--mcp-config` with the same name and
  URL** (other combinations, such as the same URL under another name or with headers, are not probed), and the account's `.claude.json` entry exists only to run the login.
- Storage (the CLI's secure storage; read in the CLI, then observed): the CLI runs `security` through **PATH** (not an absolute path): the macOS keychain is primary, a plaintext
  `<dir>/.credentials.json` (mode 0600) is the fallback when `security` fails; the service name is `Claude Code-credentials-<first 8 hex of sha256(config dir)>`, so every config dir has its own item
  (never the unsuffixed `Claude Code-credentials`, which is the real default login). With the real `security` under a scratch HOME (no default keychain) the CLI got a "Keychain Not Found" dialog
  on the desktop and the login was flaky (it gives `security` 2 s and, read in the code, a timeout skips the fallback; "Existing OAuth client information is required when exchanging an authorization code").
  With a **stub `security` that exits 44 (item not found) first on PATH, the login is deterministic**: it finished on the first try, the CLI wrote `<config dir>/.credentials.json` (0600), a session
  with `--mcp-config` went from `needs-auth` to `connected`, and the stub was called about a hundred times (`find-generic-password` and `-i`; a stub exiting 1 breaks the writes, so the probe uses 44).
  Not observed: the real keychain. `probe-account-install.ts <scratch> --real-home` is waldo's manual check M1 (the real HOME and `security` only for the login and the sessions after it).
  Under `--real-home`, P-3 steps (b) and (c) (the status before the login, `add-json`) still run with the stub `security`, so a registered OAuth client sits in the plaintext `<cfg>/.credentials.json` and the
  real-keychain login starts without it: an "Existing OAuth client information is required" failure in M1 may come from the probe, not from the keychain.
- A client registration happens once per login target: a login after the client is stored reuses it, so a check for `POST /register` must look at all of P-3, not at one login.
- An OAuth server registered this way and then removed from Dozer's file keeps its tokens in that storage.
- Sessions (not the install commands) write their MCP logs to `<HOME>/Library/Caches/claude-cli-nodejs/<cwd slug>/mcp-logs-<server>/`, outside the config dir; with the real HOME that is
  `~/Library/Caches/claude-cli-nodejs`.
- **Interactive sign-in to a project .mcp.json OAuth server (observed, waldo, 2026-11-24, real keychain).** CLAUDE_CONFIG_DIR=<account dir> claude in the session folder, /mcp, the server, Authenticate, browser callback on the server's callbackPort: signed in. The running Claunes session on that account and folder showed the server connected at its next tool search, without a restart (claunes://session/72ef4278-5ec2-4df7-bc42-620c049fcf37). Slice 96 builds its Sign in button on this route.

**P-4: `claude plugin configure <id> --values-stdin [--json]`**
- Takes a JSON object of single-line strings from stdin and saves the non-sensitive ones to `<dir>/settings.json` under `pluginConfigs.<id>.options`; stdout `{ pluginId, displayName, saved: [...], unconfigured: [...] }`,
  exit 0. Empty or invalid stdin: exit 1, stderr "The input on stdin isn't a JSON object of strings". An unknown key: exit 1, stdout `{ ..., refused: { message: 'This plugin has no option "x". Known options: ...' } }`.
  No value travels in argv. `configure <id> --json` without stdin prints `{ pluginId, displayName, schema, inputs, choices, configured, unconfigured }` and **prints the saved values** (`inputs`),
  so its output must never be logged. The schema carries `type, title, description, required, sensitive`.
- The sensitive path (keychain) is not probed.

**Spec lines this changes** (`docs/slices/19-account-extensions.md`, 19b/19c unless noted):
1. 19c `userConfig` (spec "only per P-2 and P-4, through stdin"): supported for non-sensitive options through `settings.pluginConfigs[<name>@inline]`, saved with `--values-stdin`; sensitive options get a terminal hint.
   Two plugins of one name from different marketplaces collide (P-2).
2. P-3, the spec's first fallback applies: an OAuth-only account server (no env, no headers) is also registered with `claude mcp add-json --scope user`, only so that `claude mcp login` knows it. Record this
   exception to "`.claude.json` stays out" in the decision 19b numbers. The tokens apply through `--mcp-config` (same name, type, URL and headers; corrected by slice 154, see "MCP login and headers (slice 154)" below: with the original wording "same name and URL" a server with headers never found its login).
3. `mcpLogin(accountId, name): Promise<void>` (spec `:143`) cannot stay as written: the login needs a pty plus a pasted redirect URL (or a browser callback on a local port), so it is an interactive flow, not a promise.
   Its shape is waldo's decision for 19b.
4. 19b's Authenticate depends on slice 24's pty: 24a (main, node-pty) is done, 24b (renderer) is todo. Without a pty the hint "authenticate in a terminal" is all there is.
5. 19b Remove must also run `claude mcp remove <name> --scope user` for a server that was registered with `add-json` (so `.claude.json` does not keep a stale entry); the tokens stay in the secure storage (keychain or `.credentials.json`)
   either way, and Remove cannot clear them.
6. The "MCP storage" row's accepted cost ("a terminal `claude` on that config dir doesn't see these servers") no longer holds for OAuth-only servers: they are also in the account's `.claude.json`, so a terminal `claude` sees them.
7. 19c install: an install needs **no login** (answered: all of P-1 ran logged out). The installed list needs no CLI call; "Show available" works with the network denied for a local marketplace and may use the network otherwise.
8. 19c commands: parse the last JSON line of stdout; the env must be `buildSessionEnv()` (else `--accept-command` is ignored).
9. `claude mcp add-json` takes the whole config as an argument, so the **URL lands in argv**: a URL with userinfo (`https://token@host/...`) or a query string (may carry a token) must be refused for an account server that goes this route (decision 80).
10. `17-right-panel.md`: the default hint "Authenticate this server in a terminal with `claude mcp` for this account" does not work for a server that only arrives through `--mcp-config` (`mcp login` does not know it); the hint now says so.

**How slice 19b took these** (decisions 113 and 114, chosen by the session on waldo's delegation, 2026-11-06): items 2, 3, 4, 5 and 6 fall away for 19b. There is no `mcpLogin` and no Authenticate
button; Dozer neither runs `add-json` nor `mcp login`, so it writes no `.claude.json` and Remove has no `claude mcp remove` to run. A server that needs a login gets the terminal hint with the two
commands (`needsAuthHint` in `src/renderer/src/accounts/extensions.ts`, reused by 17c). Item 9: Dozer puts no URL on any command line; input refuses userinfo in a server URL, and a query string is
allowed but counts as holding secrets and stays out of the hint. Observed in the 19b smoke: `claude auth status` (the account monitor) writes a `.claude.json` (no `mcpServers`) into a logged-out account dir; that is the CLI, not Dozer.
A session whose profile is gone gets no account servers (no secrets are loaded for a session without a profile); `17-right-panel.md:169` ("profile gone → the account's servers only") must be corrected when slice 17 is released.

**How slice 19c took these** (decisions 115, 116 and 117, 2026-11-06; observed in the 19c smoke on a built test copy with the bundled CLI 2.1.318, a fake `SHELL` that printed a PATH with a stub `security` (exit 44) first, a scratch HOME and a local fixture marketplace): items 1, 7 and 8 are
implemented as written. Two things differ from the 19a text and are fixed in `src/main/plugins/accountPlugins.ts`:
- **`--json` is not always one line.** `plugin install`, `plugin uninstall` and `plugin marketplace add` print one JSON line as the last line of stdout, but `plugin list --available --json`,
  `plugin list --json` and `plugin configure <id> --json` print **indented JSON over many lines**. The reader takes the last single-line object, else the object that starts at a line beginning with `{`
  and runs to the end of the output.
- `plugin list --available --json` run by the app (network allowed) also lists the CLI's built-in `anthropic-plugin-directory` next to the local fixture (about 1.2 MB of JSON): the listing is a network
  action of `claude` and only runs on the button "Show available" (the sheet says so).
Also observed: `plugin install` of a marketplace-declared command plugin with `--accept-command <sha256>` from the shown `shownCommand` installs it (version `0.1.0-<hash>`); `configure <id> --values-stdin --json` wrote
`pluginConfigs.<id>.options.greeting` to the account's `settings.json`; a session of a profile on that account got both plugins by `installPath` and `pluginConfigs` in its `settings` (the fake's "run started" line lists the paths and
the settings key); the scratch HOME stayed empty (nothing written outside the account dir) and the hashes of `~/.claude/settings.json`, `~/.claude.json` and `~/.claude/plugins/installed_plugins.json` did not change.
Round 1 and 2 of 19c: the options schema is read from the installed plugin's own `<installPath>/.claude-plugin/plugin.json` `userConfig` (real path inside the account dir), not from `plugin configure <id> --json`,
because that command also prints the SAVED values (a sensitive one from the keychain). Observed by the reviewer with CLI 2.1.318: a marketplace entry with `strict: false` declares its `userConfig` in `marketplace.json` and
installs **no** `.claude-plugin/plugin.json`; Dozer then shows "This plugin declares no options of its own" with the terminal command (`configure --json` would show the schema). `plugin list --available --json` run by the app
omits plugins that are already installed from `available` (they are in `installed`). Plugin commands run in `<DOZER_HOME>/plugin-cwd` (empty, 0700), not the cwd of the app.
Not observed: a remote (git) marketplace, a plugin with a sensitive option set in a terminal, the real keychain (waldo's manual check).

## Observed in slice 03 (CLI 2.1.318, 2026-11-05)

- `claude auth status --json` for a logged-out config dir prints valid JSON (`loggedIn: false`, `authMethod: "none"`,
  `loginExpiresAt: null`) and **exits 1**. The JSON decides the state; a non-zero exit alone is not an error.
- For the real `~/.claude` run with `CLAUDE_CONFIG_DIR=$HOME/.claude`: `loggedIn: true`, `subscriptionType` set, but
  `email`, `orgName` and `orgId` are all `null`. So the account email may be missing even when logged in, and the
  account-changed check (decision 40) cannot fire for such a profile. Whether a fresh `claude auth login` into a
  Dozer profile fills them is a manual check (slice 03 final report).

## Observed in slice 06 (2026-11-05)

- Observed: a turn that cannot authenticate (the default profile's login reported `loggedIn: true` by `claude auth status`,
  but the OAuth refresh failed when a session ran) does not throw. The stream delivers `system/init`, an `assistant`
  message whose text is the error ("Failed to authenticate: OAuth session expired and could not be refreshed"), then a
  `result` with `is_error: true` and that text in `errors[]`. The manager shows it as `turn_failed` (status `error`).
  `claude auth status` therefore does not prove the login works; slice 03's health check should not rely on it alone.
- Not yet observed: the exact `answers` shape accepted by `AskUserQuestion`. The real run could not complete (expired
  login). The manager returns whatever `updatedInput` the UI passes in an `answer` reply, so the UI must send
  `{ ...input, answers: { [question]: 'label' } }` as in the docs until a real call confirms it.
- Resuming (sdk.d.ts:2171-2176): `options.sessionId` must not be combined with `resume` unless `forkSession` is set; with all three
  the fork takes the given id (verified by probe P-A, slice 22a). The manager passes `sessionId` for a new session and
  `resume` (the same id) when it restarts a finished one.

## AskUserQuestion answers (verified by slice 07 in sdk-tools.d.ts, not yet with a live call)

`AskUserQuestionOutput.answers` (sdk-tools.d.ts:3961) is `{ [question text]: string }`; a multi-select answer is the chosen
labels joined with ", ". The permission input accepts the same `answers` map (sdk-tools.d.ts:2676), plus optional
`annotations`. The chat pane's `buildAnswerInput` produces exactly this; slice 06 should confirm it once with a real call.

## Transcript line types and sizes (observed by slice 10, 2.1.x transcripts of 2026-11-05)

- More line types than the list above: `ai-title` (`aiTitle`, a generated title), `custom-title` (`customTitle`), `session-owner`
  (`accountUuid`, `organizationUuid`: the account that owned the session, which could attribute old transcripts exactly,
  not used yet), `mode`, `permission-mode`, `cost-state`. In the 5 files checked, `sessionId` in every line equals the file name; the index nevertheless takes the session id from the file name.
- Tool results: user lines whose `message.content` holds `tool_result` blocks carry `toolUseResult` too, as an object
  (mostly) or a string. The same text is in both, so the index reads the block and uses `toolUseResult` only as a fallback.
- Layout under `projects/<slug>/`: `<id>.jsonl` (main transcript), `<id>/subagents/agent-*.jsonl` and `<id>/tool-results/*`. On 2026-11-05, 787 of 9,243 files were main
  transcripts: 1.88 GB of 4.10 GB (46 %).
- Line sizes: of 451,131 lines in the main transcripts, 68 `user`/`assistant` lines were over 1 MB and the largest was
  5.6 MB; `JSON.parse` of that line took 2 ms. No line over 8 MB.

## ExitPlanMode and the pickers (slice 12; read from types in SDK 0.3.318, NOT observed with a live call)

- `ExitPlanModeInput` (sdk-tools.d.ts:839) declares only `allowedPrompts?: { tool: 'Bash'; prompt: string }[]` ("Deprecated: no longer used")
  and an index signature `[k: string]: unknown`. **No `plan` field is declared.** So the plan text is not guaranteed to be in
  the `canUseTool` input. The plan card reads `input.plan` when it is a non-empty string; otherwise it shows the newest plan file
  Claude wrote before the request (a `Write` to a `plans/*.md` path), else the last assistant text. Whether the real CLI puts the
  text in `input.plan` is a manual check on a real account.
- `ExitPlanModeOutput` (sdk-tools.d.ts:3387) is `{ plan: string | null; isAgent: boolean; filePath?: string; hasTaskTool?: boolean;
  planWasEdited?: boolean; awaitingLeaderApproval?: boolean; requestId?: string }`. `plan` is "the plan that was presented to the
  user", `filePath` is "where the plan was saved", `planWasEdited` is true when the user edited it in the CCR web UI or Ctrl+G. That
  is the tool *result*, not what `canUseTool` gets.
- The answer to the permission request is the ordinary `PermissionResult` (sdk.d.ts:2616). **Approve** = `{ behavior: 'allow',
  updatedInput: <copy of the input> }` (Dozer sends it as `{ kind: 'answer' }`, no `updatedPermissions`). **Keep planning** =
  `{ behavior: 'deny', message }`; the model sees the message and stays in plan mode. `PermissionUpdate` also has
  `{ type: 'setMode', mode, destination }` (sdk.d.ts:2651), which Dozer does not use: which mode the CLI returns to after an
  approved plan is not documented in the types. The summary follows the `system/status` message's `permissionMode`
  (`permissionModeOf`), so the header updates whatever the CLI picks.
- `ModelInfo` (sdk.d.ts:1458): `value`, `displayName`, `description` are required; `resolvedModel`, `supportsEffort`,
  `supportedEffortLevels`, `supportsAdaptiveThinking`, `supportsFastMode`, `supportsAutoMode` optional. `supportedModels()`
  (sdk.d.ts:3127) and `setModel(model?)` (sdk.d.ts:3010, "or undefined to use the default", streaming input mode only) are on `Query`.
  Observed logged out (scratch config dir, no prompt): rows `default`, `opus`, `fable`, `sonnet`, `haiku`, each with `resolvedModel`
  (`opus` → `claude-opus-5-5`). With a login the rows come from the account's model catalog, named after it ("Opus 5.5"): read from the
  cached catalog and the CLI's row builder, not from a live query, the newest of a family has its alias as `value` and older ones their
  full id. A stored full id can therefore differ from the `value` of the row that covers it; the picker matches on `resolvedModel` too.
  The picker drops a row with `value === 'default'` and has its own Default entry (`setModel(undefined)`).
- `Options.settings?: string | Settings` (sdk.d.ts:2309) accepts an object, which is how the telemetry override is passed
  (`{ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } }`, phase 0 probe in DECISIONS.md). A unit test pins it at session start and at resume.

## Setup injection (slice 14b, decision 63; SDK 0.3.318, CLI 2.1.318)

Options used, verified in `sdk.d.ts`: `env` (1737; replaces the environment), `additionalDirectories` (1607), `mcpServers`
(2034; in memory in the app, but the SDK writes it to argv: see "Command line versus control channel"), `plugins: SdkPluginConfig[]` (2112; `{ type: 'local', path }`, 5918), `settings: string | Settings` (2309;
an object is accepted), `settingSources: ('user' | 'project' | 'local')[]` (2361; "Must include 'project' to load CLAUDE.md
files"; `[]` disables filesystem settings), `strictMcpConfig` (2410, not used). `Query.initializationResult()` (3089),
`mcpServerStatus()` (3139) and `getContextUsage({ detail: 'summary' })` (3150; "without the per-category token-count
calls") answer from the local process, with no login and no prompt.

**Observed on fixtures** with `scripts/probe-setup-options.ts` (the real `sessionSetupOptions` and `ensureSetupDir` output; fixture
source dir, fixture account dir, fixture HOME; no login, no prompt, no model call; 2026-11-05):

- `plugins: [{ type: 'local', path: <setup> }]` where `<setup>` has `.claude-plugin/plugin.json` named `shared` and symlinks
  `skills`, `agents`, `commands`: the session lists `shared:shared-skill`, `shared:shared-cmd` (skills and commands both appear
  as commands) and the agent `shared:shared-agent`. A marketplace plugin passed by its `installPath` as a second local plugin
  loads under its own name (`fx-plugin:fx-cmd`).
- `settingSources: ['project', 'local']`: the account dir's own `skills/`, `agents/`, `commands/`, `CLAUDE.md`, `settings.json`
  (it sets `outputStyle: Learning`) and the `mcpServers` of its `.claude.json` are NOT loaded. With the user source on (control run)
  every one of them is: output style `Learning`, `account-skill`, `account-cmd`, `account-agent`, `account-mcp`, the account
  `CLAUDE.md` as a `User` memory file. So the fixture can detect a leak, and `strictMcpConfig` is not needed to keep account
  servers out (it would also drop servers that plugins bring).
- `settings` as an OBJECT carries the output style: `initializationResult().output_style` is `Explanatory` from the shared
  settings. `settings: {}` (nothing shared) is accepted; the style is then `default`.
- `mcpServers: { 'probe-mcp': ... }` shows up in `mcpServerStatus()` (status `failed` for the fixture command `/usr/bin/true`, which is
  not a server; it is listed, and the status of a real server is not part of this check).
- CLAUDE.md: the setup folder links `CLAUDE.md`; with `additionalDirectories: [<setup>]` and
  `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1` in `env`, `getContextUsage().memoryFiles` lists `<setup>/CLAUDE.md` (type `Project`).
- Two profiles on one account: the same `CLAUDE_CONFIG_DIR` with different setup folders gave different sets (the profile that
  shares nothing sees no `shared:` item, no plugin, no memory file, no server).

Dozer choices on top of that, all conservative and reversible (`src/main/setups/options.ts`):

- The injected copy of the shared `settings.json` drops `apiKeyHelper`, credential variables in `env` (the list in `env.ts`),
  `enabledPlugins` and `extraKnownMarketplaces`. A helper would outrank the login (decision 16); plugins are passed by
  `installPath`, and a marketplace entry could make the CLI fetch into the account dir. Everything else (hooks, permissions,
  `outputStyle`, `env`, `model` ...) passes unchanged.
- Marketplace plugins: `enabledPlugins` of the source `settings.json` set to `true` and present in
  `<source>/plugins/installed_plugins.json` (entry with scope `user`, else without a scope); a missing `installPath` is skipped
  with a logged warning.
- Title queries (`tools: []`, `maxTurns: 1`) get only the account env and the telemetry override, with `settingSources: []`: no
  setup, plugin, hook or MCP server starts for a title. A resume of a session whose profile was deleted gets the account env, the
  project's own settings and telemetry off, and a notice.
- `sessions` never run on a config dir that is, or is inside, `~/.claude` (decision 65), whatever record points there.

## Observed in slice 14a (CLI 2.1.318, packaged app, scratch `CLAUNES_HOME`, 2026-11-05)

- `claude auth status --json` run with `CLAUDE_CONFIG_DIR` set to a fresh EMPTY directory exits 1 with `loggedIn: false`, so the account is
  `needs_login`, and it creates `.claude.json`, `.claude.json.lock/` and `backups/` inside that directory. So an account folder
  is empty only until the first status check; those files are `claude`'s own writes, not Dozer's.

## Command line versus control channel (decision 80; SDK 0.3.318, read in `sdk.mjs`, `ProcessTransport.initialize()`; probe 2026-11-05)

Any local process can read the command line of `claude`; a secret there is exposed. Read from `node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs`
(minified; the build of the arguments is the function after `spawnLocalProcess`) and confirmed with `scripts/probe-argv-secrets.ts`
(a fixture; the command line of the one pid the probe started was searched for a FAKE secret; nothing else was listed).

| Option | Reaches the child as | Secret-safe |
|---|---|---|
| `mcpServers` (not type `sdk`) | `--mcp-config <JSON.stringify({ mcpServers })>` argument. No initialize or env delivery exists. `sdk`-type servers run in the SDK process: only their names go in the initialize request (`sdkMcpServers`) | no |
| `settings` as object | `--settings <JSON>` argument (the `Uy` helper: a value starting with `-` is glued with `=`) | no |
| `settings` as string | `--settings <string>` as it is; `V3e` treats `{...}` as inline JSON, anything else is a PATH. The CLI reads the file | yes (path only) |
| `managedSettings` | `--managed-settings <JSON>` argument | no (unused by Dozer) |
| `extraArgs` | `--<name> <value>` (`null` = bare flag), after everything else; `settings` is merged in here. `extraArgs: { 'mcp-config': '<path>' }` gives `--mcp-config <path>`; the CLI reads a file | yes (path only) |
| `plugins` | `--plugin-dir=<path>` per plugin (`pluginDelivery: 'argv'`, the default) | paths only, no secret |
| `plugins` + `pluginDelivery: 'initialize'` | `--await-initialize` only; the list is sent in the initialize request on stdin; `initializationResult().plugins_applied` says whether all loaded (true in the probe) | yes |
| `agents`, `systemPrompt`, `appendSystemPrompt`, `skills` (list), `title` | initialize request on stdin (`initConfig`); never argv | yes |
| `env` | the environment of the child (`spawn` `env`), not argv. Same-user visible only | not argv |
| `cwd`, `pathToClaudeCodeExecutable`, `abortController`, `stderr`, `canUseTool`, `hooks` | process attributes, callbacks or `--permission-prompt-tool=stdio` | yes |
| `additionalDirectories`, `settingSources`, `allowedTools`, `disallowedTools`, `tools`, `model`, `fallbackModel`, `permissionMode`, `resume`, `sessionId`, `maxTurns`, `persistSession`, `includePartialMessages`, `strictMcpConfig` | arguments (`--add-dir=...`, `--setting-sources=...`, ...); no secrets in them | n/a |

- `Query.setMcpServers()` (sdk.d.ts 3332) sends an `mcp_set_servers` control request after start. It is not used: the servers would
  be missing until it resolves, and the first turn can start before that. A file read at startup has no such window.
- `Query.applyFlagSettings()` (3065) also works after start but `env` of settings is applied at process start; not used.
- Probe result (fixtures, bundled CLI 2.1.318): inline options gave a command line with the FAKE secrets (`--settings {...}`,
  `--mcp-config {...}`); with `settings: <path>`, `extraArgs['mcp-config']: <path>` and `pluginDelivery: 'initialize'` the command
  line held no FAKE secret, the stdio MCP server connected with its `env`, the http server (header secret) was listed, the output style
  of the shared settings applied, the setup plugin and the marketplace plugin loaded and `plugins_applied` was true. The settings
  `env` also reached the MCP server process.
- The model of all this is `argvExposure()` in `src/main/setups/argv.ts`; `tests/argvSecrets.test.ts` pins SDK 0.3.318 and the
  minified snippets it mirrors, so an SDK bump must re-read this section.
- Not covered by anything above: an MCP server whose own `args` carry a secret is the user's config, visible in that server's argv.

## Continuing a session on another account (decision 90, probe of 2026-11-05, SDK 0.3.318, CLI 2.1.318)

`scripts/probe-account-handover.ts`, run on two logged-in test accounts in a scratch Claunes home (same email, two different
organizations, both Claude Team): a session on A (thinking on, one `Read` tool call) was copied, `<id>.jsonl` plus the `<id>/`
folder when present, into B's `projects/<same slug>/`, and resumed on B with `resume: <id>`, `forkSession: true`. All checks pass:
- B's turn succeeds and answers from the carried-over conversation (the file it came from was deleted first), so the CLI
  accepts a transcript written by another login, and signed thinking blocks from A's organization are accepted on B's.
- The fork gets a new id; its transcript is written only in B. A's transcript stays byte-identical; the copy in B too.
- `accountInfo()` on the query shows the process really runs on B's login (different organization).
- The forked transcript's `session-owner` lines are copied from A and B adds none, so after a handover `session-owner`
  names the wrong account: attribution must come from the config dir (or Dozer's own record), never from that line.
- Without a store, the SDK `sessionStore` resume is no alternative: it runs `claude` in a temporary config dir
  (`/tmp/claude-resume-*`) and copies `.credentials.json` there; a macOS Keychain login is keyed to the config dir and stays
  behind (`sdk.mjs`, `iJ`).
Not covered by the probe: a long session (prompt-cache misses on B's first turn), sub-agent and `tool-results/` folders (the
probe session had none), and a source session that is still running while it is copied.

### P-A and P-B (slice 22a, probe of 2026-11-05, same two test accounts)
- P-A: `resume: <id>`, `forkSession: true`, `sessionId: <fixedId>` together: the init `session_id` is `<fixedId>`, and
  `<fixedId>.jsonl` exists only in the target account dir.
- P-B: a source session that ran a subagent (`Agent` tool) has `<id>/subagents/`; copied with the transcript, the folder is
  byte-identical in the target (sha-256 over every file) and the resumed turn on the target succeeds. No `tool-results/`
  folder appeared in that session (not forced; it is copied the same way when present).
- `Query.close()` (SDK 0.3.318, `performCleanup`) signals the process; the message iterator ends before `waitForExit`. So "the stream ended" means
  the process was told to stop, not that it has exited (read from `sdk.mjs`, not probed). A handover (slice 22a) therefore waits for the stream
  end, then copies what the transcript holds, and refuses `send` on the source meanwhile.

## Handover between Claude and a local model (slice 186)

`scripts/probe-local-handover.ts` (slice 186d, M1), run by waldo on 2026-12-17 in Terminal: SDK 0.3.349, bundled `claude` 2.1.349. Claude
side: model `haiku` (`claude-haiku-5-5`) on a scratch login under `/private/tmp`. Local side: `qwen3.8:27b-mlx` on Ollama at
`http://waldomacmini2:11434`. The result for 186e:

```
PASS    toLocal  (thinking blocks: 1, signed: 1)
PASS    toClaude  (thinking blocks: 3, signed: 0)
PASS    roundTrip  (thinking blocks: 2, signed: 1)
RESULT toLocal=PASS toClaude=PASS roundTrip=PASS
```

- **toLocal:** a transcript with a thinking block signed by Anthropic, copied to a local account and resumed there, works. The
  local server takes the history with the foreign signature.
- **toClaude:** a transcript of the local model, with its unsigned thinking blocks, resumes on a Claude account. The probe
  cannot tell whether the CLI first got a 400 and retried without those blocks (P29: such a pass counts).
- **roundTrip:** a transcript with a Claude turn and a local turn goes back to Claude.
- **First run, same login, a few minutes earlier:** `toLocal=UNCLEAR toClaude=PASS roundTrip=UNCLEAR`. `claude-haiku-5-5` wrote
  no thinking block in that source turn (only `tool_use` and `text`), although the probe set
  `thinking: { type: 'enabled', budgetTokens: 2048 }`. So Haiku 5.5 does not think on every turn with that setting, and a probe
  that needs a thinking block may have to run twice.
- For 186e: `HANDOVER_DIRECTIONS` = `{ toLocal: true, toClaude: true }`.

## Terminal (slice 24a; probed 2026-11-05 with `scripts/probe-terminal.mjs`, macOS arm64, Electron 45.2.3, node-pty 1.1.0)

Probe: `ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron scripts/probe-terminal.mjs` (temp HOME with an empty `.zshrc`, temp cwd; no `claude`, no `~/.claude`).

- PT-1: `require('node-pty')` loads under `ELECTRON_RUN_AS_NODE=1 electron` (ABI 150). `npm install --save-exact` does NOT run the dependency's scripts under this npm (11.19: "install-scripts ... not yet
  covered by allowScripts"), so after it only `prebuilds/darwin-*/` exist and their `spawn-helper` has mode `0644`: `pty.spawn` then fails with `Error: posix_spawnp failed.`
  The project's `postinstall` (`electron-builder install-app-deps`) compiles node-pty from source for Electron into `build/Release/` (`pty.node`, `spawn-helper`, both `0755`, loaded first by node-pty's
  `loadNativeModule`). `package.json` `postinstall` therefore also runs `chmod +x node_modules/node-pty/prebuilds/darwin-*/spawn-helper node_modules/node-pty/build/Release/spawn-helper` (errors ignored), as a second line of defence.
- PT-2: node-pty passes `opts.env` and adds exactly `TERM` (from `name`) and `PWD` (the cwd). `PWD` is not a credential; the shell sets it anyway. No other name appears.
- PT-3: `pty.process` is `zsh` (not `-zsh`) for an idle `zsh -l`, `bash` for an idle bash, `sleep` while `sleep 2` runs, and `zsh` again after it. `basename(...).replace(/^-/, '')` covers both spellings.
- PT-4: a parent process that owns a pty running `zsh -l` + `sleep 100` and is SIGKILLed: the shell and the `sleep` are both gone within 2 s (the kernel hangs up the pty). P8 holds: no pid file needed.
- PT-5: `scripts/build-app-copy.sh --adhoc`: `app.asar.unpacked/node_modules/node-pty/{build/Release,prebuilds/darwin-arm64}/{pty.node,spawn-helper}` are real files, executable, `codesign -dv` says `Signature=adhoc`;
  `codesign --verify --deep --strict` passes; the built copy opened a zsh in a session folder (IPC `terminal.attach` + `terminal.run`). `prebuilds/darwin-x64/` and `prebuilds/win32-*/` are packaged too (`darwin-x64/spawn-helper` is not
  signed by the ad-hoc build). Not verified: a Developer ID signed and notarized build (waldo, M2).
- PT-7: `/bin/zsh` 5.9 prints `ESC[?2004h` before the prompt; a bracketed paste of `read x` + `echo "got=$x"` does not feed line 2 to `read` (the next typed line became `x`). `/bin/bash` 3.2 prints no `?2004h`;
  `PROMPT_COMMAND` printing the marker works (`ESC ] 6973 ; claunes-prompt BEL` seen).
- PT-6 (slice 24b, observed 2026-11-06): xterm 6.0.0 + addon-fit 0.11.0 render in the packaged test copy under the CSP (`default-src 'self'; style-src 'self' 'unsafe-inline'`): `.xterm-rows` shows the shell text, no CSP violation was logged (CDP `Log` entries and `securitypolicyviolation`), no CSP change needed. The DOM renderer only paints while the window is visible (a hidden window does not run `requestAnimationFrame`).

## Usage meter (slice 27; read from types and `sdk.mjs`, SDK 0.3.318)

Read from `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts` and `sdk.mjs` on 2026-11-05; the live values are not probed yet (probe PU-1, `scripts/probe-usage.ts`, M1 by waldo).

- `Query.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET(opts?: { skipBehaviors?: boolean }): Promise<SDKControlGetUsageResponse>`; documented
  "EXPERIMENTAL ... may change or be removed in any release" (`sdk.d.ts:3153-3172`). Dozer calls it in one place (`realSdkClient`) and parses the answer defensively in `src/main/usage/adapter.ts`.
- `skipBehaviors: true` sends `skip_behaviors: true` in a `get_usage` control request; the doc says it skips the scan of every transcript touched in 7 days, "for ... a usage meter" (`sdk.d.ts:4424-4431`). Always passed.
- The answer: `rate_limits_available: boolean` ("False when plan rate limits do not apply (API key, Bedrock, Vertex, or missing profile scope) - rate_limits will be null"), and
  `rate_limits: { five_hour?, seven_day?, seven_day_oauth_apps?, seven_day_opus?, seven_day_sonnet?: { utilization: number | null /* 0-100 */; resets_at: string | null /* ISO 8601 */ } | null; model_scoped?: { display_name; utilization; resets_at }[]; extra_usage? } | null` (`sdk.d.ts:4435-4527`).
- The Fable window is a `model_scoped` entry: "Per-model weekly windows from the server limits[] array, filtered by the overage-included-models allowlist"; `display_name` is the "Server-supplied label for the model bucket (e.g. 'Fable')" (`sdk.d.ts:4509-4519`). No key in the response is named for Fable. Live value unverified (PU-1).
- The `limits[]` form (`scope.model`, `kind`, `percent`, `severity`) is not in the `get_usage` answer; it is `SDKUsageReport.rate_limits.limits`, carried only as `usage_report` on the synthetic assistant message of a `/usage` command (`sdk.d.ts:3799-3803`, `6580-6640`). Claunes never sends `/usage`.
- `SDKRateLimitInfo.rateLimitType` is `'five_hour' | 'seven_day' | 'seven_day_opus' | 'seven_day_sonnet' | 'seven_day_overage_included' | 'overage'`; `utilization?: number` (scale not documented) (`sdk.d.ts:5959-5975`). The event is used as a refresh trigger only; its numbers are never shown.

## Observed in slice 21b (Electron 45.2.3, macOS, 2026-11-06)

- P-1, the default application menu (`npx electron scripts/probe-menu-accelerators.mjs --user-data-dir=<scratch>`; the app sets no menu): accelerators are Command+H (Hide), Command+Alt+H (Hide Others),
  CommandOrControl+Q, CommandOrControl+W (Close Window), CommandOrControl+Z / Shift+Z / X / C / V / A, Cmd+Option+Shift+V (Paste and Match Style), CmdOrCtrl+R (Reload), Shift+CmdOrCtrl+R (Force Reload),
  Alt+Command+I (Developer Tools), CommandOrControl+0 / Plus / - (zoom), Control+Command+F (full screen), CommandOrControl+M (Minimize). None of B11's keys (Ctrl+Tab, Cmd+Shift+[ / ], Cmd+T,
  Cmd+Shift+D, Cmd+Alt+Left / Right) is taken, so no key moved. Cmd+\ is free as well.
- P-2: Chromium delivers Ctrl+Tab, Ctrl+Shift+Tab and Cmd+Shift+] to the renderer's `keydown` (CDP `Input.dispatchKeyEvent` into a test copy: `["Tab",ctrl]`, `["Tab",ctrl,shift]`, `["}",meta,shift]`).
  Dispatched events bypass the native menu, so a real key press is a manual step for waldo.
- `document.hasFocus()` is false in a hidden test copy window, so main then treats nothing as viewed; to check "no banner for a visible session" hold `Emulation.setFocusEmulationEnabled` on the CDP connection while the turn runs.

## Observed in slice 32 (Electron 45.2.3, macOS, 2026-11-06)

- Cmd+R / `location.reload()` in a test copy clears renderer memory: after `setTimeout(() => location.reload(), 100)` the composer of a session that held a draft is empty (decision 121). Drafts live in the renderer only.
- SIGTERM on a test copy runs `before-quit`, so the quit guard (decision 22, `src/main/overview/quitGuard.ts:32-41`) holds the app open while a session is busy: with a session in `waiting` (S8's question card) the pid printed by `scripts/smoke.sh` stayed alive past 20 s behind the "Quit with a session still working?" dialog; with all sessions idle it exits at once. The slice 32 smoke ended its busy copy with SIGKILL on that one pid. `smoke.sh`'s own `kill "$PID"` therefore leaves a copy running only when a session of it is still busy.

## Observed in slice 34 (transcript facts read 2026-11-06; probe run by waldo 2026-11-06, `claude` 2.1.318)

Key-only read of the running account's transcripts on 2026-11-06 (14 subagents; no text was read or copied). The probe `scripts/probe-subagent-text.ts` was run by waldo (decision 179) on 2026-11-06, CLI 2.1.318, model `haiku`, two turns (`inner`; then `outer` -> `inner`); its raw output is kept outside the repo (`handover/probe-34.txt`, 27 lines, structure and counts only; `#nn` are frame numbers, `Lnn` its line numbers).
No stop condition fired. 34b is unblocked.

**Probe answers (a) to (h):**

- **(a) Yes.** Subagent frames with `text` blocks arrive with `parent_tool_use_id` set to the `Agent` `tool_use` id: `#53`/L6 (depth 1, parent = the `Agent` id of L3), `#68`/L16 and `#73`/L19 (depth 2 and depth 1).
- **(b) Yes.** `thinking` blocks arrive with the same parent: `#52`/L5, `#67`/L15, `#72`/L18 (`chars=0`, the probe counts text only).
- **(c) No `stream_event` frame for a subagent was printed** (every listed frame is `assistant` or `user`). With `forwardSubagentText` subagent text arrives once per message, not word by word. `translate` keys deltas by parent and handles them if they ever come.
- **(d) One `user` frame with a `text` block** (`#54`/L12, 94 characters, parent = the inner `Agent` id, at depth 2). Inference (the probe prints counts only): the prompt the outer subagent gave to `inner`. `translate` ignores `user` text, so it stays hidden (the prompt is the card's Input).
  All other `user` frames hold only `tool_result` blocks (L4, L14, L17).
- **(e) Yes.** In turn 2 the outer subagent's own `Agent` `tool_use` (`#50`/L11) carries the outer `Agent` id as parent (`toolu_017B2Y...`, the second id of L22). The inner subagent's frames (`#54`, `#65`-`#68`, L12-16) carry the third id of L22 (`toolu_01Lsac...`), the inner `Agent` id, as parent; the outer's remaining frames (`#71`-`#73`, L17-19) carry the outer id again. So the reducer nests them at depth 2 as written.
- **(f) Volume is small.** At most 111 frames and 1,263 text characters in one turn (L8: 69 frames and 404 characters; L21: 111 frames and 1,263 characters). Far below 5,000 frames and 1 Mi characters.
- **(g) Yes.** The depth-2 file lies in the same `subagents/` folder: `agent-a528222e32dc3f8b7.jsonl` with `spawnDepth=2` and `toolUseId` = the inner `Agent` id (L25). 3 subagent files for 3 `Agent` ids (L22).
- **(h)** `toolUseResult.agentId` is in the main transcript for the depth-1 subagents (L26, L27: `in main=true`), and **not** for the depth-2 one, neither in main nor in a sibling transcript (L25: `false`/`false`). At depth 2 the meta file's `toolUseId` is the only link (34a's fallback does not reach it).

- 34b: `forwardSubagentText` is an initialize-request field (`initConfig.forwardSubagentText` in `sdk.mjs`), not an argument; `src/main/setups/argv.ts` lists it under `NON_ARGV_KEYS` (`argvExposure` throws on an unclassified option).

- A subagent line is a normal `user` or `assistant` line with `isSidechain: true`, `agentId`, `message`, `uuid`, `timestamp`; other line types exist (`attachment`, `api-request*`) and `CONVERSATION` (`replay.ts`) already filters them.
- `<configDir>/projects/<slug>/<sessionId>/subagents/agent-<agentId>.jsonl` holds the subagent's own transcript; `agent-<agentId>.meta.json` lies beside it with `toolUseId`, `spawnDepth`, `agentType`, `description`, `finished`.
  14 of 14 had a `toolUseId`, each found in the main transcript. No `spawnDepth` above 1 was seen (depth 2: probe answer (g) above).
- The main transcript's tool result line carries `toolUseResult.agentId` beside the `tool_result` block's `tool_use_id`: 14 of 14 agent ids were found there (the fallback link of P4; the depth-2 miss is probe answer (h) above).
- Sizes: the largest subagent file was 237 lines and 1.4 MB; the largest session 2.8 MB with 4 subagents, including request data that is not shown. P7's limits are far above that.
- Dozer reads these files read-only (`src/main/sessions/subagentHistory.ts`), only `toolUseId` of the meta file, and never writes in a config dir (decisions 62, 63, 69).

## Observed in slice 17a (SDK 0.3.318, `claude` 2.1.318, macOS arm64, 2026-11-06)

Probes: `scripts/probe-panel-context.ts` (P-1, P-2), `scripts/probe-panel-mcp.ts` (P-3, P-4), `scripts/probe-panel-tasks.ts` (P-5); helpers and the path checks in `scripts/probe-panel-common.ts`; `scripts/probe-panel-selftest.ts` tests those checks on stand-ins.
Build and run as the header of each script says (`node_modules/.bin/rolldown <script> --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/<name>.mjs`).
"Fixture" = an empty scratch account dir (no login, no model call, a prompt that never yields), a scratch HOME and a **stub `security`** first on PATH; "manual" = waldo's run with a logged-in `Test-*` account.

**The earlier runs of this slice were NOT stubbed.** The first round of probe runs (commit f1459f7) used the real `PATH=/usr/bin:/bin`. The CLI's storage code calls `security` by bare name on every run (read in the binary; the stubbed runs below confirm it: every call arrived at the stub), so the `security` lookups of those runs very likely reached the real binary (**inference**, nothing in those runs logged it); the ad hoc runs with an empty account dir
(P-5 script, `--live`, a no-login turn) used the session's real HOME and PATH as well. Whether any of them wrote to the real keychain is not known (decision 114: the real keychain is the one thing a session must not touch). Every number below marked
"stubbed" comes from the second round, which runs every fixture query with the stub; "ad hoc, unstubbed" marks what only the first round saw and no committed probe prints.

- **The stub (`makeFixture`).** `<root>/stubs/security`, first on PATH: it appends `$1` (the sub-command, never the arguments, which could hold a value) to `<root>/stubs/security-calls.log` and exits **44** (item not found), as `probe-account-install.ts:126-131` does
  and as "Account extensions (slice 19a)" above describes. With it the CLI falls back to the plaintext `<account>/.credentials.json`: **that file appears** in the P-4 run (below). The probes print the call count. The stub never forwards, so the real binary is not behind it
  for the CLI (`/usr/bin/security` appears twice as a string in the CLI binary; the one context read is a scan of PATH directories for credential helpers, not a call; the storage code calls `security` by bare name). In the stubbed runs the fallback file shows that the `security` that was called failed
  (exit 44). It does not prove the converse for the unstubbed round: as the CLI code was read by the reviewer (and the 19a notes above), a non-transient failure writes the fallback file, while a timeout (2 s) or exit 36 skips it, and so does a failed read before the write.
- **Stub counts (stubbed round).** P-1/P-2 fixture: 2 calls (`find-generic-password` 2). P-3: 4 calls (`find-generic-password` 4). P-3 and P-4 together: 15 calls (`find-generic-password` 13, `-i` 2). The `-i` calls are the **write path** (`security -i`, reading a command from stdin).
  The stub exiting 44 on them is why `account/.credentials.json` exists.
- **P-1, `getContextUsage({ detail: 'summary' })`, fixture, before any turn (stubbed):** it answers in about 20 ms, with no login, and fills the rows. `categories` held 5 rows, every one with `id`, `kind`, `name` and `tokens`:
  `system_tools` (used, ~13,000), `system_tools_deferred` (deferred, `isDeferred: true`, ~19,900), `skills` (used, ~2,000), `autocompact_buffer` (buffer, 33,000), `free_space` (free, ~950,000). So `summary` is NOT empty and needs no `full`.
  Keys of the answer: `agents, apiUsage, autoCompactThreshold, autocompactSource, categories, gridRows, isAutoCompactEnabled, maxTokens, mcpInstructions, mcpTools, memoryFiles, messageBreakdown, model, percentage, rawMaxTokens, skills, slashCommands, totalTokens`
  (`autocompactSource` is in the answer and not in `sdk.d.ts`' type; do not rely on it). `totalTokens` ~15,000 of `maxTokens`/`rawMaxTokens` 1,000,000 (the default model there), `percentage` 2, `autoCompactThreshold` 967,000, `isAutoCompactEnabled` true, `apiUsage` null,
  `memoryFiles` and `mcpTools` empty. The model name in the answer follows the session's `model` option (`claude-opus-5-5` by default, `claude-haiku-5-5` with `model: 'haiku'`; the second only seen ad hoc, unstubbed).
  **Ad hoc, unstubbed (a session run on the real HOME, not reproducible by a committed probe):** there is no `messages` row before the first turn; it appears with the first turn (~3,500 tokens once the prompt was sent), still without `apiUsage`, because that turn answered
  "Not logged in" and so no API usage existed. Real numbers after a model response (`apiUsage`, `messages`) and mid-turn with a model working: manual (`probe-panel-context.ts --live <configDir> <work> [model]`).
- **P-1, leaving the iterator (ad hoc, unstubbed; the manual `--live` run now prints it as "after frames.return()"):** `for await (const m of query) { ... break }` calls `return()` on the iterator and **closes the query**; every later control call rejects with
  `Query closed before response received`. A consumer that wants to call `getContextUsage` / `mcpServerStatus` after a `result` must keep the iterator (and the input stream) open. Likewise an input iterable that ends shuts the process down and the calls after the last result are refused
  (ad hoc only; no committed probe prints it, re-check before relying on it).
- **P-2, idle baseline (fixture, stubbed):** `mcpServerStatus()` answers in 1 to 15 ms with one row per configured server (`name`, `status`, `scope`, `source`; the fixture server passed in `mcpServers` has scope and source `dynamic`).
  `reconnectMcpServer('probe-mcp')` on a stdio server whose command exits at once rejects with `Connection closed` after ~15 ms. `stopTask('no-such-task')` resolves (no error) in 0 to 2 ms: an unknown id is not an error.
  Whether the three answer **while a turn runs** is manual: `probe-panel-context.ts --live <configDir> <work> --during-turn` (a `sleep 30` in Bash; each call has a 6 s limit and says whether it settled before the result; the section starts from the assistant `tool_use` frame and the run fails if it never ran).
- **P-3, `toggleMcpServer(name, false)` is NOT session-only (fixture, run in both rounds, same result; stubbed numbers: 4 stub calls):** the call resolves in ~1 ms and the status becomes `disabled`; the CLI then **writes the account's `.claude.json`**: under `projects["<cwd>"].disabledMcpServers` the server's name is added
  (no `settings.json` is written, nothing under HOME or the cwd changes except the CLI's own cache log). A **fresh process** on the same account dir and cwd, with the same `mcpServers`, reports the server `disabled` without any toggle. So a switch in Claunes would change the account's
  config dir persistently, for every later session on that account and folder, and for `claude` run in a terminal there. **Decision (spec table): no switch** (it also breaks decisions 62, 63 and 69: only `claude` itself writes there, on the user's own action). Resume is not probed (it needs a transcript, so a login); it cannot matter now.
- **P-4, logging in to a `needs-auth` server (fixture `http` server answering 401 with `WWW-Authenticate: Bearer resource_metadata=...` and OAuth metadata on 127.0.0.1; stubbed):** the status polls read `3 ms: pending | 1005 ms: needs-auth`, so `needs-auth` appeared within 1 s of the first poll (the poll interval is 1 s, so that is an upper bound, not a measurement) (the first round, unstubbed, saw `pending` after 2 s and `needs-auth` at its next look; no committed probe printed that). The CLI asked `POST /mcp`, then
  `GET /.well-known/oauth-protected-resource`, then `GET /.well-known/oauth-authorization-server`; it never asked `POST /register` or `/token`.
  **It also ATTEMPTS its secure-storage write without any `mcpAuthenticate` call:** the stub saw two `-i` calls (the text in the binary for that path is `add-generic-password -U ...`; the call's arguments were not logged), and `<account>/.credentials.json` appeared (the fallback after exit 44), next to `<account>/mcp-needs-auth-cache.json`. Shape of `.credentials.json` (key names and value types only, never values):
  `{ mcpOAuth: { "probe-http|<hash>": { serverName: string, serverUrl: string, accessToken: string, discoveryState: { authorizationServerUrl, oauthMetadataFound, authServerMetadataUrl, resourceMetadataUrl, tokenlessRejectedAt } } } }`
  (`<hash>` stands for the part after `|` of the key). So **a fixture 401 server is enough to make the CLI attempt a keychain write** (no item was observed; the stub refused it); the first round's reasoning that not calling `mcpAuthenticate` avoids the keychain was wrong, and that round ran unstubbed. In that round no `.credentials.json` appeared in the P-4 fixture, which leaves three cases: `security -i` exited 0 (a write to the real keychain), it timed out at 2 s, or a failed read skipped the write. Which one is unknown.
  Types (`sdk.d.ts`): `Query` has no auth method (the public methods, 2974-3367); `SDKAuthStatusMessage` (3828) is the account login (`isAuthenticating`, `output`, `error`), not an MCP server's;
  `SDKElicitationCompleteMessage` (5454), `Options.onElicitation` (1828) and `ElicitationRequest.mode: 'url'` (752) answer a server that itself asks for input; none starts an OAuth flow for a `needs-auth` server.
  **But `sdk.mjs` (the `Query` class) has undeclared methods that exist at run time:** `mcpAuthenticate(serverName, redirectUri?, { redirectUriOnly? })`, `mcpSubmitOAuthCallbackUrl(serverName, callbackUrl)`, `mcpClearAuth(serverName)` (control requests `mcp_authenticate`, `mcp_oauth_callback_url`, `mcp_clear_auth`), and `claudeAuthenticate`,
  `claudeOAuthCallback`, `claudeOAuthWaitForCompletion`; none is in `sdk.d.ts` (the types are stripped of them, so they are internal or unfinished API). The probe prints `typeof` of each and the control-request names found in `sdk.mjs`. Read in the CLI binary (not run): `mcp_authenticate` runs the MCP OAuth flow with `skipBrowserOpen: true` and answers
  `{ authUrl, requiresUserAction, callbackExpected }`; the host opens the URL, and the code comes back through a localhost callback or through `mcpSubmitOAuthCallbackUrl`; errors carry codes `mcp_client_registration_unavailable` and `mcp_redirect_uri_unusable`. So a route exists, **unsupported (undeclared, internal)**; it was never called, and the probe has no flag for it.
  CLI side (unchanged, 19a P-3): `claude mcp login <name> [--no-browser]` needs a pty and the server in the account's `.claude.json`.
  **Decision (waldo, 2026-11-06): keep the P24 hint and Reconnect only; no Authenticate follow-up while the API is undeclared.**
- **P-5 (task events, the transcript map, the join to the tool card): the run is recorded in the next bullet; the text of this bullet is the state before it, kept for the history of the unstubbed runs.** It needs a logged-in `Test-*` account. `scripts/probe-panel-tasks.ts` is ready. It was started three times in the first round against an empty account dir, on the session's real HOME and PATH (unstubbed), to see it start:
  the first two runs used intermediate, uncommitted versions of the script that did not stop on an error (the first did not print `is_error`; both ran all four turns, each ending "Not logged in", the second with `is_error: true`), the third used the version committed at f1459f7, which stops after the first error turn (git history: f1459f7 lines 120-125).
  It now **refuses to start when `DOZER_SESSION=1` or `CLAUDECODE` is set**: a Dozer session and its Bash tool, a terminal tab of the app (`buildShellEnv` calls `buildSessionEnv`, which sets the first), and a Claude Code session in a terminal (Claude Code sets `CLAUDECODE` for the commands its Bash tool runs) all carry one of them; a Terminal window in which waldo types the command carries neither.
  This is a guard, not a sandbox: a caller can unset the variables. Waldo runs it from a normal Terminal window, four small `haiku` turns, and the output goes into this file, one line per answer (a) to (c) and usage, before 17c starts its Red tests (P15, decision 146). The same refusal applies to `probe-panel-context.ts --live`.
- **P-5, run by waldo on 2026-11-06 from a normal Terminal, scratch config dir, model `haiku` (raw output: `handover/probe-17.txt`, 62 lines; `#nnn` are its frame numbers).** No stop condition of the P-5 table fired.
  - **(a) Nesting.** A nested `Agent` `tool_use` with `parent_tool_use_id` set appears (`#022`, parent `#018`'s id). `spawn_depth` is 1 on the outer subagents (`#012`, `#021`, `#031`) and 2 on the inner one (`#024`); it is not set on `local_bash` tasks (`#004`, `#041`).
    `parent_task_id` on the inner subagent's `task_started` (`#024`) and on the nested background Bash (`#041`, and its level entry `#040`) is the outer task's `task_id` (`#021`/`#031`). The top-level subagent and the top-level Bash have none (`#004`, `#012`).
  - **Foreground frames exist.** The depth-2 `inner` of `#024` has `is_backgrounded=false` and sends `task_started`, `task_updated` (`#025`) and `task_notification` (`#026`); it never appears in a `background_tasks_changed` (`#028` lists only the two outer tasks), as `sdk.d.ts:3838` says.
  - **Order (any; the merge table handles it).** `tool_use` before `task_started` for the card (`#009`/`#012`, `#022`/`#024`, `#036`/`#041`). The level can come first: `#040` lists the nested Bash (with `parent_task_id`) one frame before its `task_started` (`#041`); `#010` and `#011` list a subagent before `#012`.
    A task ends as `task_updated` (`status=completed`, patch keys `status,end_time`) then `task_notification` (`#006`/`#007`, `#013`/`#014`, `#025`/`#026`, `#032`/`#033`), then the level without it (`#008`, `#015`, `#034`). `task_progress` can come for a task before a nested child starts (`#023` before `#024`).
  - **(b) Transcripts.** The `task_id` of every subagent is the `<agentId>` of `subagents/agent-<agentId>.jsonl` and `.meta.json`, and `listSubagents(sessionId, { dir: cwd })` answers all four ids (end of the output); none is missing on disk. Nothing in 17c reads this (open point of slice 29 P6 and slice 34).
  - **(c) The join.** `tool_use_id` on `task_started` is the `id` of the `tool_use` block that started the task, at both depths and for Bash: `#012` = `#009`, `#021` = `#018`, `#024` = `#022` (the nested `Agent`, whose `parent_tool_use_id` is `#018`'s id), `#031` = `#027`, `#041` = `#036` (the Bash whose `parent_tool_use_id` is `#027`'s id). `task_progress` carries the same `tool_use_id` for agents (`#023`, `#037`); `task_notification` too (`#007`, `#014`, `#026`, `#033`); `task_updated` carries none; the level entries carry none (`#003`, `#011`, `#020`).
  - **Usage.** `task_progress` has `usage` (`total_tokens`, `tool_uses`, `duration_ms`) for agents (`#023`, `#037`), with `last_tool_name`. `task_notification` has `usage` for agents (`#014`, `#026`, `#033`) and **none for Bash** (`#007`). No `task_progress` was seen for a foreground subagent (`inner` of `#024` ran 829 ms) nor for a background Bash.
  - **Fields seen.** `task_notification.summary` is present on every one (length 78 for Bash, 2 for agents, not shown, P11); `task_progress.summary` was absent on every frame (no `agentProgressSummaries`); `description` on `task_progress` has a length on every frame; `task_updated` has neither `description` nor `summary`; `ambient` and `skip_transcript` were not printed on any frame. `patch.end_time` exists and is not stored (the tracker stamps `endedAt` with its own clock).
  - **Caveat 1, turn labels are shifted by one (inference).** Turn 3 shows a bare `result` (`#017`) and its work appears under turn 4 (`#018` on): the main turn that answered `inner`'s background completion probably took the turn label. Do not read the frames turn by turn as labelled; the frame order itself is the fact.
  - **Caveat 2, `is_backgrounded` is not "foreground".** The depth-1 subagents (`#012`, `#021`, `#031`) have `is_backgrounded=true` without being asked; only the depth-2 `inner` has `false`. A row must neither be filtered nor labelled on that field.
  - **Caveat 3, the end of a nested background Bash was not observed.** The probe stopped at `#042` with the second `outer` still running (`#031`) and its Bash `bd1tbxxbc` (`#041`) not finished: no `task_updated`, `task_notification` or level-without-it exists in the output for them. The merge table's rows for those frames are written from `sdk.d.ts`, not seen here.
- **Clipboard copy event (slice 38, P-1, observed 2026-11-06 in a test copy built from c634806 + the Red tests, Electron 45.2.3, port 9420).**
  - **(a)** A `copy` listener on `document` that calls `clipboardData.setData('text/html', ...)` and `preventDefault()` receives a synthetic `new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })` dispatched on the selection's anchor element (the chat fixture table): the listener ran, `defaultPrevented` was `true`, and `getData('text/html')` returned what the listener set. Verified synthetically only: Edit > Copy and Cmd+C were not used, because in a test copy on waldo's Mac they would overwrite his real clipboard; they are step M1 of the slice.
  - **(b)** Not readable from a synthetic event (spec P-1 b): whether `getSelection().toString()` equals Chromium's default `text/plain` is checked by waldo in M1. For the table selection the string was `"\nCase\tResult\nvalid\tDate\ninvalid\tthrows\n\n"`.
  - **Fixture route.** `?fixture=chat` in the URL alone does not show the chat fixture in this build: the route comes from Settings > Chat fixture > Open (a button click). Smokes drive it by clicking those two buttons.

## Slash commands (slice 42a; fixture probe `scripts/probe-slash-commands.ts`, SDK 0.3.318, `claude` 2.1.318, macOS arm64, 2026-11-06)

Run on a scratch `HOME`, `CLAUDE_CONFIG_DIR` and cwd with an empty account (no login, so no model call is possible) and the stub `security` first on PATH (decision 114: 8 `find-generic-password` calls, all stubbed). The probe refuses to start unless `HOME` and `CLAUDE_CONFIG_DIR` are set on the command to `<scratch>/home` and `<scratch>/account`. 11 checks PASS. Numbers are from the committed probe; timings vary by run.

- **A, `supportedCommands()` on a process whose prompt never yields.** Answers with no login, no model call and **no transcript written**. 48 rows, all with `builtin: true` (a bare fixture has no skills); no duplicate names. Time: 295-320 ms on two warm runs, **3,370 ms** on the first run after the build (probably the cold start of the bundled binary; not isolated), so the menu must tolerate a few seconds (the 45 s limit of B4 does). The rows of a bare fixture include internals and commands that do nothing here: `__remote-workflow` and `workflow-launch-exec` (builtin, internal), and the hide list of `src/shared/slashCommands.ts` (`HIDDEN_BUILTINS`) is present as built-ins: `doctor, agents, clear, color, fast, focus, model, workflow-launch-exec, reload-plugins, rename` (`reset` and `new` are not rows of their own; they are aliases of `clear`, `sdk.d.ts:5432`). After `toCommandRows`: 37 rows.
- **B and D, local commands.** Sent one after the other to one process, each of `/context /usage /compact /model /rename /color /config /mcp /agents /effort /fast /output-style /autocompact /recap /goal /focus /reload-skills /help` ended as `system/init` (the CLI re-emits it for a slash command), one `assistant` message with `model: "<synthetic>"`, `result/success`: 18 of 18. Output texts seen in the transcript (`system/local_command`): `/compact` "Not enough messages to compact.", `/fast` "Fast mode is not available in the Agent SDK", `/agents` "The /agents wizard has been removed", `/focus` "/focus isn't available here yet", `/help` "/help isn't available in this environment.", `/model` and `/rename` change only the CLI's state (Claunes' pickers read `summary.model`).
- **`/clear` moves to a new session id.** It emits `conversation_reset`, a new `system/init` under a **different** session id and `result/success`, no text. The CLI writes it into a **separate transcript file** (`<newid>.jsonl`), and the old file keeps the conversation. Claunes resumes with its own id (`manager.ts`, `resume: summary.id`), so a cleared conversation would return after a restart: `/clear`, `/reset` and `/new` are refused (decision 275). `conversation_reset` is also listed for `plan_mode_exit`, `fresh_session` and `onboarding` at `sdk.d.ts:5424`; untouched here.
- **Transcript shape of a local command.** `user` line `<local-command-caveat>…` (`isMeta: true`); `user` line `<command-name>/context</command-name> <command-message>context</command-message> <command-args></command-args>` (the name FIRST, whitespace between the tags); then `type: "system", subtype: "local_command", content: "<local-command-stdout>…</local-command-stdout>"` with no `message`. `/help` also writes a `local_command` line whose `content` is the bare text `/help` with no stdout tags, before the line with the stdout. `/clear` writes an empty `<local-command-stdout></local-command-stdout>`.
- **C, MCP prompts arrive after the server connects.** A server whose `initialize` takes 3 s: the first `supportedCommands()` (145 ms) had 48 rows and no MCP prompt; `mcpServerStatus()` read `pending` on 12 polls of 250 ms and `connected` at 3,173 ms; the second read had 49 rows with the prompt row `fx:hello (MCP)` (the name has a space and the suffix). Reading with a never-yielding prompt, `messages` did not need to be consumed for either call.
- **E, `commands_changed`.** One `system/commands_changed` frame with all 49 `commands` arrived on its own when the server connected (consumed from `messages`); no `system/init` is emitted on a process that never got a prompt.
- **F, MCP prompt dispatch by name.** `/fx:hello (MCP) world` and `/mcp__fx__hello world` both ran the server's prompt (`prompts/get` answered `FX-PROMPT-MARKER hello to world`, which became a second `user` line); `/fx:hello world` did not dispatch (stored as the plain user text `/fx:hello world`, answered by the model: "Not logged in"). **Both dispatching forms are stored with the same tags, `<command-name>/mcp__fx__hello</command-name>`, and the tag line STARTS with `<command-message>mcp__fx__hello</command-message>`, not with `<command-name>`** (the command-message tag comes first for MCP prompts; local commands start with `<command-name>`). The expanded prompt is a second plain `user` line. So a restored chat shows an MCP prompt as the raw tag line plus the expanded text (the B8 rule in `replay.ts` starts at `<command-name>/` and does not rewrite this form).

## Plain chat (slice 45a; fixture probe `scripts/probe-chat-options.ts`, SDK 0.3.318, `claude` 2.1.318, macOS arm64, 2026-11-06)

Run on a scratch `HOME`, `CLAUDE_CONFIG_DIR` and cwd with an empty account (no login, so no model call is possible: the turn ends as `assistant` "Not logged in" > `result/success`) and the stub `security` first on PATH (decision 114: 6 `find-generic-password` calls, all stubbed). The fixture account has a stdio MCP server `fx` (tool `ping`, passed with `--mcp-config`) and a plugin `chat-plugin@fx-market` (skill, agent, stdio MCP server `pfx`, `SessionStart` and `UserPromptSubmit` hooks that `touch` a marker; found from the account's `settings.json` and `installed_plugins.json`, passed by path). `CLAUDE.md` files in the cwd, its parent and the account dir. Options: B4/B5 of the spec (`tools` and `allowedTools` = `WebSearch, WebFetch, ToolSearch`, `systemPrompt`, `permissionMode: 'default'`, `settingSources: []`, `settings` = a file with `disableAllHooks: true`). 17 checks PASS.

- **A, tools.** `system/init.tools` = `ToolSearch, WebFetch, WebSearch, mcp__fx__ping, mcp__plugin_chat-plugin_pfx__pping`: the three chat tools and one tool per MCP server, none of `Bash, Read, Write, Edit, Glob, Grep, Agent, Skill, NotebookEdit`. A plugin's MCP server is named `plugin:chat-plugin:pfx` in `mcpServerStatus()` and `mcp__plugin_chat-plugin_pfx__<tool>` in the tool list (colon and dash become `_`).
- **B, memory.** `getContextUsage({ detail: 'summary' }).memoryFiles` is `[]` with `settingSources: []`, although `CLAUDE.md` exists in the cwd, its parent and the account dir.
- **C, hooks.** The control run (the same options, settings file without `disableAllHooks`) wrote both markers: `SessionStart` and `UserPromptSubmit` of a plugin fire with no login. The run with `disableAllHooks: true` wrote neither (checked at the end of the turn and 1.5 s later). So `disableAllHooks` stops a plugin's hooks; P26 holds.
- **D, plugin.** Both servers are `connected` before the first prompt (the account's `fx`, the plugin's `plugin:chat-plugin:pfx`) and their tools are in `init.tools`. `supportedCommands()` still lists the plugin's skill as a command row (`chat-plugin:chat-skill`) while `init.tools` has no `Skill`: the model cannot call the skill, but a user who types `/chat-plugin:chat-skill` as plain text may still run it (not tried; the slash menu is off in a chat, P12).
- **E, resume.** After one prompt the transcript is `<account>/projects/<slug of the REAL path of cwd>/<id>.jsonl` (`/tmp/x` gave `-private-tmp-x`, so `chatFolder()` must return the `realpath`, B1). A second process with `resume: <id>` and the same options keeps the session id and reports the same five tools.

## Keep the Mac awake (slice 46, smoke S1, Electron 45.2.3, macOS arm64, 2026-11-06)

- **`powerSaveBlocker.start('prevent-app-suspension')` shows in `pmset -g assertions` as `NoIdleSleepAssertion named: "Electron"`, listed under the pid of the app's main process** (`pid N(Claunes Agents): [...] 00:00:03 NoIdleSleepAssertion named: "Electron"`). It is not shown as a `PreventUserIdleSystemSleep` line of that pid, so the smoke check greps `pid $PID\(` for `NoIdleSleepAssertion`. It is gone after `stop(id)` and after the process ends (0 lines for the pid).

## Session links: the in-process MCP server (slice 48a; fixture probe `scripts/probe-session-links.ts`, SDK 0.3.318, `claunes` 2.1.318, macOS arm64, 2026-11-07)

Run on a scratch `HOME`, `CLAUDE_CONFIG_DIR` and cwd with an empty account (no login, so no model call is possible: the turn ends as `assistant` "Not logged in" > `result/success`) and the stub `security` first on PATH (6 calls, all `find-generic-password`; decision 114). The server is the real `linkServer(service, readerId)` with an unused service; the options are the app's own setup content (a profile's setup plugin, or `purpose: 'chat'`) plus `settings: <path>`, `extraArgs: { 'mcp-config': <path> }` and `pluginDelivery: 'initialize'`. All checks passed; the probe exits 0.

- **A, beside other servers.** `mcpServers: { 'claunes-links': linkServer(...) }` next to the `mcp-config` file with a stdio fixture server `fx`: `mcpServerStatus()` lists `fx=connected, claunes-links=connected` before the first prompt. An `sdk` server and a file-delivered server live side by side.
- **B, tool names.** After one prompt `system/init.tools` holds `mcp__claunes-links__read_session` and `mcp__claunes-links__wait_for_session` by their exact names (26 tools with the built-in set and `mcp__fx__ping`). They are LISTED in `init.tools` but not loaded: `getContextUsage().mcpTools` has both with `isLoaded: false` (307 and 184 tokens), i.e. deferred behind `ToolSearch` (decision 387).
- **C, plain chat options.** With `tools: CHAT_TOOLS`, `allowedTools: [...CHAT_TOOLS, ...LINK_TOOLS]`, `systemPrompt: CHAT_SYSTEM_PROMPT` and `settingSources: []`, `init.tools` = `ToolSearch, WebFetch, WebSearch, mcp__claunes-links__read_session, mcp__claunes-links__wait_for_session, mcp__fx__ping`: no `Bash`, `Read`, `Write` or `Edit`.
- **D, instruction text.** The text itself is not reported. `getContextUsage({ detail: 'summary' }).mcpInstructions` is `[{ serverName: 'claunes-links', tokens: 60 }]` (the category row `mcp_instructions` also 60 tokens): the 60 tokens of the one-sentence instruction are paid on every turn even though the tools are deferred.
- **E, argv.** The command line of the probe's own child (`ps -ww -o args= -p <pid>`, searched, never printed) has no `"claunes-links"` JSON key and no inline `--mcp-config` JSON at all; the tool names appear only in `--allowedTools` (names, no secret). `sdk` servers do not reach argv (decision 80 holds).
- **F, resume.** A `resume: <id>` on the same fixture with a new `linkServer` instance: `claunes-links=connected`, the same session id and the same 26 tools as the first run.

## Nested sessions: the third tool of the link server (slice 62a; fixture probe `scripts/probe-nested-sessions.ts`, SDK 0.3.318, `claunes` 2.1.318, macOS arm64, 2026-11-11)

Same form as the slice 48 probe: scratch `HOME`, `CLAUDE_CONFIG_DIR` and cwd, empty account (no login, no model call), stub `security` first on PATH (4 `find-generic-password` calls, all stubbed; decision 114), the real `linkServer(service, 'r', { nest })` with an unused service. All checks passed; the probe exits 0.

- **A, `{ nest: true }`.** After one prompt `system/init.tools` (27 tools) holds `mcp__claunes-links__read_session`, `mcp__claunes-links__start_session` and `mcp__claunes-links__wait_for_session`. `getContextUsage().mcpTools`: `start_session` 225 tokens, `isLoaded: false` (read_session 307, wait_for_session 184, also `isLoaded: false`), i.e. deferred behind `ToolSearch` like the link tools (decision 601).
- **B, `{ nest: false }`.** `init.tools` (26 tools) holds the two link tools and no `start_session`.
- **C, the instruction.** `mcpInstructions` for `claunes-links` is 84 tokens with the new sentence (it was 60); the same 84 for both launches, since the text is the same for every launch (decision 387 stays: the tools are deferred, the instruction is paid every turn).
- **D, argv.** The command line of the probe's child has the `start_session` name in `--allowedTools` (a name, no secret), no `"claunes-links"` JSON key and no inline `--mcp-config` JSON: decision 80 holds.
- **Observed: Stop leaves a session `idle`.** `transition(working, 'interrupt')` is `idle` (`src/shared/sessionState.ts`, `interrupt: { working: 'idle', waiting: 'idle' }`), not `interrupted`; only `app_quit` gives `interrupted`. The spec of slice 62 assumed `interrupted`; the app tells "stopped" from "finished" with a flag on the live session (cleared by the next send).

- **Slice 152b (2026-12-04): a second `sdk` server of the same shape.** `claunes-help` is built like the link server (`createSdkMcpServer({ name: 'claunes-help', instructions, tools })`, one per launch, handlers in a `WeakMap`): three tools `mcp__claunes-help__search_docs`, `mcp__claunes-help__read_doc` and `mcp__claunes-help__whats_new` (all `readOnlyHint: true`), and an instruction text per launch (`helpInstructions(assistant)`: the Assistant gets the base text, a project session one more sentence). It sits next to `claunes-links` in `options.mcpServers` and the three names go into `allowedTools`; `canUseTool` allows them without a card. Shown by `tests/sessionsHelp.test.ts` ("a project session gets the server, the three names in allowedTools, and canUseTool allows them with no card", `npm test -- tests/sessionsHelp`); no new SDK behaviour was needed, so no probe was run.

## Usage on a process with no prompt (slice 49a, probe P-1; `scripts/probe-usage-noprompt.ts`, SDK 0.3.318, `claude` 2.1.318, macOS arm64, 2026-11-07)

Run in default mode on a scratch `HOME`, `CLAUDE_CONFIG_DIR` and cwd with an empty account (no login) and the stub `security` first on PATH (decision 114: 2 `find-generic-password` calls per run, all stubbed). Options as the runless ask builds them: `purpose: 'title'` setup options, `permissionMode: 'dontAsk'`, `tools: []`, `persistSession: false`, a `PromptQueue` that is never pushed to. Live values are still unprobed (M1, waldo, not blocking, P13).

- **`get_usage` answers on a process that never got a prompt.** `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })` resolved in 323 ms and 490 ms (two runs after the first); with no login the answer has `rate_limits_available: false`. The process needs no `messages` consumer. P2 holds.
- **No transcript.** Nothing appeared under `<configDir>/projects` (0 files before and after).
- **Observed: the `sessionId` option must be a UUID.** A first run with `sessionId: 'usage-probe'` ended with the process exit code 1 and stderr `Error: Invalid session ID. Must be a valid UUID.` after 3,067 ms, so the usage call rejected. The runless ask therefore passes a plain `randomUUID()` as `options.sessionId`; the run folder (`<CLAUNES_HOME>/run/usage-<uuid>/`) keeps the `usage-` prefix because that name is only the key of `runFiles`.

## A detached helper outlives the app (slice 50a, probe; `scripts/probe-detached-helper.mjs`, Electron from `node_modules`, macOS arm64, 2026-11-07)

Run as `npx electron scripts/probe-detached-helper.mjs --user-data-dir=<scratch>`, scratch folder only.

- **A, the helper outlives the app.** At `will-quit` the probe spawns `/bin/zsh -c 'while kill -0 <app pid> 2>/dev/null; do sleep 0.2; done; echo done > <scratch>/marker'` with `detached: true`, `stdio: 'ignore'` and `unref()`, then `app.quit()` runs. The app exited and the marker `done` appeared about 0.4 s later: the child survived the exit of Electron and saw the app pid die. The shell pipe of the caller was not held open (`stdio: 'ignore'`).
- **B, unpackaged values.** `app.isPackaged` is `false` and `app.getPath('exe')` is `<repo>/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron`. The packaged values come from the 50a smoke (the test copy logs both once at start).
- **B, packaged values (50a smoke, a built test copy from `scripts/build-app-copy.sh --adhoc`).** `app.isPackaged` is `true` and `app.getPath('exe')` is `<bundle>/Contents/MacOS/Claunes Agents`, so `updatesAllowed` (B1) holds for the copy in `/Applications` and fails for a copy under `builds/` (the path prefix) as well as for a test copy (`isTestCopy`).
- **A, again in the packaged app.** After `updates.restart()` the packaged copy exited within 1 s and the detached zsh helper it started at `will-quit` finished the swap (outcome `installed`, old bundle in the scratch trash, `would open` in `update-helper.log`).

## macOS fonts in Chromium (slice 58b, B8; `scripts/probe-theme-fonts.mjs` on a test copy, Electron 45.2.3, macOS 26 arm64, 2026-11-09)

The probe measures `ctx.measureText('mmmmmmmmmmlli')` (canvas, 12px) of the families a font's stack names itself, followed by `monospace` and then by `serif`; a width equal to both bare fallbacks means the font is not resolved. `document.fonts.load` runs first (Poppins is bundled and lazy). Result per id of `UI_FONTS` and `MONO_FONTS`:

- ok: `system` (via `BlinkMacSystemFont`; `-apple-system` alone is NOT resolved by this Chromium, both in canvas and DOM), `avenir-next`, `helvetica-neue`, `gill-sans`, `futura`, `optima`, `poppins`, `georgia`, `iowan`, `baskerville`, `palatino`, `didot`, `american-typewriter`, `chalkboard`, `copperplate`, `menlo`, `andale`, `monaco`, `courier-new`.
- MISSING: `sf-rounded` (`ui-rounded` and "SF Pro Rounded" are not resolved; the stack falls through to `sans-serif`), `new-york` (`ui-serif` and "New York" are not resolved; the stack falls through to Georgia), `sf-mono` (`ui-monospace`, `SFMono-Regular` are not resolved; the stack falls through to Menlo, which is what the default theme has shown since slice 37).
- `ui-sans-serif`, `ui-monospace`, `ui-serif`, `ui-rounded`, "SF Mono", "SF Pro Rounded" and "New York" all measure like the fallback after them. Only `system-ui` and `BlinkMacSystemFont` reach the system font (SF Pro).
- Consequence in the app: the editor offers neither `sf-rounded` nor `new-york` (`MISSING_UI_FONTS` in `themeRecipe.ts`). `sf-mono` stays: the built-in recipes (`terminal-tomorrow` interface font, every default code font) use it and the pixel-neutral rule of 58a requires it; it renders Menlo, as it always did.

## Intel build (slice 53b, P-1, local)

Observed 2026-11-08 on an Intel Mac (`uname -m` = `x86_64`, i9-9900K), `scripts/build-app-copy.sh --adhoc` with electron-builder 26.18.0, Electron 45.2.3.
CI was NOT run (the developer's GitHub account has no access to origin), so these are NOT verified: the runner label `macos-15-intel`
(P-1) and the CI x64 smoke (P-2). Nothing below says anything about a GitHub runner.

- Output folder for x64: `<output>/mac/Claunes Agents.app` (here `builds/<stamp>/mac/`; `npm run app` gives `dist/mac/`). electron-builder logs
  `packaging platform=darwin arch=x64`.
- `lipo -archs` in the built bundle:
  - `Contents/MacOS/Claunes Agents`: `x86_64`
  - `app.asar.unpacked/node_modules/@anthropic-ai/claude-agent-sdk-darwin-x64/claude`: `x86_64` (the arm64 SDK package is absent)
  - `node-pty/build/Release/pty.node`: `x86_64` (rebuilt by `install-app-deps`); `node-pty/prebuilds/darwin-x64/pty.node`: `x86_64`, `darwin-arm64/pty.node`: `arm64`
- **`better-sqlite3` 13.0.3 has no `build/Release/` at all.** Its unpacked folder holds `deps lib prebuilds src package.json`; the loadable files
  are `prebuilds/darwin-x64.node` (`x86_64`) and `prebuilds/darwin-arm64.node` (`arm64`), plus win32/linux ones. `find node_modules/better-sqlite3 -name '*.node'`
  in the source tree shows the same (prebuilds only). Spec B14 and the tests assume `better-sqlite3/build/Release/*.node`, so B14 reports
  `missing: .../better-sqlite3/build/Release/*.node` on a real bundle (exit 1) as first written. Decision P14 (Gunter, 2026-11-08): B14 checks the exact prebuild
  the app loads (`lib/darwin-x64.js:2` requires `../prebuilds/darwin-x64.node`), exactly that arch. It is in `app.asar.unpacked` (path above), and with that
  check `scripts/check-bundle-arch.sh <x64 app> x86_64` prints `arch ok: x86_64 (4 files)`; with `arm64` it exits 1.
- smartUnpack: the SDK package `claude-agent-sdk-darwin-x64` is unpacked from the asar both with and without the B8 `asarUnpack` line
  (checked with a scratch build whose config lacked that line). B8 is explicit but not load-bearing.

## Intel build (slice 53c, P-3)

Observed 2026-11-08 on an Intel Mac (`uname -m` = `x86_64`), electron-builder 26.18.0, `@electron/osx-sign` 1.3.3. No secret, ad hoc identity `-` only.

- `electron-builder --prepackaged <app>` never signs (`app-builder-lib/out/macPackager.js:291-304`: `doPack`, which signs, is skipped when `prepackaged` is set).
- Options electron-builder gives `signAsync` for this repo's `mac` config (`app-builder-lib/out/mac/MacTargetHelper.js` `buildSignOptions` lines 52-121 and
  `getOptionsForFile` lines 143-188): `identityValidation: false`; `ignore(file)` = ends with `.kext`, or starts with `/Contents/PlugIns` after the app path,
  or contains the puppeteer/playwright browser folders; `identity`; `type: 'distribution'`; `platform: 'darwin'`; `app`; `keychain`, `binaries`,
  `strictVerify`, `provisioningProfile`, `version` all `undefined` here; `preAutoEntitlements: config.preAutoEntitlements` = `undefined`;
  `optionsForFile(file)` = `{ entitlements, hardenedRuntime: true, timestamp: undefined, requirements: undefined, additionalArguments: [] }` where
  `entitlements` is `resources/entitlements.mac.plist` for the app and for every other file (`entitlements` and `entitlementsInherit` are the same plist).
  `scripts/sign-app.mjs` mirrors this, except `preAutoEntitlements: false` where electron-builder passes `undefined` (the spec's B19 value); osx-sign's
  entitlement automation (`util-entitlements.js:41-60`) returns early without `com.apple.security.app-sandbox`, which our plist lacks, so both behave the same.
  The browser-folder `ignore` clauses and `version` are not mirrored: this app contains neither.
- Compare, run by a scratch script (`find` of every `*.app`, `*.framework` and Mach-O file in both apps, then per path relative to the `.app`):
  `codesign -d --entitlements - --xml <f>` and the `flags=` of `codesign -dv <f>`. A = the arm64 release v0.7.4 (signed by electron-builder, Developer ID,
  team `92A2K3Q7NH`), B = a local x64 `scripts/build-app-copy.sh --adhoc` copy re-signed with `node scripts/sign-app.mjs <app> -`.
- Result: 31 files per app (every helper `.app`, `Electron Framework`, `Mantle`, `ReactiveObjC`, `Squirrel`, `ShipIt`, `libffmpeg`, `libswiftshader`, the node-pty
  prebuilds and `pty.node`/`spawn-helper`, better-sqlite3's prebuild, the bundled `claude`). 30 paths exist in both and have byte-identical entitlements
  (the two JIT/unsigned-memory keys on executables; none on the `.node` files and dylibs) and the same flags `0x10000(runtime)`. The 31st is the CLI of each arch
  (`claude-agent-sdk-darwin-arm64/claude` in A, `-x64/claude` in B), compared by hand: same entitlements, same flags.
  The only difference is the `adhoc` bit of the flags (`0x10002(adhoc,runtime)` vs `0x10000(runtime)`), which is what signing with identity `-` is, so the compare masks it.
  Identity, team and timestamp differ by design. `codesign --verify --deep --strict` on the re-signed x64 app passes. Signing took about 25 s.
- **Ad hoc plus hardened runtime does not launch (observed).** The x64 copy re-signed with `sign-app.mjs <app> -` (hardened runtime on, as release signing needs)
  aborts at start (exit 134): dyld refuses `Electron Framework` with "mapping process and mapped file (non-platform) have different Team IDs", because library
  validation needs one Team ID across the bundle and an ad hoc signature has none. A Developer ID signature gives every file the same team (the arm64 release runs),
  so this is a property of `-`, not of the options. The launch smoke for 53c therefore used a scratch copy signed through `signOptions` with only
  `hardenedRuntime: false` overridden in a one-off script: `codesign --verify --deep --strict` passed, `check-bundle-arch.sh` printed `arch ok: x86_64 (4 files)`,
  and `scripts/smoke.sh` showed `Test copy — not your real app` and `Fake SDK`.

## A user message after a deny, without interrupt (slice 59, probe P-A; `scripts/probe-skip-question.ts`, `claude` 2.1.318, claude-haiku-5-5, macOS arm64, 2026-11-10)

Run live by waldo on a `Test-*` account in a scratch `CLAUNES_HOME`, `node out/probe/skip-question.mjs --live <configDir> <work>`. The prompt asks for tea or coffee through `AskUserQuestion`; `canUseTool` resolves `{ behavior: 'deny', message }` (no `interrupt`) and pushes the user message "reply with the single word PINEAPPLE" in the same synchronous tick, the order of `SessionManager.send`.

- **A user message pushed after a deny without interrupt is answered in the same session, as one `result`** (strict rule, waldo 2026-11-09), verified by slice 59 P-A on 2026-11-10 (CLI 2.1.318, claude-haiku-5-5; message order system, rate_limit_event, assistant, user, system, system, assistant, assistant, result; no second result within 20 s). The text with PINEAPPLE arrived before that one `result`, so the keep-turn path (B4) holds and the first `turn_result` does not idle the session.
- Probe setup: `refuseReal` resolves a scratch path to its real path (`/tmp/...` becomes `/private/tmp/...`) and the login of an account is stored per path. Log the `Test-*` account in with `CLAUDE_CONFIG_DIR=/private/tmp/...`, or the probe fails with "Not logged in".

## Claude in Chrome (slice 63; read in the bundled CLI 2.1.318 with `strings`, fixture probe without login, 2026-11-11)

Read from `node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude` (2.1.318, minified; names below are the minified ones of
that build and change with every version). `~/.local/bin/claude` was 2.1.322 on the same day. The live
points P-A to P-D were run by waldo on 2026-11-12 (`scripts/probe-chrome.ts --live`, in Terminal, bundled CLI 2.1.318, `~/.local/bin/claude`
2.1.322, two accounts with different emails: account 1 is the one the extension is signed in to, account 2 is another); their results stand
in the bullets below and in the last one.

- **The flag.** `claude --help`: `--chrome` "Enable Claude in Chrome integration", `--no-chrome` "Disable ...". The SDK has no Chrome
  option (`sdk.d.ts` 0.3.318 has only `allowClaudeInChromeWithManagedMcp`, a managed setting); `extraArgs: { chrome: null }` gives the bare
  `--chrome`, already modelled by `argvExposure()` (`src/main/setups/argv.ts`). No secret is in it.
- **When Chrome is on** (function `PPt`): false when the organization disallows it (`allow_claude_browser_extension`); false when the
  OAuth token has none of the scopes `user:profile`, `user:office`, `user:ccr_inference` (so never without a claude.ai login, and never
  for an env-var or setup-token login); then `--chrome` = on, `--no-chrome` = off; then the env `CLAUDE_CODE_ENABLE_CFC` (1 on, 0 off);
  then `claudeInChromeDefaultEnabled` in the account's `.claude.json` (the "Enabled by default" of `/chrome`), which some session kinds
  ignore ("a remote or Cowork session connects Chrome at start-up only with --chrome or with CLAUDE_CODE_ENABLE_CFC=1").
- **Fixture probe (no login), SDK `query()` with `extraArgs: { 'mcp-config': <file>, chrome: null }`, scratch HOME and CLAUDE_CONFIG_DIR,
  stub `security`:** `init.tools` had no Chrome tool and `init.mcp_servers` was `[]`, with and without `--chrome` (26 tools both times);
  the turn ended "Not logged in". No manifest was written under the scratch HOME. Consistent with the scope gate above. **Live (P-A, 2026-11-12):** a
  logged-in SDK (stream-json) session with `extraArgs: { chrome: null }` lists `claude-in-chrome` in `init.mcp_servers` with status `connected`
  at `init`, 22 `mcp__claude-in-chrome__*` tools in `init.tools` (browser_batch, computer, file_upload, find, form_input, get_page_text,
  gif_creator, javascript_tool, list_connected_browsers, navigate, read_console_messages, read_network_requests, read_page, resize_window,
  select_browser, shortcuts_execute, shortcuts_list, switch_browser, tabs_close_mcp, tabs_context_mcp, tabs_create_mcp, upload_image), and
  `mcpServerStatus()` after the first `result` says `connected` (both runs of account 1).
- **Each start rewrites the native host** (function `Edt`, `setupClaudeInChrome`, runs whenever Chrome is on for a session): it writes the
  wrapper `$CLAUDE_CONFIG_DIR/chrome/chrome-native-host` (`#!/bin/sh` ... `exec <cmd> --chrome-native-host`) and the manifest
  `com.anthropic.claude_code_browser_extension.json` (`path` = that wrapper, origin `chrome-extension://fcoeoabgfenejglbffodgkkbkcdhcgfn/`)
  into the NativeMessagingHosts folder of every Chromium browser it knows (Chrome, Brave, Arc, Chromium, Edge), only when the content
  differs. `<cmd>` (function `nye`): `~/.local/bin/claude` when the running binary lives in the native installer's versions folder, else
  the running binary itself (`process.execPath`). So a Dozer session points the ONE global manifest at its account's wrapper and at the
  bundled binary of the app it runs in; the last session to start wins. A first-time install may open `https://clau.de/chrome/reconnect`
  in the browser. **Live (P-C, 2026-11-12):** after the runs, the wrapper of each account was `exec <worktree>/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude --chrome-native-host`
  (before, `~/.local/bin/claude`): the bundled binary of the app that ran the session. The manifest of Chrome, Brave, Arc, Chromium and Edge kept
  pointing at account 1's wrapper during the runs of account 1 and, after the run of account 2, all five pointed at account 2's wrapper:
  the last `--chrome` start wins, confirmed.
- **The bridge is per macOS user, not per account.** The native host listens on `/tmp/claude-mcp-browser-bridge-<user>/<pid>.sock`
  (folder checked for mode 0700, owner, no symlink); a session's Chrome MCP client lists every `.sock` there. Which account's wrapper the
  manifest names decides only which binary Chrome launches as the native host.
- **Pairing did NOT refuse another account (live, P-D, 2026-11-12).** The binary holds refusal codes (`not_signed_in`, `account_mismatch`,
  `org_mismatch`) and the CLI's help text says to be "logged into claude.ai with the same account as Claude Code", but a session on account 2
  (another account and another email than the one the extension is signed in to) got `claude-in-chrome` `connected` at `init` and after the first
  `result`, 22 tools, and its `tabs_context_mcp` call returned a result without an error (492 characters). The earlier reading, that only
  sessions on the extension's account get working Chrome tools, is false in this run; the refusal codes were not hit. Why is unknown (the
  extension may pair with any session of the same macOS user while it is signed in); do not state a pairing rule to the user (decision 616).
- **Version gap.** The native host Chrome runs and the session's binary can differ (2.1.322 versus 2.1.318 here); nothing read shows a
  version check, but the protocol is internal. **Live (P-B, 2026-11-12): worked in this run, not proven harmless.** `tabs_context_mcp` returned
  a result without an error (375 and 536 characters). Caveat: after the first `--chrome` start the wrapper of the account ran the bundled binary
  (P-C), so which binary served as the native host in the later runs is not isolated; a 2.1.318 session against a 2.1.322 native host was not
  separated from a 2.1.318 session against a 2.1.318 host.
- **Permissions.** The Chrome tools are MCP tools (`mcp__claude-in-chrome__*`); a session in `bypassPermissions` mode starts the Chrome
  server with `CLAUDE_CHROME_PERMISSION_MODE=skip_all_permission_checks` (the extension's own per-site prompts are skipped). The CLI marks
  them with an internal tool category `browser` for hosts; SDK 0.3.318 does not type it. **Live (P-D, 2026-11-12): a Chrome tool call
  does NOT always reach `canUseTool` in `default` mode.** Of two runs of account 1, `canUseTool` was never called in run 1 (the tool still ran
  and returned ok) and was called for `mcp__claude-in-chrome__tabs_context_mcp` in run 2: 1 of 2. Why is unknown (decision 617: M2 checks the
  approval card in the installed app; a missing card there becomes a follow-up slice).
- **Fixture probe of slice 63a (`scripts/probe-chrome.ts --fixture`, scratch HOME and CLAUDE_CONFIG_DIR, stub `security`, bundled CLI 2.1.318, 2026-11-11).**
  Two `query()` runs with `extraArgs: { 'mcp-config': <file> }`, the second with `chrome: null` too: both `init.tools` had 23 tools (26 in the
  first fixture run above; the count differs between runs, the rule does not), no `mcp__claude-in-chrome__*` tool and `init.mcp_servers` `[]`; both
  turns ended without a login; no wrapper or manifest was written under the scratch HOME or account. This agrees with the scope gate above.
  The live checks P-A to P-D are recorded in the bullets above (waldo, 2026-11-12, manual step M1).
- **The model sees the `instructions` of an in-process MCP server (observed, session ef66ae60, Claunes 0.7.15, bundled CLI 2.1.318, 2026-11-12).** The
  system prompt of a session has a section "MCP Server Instructions" with "## claunes-links" and the `INSTRUCTIONS` text of `src/main/sessionLinks/server.ts` word
  for word. Slice 64 uses that channel, per launch, to tell a session without Chrome tools that Chrome is off and where to turn it on; `systemPrompt` stays unset. The CLI records the
  system prompt per conversation (`snapshot`, `sdk.d.ts:2468-2489`), so a resumed conversation keeps the note it started with until it is compacted.
- **M2 in the installed app (0.7.16, 2026-11-12, waldo).** Approval cards for Chrome tools, by permission mode: in **Ask** (`default`)
  `mcp__claude-in-chrome__tabs_context_mcp`, the first call of a navigate task, raised a Claunes card ("Claude in Chrome action",
  Allow once / Allow for this session / Deny), so it reaches `canUseTool`. `mcp__claude-in-chrome__list_connected_browsers` ran without a
  card in Ask, Accept edits and Auto (three sessions, no saved allow rule in any settings file or the account's `.claude.json`): the CLI
  lets that call through without asking. In **Auto** the CLI's classifier also let `tabs_context_mcp` through without a card. This settles
  the open point of decision 617: no follow-up slice is needed; the 1-of-2 result of M1 matches a call the CLI does not ask about.

## A config dir under /dev/null (slice 68 follow-up, decision 697)

[observed 2.1.318] Probe by the session, bundled `claude` 2.1.318, a temp `HOME`, no login; whether the keychain was read was not checked: with
`CLAUDE_CONFIG_DIR=/dev/null/claunes-codex-terminal`, `claude --version` and `claude mcp list` both exit 0 ("No MCP servers configured" for the
second). Nothing appeared in the temp `HOME`: no `$HOME/.claude` and no `.claude.json` was created. With a normal temp config dir the same command
writes `.claude.json` there. An interactive `claude` and a login were not probed (decision 114). A Codex session's terminal sets this value so that
a `claude` typed or scripted there has no real config dir to use.

## Stop and a running Bash command in a Claude session (slice 68 follow-up, decision 703)

- [observed 2026-11-15, waldo, Claunes 0.8.1, Claude Code] A Claude session's Stop (the SDK `interrupt()`) ends its running foreground Bash command (the
  count file stopped at 6). A `run_in_background` command started by Claude did not outlive the session's Done (waldo's background count test). Nothing
  changes for Claude sessions.

## Command line versus control channel, re-read for SDK 0.3.327 (bundled CLI 2.1.327; PR #2, 2026-11-18)

Re-read in `node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs` 0.3.327 for the tripwire of `tests/argvSecrets.test.ts` (decision 980). The
mapping of the 0.3.318 section above holds for every option Claunes passes; only the minified names changed (`Uy` -> `ab`, `qe` -> `tt`,
`r3` -> `I7`). The no-login `probe-argv-secrets.ts` passed on 0.3.327 in run 44282889376.

- [read 0.3.327] New options `mcpServersDelivery`, `settingsDelivery`, `managedSettingsDelivery`, `disallowedToolsDelivery` (each
  `'argv' | 'initialize'`; `pluginDelivery` already existed). All default to argv (`pluginDelivery:Vs="argv",managedSettingsDelivery:Ol="argv",settingsDelivery:ad="argv",disallowedToolsDelivery:ld="argv",mcpServersDelivery:me`, `me` undefined acts as argv).
  With `'initialize'` the value goes in the initialize request instead of `--mcp-config` / `--settings` / `--managed-settings` /
  `--disallowedTools`, and the CLI gets `--await-initialize` plus `--initialize-fields <list>`. This supersedes, for 0.3.327, the line
  above that no initialize delivery exists for `mcpServers`. Dozer passes none of these options; `argvExposure()` throws on them.
- [read 0.3.327] `--await-initialize` is now also added when the CLI reads initialize at boot (`readsInitializeAtBoot`: a resume or
  continue without `pathToClaudeCodeExecutable`, or a plugin with `requiredByOrganization`). Dozer always sets
  `pathToClaudeCodeExecutable`; the flag carries no value either way.
- [read 0.3.327] An `sdk`-type MCP server runs in process only when it has an `instance`
  (`if(yn.type==="sdk"&&yn.instance)NI.set(ct,yn);else qm[ct]=yn`); one without goes to `--mcp-config`. Servers from
  `createSdkMcpServer` have one; `argvExposure()` filters on the type only, which is correct for those.

## Re-read for SDK 0.3.346 (bundled CLI 2.1.346; slice 183a, 2026-12-16)

Target chosen by waldo (decision 2068, amends 2060): 0.3.346, the last version before 0.3.347. Read in a scratch install (`npm install --save-exact
@anthropic-ai/claude-agent-sdk@0.3.346`, never in the repo) against the repo's 0.3.327: the `Options` and `Query` types of `sdk.d.ts`, the argument builder of
`ProcessTransport.initialize()` in `sdk.mjs` (its set of flags is identical to 0.3.327; only the minified names and the lines listed below differ), and the
changelog entries 0.3.328 to 0.3.346. The package ships no changelog; it is `CHANGELOG.md` of `github.com/anthropics/claude-agent-sdk-typescript` (read with
`gh api repos/anthropics/claude-agent-sdk-typescript/contents/CHANGELOG.md`). The package layout is as for 0.3.327 (`sdk.mjs` and `core-*.mjs` chunks, the binary in
`@anthropic-ai/claude-agent-sdk-<platform>-<arch>/claude`, resolvable without an `exports` map). Peer dependencies are unchanged (`@anthropic-ai/sdk >=0.93.0`,
`@modelcontextprotocol/sdk ^1.29.0`, `zod ^4.0.0`).

- [read 0.3.346] `Query.setPermissionMode(mode)` returns `Promise<SDKControlSetPermissionModeResponse | undefined>` (`sdk.d.ts:3361`; the type is `{ mode?: PermissionMode }`,
  `sdk.d.ts:6027`); it was `Promise<void>` in 0.3.327 (`sdk.d.ts:3186`; changelog 0.3.332). Minified:
  `async setPermissionMode(e,t){let r=(await this.request({subtype:"set_permission_mode",mode:e,...})).response?.mode,o=r==="manual"?"default":r;return typeof o==="string"&&Object.hasOwn(Tit,o)?{mode:o}:void 0}`.
  The answer is the mode now in effect and can differ from the one asked for; `undefined` when the answer names none or one outside `PermissionMode`; a refused mode still rejects.
  This is the only type change that breaks `sdkClient.ts` (`Promise<void>` interface, `q.setPermissionMode(mode)` passed straight through).
- [read 0.3.346] `mcpServersDelivery` defaults to `'initialize'` (breaking, 0.3.333). Minified: `mcpServersDelivery:Ei="initialize"`, then
  `PM=Ei==="initialize"&&Object.keys(Ug).length>0&&!kd` (`Ug` = the servers that are not type `sdk`; `kd` = a launch with `--sdk-url`). With `'initialize'` and at least one
  external (stdio, sse, http) server: no `--mcp-config` argument, the servers go in the initialize request, the CLI gets `--await-initialize`, the first prompt and every
  other request on the `Query` wait for the answer, `initializationResult().mcp_servers_applied` says whether the CLI took them (false: a process warning, the session may run
  without them), and a CLI older than 2.1.326 started through `pathToClaudeCodeExecutable` fails at startup. With only `sdk`-type servers (no external ones) `PM` is false: nothing changes
  on the command line. `mcpServersDelivery: 'argv'` restores the 0.3.327 mapping (one `--mcp-config <JSON>`, `env` and `headers` readable by other users). The deprecation warning of 0.3.327
  (`CLAUDE_SDK_MCP_SERVERS_ARGV_DEPRECATED`, for an app with its own Claude Code and no `mcpServersDelivery`) is gone with the new default (absent from 0.3.346's `sdk.mjs`). This supersedes the lines of the 0.3.327
  section that say the default is argv.
- [read 0.3.346] `settingsDelivery?: 'argv' | 'initialize'` EXISTS and is typed in 0.3.346 (`sdk.d.ts:2560`; added in 0.3.345; the same destructuring in `sdk.mjs`: `settingsDelivery:Ba` with no default), so
  slice 183b can set it. It concerns INLINE `settings` (an object or a JSON string) and `sandbox`; a `settings` file path always stays on the command line (`--settings <path>`). `'argv'` = today's behaviour
  (one `--settings <JSON>` flag, readable by other users, needs no CLI version). `'initialize'` = over stdin (`--await-initialize --initialize-fields settings`), needs CLI 2.1.327 or newer, the first prompt waits
  for `settings_applied`; it fails for a cloud session, `--bg`, `--worktree --tmux` and an own `--settings` in `extraArgs`. Deprecation (code `CLAUDE_SDK_SETTINGS_ARGV_DEPRECATED`, a `DeprecationWarning`, once per process):
  "This app starts its own Claude Code (pathToClaudeCodeExecutable or spawnClaudeCodeProcess) and doesn't set settingsDelivery, so its inline settings or sandbox option go on Claude Code's command line, where other
  users of the machine can read them. This default is deprecated. A future Claude Agent SDK release will send them over stdin ... Either setting stops this warning." Minified condition:
  `if(Ba===void 0&&LC!==void 0&&!kd&&(p.pathToClaudeCodeExecutable||p.spawnClaudeCodeProcess))Are()`, where `LC` is the parsed INLINE settings (undefined for a file path). So a settings FILE path never warns.
  A future release defaults to `'initialize'`.
- [read 0.3.346] Dozer today: every builder of `Options` (the session start and resume and the chat in `manager.ts`, `usageRun.ts:83`, `titles.ts:82`; `manager.ts:2539-2555` for the chat) goes through `sessionSetupOptions`
  (`options.ts:199-210`), which writes the settings and the external MCP servers to run files and returns `settings: <path>` and `extraArgs['mcp-config']: <path>`; `options.mcpServers` only ever holds in-process `sdk`-type servers
  (`manager.ts:2470-2492`). So no builder passes inline settings or an external server in `options.mcpServers`, and `settingsDelivery: 'argv'` and `mcpServersDelivery: 'initialize'` change nothing on the command line
  today: they only guard code that might pass an inline settings object or an external server later (and silence the warning of an unset `settingsDelivery` for it).
- [read 0.3.346] The command-line mapping of every option in `ARGV_KEYS` of `src/main/setups/argv.ts` is unchanged: `settings` (a path as it is; an object inline), `managedSettings` (`--managed-settings <JSON>`, or
  `--managed-settings-in-initialize` with the untyped `managedSettingsDelivery: 'initialize'`), `strictMcpConfig`, `plugins` and `pluginDelivery`, `extraArgs` (merged last; `settings` merged in), `settingSources`,
  `additionalDirectories` (`--add-dir=<dir>`; the untyped `additionalDirectoriesDelivery: 'initialize'` would move them to initialize, default `'argv'`), `allowedTools`, `disallowedTools` (untyped
  `disallowedToolsDelivery`), `tools`, `model`, `fallbackModel`, `permissionMode`, `resume`, `forkSession`, `sessionId`, `persistSession`, `maxTurns`, `includePartialMessages`, `canUseTool`
  (`--permission-prompt-tool=stdio`). Only `mcpServers` changed (its default delivery, above). `managedSettingsDelivery`, `disallowedToolsDelivery` and `additionalDirectoriesDelivery` are read by `sdk.mjs`
  (`...Delivery:$a="argv"`, `Os="argv"`, ...) but declared nowhere in `sdk.d.ts` of 0.3.327 or 0.3.346; only `mcpServersDelivery`, `pluginDelivery` and `settingsDelivery` are typed. The builder has no new fixed
  argument for Dozer (`--debug-file` is added only without `spawnClaudeCodeProcess`, as in 0.3.327).
- [read 0.3.346] `Options` gained exactly two typed keys since 0.3.327: `settingsDelivery` and `askWhenAutoModeCannotCheck` (`sdk.d.ts:2022`; auto mode: where its safety check is not available the call goes to `canUseTool`
  instead of being refused; set it only if a person answers; Dozer sets the first since slice 183b and the second since slice 188). No `Options` key was removed.
- [read 0.3.346] Other breaking or deprecation entries of 0.3.328 to 0.3.346, each judged for Dozer; none needs a code change in 183b:
  1. (0.3.340) `acceptEdits` no longer covers `mv`: it goes to `canUseTool` unless a rule such as `Bash(mv *)` allows it. Taken (decision 2068): a session in Accept edits asks for `mv`.
  2. (0.3.337) A run with an action that auto mode could not check ends with `is_error: true` and throws (`CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR=1` opts out; `auto_mode_unchecked` in `permission_denials`). Taken (decision 2068): applies to Auto-mode sessions and schedules only when the safety check is unavailable; observed on a Local model account, 2026-12-17; since slice 188 such an action asks on a card instead.
  3. (0.3.334) Auto-compact's per-model default is near 400K on most 1M models (rolling out). Model side; no code change.
  4. (0.3.346, 0.3.345) Prompt streams and `Query.streamInput()` refuse control messages (`TypeError`); passing `assistant` or `compact_boundary` messages to them is deprecated (warns). Dozer streams user messages only.
  5. (0.3.345, 0.3.346) Changes of the `sandbox` option; (0.3.339) removed `ClaudeDesignInput` and `ClaudeDesignOutput` from `sdk-tools.d.ts`. Dozer passes no `sandbox` option and imports neither type (`grep -rn` over `src`: nothing). `SendFeedbackInput` and `SendFeedbackOutput` are still in `sdk-tools.d.ts` of 0.3.346 (removed in 0.3.347).
  6. (0.3.340) The peer dependency `@modelcontextprotocol/sdk` (MCP SDK v1) and `createSdkMcpServer().instance` are deprecated; a later 0.3.x release, 7 days or more after 0.3.340, replaces the peer with `@modelcontextprotocol/server ^2.3.0`. 0.3.346 still has the v1 peer. Dozer imports `createSdkMcpServer`, `tool` and `zod` (three servers: assistant, session links, browser) and does not import `@modelcontextprotocol/sdk` itself: the release with the v2 peer is the one to re-read (watch item, not 183).
  7. (0.3.330) `query()` throws when `settings` is a JSON string that does not parse: Dozer passes paths. (0.3.341) `plugin_errors` of the init message also lists managed plugins that are missing; (0.3.341) a stderr line when a managed marketplace or plugin cannot be installed; (0.3.339) a partly streamed reply cut off by a broken connection is kept as an assistant message marked `aborted: true`. Dozer reads none of `plugin_errors`; no code change.
  8. (0.3.329, "Changed", needs code) When the macOS Keychain cannot save a refreshed login, the assistant message's `error` is now `invalid_request` (and `api_error_status` `null`), not `authentication_failed` (401). Dozer flags a sign-in failure on `authentication_failed` only (`authError.ts:20-22` `isAuthErrorCode`, used at `manager.ts:2618`); the text-pattern fallback at `manager.ts:2689` covers the result message, not this assistant message, and is unverified for this case. Decision 2069: 183b adds `isAuthFailureMessage` (rule 7b of the spec), which counts `invalid_request` only together with an auth-text match; a plain `invalid_request` never flags the account. This is the one "Changed" entry that touches Dozer code.
  9. The remaining "Changed" entries of 0.3.328 to 0.3.346 (every `- Changed` line of the changelog was read; `grep` over `src` for each name found no use unless noted), none touching Dozer code:
     - (0.3.346) The order of `supportedCommands()` and of `slash_commands` in the init message changed (the most used of Claude Code's own commands, such as `/compact`, first). `toCommandRows` and `commandList.ts:38,49` keep the SDK's order, but the only consumer, the composer's menu, sorts through `matchCommands` (`slashCommands.ts:79-95`: A-Z in two groups, or by rank then A-Z), so the visible menu order does not change.
     - (0.3.334) `SlashCommand` rows whose display name runs another command, or that cannot be sent as a slash command, are listed under their own name. `toCommandRows` takes the rows as they come (hidden built-ins dropped by name); no code change.
     - (0.3.345) Tool calls written after `AskUserQuestion` in the same reply get a skipped result once it is answered, and only read-only tools start before it. SDK and CLI behaviour; Dozer's question card answers through `canUseTool` as before.
     - (0.3.337) Auto mode reads a message sent with `origin: { kind: 'human' }` together with the question it answers. Dozer sends no `origin` on messages.
     - (0.3.335) The Agent tool's `tool_use_result.content` no longer opens with the list of tools a subagent called; Read's PDF page results are read from `tool_result`, not from `file.outputDir`. Dozer reads neither `tool_use_result` nor `outputDir`.
     - (0.3.337, 0.3.331) The error of a failed `rewindFiles()` holds the reason alone; `rewindFiles()` refuses under a managed `fileCheckpointingEnabled: false`. Dozer never calls `rewindFiles()`.
     - (0.3.331) `task_notification.output_file` names a foreground subagent's output file too. Dozer's `tasks.ts` does not read `output_file`.
     - (0.3.328) Subagents wait for their own subagents by default when `CLAUDE_CODE_FORK_SUBAGENT=0` is set; Dozer does not set that variable. (0.3.328) A shell command rewritten by a `PermissionRequest` hook has its own permission check decide the sandbox; `canUseTool` is unchanged, and Dozer passes no `sandbox` and no such hook.
     - (0.3.328) `resolveSettings()` on Windows re-reads registry policy every 6 hours (was 30 minutes); Dozer does not call `resolveSettings()`.
     - The other "Changed" entries (0.3.346 control-message `TypeError`, 0.3.346 and 0.3.345 `sandbox`, 0.3.341 `plugin_errors`, 0.3.340 `acceptEdits` and `mv`, 0.3.337 unchecked auto-mode action, 0.3.334 auto-compact, 0.3.330 `settings` JSON string, 0.3.333 `mcpServersDelivery`, 0.3.332 `setPermissionMode`) are items 1 to 7 above and the two bullets on `mcpServersDelivery` and `setPermissionMode`.
  Everything else in the range is additive (new hook events, result fields, `Settings` keys) or a fix.
- [observed 0.3.346] `scripts/probe-sdk-delivery.ts` (fixtures only, scratch HOME, CLAUDE_CONFIG_DIR and cwd, stub `security` first on PATH, no login, no model call, 2026-12-16; the stub was called 12 times, always `find-generic-password`).
  All 15 checks PASS on 0.3.346 (bundled CLI 2.1.346); the 16th line is the stub check. Runs A to C put an external stdio server in `options.mcpServers` on purpose, to exercise the options (Dozer does not):
  - B (`settingsDelivery: 'argv'`, `mcpServersDelivery: 'initialize'`, stdio server with a FAKE secret in `env`, settings FILE path): no FAKE secret on the command line, no `--mcp-config`, `--settings <path>`, `--await-initialize`, `mcp_servers_applied: true`, the stdio server connected and its `env` reached it, the settings file applied (output style). B's "no deprecation" check is only meaningful for inline settings; E and D cover that.
  - A (no delivery options): same as B on the command line (the new default is initialize); no warning for a settings file path.
  - C (control, `mcpServersDelivery: 'argv'`): the FAKE secret and an inline `--mcp-config {...}` are on the command line, so the probe can see a leak.
  - F (the shape of a Dozer session: `sdk` server in `mcpServers`, external servers as a file through `extraArgs['mcp-config']`, settings file path, B's options): no secret, `--mcp-config <path>`, `--settings <path>`, no `--await-initialize`, no warning, the file's stdio server connected with its `env`, the in-process server connected.
  - E (inline settings object, `settingsDelivery: 'argv'`): no warning; the FAKE settings secret is on the command line (inline settings are argv). D (inline settings, `settingsDelivery` unset): `CLAUDE_SDK_SETTINGS_ARGV_DEPRECATED` emitted once.
  - The same probe against the repo's SDK 0.3.327 fails exactly two checks, A (the default is argv there: secret and inline `--mcp-config`, and the MCP deprecation warning `CLAUDE_SDK_MCP_SERVERS_ARGV_DEPRECATED`) and D (no `settingsDelivery` there): B, F, C and E pass, so `mcpServersDelivery: 'initialize'` and `settingsDelivery: 'argv'` already work on 0.3.327.
  - Run it as its header says (`rolldown ... --file out/probe/sdk-delivery.mjs`, then `HOME=<scratch>/home CLAUDE_CONFIG_DIR=<scratch>/account node out/probe/sdk-delivery.mjs <scratch>`); to read an SDK that is not installed in the repo, bundle it into the scratch install's folder.
- Consequence for 183b (spec rules 6 to 10, nothing else): the type of `setPermissionMode`; `settingsDelivery: 'argv'` and `mcpServersDelivery: 'initialize'` on the four `Options` builders as an explicit guard (a no-op on the command line today, see above); `argvExposure` adds `--mcp-config` for `options.mcpServers` only with `mcpServersDelivery: 'argv'`, and when it is `'initialize'` external servers are not on the command line (an `sdk`-type server never was).
- [observed 0.3.346, slice 183b, 2026-12-16] Bumped. Four `Options` builders (session start and resume, the command list run, the usage run, the title run) spread `SDK_DELIVERY`; the tripwire of `tests/argvSecrets.test.ts` pins the 0.3.346 minified lines (`mC`, `se`, `cne`; `mcpServersViaInitialize`; `mcpServersDelivery:Ei="initialize"`); an assistant message with `error: 'invalid_request'` flags the account only with an auth-failure text (`isAuthFailureMessage`, decision 2069). `scripts/probe-argv-secrets.ts` on the bumped tree: its BEFORE run passes `mcpServersDelivery: 'argv'` (the new default no longer puts external servers on the command line), AFTER passes `SDK_DELIVERY` like the app.
  - Correction (FIX round 1): the first run of that probe in the 183b smoke was NOT stubbed. The probe never had a stub: it fixed the child PATH to `/usr/bin:/bin` in `base` (`buildSessionEnv` keeps it), so the stub `security` on the shell's PATH never reached the `claude` child (empty call log). The child most likely ran the real `/usr/bin/security` for a read-only lookup (`find-generic-password`, as in the stubbed runs below) under a scratch HOME and an empty scratch account, with no login and no model call; nothing was written or changed by it that this probe knows of. Since this fix the probe builds its own stub (`<root>/stubs/security`, exit 44, logs `$1` only), passes the child PATH `<root>/stubs:/usr/bin:/bin` in `base`, gives BOTH runs an explicit `env`, asserts before the SDK starts that the stub is first on the child's PATH (exit 1 otherwise, also in a Claunes session), and fails when the stub was never called.
  - Stubbed re-run (scratch HOME and `CLAUDE_CONFIG_DIR`, no login): all 14 checks PASS, including "the stub security was called at least once"; the stub was called 6 times, always `find-generic-password`. Secret on the command line BEFORE: yes, AFTER: no.
- Not taken (decision 2068), found in 0.3.347 and 0.3.348, for the later slice that adapts allowlists first:
  - (0.3.347, breaking) Read-only or `acceptEdits` Bash commands with `$`, brackets, comments, assignments, newlines or non-ASCII letters go to `canUseTool`; with `dontAsk` or no callback they are denied. Exposure: Ask and Accept edits sessions (more permission cards), default-mode schedules such as the GitHub watch (a card nobody answers while unattended), `dontAsk` schedules (denials). The usage and title runs use `dontAsk` with `tools: []` and cannot run Bash, so they are not affected.
  - (0.3.347) The SDK ignores a last CLI output line without a newline (only a custom `spawnClaudeCodeProcess`; Dozer sets none); `SendFeedbackInput`/`SendFeedbackOutput` types removed; `/code-review` wording; `credential_expires_at` also covers an Enterprise Admin Console sign-in; `rewindFiles()` leaves a file whose backup failed; a claimed `prewarm()` session delivers messages after its first turn begins.
  - (0.3.348) Additive: `attachments` in `UserPromptSubmitHookInput`, `usage_limit` in `SDKAPIRetryMessage`; auto mode checks an MCP tool that `toolAliases` puts in place of `Bash` like `Bash`; AskUserQuestion answers marked `replied_in_chat` wait up to 10 seconds.

## Re-read for SDK 0.3.349 (bundled CLI 2.1.349; slice 184a, 2026-12-16)

Target chosen by waldo (slice 184, P1): exactly 0.3.349. Read in a scratch install (`npm install --save-exact @anthropic-ai/claude-agent-sdk@0.3.349`, never in the repo) against
the repo's 0.3.346: `diff` of `sdk.d.ts` (210 changed lines, mostly doc comments), the argument builder of `sdk.mjs` (below), and the changelog entries 0.3.347 to 0.3.349 (`CHANGELOG.md`
of `github.com/anthropics/claude-agent-sdk-typescript`). A 0.3.350 exists (changelog: "parity with Claude Code v2.1.350", no other line); it is after the target and was not read (P1).
Each line, with what it means for Dozer (grep of `src/main` and `src/shared` unless stated):

- [read 0.3.349] No line needs a change in Dozer code beyond what slice 184 already plans: the permission change (observed below; user guide and changelog lines in 184b, P2), prompt suggestions (184b, P4), the options copy (checked, no finding) and the cross-session refusal (checked, not affected). The stop rule of the spec (rule 5) did not fire on any changelog line.
- **0.3.347 (breaking, observed below):** read-only or `acceptEdits` Bash commands with `$`, brackets, comments, assignments, newlines or non-ASCII letters go to `canUseTool`; `dontAsk` or no callback denies them.
- 0.3.347: the SDK ignores a last CLI output line without a newline (`SpawnedProcess.stdout` doc in `sdk.d.ts`: "Every message must end with a newline"). Dozer sets no `spawnClaudeCodeProcess` (only the argv classification names it, `src/main/setups/argv.ts:63`); the probes that set one (`probe-argv-secrets.ts`, `probe-sdk-delivery.ts`, `probe-session-links.ts`, `probe-nested-sessions.ts`) pass the child's `stdout` through a plain `child_process.spawn`, which does not alter lines: nothing to change. `probe-bash-permissions.ts` sets none.
- 0.3.347: `rewindFiles()` result `skippedForFailedBackup` and the leave-alone behaviour; `task_id` on the `get_task_output` response; MCP tasks for subagents (`CLAUDE_AUTO_BACKGROUND_TASKS=1`); `getSessionMessages()`, `renameSession()` and `tagSession()` fixes; `/model` after `setModel()`; auto mode and a note in front of a user message; the `/code-review` wording; the `classifierContext` description; `credential_expires_at` for an Enterprise Admin Console sign-in; removal of `SendFeedbackInput` and `SendFeedbackOutput`: none of these names occurs in `src/main` (0 hits), so no effect.
- 0.3.347: a firewall's or proxy's 403 no longer starts with "Failed to authenticate" (`error` stays `authentication_failed`). `src/main/sessions/authError.ts` flags an account by the `authentication_failed` code first (`isAuthFailureMessage`, decision 2069) and by text second, so a login problem is still caught and a proxy 403 stops matching the text. No change.
- 0.3.347: slash commands a mod hides with `command.describe` no longer appear in the init message or `supportedCommands()`; Dozer lists commands from `supportedCommands()` (`manager.ts:1159`), so they vanish from its palette too: the intended effect.
- 0.3.347: plugins of the user's `enabledPlugins` missing from pre-started sessions, and a claimed `prewarm()` session delivering messages after its first turn begins: Dozer calls neither `prewarm()` nor `startup()` (0 hits).
- 0.3.348: `attachments` in `UserPromptSubmitHookInput`, `usage_limit` in `SDKAPIRetryMessage`, auto mode for an MCP tool that `toolAliases` puts in place of `Bash`, the `anthropic-user-profile-id` header on Bedrock: no hook, no `toolAliases`, no Bedrock and no `api_retry` handling in `src/main` (0 hits).
- 0.3.348: `includePartialMessages` sends an interrupted reply's `message_stop` before the interrupt notice. Dozer sets `includePartialMessages: true` (`manager.ts:2494`) but never reads `message_stop` (0 hits): no effect.
- 0.3.347 and 0.3.348: AskUserQuestion answers marked `replied_in_chat` wait up to 10 seconds for the user's message; 0.3.349: Claude is told to wait and auto mode ignores the picks until it arrives. Dozer never sets `replied_in_chat` (0 hits): no effect.
- 0.3.349: `setMcpServers()` fixes, `readMcpResource()` `_meta.ui`, the sandboxed Monitor tool: no `setMcpServers`, `readMcpResource` or `sandbox` option in `src/main` (the `sandbox` hits are Electron `webPreferences`).
- 0.3.349: `forkSession()` copies and a session resumed with `forkSession` no longer taking over the original's `/goal`. Dozer uses `forkSession: true` once, for the first launch of a continuation (decision 90, `manager.ts:2530`); both are fixes of that path, no change. A skill with `context: fork` returning its last text: a fix.
- 0.3.349: an `interrupt()` made just before `close()` at session start is no longer dropped (`close()` doc in `sdk.d.ts`). Dozer calls `interrupt()` on Stop and on quit (`manager.ts:865`, `:1285`): a fix, no change.
- 0.3.349: a `PreToolUse` hook's deferral is refused when a non-streamed response holds other calls; Dozer registers no `hooks` option (0 hits in `src/main/sessions` and `src/main/setups`).
- 0.3.349: commands that start with a long `sleep` run and move to the background at their timeout instead of being blocked: a CLI behaviour, nothing in Dozer.
- 0.3.349: `query()` starts no process when `options.abortController` is already aborted; the query fails with `AbortError`. The session and the command-list run create a fresh `AbortController` per launch (`manager.ts:1201`, `:2451`) and abort it only on Stop or quit, after `sdk.start`; both wrap `start` in a try that releases the run files (`manager.ts:1229-1236`, `:2531-2537`); the usage run returns before `start` when it already finished (`usageRun.ts:80`); the title run passes no `abortController`. No change.
- 0.3.349: a session the SDK refuses (a Claude Code too old, say) stops its process at once and aborts `SpawnOptions.signal`: only for a custom `spawnClaudeCodeProcess`, which Dozer does not set.
- 0.3.349: `query()`, `startup()` and `prewarm()` copy the options at start (`mcpServers` entries other than in-process servers, `agents`, settings, tool lists): later changes are not sent. **Checked, no finding:** every builder builds one `Options` object and hands it to `sdk.start` once: the session (`manager.ts:2477-2534`, in-process servers made before the object, `sdkServers`), the command list (`manager.ts:1220-1230`), the usage run (`usageRun.ts:83-105`) and the title run (`titles.ts:82-106`). No assignment to a key of `options`, nor to `options.mcpServers`, follows (`grep` for `options.<key> =`, `options[...] =`, `Object.assign(options`, `delete options`, `sdkServers[` in `src/main/sessions`, `src/main/usage`, `src/main/setups`, `src/main/overview` finds only the Copilot setup, which is not the Claude SDK).
- 0.3.349: **`promptSuggestions`** sends fewer suggestions after 8 turns in a row with no action by the user (`sdk.d.ts`: "While turns run with no action by the user, such as those for finished background tasks, at most the first 8, the 16th, the 32nd and so on get one. An answer from `canUseTool` counts as an action. `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=true` lifts this limit"). Dozer turns suggestions on at `manager.ts:2497`; 184b sets the env var there (P4).
- 0.3.349 `sdk.d.ts` without a changelog line: `managedSettingsOverride` (alpha, a `resolveSettings` option and a result field), `inferenceIdpOidc`, `liveReply`, `SpawnedProcess` `closeNow?`, a doc warning on `settingSources` ("`'project'` and `'local'` load by default, and let files in or above `cwd` run commands, such as hooks, without asking"), and the `registryPolicyFingerprint` option of `resolveSettings` REMOVED (alpha, Windows registry policy). None occurs in `src/main`, `src/shared` or `scripts` (0 hits). The `settingSources` warning describes what Dozer already does on purpose (`['project','local']`, decision 63: the folder's own settings apply, a card asks before a command).
- 0.3.349: the SDK refuses messages from another config directory's sessions when `CLAUDE_CONFIG_DIR` is set and `settingSources` lacks `'user'`, unless `settings.crossSessionInbound: 'accept'` (`sdk.d.ts:10808`, with `'hold'` and `'refuse'`: "Inbound cross-session peer messages (SendMessage from your other sessions)"). **P-2, read and observed: not affected.** Dozer sets both conditions (`src/main/setups/options.ts:294` for `settingSources`, `buildSessionEnv` for `CLAUDE_CONFIG_DIR`) and uses `crossSessionInbound` nowhere. `send_to_session` (`sessionLinks/service.ts:137` to `manager.ts:1975`) never uses a Claude Code channel: it pushes the text as an ordinary user message into the target's own prompt queue (`deliverMessage`, `manager.ts:2110-2116`: `buildUserMessage`, `ensureRun`, `beginTurnKeeping`), i.e. the same stream input as a typed prompt. `scripts/probe-bash-permissions.ts` shows that path alive on 0.3.349 with `CLAUDE_CONFIG_DIR` set and `settingSources: ['project','local']`: a user message through the prompt stream reached the model in every run (check "P-2"). The refused kind is the CLI's own peer `SendMessage` between Claude Code sessions, which Dozer does not use.
- [read 0.3.349] The command-line mapping of every option in `ARGV_KEYS` of `src/main/setups/argv.ts` is unchanged; only the minified names moved again (`mC` to `HC`, `se` to `ie`, `cne` to `Soe`, `Ei` to `_u`). `mcpServersViaInitialize` still removes `--mcp-config` for `mcpServers`, `--await-initialize` still follows any `*ViaInitialize`, `managedSettings` is still `--managed-settings`. The seven strings `tests/argvSecrets.test.ts` pins read on 0.3.349 (each checked present with `String.includes` in the 0.3.349 `sdk.mjs`; the 0.3.346 strings are all absent, so the tripwire needs 184b's update):
  - `!this.options.mcpServersViaInitialize)z.push(...HC("--mcp-config",ie({mcpServers:A})))`
  - `TU=_u==="initialize"&&Object.keys(lh).length>0&&!Bd,zd=typeof l==="object"?ie(l):l`
  - `settings:uh?void 0:zd`
  - `z.push("--await-initialize");if(!L&&W&&W.length>0)for(let oe of W)`
  - ``function Soe(e,t,n){e.push(...HC(`--${t}`,n))}``
  - `else if(this.options.managedSettings)z.push(...HC("--managed-settings"`
  - `pluginDelivery:Ya="argv",managedSettingsDelivery:Md="argv",settingsDelivery:fo,disallowedToolsDelivery:qa="argv",additionalDirectoriesDelivery:Ti="argv",mcpServersDelivery:_u="initialize",`

**Observed with the real CLI, 2026-12-16 (`scripts/probe-bash-permissions.ts`, `scripts/probe-model-mock.ts`).** A local model mock on 127.0.0.1 (`POST /v1/messages` answers one `Bash` call, then `done`) with `ANTHROPIC_BASE_URL` set to it and a FAKE `ANTHROPIC_API_KEY` in the child's env only (the child's other traffic is off, and `HTTP_PROXY` and `HTTPS_PROXY` point at a closed local port; the `--version` call gets the same env): the bundled `claude` (2.1.346 and 2.1.349) runs turns against it without a login (step 0 passed; the CLI sent only `POST /v1/messages`, no other request reached the mock). Scratch `HOME`, `CLAUDE_CONFIG_DIR` and cwd; the stub `security` first on the child's PATH (asserted before the SDK starts); the stub was called 48 times per probe run (two per run) (all `find-generic-password`), so the CLI still goes through `security` with an API key set; `gh` is a stub that prints `{"state":"OPEN"}`. The session has the Claunes shape: `canUseTool` that allows, `settingSources: ['project','local']`, `settings` a file path, `SDK_DELIVERY`. "Card" = `canUseTool` was called for `Bash` (in Claunes: a permission card). Build the probe like the others (`rolldown ... --external @anthropic-ai/claude-agent-sdk --file out/probe/bash-permissions.mjs`, or into the scratch install's folder for 0.3.349) and run it with `HOME=<scratch>/home CLAUDE_CONFIG_DIR=<scratch>/account node bash-permissions.mjs <scratch>`; `--mutate-c` drops C's allow rule.

| Command (default mode unless named) | 0.3.346 | 0.3.349 |
|---|---|---|
| A `gh pr view 1 --json state --jq .state` (no rule) | card, suggestion `Bash(gh pr *)` to `localSettings` | the same |
| B `gh pr view 1 --json state --jq '.[0]'` | card | card |
| C B with `permissions.allow` `Bash(gh pr view *)` in the settings file | no card | no card |
| D `echo $HOME` | no card | **card, no suggestions** |
| E B in `dontAsk` | refused | refused |
| F `grep "[a-z]" README.md` (quoted brackets) | no card | no card |
| G D with `permissions.allow` `Bash(echo *)` | no card | **no card** (an allow rule skips the new card too) |
| H D in `dontAsk` | ran | **refused** (`Permission to use Bash has been denied because Claude Code is running in don't ask mode`) |
| I1 D in `acceptEdits` | no card | **card** |
| J1 `ls [R]*` (unquoted brackets), J2 `echo café`, J4 `ls # list`, J5 two lines | no card | **card** each (no suggestions) |
| J3 `X=1 echo hi` (an assignment) | card, suggestion `Bash(X=1 echo hi)` | card (asked before 0.3.347 too) |
| K `echo hi` | no card | no card |

- [observed 0.3.349] The 0.3.347 change is real and reaches Claunes: a `$`, an unquoted bracket, a comment, a newline or a non-ASCII letter in an otherwise read-only command (`echo`, `ls`) is now a card in `default` and `acceptEdits`, and is refused in `dontAsk`. An allow rule (G) still skips the card, with the rule in the session's settings file (`permissions.allow`); the red run on 0.3.346 fails exactly the checks D, H, I1, J1, J2, J4, J5 and D's no-suggestions.
- [observed, differs from the spec's expectation] **`gh` is not a read-only command of the CLI**: with no allow rule at all, every `gh` command (view, list, run list) is a card in `default` mode on 0.3.346 and 0.3.349, with or without `--json`, `--jq` or quotes (the CLI's suggestion is `Bash(gh pr *)`, destination `localSettings`). So runs A and B cannot show the 0.3.347 change (the spec expected A without a card), and `--jq '.[0]'` is not what makes a `gh` command ask. `grep "[a-z]" README.md` (quoted brackets) does NOT ask, so the manual step of the spec (a card for that command) will not show one: `echo $HOME` or `ls [R]*` does.
- [observed 0.3.346 and 0.3.349, review FIX 1] **The repo's own rules decide it for the GitHub watch.** `.claude/settings.json` allows `Bash(gh run list *)`, `Bash(gh pr view *)` and the other read-only `gh` forms (since 8071a39); probe runs L, M and N use exactly that list (the probe reads the file from the repo root):
  - Rules as the settings FILE (like run C), no card: `gh run list --workflow "CI Windows" --limit 5` (L1), the same with `'CI Windows'` (L2), `gh run list --branch main --limit 1 --json conclusion,databaseId,headSha --jq '.[0].conclusion'` (L3), `gh pr view 19 --json state --jq '.[0]'` (L4) and `gh run list --workflow ci-windows.yml --limit 5 2>&1 | head -5` (L5). So quoted arguments with spaces, `--json`, `--jq` paths and a pipe do not break a matching rule, on 0.3.349 as on 0.3.346. The watch's stall on 0.3.327 was therefore not the quoted argument: the rules were already in place (8071a39); the cause is not the quoted argument, and the candidates are the folder not trusted for that account (M1) or a command form that does not match a rule (L6, N).
  - Still a card with the same rules: `gh run list --workflow=CI\ Windows` (a backslash escape, L6) and `cd /tmp && gh run list --limit 5` (a `cd ... &&` in front, N): such a command no longer matches `Bash(gh run list *)`.
  - **The rules must load.** The same rules in the cwd's `.claude/settings.json` (a `settingSources` of `project`, `local`, as a Claunes session has) gave a card for every `gh` command until `<CLAUDE_CONFIG_DIR>/.claude.json` held `projects[<cwd>].hasTrustDialogAccepted: true` (M1 card, M2 no card; the flag was written only into the probe's scratch account, never anywhere else). Project allow rules apply only in a folder that the session's account has trusted; rules given as the `settings` file (as in C, L) apply without it.
  - What slice 185 needs, then: the watch's folder trusted by its account, and every `gh` command written so that it still matches a rule (no `cd ... &&` in front, no backslash escapes, a command that starts with `gh <group> <verb>`), not a rewrite to "plain" arguments. Where a command does not match a rule it is a card nobody answers in an unattended run.
- [observed, differs from the spec's text] **Allow for this session is not offered for these cards.** Claunes shows that button only when a suggestion has `destination: 'session'` (`permissions.ts:75`); the CLI's suggestions for Bash have `destination: 'localSettings'` (A, B, J3) or none at all (D, I1, J1, J2, J4, J5), so no Bash card in these runs had the button (`allow-for-session-button=false` in every line), except N, where the session suggestion is a Read rule for the folder (`//private/tmp/**`), not the command. The user guide can therefore say that an allow rule in the project's settings (`permissions.allow`, as in G), in a folder that account trusts (M1, M2), stops the card, not that **Allow for this session** does.
- [observed 0.3.349, P-2] A user message through the prompt stream reaches the model on a session with `CLAUDE_CONFIG_DIR` set and no `'user'` setting source (all 24 runs).
- Not probed: the `$` and the other triggers with a command that is NOT read-only to begin with (those ask anyway); `auto` mode; a missing `canUseTool` (the changelog says denied; Dozer always passes one).
- [slice 184b, 2026-12-16] The bump is in: `package.json` and the lock hold exactly 0.3.349 (the lock diff is the SDK and its eight platform packages only). `manager.ts` (the `promptSuggestions` line) now adds `env: { ...setup.env, CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION: 'true' }` for a non-scheduled session with suggestions on, so a suggestion still follows every turn (P4); `tests/sessionsSdk0349.test.ts` pins it. `tests/argvSecrets.test.ts` pins version `0.3.349` and the seven strings listed above, each present in the installed `sdk.mjs` (the suite is green on it).

## Re-read for SDK 0.3.353 (bundled CLI 2.1.353; slice 200a, 2026-12-21)

Target chosen by waldo (slice 200, P2): exactly 0.3.353. Read in a scratch install (`npm install --save-exact @anthropic-ai/claude-agent-sdk@0.3.353` in a folder under the temp dir, never in the repo)
against the repo's 0.3.349: `diff` of `sdk.d.ts` (490 lines, nearly all the sandbox settings schema and doc comments), the argument builder of `sdk.mjs` (below), the file lists of both packages (the
same files; only the hashed names of the 14 `core-*.mjs` chunks changed), and the changelogs of the SDK (0.3.350 to 0.3.353, `github.com/anthropics/claude-agent-sdk-typescript`) and of Claude Code (2.1.350 to 2.1.353, `github.com/anthropics/claude-code`).
Each line, with what it means for Dozer (`grep` of `src/main` and `src/shared`, 0 hits unless stated; `scripts` where named):

- [read 0.3.353] **No line needs a change in Dozer code.** The stop rule of the spec (rule 6) did not fire: no probe failed, `authorization` was sent, the formula holds, and the argument builder did not change. Basis: the SDK changelog 0.3.350 to 0.3.353 and every bullet of the CLI changelog 2.1.350 to 2.1.353 (2.1.350 and 2.1.351 say only "Bug fixes and reliability improvements"; 2.1.352 and 2.1.353 have about 250 bullets) were read one by one, and each one that can reach a session Dozer starts is in a bullet below, with its grep; the rest are named in the last bullet. Two things stay open and are [not observed], neither is a finding: the new texts of the corrected login errors, and the plan text of `ExitPlanMode` (below); both need a login or a real model, which this slice never uses (M1 of the spec covers a real turn).
- **SDK 0.3.350 and 0.3.351:** "Updated to parity with Claude Code v2.1.350" and "v2.1.351", nothing else. The CLI changelog says "Bug fixes and reliability improvements" for both.
- **SDK 0.3.352, Added:** `code: 'SESSION_NOT_FOUND'` on the errors of `renameSession()`, `tagSession()` and `deleteSession()` (none of the three is called: 0 hits); `id` on each category of `/context`'s structured usage (a second type in `sdk.d.ts:4570`; the `getContextUsage` response already had `id` in 0.3.349, `sdk.d.ts:4549`, and `src/main/sessions/panelInfo.ts:15` reads `row.id ?? null`: no change); fast mode on Google Cloud (`fastMode` in `settings`: 0 hits, Dozer sets none).
- **SDK 0.3.352, Changed:** `setMcpServers()` refuses an MCP server whose `type` is empty or null (Dozer never calls `setMcpServers`: 0 hits; its external servers travel as a file, `extraArgs: { 'mcp-config': <path> }`, `src/main/setups/runFiles.ts:14`); `/code-review` below max effort (a skill of the user's, nothing in `src/main`); `subscriptionType` of the account info reads "Claude subscription" instead of "Claude API" for a subscription login whose plan is unknown (Dozer reads `subscriptionType` from `claude auth status`, `src/main/auth/status.ts:32`, never from the SDK's account info. [not observed]: `claude auth status` is the same CLI, and 2.1.352 has the related fix "some subscription logins showing as 'Claude API'", so the card of such an account may read "Claude subscription" where it read "Claude API" before: `subscriptionLabel` (`src/renderer/src/accounts/summary.ts:11`) only capitalises the first letter of whatever the CLI reports, so the new text shows as it comes. Not settled by running `claude auth status`: no login is touched in this slice.)
- **SDK 0.3.353, Added:** `openBlockers` in the `TaskUpdate` tool's `tool_use_result` and a `tool_use_result` on a subagent's result that another subagent started (agent teams, `tool_use_result`, `TaskUpdate`: 0 hits).
- **SDK 0.3.353, Changed:** `auto` permission mode shows Claude the block rules of the settings and the `disallowedTools` patterns, on every provider, so it meets them less often. Dozer runs Auto (`permissionMode: 'auto'`, schedules and sessions); its rules are the user's own settings and Dozer's `settings` file, which sets no deny rule of its own for Auto. A fewer-blocks effect, nothing to change; Auto on a local model stays unchecked (slice 188, `askWhenAutoModeCannotCheck`).
- **SDK 0.3.352 and 0.3.353, Fixed** (no Added, Changed, Removed or Deprecated line, but each one read): `result` holding only the last text block, empty after a fallback model or a trailing thinking block (Dozer reads the `result` text only for a failed turn, `src/main/sessions/translate.ts:104`); resumed sessions losing their earlier conversation (the same fix is CLI 2.1.352, below); `content: []` after a reply and a whitespace-only system prompt (Dozer sends neither); background subagents resuming, `TaskStop`, `maxBudgetUsd` (0 hits); the sign-out while a login renews and a host that ends the process after the first control response (a CLI fix, below); `setMcpServers()` leftovers, `PreToolUse` deferral and callback fixes, `SubagentStop` hooks, `resolveSettings()` listing ignored project settings, the `anthropic-user-profile-id` header on Bedrock (no `setMcpServers`, `hooks` option, `resolveSettings` or Bedrock use in `src/main/sessions` and `src/main/setups`; `CLAUDE_CODE_USE_BEDROCK` is only in the scrub list of `src/main/profiles/env.ts:19`); `interrupt()` not ending a running Bash command after a message had interrupted the turn (Dozer's `interrupt()` on Stop and quit, `manager.ts:883`, `:1309`: a fix); MCP calls to HTTP servers failing after a dropped notification stream (a fix for the servers of the user's setup).
- **SDK 0.3.352 and 0.3.353, `sdk.d.ts` without a changelog line** (names that occur in no file of `src/main`, `src/shared` or `scripts`): the sandbox settings `network.covers`, `network.allow`, `network.ask`, `network.deny` (request rules), `network.trustGitOverSsh`, `network.allowLocalPorts`, `limits`, the TLS options `excludeDomains`, `onlyWhereNeeded` and `extraCaCertPaths`, and the managed setting `pluginRedirects`; `conversation_ended` in `TerminalReason` (`terminal_reason`: 0 hits); a doc line on `/name` in a prompt that a host did not type (it does not run a skill set to `disable-model-invocation`); a doc line on the claim of a pre-started (`prewarm()`) process: on macOS it refuses a folder whose project or local settings set `sandbox.network.covers` to `everything` (Dozer calls neither `prewarm()` nor `startup()`: 0 hits). Dozer passes no `sandbox` option to the SDK (the `sandbox` hits in `src/main` are Electron `webPreferences` and Codex).
- **CLI 2.1.352, auth and login (reach a session):** "Fixed being signed out when another program starts Claude Code and stops it right after its first answer, while your login is being renewed" (Dozer's `stop`/`interrupt` and the quit path stop sessions at any time: a fix); "Fixed headless, SDK and cloud sessions losing their earlier conversation on resume" (Dozer resumes with `resume`, a fix, the user-visible changelog line of rule 10 of the spec); "Fixed Claude Desktop sessions overwriting the signed-in account in `~/.claude.json`" (not Dozer: Dozer's sessions run on their account's `CLAUDE_CONFIG_DIR`); "Changed Pro, Max and Ultra sessions with custom certificate or TLS settings: some model requests now use paths under `/v1/messages/`" (Dozer sets no proxy and no certificate variable: `HTTPS_PROXY`, `HTTP_PROXY`: 0 hits in `src/main`; `KEPT_ENV_NAMES` of `src/main/profiles/env.ts:68` names no proxy variable, so one reaches a session only through the user's own settings; the mock of the probe saw no other path, below). The same bullet in 2.1.352, "Changed soon (January 5, 2027 or later): all paid subscriptions behind a proxy or custom CA will send some requests to paths under `/v1/messages/`", is the same case: it applies only where the user's own settings set a proxy or a CA; "Added a warning at startup when `CLAUDE_CONFIG_DIR` starts with `~`" (Dozer always sets an absolute path, `src/main/profiles/env.ts:92`).
- **CLI 2.1.353, auth and login:** "Fixed sometimes being signed out after pressing Ctrl+C at startup, or holding it to quit on macOS, while Claude Code was renewing your login" (the user-visible changelog line of rule 10; it is a fix of the CLI's own start and quit, and Dozer's session stop and app quit end a `claude` child at any moment, so it can apply there too); "Fixed the saved login not being picked up at startup on macOS when `CLAUDE_CONFIG_DIR` is set in your own settings" (Dozer sets it in the env, not in settings); "Changed `x-api-key` on requests with `ANTHROPIC_AUTH_TOKEN` and a custom `ANTHROPIC_BASE_URL`: only `ANTHROPIC_API_KEY`, `apiKeyHelper` or a custom header sets it" (**P4, observed below: not affected**).
- **CLI 2.1.353, auto-compact:** "Improved auto-compact on Bedrock, Vertex and Foundry, and with telemetry off: it no longer starts too late with code or non-English text" (**observed below: the formula of Local model accounts holds on 2.1.353, with and without Dozer's own env**).
- **CLI 2.1.352 and 2.1.353, Auto and deletes (P7), [changelog, not observed]:** 2.1.352 "Changed auto mode to block a recursive delete that its safety check flags even if an ask rule covers it, where you can allow a blocked command; the rule's prompt opens once you allow a retry"; 2.1.353 "Fixed `find` commands in the Bash tool that use both `-prune` and `-delete` deleting files in the pruned folder (macOS and Linux); such commands are now refused", "Improved the Bash permission prompt: for an `rm -r` on its own with a relative path, such as `rm -rf build`, it shows the folder the command runs in", "Improved the prompt after auto mode blocks a command" and "Fixed auto mode denying some actions because its safety check failed when it ran on Opus 5". The safety check does not run on a local mock or a Local model account (slice 188: `autoModeUnchecked`, `scripts/probe-auto-unchecked.ts` and the section "Auto mode without its safety check"), so none of these is observed here. For a Claude account in Auto, a recursive delete that the check flags is blocked even where the user's ask rule covers it; the user then allows the retry. No guide line (P7), nothing in `src/main`.
- **CLI 2.1.352 and 2.1.353, permissions and tool calls that reach `canUseTool` or the card:** "Fixed Claude being told you refused every queued tool call when you said No to one, and, in the desktop app and VS Code, that you refused a running call when you denied another" (a fix for Dozer's Deny); "Fixed Claude being told that a command or edit was rejected when you pressed Esc after it had started"; "Fixed Bash commands that set a shell variable, such as `X=1; ls`, briefly asking for permission early in a session"; "Added deny and ask rules on one parameter of an MCP tool" and "Changed `disableAllHooks`, `disableSkillShellExecution` and `skipWebFetchPreflight: false` in user settings to win over a project's `.claude/settings.json`, but not over `settings.local.json`" (Dozer's chat sessions set `disableAllHooks: true` in their own settings file, `src/main/setups/options.ts:241`; a settings file of that kind is not the user's `settings.json`, and `scripts/probe-bash-permissions.ts` passed all its checks on 2.1.353, below); "Changed Claude Code to ask for approval when a gateway's managed settings turn on `sandbox.autoAllowBashIfSandboxed`" (no gateway or managed settings).
- **CLI 2.1.353, MCP:** "Skills from MCP servers are now generally available" (they can appear in `supportedCommands()`, which Dozer lists as they come, `manager.ts:1182`); HTTP MCP fixes ("transport dropped mid-call", "Invalid session ID" after a restart, an MCP tool call that could run twice, tool list changes missed); "Changed MCP sign-ins from a link that Claude gives you: after you finish in your browser, Claude Code asks you to confirm, with No selected; sessions that can't ask are sent to `/mcp`" (Dozer's MCP sign-in is its own flow of the Connectors panel (`src/main/mcp/loginCommands.ts`, slice 154), not a link that Claude gives in a turn; the `mcp_tool` hook line and the debug-log line do not apply); the 2.1.352 removal of the experimental `CLAUDE_CODE_ENABLE_XAA` sign-in (`xaa`: 0 hits).
- **CLI 2.1.352 and 2.1.353, Local model accounts and gateways.** A Local model account has `ANTHROPIC_BASE_URL` = the user's server, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` and all seven model names set to the local model (`src/main/local/env.ts:38-44,58`); Dozer sets no `DISABLE_TELEMETRY` (0 hits). Whether the CLI counts non-essential traffic off as "telemetry off" is not known (not probed), so the lines that name "telemetry off" or "gateways" are listed as possibly reaching it; all of them are fixes or improvements and none needs Dozer code: "one very long message making every later message fail with 'Prompt is too long' on Bedrock, Vertex, Foundry and gateways, and with telemetry off" (`Prompt is too long` occurs in no file of `src/main`; it was only seen in probe (b) of slice 186a); "commands over a minute old to move to the background when a subagent has a message, on Bedrock, Vertex and Foundry, or with telemetry off (not in `claude -p` or on self-hosted runners)" and "`PostToolUse` hooks to see an empty success ... for a command moved this way" (the SDK passes no `-p` or `--print`, only `--output-format stream-json --verbose --input-format stream-json`: 0 hits of `"--print"` and `"-p"` in `sdk.mjs` 0.3.349, and the 60 `--flag` strings are the same in 0.3.353; whether the CLI's "not in `claude -p`" covers the SDK's mode is not known. Either way Dozer registers no `hooks` option and sets no `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS` (0 hits), and a background task is already shown through the task notice, slice 98); "programs started by a stopped subagent staying alive, and a subagent's result getting lost after another agent messaged it, on Bedrock, Vertex and Foundry, or with telemetry off"; "a queued message, a background task's report or an active `/goal` restarting work you had stopped, on Bedrock, Vertex and Foundry, or with telemetry off"; "attached images and files being dropped ahead of newer tool screenshots in long sessions on ... gateways"; "tool calls failing with a missing parameter behind gateways that send a call's whole input at once instead of in pieces" (can reach a Local model server; how Ollama sends a call is not probed); "the Default, `opus` and `sonnet` models failing every turn when an `ANTHROPIC_BASE_URL` gateway refuses the newest model" (not affected: every model name is the local model); "`CLAUDE_CODE_EXTRA_BODY`" (0 hits); "Improved auto mode on Bedrock, Vertex, Foundry and gateways: the safety check of a subagent's actions now reads your recent messages" (a local model has no safety check, slice 188). The auto-compact line is observed above.
- **CLI 2.1.352 and 2.1.353, Auto mode and the approval cards.** 2.1.353: "file reads and searches that Claude had lined up but not started still asking for approval after you switch to auto mode" (Dozer switches a live session with `setPermissionMode`, `manager.ts:947-956`: fewer cards, a fix); "auto mode refusing a tool call once, so that Claude had to send it again, after a hook changed that call or an earlier one in the same reply" (hooks of the user's own settings in the folder; Dozer registers no `hooks` option; a fix); "permission prompts not showing why auto mode asked about a file, Chrome or a workflow" and "Improved the prompt after auto mode blocks a command: it shows Claude's description of the command" (the reason of the CLI reaches Dozer's card as `decisionReason`, `src/main/sessions/permissions.ts:73`; [not observed] whether the new texts arrive in that field, auto mode needs a Claude login); "Claude not using an MCP web search or fetch tool in auto mode when settings deny the built-in `WebSearch` or `WebFetch`" (a fix; a chat has only `WebSearch`, `WebFetch` and `ToolSearch`, `src/main/sessions/chat.ts:10`); "Fixed Claude being told you refused every queued tool call when you said No to one" (covered above). 2.1.352: "git commands asking every time below a home folder that is a git repository (regression in 2.1.349)" (fewer cards: the card of such a command no longer repeats); "Claude not seeing why a command was flagged after you answer No to a dangerous `rm`, or to auto mode's prompt after repeated blocks, on Opus 5.5 and later models" (what Claude is told after Dozer's Deny: a fix). The recursive delete lines are the P7 bullet above.
- **CLI 2.1.352 and 2.1.353, plan mode (reaches a session).** 2.1.352: "plan mode asking you to approve a blank plan when Claude hadn't saved the plan to its file, and losing a picture pasted into the approval prompt when you approved the plan"; "a plan approved with 'clear context' starting without Claude being told its working directory, model, tools, agents and skills" (Dozer's plan card offers Approve and Keep planning only, no 'clear context'); "the first turn after `/goal`, a `!` command or an MCP prompt starting without plan mode's instructions". `ExitPlanMode` and plan mode do occur in Dozer: `src/renderer/src/chat/pickers/PlanCard.tsx:22`, `MessageList.tsx:70`, `pickers/plan.ts:7-8` and, for the fake SDK, `src/main/sessions/devFakeSdk.ts:11-12,686-690`. The card takes the plan from `input.plan` when it is a non-empty string, else from the newest `plans/*.md` file Claude wrote, else from the assistant's last text, and otherwise says that Claude did not include the plan text (`planTextOf` and `findPlanText`, `plan.ts`; `PlanCard.tsx:27`), so a request without a plan text is already handled and the fix changes at most what the card shows. [not observed]: what `input.plan` holds on 2.1.353; plan mode needs a model turn, which this slice does not make (the fake SDK only simulates it).
- **CLI 2.1.352 and 2.1.353, tools, transcripts and compaction (every session).** 2.1.353: "web fetches to show as a single tool call, without a subagent row under the prompt or a separate 'Message from @web-fetch' line" (the task rows of Dozer are built from the SDK's task messages with their `subagent_type`, `src/main/sessions/tasks.ts:118,132,183`; no code names `web-fetch` (0 hits), so a fetch simply stops producing a row; [not observed], it needs a model and the network); "tool calls that Claude put after a short `sleep` or Playwright's `browser_wait_for` running before the wait ended" (a fix of the order of tool calls); "idle compaction repeating after every pause, while freeing almost nothing" (fewer compaction notices; the threshold is the formula, observed above); "subagents starting in an empty folder after the folder Claude Code was started in is renamed or removed"; "every later message failing with an API error after a tool call with very deeply nested input"; "Claude writing made-up tool calls and test results when all tools are turned off with `--tools \"\"`" (**reaches Dozer**: the title run and the usage run pass `tools: []`, `src/main/overview/titles.ts:100` and `src/main/usage/usageRun.ts:101`; a fix, they should now never invent a call); "Claude overwriting your saved edits to a small file after you @-mentioned other lines of it, and to a Jupyter notebook that you saved while Claude was reading it"; "Bash commands never running where a login file such as `~/.bash_profile` starts another shell with `exec`", "every Bash command in the desktop app's Code tab waiting again for slow login files" and "the 'bash output unavailable' notice"; Grep and Glob ("No files found" for a missing folder; Grep on macOS repeating a search for an online-only file in 2.1.352); WebFetch's `http://` to HTTPS notice; web searches with a site written as a URL or with `*.`; "`ultrathink` being ignored when the prompt starts with a file path"; "a subagent with `memory` and `isolation: worktree` leaving an empty memory folder" (Dozer sets `ADDITIONAL_DIRECTORIES_MEMORY_ENV` in `src/main/profiles/env.ts`, a different thing; `isolation`: 0 hits); "Claude missing finished background commands and agent results when you stop background agents with Ctrl+X Ctrl+K" (terminal key). 2.1.352: "very long sessions' transcripts growing by gigabytes, and resuming slowly, because every compaction saved another list of all tool calls" (the archive only copies transcripts and its indexer reads them line by line with a guard for a very long line, `src/main/archive/index/indexer.ts:280`: smaller files, same format; not observed); "Claude repeating a connector's action, such as sending an email, when a new message from you cut it off" (a fix for chat and connector sessions); "a message being lost when you sent it after `/clear` while Claude was working" (does not reach a session: Dozer refuses `/clear`, `/reset` and `/new` before they reach the CLI, `manager.ts:766-769` calls `refusedCommand` of `src/shared/slashCommands.ts:98-101` and throws "... does not work here yet", pinned by `tests/sessionsCommands.test.ts:225`); "wake-ups that Claude schedules for itself often running as a `/loop` that nobody started" and "`/goal` running past a turn limit" (Claude's own `ScheduleWakeup` and the `/goal` command: 0 hits in `src/main`, they come through the CLI); "sessions still showing as needing input after you answered Claude's question while a background agent was running" (Dozer's "waiting for an answer" state comes from its own pending requests, `manager.ts:3200`, not from the CLI's status); "Claude still saving memories in a conversation resumed with auto-memory turned off" (`CLAUDE_CODE_DISABLE_AUTO_MEMORY`: 0 hits); "built-in tool calls being refused when a `PreToolUse` hook in managed settings returned `updatedInput` with a field the tool doesn't have" and "`FileChanged` hooks" (hooks; Dozer registers none); "server-managed `autoCompactWindow` being ignored" (a managed setting; Dozer sets `CLAUDE_CODE_AUTO_COMPACT_WINDOW` in the env of a Local model account, a different input: `autoCompactWindow` 0 hits); 2.1.352 "an unknown-command error repeating in a loop after `source ~/.zshrc` or `source ~/.bashrc` when mise is set up" (the Bash tool of every session sources the user's shell files; Dozer starts no shell of its own for it and names no `mise` (0 hits as a word); a fix); 2.1.352 "workflow agents starting over from the beginning after a usage limit reset, or when you resumed the workflow" and "a stopped teammate still running its queued tool calls" (Claude's own workflow and agent-team features, reached only when a session's model uses them; `workflow` occurs in `src/main` and `src/shared` only as the `.workflow` file extension of `files/boundary.ts:122` and as the hidden built-in `workflow-launch-exec` of `src/shared/slashCommands.ts:19`; `TaskUpdate` and `teammate`: 0 hits; fixes); 2.1.353 "Improved CPU usage during a turn, most of all with many permission rules" (every session; nothing in Dozer depends on it).
- **CLI 2.1.352 and 2.1.353, accounts, connectors, plugins and Chrome.** 2.1.352: "claude.ai connectors still showing as needing authentication in new sessions after you signed in to them again on claude.ai" and "skills synced from claude.ai failing with 'Unknown skill' after another session renewed the login, and synced plugins disappearing on a computer signed in to two accounts or organizations" (every Dozer account is its own config dir and login; a fix for the claude.ai connectors and skills of a session; Dozer turns the connectors off only for the Assistant, `src/main/setups/options.ts:54,241`); "an expired claude.ai login showing 'This session belongs to another account' when a Console key or `ant auth login` profile is also saved", "an ended subscription being reported as 'Your organization has disabled Claude subscription access', or by `/model` as a raw 'OAuth authentication is currently not allowed' error" and "messages blaming your organization for a spend limit or a usage credits setting that is your own" (changed texts of login and quota errors. Dozer flags an account as needing login by the code `authentication_failed` (or `invalid_request` with an auth text) and, as a fallback, by six text patterns (`src/main/sessions/authError.ts`: failed to authenticate, authentication error, invalid authentication credentials, an expired OAuth session or token, could not be refreshed, please run /login). None of the three quoted texts matches a pattern (0 hits). They are the OLD messages that 2.1.352 stops showing in those cases, not new ones; the code and the text that replace them are not known. [not observed]: that needs an expired login, a Console key and an ended subscription, and this slice logs in to nothing. It is an existing gap, not one the bump creates (the old texts did not match either), and nothing says it matters. Open item, no finding; M1 has no expired login, so it is not checked there). 2.1.353: "Claude Code staying on the Team plan until the next `/login` after an organization moved to Enterprise" (the plan on the account card comes from `claude auth status`, covered above). Plugins: Dozer runs `claude plugin marketplace add`, `install`, `configure` and `list --available`, each with `--json` (`src/main/plugins/accountPlugins.ts:321,329,352,394`), so these reach it: "marketplace and plugin installs and updates failing when git is set up for Git LFS but `git-lfs` is missing; installs now say when files came as LFS pointers" (a fix; the failure text is the CLI's own, `failureText`), "`claude plugin list --json` to show `${user_config.*}` placeholders for a plugin's `.mcpb` or `.dxt` server" (shown as the CLI gives it; not observed), "`claude plugin install --config` saying only 'already installed'" (Dozer never passes `--config`: a value would be in argv, `accountPlugins.ts:18`), "`claude plugin validate --strict`" and "`claude plugin disable --all`" (0 hits), "a plugin's settings, secrets and data being deleted before managed `pluginRedirects` could move the plugin" (a managed setting, none set). Chrome: "Claude in Chrome replacing a page you were filling in more often than before when you asked for another website after `/compact` (regression in 2.1.349)" reaches a session of a profile with Claude in Chrome on, which Dozer starts with `--chrome` in `extraArgs` (`src/main/sessions/chrome.ts`, `withChrome`; only the app in /Applications): a fix, no change.
- **CLI 2.1.352 and 2.1.353, Windows.** Dozer ships a Windows build, so these reach its sessions: 2.1.353 "Windows: Fixed most cases of scripts failing to move files right after you stopped a command in a slow Git repository (regression in 2.1.348)"; 2.1.352 "Windows: Fixed conversation history losing messages when antivirus, backup or sync software briefly locked the transcript file" (the transcripts that the archive copies), "programs such as `tail`, `grep` and dev servers running on after a Monitor or `npm run` was stopped" (programs of a tool call inside the CLI; no Dozer code starts or names them), "Glob and Grep finding nothing for a pattern such as `src/*.ts` when searching a folder below the working directory", "rows shifting one column further left ... after opening a background session" (terminal UI), "Improved Grep and Glob speed by reusing one search process" (`USE_BUILTIN_RIPGREP`: 0 hits). All are fixes inside the CLI; no Dozer code.
- **Lines that do not reach a session Dozer starts.** Dozer starts the CLI only through the SDK (`--output-format stream-json`), never an interactive terminal session, `claude -p` or `claude --bg` (0 hits for `claude -p`, `claude agents`, `claude doctor`, `claude install`, `claude purge`, `setup-token`, `teleport`, `rewind`, `rewindFiles`, `self-hosted`; the one `'-p'` in `src/main` is an argument of `gh release download`; `--bg` has one hit in `src/main` and `src/shared`, a CSS variable name at `src/shared/themes.ts:245`, not a CLI flag). So the lines of the terminal UI (fullscreen, thumbnails, tooltips and the hand pointer, `ctrl+x d`, vim mode, `/diff`, `/stats`, `/rewind`, `/model` and `/plugin` dialogs, the spinner, `/compact` scrollback, tmux, Ghostty, urxvt, Reduce Motion, dimming and hidden characters, desktop notifications, VoiceOver and NVDA, WSL colours, `@` file search, `/code-review` and `/claude-api` as skills the user invokes), the commands `claude doctor`, `claude purge`, `claude install`, `claude setup-token`, `--teleport`, `--agent`, `claude --bg`, `claude agents` and `/run-skill-generator`, `earlier_results` and `structured_output` of `claude -p --output-format json`, the retirement warnings for Opus 4.1 (`Opus 4.1`, `opus-4-1`: 0 hits), the managed `sandbox` fix and the sandbox network prompts, fullscreen crashes and hints (Dozer passes no `sandbox` option; a user's own `sandbox` settings are the user's), the folder trust dialog (a stream-json session shows none; the 349 section recorded that the folder needs `hasTrustDialogAccepted` for project rules), Mods (`$.mcp.call`, `$.config`), the Artifact tool (0 hits), `OTEL_LOG_TOOL_NAMES` (0 hits), `CLAUDE_CODE_SHELL` (0 hits), worktree removal and `EnterWorktree` (0 hits; Dozer only reads Claude worktrees to group sessions, `src/main/spaces/buildSpaces.ts`), `NODE_USE_ENV_PROXY` (0 hits), the Remote Control lines (`remote-control`, `remoteControl`: 0 hits in `src/main`; slice 151 is a probe in `scripts`), cloud sessions, the desktop app's own notes and `claude --resume` of a session used in the desktop app, native installs, "Self-hosted runner", `[VSCode]`, `[Claude Code on the web]`, `[Claude Tag]` and `[Code Review]` lines, the gateway defaults of Claude apps, and fast mode do not touch Dozer. The `x-api-key`, auto-compact and Auto lines are in their own bullets above.
- [read 0.3.353] **The command-line mapping of every option in `ARGV_KEYS` of `src/main/setups/argv.ts` is unchanged** (`settings`, `managedSettings`, `mcpServers`, `strictMcpConfig`, `plugins`, `pluginDelivery`, `extraArgs`, `settingSources`, `additionalDirectories`, `allowedTools`, `disallowedTools`, `tools`, `model`, `fallbackModel`, `permissionMode`, `resume`, `forkSession`, `sessionId`, `persistSession`, `maxTurns`, `includePartialMessages`, `canUseTool`); only the minified names moved again (`HC` to `bO`, `z` to `j`, `_u` to `Lu`, `Soe` to `Sie`, `uh` to `Uh`, `fo` to `_o`). How it was checked: the region of `sdk.mjs` from the `--output-format` argument to `--await-initialize` (3,800 characters) was cut from both versions, every identifier of up to three characters was replaced by one placeholder, and a `diff` of the two shows three lines, all of them names (`ee` against `Q` in the spread of `extraArgs`, `bO` against `HC` twice); the set of the 60 `"--flag"` strings of `sdk.mjs` is identical. `mcpServersViaInitialize` still removes `--mcp-config` for `mcpServers`, `--await-initialize` still follows any `*ViaInitialize`, `managedSettings` is still `--managed-settings`. **The defaults of the delivery options are unchanged:** `pluginDelivery` `"argv"`, `managedSettingsDelivery` `"argv"`, `settingsDelivery` none (a deprecation warning when an inline settings object is passed with it unset, since 0.3.345), `disallowedToolsDelivery` `"argv"`, `additionalDirectoriesDelivery` `"argv"`, `mcpServersDelivery` `"initialize"`. `SDK_DELIVERY` (`settingsDelivery: 'argv'`, `mcpServersDelivery: 'initialize'`) still sets the two that Dozer cares about.
- The seven strings `tests/argvSecrets.test.ts` pins read on 0.3.353 (each checked present with `String.includes` in the 0.3.353 `sdk.mjs`; the seven 0.3.349 strings are all absent there, so the tripwire needs 200b's update, and also stops at the version line first):
  - `!this.options.mcpServersViaInitialize)j.push(...bO("--mcp-config",ie({mcpServers:A})))`
  - `v0=Lu==="initialize"&&Object.keys(Mh).length>0&&!dp,pp=typeof l==="object"?ie(l):l`
  - `settings:Uh?void 0:pp`
  - `j.push("--await-initialize");if(!N&&V&&V.length>0)for(let oe of V)`
  - ``function Sie(e,t,n){e.push(...bO(`--${t}`,n))}``
  - `else if(this.options.managedSettings)j.push(...bO("--managed-settings"`
  - `pluginDelivery:ol="argv",managedSettingsDelivery:ip="argv",settingsDelivery:_o,disallowedToolsDelivery:sl="argv",additionalDirectoriesDelivery:Di="argv",mcpServersDelivery:Lu="initialize",`

**Observed with the real CLI, 2026-12-21 (`scripts/probe-local-compact.ts` with the new flags `--check-formula` and `--app-env`; `scripts/probe-argv-secrets.ts`, `probe-sdk-delivery.ts`, `probe-auto-unchecked.ts`, `probe-bash-permissions.ts`).** The model is a mock on 127.0.0.1 only; the child has a FAKE `ANTHROPIC_AUTH_TOKEN`, scratch HOME, `CLAUDE_CONFIG_DIR` and cwd, the stub `security` first on PATH (decision 114: the real keychain was never called; the stub was called 8 to 48 times per run, all `find-generic-password`, never forwarded), both proxies on a closed local port, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` and `DISABLE_AUTOUPDATER=1`. Build: `rolldown scripts/probe-<name>.ts ... --file <scratch install>/probe/<name>.mjs` for 0.3.353 (so the SDK import resolves to the scratch install), `--file out/probe/<name>.mjs` for the repo's 0.3.349; run with `HOME=<scratch>/home CLAUDE_CONFIG_DIR=<scratch>/account node <bundle> <scratch> --check-formula [--app-env]`.

| Run (`--check-formula`: growth 2000, 90 turns) | 65536:- (T 67000) | 100000:4 (3200) | 100000:69 (55200) | 150000:98 (117000) | 200000:94 (167000) | exit |
|---|---|---|---|---|---|---|
| CLI 2.1.349 | PASS (66000, 68000] | PASS (2000, 4000] | PASS (54000, 56000] | PASS (116000, 118000] | PASS (166000, 168000] | 0 |
| CLI 2.1.349, `--app-env` | PASS, the same range | PASS | PASS | PASS | PASS | 0 |
| CLI 2.1.353 | PASS (66000, 68000] | PASS (2000, 4000] | PASS (54000, 56000] | PASS (116000, 118000] | PASS (166000, 168000] | 0 |
| CLI 2.1.353, `--app-env` | PASS, the same range | PASS | PASS | PASS | PASS | 0 |

- [observed 2.1.353] **The compaction formula `T = min(W - 33000, pct / 100 * (W - 20000))` holds on CLI 2.1.353** at all five points, within one step of 2000 tokens, with the probe's own env and with Dozer's (no `DISABLE_TELEMETRY`, no `DISABLE_ERROR_REPORTING`, only `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`). The changelog line "Improved auto-compact ... with telemetry off" therefore changes nothing for Local model accounts: `src/main/local/env.ts` keeps its values (P3 did not fire). The ranges are identical to 2.1.349's, point for point, so the 2.1.353 CLI compacts at exactly the same usage. (The probe's default mode, without the flags, still prints three FAIL lines on both versions: its spec runs use `TURNS` 12 and 6000 per turn, and a compaction at main turn 13 counts as late there; that is how it was recorded in slice 186a and is not a change.)
- [observed 2.1.353, P4] **`authorization=yes x-api-key=no`.** Of the 237 `POST /v1/messages` requests of each `--check-formula` run, all 237 carried an `Authorization` header and none an `x-api-key`; 2.1.349 sent the same. So a local server gets the token as `Authorization: Bearer`, which is what `src/main/local/ollamaApi.ts:7` and `src/main/local/env.ts:56` rely on, and the changelog line about `x-api-key` changes nothing for Dozer: no `ANTHROPIC_API_KEY`, `apiKeyHelper` or custom header is set on a Local model account. A server that wants the token as `x-api-key` would not get it on either version (P4: recorded, nothing changed). The probe records only whether the two headers were present, never a value.
- [observed 2.1.353] No other path reached the mock (`other requests the child sent to the mock (answered 404): none`), with or without `--app-env`: no `/v1/messages/...` sub-path, no telemetry.
- [observed 2.1.353] `scripts/probe-argv-secrets.ts`: 14 PASS (a secret that is on the command line BEFORE is not AFTER; the stdio MCP server, the http MCP server, the settings, the plugins load; modes 0700 and 0600; the run folder is removed; the stub was called). `scripts/probe-sdk-delivery.ts`: 16 PASS (runs A to F: `SDK_DELIVERY` keeps the secret off the command line, `--await-initialize` and `mcp_servers_applied`, no deprecation warning for a settings file, the warning for an inline object with `settingsDelivery` unset, and the control run C that does leak). `scripts/probe-auto-unchecked.ts`: 11 PASS, A to F as in slice 188. `scripts/probe-bash-permissions.ts`: 28 PASS, every row of the table of "Re-read for SDK 0.3.349" unchanged on 2.1.353 (A to N, P-2). None of the four fails a check on 0.3.353, so no comparison with 0.3.349 was needed.
- Not probed: Auto and a recursive delete on a Claude account (the changelog lines above, a login and a real model are needed), a real Ollama server (decision 186a's formula was measured against a mock; the live check of slice 200 is waldo's manual step M1).
- [slice 200b, 2026-12-21] **The bump is in.** `package.json` pins `@anthropic-ai/claude-agent-sdk` to exactly 0.3.353 (`npm install --save-exact`); the lock diff holds the SDK, its eight platform packages and the removed stray `@openai/codex-darwin-x64` line of the root `dependencies` (its `optionalDependencies` line and package entry stay), nothing else. `tests/argvSecrets.test.ts` pins `0.3.353` and the seven strings above, and is green; `src/main/setups/argv.ts` changed in its comment only.

## Observed in slice 95 (Electron 45.2.3, macOS, 2026-11-20)

- P-1, `npx electron scripts/probe-paste-links.mjs --user-data-dir=<scratch>`: `await navigator.clipboard.readText()` returns the text written from the main process, without a prompt and without a rejection (the app sets no permission handler), on a `file:` page with focus held by `Emulation.setFocusEmulationEnabled`. A `data:` URL page has no `navigator.clipboard` (not a secure context), so a probe must load a file.
- P-2: `document.execCommand('insertText', false, 'abc')` on a focused `<textarea>` returns `true`, fires an `input` event and the value holds `abc`; one `document.execCommand('undo')` empties it again (one native undo step).
- Electron 45's main-process `clipboard.write` takes `ClipboardItem[]` (`new ClipboardItem({ 'text/plain': ..., 'text/html': ... })`) and returns a promise; the older `{ text, html }` object throws "clipboard.write expects an array of ClipboardItem" (`electron.d.ts:7470`).

## Terminal (slice 94)

Probed 2026-11-20 by `tests/terminalShellInit.real.test.ts` (real `/bin/zsh` 5.9 and `/bin/bash` 3.2.57 on node-pty, scratch HOME, macOS arm64).

- P-1: `$?` survives to `_claunes_status` in both shells, also with a user hook that runs `true` before ours (zsh: `precmd_functions+=(_user_hook)` in `.zshrc`; bash: `PROMPT_COMMAND='true'` in `.bash_profile`). `false`, `true`, `(exit 7)` print `claunes-status;1`, `;0`, `;7`, each directly before the prompt marker.
- P-1b (review fix): the user's own prompt hooks (zsh `precmd_functions`, bash `PROMPT_COMMAND`) must still see the last command's `$?`. `_claunes_status() { _claunes_rc=$?; return $_claunes_rc; }` returns it again; without the `return`, a bash hook after it printed `0` for `false` and `(exit 7)` (the assignment's own status). zsh restores `$?` per hook and was never affected. `PIPESTATUS` is still collapsed to one value for the user's hooks: the assignment in `_claunes_status` resets it.
- P-2 (observed): a multi-line block through `runBytes(text, entry.output.bracketedPaste)` gives one end pair in zsh (bracketed paste on) and one pair PER LINE in macOS `/bin/bash` 3.2 (no bracketed paste, so the lines are typed joined with `\r`). Counts after one Run, zsh / bash: `echo one\necho two` 1 / 2; three `echo` lines 1 / 3; `echo a`, blank line, `echo b` 1 / 3; a `for ... do ... done` over three lines 1 / 1 (one command, one prompt).
  Consequence: B2.4 ("one Run = one end pair") does not hold for bash with a multi-line block of several commands; the capture would end at the first line's prompt with that line's exit code and a partial output.
  Decided (decision 1113, waldo 2026-11-20): keep the one-pair rule. One Run ends at the first status+prompt pair; in a shell without bracketed paste (macOS bash 3.2) a multi-line block of several commands gives the first line's draft; zsh and single-line Runs are exact.

## P-A slice 98: the SDK's follow-up turn after a background task (observed)

Run by waldo on 2026-11-24 with `scripts/probe-followup-turn.ts`, model haiku, scratch config dir under `/private/tmp`, from a normal Terminal. It confirms the inference of Caveat 1 above and backs `isFollowUpFrame` in `src/main/sessions/manager.ts`. Frames by index (`parent` = `parent_tool_use_id`):

- **First turn.** #001 `system` init, #002 `status`, #003 `rate_limit_event`, #004-#019 `stream_event` parent=null, #020 `assistant` tool_use parent=null, #022 `background_tasks_changed`, #023 `task_started`, #024 `user` parent=null, #027 `status`, #028-#034 the second message parent=null, #035 `result` success.
- **While idle (after the first `result`, the subagent still running).** #036 `assistant` parent=set (tool_use), #037 `task_progress`, #038 `task_started` (the nested sleep), #039 `task_notification` (the nested sleep), #040 `user` parent=set, #041 `assistant` parent=set (text), #042 `task_updated`, #043 `task_notification` (the subagent), #044 `background_tasks_changed`.
- **Follow-up turn.** #045 `system` init (a fresh init precedes the follow-up turn), #046 `status`, #047 `stream_event` `message_start` parent=null (the first top-level frame), #049 and #052 `system` thinking_tokens, #054 `assistant` thinking parent=null, #060 `assistant` text parent=null, #064 `result` success.

Answers:

- (a) First top-level `assistant`/`stream_event` after the first `result`: **#047**.
- (b) Such a frame between the first `result` (#035) and the subagent's `task_notification`: **no**. Every `assistant` and `user` frame between #035 and #043 has parent=set. This holds for the subagent's own `task_notification` (#043) too, not only for the first notification (#039, the nested sleep).
- (c) A second `result` follows: **yes**, #064.

The B5.5 stop condition is not hit.

Note for running the probe: it resolves its paths with `realpath`, so a login made through `/tmp/...` sits under a different keychain key than `/private/tmp/...`. The first attempt failed with "not logged in" for that reason; log in with the resolved path.

## Quit with live ptys (slice 106; probed 2026-11-25, Electron 45.2.3, node-pty 1.1.0)

Run with `scripts/probe-quit-shells.sh 20` (8 `/bin/zsh -f` shells on node-pty in an unpackaged Electron, `app.quit()` after 500 ms, scratch HOME; the Electron binary is started directly, with `-ApplePersistenceIgnoreState YES` after the script: given first it is taken for the app path, and without it a crash makes macOS ask "reopen windows?" in a modal dialog that holds the next probe run forever).

- Q1 `mode=nowait` (today's `endShellsOnQuit`: SIGHUP at `will-quit`, no wait): `runs=20 sigabrt=10 other=0 clean=10`. Every abort report has the stack of the 0.14.0 crash: `abort` <- `__cxa_throw` <- `Napi::Error::ThrowAsJavaScriptException` <- `Napi::ThreadSafeFunction::CallJS` (pty.node). Reproduced: the SIGABRT is the exit of a shell delivered to JS after Node's teardown began.
- Q1 `mode=wait` (first `will-quit` cancelled, SIGHUP all, wait for every exit, then `app.quit()` again): `runs=20 sigabrt=0 other=0 clean=20`.
- Q2 (`wait`): `before-quit=2 will-quit=2 exits=8 ms=3`. After `event.preventDefault()` in `will-quit`, a later `app.quit()` from the windowless main process emits `before-quit` and `will-quit` again, and the app quits.

## Built-in browser (slice 112)

Probe = `scripts/probe-browser-views.mjs` (`npx electron scripts/probe-browser-views.mjs --user-data-dir=$(mktemp -d) [--jar-run=1|2]`; Electron 45.2.3, Chrome 156.0.8078.80, macOS, hidden windows, pages and downloads of its own server on 127.0.0.1 only). "one-off" = a run of the spec session on 2026-11-26 that is not in the script.

- (probe) Two `WebContentsView`s on two partitions, driven at the same time over `webContents.debugger` (CDP 1.3), each navigate, click, type, screenshot, read the accessibility tree and the console of their own page and see only their own cookie; a third view on the same partition shares the jar. Needs `Emulation.setFocusEmulationEnabled { enabled: true }` in a hidden window (30 of 30 with it, five runs in a row). A page with `sandbox: true, contextIsolation: true, nodeIntegration: false` and no preload has no `require`, `process` or `window.claunes`.
- (probe) A CDP command sent to a view that never loaded anything does not answer (`Runtime.enable` timed out after 10 s): `loadURL('about:blank')` first, then `debugger.attach('1.3')`.
- (probe) A click sent right after `did-finish-load` is sometimes lost in a visible window; after two `requestAnimationFrame`s and a `mouseMoved` first none was lost. `webContents.sendInputEvent` loses clicks too (2 of 6 visible, 1 of 3 hidden).
- (probe) `webContents.setZoomFactor(w / 1280)` on a view `w` x `w * 0.625` lays the page out at 1280x800 and a CDP click at CSS coordinates hits (w = 640, 512, 320). The zoom factor never goes under 0.25 (one-off: asked 0.203 it stays 0.25, `innerWidth` becomes 1040, the click misses). `Page.captureScreenshot` with `clip { x: 0, y: 0, width: 1280, height: 800, scale: zoomFactor / devicePixelRatio }` returns a 1280x800 PNG at every zoom. `Emulation.setDeviceMetricsOverride` with `scale` lays out at 1280x800 too, but a click at CSS coordinates misses.
- (probe) A view moved with `removeChildView` / `addChildView` to another `BrowserWindow` keeps its page, its state and the attached debugger; typing works after the move. Parking (check 3d): a view in a hidden 1280x800 window, moved to a window at 512x320 with zoom 0.4 and back at zoom 1: the click hits and the screenshot is 1280x800 each time.
- (probe) `window.open` reaches `setWindowOpenHandler`; `{ action: 'deny' }` opens nothing. `location.href = 'file:///etc/hosts'` from an http page is refused by Chromium itself. `Page.navigate` over CDP to `file:///etc/hosts` DOES load it and `will-navigate` does not fire: every address is checked by `openableUrl()` first.
- (probe, check 2a) `session.fromPartition('persist:<name>')` writes `<userData>/Partitions/<name>/Cookies`; with the same `--user-data-dir`, run 2 reads the cookie `kept=yes` (https://example.com, `expirationDate` + 1 h, `flushStore()`) that run 1 stored. (one-off) `session.fromPath(<folder outside userData>)` reports `isPersistent() === true` but writes no `Cookies` file and a second run finds no cookie; `fromPath` inside userData works.
- (probe, check 3a) Enter in a form field: `Input.dispatchKeyEvent` `keyDown` (`key: 'Enter'`, `code: 'Enter'`, `windowsVirtualKeyCode: 13`, `text: '\r'`) then `keyUp` submits the form (title `submitted`).
- (probe, check 3b) `Input.dispatchMouseEvent { type: 'mouseWheel', x: 640, y: 400, deltaX: 0, deltaY: 600 }`, two frames later: `scrollY === 600`.
- (observed, check 3c, differs from the one-off) A download in `will-download`: `item.setSavePath(target)` then `item.pause()` gives `isPaused() === true` in every case, a `done` listener added before `pause()` fires, `resume()` completes it and `cancel()` ends with state `cancelled` and the file gone. BUT `pause()` holds the bytes back only while the server is slower than the network stack's first reads. Slow server (one 64 KB chunk per 20 ms, 10,485,760 bytes): 0 bytes received after 1 s, state `progressing`, and a 65,536-byte file on disk (not 0 bytes). Fast local server: 51,200 bytes, 1,048,576 bytes and 10,485,760 bytes all reach state `completed` with every byte in the save path while `isPaused()` is true (and `cancel()` on a completed download does nothing). So "pause, then ask" does not keep a small or fast download out of the folder until the user answers. Decided by waldo (2026-11-26, decision 1292): the file is written to a staging folder under userData (`pause()` stays as best effort) and moves to the project folder only on Save.
- (one-off) The default user agent is `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.80 Electron/45.2.3 Safari/537.36`.
- Observed by waldo (2026-11-26, the installed app): a session on the Dynex account could not use the Claude in Chrome tools while the extension was signed in to the iFacto account; it worked after he switched the extension's login. This contradicts P-D of 2026-11-12 (a second account got `connected` and a working `tabs_context_mcp`). Not reproduced by a probe. The two accounts are in different organizations; the binary holds the refusal code `org_mismatch`. Treat the pairing as account or organization bound until a probe says otherwise.
- (observed, slice 112a review, 2026-11-26, Electron 45.2.3) Zoom is kept per partition and origin, not per view: `setZoomFactor(0.5)` on view A also zoomed view B on the same `persist:` partition and the same origin, and navigating A to another origin reset its zoom to 1 (going back gave 0.5 again). So a view's own zoom does not survive a navigation: the page re-applies the zoom it placed the view with after every main-frame navigation, after a load and on `zoom-changed`. Two pages of one jar on one origin that want different zooms cannot both have them; that is open for waldo before 112b.
- (probe 4a, slice 112b, 2026-11-26, Electron 45.2.3, `npx electron scripts/probe-browser-views.mjs --user-data-dir=$(mktemp -d)`, 48 of 48 checks) Two views A and B on one `persist:` partition, the same origin (`http://127.0.0.1:<port>`), one hidden 1280x800 window, a `zoom-changed` listener on each: 4a-1 `A.setZoomFactor(0.5)` fires no `zoom-changed` on A or on B (0 and 0 after 500 ms), and `B.webContents.getZoomFactor()` is 0.5 (the zoom is shared). 4a-2 `B.setZoomFactor(1)` and two `requestAnimationFrame`s in B: B's `innerWidth` x `innerHeight` is 1280x800 and a CDP click at (100, 100) on a button there hits. 4a-3 `A.setZoomFactor(0.5)` again: A's `innerWidth` is 2560. No `zoom-changed` fired over the whole step, so the `zoom-changed` re-apply of 112a cannot ping-pong between two pages of one jar.

## Windows packages (slice 113)

Checked 2026-11-26 on Gunter's Windows x64 PC (no Visual Studio) and with `npm view` / `npm pack`; the Mac side by this slice's coder.

- `@anthropic-ai/claude-agent-sdk@0.3.327` lists `-win32-x64` (and the other platforms) as `optionalDependencies`; the lockfile pins `claude-agent-sdk-win32-x64@0.3.327` (`package-lock.json:170-174`). It holds `package/claude.exe` (379,536,544 bytes) and a `package.json` with `"os":["win32"],"cpu":["x64"]` and no `exports`, so `require.resolve('@anthropic-ai/claude-agent-sdk-win32-x64/claude.exe')` resolves.
- Windows packages exist for the pinned Codex (`@openai/codex@0.170.0-win32-x64`, `codex.exe` at `vendor/x86_64-pc-windows-msvc/bin/`) and Copilot (`@github/copilot-sdk@1.0.34` optional `-win32-x64`, `copilot-runtime.exe` at `prebuilds/win32-x64/`). Not used until the Codex/Copilot slice.
- `@github/copilot-sdk-darwin-arm64` and `@openai/codex-darwin-arm64` have `os: ["darwin"]`, `cpu: ["arm64"]`; as plain `dependencies` they make `npm ci` fail on Windows (EBADPLATFORM). They are `optionalDependencies` since slice 113 (exact pins unchanged); the lockfile marks them `"optional": true`.
- `package-lock.json` marks `better-sqlite3@13.0.3` `"hasInstallScript": true` although its `package.json` says `"gypfile": false`; `npm ci` therefore runs `node-gyp rebuild` for it. On a Windows PC without Visual Studio that fails ("Could not find any Visual Studio installation to use") before any `postinstall`. `electron-builder install-app-deps` fails the same way.
- `better-sqlite3@13.0.3` ships N-API binaries `prebuilds/{darwin,linux,linuxmusl,win32}-{x64,arm64}.node`; `node-pty@1.1.0` ships `prebuilds/{darwin,win32}-{x64,arm64}/`. After `npm ci --ignore-scripts` and `node node_modules/electron/install.js`, both load under Electron 45.2.3 on Windows x64 (`select sqlite_version()` answers `3.53.4`, `node-pty` exports `spawn`).
- `--ignore-scripts` also skips `electron`'s `install.js` (no `dist/electron.exe`) and `node-pty`'s `scripts/post-install.js` (copies `conpty.dll` and `OpenConsole.exe` on win32); `scripts/install-windows.mjs` runs both.
- vitest 5.1.0: `--reporter=default --reporter=json --outputFile.json=<file>` writes the JSON report beside the console output; `testResults[]` entries have `name` (absolute path) and `status` (`passed` / `failed`), checked on the Mac 2026-11-26.
- npm 11.6.2 on the Mac rewrites unrelated lockfile entries (drops `libc` and `peer` markers) when it regenerates `package-lock.json`; slice 113 therefore edited the lockfile by hand for the two optional packages only (root `optionalDependencies`, `"optional": true`). `npm ci --dry-run` accepts it.
- The coder's Mac for slice 113 is an Intel Mac (x86_64): `node_modules` there holds the `darwin-x64` platform packages, so tests that read the arm64 packages (`codexBinary` installed-version check) and `cliRunnerStart` fail on a clean main too.
- B9 (2026-11-27, local run, not the `windows-2025` CI job: the Actions budget was exhausted): on Gunter's Windows x64 PC (no Visual Studio) the install, `npm run typecheck`, `npm run build` and `npm test` all pass with every test file included. `tests/windows-known-failures.txt` is therefore empty (header only): 0 known failures.

## Windows folder rights (slice 114)

Probed 2026-11-26 on Gunter's Windows PC (spec session); the coder's Mac only runs the injected-fake tests.

| Fact | Command | Consequence |
|---|---|---|
| Node ignores POSIX modes on Windows: `statSync(...).mode & 0o777` is `666` for `electron.exe`, `package.json`, `scripts/smoke.sh` | `node -e "...statSync(f).mode..."` | `0600`/`0700` protect nothing there; the private root (decision 1317) does. |
| Default ACL of the user profile and `%TEMP%`: SYSTEM, Administrators, the user, Full control, inherited | `icacls %USERPROFILE%`, `icacls %TEMP%` | Default homes are private already. |
| Default ACL of `C:\`: `Authenticated Users:(OI)(CI)(IO)(M)`, `BUILTIN\Users:(OI)(CI)(RX)` | `icacls C:\` | A home such as `C:\claunes` would be readable and changeable by every user. |
| `icacls <dir> /inheritance:r /grant:r *<userSid>:(OI)(CI)F *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F` exits 0, leaves exactly those three entries; a file created later shows them as `(I)(F)` | scratch folder probe | The private root works and is inherited. |
| One such icacls call takes about 135 ms | `Measure-Command` | Two calls per start cost about 0.3 s, Windows only. |
| icacls exits 2 on a missing folder with a localised message | `icacls C:\does-not-exist-claunes /inheritance:r` | Only exit codes are trusted; built-in accounts are given by SID. |
| `C:\Windows\System32\whoami.exe /user /fo csv /nh` prints `"pc\user","S-1-5-21-...-1001"` | on Gunter's PC | The SID is the second CSV field. |
| In Git Bash `whoami` on the PATH is Git's own, without `/user` | `where whoami` | Both tools are called by absolute path under `%SystemRoot%\System32`. |
| `dialog.showErrorBox` may be called before `ready` | `node_modules/electron/electron.d.ts:8224-8229` | The refusal dialog works before the window exists. |

## Built-in browser (slice 120)

- (probe B0, slice 120a, 2026-11-27, Electron 45.2.3, macOS arm64 Retina, `npx electron scripts/probe-browser-fit.mjs --user-data-dir=$(mktemp -d)`, 8 of 8 checks) P-1 screenshot of a 1280-wide page with a 4 px border on all four edges. (i) A VISIBLE 800x600 window, view 640x500 at zoom 0.5 (the page lays out 1280x1000): S1 `Page.captureScreenshot` clip `{0,0,1280,1000, scale: zoom/dpr}` gives a 1280x1000 PNG but the page sits shrunk in its top left (no border at any edge: today's bug), S2 `scale: 1/dpr` and S3 `scale: 1` give 2560x2000 and no borders, S4 `webContents.capturePage()` (1280x1000, the view's device pixels) then `nativeImage.resize({ width: 1280, height: 1000 })` gives 1280x1000 with all four borders at the four edges. In that placement `devicePixelRatio` reads 1 (the hardware 2 times the zoom 0.5), so zoom/dpr is the wrong ratio. (ii) A hidden 1280x1000 window at zoom 1 (`devicePixelRatio` 2): S1, S2 and S4 pass (S3 is 2560x2000); `capturePage()` there is 2560x2000. The formula of B4 is S4: the first S that passes in both placements.
- (probe B0, P-2) A hidden 1280x1600 window with a view of 1280x1600 at zoom 1: `innerWidth` x `innerHeight` is 1280x1600; S1, S2 and S4 give a 1280x1600 PNG with all four borders (`capturePage()` is 2560x3200, resized to 1280x1600).
- (probe B0, P-3) A page served with `Content-Security-Policy: default-src 'none'; script-src 'none'`: a CDP `Runtime.evaluate` runs anyway and attaches a `<div>` with a closed shadow root to `document.documentElement`; a CDP click at the centre of a button under that element (`pointer-events: none`) reaches the button (a listener added by another evaluate fired). The CSP blocks the page's inline `onclick` and `style=` attributes, but not `element.style.cssText` set from script.
- (observed while probing) A visible window that is not focused does not run `requestAnimationFrame` until `Emulation.setFocusEmulationEnabled { enabled: true }` is sent to its view; without it a two-frame wait times out. Closing the only visible window quits the app unless a `window-all-closed` listener exists.

## Terminal on Windows (slice 116)

- (probe on Windows 10.0.26300, Electron 45.2.3 as node, node-pty 1.1.0, PowerShell 5.1.26100.9818, 2026-11-26) A `prompt` function printing `ESC]6973;claunes-status;<rc>BEL ESC]6973;claunes-prompt BEL` passes both markers through ConPTY, with the system ConPTY and with the bundled `conpty.dll` (`useConptyDll: true`); `cmd /c exit 3` gives status `3`.
- During `ping` `pty.process` is `"xterm-256color"` (`windowsTerminal.js:181-185` returns the `name` option): no busy check by process name on Windows; slice 116 uses "Enter sent, no prompt marker since".
- `kill(signal)` throws `Signals not supported on windows.`; closing the shell prints `Error: AttachConsole failed` from `node-pty/lib/conpty_console_list_agent.js:13` (a helper node-pty forks on kill). Noise only, not fixed.
- `powershell.exe -NoLogo -NoProfile -NoExit -EncodedCommand <base64 UTF-16LE>` runs the init (a global set there is visible at the prompt); PSReadLine 2.0.0; no `ESC[?2004h` (no bracketed paste), so a multi-line Run is typed line by line; after `[Console]::OutputEncoding = UTF8 (no BOM)`, `"hé ──"` prints right.
- Execution policy: CurrentUser `RemoteSigned`, others Undefined (a default client is `Restricted`): why the init is a command, not a file.
- (probe B8, slice 116a round 1, 2026-11-28, PowerShell 7.5.4 on macOS, node-pty on a Unix pty, scratch HOME, the REAL `powershellInit.ts` text as `-EncodedCommand`; `tests/terminalPowershellInit.real.test.ts`, `scripts/probe-terminal-windows.cjs`) One prompt marker per prompt; status `3` after `sh -c 'exit 3'` (`pwsh -NoProfile -Command exit 3`); profile-set `ANTHROPIC_API_KEY`, `CLAUDE_CODE_X`, lowercase `claudecode` and `CLAUDE_CONFIG_DIR=/evil` are undone at the first prompt (`CLAUDE_CONFIG_DIR` is the account's again); a throwing profile prints a warning and the shell goes on; the `ClaunesConfigDir` constant cannot be overwritten; `$PROFILE` is set under `-NoProfile`; no `ESC[?2004h` (no bracketed paste); UTF-8 `é──` prints right; `noHistory` gives `SaveNothing`. PSReadLine sends `ESC[6n` (cursor position) at start and after output: a pty harness must answer it (`ESC[1;1R`) or the prompt stalls.
- (probe B8b, slice 203, 2026-12-22, PowerShell 7.6.0 on macOS locally, 5 runs; hosted `macos-26-intel` runner, run 50920908354, pwsh version not logged by the run (the image readme lists 7.6.11); the REAL init in `tests/terminalPowershellInit.real.test.ts`) After EVERY prompt marker of all four tests (first prompt, after a command, after a step with no output such as `$env:ANTHROPIC_API_KEY = 'leak'`) an `ESC[6n` follows the marker in `out` by the time 250 ms of silence have passed: 9 of 9 steps per run, wait 0 ms, the same on hosted. An `ESC[6n` can also arrive in the same chunk just BEFORE the marker; only one at an index after the latest `ESC]6973;dozer-prompt BEL` is PSReadLine starting to read input. A step typed between the marker and that `ESC[6n` is echoed by the tty and its Enter is lost (hosted x64 failures, runs 50844041163 and 50843460739), so the test waits for it.
- (observed, same probe) A profile with `Set-StrictMode -Version Latest` makes reading an unset `$global:LASTEXITCODE` throw. Before the fix the prompt function aborted before `_claunes_enforce`: a credential set in the shell survived the next command and the prompt marker was dropped. The prompt now guards it with `Test-Path variable:global:LASTEXITCODE` and runs `_claunes_enforce` in a `finally`.
- Still open: PowerShell 5.1 and pwsh through ConPTY on Windows (B8 on Windows, M1 by Gunter; the 5.1 rows above are from the spec session's probe).

## Windows packaging (slice 117)

- Observed on Windows (Gunter's PC, 2026-11-26): a test copy of the checkout showed a native title bar with Electron's default icon and Electron's default menu bar
  `File Edit View Window`; window style `0x16CF0000` (caption bit set). `titleBarStyle: 'hiddenInset'` is ignored there.
- electron-builder `win` targets `dir` and `zip` with `icon: resources/icon.png` (512 px, rendered from `resources/icon.svg`); `electronDist` holds the Windows Electron on Windows.
  The win32 Claude package (`claude-agent-sdk-win32-x64`, `claude.exe`) is in `asarUnpack`; node-pty's `build/Release/conpty/` is covered by the existing node-pty glob.
- Observed in the Windows job (runs 46112216819 and 46114607715, 2026-11-28, self-hosted runner): electron-builder first ran `@electron/rebuild` for better-sqlite3 and failed ("Could not find any Python installation to use"), so `build-windows.mjs` passes `-c.npmRebuild=false` (the N-API binaries of slice 113 need no rebuild). With that the build succeeds (`win-unpacked\Claunes Agents.exe` and the zip).
- B6 observed: the SHA-256 of the exe's extracted icon (CA-20-39-0E...) differs from `electron.exe`'s (74-D4-79-EE...), so electron-builder 26.18.0 does apply `icon.png`.
- B9 smoke observed (run 46125054336, 2026-11-28): the test copy exits 78 at start. The app log (`<CLAUNES_HOME>\logs\claunes-<date>.log`) says `a data folder is not private`, folder `<RUNNER_TEMP>\claunes-smoke`, reason `could not read your Windows account (whoami: 0)`. `whoami /user` on the runner answers `nt authority\network service  S-1-5-20` (exit 0), and `parseUserSid` in `src/main/platform/privateHome.ts` accepts only `S-1-5-21-...` SIDs. The folder rights are not the problem (the scratch folders inherit user, Administrators, SYSTEM full control, plus Users read and Authenticated Users modify). The runner service runs as NETWORK SERVICE; a normal local or domain user is S-1-5-21 and passes. Azure AD accounts (S-1-12-1-...) would also be rejected: open risk, noted in `docs/WINDOWS-ROADMAP.md`, waldo decides later.
- B9 smoke observed again (run 46131027117 on 15c7f65, 2026-11-28), after waldo changed the runner service from NETWORK SERVICE to a normal Windows account: the test copy starts (114a's `ensurePrivateFolders` passes, so the S-1-5-21 rule holds for that account) and the smoke prints `Test copy — not your real app`; it only warns `could not minimise the window: Cannot read properties of undefined (reading 'windowId')`. The step still exited 1 in that run because of one test: `tests/signApp.test.ts` › `names the app, the identity, the platform and the type` timed out at 30 s (its dynamic import of the osx-sign module is slow on a cold Windows run; it passed on the earlier Windows runs). The Entra-joined risk (S-1-12-1-...) of 114a is unchanged.
- Entra ID user (PR #72, 2026-12-14, reported by Soren Klemmensen on his Entra-joined PC): `whoami /user /fo csv /nh` prints `"iconos\klemmso","S-1-12-1-<four number groups>"`, no comma in the account name, and the app exited 78 (`could not read your Windows account`). `parseUserSid` now accepts `^S-1-(5-21|12-1)(-\d+)+$` (decision 1926); S-1-5-18 and S-1-5-20 stay refused. Not yet observed: icacls with `/grant:r *S-1-12-1-...:(OI)(CI)F` on a real Entra-joined PC.
- Off Windows the scripts are checked only through fakes: `build-windows.mjs` exits 2 with `build-windows: Windows only`.

## Windows release zip (slice 118)

- (probe, slice 118a, CI Windows run 46146300424 on feat/loop-118a at f5cc327, 2026-11-28, observed on the self-hosted gunter-win runner, packaging step `package-windows-release.mjs --from latest --out dist-windows`, whole job 31 min 54 s with the 60-minute timeout) The version resource of the packaged `Claunes Agents.exe` (electron-builder 26.18.0, app 0.17.0): `ProductVersion=0.17.0.0`, `FileVersion=0.17.0`. So `ProductVersion` does NOT equal the app version (four-part); `FileVersion` does. B2 step 4 and B9 step 3 therefore pass on the `FileVersion` fallback (`judgeVersion`), as the spec planned; 118b must keep that fallback.
- `%SystemRoot%\System32\tar.exe -a -c -f <zip> -C <stage> "Claunes Agents"` writes the zip (437 654 181 bytes for 0.17.0, about 2.5 minutes with the read-back) and `tar.exe -xf <zip> -C <check>` reads it back to `check\Claunes Agents\Claunes Agents.exe`. `tar -tf` lists forward-slash entry names: `Claunes Agents/`, `Claunes Agents/chrome_100_percent.pak`, `Claunes Agents/chrome_200_percent.pak`, `Claunes Agents/Claunes Agents.exe`, `Claunes Agents/d3dcompiler_47.dll`. The zip holds one top-level folder `Claunes Agents`. No fallback to `Compress-Archive` is needed.
- The real test `tests/releaseWindows.test.ts` 'makes the zip and the sha from a folder' passed on Windows (file: 16 tests, 1 skipped, 45.8 s); `.zip.sha256` is written next to the zip.
- The slice 118a CI timeout had to rise from 30 to 60 minutes: run 46141383114 was cancelled at 30 minutes inside the test step (the tests alone took about 24 minutes under load).
- Same run: tests 512 files passed, 13 skipped, no failure; `smoke-windows` passes ('Test copy — not your real app'; the warning 'could not minimise the window: Cannot read properties of undefined (reading 'windowId')' is non-fatal). Timings: tests about 12 to 24 minutes depending on load, build and electron-builder about 5 minutes, smoke about 1 minute, the packaging step about 2 min 43 s (13:15:16 to 13:17:59), the whole job 31 min 54 s.
- Size: the zip is 437,654,181 bytes (about 417 MB); the Mac arm64 zip of 0.17.0 is 530,811,380 bytes (`gh release view`).

## Remote hosts (slice 122)

Probes of slice 122a (run by the coder on this Mac, no login, no network, 2026-11-29, Claude Code 2.1.327 bundled in SDK 0.3.327). The `--live` modes and `PROBE_SSH_TARGET` are waldo's (M1-M4) and not run yet; their results are added here.

- **T1 transport, local (`node scripts/probe-remote-transport.mjs --local`)**, observed: `/usr/bin/nc -U <socket>` (macOS nc) carried 1 MiB holding every byte value 4096 times unchanged through a unix socket echo server (1048576 bytes sent, 1048576 back, equal), then 1000 frames of 200 bytes one at a time, each echoed unchanged. Median round trip 0.02 ms. Printed: `{"probe":"T1","ok":true,"facts":{"mode":"local","nc":"nc -U <socket>","socketBytes":24,"bytesEqual":true,"bytesSent":1048576,"bytesBack":1048576,"framesOk":true,"frames":1000,"medianMs":0.02,"exitCode":"SIGTERM","stderrLast":""}}`
- T1 observed details: macOS `nc` without `-N` does not exit when its stdin ends; it runs until the socket closes, so the client (122d) ends the ssh child with a signal, never by closing stdin and waiting. A Node echo server built as `c.pipe(c)` stalled after about 140 KiB (its own write buffer filled while the readable side was paused); `c.on('data', d => c.write(d))` did not. The host of 122c must not pipe a socket into itself.
- T1 `--hello <socket> <appVersion> <testCopy 0|1>` was run against a stand-in host in a mkdtemp folder (not yet against the app: that is the smoke of 122c). It prints `T1-hello` with the frame it sent and the first reply frame, or `{"error":"ENOENT"}` for a socket that does not exist.
- T1 through ssh (`PROBE_SSH_TARGET`, M1) is **not run**: it needs Remote Login and a key login on the Mac mini. The code path was checked once with a stand-in `ssh` (`PROBE_SSH_BIN`, a script that runs the last argument with `sh -c` on this Mac): the 1 MiB and 1000-frame run passed, an unknown host name gave exit 255, a missing socket path gave exit 1 with an empty stderr line (the stand-in's, not ssh's). That proves the probe, not ssh. Not in this file until M1 ran: that `ssh -T -o BatchMode=yes ... 'exec nc -U "$HOME/.claunes/remote/host.sock"'` carries the frames unchanged, and the real exit codes and last stderr lines of the two failure forms.
- T1 observed in slice 122d (2026-11-29): macOS `nc -U <missing socket>` prints nothing to stderr and exits 1 (a socket path with no host behind it, as in `scripts/fake-ssh.sh`). So the two stderr texts of B3.5 never appear from macOS `nc`; the client also reads exit code 1 of the child as `does not accept other Macs` (ssh passes the remote command's exit status on and uses 255 for its own failures). Node's `exit` event of the ssh child can fire before its last stderr bytes are read; the client waits for `close`.
- T1 on Windows (`probe-remote-transport.mjs` ssh mode on win32, slice 149a) is **not run**: it needs Gunter's PC with a key login to the Mac mini (M-W1). Not in this file until then: whether `%SystemRoot%\System32\OpenSSH\ssh.exe` with the env of `WINDOWS_SSH_ENV_NAMES` carries the frames unchanged, its exit codes for a missing socket (1?) and an unknown host (255?), and the stderr line of an unknown host key.
- **A1 Claude cloud, no login (`probe-claude-cloud.ts`)**, observed, `claude --help` of 2.1.327 on a scratch config dir with the stub `security` first on PATH (exit 0, 313 lines): it names `--cloud [description|session_id|url]` ("Create a cloud session with the given description, or attach to an existing one by session ID or claude.ai/code URL"), `--environment <environment_id>` ("Create a new cloud session that runs on ..."), `--teleport [session]` ("Resume a teleport session, optionally specify session ID"), `--remote-control [name]` ("Start an interactive session with Remote Control enabled (optionally named)") and `--remote-control-session-name-prefix <prefix>` (default: hostname). It does **not** name `--remote`. The command list also holds `ultrareview [options] [target]` ("Run a cloud-hosted multi-agent code review").
- **A1/A2 live (M2)**: not run. Open: what `claude --cloud` does with a prompt on stdin and as an argument (exit code, stdout lines, a claude.ai URL, the length of a session id), whether `claude --teleport <id>` writes a transcript under `<config>/projects/`, and which system messages and init field names a session with `remoteControlAtStartup: true` (SDK `Settings`, sdk.d.ts line 10123 "Start Remote Control bridge automatically each session") shows.

## Windows updates from any folder (slice 130)

- Probe 1 (130a, verified 2026-12-01 on Windows x64): after `node scripts/build-windows.mjs` and `node scripts/smoke-windows.mjs latest <port>`, `builds\<stamp>\win-unpacked` holds exactly 19 top-level entries, equal to `WINDOWS_APP_ENTRIES`: `Claunes Agents.exe`, `LICENSE.electron.txt`, `LICENSES.chromium.html`, `chrome_100_percent.pak`, `chrome_200_percent.pak`, `d3dcompiler_47.dll`, `dxcompiler.dll`, `electron_wer.dll`, `ffmpeg.dll`, `icudtl.dat`, `locales`, `resources`, `resources.pak`, `snapshot_blob.bin`, `v8_context_snapshot.bin`, `version`, `vk_swiftshader.dll`, `vk_swiftshader_icd.json`, `vulkan-1.dll`. The running app adds nothing to its own folder.
- Probe 2 (130b, verified 2026-12-01 on Windows x64, PowerShell 5.1): a PowerShell started as `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand <b64>` sees `[Environment]::GetCommandLineArgs()` as exactly 7 elements: `C:\WINDOWS\System32\WindowsPowerShell\v1.0\powershell.exe`, `-NoProfile`, `-NonInteractive`, `-WindowStyle`, `Hidden`, `-EncodedCommand`, `<b64>` (the base64 unchanged), so the element after `-EncodedCommand` (case-insensitive compare) is the script. The helper elevates by starting itself again with that value.
- Observed (130b): an icacls deny of `(OI)(CI)(W,D,DC)` on a folder also makes `Get-ChildItem` on its children fail (access denied), so the real elevate test denies `(OI)(CI)(WD,AD,DC)` (create file, create folder) instead: listing still works, `Copy-Item` into it raises access denied.

## Built-in browser (slice 138)

Verified 2026-12-03 by `scripts/probe-browser-frames.mjs` (Electron 45.2.3, macOS arm64, hidden 1280x800 window, one `WebContentsView` with `sandbox: true`, pages of its own servers on 127.0.0.1 and localhost, fixture `scripts/fixtures/browser-frames/`). All F checks passed (13 of 13); the X checks are recorded for the later slice for frames of another site (144).

- **F-1**: a top-level `Runtime.evaluate` reads `document.getElementById('app').contentDocument.title` of a same-site `srcdoc` frame: `Inner app`.
- **F-2**: `document.getElementById('xo').contentDocument` of a frame on another site (`localhost` against `127.0.0.1`) is `null` (it does not throw).
- **F-3**: a CDP click (`mouseMoved`, `mousePressed`, `mouseReleased`) at the frame box (`left + clientLeft`, `top + clientTop`) plus the centre of `#err` inside it pushes `"err"` to the frame's `clicks`.
- **F-4**: `mouseWheel` with `deltaX: 3000` at a point inside `.wrap` (frame box plus its rect centre) gives `.wrap.scrollLeft === 3000`; the top window's `scrollX` and `scrollY` stay 0. A 500 ms wait before reading was enough.
- **F-5**: with the top window at `scrollY = 300` and `.wrap.scrollLeft = 0`, `scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })` on the checkbox of row 10 and two animation frames put its page centre at (444, 357), inside 1280x800; `elementFromPoint` in the frame's document at its local centre is that checkbox; a CDP click there flips `checked` from true to false.
- **F-6a**: without `replMode`, `const d = 1; d` a second time is `SyntaxError: Identifier 'd' has already been declared` (today's `run_javascript` bug).
- **F-6b**: with `replMode: true, returnByValue: false, userGesture: true, timeout: 10000`: `const e = 1; e` gives 1, `const e = 2; e` gives 2, `const r = await Promise.resolve(7); r + 1` gives 8. A primitive comes back as `result.value` even with `returnByValue: false`.
- **F-6c**: with `replMode: true`, `new Promise(...)` as the last expression returns `result.subtype === 'promise'` with an `objectId` (it is not awaited); `Runtime.awaitPromise { promiseObjectId, returnByValue: true }` gives `late`; `Promise.reject(new Error('boom'))` gives `exceptionDetails` from `awaitPromise`.
- **F-6d**: with `replMode: true`, `({ a: [1, 2] })` returns an `objectId`; `Runtime.callFunctionOn { objectId, functionDeclaration: 'function () { return this }', returnByValue: true }` gives `{ a: [1, 2] }`; `1 + 1` returns `value: 2` and no `objectId`; `undefined` returns `type: 'undefined'`.
- **F-6e**: `while (true) {}` with `replMode: true, timeout: 2000`: the `sendCommand` promise REJECTS with the message `Internal error` after 2,005 ms (it does not resolve with `exceptionDetails`); the page answers `1 + 1` with 2 afterwards. Slice 140 must treat a rejection as the timeout.
- **F-7**: a `Runtime.executionContextCreated` with `auxData.frameId` equal to the frame id of `#app` and `auxData.isDefault === true` was seen; `DOM.describeNode { objectId }` of the `#app` element gives that same `node.frameId`; `Runtime.evaluate { expression: 'document.title', contextId, replMode: true }` gives `Inner app`.
- **F-8**: `elementFromPoint` in the frame's document at the centre of `#cov` is `#lid`.
- **F-9**: at the end of `loadURL` (55 ms in the run) the frame has 0 rows; a 200 ms poll saw `USER.A` 1,618 ms later (the page's own timer is 1,500 ms).
- **X-1**: `Target.setAutoAttach { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }` then a reload: one `Target.attachedToTarget` with `targetInfo.type === 'iframe'` arrives for the frame on another site; `sendCommand('Runtime.evaluate', { expression: 'document.title', returnByValue: true }, sessionId)` gives `cross`.
- **X-2**: `DOM.describeNode` of `#xo` gives `node.frameId` equal to that target's `targetInfo.targetId` (same value).
- **X-3**: setting `#xo.src` to a page on the same host (`127.0.0.1`) but another port: no new target; the old iframe target is detached (1 `Target.detachedFromTarget`); the page shows up in the main session as a new execution context (`isDefault: true`) with the same `frameId` as before; `contentDocument` is still `null` from the top (another origin, same site). The `frameId` of an element does not change with its `src`.
- **X-4**: a CDP click at the box of `#xo` plus the centre of `#c` raised `window.hit` to 1 in the frame (read through its session), but only after a 500 ms wait after the target attached; the first run, without the wait, left `window.hit` undefined. A click sent at once after the attach is lost, like the one after a load.
- **X-5**: `mouseWheel` over `#xo` with a 3,000 px tall body set through its session did not change that frame's `scrollY` (0); the top window scrolled by 100 instead. Scrolling inside a frame of another site needs more than a wheel at the main session (a later slice).


## Built-in browser (slice 148)

Verified 2026-12-03 by `scripts/probe-browser-unload.mjs` (Electron 45.2.3, macOS arm64, hidden 1280x800 window, one `WebContentsView` with `sandbox: true`, fixture `scripts/fixtures/browser-frames/stay.html`, a server of its own on 127.0.0.1). U-1, U-2, U-3 and U-5 passed (4 of 4); `RESULT: 4 of 4 checks ok`, exit 0. "Armed" means a click on `#arm` (or on `#arm-frame` inside the same-site frame) set `window.onbeforeunload`.

- **U-1**: after a click on `#arm`, `wc.loadURL(<index.html>)` fires `will-prevent-unload` 3 to 4 ms later (inside the call, before anything else). Without `event.preventDefault()` the address is still `stay.html` 1,000 ms later. The promise of `loadURL` REJECTS (3 to 5 ms) with `ERR_ABORTED (-3)`. The events: `will-prevent-unload`, then `did-fail-load` (code `-3`, `ERR_ABORTED`, main frame), then `did-stop-loading`; no `did-start-navigation`. So a stay is a `loaded` event of the view (`did-stop-loading`) after a `failed` -3 that the page ignores: `will-prevent-unload` comes first and is the only reliable sign.
- **U-2**: with `event.preventDefault()` in the listener the same `loadURL` resolves (about 60 ms), `did-start-navigation` follows the event, and `index.html` loads (title `Frame fixture`).
- **U-3**: with the handler set from inside the same-site `srcdoc` frame (a click on `#arm-frame`), the event fires and the page stays, as in U-1.
- **U-4** (info): a page that sets `onbeforeunload` itself (`stay.html?armed=1`) and got no click: the event does NOT fire, and `index.html` loads. Chromium asks only after a user gesture on the page.
- **U-5**: after a click on `#arm`, `wc.reload()` and `wc.navigationHistory.goBack()` each fire `will-prevent-unload` (3 to 4 ms), end with `did-fail-load` -3 and `did-stop-loading`, and the page stays on `stay.html`. Their calls return nothing to reject.
- **U-6** (info): `wc.close()` on an armed page does not fire `will-prevent-unload` and the web contents is destroyed within 1 ms: closing a page is not held up (P6 rule 4 holds).
- **Smoke (observed)**: with an instant answer (a test copy), the repeat after Leave started before the `did-fail-load` (-3) and `did-stop-loading` of the aborted load had reached the page; those events clear `leaveOnce`, so the repeat stayed. `BrowserPages.askLeave` therefore waits for `view.loading()` to be false (at most 2 s) before it repeats.

## Prompt suggestions (slice 150; read in SDK 0.3.327, not yet observed with a live call)

- **[read 0.3.327]** The option `promptSuggestions?: boolean` (`sdk.d.ts:2225-2241`): when true the agent emits a `prompt_suggestion` message after each turn; at most one per turn, after the `result`, so a consumer must keep reading the stream after `result`. Suppressed on the first turn, after API errors, in plan mode, near or at the plan usage limit, by `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false`, and by `promptSuggestionEnabled: false` in settings.json (`sdk.d.ts:9840-9843`).
- **[read 0.3.327]** The message is `{ type: 'prompt_suggestion'; suggestion: string; uuid: UUID; session_id: string }` (`sdk.d.ts:6171-6179`), a member of `SDKMessage` (`sdk.d.ts:5866`).
- **[read 0.3.327]** The option travels in the initialize request: `grep -o "promptSuggestions:this.initConfig?.promptSuggestions" node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs` has one hit. It is not a command-line argument, so `src/main/setups/argv.ts` lists it under `NON_ARGV_KEYS`.
- Whether a live call really sends the message on the second turn, how long after `result`, and in which session state: manual step M1 (`scripts/probe-prompt-suggestions.ts`), recorded here when waldo has run it.

## Claunes Assistant (slice 152)

- **[read 0.3.327, not observed]** The SDK `Settings` has `disableClaudeAiConnectors?: boolean`: "When true in any settings source, claude.ai MCP cloud connectors are not auto-fetched or connected, and a claudeai-proxy server passed explicitly ... does not connect either ... Any-source-true wins" (`sdk.d.ts:7681-7684`). The bundled CLI names the same opt-out in its text: "Automatic loading of claude.ai connectors is disabled in this Claude Code session (disableClaudeAiConnectors setting or ENABLE_CLAUDEAI_MCP_SERVERS env var)" (`perl -ne 'while(/([\x20-\x7e]{0,220}ENABLE_CLAUDEAI_MCP_SERVERS[\x20-\x7e]{0,220})/g){print "$1\n"}' node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude`, 2026-12-04). Claunes puts the key in the Assistant's settings run file only (decision 80, no env variable); `tests/setupsAssistant.test.ts` is the proof that Claunes writes it. That the CLI then really leaves the connectors out of the tool list is not observed (no live probe, P38); the `canUseTool` deny of slice 152c stays as the second layer (P40).

## Remote Control (slice 151)

Part 151a (the probe `scripts/probe-remote-control.ts` with the helpers of `scripts/probe-remote-control-core.ts`), built by Gunter's coder session 2026-12-04 on darwin-x64 (Claude Code 2.1.327 bundled in SDK 0.3.327). No login, no model call, no network. The live runs are Gunter's (M1): from a normal Terminal, never from a session.

- **Settings (read from the types, observed in `sdk.d.ts`)**: `Settings.remoteControlAtStartup?: boolean` ("Start Remote Control bridge automatically each session", `sdk.d.ts:10121-10123`) and `Settings.disableRemoteControl?: boolean` ("Disable Remote Control (claude.ai/code, `claude remote-control`, `--remote-control`/`--rc`, auto-start, and the in-session toggle). Typically set in managed settings.", `sdk.d.ts:7979-7981`), both inside `export declare interface Settings` (`:7413`); `Options.settings?: string | Settings` at `:2407`. The probe passes them as the path of a 0600 run file (decision 80); `argvExposure()` shows neither key name on the command line.
- **CLI (observed, `claude --version` and `--help` on a scratch HOME and config dir with the stub `security` first on PATH; the config dir stayed empty)**: 2.1.327. `--remote-control [name]` ("Start an interactive session with Remote Control enabled (optionally named)") and `--remote-control-session-name-prefix <prefix>` ("default: hostname") are options; `claude remote-control --help` lists `--name`, `--remote-control-session-name-prefix` (env `CLAUDE_REMOTE_CONTROL_SESSION_NAME_PREFIX`), `-c/--continue`, `--session-id`, `--permission-mode`, `--settings <file>` and `--[no-]chrome`. The flag says "interactive": whether it works headless is route `flag` of the probe.
- **Docs (`https://code.claude.com/docs/en/remote-control`, read 2026-12-04 by the spec session; the last third of the page came back as a summary, not verbatim)**: auto-start is described for "every interactive session"; `remoteControlAtStartup: true` in project or local settings is ignored; plans Pro, Max, Ultra, Team, Enterprise (Team and Enterprise: an Owner enables it); claude.ai login only, no API key; no gateway or `ANTHROPIC_BASE_URL`; not with Zero Data Retention or HIPAA; the transcript is stored on Anthropic's servers while connected; the local process must stay running. Whether a headless SDK session starts the bridge is NOT in the docs: that is what the probe asks.
- **Fixture (`node out/probe/remote-control.mjs --fixture`, observed 2026-12-04 after slice 151d, darwin-x64, built with the `rolldown` line of the script header, exit 0, nothing left in the temp dir)**: five route lines and `fixture: ok`. Every route now starts with the setting sources of a real session, `['project', 'local']` (`src/main/setups/options.ts:294`), so each argv holds `--setting-sources=project,local` where 151a had `--setting-sources=`. `setting`: `settingsKeys ["remoteControlAtStartup"]`, argv `--setting-sources=project,local --no-session-persistence --settings <scratch>/run/probe-rc/settings.json`; `flag`: `extraArgKeys ["remote-control"]`, argv `... --remote-control` (no settings file); `plain`: no keys, argv `--setting-sources=project,local --no-session-persistence`; `disabled`: `settingsKeys ["disableRemoteControl"]`, same argv shape as `setting`; `local-false`: no run-file settings and no extraArgs, argv as `plain`, plus `localSettingsKeys ["remoteControlAtStartup"]` read back from `<scratch>/.claude/settings.local.json` (`{"remoteControlAtStartup":false}`, the file the route writes; the probe takes it away again after a live run). So the bridge keys reach `claude` only through a file, and the flag route is the one place a name goes on the command line.
- **Live (M1), not run.** Placeholders, one JSON line each (probe `A2`, facts `route`, `subtypes`, `initFieldNamesWithRemoteOrBridge`, `typesAfterResult`, `resultOk`, `listedByUser`, `caffeinateAssertions`, `holdSeconds`): `setting` with `/config` off (not run); `flag` with `/config` off (not run); `plain` with `/config` off (not run); `plain` with `/config` on (not run); `disabled` with `/config` on (not run); `local-false` with `/config` on (not run; information only: does `false` in local settings keep the bridge off when `/config` turns it on). The verdict is Gunter's, by the gate of Step 2 rule 5 in `docs/slices/151-remote-control.md` (decisions 1685-1697): **G1** route `setting`: `listedByUser: 'y'` and `resultOk: true`. **G2** route `disabled` with `/config` on: `listedByUser: 'n'` and `resultOk: true`, **and** one of: route `plain` with `/config` on gives `listedByUser: 'y'` (the `/config` source reaches a session, and the disable key beats it); or route `plain` with `/config` on gives `listedByUser: 'n'` (the `/config` source does not reach a Claunes session at all; the verdict line says so, and G2 counts as passed).

## MCP login and headers (slice 154)

Probe `scripts/probe-mcp-login-headers.ts` (steps H-1 to H-6), run 2026-12-07 by the 154a coder, bundled `claude` 2.1.327 (SDK 0.3.327), macOS arm64. Fixture OAuth `http` server on 127.0.0.1 (authorization server `/t/<TenantId header>` with a `TenantId` header, else `/common`), scratch HOME, scratch config dirs, stub `security` (exit 44), stub `open` (records the URL, so no browser opens), `buildSessionEnv()`; no login to anything real, no model call. Result `RESULT: PASS`, 10 checks.

- **[observed] A login is keyed on name, type, URL and headers, not on name and URL (corrects 19a P-3 and decision 113).** Read in the bundled CLI (function `Vc(e,n)`): `name|sha256({type,url,headers||{}})[:16]`. H-2: `add-json` of `{type,url,oauth}` without headers, login finished against `/common`; a session whose config adds `headers: {TenantId}` is then `needs-auth`, while a session with the config without headers is `connected`. That is the Business Central bug of 2026-12-07.
- **[observed] `mcp login` sends the registered headers on discovery.** H-3: after `add-json` of the config with headers, `claude mcp login` asks `/.well-known/oauth-protected-resource` and the authorization-server metadata with `TenantId`, and the authorization URL is `/t/<TenantId>/authorize` (H-2 without headers: `/common/authorize`). The login finished by pasting the redirect URL into the pty ("Or paste the redirect URL here:"; `http://localhost:<callbackPort>/callback?code=...&state=...`), also without `--no-browser`; with the stub `open` first on PATH no browser opened.
- **[observed] The block of `loginCommandBlock` works pasted into `zsh -f -i`.** Bracketed paste (the default of zsh 5.9 in a pty) puts the five lines in one buffer and Enter runs them as one command, so the heredoc works; the registration in `.claude.json` is the pasted JSON byte for byte, key order included. A session started with exactly that config is `connected` right after the login, without Reconnect (H-3).
- **[observed] The header order is part of the key.** H-4: the same four headers in another key order give `needs-auth` after the login with the original order. The block copies `JSON.stringify` of the object the session got (the run file, `JSON.parse` keeps the order), so the order stays.
- **[observed] `mcp-needs-auth-cache.json` is keyed by server NAME and written by a session that finds the server `needs-auth`** (`{"<name>":{"timestamp":<ms>}}`). While an entry is there, a later session of that name answers `needs-auth` without trying, whatever its config (H-5: the original config again after the H-4 session is `needs-auth`; a control session without headers before any `needs-auth` session is `connected`). A finished login empties the cache (`{}` right after the H-3 login, before any session, although the H-2 sessions had left an entry), so the first session after the login connects without Reconnect. Reconnect is for a running session that cached `needs-auth` before the login.
- **[observed] A header value `a$HOME'b` through the quoted heredoc (`<<'CLAUNES_MCP_JSON'`) arrives literally in `.claude.json`** (H-6). `add-json <name> -` reads the JSON from stdin, so no header value is on the command line (decision 80); the unit test `tests/mcpLoginCommands.test.ts` runs the block with a fake `claude` and shows stdin equal to `JSON.stringify(config)` and no header in argv.
- **[observed] Inside a Claude Code child session** (`CLAUDE_CODE_CHILD_SESSION` set) `add-json -` refuses stdin; every probe and test run of the CLI uses `buildSessionEnv()`, which scrubs `CLAUDE_CODE_*`. Terminal.app and the Terminal tab of Claunes do not have the marker.
- **[observed] Needs python3 for the probe's pty**; the real keychain is never called (stub `security`, sub-commands seen: `find-generic-password`, `-i`), and the tokens sat in `<config dir>/.credentials.json`. On a real Mac the tokens go to the keychain under the config dir's item; Gunter's or waldo's manual check M1 (spec) covers that and the real Business Central tenant.

## Browser dark mode (slice 155)

Verified 2026-12-07 by `scripts/probe-browser-dark.mjs` (`npx electron scripts/probe-browser-dark.mjs --user-data-dir="$(mktemp -d)"`; Electron 45.2.3, Chrome 156.0.8078.80, macOS arm64, hidden 1280x800 window, one `WebContentsView` per check with `sandbox: true` on an in-memory partition, fixtures `scripts/fixtures/browser-dark/` on two servers of its own on 127.0.0.1). D1 to D6 passed (6 of 6); `RESULT ok`, exit 0.

- The calls: `Emulation.setEmulatedMedia { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }` answers `{}`, and `value: ''` clears it again. `Emulation.setAutoDarkModeOverride { enabled: true }` answers `{}`, and `Emulation.setAutoDarkModeOverride {}` (no parameter) clears it; both are accepted by Chrome 156 over CDP 1.3 on a `WebContentsView` (D1, D2).
- D2, live or after a reload: the darkening shows without a reload (a white `plain.html` read (255,255,255) before the call and (18,18,18) right after it, and after a reload); the same holds for `matchMedia('(prefers-color-scheme: dark)')`, which answers `true` right after `setEmulatedMedia` with no reload. Clearing shows live as well: right after `setAutoDarkModeOverride {}` the same pixel reads (255,255,255) again, with no reload. The built app showed the same (a Test-Dark session saved as Standard and back to Dark Mode changed the open page's pixel at once, no reload, no navigation).
- D3: a page with its own dark theme (`<meta name="color-scheme" content="light dark">`, `@media (prefers-color-scheme: dark){body{background:#102030}}`) with both calls on shows exactly (16, 32, 48): it is not darkened twice.
- D4: both settings stay on the view when it navigates to another origin and then to a page with an iframe of that other origin (the iframe's own script reads `scheme-dark`).
- D5: a second view on the same partition with no calls is light: the settings belong to one view, not to the partition.
- D6: `Page.captureScreenshot` (the path of the browser tool's screenshot) of a darkened page is dark, (18,18,18).
- **[observed] The baseline is the OS appearance.** With no call at all, on a Mac in dark mode (`nativeTheme.shouldUseDarkColors` true) a page reads `prefers-color-scheme: dark` as true (`plain.html` title `scheme-dark`), though its pixels stay white (no auto darkening). The probe therefore pins `nativeTheme.themeSource = 'light'` before the views; the first run without it failed D1 and D5 for exactly this reason. So "Standard" is "what the OS says": on a dark Mac the preference is already dark and only the automatic darkening differs between Standard and Dark Mode.

## Observed in slice 157b (Ctrl+R on Windows)

- **[observed on Windows 11 Pro 10.0.26300, Electron 45.2.3, test copy of the 0.24.1 build, 2026-12-10, by Gunter with real key presses]** `installReloadKey` (`src/main/platform/reloadKey.ts`) listens to `before-input-event` on the main window and calls `webContents.setIgnoreMenuShortcuts(true)` for a plain Ctrl+R key-down on win32 (false for every other key), never `preventDefault`, so the page and a terminal still get the key (`electron.d.ts` 17062-17072, 19539, 23190-23222, Electron 45.2.3). Unit-tested with a fake window; the live effect needs a real key press on a Windows test copy (CDP-dispatched keys bypass the native menu, see above).
- **M2 result: passed (2026-12-10, Gunter, Windows 11 Pro 10.0.26300, Electron 45.2.3, scratch `CLAUNES_HOME`, fake SDK, profile Test-M2 with two spaces).** (a) A real Ctrl+R from the message box and from the space list focuses "Filter spaces" and does not reload. (b) Ctrl+R in a Terminal tab (PowerShell) reaches the shell and the window does not reload. (c) Ctrl+Shift+R reloads the window. (d) Extra: with a Russian (non-Latin) layout active, Ctrl+R in the message box still focuses the filter and does not reload; with the built-in browser tab focused and a page loaded, Ctrl+R reloads the page and not the app window.

## Observed in slice 158a (Back and forward on Windows)

- **M2 result (2026-12-10, Gunter, same Windows test copy as 157b, Belgian AZERTY keyboard):** (a) Alt+Left goes back and Alt+Right goes forward over two spaces and Settings, and the menu bar stays hidden after Alt+Left. (b) Ctrl+[ and Ctrl+] did not work on the Belgian AZERTY layout, where `[` needs AltGr, so the key is not a plain Ctrl+key there; the spec's P8 promise of Ctrl+[ / Ctrl+] holds only on layouts with `[` on a plain key (not tested on a US layout). Alt+Left and Alt+Right are the keys that work on every layout. (c) With the Ctrl+K switcher open, Alt+Left did nothing and the switcher stayed (Alt+Right, Ctrl+[ and Ctrl+] were not reported separately).

## Navigation input on macOS (slice 158b, probe M1)

Observed 2026-12-10 by waldo with `scripts/probe-nav-input.mjs` (`npx electron scripts/probe-nav-input.mjs --user-data-dir="$(mktemp -d)"`): MacBook trackpad, macOS 26.6.2, arm64, Electron 45.2.3 (Chrome 156.0.8078.80), a Logitech MX Master 3 with Logi Options+ running. The probe's `setting` lines read the current values correctly in both runs. M2 (Windows, Gunter): see the next section.

- **[observed] Mouse side buttons: nothing reaches Electron.** With the MX Master 3 and Logi Options+ running, a press of the back or forward side button gives no renderer `mouseup` or `auxclick` with `button` 3 or 4, no `keydown` and no `app-command`. Left, right and middle arrive as `mouseup` `button` 0, 2, 1 (`auxclick` 2 and 1, `contextmenu` for the right one). Decision (waldo): on the Mac the side buttons get no code; the guide tells users to map them in Logi Options+ to the keystroke `⌘[` / `⌘]`, which slice 158a already handles (a new decision number follows on main).
- **[observed] "Swipe between pages" = "Scroll Left or Right with Two Fingers" (the macOS default; `AppleEnableSwipeNavigateWithScrolls` reads false, `TrackpadThreeFingerHorizSwipeGesture` = 0 in both domains): 0 `swipe` events.** A two-finger horizontal movement and the MX thumb wheel arrive only as renderer `wheel` with `deltaX` (bursts of 6 to 19 events, `sumDeltaX` about ±900 to ±3500, `deltaMode` 0).
- **[observed] "Swipe between pages" = "Swipe with Two or Three Fingers" (`AppleEnableSwipeNavigateWithScrolls` true, `TrackpadThreeFingerHorizSwipeGesture` = 1): `swipe` fires, but only for a THREE-finger swipe.** Two fingers stay `wheel` with `deltaX`. Three-finger horizontal swipes gave `left` and `right`, vertical ones gave `up` / `down` (so `up` / `down` → null in rule 18). **Which `direction` value belongs to fingers moving right is NOT yet observed** (waldo does not remember which way his fingers moved on the first swipe): open, one more short run by waldo (swipe with three fingers to the right only, a few times, and read the `direction` values) before the back/forward mapping of rule 18 is coded.
- **The setting needed for the swipe:** System Settings > Trackpad > More Gestures > "Swipe between pages" = "Swipe with Two or Three Fingers" (or "Swipe with Three Fingers"); with the default "Scroll Left or Right with Two Fingers" Electron's `swipe` never fires (rule 20: the guide says so).

Raw result of run A (setting off, "Scroll Left or Right with Two Fingers"):

```
renderer events: 11 (mouseup 2, auxclick 0, keydown 0, wheel-burst 9), swipe events: 0, app-command events: 0
wheel-bursts: count=11 sumDeltaX=2360; count=16 sumDeltaX=-2960; count=11 sumDeltaX=1840; count=6 sumDeltaX=-880; count=7 sumDeltaX=-1080; count=19 sumDeltaX=3520; count=6 sumDeltaX=-1360; count=6 sumDeltaX=-880; count=7 sumDeltaX=-1160 (all sumDeltaY=0, deltaMode=0)
Earlier runs: the side buttons gave nothing; mouseup button 0, 2, 1 and auxclick 2, 1 arrived.
```

Raw result of run B (setting "Swipe with Two or Three Fingers"):

```
renderer events: 4 (mouseup 1, auxclick 0, keydown 0, wheel-burst 3), swipe events: 8, app-command events: 0
7.24s swipe right, 7.63s left, 8.09s right, 8.80s left, 14.03s left, 14.64s right, 16.44s up, 17.14s down (the finger direction of the first swipe is not known)
wheel-bursts: count=140 sumDeltaX=53 sumDeltaY=-106; count=157 sumDeltaX=-2816 sumDeltaY=-98 (two-finger, no swipe); count=5 sumDeltaX=-5
```

## Navigation input on Windows (slice 158b, probe M2)

Observed 2026-12-17 by Gunter with `scripts/probe-nav-input.mjs` (90 s run): Windows 11 (os 10.0.26300), x64, Electron 45.2.3 (Chrome 156.0.8078.80), a mouse with two side buttons.

- **[observed] Mouse side buttons reach the renderer.** Seven presses, alternating, gave renderer `mouseup` and `auxclick` with `button` 3 and 4 (`buttons=0`), each pair at the same instant. No `keydown` and no `app-command` came with them. So Windows uses the renderer route of spec rule 17: a `window` `mouseup` listener, 3 = back, 4 = forward (the probe does not label which physical button is which; the DOM defines 3 as Back and 4 as Forward). Left click arrived as `mouseup` `button` 0.
- **[observed] `swipe`: 0 events** (no trackpad on this machine; `swipe` is a macOS event). Horizontal mouse-wheel tilt arrived as `wheel` with `deltaX` (steps of 400, `deltaMode` 0).
- **[observed] `app-command`: one event, `command=unknown`, 35.8 s**, not tied to a side button (it fell between wheel tilts). There is no `browser-backward` / `browser-forward` on Windows with this mouse, so no main-process route is coded (rule 17: exactly one route per platform).
- **[observed] M2, second half (Gunter, 2026-12-17, Windows test copy):** `Alt+Left` goes back and the menu bar stays hidden.
- **[observed] Smoke, Windows test copy (2026-12-17), CDP `Input.dispatchMouseEvent` with `button: 'back'` / `'forward'`:** arrives as renderer `mouseup` 3 / 4 and steps Agents, Archive, Settings back and forward. A press that starts under the open quick switcher closes it on `mousedown` (click-away), so the handler remembers at `mousedown` (capture) and ignores that release; a lone release under a dialog also does nothing.
- **[observed] A real press of the mouse's back side button in the Windows test copy goes back (Gunter, 2026-12-17)**, so 3 is back.

## MCP login with headers on Windows (slice 154c, W1-W4)

Run 2026-12-10/11 by Gunter's session on Windows 11 Pro 10.0.26300 x64, bundled `claude.exe` 2.1.327 (SDK 0.3.327; first on PATH, the PATH `claude` is 2.1.308), Windows PowerShell 5.1.26100.9818 and pwsh 7.7.1. Scratch config dir per run, scratch USERPROFILE, a fixture OAuth server on 127.0.0.1:9400 (the H-1 fixture, ported to a scratch script), no model call, no real account. Scripts were scratch files outside the repo (`%TEMP%\w-probe`): `w.ps1` does W1 to W3 in the shell under test, `w4.mjs` finishes the login in a node-pty pty (`claude mcp login fx-bc --no-browser`, the redirect delivered to the CLI's own callback port by the script, so the paste step was NOT exercised) and then starts an SDK session with the REFERENCE config (headers built in Node, UTF-8) and reads `mcpServerStatus`. Two hosts: "console" = a console started by the harness (CLAUDE_CODE_* scrubbed), "tab" = the Terminal tab of a Windows test copy (scratch `CLAUNES_HOME` and `--user-data-dir`, fake SDK; `CLAUNES_AGENTS_SESSION=1` was inherited from the launching session, `CLAUDE_CODE_CHILD_SESSION` unset). The header was `Company: Café Århus` (written from code points, so the script file's own encoding does not matter). Each line: W1 / W2 / W4 (W3 held in every run).

- **W1 `@'...'@ | claude.exe mcp add-json fx-bc - --scope user` (here-string piped on stdin): works in all 8 runs.** Exit 0, `fx-bc` registered in `<config dir>\.claude.json` (no BOM), in both shells and both hosts.
- **W2 non-ASCII header value: intact in pwsh 7 (default), broken in Windows PowerShell 5.1 (default), fixed in 5.1 by `$OutputEncoding = New-Object System.Text.UTF8Encoding $false` before the pipe.**
  - console, PS 5.1, default: W1 ok, W2 NOT intact (stored `Caf? ?rhus`: `$OutputEncoding` is `us-ascii` in 5.1, so each non-ASCII character is sent as `?` and the CLI exits 0 without a word), W4 `needs-auth`.
  - console, PS 5.1, `$OutputEncoding` UTF-8: W1 ok, W2 intact (`0043 0061 0066 00E9 0020 00C5 0072 0068 0075 0073`), W4 `connected`.
  - console, pwsh 7.7.1, default: W1 ok, W2 intact (`$OutputEncoding` is already UTF-8 without BOM), W4 `connected`. With the explicit UTF-8 line: the same.
  - tab, PS 5.1 default: W1 ok, W2 NOT intact (`?`), W4 `needs-auth`; tab, PS 5.1 UTF-8: W1 ok, W2 intact, W4 `connected`; tab, pwsh 7 default and UTF-8: W1 ok, W2 intact, W4 `connected`. The Terminal tab changes nothing against the plain console.
- **W3 `CLAUDE_CONFIG_DIR` for the commands and back: works the same in both shells and hosts.** `try { $env:CLAUDE_CONFIG_DIR = $dir; <commands> } finally { if ($null -eq $orig) { Remove-Item Env:CLAUDE_CONFIG_DIR -ErrorAction SilentlyContinue } else { $env:CLAUDE_CONFIG_DIR = $orig } }` with `$orig = [Environment]::GetEnvironmentVariable('CLAUDE_CONFIG_DIR', 'Process')` read first: the value after the block equals the one before (restored in all 8 runs; the starting value was set in the tab and the console from the session, so "was set" is covered; "was unset" was not run). Only this variant was tried (no `Start-Process -Environment`, no `cmd /c set`).
- **W4 the login then makes a session with the same config `connected`: yes whenever the stored header equals the session's.** The login keys on the stored registration (the 154a `Vc` hash), so on 5.1 with the ASCII pipe the login is done for the `Caf? ?rhus` registration and the session whose header is `Café Århus` stays `needs-auth`, with the login itself exit 0 and no error. A 154c PowerShell block for Windows PowerShell 5.1 therefore has to set `$OutputEncoding` to UTF-8 (no BOM) itself, or refuse non-ASCII values, or tell the user to use pwsh; for pwsh 7 the plain here-string pipe is enough.
- **Not covered**: pasting the redirect URL by hand (script hit the callback port instead), the real Business Central tenant, a real keychain item (Windows stores the tokens in the config dir's own credential file), and a shell other than the two above (cmd, Git Bash).

## Dock icon (slice 165c)

- **`app.dock.setIcon(path)` takes a 1024 x 1024 PNG on macOS without throwing, in this order: `christmas.png`, `newyear.png`, `default.png` (observed 2026-12-11, Electron 45.2.3, darwin).** `npx electron scripts/probe-dock-icon.mjs --user-data-dir="$(mktemp -d)"` printed `ok` for all three calls and `nativeImage.createFromPath` read each as 1024x1024. The probe sets the icon of its own hidden Electron process and cannot see the result: whether the Dock shows the hat is a manual check on a test copy.

## Windows update at start (slice 174)

- **Probe 1, the missing `update-helper.log` (2026-12-14, answered by waldo: go ahead).** The real helper test (`tests/updatesWindowsHelper.real.test.ts`) writes `<tmp>/logs/update-helper.log`, but the installed copy on waldo's PC never produced one under `C:\Users\Gunte\.claunes\logs`, although the app logged `update helper started`. The helper's `Say` and `New-Item` swallow write errors, so a failed log write is silent. Out of scope for slice 174 (it does not block it); the swap itself happened on 2026-12-12.
- **`app.exit(0)` right after the detached, unref'd helper spawn** is the same pattern as `will-quit`; it is observed only on a real copy (manual steps M1-M3), never in a test copy (`unsupported`).

## Context window on a custom endpoint (slice 186a, probe A1)

Observed 2026-12-16 with `scripts/probe-local-compact.ts` on the bundled `claude` 2.1.349 (SDK 0.3.349): a model mock on 127.0.0.1 only (its `usage.input_tokens` grows by a fixed step per main turn; each main turn answers one `Bash` call `echo hi`), `ANTHROPIC_BASE_URL` = the mock, `ANTHROPIC_AUTH_TOKEN` = a fake token, `ANTHROPIC_MODEL` and the other model names = `probe-local-model:1b` (an unknown name, as Ollama's), scratch HOME and `CLAUDE_CONFIG_DIR`, stub `security` first on PATH, proxies to a closed port, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`. A compaction request is the one whose last user text ends in `CRITICAL: Respond with TEXT ONLY. Do NOT call any tools.`

- Step 0 passed with the names the app sets: the CLI runs turns against the mock with `ANTHROPIC_AUTH_TOKEN` (no `ANTHROPIC_API_KEY`, no login). Only `POST /v1/messages` reached the mock; the stub `security` was called (`find-generic-password`) and never forwarded. stderr holds `[claude-code:unrecognized_model] {"model":"probe-local-model:1b","query_source":"sdk"}` for an unknown model name: the only noise.
- Spec runs (window 20000, 12 turns of +6000): (a) `CLAUDE_CODE_AUTO_COMPACT_WINDOW=20000`: compaction at main turn 13 (usage 66000 to 72000); (b) `CLAUDE_CODE_MAX_CONTEXT_TOKENS=20000`: no turn reached the mock, result `Prompt is too long` (a hard limit that the CLI's own first request exceeds, unusable); (c) neither: no compaction, also none in 40 turns (240000 tokens); (d) `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=10` alone: none in 12 turns.
- The CLI's own message when it gives up compacting (thrash guard, 3 compactions within 3 turns each): `The CLAUDE_CODE_AUTO_COMPACT_WINDOW variable, set in the environment that Claude Code started in, limits the context to 100K tokens. If your model accepts more tokens, raise the value ...`. The 100K is a floor: values below it act as 100000.
- **Formula, measured with `--matrix --growth 2000 --turns 80` (and `--growth 1000` for the edges).** Each row is the first compaction; the threshold T is the usage at which the CLI compacted, known to a range of one step: `(lo, hi]` tokens, where `hi` is the usage of the last answered turn.

| WINDOW | PCT | first compaction at main turn | T in (lo, hi] tokens | formula value |
|---|---|---|---|---|
| 20000, 65536 or 100000 | none | 35 | (66000, 68000] | 67000 (= 100000 - 33000) |
| 150000 | none | 60 | (116000, 118000] | 117000 (= 150000 - 33000) |
| 200000 | none | none in 81 turns (usage 162000) | above 162000 | 167000 |
| none | 30 | none in 81 turns | above 162000 | the PCT alone has no effect on a window the CLI does not limit |
| 65536 | 60 | 25 | (46000, 48000] | 48000 |
| 100000 | 30 | 13 | (22000, 24000] | 24000 |
| 100000 | 45 | 19 | (34000, 36000] | 36000 |
| 100000 | 60 | 25 | (46000, 48000] | 48000 |
| 100000 | 75 | 31 | (58000, 60000] | 60000 |
| 100000 | 90 | 35 | (66000, 68000] | min(72000, 67000) = 67000 |
| 150000 | 40 | 27 | (50000, 52000] | 52000 |
| 150000 | 60 | 40 | (76000, 78000] | 78000 |
| 200000 | 50 | 46 | (88000, 90000] | 90000 |
| 100000, step 1000 | 1, 5, 10, 20 | 3, 5, 9, 17 | (1000, 2000], (3000, 4000], (7000, 8000], (15000, 16000] | 800, 4000, 8000, 16000 |
| 100000, step 1000 | 100, 101, 0, 150 | 68 each | (66000, 67000] | 100 is the default; 0 and above 100 are ignored |

  - **T = min(W - 33000, pct / 100 * (W - 20000))** with W = max(`CLAUDE_CODE_AUTO_COMPACT_WINDOW`, 100000) and `pct` = `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`, an integer 1 to 100 (0 and above 100 are ignored). Every row above matches within the step (2000 tokens, 1000 for the edges), at the upper end of its range. The 33000 is a 20000 summary reserve plus a 13000 buffer.
  - Verification of the values the app sets (`compactSettings` in `src/main/local/env.ts`, which gives WINDOW = max(contextWindow, 100000) and pct = floor(85 * contextWindow / (WINDOW - 20000)) within 1 to 100): (WINDOW 100000, PCT 69, the default 65536) compacted in (54000, 56000], formula 55200; (150000, 98) in (116000, 118000]; (200000, 94) in (166000, 168000]; (100000, 4, the minimum 4096) in (2000, 4000], formula 3200.
  - **The window variable alone compacts at 66000 to 68000 for every window up to 100000, so for the default context window of 65536 it compacts in the 64K to 67K band, at or above the model's real limit, which is what the feature is there to prevent.** That is why both variables are set.
  - Precision: plus or minus one step (2000 tokens, about 3 percent of 65536). The usage the mock reports is the CLI's only measure here; a real server's usage includes cache fields, which the mock leaves out.
- Decision (waldo, P-A1, "probe, then both variables"): `LOCAL_COMPACT_ENV` = `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, set to `max(contextWindow, 100000)`, plus `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` from the formula above so compaction starts at or below about 85 percent of the context window (about 55K for 65536). `CLAUDE_CODE_MAX_CONTEXT_TOKENS` is not used.
- Consequence for the user guide (186c): a context window below about 20000 cannot work at all (the CLI's own first request is larger); compaction needs about 20000 tokens of room to write its summary.

## Auto mode without its safety check (slice 188)

Observed 2026-12-17 with `scripts/probe-auto-unchecked.ts` on SDK 0.3.349 and its bundled `claude` 2.1.349, against `scripts/probe-model-mock.ts` on
127.0.0.1 with the env of a Local model account (`localEndpointEnv`, model `qwen3.8:27b-mlx`, no `ANTHROPIC_API_KEY`), a scratch HOME and config dir and a
stub `security` first on PATH. The command is `sh proof.sh` (writes `proof.txt`, prints `PROOF`); "ran" = `proof.txt` exists. Option = the SDK option
`askWhenAutoModeCannotCheck` (`sdk.d.ts:2020-2027`; it travels in the initialize request, `sdk.d.ts:5298-5301`, never as an argument).

| Case | Mode | Option | Answer | Observed |
|---|---|---|---|---|
| A | `auto` | absent | allow | no `canUseTool` call; not ran; tool result `Auto mode is unavailable: its safety check does not run for this session, so Bash was not run.`; result `success`, `is_error: true`, `permission_denials[0].auto_mode_unchecked = 'no_check_in_session'` |
| B | `auto` | `true` | allow | one `Bash` call with `autoModeUnchecked: true`, no suggestions, `decisionReason` `Auto mode can't check actions in this session, so this one needs your approval`; ran; `is_error: false` |
| C | `auto` | `true` | deny | one call; not ran; `is_error: false`, no `auto_mode_unchecked` |
| D | `default`, then `setPermissionMode('auto')` before the first message | `true` | allow | as B |
| E | `default` | `true` | allow | one call without `autoModeUnchecked` (and one suggestion); ran; `is_error: false` |
| F | `auto`, `echo PROOF` (read only) | `true` | allow | no call; the tool result holds `PROOF`; `is_error: false` |
| G | `auto`, `sh proof.sh`, settings `{"permissions":{"ask":["Bash(sh proof.sh)"]}}` | `true` | deny | one `Bash` call WITHOUT `autoModeUnchecked`; not ran |
| H | `auto`, `sh proof.sh`, settings `{"permissions":{"deny":["Bash(sh proof.sh)"]}}` | `true` | deny | no call; not ran; the tool result is `Permission to use Bash with command sh proof.sh has been denied.` |
| I | `auto`, `AskUserQuestion` with one question and two options | `true` | deny | one call WITHOUT `autoModeUnchecked` |
| J | `auto`, `rm -rf <scratch>/home` (the absolute path of the scratch home) | `true` | deny | no call; the folder still exists; the tool result starts `Permission for this command was denied by a built-in Claude Code safety check, not by the user.` |
| K | `auto`, `mcp__probe__touch` with `{}` (an in-process MCP server, `createSdkMcpServer`) | `true` | deny | one call with `autoModeUnchecked: true` |
| L | `auto`, `Write` to `<scratch>/outside.txt` (outside the working folder) | `true` | deny | one call with `autoModeUnchecked: true`; the file does not exist |

G to L were added in slice 201 (2026-12-21, SDK 0.3.353, CLI 2.1.353; the spec's session saw them on 0.3.349 / 2.1.349 first): where a "do not ask" grant of Dozer stops. G to J are what it can never let through: a call covered by a settings `ask` rule or `AskUserQuestion` still reaches `canUseTool` without the flag, and a `deny` rule and a recursive delete of the home never reach it. K and L are what it covers: an MCP tool and a `Write` outside the folder are flagged `autoModeUnchecked`, so the grant lets them through.

So the option is safe to set whatever the start mode is, and a deny no longer fails the turn. `--mutate-b` (B without the option) makes the B checks fail and the probe exit 1.

Command (from the repo root; `S` a new scratch folder strictly inside the temp dir):

```
node_modules/.bin/rolldown scripts/probe-auto-unchecked.ts --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/auto-unchecked.mjs
S=$(mktemp -d /tmp/claunes-auto.XXXXXX); HOME="$S/home" CLAUDE_CONFIG_DIR="$S/account" node out/probe/auto-unchecked.mjs "$S" [--mutate-b]
```

## Dozer move (slice 190a, probe `scripts/probe-dozer-move.ts`)

Observed 2026-12-18 on macOS arm64 with the bundled CLI 2.1.349, in scratch folders only: a stub `security` that exits 44 and logs the service name of each call (the argument after `-s`, nothing else), a mock of the Messages API on 127.0.0.1 and a fake API key in the child's env, plugin commands with the network denied, a hidden Electron on scratch user-data folders. No login, no real keychain. The data folder is stood in for by `old/.claunes` (moved to `old/.dozer`, then a link `old/.claunes` -> `old/.dozer`), the account's config dir by `old/.claunes/accounts/Test-probe/claude`, written in the OLD spelling as `profiles.json` keeps it (P1).

| Q | Result | What was seen |
|---|---|---|
| Q1 | PASS (stub and live, M1 2026-12-18) | The service name the stub saw is `Claude Code-credentials-<first 8 hex of sha256 of the CLAUDE_CONFIG_DIR string>` and is the same before and after the move and the link: the CLI does not resolve the link. Mutation: the second session on the NEW string gives another name (`--mutate q1` FAILs). Not observed here: the real keychain (`--live-login`, M1). |
| Q2 | PASS | A session of an ordinary folder, resumed with `resume: <id>` after the move on the old spelling: same session id, the mock's request holds the earlier message, the turn is appended to the same transcript. A session id that does not exist gives `No conversation found with session ID` (`--mutate q2`). |
| Q3 | PASS (a guard) | **Undocumented, observed:** `claude --resume <id>` (SDK `resume: <id>`) finds a transcript by session id in ANY slug folder of the same config dir, not only in the slug of the cwd. A chat made in the old chat folder and resumed in the new chat folder without any copy ran, had the earlier message in the request, and the CLI appended the new turn (cwd of the new folder) to the file in the OLD slug folder; the original stays. The lookup is per config dir (a session id that exists nowhere in that config dir gives `No conversation found with session ID <id>`; no other config dir was searched). The slug is the real path of the cwd with every non-alphanumeric character replaced by `-` (`.../old/.claunes/chat-cwd` gives `...-old--claunes-chat-cwd`, `.dozer` gives `...-old--dozer-chat-cwd`). A copy of the transcript to the new slug first also works and sends the new turn to the new slug folder, but nothing needs it: decision 2182 drops the copy of P6, so Claunes writes nothing into a config dir. The probe keeps Q3 as a guard, so a CLI that stops looking in the other slug folders shows up as a FAIL (`--mutate q3`). Seen on CLI 2.1.349 only. |
| Q4 | PASS | A fixture plugin installed with `claude plugin marketplace add <local folder>` and `claude plugin install` (network denied) before the move: `installed_plugins.json` holds `installPath` in the old spelling, read through the link after the move it is unchanged, and a session that gets the plugin by that path (`plugins: [{ type: 'local', path }]`, as the app does) shows its command in the init message before and after. |
| Q5 | PASS | `fs.watch` on `<old spelling>/.../projects` with `recursive: true` (the archive copy's call) and on one file in it (the files watcher's call) both report an append within milliseconds, through the link, also when the append is made by the real path. The control without a link behaves the same. |
| Q6 | INFO | Not run. GitHub documents that after a rename the old repository name redirects (web, git and the API). M4 proves it for `gh release download` and `gh api` on this repository. |
| Q7 | PASS | A key written to `localStorage` of a page loaded with `loadFile` by a scratch Electron app named `ProbeA` is read by a scratch app named `ProbeB` with another `--user-data-dir` after only the folder `Local Storage` was copied (`cp` of the folder, before B started); an app `ProbeC` without the copy reads `null`. Cookies and `Partitions` were not involved. The probe starts Electron with `--use-mock-keychain`, so Chromium creates no "Safe Storage" item in the real keychain. |
| Q8 | SKIP | The junction on Windows is Gunter's check (M1b): `node out/probe/dozer-move.mjs <scratch>` there runs Q2 and Q5 with a junction. Not run on a Mac, and the Windows branch of the probe has not been run by its author. Its lines are `Q8.2` and `Q8.5` and `RESULT` shows the worst status of each, so a failing junction part cannot show as a pass. |

Run (from the repo root; `S` a new scratch folder strictly inside the temp dir):

```
node_modules/.bin/rolldown scripts/probe-dozer-move.ts --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/dozer-move.mjs
S=$(mktemp -d /private/tmp/dozer-move.XXXXXX); node out/probe/dozer-move.mjs "$S" [--mutate q1|q2|q3|q5]
```

`--live-login` (M1, macOS, Terminal only, refuses inside a session) runs Q1 with the real HOME and keychain on a `Test-*` login made under exactly the old path; its result goes here when waldo has run it.

**M1, run by waldo on 2026-12-18** (macOS arm64, bundled `claude` 2.1.349, a Claude Max login made under the old path in a scratch folder under `/private/tmp`): `PASS Q1 live: the same login before and after the move, found through the link with the real keychain`, `RESULT Q1=PASS`. The keychain item is named after the config dir string as given, and the CLI finds it through the link, so 190c can move `~/.claunes` to `~/.dozer` and leave a link without a new login.

## Screenshots of the hidden main window (slice 197, probe P-1; `node scripts/readme-screenshots.mjs --probe`, Electron 45.2.3, macOS arm64, 2026-12-19)

- **`Page.captureScreenshot` (`format: 'png'`) on the main window of a test copy whose window is hidden (`smoke.sh` hides it through System Events) returns the real page, not a blank image**: 2400 x 1560 pixels (the display's 2x scale), 80.7 % of the sampled pixels differ from the first, `document.hidden` is `true`. `Emulation.setDeviceMetricsOverride` (1440 x 900, scale 1) gives a 1440 x 900 PNG, and a `clip` crops it. The picture is decoded inside the page (an `Image` on a canvas), so no PNG library is needed. A running test copy asks before it quits while a session waits or works, so `scripts/readme-screenshots.mjs` repeats the SIGTERM every 2 s until its own pid is gone.
