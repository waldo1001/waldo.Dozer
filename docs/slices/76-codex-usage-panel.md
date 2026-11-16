---
slice: 76
title: Codex usage and right panel
parts: 76a, 76b
depends: 75
owns.76a: src/main/sessions/codex/{usage,panel}.ts, tests/codexUsage.test.ts, tests/codexPanel.test.ts
edits.76a: src/main/usage/{usageRun,meter}.ts, src/main/sessions/codex/runner.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/codex/devFakeCodex.ts, tests/fakes/fakeCodexThreads.ts, tests/codexTranslate.test.ts
owns.76b: src/renderer/src/panel/overview/CodexOverview.tsx, tests/codexOverviewView.test.ts
edits.76b: src/renderer/src/panel/overview/{OverviewTab.tsx,ConnectorsModel.ts}, src/renderer/src/accounts/provider.ts, src/renderer/src/usage/usageModel.ts, tests/accountsProviderView.test.ts, src/renderer/src/panel/overview/Connectors.tsx, src/renderer/src/chat/codex/codex.css, src/renderer/src/overview/SessionView.tsx
---

# Slice 76: Codex usage and right panel

`now`, released 2026-11-16. Depends on: 75 (shares the Codex runner and manager files; runs after it). Decisions: 104, 106, 391, 627, 636,
656, 695; P1-P9 below = 799-807. Owns: see the frontmatter.

Sixth spec of the Codex series (`docs/CODEX-ROADMAP.md`, row 6). waldo, 2026-11-16: the spec session takes its recommendation for every
choice of specs 5 to 8, accepted in advance; each is listed below for him to overrule later.

## Goal

A Codex account shows its usage like a Claude account (Go: one monthly window), and a Codex session's right panel shows Context (one
bar), Connectors (its MCP servers) and Environment. Out of scope: credits and paid extra usage (shown only as a line when Codex reports
them), Reconnect for a Codex connector, Tasks (decision 636), Copilot.

## Verified against the code (2026-11-16, commit 0a5ba0b)

| Fact | Where | Consequence |
|---|---|---|
| `askUsageOnce` refuses Codex and Copilot accounts (`{ kind: 'failed' }`) | `src/main/usage/usageRun.ts:33-40` | B1 adds a Codex branch |
| The meter parses every outcome with the Claude `parseUsage` (`rate_limits.five_hour` / `seven_day`); `type Run = Pick<SdkQueryHandle, 'usage'>` | `src/main/usage/meter.ts:34`, `:229-283`; `src/main/usage/adapter.ts:24-48` | B1: a pre-parsed outcome `{ kind: 'windows', windows }` |
| The reset timer is skipped beyond `MAX_TIMER_MS` (about 24.8 days): `if (wait > MAX_TIMER_MS) return` | `meter.ts:15`, `:320` | a fresh 30-day window gets no reset refresh until it is closer; fetch on open covers it (P4) |
| `UsageWindow { key; label; percent; resetsAt }`, `AccountUsage`, `AccountUsageStatus`; `usageLabel(w)` maps `five_hour`/`seven_day`, else `w.label` | `src/shared/contracts.ts:533-558`; `src/renderer/src/usage/usageModel.ts:43-47` | B1 gives Codex windows their own label |
| The account screen has no Usage card for Codex (`accountCards`), the profile screen shows `UsageCard` for any account | `src/renderer/src/accounts/provider.ts:20-24`; `src/renderer/src/profiles/ProfileScreen.tsx:255` | B4.1 adds `usage` for Codex; the profile screen then works too |
| The runner keeps only `rateLimitResetsAt` from `account/rateLimits/updated`; `thread/tokenUsage/updated` is dropped | `src/main/sessions/codex/runner.ts:144`, `:587-592`, `:646-647`; `translate.ts:185-186` | B2 keeps both |
| `panelContext`/`panelConnectors`/`panelReconnect`/`panelTasks`/`panelStopTask` return empty for Codex | `src/main/sessions/manager.ts:1695-1755` | B3 fills Context and Connectors |
| `ContextUsageView { percentage, totalTokens, maxTokens, untilAutoCompact, categories, mcpTools, memoryFiles, at, live }`; `ConnectorView { name, state, source, tools, error }` | `contracts.ts:864-887` | B3 builds these |
| The Overview shows only `CODEX_OVERVIEW_NOTE` for Codex; the Claude Environment block (Folder, Branch, Profile, Account) has nothing Claude-specific | `src/renderer/src/panel/overview/OverviewTab.tsx:24`, `:36-126` | B4.2 |
| L-3 / L-9: `account/rateLimits/read` on Go: `primary { usedPercent, windowDurationMins: 43200, resetsAt (Unix s) }`, `secondary` empty, `credits`, `rateLimitReachedType`; it fails -32600 logged out. L-5: `thread/tokenUsage/updated { tokenUsage: { total, last, modelContextWindow } }`, breakdown `totalTokens, inputTokens, cachedInputTokens, outputTokens, reasoningOutputTokens` | `docs/CODEX-FACTS.md:98-99`, `:165-169`, `:254-259` | B1, B2 |
| X-9: `mcpServerStatus/list { threadId }` entries `name, runtimeStatus, authStatus, tools, toolsError, httpOrigin`; a built-in `codex_apps`; startup status `starting|ready|failed|cancelled` with `failureReason` | `docs/CODEX-FACTS.md:422-438` | B3.2 |
| The short-process pattern `createCodexModels` (connect, handshake, one request, stop in `finally`, 20 s) | `src/main/sessions/codex/models.ts:43-77` | B1.2 copies it |

## Behaviour

### B1. Usage of a Codex account (76a, `codex/usage.ts`)

1. `codexWindows(snapshot): UsageWindow[]` turns a rate-limit snapshot into windows: `primary` then `secondary`, each only when it has
   `usedPercent`; key `codex_primary` / `codex_secondary`; label from `windowDurationMins` (P1): 300 `5-hour`, 1440 `Daily`, 10080
   `Weekly`, 43200 `Monthly`, otherwise `<floor(minutes / 1440)>-day` when at least 1440, else `<max(1, floor(minutes / 60))>-hour`; `percent` = `usedPercent`; `resetsAt` = ISO of `resetsAt`
   seconds or null.
2. Idle account: `askUsageOnce` for a Codex account opens a short connection (the `createCodexModels` pattern, 20 s), asks
   `account/rateLimits/read {}`, and returns `{ kind: 'windows', windows: codexWindows(...) }`; a logged-out answer (-32600) or any error
   is `{ kind: 'failed' }`. Copilot stays refused.
3. The meter accepts `{ kind: 'windows' }` as already parsed (no `parseUsage`). Throttle, fetch-on-open and the 60 s rule are unchanged
   (decisions 104, 106, 391).
4. Live session (P2): the runner merges every `account/rateLimits/updated` into the last snapshot (sparse merge: a missing field keeps
   its value) and hands `codexWindows` to the manager, which calls `usage.ingest(accountId, windows)`; no extra process per turn.
5. Credits (P3): when the snapshot's `credits` says `unlimited`, no window is shown and the card says `This login has no plan limits.`
   (the existing text); other credit fields are not shown.

### B2. What the runner keeps (76a, `runner.ts`, `codex/panel.ts`)

1. `thread/tokenUsage/updated` of this thread: keep `last.totalTokens` (or `last.inputTokens + last.outputTokens` when `totalTokens` is
   absent) and `modelContextWindow`, with the time.
2. `runner.context(): ContextUsageView | null` (P5): `null` before the first token report; else `percentage = round(100 * used /
   modelContextWindow)`, `totalTokens = used`, `maxTokens = modelContextWindow`, `untilAutoCompact: null`, categories `[{ id: 'used',
   name: 'Used', tokens: used, kind: 'used' }, { id: 'free', name: 'Free', tokens: max - used, kind: 'free' }]`, `mcpTools: []`,
   `memoryFiles: []`, `live: true` while the process runs. The basis (`last` turn's total as the context size) is recorded in CODEX-FACTS as
   [inferred].
3. `runner.connectors(): Promise<ConnectorView[]>`: `mcpServerStatus/list { threadId }` (20 s) when a thread exists, else the configured
   server names (setup) as `not_started`. Mapping (P6): `runtimeStatus` `connected`/`ready` → `connected`; `starting` → `pending`;
   `failed`/`cancelled` → `failed`; an `authStatus` other than `unsupported` that says not logged in → `needs-auth`; `source`: `ChatGPT`
   for `codex_apps`, `this account` for an account server, `null` for a profile server; `tools`: the tool names; `error`: `toolsError`.

### B3. The manager (76a)

1. `panelContext(id)` of a Codex session returns `runner.context()` (the last value is kept after the process ends, `live: false`).
2. `panelConnectors(id)` returns `runner.connectors()`; `panelReconnect` stays a no-op for Codex (P7); `panelTasks` and `panelStopTask`
   stay empty (decision 636).

### B4. The window (76b)

1. `accountCards('codex')` gains `usage` (after `login`), so the Codex account screen shows the Usage card (decision 656 deferred it to
   this spec). `usageLabel` shows a Codex window's `label` as given.
2. `OverviewTab` for a Codex session (`CodexOverview.tsx`): Context (the existing `Context` component), Connectors (the existing component;
   no Reconnect button for Codex, the `claudeai` hint never shown), and Environment (the existing block, plus a line `Model <model> ·
   <effort or 'default effort'> · <Codex mode label>`) (P8). The note `Context and connectors for Codex sessions come with a later
   update.` is removed. A Codex chat shows Context and Connectors (as a Claude chat shows its Overview).

## Interfaces

```ts
// src/main/usage/usageRun.ts
export type UsageCallOutcome = { kind: 'value'; value: unknown } | { kind: 'windows'; windows: UsageWindow[] } | { kind: 'failed' } | { kind: 'timeout' }
// src/main/usage/meter.ts: UsageMeter gains
  ingest(accountId: AccountId, windows: UsageWindow[]): void
// src/main/sessions/codex/usage.ts
export function codexWindows(snapshot: unknown): UsageWindow[]
export function windowLabel(minutes: number): string
export function mergeRateLimits(prev: unknown, update: unknown): unknown
// src/main/sessions/codex/panel.ts
export function contextView(usage: { used: number; max: number; at: string } | null, live: boolean): ContextUsageView | null
export function connectorViews(data: unknown, configured: { profile: string[]; account: string[] }): ConnectorView[]
// runner.ts: CodexRunner gains context(): ContextUsageView | null; connectors(): Promise<ConnectorView[]>
```

## Decisions

| P | Choice | Answer (spec session's recommendation, accepted in advance by waldo 2026-11-16) |
|---|---|---|
| P1 | Window labels | From `windowDurationMins`: 5-hour, Daily, Weekly, Monthly, else `<n>-day` / `<n>-hour`. |
| P2 | Usage during a session | Merge `account/rateLimits/updated` from the running session; no extra process per turn. |
| P3 | Credits | Not shown, except an unlimited login reads "This login has no plan limits." |
| P4 | 30-day reset timer | Unchanged meter rule (no timer beyond 24.8 days); fetch on open refreshes it. |
| P5 | Context bar | The last turn's token total against `modelContextWindow`, one bar, no compaction figure. |
| P6 | Connector states | connected/ready, starting = pending, failed/cancelled = failed, a login need = needs-auth; `codex_apps` shows as source ChatGPT. |
| P7 | Reconnect | Not offered for Codex (no verified call). |
| P8 | Environment | The Claude block plus one line with model, effort and Codex mode. |
| P9 | Parts | Two, in order: 76a main, 76b the window. |

## Tests (Red first)

76a:
- `tests/codexUsage.test.ts`: `codexWindows` of the L-3 shape (`primary { usedPercent: 2, windowDurationMins: 43200, resetsAt: 1795000000 }`, empty `secondary`) gives one window `Monthly`, 2 %, the ISO reset; `windowLabel(300)` is `5-hour`, `windowLabel(10080)` `Weekly`, `windowLabel(4320)` `3-day`, `windowLabel(120)` `2-hour`, `windowLabel(90)` `1-hour` (whole hours, rounded down, at least 1).
- `tests/codexUsage.test.ts`: `mergeRateLimits` keeps `primary` when an update holds only `secondary`.
- `tests/codexUsage.test.ts` (fake Codex): `askUsageOnce` on a Codex account returns `{ kind: 'windows' }` from `account/rateLimits/read`; a -32600 answer gives `failed`; a Copilot account stays `failed`.
- `tests/codexUsage.test.ts`: the meter's `ingest` publishes figures for the account without a call.
- `tests/codexPanel.test.ts`: `contextView({ used: 25840, max: 258400 })` is 10 %; null before a report.
- `tests/codexPanel.test.ts`: `connectorViews` maps the X-9 shape (`fx` connected with `[fx_echo]`, `codex_apps` with source ChatGPT, a `failed` one with its `toolsError`).
- `tests/codexPanel.test.ts` (manager harness): a Codex session's `panelContext` is null before the first turn and filled after a fake `thread/tokenUsage/updated`; `panelConnectors` before the first message lists the configured servers as `not_started`.

76b:
- `tests/codexOverviewView.test.ts`: the environment line reads `Model fake-codex-small · high · Edit in folder`; Reconnect is never offered for a Codex connector.
- `tests/accountsProviderView.test.ts`: `accountCards('codex')` is `['login', 'usage', 'folder', 'profiles', 'delete']`.

**Mutation** (76a): `windowLabel` returns `Weekly` for 43200. The `codexUsage` label test must fail.

## Smoke

Test copy, scratch `CLAUNES_HOME` and `HOME`, fake SDK, login and Codex. The dev fake Codex answers `account/rateLimits/read` with the L-3
shape, sends `account/rateLimits/updated` and `thread/tokenUsage/updated` on each turn, and answers `mcpServerStatus/list` with the
configured servers plus `codex_apps`.

76a: the Codex account's `usage.fetch` gives a Monthly window; after a turn `panel.context` and `panel.connectors` are filled.
76b: the account screen shows the Usage card; the session's Overview shows Context, Connectors (with `codex_apps` as ChatGPT) and the
Environment line.

### Manual steps for waldo

In the final 0.8.4 M1: the Codex account screen shows the monthly usage; a Codex session's Overview shows Context, your MCP servers and
`codex_apps`, and the model line.

## Files

- 76a owns `src/main/sessions/codex/{usage,panel}.ts` and its tests; edits `edits.76a`.
- 76b owns `src/renderer/src/panel/overview/CodexOverview.tsx` and its test; edits `edits.76b`.
- Shared one-liners: `src/shared/contracts.ts` (add-only, if a type needs a field), `docs/slices/STATUS.md`, `README.md` (one line under `## Codex`), `docs/CODEX-FACTS.md` (the [inferred] context basis).

## Done when

Each part: Red, Green, the mutation (76a), smoke, `STATUS.md` `review`, `claunes-reviewer` LAND, landed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
