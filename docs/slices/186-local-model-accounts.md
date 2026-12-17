---
slice: 186
title: Local model accounts
parts: 186a, 186b, 186c, 186d, 186e
depends: 184
owns.186a: src/main/local/**, tests/fakes/fakeOllama.ts, scripts/fake-ollama.mjs, scripts/probe-local-compact.ts, tests/localEndpoint.test.ts, tests/localOllamaApi.test.ts, tests/localCheck.test.ts, tests/localEnv.test.ts, tests/localAccountsStore.test.ts, tests/localAccountsApi.test.ts, tests/authServiceLocal.test.ts
edits.186a: src/shared/provider.ts, src/shared/remoteClasses.ts, CLAUDE.md, src/main/profiles/{env,store,accountsApi}.ts, src/main/auth/service.ts, src/main/ipc/accounts.ts, tests/accountsProvider.test.ts, tests/accountsProviderCopilot.test.ts, docs/SDK-FACTS.md
owns.186b: tests/sessionsLocal.test.ts, tests/sessionsLocalModels.test.ts, tests/terminalLocalEnv.test.ts, tests/profilesLocalDefaults.test.ts, tests/titlesLocal.test.ts
edits.186b: src/main/profiles/store.ts, src/main/sessions/manager.ts, src/main/setups/options.ts, src/main/overview/titles.ts, src/main/usage/usageRun.ts, src/main/terminal/{shellEnv,shellInit,service}.ts, src/main/sessionLinks/view.ts, src/main/archive/index/indexer.ts, src/main/archive/copy/copier.ts, src/main/sessions/devFakeSdk.ts
owns.186c: src/renderer/src/accounts/{LocalAddForm.tsx,localAdd.ts,LocalEndpointCard.tsx,TokenField.tsx}, tests/{localAddModel,localAddView,localEndpointCard,accountsProviderLocalView,profilesLocalForm,settingsPillLocal}.test.ts, docs/user/local-models.md
edits.186c: src/renderer/src/accounts/{provider.ts,AccountSheets.tsx,AccountScreen.tsx,AccountCard.tsx,ProviderTag.tsx}, src/renderer/src/profiles/{ProfileForm.tsx,validation.ts}, src/renderer/src/shell/{Sidebar.tsx,settingsPill.ts}, src/renderer/src/brain/model.ts, src/renderer/src/remote/inlineModel.ts, tests/accountsProviderView.test.ts, tests/accountsProviderCopilotView.test.ts, docs/user/accounts.md, docs/user/profiles.md, CHANGELOG.md
owns.186d: scripts/probe-local-handover.ts
owns.186e: tests/handoverLocal.test.ts, tests/handoverLocalView.test.ts
edits.186e: src/main/handover/targets.ts, src/main/sessions/manager.ts, src/main/sessions/history.ts, src/renderer/src/handover/model.ts, src/renderer/src/handover/HandoverDialog.tsx, tests/handoverTargets.test.ts, docs/user/continue-on-another-account.md, docs/user/local-models.md, CHANGELOG.md, docs/SDK-FACTS.md
---

# Slice 186: Local model accounts

`queued`, released by waldo 2026-12-16. Depends on: 184 (done: SDK 0.3.349 and the model mock of `scripts/probe-model-mock.ts`). Revised 2026-12-17 (P25-P28 = decisions 2170-2173): 186d is now the probe, 186e the handover itself; 186e waits for waldo's M1.
Decisions: 13, 17, 18, 38, 40, 61, 62, 63, 65, 69, 80, 95, 113, 626, 645, 646, 698, 770, 1913; 2085-2108 (P1-P24 below, P<n> = decision 2084+n). Owns: see the frontmatter.

## Goal

waldo can add an account of the new type **Local model**: Claude Code (the same runtime as a Claude account) pointed at his own
Anthropic-compatible server, today Ollama on `waldomacmini2` over Tailscale. One account is one address plus one model; several models are
several accounts, created in one go from the models the server lists. Sessions, chats, schedules, nested sessions and the Claunes
Assistant run on such an account like on a Claude account, without a login and without any traffic to Anthropic.

Out of scope, by name: any change on waldomacmini1 or waldomacmini2 (endpoint wishes go to waldo for the repo `waldo.LocalAI`); servers that
are not Anthropic-compatible (an OpenAI-only server); model management (pull, delete, load) on the server; the keychain or any other secret
store for the token (P6: plain text); usage, plan or quota for a local account; a token refresh or any login; the OpenAI-compatible API;
Codex or Copilot on a local server; moving a local account to another model (P11).

## Verified against the code (2026-12-16, commit da7a228)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `ACCOUNT_PROVIDERS = ['claude', 'codex', 'copilot'] as const`; `Account` has `provider?` (absent = Claude), `configDir`, `lastAuthState`, `nestWithoutAsking?`, `alwaysAllowedTools?`; `NewAccount = Pick<Account,'label'> & { provider? }` | `src/shared/contracts.ts:40-63` | B1 adds `'local'` and the optional `local` block (add-only) |
| `SessionSummary.provider?: 'claude' \| 'codex' \| 'copilot'`; `withProvider` spreads `providerOf(account)` into it for every non-Claude account | `src/shared/contracts.ts:266`; `src/shared/provider.ts:31-33` | B1 widens the union with `'local'` (add-only); B8.6 |
| `providerOf` returns `account?.provider ?? 'claude'`; almost every gate is `isCodexAccount(..) \|\| isCopilotAccount(..)` with Claude as the else branch | `src/shared/provider.ts:4-6`; Explore sweep of `isCodexAccount\|isCopilotAccount` (98 hits) | a `local` account takes the Claude path everywhere unless this spec names a gate |
| `ProfileStore.createAccount` picks the folder by a ternary (codex, copilot, else `accountConfigDir` = `accounts/<id>/claude`), stores `provider`, validates, persists, `mkdirSync(configDir)` | `src/main/profiles/store.ts:90-117`; `src/main/platform/paths.ts:17` | a local account gets a Claude config dir; no new path |
| `updateAccount` copies an explicit list of fields; `validateAccount` checks provider, label 1-40 and unique, always-allowed tools | `src/main/profiles/store.ts:119-130`, `:413-422` | B2 adds the `local` lines and their checks |
| `createAccountsApi().create` parses only `label` and `provider`; `parseProvider` throws `Unknown account type.` | `src/main/profiles/accountsApi.ts:38-54`; IPC `src/main/ipc/accounts.ts:19` | B3 adds `localModels`, `createLocal`, `updateLocal` |
| `buildSessionEnv` keeps only `KEPT_ENV_NAMES`, sets `CLAUDE_CONFIG_DIR`, then `assertScrubbed`, which throws on `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_API_KEY` and on any `CLAUDE_CODE_` name except `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD` | `src/main/profiles/env.ts:9-21`, `:25`, `:71-101` | B4: a `local` input and a matching allow list in `assertScrubbed` |
| `buildSessionEnv` is called for sessions and chats in `sessionSetupContent` (title and bare purposes, chat, profile session), in the auth service, in account plugin commands and in the terminal shell env | `src/main/setups/options.ts:224`, `:246`, `:293`; `src/main/auth/service.ts:71`; `src/main/plugins/accountPlugins.ts:171`; `src/main/terminal/shellEnv.ts:111` | B4.4 lists which call sites pass `local` |
| The model mock answers `POST /v1/messages` (tool turn, then `done`; side calls `ok`), `count_tokens`; 404 for the rest, on 127.0.0.1; the bundled `claude` 2.1.346/2.1.349 runs turns against an `ANTHROPIC_BASE_URL` without a login and, with other traffic off, sends only `POST /v1/messages` | `scripts/probe-model-mock.ts:1-20`, `:99-155`; `docs/SDK-FACTS.md:958` | the runtime part is proven; 186a reuses the mock for its probe |
| The bundled CLI (SDK 0.3.349) contains the names `ANTHROPIC_DEFAULT_HAIKU_MODEL`, `_SONNET_`, `_OPUS_`, `_FABLE_`, `ANTHROPIC_SMALL_FAST_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, `CLAUDE_CODE_MAX_CONTEXT_TOKENS`, `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` | `grep -aoE '...' node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude \| sort \| uniq -c` (run by the spec session) | B4.2 sets every model name; the compact names' behaviour is NOT known: probe step A1 |
| The auth service checks on the timer only `providerOf(account) === 'claude'`; `check` dispatches codex, copilot, else `claude auth status --json` | `src/main/auth/service.ts:97-104`; `src/main/auth/monitor.ts:3`, `:72-80` | B5: `local` is timed and dispatched to `checkLocalAccount` |
| Login and logout dispatch: codex, copilot, else `claude auth login` / `logout` | `src/main/auth/service.ts:143`, `:185-187` | B5.4 refuses both for `local` |
| `AuthState = 'unknown' \| 'checking' \| 'logged_in' \| 'needs_login' \| 'error'`; `AccountStatus` has `state`, `email`, `organization`, `subscriptionType`, `checkedAt`, `accountChanged`, `warnings`, `cancelled?` | `src/shared/contracts.ts:23`, `:180-193` | B5.2 maps the local check onto it plus an add-only `local` field |
| `attentionCount` counts accounts in `needs_login` or `error` (the amber Settings count); Needs me lists only `needs_login` accounts | `src/renderer/src/shell/settingsPill.ts:5-9`; `src/renderer/src/accounts/labels.ts:32` | B10.5: a local account is left out of `attentionCount`; it never reaches `needs_login`, so never Needs me (P10) |
| `AuthBadge`: `logged_in` a dot, `needs_login` "needs login", `error` "check failed" | `src/renderer/src/shell/Sidebar.tsx:9-14` | B10.4 gives a local account its own texts |
| Handover targets keep accounts with `lastAuthState === 'logged_in' && providerOf(a) === provider` | `src/main/handover/targets.ts:12`, `:29` | Corrected 2026-12-17: `handoverPreview` passes `'claude'` for every source that is not Copilot (`manager.ts:1450`, `:1453`), so today a local session is offered the Claude accounts, untested, and never another local account; 186e (B8.9) |
| Handover refusals: codex (`assertNotCodexTarget`), copilot only to copilot | `src/main/sessions/manager.ts:1380-1409`, `:1422`, `:1452` | 186e |
| A continuation copies `source.model` (`newContinuation`); `launch` overrides it only for a local account (`localModelOf(account) ?? summary.model`), so a local session continued on Claude would start with the local model's name, and one continued on a local account shows the wrong model | `src/main/sessions/manager.ts`, `newContinuation`; `:2526` | B8.11 |
| A new session takes `request.model ?? profile.defaultModel ?? null`; a chat `null` | `src/main/sessions/manager.ts:557`, `:661` | P26 does the same |
| The first version asked waldo to test in the app what the app does not offer (Claude to local), and no probe existed | `targets.ts:12`; `ls scripts/probe-local-handover.ts` | the probe becomes 186d (P25) |
| `startSession` sets `model = nested ? nested.model : (request.model ?? profile.defaultModel ?? null)`; `startChat` passes `model: null` for a Claude chat; `launch` passes `model: summary.model ?? undefined` | `src/main/sessions/manager.ts:541`, `:645`, `:2500` | B7.1: a local session's model is always the account's |
| `modelsFor`/`chatModels` give codex and copilot their own lists, else the per-account cache or `fallbackModelList`; `refreshModels` caches `run.supportedModels()` per account | `src/main/sessions/manager.ts:1099-1126`, `:1265-1273`; `src/shared/models.ts:6-38` | B7.2: a local account's list is its one model and is never refreshed from the SDK |
| Prompt suggestions: `promptSuggestions: true` and `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION` join the options after `buildSessionEnv` when the app setting is on and the session is not scheduled | `src/main/sessions/manager.ts:2496-2498` | B7.4: never for a local account (P15) |
| Built-in servers: `claunes-help` for project sessions (and the Assistant), not scheduled; `claunes-links` whenever links exist; `claunes-browser` unless Assistant or `browserMode === 'no'`; their tools in `allowedTools` | `src/main/sessions/manager.ts:2467-2487` | B6.3: the new profile switch gates help and links |
| Titles: Copilot and Codex skip the extra title call and keep the first-message title | `src/main/overview/titles.ts:168-170` | B7.3: `local` skips it too (P14) |
| Runless usage: codex :49, copilot :55, else a bare `claude` process asking usage | `src/main/usage/usageRun.ts:45-133` | B7.5: `local` returns `failed` without a process |
| Terminal shell env: codex and copilot branches, else `buildSessionEnv` plus `CLAUNES_CONFIG_DIR`; the shell init unsets every `SCRUBBED_ENV_NAMES` name and every `CLAUDE_CODE_*` name before each prompt | `src/main/terminal/shellEnv.ts:96-133`; `src/main/terminal/shellInit.ts:13-17`, `:94-115` | B7.6: the local names travel as `CLAUNES_LOCAL_*` and the init exports them back after the unset (P16) |
| Terminal Sign in throws for `providerOf(account) !== 'claude'` | `src/main/terminal/service.ts:400` | stays refused for `local` (no login) |
| Profile create defaults: `sharedItems` all six, `mcpServerNames: []`, `browserMode: 'standard'`; `applyProviderMove` resets defaults by provider, Claude as the else | `src/main/profiles/store.ts:159-180`, `:349-381`; `src/shared/contracts.ts:16` | B6.1 and B6.2 |
| Profile form defaults (`sharedItems: DEFAULT_SHARED_ITEMS`, `browserMode: 'standard'`); `resetForProviderChange` resets when `from !== to`; `hiddenProfileFields` hides telemetry, Chrome, browser for codex and copilot | `src/renderer/src/profiles/validation.ts:32`; `src/renderer/src/accounts/provider.ts:53-55`, `:92-101` | B11 |
| Add account sheet: `LabelForm`, radio group over `PROVIDER_CHOICES` (`Claude`, `Codex (ChatGPT)`, `GitHub Copilot`), hints per type; login sheet chosen by provider | `src/renderer/src/accounts/AccountSheets.tsx:16-77`, `:112-113`; `src/renderer/src/accounts/provider.ts:9-18` | B9 |
| Account screen cards: `accountCards` gives codex/copilot `login, usage, nesting, folder, profiles, delete`, else adds `always` and `extensions`; switch in `AccountScreen.tsx` | `src/renderer/src/accounts/provider.ts:23-26`; `src/renderer/src/accounts/AccountScreen.tsx:239-272` | B10.1 |
| Exact `toEqual` on `PROVIDER_CHOICES`; unknown-type tests | `tests/accountsProviderView.test.ts:60-65`; `tests/accountsProviderCopilotView.test.ts:10-15`; `tests/accountsProvider.test.ts:59`; `tests/accountsProviderCopilot.test.ts:48` | 186a and 186c update these assertions |
| Closed unions over the three providers: `sessionLinks/view.ts:27`, `manager.ts:2843` cast, `archive/index/indexer.ts:29` and `archive/copy/copier.ts:19` `layout?`, `brain/model.ts:7` `Runtime` (`runtimeOf` maps anything else to `claude`), `remote/inlineModel.ts:180-185` | the files and lines named | B8.6: `local` maps to the Claude form in every one of them |
| Archive roots skip only codex and copilot accounts | `src/main/archive/copy/roots.ts:32-33` | local transcripts are archived like Claude ones; nothing to do |
| Assistant refuses only codex and copilot accounts | `src/main/assistant/service.ts:33`, `:52`; `src/main/assistant/targets.ts:20`; `src/main/sessions/manager.ts:624` | the Assistant may run on a local account (P13) with no change |

## Behaviour

### B1. The type (186a, `src/shared/contracts.ts`, `src/shared/provider.ts`)

1. `ACCOUNT_PROVIDERS` becomes `['claude', 'codex', 'copilot', 'local']`. `SessionSummary.provider` gains `'local'`.
2. `Account.local?: LocalEndpoint` is present exactly when `provider === 'local'` (`validateAccount` throws `A local model account needs an address and a model.` when missing, and `Unknown account type.` stays for anything else).
3. `provider.ts` adds `isLocalAccount(account)`, `LOCAL_TAG = 'Local'` and `runsClaudeCode(account) = providerOf(account) === 'claude' || providerOf(account) === 'local'`.
4. A local account's `configDir` is `paths.accountConfigDir(id)` (the Claude layout), made empty and bare like a Claude one. Claunes writes nothing into it (decisions 62, 63, 69).

### B2. Storing (186a, `src/main/profiles/store.ts`)

1. `createAccount` takes `local` from `NewAccount` and stores it; `updateAccount` takes `local` changes only for `baseUrl`, `token` and `contextWindow` (P11: the model is fixed). A change that names `model` throws `The model of a local account cannot change; add a new account.`
2. Validation (`validateLocalEndpoint` in `src/main/local/endpoint.ts`, called from `validateAccount`):
   - `baseUrl`: after `normalizeBaseUrl` (trim, drop trailing `/`), `http:` or `https:`, a host, no path other than empty, no query, no hash, no user info. Else `The address must look like http://host:port.`
   - `model`: 1-200 characters, no control characters. Else `Pick a model.`
   - `token`: 1-500 characters, no control characters, default `ollama` (P6). Else `The token needs 1 to 500 characters.`
   - `contextWindow`: integer 4096-2000000, default 65536 (P22). Else `The context window must be between 4096 and 2000000 tokens.`
3. The token is stored in `profiles.json` (0600 as today) in plain text (P6). It is never logged: every `log(...)` call in `src/main/local/**` and in the B3 handlers passes the address and model only.
4. `lastLocalCheck?: LocalCheck | null` on the account holds the last result of B5 (persisted, like `lastAuthState`).

### B3. Talking to the server (186a, `src/main/local/ollamaApi.ts`, `src/main/profiles/accountsApi.ts`)

This is the only network traffic of the app's own that this slice adds (P1), and it goes only to the address the user typed or stored.

1. `fetchTags(baseUrl, token, { timeoutMs = 5000 })`: `GET <baseUrl>/api/tags` with `Authorization: Bearer <token>`, Node `fetch`, `AbortSignal.timeout(timeoutMs)` (P20). Answer `{ models: [{ name }] }` gives the names in server order.
2. `showModel(baseUrl, token, name, { timeoutMs = 5000 })`: `POST <baseUrl>/api/show` with body `{"model": name}`; reads `capabilities: string[]` (absent = `[]`). `tools` = `capabilities.includes('tools')`.
3. Results (`LocalModelsResult`, B-Interfaces):
   - HTTP 403 → `{ ok: false, reason: 'forbidden_host', message: 'The server refused this address (HTTP 403). Use the short name or the IP address, for example http://waldomacmini2:11434.' }` (the example host is the literal text, P1 hint).
   - Connection error or timeout → `{ ok: false, reason: 'unreachable', message: 'No answer from <baseUrl> within 5 seconds.' }`.
   - Any other non-2xx, or a body without a `models` array → `{ ok: false, reason: 'not_ollama', message: 'This address did not answer like an Ollama server (GET /api/tags).' }`.
   - A malformed address → `{ ok: false, reason: 'bad_address', message: 'The address must look like http://host:port.' }` without a request.
4. `accounts.localModels({ baseUrl, token })`: `fetchTags`, then `showModel` for every name, at most 4 at a time, in server order; a `showModel` that fails marks that model `tools: false`. Returns `{ ok: true, host, models }` where `host` = `new URL(baseUrl).hostname`.
5. `accounts.createLocal({ baseUrl, token, contextWindow, models })`: 1-20 names, each must be in a fresh `localModels` answer with `tools: true`, else `This server has no model called <name> with tool support.` Creates one account per name in the given order, label `labelFor(model, host, taken)` (P12): `<model> @ <host>`, cut to 40 characters (the model part is shortened from the end), then ` 2`, ` 3`, ... until it is unique (case-insensitive, like `validateAccount`). Returns the accounts. All or nothing: a failure after the first create deletes none (no hard delete); instead every account is validated first and only then all are stored with one `persist`.
6. `accounts.updateLocal(id, { baseUrl?, token?, contextWindow? })`: B2 rules; then runs B5 once and returns the account. Running sessions keep their old values until they restart (P11).

### B4. The session env (186a, `src/main/profiles/env.ts`, `src/main/local/env.ts`)

1. `SessionEnvInput.local?: LocalEndpoint`. Without it `buildSessionEnv` is byte for byte what it is today.
2. With it, after the usual names, `buildSessionEnv` adds `localEndpointEnv(local)`:
   - `ANTHROPIC_BASE_URL` = `baseUrl`
   - `ANTHROPIC_AUTH_TOKEN` = `token`
   - `ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_HAIKU_MODEL`, `ANTHROPIC_DEFAULT_SONNET_MODEL`, `ANTHROPIC_DEFAULT_OPUS_MODEL`, `ANTHROPIC_DEFAULT_FABLE_MODEL`, `ANTHROPIC_SMALL_FAST_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL` = `model`
   - `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` = `1`
   - the compact name of probe A1, set to `String(contextWindow)`, only when A1 proved one (`LOCAL_COMPACT_ENV` in `src/main/local/env.ts`: the proven name, or `null`). `ANTHROPIC_API_KEY` is never set.
3. `LOCAL_ENV_NAMES` (exported) lists exactly those names. `assertScrubbed(env, { local: true })` lets them through; `assertScrubbed(env)` without it still throws on every one of them. `buildSessionEnv` passes `{ local: true }` only when `input.local` is set.
4. Call sites that pass `local` (when the account is local): the three `sessionSetupContent` calls in `options.ts` (186b) and the terminal shell env (186b, B7.6). Not passed: the auth service (B5 does not start `claude`), account plugin commands (`accountPlugins.ts:171`: a plugin command needs no model).

### B5. Status check (186a, `src/main/local/check.ts`, `src/main/auth/service.ts`)

1. `checkLocalAccount(account, { fetch?, now? })`: one `fetchTags` with the stored address and token (no `showModel`).
2. Result, as `AccountStatus` (email, organization, subscriptionType null; `accountChanged` false; `warnings` []), plus `local`:
   - the model is in the list → `state: 'logged_in'`, `local: 'reachable'`
   - the list does not hold it → `state: 'error'`, `local: 'model_missing'`
   - `unreachable`, `forbidden_host` or `not_ollama` → `state: 'error'`, `local: 'unreachable'`
   The service stores `lastAuthState`, `lastAuthCheckedAt` and `lastLocalCheck` as it does for the others.
3. `timed` becomes `providerOf(account) === 'claude' || providerOf(account) === 'local'`: checked at start and every 15 minutes (P1, decision 18). `check` dispatches `local` to `checkLocalAccount`.
4. `login`, `loginWithCode`, `submitLoginCode` and `logout` on a local account throw `A local model account has no login.`
5. No Needs me entry and no amber count for a local account (P10): it never gets `needs_login`; B10.5 removes it from `attentionCount`.

### B6. Profiles on a local account (186b main, 186c form)

1. `Profile.claunesTools?: boolean` (P8). Absent = on. `ProfileStore.create` sets it `false` when the account is local, else leaves it absent; `applyProviderMove` sets `false` when a profile moves to a local account and deletes it when it moves away from one.
2. A new profile on a local account starts with `sharedItems: []`, `mcpServerNames: []`, `browserMode: 'no'` (P9, P3). Moving a profile to a local account resets `defaultModel` to null (decision 646) and keeps shared items, servers and browser as they are; the form shows the note of B11.3.
3. `launch` (`manager.ts:2467-2487`): when the profile has `claunesTools === false`, no `claunes-help` and no `claunes-links` server and none of their tools in `allowedTools`. A chat on a local account (no profile) gets neither (P8: a chat has no switch); the Assistant on a local account keeps both (it needs them, P13). Nested sessions, messages and schedule tools therefore exist only in sessions whose profile has the switch on.
4. The account's own MCP servers and plugins still come with every session of the account (decision 770, P18).

### B7. Sessions, chats and side processes (186b, main)

1. Model: for a local account `startSession`, `startChat`, a scheduled run and a nested child set `summary.model` to `account.local.model`, ignoring any requested or profile model. `setModel` on a local session to any other value throws `A local model account runs only <model>.`
2. Models list: `modelsFor` / `chatModels` answer a local account with `[{ value: model, displayName: model, description: 'Local model' }]`; `refreshModels` does nothing for a local account (no SDK list is cached).
3. Titles: `titles.ts` returns early for a local account (P14); the first-message title stays.
4. Prompt suggestions: never set for a local account, whatever the app setting (P15).
5. Usage: `askUsageOnce` returns `failed` for a local account without starting a process.
6. Terminal (P16): `buildShellEnv` with a local provider builds `buildSessionEnv({ ..., local })` minus the `LOCAL_ENV_NAMES` (the init would unset them), plus `CLAUNES_LOCAL_<NAME>` for each of them with the same value. `shellInit.ts` enforce functions (zsh and bash), after the unset lines: for every name in `LOCAL_ENV_NAMES`, `[[ -n "$CLAUNES_LOCAL_<NAME>" ]] && export <NAME>="$CLAUNES_LOCAL_<NAME>"`. A Claude terminal has no `CLAUNES_LOCAL_*` and runs none of it. `assertScrubbed` of the shell env runs with `{ local: true }` only for a local account.
7. Remote and other closed unions (P23): `withProvider` marks a local session `provider: 'local'`; `sessionLinks/view.ts`, the `manager.ts:2843` cast, `indexer.ts` and `copier.ts` `layout` treat `'local'` as `'claude'` (same transcript layout); `providerWord` says `Claude` for a local session.

### B8. Handover between Claude and local (186d the probe, 186e the code; revised 2026-12-17)

**186d, `scripts/probe-local-handover.ts`.** It changes no app code. Built on the pattern of `scripts/probe-account-handover.ts`: a source turn with thinking on (`budgetTokens: 2048`, `settingSources: []`, `allowedTools: ['Read']`, `permissionMode: 'dontAsk'`, `maxTurns: 6`) reads `note.txt` with a random codeword `zebra-<6 hex>`; the transcript `<id>.jsonl` and the folder `<id>/` are copied to the same slug in the other config dir (new files only); `note.txt` is removed; the other side resumes with `resume`, `forkSession: true` and a fixed `sessionId`, without tools, and is asked for the codeword. A turn that takes longer than 10 minutes is aborted and counts as an error.

1. Config dirs: `<scratch>/claude` (a real login, made by waldo) and `<scratch>/local` (no login). The env is `buildSessionEnv({ base, configDir })` for Claude and the same with `local: { baseUrl, model, token, contextWindow }` for the local side. Claude runs model `haiku`, the local side the model of `--model`.
2. Arguments: `<scratch> --server <url> --model <name> [--token ollama] [--context 65536]`, or `<scratch> --selftest [--mutate | --reject]`. The scratch folder goes through `checkScratchPath`. The live mode calls `refuseInSession()` and refuses when the path as given is not its resolved path (`/tmp` is a link to `/private/tmp`; the CLI names its keychain item after the literal config dir, `docs/SDK-FACTS.md:1019`, so a login under the other spelling is not found): `Use the resolved path, also for the login: <path>`, and when `<scratch>/claude` does not exist: `Log in first: see the header of this script.` Every refusal exits 64.
3. Three legs, each with a source turn of its own, except the third:

   | Leg | Source | Continues on |
   |---|---|---|
   | `toLocal` | Claude | local |
   | `toClaude` | local | Claude |
   | `roundTrip` | the continuation of `toLocal` (it now holds a Claude and a local turn) | Claude |

4. Result per leg: `PASS` = the continued turn has no error and its answer holds the codeword; `FAIL` = the turn ends in an error (its first 300 characters are printed, scrubbed); `UNCLEAR` = no error but the codeword is missing, or the source turn itself failed, or the source transcript of `toLocal` holds no signed thinking block, or that of `toClaude` holds no thinking block at all (signed or not: without one the leg proves nothing about foreign thinking). A Claude-side turn that ends in a login error is `UNCLEAR`, never `FAIL`, with `log in first` in its line. `roundTrip` is `UNCLEAR` when `toLocal` did not pass. Per leg it also prints `thinking blocks: <n>, signed: <n>` of the source transcript.
5. The last line is `RESULT toLocal=<r> toClaude=<r> roundTrip=<r>`. Exit 0 when all three are `PASS`, 1 when one is `FAIL`, 2 when none failed and one is `UNCLEAR`. It never prints a token, an account, an organisation or a full path outside the scratch folder: error texts and stderr lose email addresses, UUIDs and `sk-ant-` strings before they are cut to length.
6. `--selftest` needs no login and no network: HOME is `<scratch>/home`, the stub `security` is first on PATH (`makeFixture`), and both sides are local endpoints pointing at two mocks inside the probe on 127.0.0.1 (a random port). A mock answers the first main request with a `Read` call of `note.txt` and a thinking block whose `signature` is the name of that side (`claude` or `local`), and any request whose messages hold `zebra-<6 hex>` with that word. Expected: all three `PASS`, exit 0. `--mutate` skips the copy: no leg may be `PASS`, exit not 0. `--reject` makes the Claude-side mock answer every request that holds a thinking block not signed `claude` with HTTP 400 `invalid_request_error`, `Invalid signature in thinking block`, and also a history in which an assistant turn lost its thinking block: the CLI answers such a 400 by dropping the thinking blocks and trying again (observed, 2.1.349), so a mock that only refuses the first try would end in `PASS`. A live `PASS` may hold such a retry; that is a pass, because the app runs the same CLI. Three more switches check the probe itself (self-test only, mocks on 127.0.0.1 only): `--nothink` (the local mock sends no thinking block: `toClaude` is `UNCLEAR`, exit 2), `--leak` (the Claude-side mock answers 400 with a UUID, an email address and an `sk-ant-` string, none of which may be printed; `LEAK-CHECK PASS` or `FAIL` comes before `RESULT`, and it exits 3 when it finds a leak) and `--login` (the Claude-side mock answers 401: every leg that touched it is `UNCLEAR` with `log in first`, exit 2). `toClaude` and `roundTrip` are `FAIL`, exit 1.
7. The header of the script holds the exact commands of M1.

**186e, the code (only after M1 is recorded).**

8. 186e starts only when the `RESULT` line of M1 is in `docs/SDK-FACTS.md`, section `Handover between Claude and a local model (slice 186)`. `src/main/handover/targets.ts` gets `HANDOVER_DIRECTIONS`: a direction is `true` only when its leg passed. `toClaude=PASS` with `roundTrip=FAIL`, or any `UNCLEAR`: stop and report blocked; waldo decides.
9. `handoverAllowed(source, target, directions)` in `targets.ts`: `copilot` only to `copilot`; `codex` never, as source or target; `claude` to `claude` and `local` to `local` always; `claude` to `local` when `toLocal`; `local` to `claude` when `toClaude`. `handoverTargets` and `chatHandoverTargets` filter with it and take the provider of the source as their last parameter. `handoverPreview` passes `providerOf` of the source's account (an unknown account counts as `claude`, as today).
10. `continueFrom` in `manager.ts` refuses, right after `assertNotCodexTarget` and before anything is stopped or copied, a target whose direction is off: `A session cannot move between a Claude account and a local model account.`
11. The model of the continuation (`handOver`, through the `extra` argument of `newContinuation`): a local target gets `account.local.model`; a local source on a Claude account gets `profile.defaultModel`, and `null` without one or for a chat (P26); every other handover keeps `source.model`, as today.
12. The dialog (`HandoverDialog.tsx`, text from `targetWarning` in `src/renderer/src/handover/model.ts`) shows in `.ho-warning`, for the chosen target:
    - a local account: `<account label> runs a local model with a context window of <n> tokens. A long conversation may not fit. This session stays as it is.` (a chat: `This chat stays as it is.`), `<n>` with `toLocaleString('en-US')`. It replaces today's warning about usage, which is not true there (P27).
    - a Claude account, from a local source: today's warning, and as a second paragraph `The whole conversation goes to Anthropic with your first message there.` (P28)
    - every other case: today's warning, unchanged.
13. Until 186e lands, the code does the opposite of the first version of this rule: a local session is offered the Claude accounts and no local one (see the table). 186e corrects that also when a direction failed.
14. The notice of the continuation (P30, decision 2181). For a local target the usage sentence goes. Live, in `handOver` (`manager.ts`): `Continued from “<title>” on <source account label>. The whole conversation was copied (<size>, from <the account|the archive>). Your first message re-reads all of it; a long conversation may not fit in this model's context window of <n> tokens.`, `<n>` the target's `local.contextWindow` with `toLocaleString('en-US')`; without a `local` object today's text. Rebuilt when the session loads (`historyEvents` in `src/main/sessions/history.ts`, context field `local`, true for a session on a local account): `Continued from another account: the conversation above was copied here. Your first message re-reads all of it; a long conversation may not fit in this model's context window.` A Claude target keeps today's text, also from a local source.

### B9. Add account (186c, `AccountSheets.tsx`, `LocalAddForm.tsx`, `localAdd.ts`)

1. `PROVIDER_CHOICES` gets a fourth entry `{ value: 'local', text: 'Local model' }` (P2), last. Hint while selected: `Claude Code on your own server, such as Ollama on a Mac on your network. No login; nothing goes to Anthropic.`
2. With Local model selected the sheet shows, instead of the Label field: **Address** (placeholder `http://waldomacmini2:11434`, empty), **Token** (`TokenField`, prefilled `ollama`, P24), **Context window (tokens)** (prefilled `65536`, P22; hidden when `LOCAL_COMPACT_ENV` is `null`, exposed to the renderer as `api.accounts.localCompact(): Promise<boolean>`), and a button **Get models**.
3. **Get models** calls `localModels`. While waiting: `Asking the server…`. On `ok: false` the `message` shows under the address. On `ok: true` a checklist, server order, one row per model: the name; a model with `tools: false` is disabled with `No tool support: Claude Code cannot use it.` (P19). Under the list: `One account per checked model.`
4. The submit button reads `Add 1 account` / `Add N accounts`, disabled with zero checked. It calls `createLocal` and closes; there is no login sheet for a local account.
5. The inline Add account of the profile form (`ProfileForm.tsx:130-166`) lists Local model too and opens the same sheet.

### B10. The account screen and lists (186c)

1. `accountCards` for local: `['endpoint', 'nesting', 'always', 'folder', 'extensions', 'profiles', 'delete']` (no login, no usage, P18). New kind `'endpoint'` renders `LocalEndpointCard`.
2. `LocalEndpointCard`: rows Model (read-only), Address (edit), Token (`TokenField`), Context window (edit; hidden when `localCompact()` is false), a status line and **Check now**. **Save** calls `updateLocal`. Status line: reachable `Reachable · checked HH:MM`; `model_missing` `The server no longer has this model.`; `unreachable` `No answer from the server · checked HH:MM`.
3. `accountSubtitle`: `Account · one model on your own server, shared by the profiles that use it`. `folderCard`: label `Config folder`, note `Holds the transcripts claude writes. There is no login. MCP servers you add are kept beside it, in a file only you can read.`
4. Badge (`AuthBadge`): local `logged_in` a dot; local `error` the pill `unreachable` or `model missing` from `lastLocalCheck` (absent: `unreachable`).
5. `attentionCount` skips local accounts (P10).
6. `accountOptionText` and `ProviderTag`: `<label> · Local` and the muted tag `Local` next to account, profile and session rows, as for Codex (decision 645).
7. `sessionOption` never adds `(needs login)` for a local account.
8. `brain/model.ts` `runtimeOf` keeps mapping `local` to `claude` (P23). `inlineModel.ts` `inlineProvider` returns `'claude'` for `'local'` (the transcript view of a Claude session); the remote row shows the tag `Local` when `summary.provider === 'local'`.

### B11. The profile form on a local account (186c, `ProfileForm.tsx`, `validation.ts`, `provider.ts`)

1. A new checkbox **Claunes tools** under the browser switch, for every provider that runs Claude Code: hint `Nested sessions, messages between sessions and the Claunes guide. Each adds tool descriptions to every turn.` Default unchecked for a local account, checked for others.
2. Selecting a local account in a new profile sets shared items to none, MCP servers to none, browser to `no`, Claunes tools off (P9, P3, P8). `hiddenProfileFields('local')` = `['telemetryEnabled', 'chromeEnabled', 'defaultModel']`.
3. Moving a saved profile to a local account: note `Default model was reset: this account runs one local model.`

### B12. Probe A1, the context window (186a step 1, `scripts/probe-local-compact.ts`)

1. Built and run like `scripts/probe-bash-permissions.ts` (scratch `HOME`, `CLAUDE_CONFIG_DIR`, cwd; stub `security`; proxies to a closed port; the model mock on 127.0.0.1 extended with a mode whose `usage.input_tokens` grows by 6000 per turn).
2. Three runs, 12 turns each, `contextWindow` 20000: (a) `CLAUDE_CODE_AUTO_COMPACT_WINDOW=20000`, (b) `CLAUDE_CODE_MAX_CONTEXT_TOKENS=20000`, (c) neither. Observation per run: the turn at which the CLI sends a compaction request (a request whose system or last user text asks for a summary, recorded by the mock) or `none`.
3. Result into `docs/SDK-FACTS.md` under a new heading "Context window on a custom endpoint (slice 186a)". `LOCAL_COMPACT_ENV` = the name of the run that compacted before turn 12 while (c) did not; when both did, `CLAUDE_CODE_AUTO_COMPACT_WINDOW`; when neither, `null` and the field stays hidden (B9.2, B10.2). The rest of the slice does not wait on the outcome (P5).

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export const ACCOUNT_PROVIDERS = ['claude', 'codex', 'copilot', 'local'] as const
export type LocalCheck = 'reachable' | 'unreachable' | 'model_missing'
export interface LocalEndpoint {
  /** Normalized: http(s)://host[:port], no trailing slash. */
  baseUrl: string
  model: string
  /** Plain text in profiles.json (slice 186, P6). Default 'ollama'. Never logged. */
  token: string
  /** Tokens; 4096-2000000, default 65536. Used only when LOCAL_COMPACT_ENV is set. */
  contextWindow: number
}
// Account gains:  local?: LocalEndpoint; lastLocalCheck?: LocalCheck | null
// AccountStatus gains: local?: LocalCheck
// Profile and NewProfile gain: claunesTools?: boolean
// SessionSummary.provider gains 'local'
export type NewAccount = Pick<Account, 'label'> & { provider?: AccountProvider; local?: LocalEndpoint }
export interface LocalModel { name: string; tools: boolean }
export type LocalModelsResult =
  | { ok: true; host: string; models: LocalModel[] }
  | { ok: false; reason: 'bad_address' | 'forbidden_host' | 'unreachable' | 'not_ollama'; message: string }
// ClaunesApi['accounts'] gains:
//   localModels(input: { baseUrl: string; token: string }): Promise<LocalModelsResult>
//   createLocal(input: { baseUrl: string; token: string; contextWindow: number; models: string[] }): Promise<Account[]>
//   updateLocal(id: AccountId, changes: { baseUrl?: string; token?: string; contextWindow?: number }): Promise<Account>
//   localCompact(): Promise<boolean>

// src/main/local/endpoint.ts
export function normalizeBaseUrl(input: string): string            // throws ProfileError('The address must look like http://host:port.')
export function validateLocalEndpoint(local: LocalEndpoint): void
export function labelFor(model: string, host: string, taken: readonly string[]): string

// src/main/local/ollamaApi.ts
export interface OllamaDeps { fetch?: typeof fetch; timeoutMs?: number }
export function fetchTags(baseUrl: string, token: string, deps?: OllamaDeps): Promise<{ ok: true; names: string[] } | Extract<LocalModelsResult, { ok: false }>>
export function showModel(baseUrl: string, token: string, name: string, deps?: OllamaDeps): Promise<{ capabilities: string[] } | null>
export function listLocalModels(input: { baseUrl: string; token: string }, deps?: OllamaDeps): Promise<LocalModelsResult>

// src/main/local/check.ts
export function checkLocalAccount(account: Account, deps?: OllamaDeps & { now?: () => Date }): Promise<AccountStatus>

// src/main/local/env.ts
export const LOCAL_ENV_NAMES: readonly string[]
export const LOCAL_COMPACT_ENV: string | null
export function localEndpointEnv(local: LocalEndpoint): Record<string, string>

// src/main/profiles/env.ts
export interface SessionEnvInput { /* ...today's fields */ local?: LocalEndpoint }
export function assertScrubbed(env: Record<string, string>, options?: { local?: boolean }): Record<string, string>

// src/shared/provider.ts
export function isLocalAccount(account: Pick<Account, 'provider'> | null | undefined): boolean
export function runsClaudeCode(account: Pick<Account, 'provider'> | null | undefined): boolean
export const LOCAL_TAG = 'Local'

// 186e, src/main/handover/targets.ts
export interface HandoverDirections { toLocal: boolean; toClaude: boolean }
export const HANDOVER_DIRECTIONS: HandoverDirections // the result of M1
export function handoverAllowed(source: AccountProvider, target: AccountProvider, directions?: HandoverDirections): boolean // default HANDOVER_DIRECTIONS
export function handoverTargets(profiles: Profile[], accounts: Account[], sourceAccountId: AccountId | null | undefined, source?: AccountProvider, directions?: HandoverDirections): HandoverTarget[] // source defaults to 'claude'
export function chatHandoverTargets(accounts: readonly Account[], sourceAccountId: AccountId | null | undefined, source?: AccountProvider, directions?: HandoverDirections): AccountId[]

// 186e, src/renderer/src/handover/model.ts: the paragraphs of .ho-warning for the chosen target (undefined: no target chosen yet, today's text)
export function targetWarning(source: Account | undefined, target: Account | undefined, chat: boolean, today: string): string[]
```

`tests/fakes/fakeOllama.ts`: `startFakeOllama({ models: { name: string; capabilities: string[] }[]; mode?: 'ok' | 'forbidden' | 'hang' | 'garbage' })` on 127.0.0.1, random port, returns `{ url, close(), requests: string[] }` (`METHOD path` and the `Authorization` header value, for the token test).

## Decisions

Followed: 13 (per-profile defaults), 17 (login is a separate step: none here), 18 (checks at start and every 15 minutes), 38, 40, 61 (labels never hardcoded: the label is derived from the server's model name and host), 62, 63, 65, 69 (nothing written into a config dir), 80 (no secret in argv: the token travels only in the child's env, never as an argument), 95 (terminal env), 113, 626 and 645 (one Accounts list, a muted provider tag, no logos), 646 (a model resets on a move), 698, 770 (account servers always come), 1913.

Asked of waldo (Eric) in the spec session, 2026-12-16:

- P1. App network traffic: Claunes may call `GET /api/tags` and `POST /api/show`, only to the account's (or the typed) address: on Get models and as the status check at start and every 15 minutes. A new exception in CLAUDE.md's safety rules; tests and probes use only a fake on 127.0.0.1. (Recommended, accepted.)
- P2. The type is called `Local model`, tag `Local`, guide page `docs/user/local-models.md`.
- P3. A profile on a local account starts without MCP servers, shared plugins and built-in Claunes tools, each switchable per profile.
- P4. Allowed on a local account: nested sessions (also between Claude and local), schedules, Continue on another account between Claude and local (186e, after the probe of 186d), the Claunes Assistant.
- P5. The context window is in scope: probe A1 first, then the proven variable; if no variable works, that part is dropped and the rest goes on.
- P6. Token: a settable field per account, plain text in `profiles.json`, default `ollama`.
- P7. Handover between Claude and local is the last part (186e since P25) and waits for waldo's manual probe M1.
- P8. One per-profile switch `Claunes tools` (help and links together), default off on a local profile, on elsewhere (no change for existing profiles).
- P9. A new profile on a local account starts with no shared items.
- P10. An unreachable server or a missing model gives only a badge: no Needs me entry, no amber count.
- P11. Editable after creation: address, token (and the context window, P22); the model is fixed. Running sessions keep their values until they restart.
- P12. Labels are automatic, `<model> @ <host>`, with ` 2`, ` 3` on a clash; Rename as today.
- P13. The Assistant may run on a local account and keeps its tools there.
- P14. No generated titles on a local account; the first-message title stays.
- P15. Prompt suggestions are always off on a local account.
- P16. A Terminal tab of a local session gets the local env, so `claude` there talks to the same server.
- P17. The cut: 186a main (probe, type, store, env, status, network), 186b sessions in main, 186c the window plus guide and changelog, 186d handover after M1 (split by P25).
- P18. The account screen of a local account shows Plugins and MCP servers and Always allowed tools.
- P19. A model without `tools` shows in the list, disabled, with `No tool support: Claude Code cannot use it.`
- P20. Timeout for `/api/tags` and `/api/show`: 5 seconds.
- P21. Changelog line: the short one (see "User guide and changelog").
- P22. The context window is a field per account, default 65536.
- P23. A local session shows as Claude in the Agents view; a summary sent to another Mac carries `provider: 'local'` and is read as a Claude session with the tag Local.
- P24. The token field is a password field with a Show button; the token appears in no log and not in the Settings overview.

Asked of waldo on 2026-12-17, before 186d was built:

- P25 (decision 2170, amends P7 and P17). 186d is the probe script, tested on mocks; waldo runs it once with a scratch login (M1); 186e is the handover.
- P26 (decision 2171). From local to Claude the session gets the default model of the chosen profile, else the account's default, like a new session.
- P27 (decision 2172). To a local account the dialog always warns that a long conversation may not fit, and names the context window. Nothing is refused or estimated.
- P28 (decision 2173). From local to Claude the dialog says that the whole conversation goes to Anthropic.
- P30 (decision 2181). The continuation notice has a local variant (B8.14).

## Tests (Red first)

186a:
- `tests/localEndpoint.test.ts`: `normalizeBaseUrl(' http://h:11434/ ')` is `http://h:11434`; `ftp://h`, `http://h/x`, `http://u:p@h`, `http://h?q` throw the address text.
- `tests/localEndpoint.test.ts`: `labelFor('qwen3.8:27b-mlx', 'waldomacmini2', [])` is `qwen3.8:27b-mlx @ waldomacmini2`; with that label taken (other case) it is `... 2`; a 60-character model gives a 40-character label ending in ` @ waldomacmini2`.
- `tests/localOllamaApi.test.ts`: fake Ollama with two models (one with `tools`); `listLocalModels` returns both in server order with `tools` true/false and the `Authorization: Bearer ollama` header was sent.
- `tests/localOllamaApi.test.ts`: mode `forbidden` gives `reason: 'forbidden_host'` and the literal message; mode `hang` with `timeoutMs: 200` gives `unreachable`; mode `garbage` gives `not_ollama`; `bad_address` makes no request.
- `tests/localCheck.test.ts`: model present → `logged_in`/`reachable`; absent → `error`/`model_missing`; hang → `error`/`unreachable`; the status has `warnings: []`.
- `tests/localEnv.test.ts`: `buildSessionEnv({ ..., local })` holds every `LOCAL_ENV_NAMES` value (model in all seven model names, traffic `1`), no `ANTHROPIC_API_KEY`; without `local` the result equals today's snapshot.
- `tests/localEnv.test.ts`: `assertScrubbed({ ANTHROPIC_BASE_URL: 'x' })` throws; with `{ local: true }` it passes; with `{ local: true }` an `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` still throws.
- `tests/localAccountsStore.test.ts`: temp `CLAUNES_HOME`; `createAccount({ provider: 'local', local })` stores it with a `.../claude` config dir; without `local` it throws the B1.2 text; `updateAccount` with a `model` change throws the B2.1 text; `profiles.json` holds the token and the log capture does not.
- `tests/localAccountsApi.test.ts`: `createLocal` with two tool models creates two accounts with labels in order; a name without tools creates none and throws the B3.5 text.
- `tests/authServiceLocal.test.ts`: `timed` is true for local; `check` on a local account calls the fake Ollama and no `claude`; `login` and `logout` throw `A local model account has no login.`
- `tests/accountsProvider.test.ts` and `tests/accountsProviderCopilot.test.ts`: the unknown-type tests use `'other'` instead of a value that is now valid, if they used `'local'`.

186b:
- `tests/sessionsLocal.test.ts`: fake SDK; a session on a local account starts with `options.env.ANTHROPIC_BASE_URL` = the address and `options.model` = the account model, even with a profile model `claude-opus-5-5`; `setModel` to another value throws the B7.1 text.
- `tests/sessionsLocal.test.ts`: with the prompt-suggestion setting on, a local session has no `promptSuggestions` and no `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION`.
- `tests/sessionsLocal.test.ts`: a profile with `claunesTools: false` gets no `claunes-help` and no `claunes-links` server and none of their tools; a profile without the field gets both (unchanged).
- `tests/sessionsLocalModels.test.ts`: `chatModels` for a local account is exactly the one model; `refreshModels` does not cache for it.
- `tests/titlesLocal.test.ts`: a local session's first reply makes no title query.
- `tests/profilesLocalDefaults.test.ts`: `ProfileStore.create` on a local account stores `sharedItems: []`, `mcpServerNames: []`, `browserMode: 'no'`, `claunesTools: false`; a move to a Claude account deletes `claunesTools`.
- `tests/terminalLocalEnv.test.ts`: `buildShellEnv` for a local account has `CLAUNES_LOCAL_ANTHROPIC_BASE_URL` and no `ANTHROPIC_BASE_URL`; the zsh and bash init text exports `ANTHROPIC_BASE_URL` back from it after the unset line.
- `tests/sessionsLocal.test.ts`: `askUsageOnce` on a local account returns `failed` and starts no process.

186c:
- `tests/localAddModel.test.ts`: the add model disables a `tools: false` row with the literal text; the button text is `Add 2 accounts` with two checked and disabled with none.
- `tests/localAddView.test.ts`: `forbidden_host` shows its message under Address.
- `tests/accountsProviderLocalView.test.ts`: `PROVIDER_CHOICES` ends with `{ value: 'local', text: 'Local model' }`; `accountCards({ provider: 'local' })` is the B10.1 list; `accountOptionText` gives `<label> · Local`.
- `tests/settingsPillLocal.test.ts`: a local account in `error` does not count in `attentionCount`; a Claude account in `error` still does.
- `tests/localEndpointCard.test.ts`: `model_missing` shows `The server no longer has this model.`; the token input has `type="password"` until Show.
- `tests/profilesLocalForm.test.ts`: selecting a local account in a new profile clears shared items and MCP servers, browser `no`, Claunes tools off; `hiddenProfileFields('local')` is the B11.2 list.

186d: no unit test; its Red is `--selftest --mutate` and `--selftest --reject` (B8.6). **Mutation (186d):** `--mutate` must not exit 0.

186e, `tests/handoverLocal.test.ts` (the `setup()` pattern of `tests/handoverManager.test.ts`; `D` = both directions on):
- `handoverAllowed` over all 16 pairs of providers with `D`: true only for claude-claude, claude-local, local-claude, local-local and copilot-copilot; with `toLocal: false` claude-local is false, with `toClaude: false` local-claude is false, and the other pairs do not change.
- `handoverTargets(profiles, accounts, 'S', 'claude', D)` lists a profile on a reachable local account and not one on a Codex, a Copilot or an unreachable local account; `chatHandoverTargets` gives the same accounts.
- The same with source provider `local`: another local account and a Claude account are both listed.
- `handoverPreview` of a session on a local account lists a second local account (red today).
- `continueOnAccount` from local to a profile with `defaultModel: 'opus'` on Claude: the new summary has model `opus`; without a `defaultModel` it is `null`; `continueChatOnAccount` from local to Claude gives `null`.
- `continueOnAccount` from a Claude session with model `opus` to a local account: the new summary has model `account.local.model`.
- Claude to Claude keeps the model of the source.
- A direction that M1 turned off (only written when there is one): `continueOnAccount` rejects with the B8.10 text, and neither `locate` nor `copy` was called.

186e, `tests/handoverLocalView.test.ts`: `targetWarning` gives the literal text for a local target with 65536 tokens (`65,536`), for a session and for a chat; two lines for local to Claude; one line, today's text, for Claude to Claude.

186e also adapts the calls in `tests/handoverTargets.test.ts` when the signature needs it, not their expectations.

**Mutation (186e):** in `handoverPreview`, pass `'claude'` again instead of the provider of the source. The second local account test must fail.

Mutation (186a): in `assertScrubbed`, let the local allow list apply without `{ local: true }`. `tests/localEnv.test.ts` "`assertScrubbed({ ANTHROPIC_BASE_URL: 'x' })` throws" must fail.

## Smoke

Scratch only: `CLAUNES_HOME=$(mktemp -d)`, `--user-data-dir` in scratch, fake SDK, `Test-*` profiles. A fake Ollama runs on 127.0.0.1 (never the real server):

```
node scripts/fake-ollama.mjs --port 11500 --model test-tools:1b:tools --model test-plain:1b &   # 127.0.0.1 only; prints its url; stop with kill %1
CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333
```

`scripts/fake-ollama.mjs` (186a, plain Node, no dependencies) serves the same answers as `tests/fakes/fakeOllama.ts` (`/api/tags`, `/api/show`); `--model <name>[:tools]` repeats, the suffix `:tools` gives that model `capabilities: ['completion','tools']`. It binds only 127.0.0.1 and refuses any other `--host`.

1. Settings, Accounts, + Add account, type Local model: the hint shows; Address `http://127.0.0.1:11500`, Get models: the model appears; one without tools is greyed with the literal text.
2. Add 1 account: the row `test-tools:1b @ 127.0.0.1` with tag `Local` and a green dot after Check now.
3. Stop the fake Ollama, Check now: pill `unreachable`, no amber count on Settings, nothing in Needs me.
4. New profile `Test-Local` on it: shared items none, browser no, Claunes tools off. Start a session (fake SDK): the model picker shows only `test-tools:1b`.
5. Terminal tab of that session: `echo $ANTHROPIC_BASE_URL` prints the fake's address.

`scripts/read-window.mjs` reads each screen. The real server is only in M2.

## Manual steps for waldo

- M1 (after 186d lands; blocks 186e), in Terminal, not in a Claunes tab, from the repo root:

  ```
  node_modules/.bin/rolldown scripts/probe-local-handover.ts --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/local-handover.mjs
  S=$(mktemp -d /private/tmp/claunes-handover.XXXXXX) && mkdir "$S/claude"
  CLAUDE_CONFIG_DIR="$S/claude" node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude auth login --claudeai
  node out/probe/local-handover.mjs "$S" --server http://waldomacmini2:11434 --model qwen3.8:27b-mlx
  ```

  It logs in once in a scratch folder, uses a few short turns on Haiku and on the Mac mini, and ends with the `RESULT` line. waldo pastes the output; the session records it in `docs/SDK-FACTS.md` and frees 186e. `UNCLEAR`: run the last command once more. `FAIL` turns a direction off only when its text is about the conversation or its thinking blocks; about the login, a limit or the network: solve that and run again. Read a `FAIL` line before you paste it: a name in free text is not removed. Afterwards the scratch folder goes to the Trash, and in Keychain Access the item `Claude Code-credentials-<8 characters>` the script names; never the one without a suffix, that is the real login.
- M2 (after 186c lands): in the real app, add `http://waldomacmini2:11434`, Get models, add `qwen3.8:27b-mlx`, run a session with Read/Edit/Bash in a scratch folder; check the status after the Mac mini sleeps; confirm `[claude-code:unrecognized_model]` on stderr is the only noise.

## User guide and changelog

- New page `docs/user/local-models.md` (186c), sections as the other pages (What it is, How to use it, Limits, Tips): what a local model account is; adding one (address, Get models, one account per checked model, the 403 hint); the token; the context window field; that profiles start lean and how to switch Claunes tools, shared items and servers on; Limits: no login, no usage, no generated titles, no prompt suggestions, model fixed per account, the server must be reachable, a 27B model is not Claude; Tips: use the short name or IP, keep few MCP servers.
- `docs/user/accounts.md` (186c): the type sentence becomes `Claunes supports four kinds of account: **Claude**, **Codex (ChatGPT)**, **GitHub Copilot** and **Local model**. This page is about Claude accounts; the pages on Codex, GitHub Copilot and local models cover the others.`
- `docs/user/profiles.md` (186c): one bullet for the Claunes tools switch.
- `docs/user/continue-on-another-account.md` (186e), under Limits, when both directions passed: `- A session can also move between a Claude account and a local model account. On a local account a long conversation may not fit in its context window. From a local account to a Claude account the whole conversation goes to Anthropic.` With one direction off, the first sentence becomes `A session can move from a Claude account to a local model account, not back.` or `A session can move from a local model account to a Claude account, not the other way.` and the sentence about the other direction goes; with both off: `- A session cannot move between a Claude account and a local model account.`
- `docs/user/local-models.md` (186e), under Limits: `- **Continue on another account** works between local accounts.` followed by ` It also works to and from a Claude account.` when both directions passed.
- `CHANGELOG.md` `## Unreleased` (186c): `- New account type Local model: run sessions on your own Anthropic-compatible server, such as Ollama on a Mac on your network, one account per model.` (P21). 186e adds, only if both directions of M1 passed (with one direction: the same line with `from a Claude account to a local model account`, or the reverse): `- Continue on another account now also moves a session between a Claude account and a local model account.`
- `CLAUDE.md` safety rules (186a): a new exception after the third: `A fourth exception (slice 186): for a Local model account the app calls GET /api/tags and POST /api/show on the address stored on that account (or typed in Add account), with a 5 second timeout, and nothing else; tests, probes and smokes use only a fake server on 127.0.0.1.`

## Files

Owned and edited per part: see the frontmatter. Shared-file edits, one concern each: `src/shared/contracts.ts` (add-only, B-Interfaces), `src/main/ipc/accounts.ts` (the four methods), `src/shared/remoteClasses.ts` (186a: `accounts:localModels`, `accounts:createLocal`, `accounts:updateLocal`, `accounts:localCompact` in `FORWARDED`: a remote window asks the host, which calls its own stored address; `tests/remoteClassesComplete.test.ts` fails otherwise), `src/shared/ipc.ts` and `src/preload` untouched (generic bridge), `docs/SDK-FACTS.md` (186a A1 result, the M1 result before 186e), `CLAUDE.md` (186a, the exception), `docs/slices/STATUS.md` rows 186a-186e.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the smoke above passed (186c: steps 1-5; 186a and 186b: their unit tests and a fake-SDK launch); STATUS rows updated; `claunes-reviewer` returns LAND; landed per the `claunes-slice` skill. 186d needs no app smoke: its self-test is the smoke. 186e additionally needs M1 recorded; its smoke: the test copy of steps 1-4 with a second fake model, a session on the first local account, **Continue on another account**: the second local account is listed and the dialog shows the context window line.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
