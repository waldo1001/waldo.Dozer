---
slice: 81
title: Copilot usage and right panel
parts: 81a, 81b
depends: 74
owns.81a: src/main/sessions/copilot/{usage,panel}.ts, tests/copilotUsage.test.ts, tests/copilotPanel.test.ts
edits.81a: src/shared/contracts.ts, src/main/usage/usageRun.ts, src/main/sessions/singleton.ts, src/main/sessions/manager.ts, src/main/sessions/copilot/runner.ts, src/main/copilot/devFakeCopilot.ts, tests/fakes/fakeCopilotSessions.ts
owns.81b: src/renderer/src/panel/overview/CopilotOverview.tsx, tests/copilotOverviewView.test.ts
edits.81b: src/renderer/src/panel/overview/{OverviewTab.tsx,ContextView.tsx}, src/renderer/src/accounts/provider.ts, src/renderer/src/usage/usageModel.ts, src/renderer/src/overview/SessionView.tsx, tests/accountsProviderCopilotView.test.ts
---

# Slice 81: Copilot usage and right panel

`now`, released 2026-11-17 under waldo's standing instruction (decisions 857-868; P<n> is decision 856 + n), not approved yet. Depends on: 74 (all three parts: the Copilot runner, its history and the window; 74a done, 74b and 74c todo).
Decisions: 5, 80, 104, 106, 156, 390-405, 636, 656, 704-724 (the series), 728, 759, 774-788, 799-807 (the Codex counterpart), 833-844;
P1-P12 below. Owns: see the frontmatter.

Fifth spec of the GitHub Copilot series (`docs/COPILOT-ROADMAP.md`, row 5), the counterpart of slice 76 (Codex). Written under waldo's
standing instruction of 2026-11-17 ("Go autonomous until all is done. Spec and code all, at your best effort and take your recommended
options."): every choice below is the spec session's recommendation, accepted under that instruction, and listed for waldo to overrule.

## Goal

A Copilot account shows its plan usage like a Claude or Codex account: one ring and one Usage row "Premium requests" (the percent used and,
when GitHub gives a real one, the reset), on the account screen, the profile screen and in the right panel of its sessions. A Copilot
session's or chat's Overview shows Context (one bar with Copilot's own breakdown), the AI credits this session used, Connectors (the
session's MCP servers with their status and tools) and Environment (folder, branch, profile, account, plus a model line).

Out of scope, by name: the `chat` and `completions` quotas (unlimited on every plan seen), overage and paid extra usage, the plan tier line
(decision 728 keeps it out; P8), Session and Weekly rate-limit bars of the CLI's `/usage` (no RPC verified), Reconnect for a Copilot
connector (P6), Tasks for Copilot subagents (P7), a cost per turn in the chat, a quota warning card (`session.quota.takeWarnings`).

## Verified against the code (2026-11-17, origin/main d7623ca)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `askUsageOnce` asks a Codex account through `askCodexUsage` when `connectCodex` is given; a Copilot account (and a Codex account without a connector) returns `{ kind: 'failed' }` and starts nothing | `src/main/usage/usageRun.ts:40-53` | B1.3 adds a Copilot branch behind a new optional `openCopilot` dep; without it the old answer stays (the test at `tests/copilotAccountGuards.test.ts:54-62` stays green) |
| `UsageCallOutcome` has `{ kind: 'windows', windows }` (pre-parsed) and `{ kind: 'value', value }`; `{ rate_limits_available: false }` as a value means "no plan limits" | `usageRun.ts:18`; `src/main/usage/adapter.ts:24-26`; `src/main/usage/meter.ts:268-284` | B1 returns `windows`; an unlimited login returns that value, as `askCodexUsage` does (`src/main/sessions/codex/usage.ts:80`) |
| An empty `windows` list is `markFailed('empty')`: the card says `Usage could not be loaded.` | `meter.ts:282`; `src/renderer/src/usage/UsageCard.tsx:32` | a quota answer without `premium_interactions` shows that text (P4) |
| `UsageMeter.ingest(accountId, windows)` publishes figures without a call and sets `lastCallAt`; `UsageHooks.ingest?` exists | `meter.ts:286-293`; `src/main/sessions/manager.ts:111-117` | B2 feeds it from the running session |
| The meter's own session triggers (`refresh`) need a Claude run (`runStarted`); the manager skips the `turn_end` refresh for Copilot (decision 840) | `meter.ts:116-121`; `manager.ts:1708` | the in-session check is the runner's own (B2), not the meter's |
| The reset timer is skipped beyond about 24.8 days; it is only set while a run of the account is registered | `meter.ts:15`, `:332-345` | a Copilot reset gets no timer (no `runStarted` for Copilot); fetch on open and the runner's check cover it |
| `isLoggedIn` reads `lastAuthState === 'logged_in'`, which the auth monitor writes for every provider | `src/main/usage/instance.ts:16`; `src/main/auth/monitor.ts:54` | a logged-out Copilot account gets no fetch and no card (decision 394) |
| `askWithoutRun` is wired in `singleton.ts` with `connectCodex`; the Copilot opener is the module variable `copilotOpener` set by `useCopilotOpener` | `src/main/sessions/singleton.ts:40`, `:54-57`, `:162-178` | B1.4 passes `openCopilot: copilotOpener` (it throws `Copilot is not available.` when unset, as the session path at `:135-138`) |
| `CopilotAccountClient` picks `start`, `stop`, `forceStop`, `getAuthStatus`, `createSession`, `resumeSession`, `listModels`, `rpc`; `stopCopilotClient(client)` stops with a 5 s grace | `src/main/copilot/connection.ts:9`; `src/main/copilot/client.ts:9`, `:43` | B1.2 uses `start`, `rpc.account.getQuota`, `stopCopilotClient`; no new pick |
| The slice 70 check of a Copilot login allows 30 s for one short runtime (`COPILOT_CHECK_TIMEOUT_MS`) | `src/main/copilot/auth.ts:10`, `:133-157` | B1.2's limit is 30 s too (P3), not decision 401's 20 s |
| `CopilotRunnerDeps { host, account, open, folder, run, now? }`; `ensureSession` (`:325-345`) creates or resumes the SDK session and subscribes `onEvent`; `onIdle` (`:364-389`) ends a turn; `onEvent` (`:417-433`) handles `session.idle`, `session.error`, `session.title_changed`, the rest goes to `translateCopilotEvent` | `src/main/sessions/copilot/runner.ts:17-27` and the lines named | B2 and B3 add a usage callback, two event cases and two methods |
| `translateCopilotEvent` maps `assistant.usage`, `session.usage_*` and `session.mcp_*` to nothing | `src/main/sessions/copilot/translate.ts:73` (default branch); slice 74 B7 last row | B3 reads them in the runner before translation; the chat stays as it is |
| `panelContext` and `panelConnectors` return `null` / `[]` for a Copilot session; `panelReconnect`, `panelTasks`, `panelStopTask` are no-ops / empty for Codex and Copilot; `PANEL_CALL_TIMEOUT_MS = 10_000` | `manager.ts:1914-1917`, `:1931-1935`, `:1958-1977`, `:260` | B4 fills Context and Connectors only |
| `copilotRunner(live)` builds the runner with `host, account, open, folder, run, now`; `codexRunner` passes `onUsage: (windows) => this.usageHook((u) => u.ingest?.(accountId, windows))` | `manager.ts:2245-2259`; `:2140-2146` | B4.1 passes the same `onUsage` to the Copilot runner |
| The Codex panel helpers: `contextView(usage, live)` (one bar, `Used` and `Free`, `untilAutoCompact: null`), `connectorViews(data, configured)` | `src/main/sessions/codex/panel.ts:9-27`, `:74-85` | B3 mirrors them in `copilot/panel.ts` with Copilot's shapes |
| `ContextUsageView { percentage, totalTokens, maxTokens, untilAutoCompact, categories{id,name,tokens,kind}, mcpTools, memoryFiles, at, live }`; `ConnectorView { name, state, source, tools, error }`; `UsageWindow { key, label, percent, resetsAt }` | `src/shared/contracts.ts:890-913`, `:549-566` | B3 builds these; B3.4 adds one optional field (add-only) |
| The Context bar colours rows by id: `system_prompt`, `system_tools`, `messages`, `free_space` are known; any other id is neutral grey | `src/renderer/src/panel/overview/contextColors.ts:4-21` | B3.3 uses those ids, so the Copilot bar has the Claude colours |
| `ContextView` shows `Starts with the first message` for `null`, and a foot line `<n> until auto-compact` | `src/renderer/src/panel/overview/ContextView.tsx:12`, `:53` | B5.3 adds one foot line for the credits |
| `Connectors` takes `codex?: boolean`: no Reconnect, no claude.ai button, the neutral `needs-auth` hint `This server asks for a login. Claunes cannot log in to it yet.`; empty list text `No MCP servers.`; rows show `Source: <source>` and the tool names | `src/renderer/src/panel/overview/Connectors.tsx:15`, `:102`, `:127-152`; `ConnectorsModel.ts:18-19`, `:38-55` | B5.2 passes that flag for Copilot too (no new prop) |
| `OverviewTab` props `chat`, `codex`, `codexModel`, `codexEffort`, `codexMode`; Environment ends with `CodexModelLine` when `codex`; `codexModelLine` reads `Model <model or 'Codex default'> · <effort or 'default effort'> · <mode label>` | `src/renderer/src/panel/overview/OverviewTab.tsx:10-27`, `:111`, `:116`; `CodexOverview.tsx:11-17` | B5.1 mirrors it in `CopilotOverview.tsx` |
| `accountCards` of a Copilot account is `['login', 'folder', 'profiles', 'delete']`, pinned by a test | `src/renderer/src/accounts/provider.ts:23-26`; `tests/accountsProviderCopilotView.test.ts:20` | B5.4 adds `usage` after `login` and changes that line |
| `usageLabel` maps `five_hour` and `seven_day`, else `window.label`; the ring prints `window.label` inside a 44 px ring and uses `usageLabel` for its aria label and tooltip | `src/renderer/src/usage/usageModel.ts:43-47`, `:86-91`; `UsageRing.tsx:12`, `:18` | B5.5: short `Premium` in the ring, `Premium requests` in rows and tooltips |
| `SessionView` passes `codex={codex}` and the Codex fields to `OverviewTab`, and hides Tasks for a chat or Codex | `src/renderer/src/overview/SessionView.tsx:64`, `:284-298` | B5.6 passes the Copilot fields; Tasks stays hidden (74c B12.7) |
| `devFakeCopilot` sessions emit `assistant.message*`, tool events and `session.idle`; the client's `rpc.account` has `getAllUsers` and `logout` only; the test fake `fakeCopilotSessions` has `rpc: {}` on the client and no `rpc` on a session | `src/main/copilot/devFakeCopilot.ts:60-75`, `:123-221`; `tests/fakes/fakeCopilotSessions.ts:120-176` | B6 adds the quota, usage and MCP answers |

## Verified about Copilot (SDK 1.0.34, runtime 1.0.112)

Read in a packed `@github/copilot-sdk@1.0.34` (`npm pack` into a `mktemp -d` folder; paths below are under `package/dist/generated/`) and
in `docs/COPILOT-FACTS.md`. No runtime was started and no login was used.

| Fact | Source | Consequence |
|---|---|---|
| `client.rpc.account.getQuota({})` (experimental) answers `{ quotaSnapshots: { [type]: AccountQuotaSnapshot } }`; a snapshot is `{ isUnlimitedEntitlement, entitlementRequests (-1 unlimited), usedRequests, usageAllowedWithExhaustedQuota, remainingPercentage, overage, overageAllowedWithExhaustedQuota, resetDate? (ISO) }` | `rpc.d.ts:8815-8880`, `:43960`; `rpc.js:512` | B1.1 |
| Live (L-4): `premium_interactions` entitlement 20000, used 0, 100 % left, not unlimited; `chat` and `completions` unlimited; `resetDate` equalled the time of the call | `docs/COPILOT-FACTS.md` "Probe results, live mode", Quota | P2: a reset at or before "now plus 60 s" is not shown |
| Live (L-10): `usedRequests` stayed 0 after about ten model calls in the same run | same, and the raw line `L-10 premium_interactions usedRequests 0 -> 0` | the ring may lag the session; M1 checks when it moves (P5) |
| Help text: "Copilot usage is measured in AI credits, or in premium requests on the legacy billing platform"; 10^9 nano AIU = 1 AI credit | `docs/COPILOT-FACTS.md` section 7 | P1 (the label), B3.2 (the credits figure) |
| `session.usage_info` (ephemeral) data: `currentTokens`, `tokenLimit`, `messagesLength`, optional `systemTokens`, `conversationTokens`, `toolDefinitionsTokens`, `isInitial` | `session-events.d.ts:4800-4850` (`UsageInfoData` at `:4839`); probe L-6 and S-3 to S-5 saw it every turn | B3.1 |
| `session.usage_checkpoint` (durable, read back by `getEvents` after resume, probe S-6) data: `totalNanoAiu`, optional `providerModelMetrics`, `usageAccountingWatermarks`; the probe also saw `totalPremiumRequests` and more, not in the type | `session-events.d.ts:4490-4535` (`UsageCheckpointData` at `:4529`); probe S-9 field list | B3.2 reads only `totalNanoAiu` |
| `assistant.usage` (ephemeral, per model call) has `cost`, `aiCreditsStatus` (`complete`/`partial`/`unavailable`), `copilotUsage { totalNanoAiu }`; the typed data has no `quotaSnapshots` (the probe saw one at run time) | `session-events.d.ts:8302-8490`, `:8545-8548`, `:397-403`; probe L-6 field list | not used (P5): the checkpoint is the session total |
| `session.rpc.mcp.list()` answers `{ servers: McpServer[], host? }`; `McpServer { name, status, source?, url?, sourcePlugin?, displayName?, error?, ... }`; `status` is `connected`, `failed`, `needs-auth`, `pending`, `disabled`, `stopped` or `not_configured`; `source` is `user`, `workspace`, `plugin`, `builtin`, `managed` or `account`. "Cache misses may start and wait for MCP servers." | `rpc.d.ts:23821-23925`, `:45896`; `rpc.js:3654`; `session-events.d.ts:965-977`, `:1735-1749` | B3.5 |
| `session.rpc.mcp.listTools({ serverName })` answers `{ tools: [{ name, ... }] }`; it "Throws when the server is not connected" | `rpc.d.ts:22729-22760`, `:45910` | B3.5 reads tool names of connected servers only |
| `session.rpc.mcp.reload()` reloads every server of the session; `enable`/`disable` take a name; no per-server reconnect exists | `rpc.d.ts:45873-45930` | P6: no Reconnect |
| `session.rpc.quota.get/refresh/takeWarnings` and `session.usage.getMetrics` exist (experimental) and carry `planTier`, `isTbbUser`, `resetDateEpochMs`, `totalNanoAiu`, `totalPremiumRequestCost`; never called live | `rpc.d.ts:34149-34290`, `:43098-43180`, `:47330-47360`; `session-events.d.ts:4121-4145` | not used here (P5, P8); listed as unverified |
| `subagent.started { toolCallId, agentName, agentDisplayName, agentDescription, model? }`, `subagent.completed { toolCallId, totalTokens?, totalToolCalls?, durationMs? }`, `subagent.failed { toolCallId, error }`; no probe ever triggered a subagent; no call stops one subagent | `session-events.d.ts:10301-10610` | P7: no Tasks |

## Behaviour

### B1. Usage of an idle Copilot account (81a, `src/main/sessions/copilot/usage.ts`, `src/main/usage/usageRun.ts`)

1. `copilotWindows(answer, nowMs): UsageWindow[]` reads `answer.quotaSnapshots.premium_interactions` (also when `answer` is the
   `quotaSnapshots` map itself). It returns one window when that snapshot is an object with a finite number `remainingPercentage`, else `[]`:
   `key: 'copilot_premium'`, `label: 'Premium'`, `percent: Math.max(0, 100 - remainingPercentage)`, `resetsAt`: the ISO of `resetDate` when
   it parses and lies more than 60 000 ms after `nowMs` (P2), else `null`. Every other quota type is ignored (P1).
2. `isUnlimitedQuota(answer): boolean`: the `premium_interactions` snapshot has `isUnlimitedEntitlement === true` or
   `entitlementRequests === -1`.
3. `askCopilotUsage(open, account, timeoutMs = COPILOT_USAGE_TIMEOUT_MS): Promise<UsageCallOutcome>` with `COPILOT_USAGE_TIMEOUT_MS = 30_000`
   (P3): `client = open(account)`; `await client.start()`; `answer = await client.rpc.account.getQuota({})`; unlimited ->
   `{ kind: 'value', value: { rate_limits_available: false } }` (the card then says `This login has no plan limits.`); else
   `{ kind: 'windows', windows: copilotWindows(answer, Date.now()) }`. The whole ask races a `timeoutMs` timer: `{ kind: 'timeout' }`.
   Any error is `{ kind: 'failed' }` (logged at `debug` with the account id and the error message, never the answer). `finally`:
   `stopCopilotClient(client)` when `open` returned a client; the timer is cleared. Never throws.
4. `UsageRunDeps` gains `openCopilot?: (account: Account) => CopilotAccountClient`. In `askUsageOnce`, before the refusal: an account that is
   not deleted, `isCopilotAccount`, and `deps.openCopilot` given -> `askCopilotUsage(deps.openCopilot, account, deps.timeoutMs ??
   COPILOT_USAGE_TIMEOUT_MS)`, logged as the Codex branch logs (`runless usage ask`, outcome kind, ms). Without `openCopilot` the Copilot
   account stays `{ kind: 'failed' }` and nothing starts. `singleton.ts` passes `openCopilot: (account) => { if (!copilotOpener) throw new
   Error('Copilot is not available.'); return copilotOpener(account) }` in the `askWithoutRun` deps, beside `connectCodex`.
5. When it runs (P4, decisions 391, 393, 399): the account screen and the profile screen open (`fetch('open')`, skipped when figures are
   younger than 60 s), `Refresh`, and nothing else for an idle account. No timer.

### B2. Usage while a Copilot session runs (81a, `copilot/runner.ts`)

1. `CopilotRunnerDeps` gains `onUsage?: (windows: UsageWindow[]) => void`. The manager passes
   `(windows) => this.usageHook((u) => u.ingest?.(accountId, windows))`, as for Codex (decision 800).
2. `checkQuota()` (private): does nothing without `deps.onUsage` or without a client, or when the last check of this runner started less than
   `COPILOT_QUOTA_MIN_INTERVAL_MS = 60_000` ms ago (by `deps.now`). Otherwise it records the time and, without awaiting it in the turn path,
   calls `client.rpc.account.getQuota({})` capped at 20 000 ms; a non-empty `copilotWindows(answer, now)` goes to `deps.onUsage`; an
   unlimited answer, an empty list, an error or the cap do nothing (logged at `debug`). It never touches the turn, the chat or the status.
3. It runs once right after `ensureSession` has a new SDK session (the session's own client, no extra process: decision 400) and once at
   every `session.idle` that ends a turn (with or without errors; not the aborted idle of a Stop).

### B3. The panel data of a Copilot session (81a, `src/main/sessions/copilot/panel.ts`, `copilot/runner.ts`)

1. `usageInfoOf(data, at): CopilotContextInfo | null`: `null` unless `currentTokens` and `tokenLimit` are finite numbers and `tokenLimit > 0`;
   else `{ current, limit, system, conversation, tools, at }` with the three optional counts as numbers or `null`.
2. `creditsOf(data): number | null`: `totalNanoAiu / 1_000_000_000` when `totalNanoAiu` is a finite number `>= 0`, else `null`.
3. `copilotContextView(info, credits, live): ContextUsageView | null` (P9): `null` when `info` is `null`. Else `totalTokens = current`,
   `maxTokens = limit`, `percentage = Math.min(100, Math.round(100 * current / limit))`, `untilAutoCompact: null`, `mcpTools: []`,
   `memoryFiles: []`, `at: info.at`, `live`, and categories in this order, each only when its tokens are `> 0`:
   `{ id: 'system_prompt', name: 'System', tokens: system, kind: 'used' }`, `{ id: 'system_tools', name: 'Tools', tokens: tools, kind: 'used' }`,
   `{ id: 'messages', name: 'Conversation', tokens: conversation, kind: 'used' }`, `{ id: 'other', name: 'Other', tokens: current - (system +
   tools + conversation, nulls as 0), kind: 'used' }`, `{ id: 'free_space', name: 'Free', tokens: limit - current, kind: 'free' }`. When all
   three counts are `null`, the `used` rows are one `{ id: 'used', name: 'Used', tokens: current, kind: 'used' }` instead. `aiCreditsUsed:
   credits` when `credits !== null` (the field is left out otherwise).
4. `src/shared/contracts.ts` (add-only): `ContextUsageView.aiCreditsUsed?: number` with the comment "Slice 81: the AI credits a Copilot
   session used so far (`session.usage_checkpoint.totalNanoAiu`); absent for Claude and Codex."
5. `copilotConnectorViews(list): ConnectorView[]` (P10) from the `mcp.list` answer (`{ servers }`; anything else is `[]`), one row per server
   with a string `name`, in the order given: `state` from `status`: `connected` -> `connected`, `failed` -> `failed`, `needs-auth` ->
   `needs-auth`, `pending` -> `pending`, `disabled` -> `disabled`, `stopped` -> `not_started`, `not_configured` -> the row is left out, anything
   else -> `pending`; `source` from `source`: `builtin` -> `Copilot built-in`, `account` -> `GitHub account`, `workspace` -> `project folder`,
   `plugin` -> `plugin`, `managed` -> `managed`, `user` -> `Copilot settings`, absent or other -> `null`; `tools: []`; `error`: `error` when a
   non-empty string, else `null`. `withTools(rows, names: Map<string, string[]>)` puts the tool names of each server in its row.
6. The runner keeps, from its `onEvent` (before `translateCopilotEvent`, which drops these types): `session.usage_info` -> `info =
   usageInfoOf(data, event.timestamp ?? now().toISOString())` when not `null`; `session.usage_checkpoint` -> `credits = creditsOf(data)` when
   not `null`. Both survive `close()`, a Stop and the end of the runtime (the last value stays, shown as not live).
7. When 74b's `openHistory` reads the session's events with `getEvents()`, the last `session.usage_checkpoint` among them sets `credits` the
   same way (one loop over the raw events before they are translated). `session.usage_info` is ephemeral and never in that list (P9).
8. `runner.context(): ContextUsageView | null` = `copilotContextView(info, credits, session !== null)`.
9. `runner.connectors(): Promise<ConnectorView[]>`: `[]` while there is no SDK session (before the first message, or after the runtime
   ended). Else `session.rpc.mcp.list()` capped at `PANEL_CALL_TIMEOUT_MS` (10 s); a rejection or the cap throws `The MCP servers could not
   be read right now.` (the Claude text). Then, for every `connected` row, `session.rpc.mcp.listTools({ serverName: name })` in parallel, all
   inside one more 10 s cap; a server whose call fails or misses the cap keeps `tools: []`. Returns `withTools(rows, names)`.

### B4. The manager (81a, `manager.ts`)

1. `copilotRunner(live)` passes `onUsage` (B2.1) with the session's account id.
2. `panelContext(id)` of a Copilot session returns `live.copilot?.context() ?? null`.
3. `panelConnectors(id)` of a Copilot session returns `live.copilot ? live.copilot.connectors() : []`.
4. `panelReconnect`, `panelTasks`, `panelStopTask` stay as they are for Copilot (no-op, `[]`, no-op) (P6, P7).

### B5. The window (81b)

1. `src/renderer/src/panel/overview/CopilotOverview.tsx`:
   - `copilotModelLine(model, effort, mode): string` = `Model ${model ?? 'Copilot default'} · ${effort ?? 'default effort'} · ${label}`, with
     `label` = the `label` of the entry of `COPILOT_MODE_OPTIONS` (`src/renderer/src/chat/copilot/copilotModes.ts`, slice 74c B12.2) whose
     `value` is `mode ?? 'ask'`, else the mode itself. Example: `Model claude-sonnet-5.5 · high · Accept edits`.
   - `CopilotModelLine({ model, effort, mode })` renders `<p className="po-model-line">{copilotModelLine(...)}</p>`.
   - `creditsLine(credits: number): string` = `AI credits used in this session: ${n}` with `n` = `0` when `credits === 0`, `under 0.01` when
     `credits < 0.01`, else `credits.toFixed(2)`.
2. `OverviewTab.tsx`: props `copilot?: boolean`, `copilotModel?: string | null`, `copilotEffort?: string | null`, `copilotMode?: CopilotMode |
   null`. For a Copilot session the Environment block (not drawn for a chat, as now) ends with `CopilotModelLine`; `Connectors` gets
   `codex={codex || copilot}` (no Reconnect, no claude.ai button, the neutral login hint). The muted line `Context and connectors for Copilot
   sessions come with a later update.` that slice 74c added (74 B12.5) is removed with its condition. A Copilot chat shows Context and
   Connectors, as a Codex chat does.
3. `ContextView.tsx`: under the `until auto-compact` foot line, `{typeof view.aiCreditsUsed === 'number' && <div className="ctx-foot">{creditsLine(view.aiCreditsUsed)}</div>}`.
4. `provider.ts`: `accountCards` of a Copilot account is `['login', 'usage', 'folder', 'profiles', 'delete']` (decision 656's rule for Codex,
   "only what works", now met for Copilot). The profile screen already shows `UsageCard` for any account, so a Copilot profile gets it too.
5. `usageModel.ts`: `usageLabel` returns `Premium requests` for `key === 'copilot_premium'` (rows, ring tooltip, aria label, the panel dot);
   the ring itself keeps `window.label` (`Premium`, fits the 44 px ring) (P1).
6. `SessionView.tsx`: `const copilot = isCopilotAccount(account)` (if 74c has not already named it); `OverviewTab` gets `copilot={copilot}`,
   `copilotModel={summary.model}`, `copilotEffort={summary.effort ?? null}`, `copilotMode={summary.copilotMode ?? null}`. Tasks stays hidden for
   Copilot (74c B12.7). The right panel's Usage section and ring need no change: they show the account's figures whatever the provider.

### B6. Fakes (81a)

1. `tests/fakes/fakeCopilotSessions.ts`: `FakeSessionOptions` gains `quota?: unknown` (the `getQuota` answer; an `Error` value makes it
   reject) and `mcp?: { list?: unknown; tools?: Record<string, string[]>; fail?: boolean }`. The client gets `rpc.account.getQuota` (records
   `getQuota` in `clientCalls`); each session gets `rpc.mcp.list` (rejects when `fail`) and `rpc.mcp.listTools({ serverName })` (rejects for a
   name not in `tools`). `emit` already lets a test send `session.usage_info` and `session.usage_checkpoint`.
2. `src/main/copilot/devFakeCopilot.ts` (`CLAUNES_FAKE_COPILOT=1`): the client's `rpc.account.getQuota` answers, for a logged-in account,
   `{ quotaSnapshots: { premium_interactions: { isUnlimitedEntitlement: false, entitlementRequests: 300, usedRequests: 9, usageAllowedWithExhaustedQuota: false, remainingPercentage: 97, overage: 0, overageAllowedWithExhaustedQuota: false, resetDate: <the first day of the next month, 00:00 UTC, ISO> }, chat: { isUnlimitedEntitlement: true, entitlementRequests: -1, usedRequests: 0, usageAllowedWithExhaustedQuota: true, remainingPercentage: 100, overage: 0, overageAllowedWithExhaustedQuota: false } } }`,
   and rejects with `Not signed in to Copilot.` otherwise. Each fake turn emits, before its `session.idle`, for its turn number `n` (1 for the session's first turn)
   `session.usage_info { currentTokens: 10000 + 2000 * n, tokenLimit: 128000, systemTokens: 4000, toolDefinitionsTokens: 3000,
   conversationTokens: 3000 + 2000 * n, messagesLength: 2 * n }` and `session.usage_checkpoint { totalNanoAiu: 1_250_000_000 * n }` (turn 1:
   12000 tokens, 1.25 credits). A session's
   `rpc.mcp.list` answers `{ servers: [{ name: 'github', status: 'connected', source: 'builtin' }, { name: 'fake-broken', status: 'failed', source: 'user', error: 'fake failure' }] }`
   and `rpc.mcp.listTools({ serverName: 'github' })` answers `{ tools: [{ name: 'get_me' }, { name: 'search_code' }] }` (rejects for other names).

## Interfaces

```ts
// src/shared/contracts.ts (add only): ContextUsageView gains
  /** Slice 81: the AI credits a Copilot session used so far (`session.usage_checkpoint.totalNanoAiu`); absent for Claude and Codex. */
  aiCreditsUsed?: number

// src/main/sessions/copilot/usage.ts
export const COPILOT_USAGE_TIMEOUT_MS = 30_000
export const COPILOT_QUOTA_MIN_INTERVAL_MS = 60_000
export const COPILOT_PREMIUM_KEY = 'copilot_premium'
export function copilotWindows(answer: unknown, nowMs: number): UsageWindow[]
export function isUnlimitedQuota(answer: unknown): boolean
export function askCopilotUsage(open: (account: Account) => CopilotAccountClient, account: Account, timeoutMs?: number): Promise<UsageCallOutcome>

// src/main/sessions/copilot/panel.ts
export interface CopilotContextInfo { current: number; limit: number; system: number | null; conversation: number | null; tools: number | null; at: string }
export function usageInfoOf(data: unknown, at: string): CopilotContextInfo | null
export function creditsOf(data: unknown): number | null
export function copilotContextView(info: CopilotContextInfo | null, credits: number | null, live: boolean): ContextUsageView | null
export function copilotConnectorViews(list: unknown): ConnectorView[]
export function withTools(rows: ConnectorView[], names: Map<string, string[]>): ConnectorView[]

// src/main/sessions/copilot/runner.ts
// CopilotRunnerDeps gains: onUsage?: (windows: UsageWindow[]) => void
// CopilotRunner gains:     context(): ContextUsageView | null; connectors(): Promise<ConnectorView[]>

// src/main/usage/usageRun.ts: UsageRunDeps gains
  openCopilot?: (account: Account) => CopilotAccountClient

// src/renderer/src/panel/overview/CopilotOverview.tsx
export function copilotModelLine(model: string | null | undefined, effort: string | null | undefined, mode: CopilotMode | null | undefined): string
export function CopilotModelLine(props: { model: string | null | undefined; effort: string | null | undefined; mode: CopilotMode | null | undefined }): React.JSX.Element
export function creditsLine(credits: number): string
```

## Decisions

Already numbered and followed: 5 (one runtime per session), 80 (no secret on a command line: nothing new is passed), 104 and 106 (the meter,
60 s rule, no poll), 156 (usage in the right panel), 390-405 (usage on the account and profile screens; 401 narrowed by P3), 636 and
799-807 (the Codex counterpart, mirrored), 656 (only working cards), 704-724 (the series; 713 and 714 unchanged), 728 (no plan line), 759
(spend belongs to this spec), 774-788 and 833-844 (the Copilot runner).

Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17:

| P | Choice | Answer |
|---|---|---|
| P1 | What the meter shows for Copilot | One window from `account.getQuota`'s `premium_interactions`: the percent used (`100 - remainingPercentage`), ring label `Premium`, row and tooltip label `Premium requests`. `chat` and `completions` are not shown (unlimited on every plan seen). The unit behind the percent (premium requests or AI credits) is not shown; only the percent is. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P2 | The reset date | Shown only when `resetDate` lies more than 60 s in the future; the probe saw the call's own time there, so a near or past date is dropped instead of showing `Resetting…`. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P3 | The idle account's check | One short Copilot runtime per ask (`start`, `account.getQuota`, stop), 30 s in total like slice 70's login check (narrows decision 401's 20 s for Copilot: the runtime starts slower than `claude`). Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P4 | When it is checked | As Codex and decisions 393 and 399: on opening the account or profile screen (skipped within 60 s of the last figures), on Refresh, and in a running session (P5). No timer. A quota answer without `premium_interactions` shows `Usage could not be loaded.`; an unlimited one `This login has no plan limits.` Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P5 | Usage during a session | The session's own client asks `account.getQuota` when the session starts and after each turn, at most once a minute per session, and feeds the meter (`ingest`). No extra process. `session.quota.*` and `assistant.usage` are not used until a probe shows they move within a run. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P6 | Reconnect | Not offered for Copilot: the SDK has only `mcp.reload` (every server) and `enable`/`disable`, none verified live. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P7 | Tasks for Copilot subagents | Not in this slice: no probe ever saw a `subagent.*` event and there is no call to stop one subagent; Tasks stays hidden, as decision 636 chose for Codex. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P8 | The plan tier line (decision 728) | Not shown: `account.getQuota` carries no tier; `session.quota.get` does, but only inside a session and never called live. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P9 | Context bar and spend | One bar from the last `session.usage_info` with Copilot's breakdown (System, Tools, Conversation, Other, Free), no auto-compact figure; under it `AI credits used in this session: <n>` from the last `session.usage_checkpoint` (nano AIU / 10^9). Before the first report of a run (also after reopening: `usage_info` is not stored) the section says `Starts with the first message`. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P10 | Connector rows | From `session.mcp.list` with the state mapping of B3.5, Copilot's source in words (`Copilot built-in`, `GitHub account`, `project folder`, ...), tool names from `mcp.listTools` for connected servers only; before the first message no rows (`No MCP servers.`), because no Copilot session exists yet to ask. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P11 | Environment | The Claude block plus one line `Model <model or 'Copilot default'> · <effort or 'default effort'> · <Copilot mode label>`, as decision 806 for Codex. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P12 | Parts | Two, in order: 81a main process (usage, runner, manager, fakes), 81b the window. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |

## Tests (Red first)

All on fakes and temp folders: `tests/fakes/fakeCopilotSessions.ts`, no runtime, no login, no network.

81a:

- `tests/copilotUsage.test.ts`: `copilotWindows` of the L-4 shape with `remainingPercentage: 97` and a `resetDate` ten days after `nowMs` gives `[{ key: 'copilot_premium', label: 'Premium', percent: 3, resetsAt: <that ISO> }]`.
- `tests/copilotUsage.test.ts`: `copilotWindows` with `resetDate` equal to `nowMs`, and with `resetDate` 30 s after it, gives `resetsAt: null`; with `remainingPercentage: 0` and `overage: 12` gives `percent: 100`.
- `tests/copilotUsage.test.ts`: `copilotWindows` of `{ quotaSnapshots: { chat: {...} } }`, of `{}` and of `null` gives `[]`; a bare `quotaSnapshots` map is read too.
- `tests/copilotUsage.test.ts`: `isUnlimitedQuota` is true for `isUnlimitedEntitlement: true` and for `entitlementRequests: -1`, false for the L-4 shape.
- `tests/copilotUsage.test.ts` (fake client): `askCopilotUsage` starts the client, calls `getQuota({})` once, stops the client, and returns `{ kind: 'windows' }`; an unlimited answer returns `{ kind: 'value', value: { rate_limits_available: false } }`; a rejecting `getQuota` returns `failed` and still stops the client; a `start` that never resolves with `timeoutMs: 20` returns `timeout`.
- `tests/copilotUsage.test.ts`: `askUsageOnce` with `openCopilot` on a Copilot account returns the `windows` outcome and starts no `claude` (the fake SDK has no run); without `openCopilot` it returns `failed` (unchanged).
- `tests/copilotUsage.test.ts` (runner, fake sessions with `quota`): the first send calls `getQuota` once and `onUsage` with the window; a second turn within 60 s (injected `now`) calls nothing; a turn 61 s later calls it again; a rejecting `getQuota` never calls `onUsage` and the turn still ends with `turn_result` success.
- `tests/copilotPanel.test.ts`: `copilotContextView` of `{ current: 12000, limit: 128000, system: 4000, tools: 3000, conversation: 5000 }` with credits `1.25` gives percentage 9, rows `system_prompt` 4000, `system_tools` 3000, `messages` 5000, `free_space` 116000 (no `other`), `aiCreditsUsed: 1.25`; with `conversation: 4000` it adds `other` 1000; with all three null one `used` row; `null` info gives `null`.
- `tests/copilotPanel.test.ts`: `creditsOf({ totalNanoAiu: 2_500_000_000 })` is 2.5; `creditsOf({})` is null; `usageInfoOf({ currentTokens: 5, tokenLimit: 0 }, at)` is null.
- `tests/copilotPanel.test.ts`: `copilotConnectorViews` maps each of the seven statuses (the `not_configured` row is gone, `stopped` is `not_started`), the six sources to their words, `error: ''` to null; `withTools` fills only the named rows.
- `tests/copilotPanel.test.ts` (manager harness with the fake sessions): a Copilot session's `panelContext` is null and `panelConnectors` is `[]` before the first message; after a turn whose session emitted `session.usage_info` and `session.usage_checkpoint { totalNanoAiu: 1_250_000_000 }`, `panelContext` has `live: true` and `aiCreditsUsed: 1.25`; after `markDone` closed the runner it is kept with `live: false`.
- `tests/copilotPanel.test.ts` (manager harness): `panelConnectors` after the first turn lists `github` connected with tools `['get_me', 'search_code']` and source `Copilot built-in`, and `fake-broken` failed with its error; with `mcp.fail` it rejects with `The MCP servers could not be read right now.`; `panelReconnect` resolves and calls no `mcp` method.

81b:

- `tests/copilotOverviewView.test.ts`: `copilotModelLine('claude-sonnet-5.5', 'high', 'acceptEdits')` is `Model claude-sonnet-5.5 · high · Accept edits`; `copilotModelLine(null, null, null)` is `Model Copilot default · default effort · Ask before changes`.
- `tests/copilotOverviewView.test.ts`: `creditsLine(0)` is `AI credits used in this session: 0`, `creditsLine(0.004)` ends `under 0.01`, `creditsLine(1.256)` ends `1.26`.
- `tests/copilotOverviewView.test.ts`: `ContextView` rendered with a view that has `aiCreditsUsed: 1.25` contains `AI credits used in this session: 1.25`; without the field it contains no `AI credits`.
- `tests/copilotOverviewView.test.ts`: `OverviewTab` rendered for a Copilot session (`copilot`, model, effort, mode) contains the model line and not `Context and connectors for Copilot sessions come with a later update.`; `canReconnect` of a failed row with the flag the tab passes is false.
- `tests/copilotOverviewView.test.ts`: `usageLabel({ key: 'copilot_premium', label: 'Premium', percent: 3, resetsAt: null })` is `Premium requests`; `ringTitle` of it starts `Premium requests: 3%`.
- `tests/accountsProviderCopilotView.test.ts`: `accountCards(copilot)` is `['login', 'usage', 'folder', 'profiles', 'delete']` (the line at `:20` changes).

**Mutation (81a):** in `copilotWindows`, use `remainingPercentage` itself as `percent`. The first `copilotUsage` test (`percent: 3`) must fail.
**Mutation (81b):** in `usageLabel`, drop the `copilot_premium` branch. The `usageLabel` test in `copilotOverviewView` must fail.

## Smoke

`scripts/smoke.sh` on the part's ports, `CLAUNES_HOME` and `--user-data-dir` in a scratch folder, `CLAUNES_TEST_COPY=1`,
`CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 CLAUNES_FAKE_CODEX=1 CLAUNES_FAKE_COPILOT=1 SMOKE_KEEP=1` on the launch command itself; a
`Test-Copilot` account logged in through the fake, a `Test-Copilot-Profile` on it and a scratch space. No Copilot runtime, browser, real
home, `~/.copilot`, `~/.config/gh`, keychain, `/Applications` or running app.

- 81a (bridge, `scripts/eval-window.mjs`): `usage.fetch(<Test-Copilot id>, 'refresh')`, then `usage.status` gives `figures` with one window
  `copilot_premium`, `percent` 3 and a reset at the first of next month; start a session with the profile, send `hello`, then
  `panel.context(<id>)` has `aiCreditsUsed` 1.25 and three `used` rows, and `panel.connectors(<id>)` lists `github` (connected, two tools,
  `Copilot built-in`) and `fake-broken` (failed, `fake failure`).
- 81b (window): the `Test-Copilot` account screen shows the Usage card with `Premium requests` and `3%`; the session's right panel shows the
  ring `Premium`; its Overview shows Environment with `Model Copilot default · default effort · Ask before changes`, Context with the bar and
  `AI credits used in this session: 1.25`, Connectors with `github` and `fake-broken` and no Reconnect button; a Copilot chat shows Context
  and Connectors.

### Manual steps for waldo

- **M1 (after 81b landed, a new copy from `scripts/build-app-copy.sh`, waldo's real Copilot account):**
  1. Open the Copilot account's screen: the Usage card shows one row `Premium requests` with a percent. Write down the percent and whether a
     reset line shows; compare with GitHub's own Copilot usage page in the browser (github.com, Settings, Copilot / Billing). Say which unit
     GitHub shows there (premium requests or AI credits) and whether its percent matches.
  2. Start a Copilot session in a small test space and run three turns on a premium model. Check the Overview: Context bar with System,
     Tools, Conversation and Free; the line `AI credits used in this session: <n>` growing per turn; Connectors with the built-in GitHub
     server (its name, state, source and tools as shown); the Environment model line.
  3. After the turns, press Refresh on the account screen: did the percent move? Repeat Refresh after about an hour and the next day, and
     report when (if ever) it moved after the turns (L-10 saw no change within one run). This decides whether a later spec needs
     `session.quota.*` or `assistant.usage` as the in-session source.
  4. Quit and reopen the app, open the session: Context says `Starts with the first message`; after one more turn, is the credits figure the
     total of all turns (continued) or only the new turn (restarted)?
  5. Report what you saw; it goes into `docs/COPILOT-FACTS.md`.

## Files

- 81a owns `src/main/sessions/copilot/{usage,panel}.ts`, `tests/copilotUsage.test.ts`, `tests/copilotPanel.test.ts`; edits
  `src/shared/contracts.ts` (one optional field, B3.4), `src/main/usage/usageRun.ts` (the `openCopilot` dep and branch, B1.4),
  `src/main/sessions/singleton.ts` (the `openCopilot` of the `askWithoutRun` deps), `src/main/sessions/manager.ts` (B4 only:
  `copilotRunner`, `panelContext`, `panelConnectors`), `src/main/sessions/copilot/runner.ts` (B2, B3.6-B3.9), `src/main/copilot/devFakeCopilot.ts`
  (B6.2), `tests/fakes/fakeCopilotSessions.ts` (B6.1).
- 81b owns `src/renderer/src/panel/overview/CopilotOverview.tsx`, `tests/copilotOverviewView.test.ts`; edits `OverviewTab.tsx` (B5.2),
  `ContextView.tsx` (one line, B5.3), `accounts/provider.ts` (one line, B5.4), `usage/usageModel.ts` (one branch, B5.5),
  `overview/SessionView.tsx` (the four props, B5.6), `tests/accountsProviderCopilotView.test.ts` (the line at `:20`).
- Shared one-line files: `docs/slices/STATUS.md` (own rows), `README.md` (one line in the GitHub Copilot section per part),
  `docs/slices/README.md`, `docs/COPILOT-FACTS.md` (81a: one line that the reset-date rule P2 and the session total come from L-4 and the
  types; M1's results after waldo's run).

## Done when

Each part: Red, Green, its mutation, smoke, `npm test`, `npm run typecheck`, `npm run build`, `README.md` line, `STATUS.md` row `review`,
`claunes-reviewer` LAND, landed. 81b's report lists M1.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer (his standing instruction of 2026-11-17), or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs Copilot behaviour that `docs/COPILOT-FACTS.md` or the SDK types do not record: `mcp.list`, `mcp.listTools` and the quota's meaning over time are typed but not seen live, so the code reads them defensively (unknown shapes give no rows or `failed`) and M1 checks them.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, `~/.codex`, `~/.copilot`, `~/.config/gh`, the keychain, a real account, `/Applications` or the running app.
