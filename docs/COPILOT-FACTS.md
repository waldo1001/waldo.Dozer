# Verified facts: GitHub Copilot (SDK 1.0.34, runtime 1.0.112)

The Copilot counterpart of `docs/SDK-FACTS.md` and `docs/CODEX-FACTS.md` (slice 69). Never build on memory of Copilot: build on a line
here, or add a probe check first. Everything was gathered on 2026-11-15 by the spec session of slice 69; slice 69b's probe appends its
results at the end. When the pin changes, rerun `scripts/probe-copilot.ts` (default mode) and re-read what a slice relies on.

## Checked by the spec session itself (2026-11-15)

- [npm] `@github/copilot-sdk-darwin-arm64@1.0.34` holds `prebuilds/darwin-arm64/{copilot-runtime, runtime.node, libOneAuthInterop.dylib,
  libmsalruntime_arm64.dylib, msal-node-runtime.node}` plus licence files of three bundled libraries (`OneAuthInterop`, `QuickJS`,
  `rquickjs`). No `LICENSE.md` of GitHub's own.
- [npm] `@github/copilot-sdk-darwin-x64@1.0.34` (2026-11-17, `lipo -archs`: `copilot-runtime`, `runtime.node` are x86_64) has the same files under
  `prebuilds/darwin-x64/`, with `libmsalruntime_x64.dylib` instead of `libmsalruntime_arm64.dylib`. The SDK lists both packages as exact optional
  dependencies; the root `package.json` pins both as `optionalDependencies` (decision 1404).
- [observed] `copilot-runtime --version` answers `copilot-runtime: unsupported argument '--version'` and `--help` prints nothing usable,
  run with `env -i` on scratch `HOME`, `COPILOT_HOME`, `COPILOT_CACHE_HOME`: the runtime is a server only, so a version is read with
  `getStatus()` over the protocol. The scratch `HOME` stayed empty.
- [npm] `@github/copilot-sdk@1.0.34` `package.json`: `"type": "module"`, `main` `./dist/cjs/index.js`, `exports["."]` has `import` and
  `require` entries (CJS build in `dist/cjs`), `engines.node` `^20.19.0 || >=22.12.0`, `copilotCliVersion` `1.0.112`, optional
  dependencies `@github/copilot-sdk-<platform>@1.0.34`.
- [npm] `dist/generated/rpc.js`: login runs on a session: `session.accounts.login.begin`, `session.accounts.login.advance`,
  `session.accounts.login.cancel`; server level `account.login` (takes a token), `account.logout`, `account.getCurrentAuth`,
  `account.getAllUsers`, `account.getQuota`, `models.list`, `ping`.
- [npm] `rpc.d.ts`: `AuthLoginBeginRequest { kind: 'githubDotCom' | 'proxima' | 'entra', method?: 'web' | 'device-code', mode?, accountId? }`
  answers `{ flowId, ... first step }`; `AuthLoginAdvanceRequest { flowId, input? }`; a step is one of `open-url { url }`,
  `device-code { userCode, verificationUri, expiresIn, interval }` (the runtime polls inside one `advance` call), `input-required { prompt }`,
  `awaiting`, `needs-interaction`, `completed { result }`, `error { message }`. `result.status` is `completed`, `needs-plaintext-consent`
  ("Persistence needs explicit consent to store the token in plaintext"), `needs-account-selection` or `declined`; "advance with the
  user's decision to continue". The exact `input` that gives consent is [not verified]: probe L-1.
- [strings] `runtime.node` holds the names `COPILOT_CACHE_HOME`, `COPILOT_DISABLE_KEYTAR`, `COPILOT_DISABLE_LOGIN_SHELL_ENV`,
  `COPILOT_TELEMETRY_DISABLED` and `sync-session`. A string shows the name is read, not what it does.

## Research (2026-11-15, a research session of the spec session)

Every fact carries its source:

- **[npm]** read from a tarball fetched with `npm pack` into an empty `mktemp -d` folder (file and line named).
- **[help]** output of the platform binary `copilot` 1.0.112, run only as `--version`, `--help`, `help <topic>` and `<cmd> --help`
  under `env -i HOME=<tmp> XDG_CONFIG_HOME=<tmp> XDG_STATE_HOME=<tmp> XDG_CACHE_HOME=<tmp> COPILOT_HOME=<tmp> PATH=/usr/bin:/bin TERM=dumb`.
  No token in the env, no login, no server mode.
- **[strings]** `strings` of the native `runtime.node` (in `@github/copilot-sdk-darwin-arm64@1.0.34`); shows a string exists, not how it is used.
- **[repo]** `github/copilot-sdk` (MIT, default branch, pushed 2026-11-14), read with `gh api`.
- **[docs]** docs.github.com, read with WebFetch / WebSearch.
- **[inferred]** concluded, not stated. **[not verified]** could not be read or run.

Quoted help text that contains em dashes is reproduced with a plain hyphen.

Tarball paths below are relative to the package root (`package/`).

## 1. Packaging

### @github/copilot 1.0.112 (launcher)
- [npm] Files: `LICENSE.md` (2,955 B), `README.md` (8,633), `npm-loader.js` (2,118), `package.json` (1,156). `package.json` L8 `"license": "SEE LICENSE IN LICENSE.md"`,
  L19-21 `bin.copilot = npm-loader.js`, L22-24 dependency `detect-libc ^2.1.2`, L32-41 optionalDependencies on 8 platform packages
  (`@github/copilot-darwin-arm64` etc., all `1.0.112`), L30 `buildMetadata.gitCommit "24d885babba"`.
- [npm] `npm-loader.js` L7: resolves `@github/copilot-${platform}-${arch}` and `spawn`s it with `stdio: "inherit"`, forwarding SIGINT/SIGTERM/SIGHUP/SIGQUIT.
  So the npm launcher needs Node only to start the native binary (no `engines` field in the launcher `package.json`).

### @github/copilot-darwin-arm64 1.0.112
- [npm] Files: `copilot` (202,081,472 B, `Mach-O 64-bit executable arm64`), `LICENSE.md` (2,955, identical to the launcher's),
  `QuickJS.LICENSE.txt` (1,211), `rquickjs.LICENSE.txt` (1,111), `README.md` (383), `package.json` (719; `os: [darwin]`, `cpu: [arm64]`,
  `exports "." -> ./copilot`).
- [npm] `README.md`: "This package contains the native executable, which carries the JavaScript bundle and the platform-specific native
  addons as an embedded asset." It is a single native binary, not node + js; no Node needed at run time.
- [observed] `codesign -dv`: `Identifier=copilot`, `TeamIdentifier=VEKTX9H2N7`, hardened runtime (`flags=0x10000(runtime)`), timestamp 14 Nov 2026.
- [observed] Even `--version`/`--help` extract the embedded asset (about 252 MB: `cli-main.js`, `index.js`, `app.js`, `sea-loader.js`,
  tree-sitter wasm, `prebuilds/` with `cli-native.node`, `copilot-runtime`, `libOneAuthInterop.dylib`, `libmsalruntime_arm64.dylib`,
  `msal-node-runtime.node`, ripgrep, tgrep, `builtin-skills/`, `definitions/*.agent.yaml`, `plugins/`, `webview/`, `pvrecorder/`, `voice-*.js`)
  into `$HOME/Library/Caches/copilot/pkg/darwin-arm64/1.0.112/` (XDG_CACHE_HOME was set and ignored on macOS). Nothing was written to
  `COPILOT_HOME` by `--help`.
- [help] `copilot help environment`: `COPILOT_CACHE_HOME` "directory for cached data that can be deleted and re-created, such as downloaded
  CLI versions. Not affected by COPILOT_HOME. Defaults to `~/Library/Caches/copilot` on macOS".

### @github/copilot-sdk 1.0.34 and its platform package
- [npm] `package.json` L76 `"license": "MIT"`, L71-76 deps pinned exactly: `koffi 3.3.6`, `lossless-json 4.3.3`, `vscode-jsonrpc 10.0.0`,
  `zod 4.6.7`; L112-114 `engines.node "^20.19.0 || >=22.12.0"`; L9 `copilotCliVersion "1.0.112"`; L121-125 `copilotRuntime.sourceSha
  24d885babba9...` (same commit as the CLI); L126-135 optionalDependencies `@github/copilot-sdk-<platform>@1.0.34`;
  L5 repository `github/copilot-agent-runtime` (`src/sdk/nodejs`).
- [npm] `dist/cliVersion.js`: `COPILOT_CLI_VERSION = "1.0.112"`, `COPILOT_CLI_USE_NPM_PACKAGE = false`. `dist/sdkProtocolVersion.js`: `SDK_PROTOCOL_VERSION = 3`.
- [npm] The SDK does NOT depend on `@github/copilot`. It ships its own runtime in `@github/copilot-sdk-darwin-arm64@1.0.34`
  (`license: MIT` in its `package.json`, unpacked 192,901,645 B): `prebuilds/darwin-arm64/copilot-runtime` (470,080 B wrapper, signed
  `TeamIdentifier=VEKTX9H2N7`), `runtime.node` (131,859,104), `libOneAuthInterop.dylib`, `libmsalruntime_arm64.dylib`, `msal-node-runtime.node`,
  plus `builtin-skills/`, `definitions/`, `plugins/browser-use`, `plugins/computer-use/computer-use-mcp` and a `Copilot Computer Use.app`,
  `ripgrep/`, `tgrep/`, `schemas/{api,session-events,lifecycle-diagnostics}.schema.json`. No `LICENSE.md` file is in this package.
- [npm] `dist/runtimeArtifacts.js` L202-221: resolves `@github/copilot-sdk-${platform}` and returns `prebuilds/<platform>/copilot-runtime`
  (needs `runtime.node` beside it). The cache copy into `~/Library/Caches/github-copilot-sdk/runtime` (L112-114) is only used when
  `COPILOT_CLI_USE_NPM_PACKAGE` is true (false here).
- [npm] `dist/ffiRuntimeHost.js` L2 `import koffi from "koffi"`; it is imported dynamically only for the in-process transport
  (`dist/client.js` around L3330 `await import("./ffiRuntimeHost.js")`). Stdio mode does not load koffi.
- [inferred] In a packaged Electron app the `copilot-runtime` + `runtime.node` must be outside the asar (asarUnpack) so they can be spawned.

### Licence (LICENSE.md, identical in launcher and platform package)
- [npm] Section 1: "GitHub also grants you the right to reproduce and redistribute unmodified copies of the Software as part of an application or service."
- [npm] Section 2 conditions, quoted: "The Software is distributed only in unmodified form; The Software is redistributed solely as part of an
  application or service that provides material functionality beyond the Software itself; The Software is not distributed on a standalone
  basis or as a primary product; You include a copy of this License and retain all applicable copyright, trademark, and attribution notices;
  and Your application or service is licensed independently of the Software." and "Nothing in this License restricts your choice of license
  for your application or service, including distribution under an open source license."
- [npm] Section 3: no modification, no derivative works, no removing notices, no use of GitHub trademarks "except as necessary to identify the Software".
- [npm] Section 8: use "may require access to GitHub services and is subject to the applicable GitHub Terms of Service and GitHub Copilot terms".
- Conclusion: bundling the unmodified binary inside Dozer (an app with material extra functionality, its own licence) is allowed, if
  `LICENSE.md` ships with it. [inferred] The SDK's platform package declares MIT but carries the same runtime; treat the runtime as covered by
  the CLI licence above (ship its `LICENSE.md`) to be safe. **Open question** for waldo.

## 2. How the SDK talks to the CLI; ACP

- [npm] Transport options (`dist/types.d.ts` L114-245, `RuntimeConnection`): `forStdio({path,args,env})` (default), `forTcp({port,connectionToken,path,args,env})`,
  `forUri(url,{connectionToken})` (connect to a running server, SDK spawns nothing), `forInProcess()` (experimental, FFI over koffi; "`env` and
  `workingDirectory` are unsupported").
- [npm] Spawn (`dist/client.js` L3118-3175): args `[...conn.args, "--headless", "--no-auto-update"]`, then `--log-level <l>` if set, `--stdio`
  (stdio) or `--port <n>` (tcp, `0`=auto; SDK parses "listening on port N" from stdout), `--auth-token-env COPILOT_SDK_AUTH_TOKEN` when
  `gitHubToken` is set, `--no-auto-login` when `useLoggedInUser` is false, `--session-idle-timeout <s>` when > 0. `spawn(path, args, {cwd, env})`;
  a `.js` path is run with Node instead.
- [npm] Path resolution (`dist/client.js` L703-707, L3120, L3148-3162): `conn.path` ?? `env.COPILOT_CLI_PATH` ?? bundled `copilot-runtime`.
  README (repo) "The SDKs do not look up `copilot` on your PATH." `--headless` and `--stdio` are not shown in `copilot --help` (hidden flags) [help].
- [npm] Protocol: `vscode-jsonrpc` `StreamMessageReader`/`StreamMessageWriter` (Content-Length framed JSON-RPC 2.0) over the child's
  stdout/stdin (`dist/client.js` L17-21, L3434-3440). Handshake `connect` carries the optional token and checks protocol version 3 (`client.d.ts` L370-375).
- [npm] Environment (`dist/client.js` L3052-3114, `buildRuntimeEnv`): starts from `conn.env ?? options.env ?? process.env` (replaces, not merges),
  deletes `NODE_DEBUG`; sets `COPILOT_SDK_AUTH_TOKEN` (gitHubToken), `COPILOT_CONNECTION_TOKEN` (tcp), `COPILOT_HOME` (= `baseDirectory`),
  `COPILOT_DISABLE_KEYTAR=1` only in `mode: "empty"`, `COPILOT_RUNTIME_PROCESS_FILE_LOGGING=1` when not empty mode, OTel vars when `telemetry` set.
  Secrets therefore travel in env, not argv (fits decision 80); MCP servers travel in the `session.create` JSON-RPC body (`client.js` L1750, `toWireMcpServers` L297).
- [npm] `mode: "copilot-cli"` (default) = CLI-equivalent ambient features; `"empty"` disables optional features and requires `baseDirectory` or `sessionFs`
  plus `availableTools` per session (`types.d.ts` L234-246, `client.js` L723-733).
- [help] `--acp` "Start as Agent Client Protocol server". `copilot help acp`: editors (Zed, JetBrains) run `copilot --acp` over stdio; "It uses the
  same sign-in as Copilot CLI in a terminal"; optional `_meta["github.com/copilot"].events` subscription delivers runtime events as
  `github.com/copilot/sessionEvent` notifications (`assistant.turn_start`, `assistant.idle`, `session.idle`).
- [docs] https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server : ACP is "public preview", `--acp` with `--stdio` or `--port`, stdio default.
- [docs/issue, not verified on 1.0.112] github/copilot-cli#845 (against 0.0.372) reported `--acp` auto-approving tools without `session/request_permission`.

## 3. SDK surface (dist/*.d.ts)

### CopilotClient options (`types.d.ts` L292-475)
`entra`, `connection`, `mode`, `workingDirectory`, `baseDirectory` (sets COPILOT_HOME), `builtinPluginDirectories`, `extensionLaunchProvider`,
`network` (proxy callbacks), `installationConfirmationHandler`, `logLevel` ("none"|"error"|"warning"|"info"|"debug"|"all"), `env`, `gitHubToken`,
`useLoggedInUser` (default true, false when gitHubToken given; false also ignores COPILOT_GITHUB_TOKEN/GH_TOKEN/GITHUB_TOKEN), `onListModels`,
`telemetry` (OTel), `onGetTraceContext`, `sessionFs`, `requestHandler`, `onGitHubTelemetry`, `sessionIdleTimeoutSeconds`, `clientInfo`
(`applicationName`, `applicationVersion`, ...). There is no `cliPath`/`cliArgs`/`autoStart` in 1.0.34: path/args live on `RuntimeConnection`;
`start()` is called automatically on first create/resume (`client.d.ts` L151).

### CopilotClient methods (`client.d.ts`)
`start`, `stop` (returns Error[]; session data kept), `forceStop`, `createSession(SessionConfig)`, `resumeSession(id, ResumeSessionConfig)`,
`ping`, `getStatus` -> `{version, protocolVersion, hostDiagnostics?}`, `getAuthStatus` -> `{isAuthenticated, authType?: "user"|"env"|"gh-cli"|"hmac"|"api-key"|"token", host?, login?, statusMessage?}`,
`listModels` (cached), `getLastSessionId`, `deleteSession` (permanent), `listSessions(filter?)` -> `SessionMetadata {sessionId, startTime, modifiedTime, summary?, isRemote, context?, clientName?, lastClientName?}`,
`getSessionMetadata`, `get/setForegroundSessionId` (TUI+server `--ui-server` only), `onLifecycle` (`session.created|deleted|updated|foreground|background`),
`startAhpHost` (experimental), `rpc` (typed access to all 709 server/session JSON-RPC methods in `generated/rpc.js`), `decisions` (experimental).

### SessionConfig (`types.d.ts` L2424-3204)
`model`, `reasoningEffort` (string), `reasoningSummary`, `contextTier` ("default"|"long_context"), `allowedModels`, `clientName`,
`systemMessage` (append | replace | customize with per-section overrides, sections L1069), `tools` (`defineTool`, zod or JSON schema), `availableTools`,
`excludedTools`, `commands` (CommandDefinition: app-defined slash commands), `toolSearch`, `imageGeneration`, `provider`/`providers`/`models` (BYOK:
openai, anthropic, azure_openai, ollama, lm_studio, foundry_local, llama_cpp), `onPermissionRequest`, `onUserInputRequest` (ask_user),
`onElicitationRequest`, `onExitPlanModeRequest`, `onAutoModeSwitchRequest`, `onShellAuthenticationRequest`, `onMcpAuthRequest`, `hooks`
(preToolUse, preMcpToolCall, postToolUse, postToolUseFailure, userPromptSubmitted/Transformed, sessionStart/End, errorOccurred, agentStop,
subagentStart/Stop), `workingDirectory`, `additionalDirectories`, `streaming` (default false; true gives `assistant.message_delta` and
`assistant.reasoning_delta`), `includeSubAgentStreamingEvents`, `mcpServers`, `customAgents`, `defaultAgent`, `agent`, `skillDirectories`,
`skillProvider`, `agentDirectories`, `hookDirectories`, `pluginDirectories`, `instructionDirectories`, `disabledSkills`, `disabledMcpServers`,
`sandboxConfig`, `infiniteSessions {enabled=true, backgroundCompactionThreshold=0.80, bufferExhaustionThreshold=0.95}`, `memory`,
`gitHubToken` / `gitHubTokenProvider` (per-session identity: "This enables multitenancy - different sessions can have different GitHub
identities", L2971-2981), `permissionMode` ("manual"|"assisted"|"allow-all"), `configDirectory`, `enableConfigDiscovery` (default false),
`skipCustomInstructions`, `sessionLimits`, `autopilot`, `onEvent`, `featureFlags`, `sessionId`, `name`, `trustWorkingDirectory` ("session"|"user"),
`cloud`. Resume adds `allowTranscriptRecovery`, `suppressResumeEvent`, `continuePendingWork`, `openCanvases`.

### CopilotSession (`session.d.ts`)
`send(prompt | MessageOptions)` -> messageId, `sendAndWait(..., timeout)`, `on(handler)`, `getEvents()`, `getRawEvents()`, `disconnect()` (keeps disk
state), `abort()`, `setModel(model, {reasoningEffort, reasoningSummary, contextTier, ...})`, `setAutoTier`, `setFusionTier`, `setTools`, `log`,
`setSessionCreationHandler`, `rpc` (session RPC: `session.mode.get/set`, `session.permissions.*`, `session.commands.list/execute/invoke`,
`session.agent.list/select`, `session.history.compact/rewind/truncate`, `session.mcp.list/enable/disable/listTools`, `session.name.get/set`,
`session.model.list/switchTo/setReasoningEffort`, `session.quota.get/refresh`, `session.usage.getMetrics`, ...; full list in `generated/rpc.js`).
`MessageOptions` (`types.d.ts` L3505-3595): `prompt`, `attachments` (file | directory | selection | blob{data base64, mimeType} | extension context),
`mode` ("enqueue" default | "immediate" steering), `agentMode` ("interactive"|"plan"|"autopilot"|"shell"), `displayPrompt`, `clientTurnId`, `responseSchema`.

### Models (`types.d.ts` L3733-3797)
`ModelInfo {id, name, provider?, capabilities {supports {vision, reasoningEffort}, limits {max_prompt_tokens?, max_output_tokens?, max_context_window_tokens,
vision? {supported_media_types, max_prompt_images, max_prompt_image_size}}}, policy? {state, terms}, billing? {multiplier?, tokenPrices?},
supportedReasoningEfforts?, defaultReasoningEffort?}`. [help] `--reasoning-effort` values: none, minimal, low, medium, high, xhigh, max ("supported
levels depend on the model"). Concrete model ids: [not verified] (needs a login); help examples mention `gpt-5.6-sol`, `auto`, `fusion`.

### Session events (from `schemas/session-events.schema.json` in the platform package; `generated/session-events.d.ts`)
Every event: `{id, parentId, timestamp, type, data, ephemeral?, agentId?}`. Key types (ephemeral = not written to events.jsonl):
- conversation: `user.message` (content, attachments, source, agentMode, clientTurnId), `assistant.turn_start` (turnId, model, agentMode),
  `assistant.message_start`*, `assistant.message_delta`* (messageId, deltaContent, parentToolCallId), `assistant.message` (messageId, model,
  content, toolRequests, reasoningText, outputTokens), `assistant.reasoning_delta`* (reasoningId, deltaContent), `assistant.reasoning`
  (reasoningId, content), `assistant.intent`*, `assistant.turn_end`, `assistant.idle`* (aborted), `session.idle`* (aborted, mode), `abort` (reason).
- tools: `tool.execution_start` (toolCallId, toolName, toolTitle, readOnly, arguments, shellToolInfo, mcpServerName, mcpToolName),
  `tool.execution_progress`*, `tool.execution_partial_result`*, `tool.shell_output`*, `tool.execution_complete` (toolCallId, success, result, error),
  `tool.user_requested`, `external_tool.requested/completed`.
- approvals/questions: `permission.requested` (requestId, permissionRequest, promptRequest, permissionMode, agentMode, riskAssessment),
  `permission.completed` (result, decisionSource), `user_input.requested`* (question, choices, allowFreeform) / `.completed`*,
  `elicitation.requested`* / `.completed`*, `exit_plan_mode.requested`* (summary, planContent, actions, recommendedAction) / `.completed`*,
  `auto_mode_switch.requested`*, `session_limits_exhausted.requested`*.
- session: `session.start` (sessionId, copilotVersion, selectedModel, reasoningEffort), `session.resume`, `session.error` (errorType, errorCode,
  message, statusCode), `session.warning`, `session.info`, `session.title_changed`* (title), `session.mode_changed` (previousMode, newMode),
  `session.permissions_changed`, `session.model_change`, `session.plan_changed`, `session.todos_changed`*, `session.context_changed` (cwd, branch,
  repository), `session.task_complete`, `session.shutdown` (totalPremiumRequests, totalNanoAiu, modelMetrics, codeChanges), `session.handoff`.
- compaction/context: `session.compaction_start`, `session.compaction_complete` (pre/postCompactionTokens), `session.truncation`,
  `session.usage_info`* (tokenLimit, currentTokens, systemTokens, conversationTokens, toolDefinitionsTokens), `session.context_cleared`,
  `session.snapshot_rewind`*.
- usage: `assistant.usage`* (model, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, reasoningTokens, cost, aiCreditsStatus),
  `session.usage_checkpoint` (totalNanoAiu, totalPremiumRequests), `session.usage_record`, `session.quota_observation`* (experimental, provider
  quota state).
- subagents: `subagent.started` (toolCallId, agentName, model), `subagent.completed` (totalToolCalls, totalTokens, durationMs), `subagent.failed`,
  `subagent.selected`, `subagent.deselected`, `subagent.configured`.
- skills/MCP/hooks: `skill.invoked`, `session.skills_loaded`*, `session.mcp_servers_loaded`*, `session.mcp_server_status_changed`*,
  `mcp.oauth_required`*, `hook.start`, `hook.end`, `commands.changed`*, `command.execute`*, `session.custom_agents_updated`*.
- also: workflow.*, session.fusion_*, session.canvas.*, session.schedule_*, `session.binary_asset` (assetId, mimeType, data).
  (* = ephemeral.)

## 4. Auth

- [help] `copilot login --help`: "The default authentication mode on a local desktop is a web-based browser flow: Copilot opens your browser to
  authorize and captures the result on a local loopback callback." Device code with `--device-code` (default in SSH/Codespaces/CI/no display);
  `--with-token` reads a token from stdin; `--host` for GHE.com. "an authentication token will be stored securely in the system credential store.
  If a credential store is not found or there is an issue using it, the token will be stored in a plain text config file under ~/.copilot/."
- [docs] https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/authenticate-copilot-cli : keychain "service name `copilot-cli`";
  fallback plaintext `~/.copilot/config.json`. Multiple accounts: "You can log in with multiple accounts, and the CLI will remember the last-used
  account"; `/user list`, `/user switch`.
- [strings] `runtime.node` contains config keys `authTokens`, `copilotTokens`, `loggedInUsers`, `lastLoggedInUser`, and the setting `storeTokenPlaintext`.
- [help] settings: `storeTokenPlaintext`: "Store auth token in plaintext (less secure)."
- Token precedence [help environment]: "`COPILOT_GITHUB_TOKEN`, `GH_TOKEN`, `GITHUB_TOKEN` (in order of precedence): an authentication token that takes
  precedence over previously stored credentials." [docs auth page]: env -> keychain OAuth token -> GitHub CLI fallback (`gh auth token`, "lowest
  priority ... activates only when no other credentials are found").
- [repo] `docs/auth/authenticate.md` L535-543 SDK priority: explicit `gitHubToken` -> `GITHUB_COPILOT_API_TOKEN`+`COPILOT_API_URL` -> env tokens ->
  stored OAuth -> `gh auth` credentials.
- [strings] the runtime spawns `gh auth token` (strings "`gh auth token` process started", "`gh auth token` does not support --user", `--hostname`,
  `GH_PROMPT_DISABLED`). [inferred] With `PATH` containing `gh` and the user's real `~/.config/gh`, an SDK session without its own login silently
  falls back to waldo's `gh` account. `useLoggedInUser:false` (`--no-auto-login`) or a scrubbed `GH_CONFIG_DIR`/PATH avoids it.
- Token types [help login]: "fine-grained personal access tokens (v2 PATs) with the "Copilot Requests" permission, OAuth tokens from the GitHub
  Copilot CLI app, and OAuth tokens from the GitHub CLI (gh) app. Classic personal access tokens (ghp_) are not supported." [docs] also `ghu_`
  GitHub App user-to-server via env.
- Login over RPC [npm `generated/rpc.d.ts`]: `account.login({host, login?, token})` -> `{storedInVault}` (L8888-8913), `account.logout`,
  `account.getAllUsers`, `account.getCurrentAuth`; interactive flow `session.accounts.login.begin({kind, method: "web"|"device-code"})` and
  `.advance` returning steps `open-url` / `device-code` / `needs-interaction` (L10131-10148, L45113-45129); all marked `@experimental`.
- Isolation: `COPILOT_HOME` holds `config.json` (signed-in accounts, `lastLoggedInUser`) and all state [help config]. BUT the keychain entry is
  per user login under the shared service `copilot-cli` [docs], so two COPILOT_HOMEs share one keychain store; which account a home uses is
  picked by its own `config.json`. [not verified] whether a keychain entry written from home A is visible/used by home B, and whether a
  logout in one home deletes the shared keychain item. [inferred] Clean per-account isolation options: (a) `storeTokenPlaintext: true` in the
  account's own `settings.json` so the token lands in that home's `config.json` (but Dozer may not write settings, decision 62: `copilot`
  would have to write it, or the user sets it); (b) Dozer holds no token and passes `gitHubToken` per account (would mean Dozer stores a
  secret, against the current rules); (c) `COPILOT_DISABLE_KEYTAR=1` (set by the SDK in empty mode) [strings]: exact semantics not verified,
  presumably forces the plaintext path.
- [help environment] XDG_CONFIG_HOME/XDG_STATE_HOME do not move files; COPILOT_HOME does. "when COPILOT_HOME is unset, the CLI moves their
  `.copilot` data into `~/.copilot` at startup" (migration only when COPILOT_HOME is unset; Dozer must always set it).
- [help] `GH_HOST` / `COPILOT_GH_HOST` pick the host; `COPILOT_OFFLINE=true` disables GitHub auth entirely (local provider only).

## 5. Files on disk, telemetry, updates

- [help config "Files and directories"] in `$COPILOT_HOME` (default `~/.copilot`): `settings.json`, `config.json` (CLI-managed: trustedFolders,
  signed-in accounts, plugins), `mcp-config.json`, `copilot-instructions.md`, `instructions/*.instructions.md`, `agents/`, `skills/`, `hooks/`,
  `installed-plugins/`, `session-state/<session-id>/` (`events.jsonl`, `workspace.yaml`, `plan.md`, `session.db` SQLite, `checkpoints/`, `files/`),
  `session-store.db` (index), `logs/process-<timestamp>-<pid>.log` (auto-pruned: older than 7 days, keep newest 50), `permissions-config.json`
  [help permissions], `mcp-oauth-config/` (MCP OAuth tokens when no keychain) [help mcp], `providers.json` (BYOK) [help environment].
- [help sessions] "Sessions are kept until you delete them; nothing expires them." "These files are not encrypted".
- [help sessions] "When you are signed in and your account allows it, session history is synced read-only to your GitHub account. Set
  `remoteExport` to false to stop, or pass --sync-session=off". [not verified] whether SDK `--headless` sessions sync; the event list has
  `session.remote_steerable_changed` and SessionMetadata has `isRemote`.
- Telemetry: `--disable-client-telemetry` / `COPILOT_TELEMETRY_DISABLED=true` "disable Copilot-owned GitHub and Entra authentication telemetry
  process-wide ... Does not affect independently configured OpenTelemetry, server-side telemetry" [help environment; SDK README L343-352: value
  must be exactly "true"]. OTel is off unless `COPILOT_OTEL_ENABLED`/`OTEL_EXPORTER_OTLP_ENDPOINT`/`COPILOT_OTEL_FILE_EXPORTER_PATH` is set.
  `COPILOT_OFFLINE=true` disables all network (needs a local provider).
- Auto-update: SDK always passes `--no-auto-update` [npm client.js L3123]; `COPILOT_AUTO_UPDATE=false` also stops plugin updates at session start
  [help environment]; settings `autoUpdate`, `autoUpdatesChannel`.
- Other ambient behaviour to switch off: `memory` (default true, cross-session fact recall) [help config]; `COPILOT_DISABLE_LOGIN_SHELL_ENV=1`
  (else it runs `bash -l` to re-read the login shell env) [help environment]; built-in GitHub MCP server (`--disable-builtin-mcps`) [help];
  `includeCoAuthoredBy` default true; `imageGeneration` default true.

## 6. Permissions

- [help permissions] kinds: `shell(command:*?)`, `write(path?)`, `read(path?)`, `memory`, `<mcp-server>(tool?)`, `url(domain?)`. "Commands it
  recognizes as read-only run without asking." Deny beats allow, including `--allow-all-tools`/`--yolo`. `--allow-all` = `--yolo` =
  `--allow-all-tools --allow-all-paths --allow-all-urls`. Paths limited to cwd + temp unless `--add-dir`/`--allow-all-paths`. Saved approvals
  in `permissions-config.json`; folder trust in `config.json` `trustedFolders`; untrusted folder skips workspace MCP servers and repo hooks.
- [help] modes: `--mode interactive|plan|autopilot`, `--plan`, `--autopilot`, `--max-autopilot-continues` (default 5); "In autopilot and -p runs, a
  tool permission request that would prompt is denied." `--no-ask-user` disables the ask_user tool. Permission modes `manual|assisted|allow-all`
  (`defaultPermissionMode`; "assisted" is an LLM judge, "not a security boundary").
- [npm] SDK: `PermissionRequest` union (`generated/session-events.d.ts` L1268): shell, write, read, mcp, url, memory, custom-tool, hook,
  extension-management, workflow, extension-permission-access, extension-env-access. Handler results (`generated/rpc.d.ts` ~L26139-26634):
  `approve-once`, `approve-for-session`, `approve-for-location`, `approve-permanently`, `approve-read-only-for-session`, `reject` (with feedback),
  `user-not-available`, plus SDK `no-result`. Without a handler, requests stay pending as `permission.requested` events for
  `session.permissions.handlePendingPermissionRequest` (`types.d.ts` L2718-2722). `approveAll` export exists.
- [repo README FAQ] "By default, the SDK exposes the Copilot CLI's first-party tools, similar to running the CLI with `--allow-all`. Tool execution
  is still governed by each SDK's permission handler".
- Plan mode over the SDK: `session.mode.set`, `MessageOptions.agentMode`, `onExitPlanModeRequest` / `exit_plan_mode.requested` [npm].

## 7. Usage / quota

- [help billing] "Copilot usage is measured in AI credits, or in premium requests on the legacy billing platform". AI credits = per-token price;
  premium requests = one per prompt times the model multiplier (also each autopilot continuation). `/usage` shows Plan (% used, used/limit AIC,
  reset), Session and Weekly rate-limit bars. `--usage-output-file` JSON: `totalNanoAiu` (10^9 nano AIU = 1 AI credit), `totalPremiumRequestCost`,
  `modelMetrics`, `agentMetrics`.
- [help limits] rate limits (session, weekly, per model), `--max-ai-credits` session cap (soft, minimum 30), `continueOnAutoMode`.
- [npm + repo docs/features/usage-and-billing.md] SDK: `client.rpc.account.getQuota({})` -> `quotaSnapshots` keyed by type (`premium_interactions`,
  `chat`, `completions`), each `{isUnlimitedEntitlement, entitlementRequests (-1 unlimited), usedRequests, usageAllowedWithExhaustedQuota,
  remainingPercentage, overage, overageAllowedWithExhaustedQuota, resetDate?}` (rpc.d.ts L8815-8880, experimental). Per session:
  `session.quota.get/refresh/takeWarnings`, `session.usage.getMetrics`, events `assistant.usage`, `session.usage_info`, `session.usage_checkpoint`,
  `session.quota_observation`. `models.list` has billing multiplier and token prices.
- [not verified] whether `getQuota` reports AI-credit plans (the snapshot is request-shaped) and whether Session/Weekly rate-limit percentages are
  reachable over RPC (the CLI /usage shows them; `session.quota.*` result shapes not read in full).

## 8. MCP, instructions, skills, agents, slash commands

- [help mcp] files: `$COPILOT_HOME/mcp-config.json` (user), `.mcp.json` / `.github/mcp.json` (workspace, only when folder trusted),
  `--additional-mcp-config <json|@file>` per session; precedence user < workspace < plugins < additional. Shape `{"mcpServers": {name:
  {type:"local"|"stdio", command, args, env, cwd, tools} | {type:"http"|"sse", url, headers, tools}}}`. `.vscode/mcp.json` not read.
- [npm] SDK `mcpServers: Record<string, MCPStdioServerConfig | MCPHTTPServerConfig>` (`types.d.ts` L1860-1910): stdio `{type?: "local"|"stdio",
  command, args?, env?, workingDirectory?, tools?, timeout?}`, http `{type: "http"|"sse", url, headers?, tools?, timeout?}`; sent per session over
  JSON-RPC, no file needed. MCP OAuth via `onMcpAuthRequest`, `mcpOAuthTokenStorage: "persistent"|"in-memory"`.
- [help config] instructions read from repo root and cwd: `CLAUDE.md`, `GEMINI.md`, `AGENTS.md`, `.claude/rules/**/*.md`,
  `.github/instructions/**/*.instructions.md`, `.github/copilot-instructions.md`; personal `$COPILOT_HOME/copilot-instructions.md`;
  `COPILOT_CUSTOM_INSTRUCTIONS_DIRS`. `--no-custom-instructions` / SDK `skipCustomInstructions`.
- [help config] project Claude config is read: `.claude/skills/`, `.claude/agents/`, `.claude/commands/` (slash commands), `CLAUDE.md`,
  `.claude/CLAUDE.md`, `.claude/rules/`, hooks in `.claude/settings.json` under Claude event names. "Your personal `~/.claude/skills`,
  `~/.claude/agents` and `~/.claude/settings.json` are not read. Move personal skills to `~/.copilot/skills/` or `~/.agents/skills/`".
  `.github/skills`, `.github/agents` via `--add-dir` [help]. Extra skill dirs: `skillDirectories` setting, `COPILOT_SKILLS_DIRS`, SDK `skillDirectories`.
- [npm] SDK custom agents `customAgents: [{name, displayName?, description?, tools?, prompt, mcpServers?, infer?, skills?, model?, reasoningEffort?}]`.
  Built-in agents ship as `definitions/*.agent.yaml` (code-review, explore, research, rubber-duck, security-review, task).
- [help commands] interactive slash commands exist (93 lines of help); over the SDK `session.commands.list/execute/invoke` (rpc, experimental)
  and app-defined `commands` in SessionConfig. [not verified] which built-in slash commands work headless.

## 9. Images, image generation, web

- [repo docs/features/image-input.md] attachments `{type:"file", path(absolute)}` or `{type:"blob", data(base64), mimeType}`; the runtime resizes;
  model needs `capabilities.supports.vision`.
- [help] `--attachment <path>` (image or native document) in `-p` mode.
- [help config] `imageGeneration` "Allow the agent to generate and edit images when image generation is available. Defaults to true";
  SDK `imageGeneration` config (`types.d.ts` L770) and event `session.binary_asset`. [not verified] which plans/models offer it.
- Slice 85a (2026-11-17), read from `npm pack @github/copilot-sdk@1.0.34`:
  - [npm] `SessionConfig.imageGeneration?: ImageGenerationConfig` ("Image generation opt-in. Re-supply after runtime restart.", experimental,
    `dist/types.d.ts:2566-2570`); `ImageGenerationConfig { enabled?, watermark?, saveToDisk? }` (`:766-796`). `enabled`: false disables it, omission defaults
    to disabled on create and cold resume, not persisted. `saveToDisk` "Defaults to true" (an `images` folder under the session-state directory). So the
    line above ("Defaults to true") is the CLI's own config setting; an SDK session gets no image generation unless its config says `enabled: true`.
    Dozer sends `imageGeneration: { enabled: true }` on create and on every resume and leaves `watermark` and `saveToDisk` unset (decisions 918, 924).
  - Slice 85fix2 (2026-11-17): Claunes now also sends `saveToDisk: false` (decision 963, amending 924): waldo's manual test (B7) saw the runtime save every picture a second time under `session-state/<id>/images/` and tell the model its path (`saved_to:`), while Reveal in Finder opens Claunes' own copy. `watermark` stays unset.
  - [npm] `session.binary_asset` data: `{ assetId ("sha256:..."), byteLength, data (base64), description?, metadata?, mimeType, type: 'image' | 'resource' }`
    (`generated/session-events.d.ts:10939-11005`); a user attachment has its own asset (`AttachmentFile.assetId`, `AttachmentBlob.assetId`). A tool result
    may carry inline images in `result.contents` (`{ type: 'image', data, mimeType }`) and `binaryResultsForLlm`.
  - [inferred] from `strings` of `runtime.node`: the tool is named `image_generation` (decision 922). Dozer shows a picture only from an asset or result
    during a call of that name (decision 920), writes the bytes itself under `<DOZER_HOME>/pictures/<account id>/<Copilot session id>/` (decision 921) and
    logs one `picture asset` line per asset (type, mime type, byte length, tool name, shown), never the data.
  - [not verified] whether the live event stream carries `session.binary_asset` for a generated picture or only the result's inline bytes (both are handled);
    whether Copilot also writes `session-state/<id>/images/`; which plans or models may generate. M1 of slice 85 (whether image generation asks a permission: answered below, a `custom-tool` request).
- [live, waldo 2026-11-17] image generation asks a permission of kind `custom-tool` with `toolName: 'image_generation'`; it was offered on waldo's account with models `gpt-6-sol` and the default model (both called it). Probe `--live-image` (`scripts/probe-copilot-image.ts`): I-1 `models.list` returns 29 conversation models and `imageModels`: `gpt-image-2.5-flare` (GPT Image 2.5 Flare), default yes, availability `available`, operations generate,edit. I-2 `tools.list` (built-in tools, 15) lists no image tool: `image_generation` is added per session when `imageGeneration.enabled` is set. I-3 a session with `imageGeneration: { enabled: true }` calls `image_generation`; its permission request has kind `custom-tool`; the probe rejected it, so 0 picture assets. Whether the tool result carries inline image contents (count of `result.contents` items of type image on the image tool's `tool.execution_complete`) and whether a `session.binary_asset` follows: not yet known, the next `--live-image` run prints both counts (the probe now approves this one request). Decision 962.
- [help environment] a `web_fetch` tool exists (`COPILOT_WEB_FETCH_ALLOW_LOCALHOST`); web search is offered via the built-in GitHub MCP server
  [help mcp]. URL access goes through `url(...)` permissions.

## 10. Terms

- [npm LICENSE.md s.8] use of GitHub services is governed by the GitHub Terms of Service and Copilot terms; the licence covers the binary only.
- [repo README FAQ] "a GitHub Copilot subscription is required to use the GitHub Copilot SDK, unless you are using BYOK"; "Billing for the GitHub
  Copilot SDK is based on the same model as the Copilot CLI, with each prompt being counted towards your usage allowance"; the SDK is
  "generally available". [repo docs/setup/bundled-cli.md] "Best for: Most applications - desktop apps, standalone tools"; "Users authenticate
  through your app (or use env vars / BYOK)". [repo docs/auth/authenticate.md] "GitHub Signed-in User - Interactive apps where users sign in
  with GitHub - Copilot subscription required: Yes".
- [docs] The Copilot Product Specific Terms (Business/Enterprise only) were deprecated 5 March 2026, replaced by the GitHub Generative AI Services
  Terms; individual plans fall under the GitHub Terms of Service + Acceptable Use Policies. None of the pages read forbids using one's own
  Copilot subscription through the official SDK in a local app; [not verified] the full text of the Generative AI Services Terms and the AUP
  (gh.io/aup) were not read.

## Open questions / not verifiable without a login

1. Keychain sharing between two COPILOT_HOMEs (service `copilot-cli`): does home B see home A's token, does logout in A delete it? Probe with
   two Test homes and two test accounts, or force plaintext storage.
2. Exact semantics of `COPILOT_DISABLE_KEYTAR=1` and of `storeTokenPlaintext`.
3. Whether `--headless` SDK sessions sync history to GitHub (`remoteExport`) by default.
4. Concrete model list, multipliers, reasoning efforts per model, and whether `account.getQuota` covers AI-credit plans and rate-limit bars.
5. Which built-in slash commands are reachable through `session.commands.*`.
6. Licence of `@github/copilot-sdk-darwin-arm64` (labelled MIT, contains the closed runtime, no LICENSE.md).
7. ACP permission behaviour on 1.0.112 (issue #845 was on 0.0.372).
8. Whether `useLoggedInUser:false` alone stops the `gh auth token` fallback (doc says yes: "Disabling auto-login ... stored credentials or `gh` CLI auth").

## Probe results, default mode (1.0.112, 2026-11-15)

Run by the 69b coder: `node out/probe/copilot.cjs <scratch>` (bundled `--format cjs --no-codeSplitting`, see below), runtime
`@github/copilot-sdk-darwin-arm64` 1.0.34 on a scratch `HOME`, `COPILOT_HOME` and `COPILOT_CACHE_HOME`, no login, no prompt, the real `PATH`
(`gh` is installed on this Mac). D-8 (keychain) is live mode only (decision 114).

```
PASS  D-1  (version 1.0.112 protocol 3)
PASS  D-2  (arguments: --no-remote-export --headless --no-auto-update --log-level --stdio (--no-remote-export is ours))
PASS  D-3  (isAuthenticated false)
PASS  D-4  (getCurrentAuth answered; getAllUsers answered, 0 user(s))
PASS  D-5  (listModels rejected: Request models.list failed with message:...)
PASS  D-6  (created; fx connected fx_echo; fx-started.json holds the sha256 of the secret; secret in files: no; secret in command lines: no)
FAIL  D-7  (scratch home changes: 1 [added .local/state/gh/device-id]; ~/Library/Caches/copilot before present, after present; copilot-home: [installed-plugins, logs, logs/.copilot-log.lock, logs/process-<id>.log, session-state, session-state/.session-operation-locks, session-state/<id>]; cache: [])
SKIP D-8 keychain is read only in live mode
PASS  D-9  (stopped in 336 ms; runtime children left: 0)
```

- [observed, 69b] D-1/D-9: the runtime reports `1.0.112` / protocol `3`; `stop()` ends it in about 340 ms and leaves no child.
- [observed, 69b] D-2: the runtime's argument names are exactly `--no-remote-export --headless --no-auto-update --log-level error --stdio`.
- [observed, 69b] D-3: with `gh` on `PATH` (and `GH_CONFIG_DIR` pointing at a missing folder) `getAuthStatus()` is `isAuthenticated: false`.
- [observed, 69b] D-6: a stdio MCP server in `createSession` (`mcpServers`) starts and lists `fx_echo`; its env secret reached the server (sha256
  matches) and is in no file under `copilot-home/` or `cache/` and in no command line of the runtime or its children.
- [observed, 69b] With `COPILOT_CACHE_HOME` set, the cache folder stays empty in default mode and `~/Library/Caches/copilot` was not created by this run (it already existed on this Mac; writes into it were not checked) (P14).
  Under `copilot-home/` the runtime writes `installed-plugins`, `logs/` and `session-state/` (one folder per created session) without a login.
- [observed, 69b] D-5: `listModels()` without a login is rejected (`Request models.list failed ...`); D-4: `getCurrentAuth` and `getAllUsers` answer, 0 users.
- [observed, 69b, first run: D-7 failed] After `getAuthStatus()` the scratch `HOME` holds a new file `.local/state/gh/device-id`. Reproduced in
  isolation (SDK on a scratch HOME): nothing is written after `start()` and `getStatus()`; it appears at the first `getAuthStatus()` only when
  the real `PATH` holds `gh` (`/opt/homebrew/bin/gh`), and does not appear with `PATH=/usr/bin:/bin`. Setting `XDG_STATE_HOME=<folder>` moves it
  to `<folder>/gh/device-id` (`GH_CONFIG_DIR` does not). Inference: the runtime runs `gh` for its lowest token fallback and `gh` writes its
  state file. In the app `HOME` is the real home (`KEPT_ENV_NAMES`), so the same `gh` run would write `~/.local/state/gh/device-id` there.
- [observed, 69b] The probe must be bundled as CommonJS: `src/main/copilot/runtime.ts` calls `createRequire(__filename)` at module level, which
  fails in an ES module bundle (`__filename is not defined`), and rolldown needs `--no-codeSplitting` because the SDK has dynamic imports.

### Second run, after decision 724 (`XDG_STATE_HOME=<copilot-home>/.state`, 2026-11-15)

The same probe after `buildCopilotEnv` sets `XDG_STATE_HOME`: all fatal checks pass, the scratch `home/` is unchanged, and the runtime's gh
state lands in `copilot-home/.state/gh` (the folder is created by the runtime or `gh`, not by Dozer).

```
PASS  D-1  (version 1.0.112 protocol 3)
PASS  D-2  (arguments: --no-remote-export --headless --no-auto-update --log-level --stdio (--no-remote-export is ours))
PASS  D-3  (isAuthenticated false)
PASS  D-4  (getCurrentAuth answered; getAllUsers answered, 0 user(s))
PASS  D-5  (listModels rejected: Request models.list failed with message:...)
PASS  D-6  (created; fx connected fx_echo; fx-started.json holds the sha256 of the secret; secret in files: no; secret in command lines: no)
PASS  D-7  (scratch home changes: 0; ~/Library/Caches/copilot before present, after present; copilot-home: [.state, .state/gh, installed-plugins, logs, logs/.copilot-log.lock, logs/process-<id>.log, session-state, session-state/.session-operation-locks, session-state/<id>]; cache: [])
SKIP D-8 keychain is read only in live mode
PASS  D-9  (stopped in 340 ms; runtime children left: 0)
```

## Probe results, live mode (1.0.112, waldo's GitHub account, 2026-11-15)

M1 of slice 69, run by waldo from Terminal.app. Two runs:

- **Run 1** failed at L-1: the browser and the device-code sign-in both completed with status `needs-plaintext-consent`. The consent
  input `yes` gave `completed/declined`, and the flow was then over (`accept` and `true` were rejected as advances of a finished flow).
  Nothing was stored: `config.json` absent, keychain item `copilot-cli` absent, `isAuthenticated` false. The finally-logout errored
  because no user was stored (expected).
- **Fix** (spec session, in `scripts/probe-copilot.ts`): the consent input is `allow`, the literal that sits next to
  `needs-plaintext-consent` in the strings of `runtime.node`; any other input is `declined` and ends the flow, so only one input is
  tried (override with `DOZER_PROBE_CONSENT`). RPC error texts are printed up to 200 characters. The logout signs out every user the
  home holds by `selectionId` from `account.getAllUsers()`, and says so when there is none.
- **Run 2** below: every check passed.

What it proves for the series (`docs/COPILOT-ROADMAP.md`):

- **P3 holds** (decision 706): with `COPILOT_DISABLE_KEYTAR=1`, a login ends in `needs-plaintext-consent`; answering `allow` stores it
  in the home's own `config.json` (538 bytes); the keychain item `copilot-cli` is never created; a second home on the same cache does
  not see it (L-5); `account.logout({ selectionId })` removes it (`config.json` 538 -> 127 bytes, `isAuthenticated` false).
- **Login (P7):** the browser flow works headless (`open-url`, then `completed`); the device code also completed in run 1.
- **Models (L-3):** 29 models, `auto` included. `billing.multiplier` is absent for every model, and `defaultReasoningEffort` is empty:
  P11 (the multiplier in the picker) has no data from `listModels()`; the Sessions spec must find another source or drop it.
  Efforts vary per model (`none` to `max`); `claude-haiku-4.5` and `auto` report none. `vision` is true for all but `auto`.
- **Quota (L-4, L-10):** `premium_interactions` entitlement 20000, used 0, 100% left, not unlimited; `chat` and `completions` unlimited;
  `resetDate` was the time of the call. `usedRequests` stayed 0 after about ten model calls, so `account.getQuota` did not reflect the
  turns within the run; `assistant.usage` carries `cost`, `aiCreditsStatus`, `copilotUsage` and `quotaSnapshots` per call.
  Slice 81a (from L-4 and the SDK types, not seen live): a reset date at or within 60 s of the call is not shown (P2), and the session's credit total is `session.usage_checkpoint.totalNanoAiu` / 10^9; `mcp.list` and `mcp.listTools` are read defensively until waldo's M1.
- **Turn (L-6):** streaming works (`assistant.message_delta`), `session.title_changed` arrives, `session.usage_info` and
  `session.usage_checkpoint` arrive. Many `model.*` events are emitted as well.
- **Approval (L-7):** a file creation asks one `write` request with `diff`, `fileEdits`, `fileName`, `intention`, `newFileContents`,
  `canOfferSessionApproval`; `approve-once` is accepted and the file is written.
- **Plan mode (L-8):** `rpc.mode.set` to plan works; `exit_plan_mode.requested` carries `actions` `autopilot`, `interactive`,
  `exit_only`, plus `planContent`, `recommendedAction`, `summary`; no file changed. The plan run made 6 model calls and ran shell tools.
- **Image input (L-9):** a `file` attachment of a PNG is understood (`Red.`).
- **History on disk (L-10):** `session-state/<id>/` holds `events.jsonl`, `workspace.yaml`, `checkpoints/`, `files/`, `research/`, and
  `plan.md` and `session.db` for the plan session; `.session-operation-locks/` beside them.
- Not observable here: whether `--no-remote-export` stops the GitHub history sync (decision 723).

```
L-1 opening the browser for host github.com
PASS  L-1  (steps web:open-url > web:completed > consent allow:completed/completed; method web; final status completed; consent input allow)
PASS  L-2  (authType user, login w***, host https://github.com; keychain before absent, after absent, mdat unchanged; config.json exists, 538 bytes; users 1)
L-3 auto multiplier undefined efforts [] default  vision undefined policy 
L-3 claude-sonnet-5.5 multiplier undefined efforts [low,medium,high,xhigh,max] default  vision true policy enabled
L-3 claude-sonnet-5 multiplier undefined efforts [low,medium,high,xhigh,max] default  vision true policy enabled
L-3 claude-fable-5.2 multiplier undefined efforts [low,medium,high,xhigh,max] default  vision true policy enabled
L-3 claude-fable-5.1 multiplier undefined efforts [low,medium,high,xhigh,max] default  vision true policy enabled
L-3 claude-fable-5 multiplier undefined efforts [low,medium,high,xhigh,max] default  vision true policy enabled
L-3 claude-opus-5.5 multiplier undefined efforts [low,medium,high,xhigh,max] default  vision true policy enabled
L-3 claude-opus-5 multiplier undefined efforts [low,medium,high,xhigh,max] default  vision true policy enabled
L-3 claude-opus-4.8 multiplier undefined efforts [low,medium,high,xhigh,max] default  vision true policy enabled
L-3 claude-opus-4.8-fast multiplier undefined efforts [low,medium,high,xhigh,max] default  vision true policy enabled
L-3 claude-haiku-5.5 multiplier undefined efforts [low,medium,high,xhigh,max] default  vision true policy enabled
L-3 claude-haiku-4.5 multiplier undefined efforts [] default  vision true policy enabled
L-3 gpt-6.1-sol multiplier undefined efforts [low,medium,high,xhigh,max] default  vision true policy enabled
L-3 gpt-6.1-terra multiplier undefined efforts [low,medium,high,xhigh,max] default  vision true policy 
L-3 gpt-6-sol multiplier undefined efforts [none,low,medium,high,xhigh,max] default  vision true policy enabled
L-3 gpt-6-luna multiplier undefined efforts [none,low,medium,high,xhigh,max] default  vision true policy enabled
L-3 gpt-6-astra multiplier undefined efforts [low,medium,high,xhigh,max] default  vision true policy enabled
L-3 gpt-5.6-sol multiplier undefined efforts [none,low,medium,high,xhigh,max] default  vision true policy enabled
L-3 gpt-5.6-terra multiplier undefined efforts [none,low,medium,high,xhigh,max] default  vision true policy enabled
L-3 gpt-5.6-luna multiplier undefined efforts [none,low,medium,high,xhigh,max] default  vision true policy enabled
L-3 gpt-5.3-codex multiplier undefined efforts [low,medium,high,xhigh] default  vision true policy 
L-3 mai-code-1.1-flash multiplier undefined efforts [low,medium,high] default  vision true policy enabled
L-3 gemini-4-carbon multiplier undefined efforts [low,medium,high] default  vision true policy 
L-3 grok-4.7 multiplier undefined efforts [low,medium,high,xhigh] default  vision true policy 
L-3 grok-4.6 multiplier undefined efforts [low,medium,high,xhigh] default  vision true policy 
L-3 kimi-k3 multiplier undefined efforts [low,high,max] default  vision true policy enabled
L-3 gemini-4-hydrogen multiplier undefined efforts [low,medium,high] default  vision true policy 
L-4 chat entitlement 0 used 0 remaining% 100 unlimited true reset 2026-11-15T21:08:47.255Z
L-4 completions entitlement 0 used 0 remaining% 100 unlimited true reset 2026-11-15T21:08:47.255Z
L-4 premium_interactions entitlement 20000 used 0 remaining% 100 unlimited false reset 2026-11-15T21:08:47.255Z
PASS  L-5  (home B isAuthenticated false)
L-6 events assistant.idle=1 assistant.message=1 assistant.message_delta=1 assistant.message_start=1 assistant.streaming_delta=1 assistant.turn_end=1 assistant.turn_start=1 assistant.usage=1 instruction.update=1 model.call_final_result=1 model.call_finished=1 model.call_start=1 model.captured_assignment_context=1 model.message=1 model.messages_snapshot=1 model.model_call_started=1 model.model_call_success=1 model.response=1 model.telemetry=1 model.turn_ended=1 model.turn_started=1 pending_messages.modified=2 session.idle=1 session.mcp_server_status_changed=2 session.mcp_server_tools_loaded=1 session.mcp_servers_loaded=1 session.model_change=1 session.title_changed=1 session.tools_updated=1 session.usage_checkpoint=1 session.usage_info=1 system.message=1 user.message=1; message_delta arrived; text "OK"; usage fields [accounting,aiCreditsStatus,apiCallId,apiEndpoint,availableToolCount,cacheDetailsReported,cacheExpiresAt,cachePolicyTtlSeconds,cacheReadTokens,cacheTtlSeconds,cacheWriteTokens,contentFilterTriggered,copilotUsage,cost,customToolCallCount,duration,finishReason,frontierSource,inferenceGateway,initiator,inputTokens,interTokenLatencyMs,interactionType,isAuto,isByok,maxOutputTokens,maxPromptTokens,model,modelDisplayName,numToolCalls,orphanToolCallCount,outputTokens,outputTtftMs,provider,providerCallId,quotaSnapshots,reasoningEffort,reasoningSummary,reasoningTokens,requestBodyBytes,requestBodyEncoding,requestBodyWireBytes,responseModel,rte,serviceRequestId,timeToFirstTokenMs,toolCounts,toolTokenCount,transport,unmatchedToolResultCount]; title_changed yes; idle true
L-7 requests [write{canOfferSessionApproval,diff,fileEdits,fileName,intention,kind,newFileContents,toolCallId}]; answers approve-once/reject accepted: yes (turn finished); work/probe.txt exists
L-8 via rpc.mode.set; requests [exit_plan_mode{actions,planContent,recommendedAction,requestId,summary} actions [autopilot|interactive|exit_only]]; events assistant.idle=1 assistant.intent=1 assistant.message=6 assistant.message_delta=27 assistant.message_start=2 assistant.streaming_delta=307 assistant.tool_call_delta=274 assistant.turn_end=6 assistant.turn_start=6 assistant.usage=6 exit_plan_mode.completed=1 exit_plan_mode.requested=1 instruction.update=2 model.call_final_result=6 model.call_finished=6 model.call_start=6 model.captured_assignment_context=6 model.message=12 model.messages_snapshot=1 model.model_call_started=6 model.model_call_success=6 model.response=1 model.telemetry=6 model.tool_execution=6 model.turn_ended=6 model.turn_started=6 pending_messages.modified=2 sandbox.decision=2 session.background_tasks_changed=6 session.idle=1 session.info=1 session.mcp_server_status_changed=2 session.mcp_server_tools_loaded=1 session.mcp_servers_loaded=1 session.mode_notice_delivered=1 session.model_change=1 session.skills_loaded=1 session.title_changed=1 session.todos_changed=2 session.tools_updated=1 session.usage_checkpoint=1 session.usage_info=6 system.message=1 tool.execution_complete=6 tool.execution_partial_result=4 tool.execution_start=6 tool.shell_output=2 user.message=1; files changed: 0
L-9 answer "Red."; idle true
L-10 chat usedRequests 0 -> 0 (change 0)
L-10 completions usedRequests 0 -> 0 (change 0)
L-10 premium_interactions usedRequests 0 -> 0 (change 0)
L-10 session-state: [.session-operation-locks, .session-operation-locks/1281fd4c-e58e-4e87-9ab1-1e29ea5fd66c.lock, .session-operation-locks/5ff3bc5d-ec08-4ae8-9fdd-cfe2e74e3aff.lock, .session-operation-locks/98e8f287-620f-496e-a456-53ef09aed11b.lock, .session-operation-locks/c3540c89-0d71-4b49-883e-8f466fea08e7.lock, 1281fd4c-e58e-4e87-9ab1-1e29ea5fd66c, 1281fd4c-e58e-4e87-9ab1-1e29ea5fd66c/.workspace-fork.lock, 1281fd4c-e58e-4e87-9ab1-1e29ea5fd66c/checkpoints, 1281fd4c-e58e-4e87-9ab1-1e29ea5fd66c/events.jsonl, 1281fd4c-e58e-4e87-9ab1-1e29ea5fd66c/files, 1281fd4c-e58e-4e87-9ab1-1e29ea5fd66c/research, 1281fd4c-e58e-4e87-9ab1-1e29ea5fd66c/workspace.yaml, 5ff3bc5d-ec08-4ae8-9fdd-cfe2e74e3aff, 5ff3bc5d-ec08-4ae8-9fdd-cfe2e74e3aff/.workspace-fork.lock, 5ff3bc5d-ec08-4ae8-9fdd-cfe2e74e3aff/checkpoints, 5ff3bc5d-ec08-4ae8-9fdd-cfe2e74e3aff/events.jsonl, 5ff3bc5d-ec08-4ae8-9fdd-cfe2e74e3aff/files, 5ff3bc5d-ec08-4ae8-9fdd-cfe2e74e3aff/research, 5ff3bc5d-ec08-4ae8-9fdd-cfe2e74e3aff/workspace.yaml, 98e8f287-620f-496e-a456-53ef09aed11b, 98e8f287-620f-496e-a456-53ef09aed11b/.workspace-fork.lock, 98e8f287-620f-496e-a456-53ef09aed11b/checkpoints, 98e8f287-620f-496e-a456-53ef09aed11b/events.jsonl, 98e8f287-620f-496e-a456-53ef09aed11b/files, 98e8f287-620f-496e-a456-53ef09aed11b/plan.md, 98e8f287-620f-496e-a456-53ef09aed11b/research, 98e8f287-620f-496e-a456-53ef09aed11b/session.db, 98e8f287-620f-496e-a456-53ef09aed11b/workspace.yaml, c3540c89-0d71-4b49-883e-8f466fea08e7, c3540c89-0d71-4b49-883e-8f466fea08e7/.workspace-fork.lock, c3540c89-0d71-4b49-883e-8f466fea08e7/checkpoints, c3540c89-0d71-4b49-883e-8f466fea08e7/events.jsonl, c3540c89-0d71-4b49-883e-8f466fea08e7/files, c3540c89-0d71-4b49-883e-8f466fea08e7/inuse.84949.hold, c3540c89-0d71-4b49-883e-8f466fea08e7/inuse.84949.lock, c3540c89-0d71-4b49-883e-8f466fea08e7/research, c3540c89-0d71-4b49-883e-8f466fea08e7/workspace.yaml]
L-11 logout answered
L-11 isAuthenticated false; config.json 538 -> 127 bytes; keychain absent, mdat unchanged
```

## Manual check, Copilot accounts in the app (slice 70 M1, waldo, 2026-11-15)

- Browser login and device-code login both succeeded on waldo's account, each on the second attempt. The first attempt of each ended
  with a "no account" message: [inferred] right after the flow's `completed/completed`, `getAuthStatus()` on the same runtime did not yet
  show the new login, while a new runtime (the second attempt) read the stored login. The exact text of the first attempt was not
  recorded. Fix (decision 752): ask again for up to 2 s, then on a fresh runtime. To be confirmed by the next M1.
- Update (2026-11-16, second M1 run with decision 752): the first attempt's message was
  `Copilot used a login that is not this account's own (gh-cli). Log out and sign in again.`, so the cause was not timing.
  [strings] `runtime.node` holds `gh auth token`, `--user`, `--hostname`, "`gh auth token` does not support --user; validating a store token"
  and "`gh` was not found on the search path": after a login the runtime asks `gh auth token --user <login>`; in the app HOME is the real
  home, so gh reaches the user's keychain token by user name. [inferred] the probes ran with a scratch HOME and did not get a gh login that
  way (not verified how gh's keychain lookup depends on HOME); since decision 753 the probe uses the same stand-in. A fresh runtime used the
  stored login (`authType user`). Fix: decision 753 (a refusing `gh` stand-in first on the PATH). Which token the first attempt stored in
  the folder is not known: log out and sign in again after the fix.
- Confirmed (waldo, 2026-11-16, build a315965 with decision 753): after a log out, the browser login succeeds on the first attempt and
  shows `@waldo1001`, `github.com`. The gh stand-in closes the fallback; decision 752's short re-ask stays as a harmless guard.

## Probe results, session mode (1.0.112, waldo's GitHub account, 2026-11-16)

M1 of slice 72, run by waldo from Terminal.app, all sixteen checks, default model. No check failed. What it settles for the Sessions spec:

- **Approvals (S-1, S-2):** `approve-for-session` with `approval { kind: 'write' }` covers later writes in the same session (turn 2 asked
  nothing); a write request's `fileName` is absolute. `reject` with `feedback` reaches the model (it replied `REFUSED`, no file).
- **Stop (S-3):** `session.abort()` resolves in milliseconds; `session.idle` follows with `aborted: true` and an `abort` event; the
  running `sleep` child is gone 3 s later.
- **A message while Copilot works (S-4, S-5):** `send({ mode: 'immediate' })` steers the running turn (the reply was `STEERED`, one
  idle); `send({ mode: 'enqueue' })` runs after the current work (`QUEUED` came after the counting, one idle).
- **Resume (S-6):** a new runtime on the same home resumes by session id with the history (`getEvents()` gave 11 events incl.
  `session.resume` and `session.shutdown`), remembers the conversation, and the stored login is `authType user`.
- **Models (S-7, S-8):** `session.model.list` lists 27 models (`auto` first) with `billing.token_prices` (`default` and `long_context`:
  input, output, cache read, cache write prices, unit `ai_credits` per `models.listTokenPriceUnits`) and for some a
  `model_picker_price_category` (`low`, `medium`, `high`, `very_high`); `modelPriceCategories` sits beside the list. `auto` has no price
  (it routed to `gpt-6-luna` in S-7). `setModel(id, { reasoningEffort })` answers; the effort shows in `assistant.usage.reasoningEffort`,
  not in `assistant.turn_start`. Each model call reported `assistant.usage.cost` 1 with `aiCreditsStatus` `complete`. So decision 714
  has a source (decision 759): per-model prices and a price category, not a multiplier.
- **Autopilot (S-9):** with `agentMode: 'autopilot'` the permission handler WAS asked (one `write`); rejecting it left both files
  uncreated in one turn. No `session_limits_exhausted` or `auto_mode_switch` request. Autopilot does not bypass Claunes' handler.
- **Questions (S-10):** `onUserInputRequest` gets `question`, `choices` (`Red`, `Blue`), `allowFreeform: true`; the answer reaches the model.
- **MCP (S-11):** a `mcp` permission request carries `args`, `readOnly`, `serverName`, `toolName`, `toolTitle`, `toolCallId`; the
  server's secret reached no file and no command line.
- **gh and credentials (S-12, S-13):** in a session's shell the first PATH entry and `gh` are Claunes' stand-in (exit 127);
  `GH_TOKEN`/`GITHUB_TOKEN` empty; git's credential helper is the user's own `osxkeychain` (the normal git setup, decision 760); sandbox
  enforcement not required, not blocked; no credential-proxy process.
- **Live shell output (S-14):** `tool.shell_output` (`sequence`, `stream`, `text`, `toolCallId`) and `tool.execution_partial_result`
  (`partialOutput`, `toolCallId`) arrive while the command runs (first output about 2 s before `tool.execution_complete`).
- **Read-only chat (S-15):** `session.tools.getCurrentMetadata` returned no tool list, so no tool was excluded; the probe's handler
  rejected the one `read` request, so the chat could not even read. Open for the Sessions spec: the tool names (another source, e.g.
  `session.tools_updated` or `getBuiltinDescriptors`) and whether a chat restricts tools or only answers requests.
- **After sign-out (S-16):** `send` still answers; a `session.error` with `errorType` `query` and message
  `Execution failed: InvalidArg, No GitHub OAuth token or Copilot HMAC key provided` comes instead of a reply (no status code);
  `getAuthStatus` is not authenticated on the same and on a new client.

```
L-1 opening the browser for host github.com
INFO S-0 sign-in steps web:open-url > web:completed > consent allow:completed/completed; method web; final status completed; consent input allow
INFO S-1 write requests turn 1 1; turn 2 0; fileName absolute yes; canOfferSessionApproval true; a.txt exists yes; b.txt exists yes; requests write:approve-for-session; idle true/true
PASS S-1
INFO S-2 c.txt exists no; answer contains REFUSED yes; requests write:reject; idle true
PASS S-2
INFO S-3 abort() resolved in 3 ms; abort to idle 4 ms; session.idle aborted true; abort event yes; sleep child still running 3 s later no; events abort=1 agent.interrupted=1 assistant.idle=1 assistant.message=1 assistant.streaming_delta=20 assistant.tool_call_delta=19 assistant.turn_end=1 assistant.turn_start=1 assistant.usage=1 instruction.update=1 model.call_final_result=1 model.call_finished=1 model.call_start=1 model.captured_assignment_context=1 model.message=1 model.model_call_started=1 model.model_call_success=1 model.telemetry=1 model.turn_ended=1 model.turn_failed=1 model.turn_started=1 pending_messages.modified=4 session.background_tasks_changed=1 session.idle=1 session.info=1 session.managed_settings_resolved=1 session.mcp_server_status_changed=2 session.mcp_server_tools_loaded=1 session.mcp_servers_loaded=1 session.model_change=1 session.skills_loaded=1 session.start=1 session.title_changed=1 session.tools_updated=1 session.usage_checkpoint=1 session.usage_info=1 system.message=1 tool.execution_start=1 user.message=1
DONE S-3
INFO S-4 send (immediate) answered; a message contains STEERED yes; final text contains STEERED yes; assistant.turn_start 3; session.idle 1; events assistant.idle=1 assistant.message=3 assistant.message_delta=1 assistant.message_start=1 assistant.streaming_delta=25 assistant.tool_call_delta=22 assistant.turn_end=3 assistant.turn_start=3 assistant.usage=3 instruction.update=1 model.call_final_result=3 model.call_finished=3 model.call_start=3 model.captured_assignment_context=3 model.message=5 model.messages_snapshot=1 model.model_call_started=3 model.model_call_success=3 model.response=1 model.telemetry=3 model.tool_execution=2 model.turn_ended=3 model.turn_started=3 pending_messages.modified=5 sandbox.decision=1 session.background_tasks_changed=6 session.idle=1 session.managed_settings_resolved=1 session.mcp_server_status_changed=2 session.mcp_server_tools_loaded=1 session.mcp_servers_loaded=1 session.model_change=1 session.skills_loaded=1 session.start=1 session.title_changed=1 session.tools_updated=1 session.usage_checkpoint=1 session.usage_info=3 system.message=1 tool.execution_complete=2 tool.execution_partial_result=2 tool.execution_start=2 tool.shell_output=2 user.message=2
DONE S-4
INFO S-5 send (enqueue) answered; QUEUED after the counting finished yes; user.message 2; session.idle 1; events assistant.idle=1 assistant.message=3 assistant.message_delta=17 assistant.message_start=2 assistant.streaming_delta=39 assistant.tool_call_delta=21 assistant.turn_end=3 assistant.turn_start=3 assistant.usage=3 instruction.update=1 model.call_final_result=3 model.call_finished=3 model.call_start=3 model.captured_assignment_context=3 model.message=4 model.messages_snapshot=2 model.model_call_started=3 model.model_call_success=3 model.response=2 model.telemetry=3 model.tool_execution=1 model.turn_ended=3 model.turn_started=3 pending_messages.modified=4 sandbox.decision=1 session.background_tasks_changed=3 session.idle=1 session.managed_settings_resolved=1 session.mcp_server_status_changed=2 session.mcp_server_tools_loaded=1 session.mcp_servers_loaded=2 session.model_change=1 session.skills_loaded=1 session.start=1 session.title_changed=1 session.tools_updated=2 session.usage_checkpoint=1 session.usage_info=3 system.message=2 tool.execution_complete=1 tool.execution_partial_result=6 tool.execution_start=1 tool.shell_output=5 user.message=2
DONE S-5
INFO S-6 first turn idle true; getEvents 11 event(s): assistant.message=1 assistant.turn_end=1 assistant.turn_start=1 instruction.update=1 session.model_change=1 session.resume=1 session.shutdown=1 session.start=1 session.usage_checkpoint=1 system.message=1 user.message=1; answer contains PELICAN yes; getAuthStatus authType user; isAuthenticated true
PASS S-6
INFO S-7 models auto,claude-sonnet-5.5,claude-sonnet-5,claude-fable-5.2,claude-fable-5.1,claude-fable-5,claude-opus-5.5,claude-opus-5,claude-opus-4.8,claude-opus-4.8-fast,claude-haiku-5.5,claude-haiku-4.5,gpt-6.1-sol,gpt-6.1-terra,gpt-6-sol,gpt-6-luna,gpt-6-astra,gpt-5.6-sol,gpt-5.6-terra,gpt-5.6-luna,gpt-5.3-codex,mai-code-1.1-flash,gemini-4-carbon,grok-4.7,grok-4.6,kimi-k3,gemini-4-hydrogen; fields per model billing,capabilities,id,info_messages,is_chat_default,is_chat_fallback,model_picker_category,model_picker_enabled,model_picker_price_category,name,object,policy,preview,provider,supported_endpoints,vendor,version,warning_text; current before unknown; switch setModel(auto, low) answered; current after auto; session.model_change fields contextTier,newModel,reasoningEffort,source; assistant.usage.model gpt-6-luna; reasoningEffort assistant.turn_start:absent,assistant.usage:medium
DONE S-7
INFO S-8 model auto fields none
INFO S-8 model claude-sonnet-5.5 fields billing.token_prices.default.cache_read_price=10 billing.token_prices.default.cache_write_1h_price=400 billing.token_prices.default.cache_write_price=250 billing.token_prices.default.input_price=200 billing.token_prices.default.output_price=1000 billing.token_prices.long_context.cache_read_price=10 billing.token_prices.long_context.cache_write_1h_price=400 billing.token_prices.long_context.cache_write_price=250
INFO S-8 model claude-sonnet-5 fields billing.token_prices.default.cache_read_price=20 billing.token_prices.default.cache_write_1h_price=400 billing.token_prices.default.cache_write_price=250 billing.token_prices.default.input_price=200 billing.token_prices.default.output_price=1000 billing.token_prices.long_context.cache_read_price=20 billing.token_prices.long_context.cache_write_1h_price=400 billing.token_prices.long_context.cache_write_price=250
INFO S-8 model claude-fable-5.2 fields billing.token_prices.default.cache_read_price=20 billing.token_prices.default.cache_write_1h_price=1600 billing.token_prices.default.cache_write_price=1000 billing.token_prices.default.input_price=800 billing.token_prices.default.output_price=4000 model_picker_price_category=very_high
INFO S-8 model claude-fable-5.1 fields billing.token_prices.default.cache_read_price=25 billing.token_prices.default.cache_write_1h_price=2000 billing.token_prices.default.cache_write_price=1250 billing.token_prices.default.input_price=1000 billing.token_prices.default.output_price=5000 billing.token_prices.long_context.cache_read_price=25 billing.token_prices.long_context.cache_write_1h_price=2000 billing.token_prices.long_context.cache_write_price=1250
INFO S-8 model claude-fable-5 fields billing.token_prices.default.cache_read_price=100 billing.token_prices.default.cache_write_1h_price=2000 billing.token_prices.default.cache_write_price=1250 billing.token_prices.default.input_price=1000 billing.token_prices.default.output_price=5000 billing.token_prices.long_context.cache_read_price=100 billing.token_prices.long_context.cache_write_1h_price=2000 billing.token_prices.long_context.cache_write_price=1250
INFO S-8 model claude-opus-5.5 fields billing.token_prices.default.cache_read_price=20 billing.token_prices.default.cache_write_1h_price=800 billing.token_prices.default.cache_write_price=500 billing.token_prices.default.input_price=400 billing.token_prices.default.output_price=2000 billing.token_prices.long_context.cache_read_price=20 billing.token_prices.long_context.cache_write_1h_price=800 billing.token_prices.long_context.cache_write_price=500
INFO S-8 model claude-opus-5 fields billing.token_prices.default.cache_read_price=50 billing.token_prices.default.cache_write_1h_price=1000 billing.token_prices.default.cache_write_price=625 billing.token_prices.default.input_price=500 billing.token_prices.default.output_price=2500 billing.token_prices.long_context.cache_read_price=50 billing.token_prices.long_context.cache_write_1h_price=1000 billing.token_prices.long_context.cache_write_price=625
INFO S-8 model claude-opus-4.8 fields billing.token_prices.default.cache_read_price=50 billing.token_prices.default.cache_write_1h_price=1000 billing.token_prices.default.cache_write_price=625 billing.token_prices.default.input_price=500 billing.token_prices.default.output_price=2500 billing.token_prices.long_context.cache_read_price=50 billing.token_prices.long_context.cache_write_1h_price=1000 billing.token_prices.long_context.cache_write_price=625
INFO S-8 model claude-opus-4.8-fast fields billing.token_prices.default.cache_read_price=100 billing.token_prices.default.cache_write_1h_price=2000 billing.token_prices.default.cache_write_price=1250 billing.token_prices.default.input_price=1000 billing.token_prices.default.output_price=5000 billing.token_prices.long_context.cache_read_price=100 billing.token_prices.long_context.cache_write_1h_price=2000 billing.token_prices.long_context.cache_write_price=1250
INFO S-8 model claude-haiku-5.5 fields billing.token_prices.default.cache_read_price=1 billing.token_prices.default.cache_write_1h_price=20 billing.token_prices.default.cache_write_price=12.5 billing.token_prices.default.input_price=10 billing.token_prices.default.output_price=50 billing.token_prices.long_context.cache_read_price=5 billing.token_prices.long_context.cache_write_1h_price=100 billing.token_prices.long_context.cache_write_price=62.5
INFO S-8 model claude-haiku-4.5 fields billing.token_prices.default.cache_read_price=10 billing.token_prices.default.cache_write_price=125 billing.token_prices.default.input_price=100 billing.token_prices.default.output_price=500 model_picker_price_category=low
INFO S-8 model gpt-6.1-sol fields billing.token_prices.default.cache_read_price=10 billing.token_prices.default.cache_write_price=250 billing.token_prices.default.input_price=200 billing.token_prices.default.output_price=1000 billing.token_prices.long_context.cache_read_price=20 billing.token_prices.long_context.cache_write_price=500 billing.token_prices.long_context.input_price=400 billing.token_prices.long_context.output_price=1500
INFO S-8 model gpt-6.1-terra fields billing.token_prices.default.cache_read_price=5 billing.token_prices.default.cache_write_price=125 billing.token_prices.default.input_price=100 billing.token_prices.default.output_price=500 billing.token_prices.long_context.cache_read_price=10 billing.token_prices.long_context.cache_write_price=250 billing.token_prices.long_context.input_price=200 billing.token_prices.long_context.output_price=750
INFO S-8 model gpt-6-sol fields billing.token_prices.default.cache_read_price=20 billing.token_prices.default.cache_write_price=250 billing.token_prices.default.input_price=200 billing.token_prices.default.output_price=1000 billing.token_prices.long_context.cache_read_price=40 billing.token_prices.long_context.cache_write_price=500 billing.token_prices.long_context.input_price=400 billing.token_prices.long_context.output_price=1500
INFO S-8 model gpt-6-luna fields billing.token_prices.default.cache_read_price=1 billing.token_prices.default.cache_write_price=12.5 billing.token_prices.default.input_price=10 billing.token_prices.default.output_price=50 billing.token_prices.long_context.cache_read_price=2 billing.token_prices.long_context.cache_write_price=25 billing.token_prices.long_context.input_price=20 billing.token_prices.long_context.output_price=75
INFO S-8 model gpt-6-astra fields billing.token_prices.default.cache_read_price=100 billing.token_prices.default.cache_write_price=1250 billing.token_prices.default.input_price=1000 billing.token_prices.default.output_price=5000 billing.token_prices.long_context.cache_read_price=200 billing.token_prices.long_context.cache_write_price=2500 billing.token_prices.long_context.input_price=2000 billing.token_prices.long_context.output_price=7500
INFO S-8 model gpt-5.6-sol fields billing.token_prices.default.cache_read_price=40 billing.token_prices.default.cache_write_price=500 billing.token_prices.default.input_price=400 billing.token_prices.default.output_price=2000 billing.token_prices.long_context.cache_read_price=80 billing.token_prices.long_context.cache_write_price=1000 billing.token_prices.long_context.input_price=800 billing.token_prices.long_context.output_price=3000
INFO S-8 model gpt-5.6-terra fields billing.token_prices.default.cache_read_price=20 billing.token_prices.default.cache_write_price=250 billing.token_prices.default.input_price=200 billing.token_prices.default.output_price=1200 billing.token_prices.long_context.cache_read_price=40 billing.token_prices.long_context.cache_write_price=500 billing.token_prices.long_context.input_price=400 billing.token_prices.long_context.output_price=1800
INFO S-8 model gpt-5.6-luna fields billing.token_prices.default.cache_read_price=2 billing.token_prices.default.cache_write_price=25 billing.token_prices.default.input_price=20 billing.token_prices.default.output_price=120 billing.token_prices.long_context.cache_read_price=4 billing.token_prices.long_context.cache_write_price=50 billing.token_prices.long_context.input_price=40 billing.token_prices.long_context.output_price=180
INFO S-8 model gpt-5.3-codex fields billing.token_prices.default.cache_read_price=17.5 billing.token_prices.default.cache_write_price=0 billing.token_prices.default.input_price=175 billing.token_prices.default.output_price=1400 model_picker_price_category=medium
INFO S-8 model mai-code-1.1-flash fields billing.token_prices.default.cache_read_price=2 billing.token_prices.default.cache_write_price=25 billing.token_prices.default.input_price=20 billing.token_prices.default.output_price=120 model_picker_price_category=low
INFO S-8 model gemini-4-carbon fields billing.token_prices.default.cache_read_price=10 billing.token_prices.default.cache_write_price=0 billing.token_prices.default.input_price=200 billing.token_prices.default.output_price=1000 billing.token_prices.long_context.cache_read_price=10 billing.token_prices.long_context.cache_write_price=0 billing.token_prices.long_context.input_price=200 billing.token_prices.long_context.output_price=1000
INFO S-8 model grok-4.7 fields billing.token_prices.default.cache_read_price=50 billing.token_prices.default.cache_write_price=0 billing.token_prices.default.input_price=200 billing.token_prices.default.output_price=600 billing.token_prices.long_context.cache_read_price=100 billing.token_prices.long_context.cache_write_price=0 billing.token_prices.long_context.input_price=400 billing.token_prices.long_context.output_price=1200
INFO S-8 model grok-4.6 fields billing.token_prices.default.cache_read_price=50 billing.token_prices.default.cache_write_price=0 billing.token_prices.default.input_price=200 billing.token_prices.default.output_price=600 billing.token_prices.long_context.cache_read_price=100 billing.token_prices.long_context.cache_write_price=0 billing.token_prices.long_context.input_price=400 billing.token_prices.long_context.output_price=1200
INFO S-8 model kimi-k3 fields billing.token_prices.default.cache_read_price=30 billing.token_prices.default.cache_write_price=0 billing.token_prices.default.input_price=300 billing.token_prices.default.output_price=1500 model_picker_price_category=medium
INFO S-8 model gemini-4-hydrogen fields billing.token_prices.default.cache_read_price=7.5 billing.token_prices.default.cache_write_price=0 billing.token_prices.default.input_price=150 billing.token_prices.default.output_price=750 model_picker_price_category=medium
INFO S-8 listTokenPriceUnits 26 unit(s) [{"modelId":"claude-sonnet-5.5","unit":"ai_credits"},{"modelId":"claude-sonnet-5","unit":"ai_credits"},{"modelId":"claude-fable-5.2","unit":"ai_credits"},{"mode...; session.model.list outside the list modelPriceCategories[0].priceCategory=medium modelPriceCategories[1].priceCategory=medium modelPriceCategories[2].priceCategory=very_high modelPriceCategories[3].priceCategory=very_high modelPriceCategories[4].priceCategory=very_high modelPriceCategories[5].priceCategory=high modelPriceCategories[6].priceCategory=high modelPriceCategories[7].priceCategory=high; S-1 usage cost 1 aiCreditsStatus complete | cost 1 aiCreditsStatus complete | cost 1 aiCreditsStatus complete | cost 1 aiCreditsStatus complete; multiplier source models.listTokenPriceUnits (units only), session.model.list price (26 model(s)), session.model.list outside list, assistant.usage.cost (after a turn)
DONE S-8
INFO S-9 permission requests that reached the handler 1; requests write:reject; e.txt exists no; f.txt exists no; assistant.turn_start 1; session.usage_checkpoint fields accountingSnapshot,modelCacheState,promptCacheBreakState,providerModelMetrics,totalNanoAiu,totalPremiumRequests,usageAccountingWatermarks; session_limits_exhausted.requested 0; auto_mode_switch.requested 0; idle true
DONE S-9
INFO S-10 questions asked 1; question "Do you prefer red or blue?"; choices ["Red","Blue"]; allowFreeform true; user_input.requested events 1; answer contains BLUE yes; idle true
DONE S-10
INFO S-11 mcp request fields args,kind,readOnly,serverName,toolCallId,toolName,toolTitle; tool.execution_start fx/fx_echo; answer contains hello yes; fx-started.json holds the sha256 of the secret; secret in files no; secret in command lines no; requests mcp:approve-once
PASS S-11
INFO S-12 PATH0 is the stand-in folder yes; command -v gh is the stand-in yes; gh exit 127; credential helper lines "osxkeychain"; GH_TOKEN length 0; GITHUB_TOKEN length 0; credential-proxy process during the shell no; requests shell:approve-once; idle true
PASS S-12
INFO S-13 enforcement status required false, blocked false; credential-proxy process no
PASS S-13
INFO S-14 tool.shell_output 3; tool.execution_partial_result 4; shell_output fields sequence,stream,text,toolCallId; partial_result fields partialOutput,toolCallId; first output to execution_complete 2015 ms; requests none; idle true
DONE S-14
INFO S-15 tools none listed; excluded none; answer contains HERON no; g.txt exists no; permission requests 1; requests read:reject; idle true
PASS S-15
INFO S-16 sign-out L-11 logout answered
INFO S-16 same client send answered; session.error errorType query errorCode none statusCode none "Execution failed: InvalidArg, No GitHub OAuth token or Copilot HMAC key provided"; idle true; answer ""
INFO S-16 isAuthenticated after sign-out false (same client), false (new client)
INFO S-16 new client send answered; session.error errorType query errorCode none statusCode none "Execution failed: InvalidArg, No GitHub OAuth token or Copilot HMAC key provided"; idle true; answer ""
PASS S-16
```

## Archive of a Copilot home (slice 80a, 2026-11-17)

- [inferred] Each line of `<home>/session-state/<id>/events.jsonl` is one persisted event of the shape in `schemas/session-events.schema.json`
  (`{ id, parentId, timestamp, type, data, ephemeral?, checkpoint? }`). No file in the SDK documents the line format of the file, and
  `grep` of the SDK and the platform package found no reader of it. `src/main/archive/index/copilotEvents.ts` reads only `session.start`,
  `session.context_changed`, `user.message`, `assistant.message`, `tool.execution_start` and `tool.execution_complete`, skips every line it does not
  recognise (never fatal), and skips lines with `ephemeral` or `checkpoint` true. If the archive finds nothing in a real session, a line of its
  `events.jsonl` (no secrets) corrects this (M1 of `docs/slices/80-copilot-archive.md`).
- The archive copies, byte-exact and only from `session-state/<id>/`: `events.jsonl`, `workspace.yaml`, `plan.md`, and every regular file below
  `checkpoints/`, `files/`, `research/`. It never copies `config.json`, settings, logs, `session-store.db`, MCP or OAuth files, `session.db*`, locks,
  holds, dot files or symlinks. Layout: `<archive>/<account id>/copilot/session-state/<id>/...`.

## Setup surface (SDK 1.0.34 types, slice 82b, 2026-11-17)

Read in `node_modules/@github/copilot-sdk/dist` (the paths below are under it); nothing here was run against a runtime (the checks C-1 to C-11 of
`scripts/probe-copilot-setup.ts` are waldo's M1a).

- `mcpServers: Record<string, MCPServerConfig>`; stdio `{ type?: 'local' | 'stdio', command, args?, env?, workingDirectory?, tools?, timeout? }`,
  remote `{ type: 'http' | 'sse', url, headers?, tools?, timeout? }` (`types.d.ts:1860-1910`, `:2859`). Dozer sends `type`, `command`, `args`, `env`,
  `url`, `headers` only.
- `createSession` and `resumeSession` both send `mcpServers`, `systemMessage`, `skillDirectories`, `mcpOAuthTokenStorage`, `enableConfigDiscovery` in the
  JSON-RPC body (`client.js:1780-1842` create, `:2140-2234` resume); MCP `env` values go with `envValueMode: 'direct'`. Nothing on argv, nothing in a file.
- `mcpOAuthTokenStorage?: 'persistent' | 'in-memory'`: persistent is the OS keychain; the SDK sends the field only as given (`types.d.ts:2843-2849`,
  `client.js:1824`). Dozer always sends `'in-memory'`.
- `onMcpAuthRequest(request { requestId, serverName, serverUrl, reason }, { sessionId })` may return `{ kind: 'cancelled' }`, a token or null
  (`types.d.ts:2129-2175`, `:2727`). Dozer always answers `cancelled`.
- `systemMessage: { mode?: 'append', content? }` is "Additional instructions appended after SDK-managed sections" (`types.d.ts:1110-1155`, `:2557`).
- `enableConfigDiscovery` "Enables runtime discovery of supported configuration", default false; `skillDirectories` are "Available without
  `enableConfigDiscovery`" (`types.d.ts:2487-2493`, `:2877-2884`). `trustWorkingDirectory?: 'session' | 'user'` "Grants trust to the canonical working
  directory during session creation ... Not available on resume" (`types.d.ts:3138-3148`, `:2105`). Dozer (P18) sends `enableConfigDiscovery: false`
  explicitly on create and resume and never `trustWorkingDirectory`.
- `session.rpc.skills.list(): { skills: Skill[] }`, `Skill { name, commandName?, description, source, userInvocable, enabled, path?, ... }`, `source` one of
  `project`, `inherited`, `personal-copilot`, `personal-agents`, `plugin`, `custom`, `builtin`, `sdk`, `mcp` (`generated/rpc.d.ts:45836-45871`, `:35863-35910`).
- `session.rpc.commands.list({ includeBuiltins?, includeSkills?, includeClientCommands? })` returns `SlashCommandInfo { name, aliases?, description, kind:
  'builtin' | 'skill' | 'client', ... }` (`generated/rpc.d.ts:46624-46636`, `:13713-13760`).
- `session.rpc.commands.invoke({ name, input? })` returns `text`, `agent-prompt { prompt, displayPrompt, mode?, notice? }`, `completed`, `select-subcommand`,
  `add-timeline-entry`, `show-dialog`, ... (`generated/rpc.d.ts:46637-46643`, `:13877-13893`); `send` takes `displayPrompt` (`types.d.ts:3566-3569`).
- [not verified] whether `send('/name ...')` runs a skill or a built-in, whether `commands.invoke` starts the turn by itself, whether reads of a skill's own
  files ask the permission handler, whether project `CLAUDE.md`, `AGENTS.md`, skills, hooks and `.mcp.json` load headless: C-1 to C-9 of 82a. 82b is safe
  for each outcome: a `user.message` during an invoke means the runtime started the turn (nothing more is sent), a built-in name is refused before it is sent,
  reads inside the skill roots never show a card.

## Custom tools (SDK 1.0.34, npm types)

[npm, not verified live] Read in `node_modules/@github/copilot-sdk/dist` (slice 83a, 2026-11-17); no call of a custom tool was ever seen from a runtime.
waldo's M1 of slice 83 is the first live call.

- `SessionConfigBase.tools?: Tool[]`: "Tools without a handler are declaration-only"; `ResumeSessionConfig extends SessionConfigBase`, so `resumeSession`
  takes `tools` too (`types.d.ts:2494-2498`, `:3167`). Dozer sends the same tools on create and on resume.
- `Tool { name, title?, description?, parameters?: ZodSchema | Record<string, unknown> (raw JSON schema), handler?, overridesBuiltInTool?, skipPermission?,
  defer?: 'auto' | 'never' }` (`types.d.ts:677-760`). Dozer builds plain objects with a JSON schema, `skipPermission: true`, no `defer`.
- `ToolHandler(args, invocation)`; `ToolInvocation { sessionId, toolCallId, toolName, arguments, signal?: AbortSignal }`; the signal is "Aborted when the
  runtime completes this request or the session disconnects" (`types.d.ts:613-651`). Dozer ends a call on this signal and on its own (Stop, close, end of runtime).
- The handler's result is a `string` or `ToolResultObject { textResultForLlm, resultType: 'success' | 'failure' | 'rejected' | 'denied' | 'timeout', error? }`;
  a thrown handler is answered as an error (`types.d.ts:544-564`; `session.js:1192-1285`). Dozer answers `success` or `failure` and never throws.
- The SDK registers the handlers per session (`registerTools`: create `client.js:1688`, resume `:2063`) and runs the matching one on the broadcast event
  `external_tool.requested { requestId, toolCallId, toolName, arguments }`, answering with `session.rpc.tools.handlePendingToolCall` (`session.js:1065-1086`,
  `:1432-1456`). Dozer never handles that event itself.
- A runtime permission request `{ kind: 'custom-tool', toolName, toolDescription, args?, skipPermission?, toolCallId? }` exists; `skipPermission` "When
  true, the tool can execute without a permission prompt" (`generated/session-events.d.ts:12101-12126`, `types.d.ts:689-692`). Dozer also allows a
  `custom-tool` request of its three link tools in every mode, and still refuses every other custom tool.
- A name that clashes with a built-in tool makes the runtime return an error unless `overridesBuiltInTool` (`types.d.ts:684-688`); `read_session`,
  `wait_for_session` and `start_session` appear nowhere in the runtime package.
- `systemMessage: { mode?: 'append', content? }` appends after the SDK's own sections (`types.d.ts:1110-1116`, `:1155`). Dozer appends its link sentence after the
  shared `CLAUDE.md` text of the setup (slice 82b), never instead of it.
- A JSON-RPC error answer (`ResponseError`, numeric `code`) is imported from vscode-jsonrpc and not exported by the SDK (`session.js:2-6`): [inferred] a
  rejection with a numeric `code` is such an answer. Dozer then repeats the create or resume once without `tools`.
- Not verified live: whether a custom tool call shows as `tool.execution_start`/`tool.execution_complete` with the bare `toolName`; whether the runtime caps the
  time of a custom tool (a wait is up to 10 minutes); whether a `defer: 'auto'` tool is found by the model; whether `skipPermission` keeps every `custom-tool`
  request away.

## Probe results, setup mode (1.0.112, waldo's GitHub account, 2026-11-17)

Slice 82 M1a, `--live-setup`, run twice: all eleven checks, then C-4, C-5, C-7, C-8 and C-10 again after the probe fix `13bc6f7` (the
first run compared an uppercased answer with a word that has a lowercase hex suffix, so those five reported "no" on correct answers).

- **C-0** web login and consent `allow` completed at the first try; sign-out answered.
- **C-1 PASS (P18)** `fx` and `fxh` connected, `fxo` needs-auth; neither `.mcp.json` nor `.github/mcp.json` in the folder loaded: `fxp`
  never listed and never started. The built-in `github` server was not listed in this session's server list.
- **C-2 PASS** a stdio MCP tool over HTTP with its key answered (PELICAN).
- **C-3** an OAuth server stays `needs-auth`, the auth handler is called (`fxo/initial`), no `mcp-oauth-config` in the Copilot home.
- **C-4 PASS** a 61,507-byte `systemMessage` (`mode: 'append'`) is followed: the setup word at its end is answered.
- **C-5 (P18)** no project hook ran (`.claude/settings.json` UserPromptSubmit, `.github/hooks/hook.json` sessionStart). With
  `enableConfigDiscovery: false` the folder's `CLAUDE.md` and `AGENTS.md` still reach the model (it answered both words): project
  instruction text is read, like Claude Code does; no code from the folder runs.
- **C-6 PASS** a custom skill lists as `source custom, userInvocable true`; 4 built-in skills and 34 built-in commands (list above in
  the run output: add-dir, allow-all|yolo, permissions, autopilot|goal, compact, ..., usage).
- **C-7** `commands.invoke` of a skill returns `kind agent-prompt` with `prompt` (537 chars) and `displayPrompt "/probe-skill now"`;
  nothing starts by itself; sending that prompt runs the skill (both words, one read under the skills root), `skill.invoked` 0.
- **C-8** a typed `/probe-skill now` runs the skill in one turn: `skill.invoked` 1, `command.execute` 0, one permission request.
- **C-9** a typed `/context` (built-in) is NOT executed as a command: it goes to the model as text (one turn, no `session.info`).
- **C-10 PASS** after the runtime restarts, `resumeSession` with the same config keeps the system message; `fx`/`fxh` are `pending`
  right after the resume; the skill is listed.
- **C-11 PASS** neither secret in a file or a command line; the Copilot home holds no setup file; the skills root unchanged.

## Probe results, handover mode (1.0.112, waldo's GitHub account, 2026-11-17)

Slice 84 M1 step 1, `--live-handover`, about 3 premium requests; web login and consent `allow` at the first try, sign-out answered.

- **H-1 PASS** a send with `prompt` (the carried conversation) and `displayPrompt` (the short text): the model answers from the
  carried text (HERON), `getEvents` shows the `user.message` content equal to the display text with the carried text in
  `transformedContent`, and `events.jsonl` stores the display text as the content. The short text is what the user sees again.
- **H-2 PASS** a 120,371-character prompt (119,900 characters of entries) is accepted: no send error, no error event, idle.
- **H-3 PASS** `events.jsonl` of the session: 10 lines, all parse as JSON.

## Manual test in the app (0.9.0 and 0.9.1, waldo's GitHub account, 2026-11-17)

`docs/COPILOT-TEST-SCRIPT.md` part B, run by waldo in his own app on his Copilot account `Dynex (Github Copilot)`.

- **B1 sessions (slice 74 M1):** all eight steps passed: Ask shows a card, Accept edits and Autopilot run without one inside the
  folder, Stop ends a long command, a message sent while it works is taken, the model picker shows the cost word, history is back
  after a reopen, and a chat refuses to write.
- **B2 archive (slice 80 M1):** search, replay with tool cards and the `Copilot` tag, Resume (it remembers) all passed; under
  `<archive>/<account>/copilot` there is no `session.db`, no lock and no `config.json`; 14 sessions in `session-state/`.
- **B3 usage (slice 81 M1):** the Usage card, the Context bar, `AI credits used in this session` per turn, Connectors
  (`github-mcp-server`, Connected) and the model line work. Open: GitHub's own unit, when the percent moves after a turn, and
  whether the credits figure continues or restarts after a reopen.
- **B4 setup (slice 82 M1b):** a real MCP server works after Allow once, `/` lists and runs skills, the shared `CLAUDE.md` is
  followed, `/logout` is refused and the account stays signed in.
- **B5 links (slice 83):** Copilot reads a Claude session and the other way round, a wait ends cleanly on Stop, a nested session
  runs.
- **B6 handover (slice 84 M1):** the one-account message, no Copilot profile in a Claude session's dialog, and the optional
  same-login second account (`Test-Copilot-2`) all passed: GitHub keeps both logins valid and the conversation carries over.
- **B7 pictures (slice 85 M1):** on 0.9.0 the `image_generation` call was refused (a `custom-tool` permission, decision 962
  fixed it in 0.9.1). On 0.9.1 a picture shows inline in a session and in a chat (1536 x 1024, 1.4 MB, PNG), Reveal in Finder,
  Save as, Use in next message, reopen, archive and export all work. The model `gpt-image-2.5-flare`; one picture cost about
  11.5 AI credits in a chat. The runtime also saves the picture under the account's
  `copilot/session-state/<id>/images/image-<hash>.png` (P7 left `saveToDisk` unset) and its tool result tells the model that
  path (`saved_to: ...`), so the model shows the Copilot-home path to the user while Reveal in Finder opens Claunes' own copy.

## Remote hosts (slice 122)

Probe G1 of slice 122a (`scripts/probe-copilot-cloud.ts`, no login, no runtime started, no `security`, 2026-11-29), the declaration text of the pinned `@github/copilot-sdk` 1.0.34 (`dist/types.d.ts`), observed:

- `SessionConfig.cloud?: CloudSessionOptions`, documented as "Creates a remote session in the cloud instead of a local session. The optional repository is associated with the cloud session."
- `CloudSessionOptions { repository?: CloudSessionRepository }` and `CloudSessionRepository { owner: string; name: string; branch?: string }`.
- `SessionMetadata.isRemote: boolean`.
- The typings say what a cloud session does not take: a skill provider ("Providers aren't supported for cloud sessions"), `permissionMode` ("Not supported for cloud sessions"), and `name` ("Local sessions only: cloud creation rejects it"); `interactiveUser` is "ignored for cloud sessions". Read them before the cloud spec.
- The `--live` mode (M4: one session with `cloud` set, event type names, `isRemote`) is not run; its results are added here.

## Observed in slice 182

Probe P-1 (scratch folder under `mktemp`, never the repo; arm64 Mac, Node 24.22.1, npm 11.19.1, 2026-12-16):
`npm install --save-exact --save-optional '@github/copilot-sdk-darwin-x64@1.0.34'`.

- Exit code 0, with no extra flag.
- `package.json` got `optionalDependencies["@github/copilot-sdk-darwin-x64"] = "1.0.34"`.
- `package-lock.json` got `node_modules/@github/copilot-sdk-darwin-x64` with `version: "1.0.34"`, `resolved`
  `https://registry.npmjs.org/@github/copilot-sdk-darwin-x64/-/copilot-sdk-darwin-x64-1.0.34.tgz`, an `integrity` (sha512), `cpu: ["x64"]`, `os: ["darwin"]`,
  `optional: true` and a `deprecated` text ("Legacy platform dependency. Migrate the parent SDK to @microsoft/copilot-sdk").
- No `node_modules` folder appeared (the cpu does not match the runner); the lock entry is complete. The bump installs the x64 twin with the same flags as the arm64 one.

## Probe results, tools mode (slice 214; `node out/probe/copilot-tools.cjs --live-tools <scratch>`, run by waldo on 2026-12-23, SDK 1.0.34 as installed, his GitHub account on a scratch `COPILOT_HOME`)

- **O1 PASS: `createSession` takes 30 custom tools and a `systemMessage` (`mode: 'append'`) of 60,000 characters.**
- **O2 PASS: nothing of that is cut off.** Asked `What is the word?`, the handler of `fx_tool_30` (the last tool) was called once with `PINEAPPLE` (named in the last line of the system message); no other handler ran, the session went idle, and there was no send or session error.
- **O3 (informational): with `skipPermission: true` on the tools, no `custom-tool` permission request arrived**, and no permission request of another kind.
- The mode signed in through the browser (`web`) and signed the scratch home out again (`L-11 logout answered`).

## Operators on Copilot (slice 214a; as built, [not verified live beyond the checks above])

- An operator's text is appended to the setup's `systemMessage.content` (`mode: 'append'`) in `copilotSetupFor`, before the sentence of the link tools; the same configuration is sent on `createSession` and `resumeSession`, so a reopened session has the same text and the same tools.
- The 20 tools of an operator are SDK `tools` with `skipPermission: true` beside the link tools; their names also pass `copilotPolicy` as `custom-tool` requests (O3 saw none arrive). A call runs the handler of the Claude server (cards included).
- A `read` inside the memory folder of the operator is allowed without a card in every mode (the runner's `extraReadRoots`, joined with the skill roots).
