---
slice: 49
title: Usage on the account and profile screens
parts: 49a, 49b
depends: 27, 33
owns.49a: src/main/usage/usageRun.ts, scripts/probe-usage-noprompt.ts, tests/usageRun.test.ts, tests/usageMeterFetch.test.ts
edits.49a: src/main/usage/meter.ts, src/main/usage/instance.ts, src/main/ipc/usage.ts, src/main/sessions/singleton.ts, tests/usageMeter.test.ts
owns.49b: src/renderer/src/usage/{UsageCard.tsx,usageCardRules.ts,useUsageStatus.ts}, tests/{usageCard,usageCardView}.test.ts
edits.49b: src/renderer/src/accounts/AccountScreen.tsx, src/renderer/src/profiles/ProfileScreen.tsx, src/renderer/src/usage/usage.css
---

# Slice 49: Usage on the account and profile screens

`queued`. Depends on: 27 (usage meter), 33 (usage section). Decisions: 104, 106, 156-170; released as 390-405 (P1-P16). Owns: see the frontmatter.

## Goal

Opening an account or a profile shows that account's plan limits (5-hour, Weekly, model rows) in a `Usage` card, also when no
session of the account runs, so clicking through the accounts gives an overview of all of them. Main fetches the figures on demand
with a short claude process that has no prompt, and keeps the last figures per account in memory.

Out of scope: usage in the sidebar rows, an all-accounts screen (P1), any change to the right panel's block except that it keeps
figures longer (P8), polling (P4), persisting figures to disk, extra usage, Opus or Sonnet rows (decision 106 P3 stands).

## Verified against the code (2026-11-07, f5912e2)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `usage.get` returns null when the meter is off, nothing is known, or no process of the account runs; never calls the SDK | `src/shared/contracts.ts:593-596`, `src/main/ipc/usage.ts:6-9`, `src/main/usage/meter.ts:111-113` | A screen for an idle account gets nothing today; 49a adds a fetch |
| The meter asks only a live run (`latestRun`); without one it marks the account `unavailable` | `meter.ts:160-173` | 49a adds a runless ask (P2, P11) |
| When the last run of an account ends, the meter forgets the state and emits `usage:changed` null | `meter.ts:73-83`, test `tests/usageMeter.test.ts:155` (16) | Changes with P8: figures stay |
| A failed, timed-out or invalid call clears the figures and emits null | `meter.ts:195-218`, test `usageMeter.test.ts:123` (14) | Changes with P9: figures stay, a failure flag is set |
| `unavailable` blocks every refresh until the last run ends | `meter.ts:93`, test `usageMeter.test.ts:106` (13) | Session triggers keep skipping it; `open`/`refresh` ask again (B2.4) |
| 60 s per account between calls, 15 s per call, reset refresh 5 s after the earliest reset | `meter.ts:8-11`, `meter.ts:220-233` | Unchanged; the runless ask has its own 20 s limit (P12) |
| `UsageRefreshReason` is `'start' \| 'rate_limit' \| 'turn_end' \| 'reset' \| 'enabled' \| 'coalesced'` | `src/main/sessions/manager.ts:84` | The meter's own fetch reasons are separate (`open`, `refresh`), not added to this type |
| `AccountUsage` has `accountId`, `windows`, `fetchedAt`, `sessionIds` | `contracts.ts:449-455` | `fetchedAt` drives `Updated 14:32` (P6) |
| The renderer gets figures through `useAccountUsage` (subscribe `usage:changed`, then `usage.get`) | `src/renderer/src/chat/useAccountUsage.ts:9-35`, used at `src/renderer/src/overview/SessionView.tsx:66` | The panel keeps this path; the card uses a new status path (B3) |
| Row rules (labels, `Almost out · 93%`, tones, `Resets in 4h 10m`, tooltip) are pure functions | `src/renderer/src/usage/usageModel.ts:25-78` (`usageRows`) | The card reuses `usageRows`; no second copy of these rules |
| The usage block markup and CSS classes | `src/renderer/src/usage/UsageSection.tsx:37-55`, `src/renderer/src/usage/usage.css` | The card renders the same row markup and classes |
| `purpose: 'title'` gives only the account env and telemetry override: `settingSources: []`, no setup, plugins or MCP servers | `src/main/setups/options.ts:44-50`, `options.ts:217-222` | The runless process uses it (P2) |
| The title query starts a `claude` run with `persistSession: false`, `tools: []`, own `sessionId`, run files from `defaultRunFiles()` | `src/main/overview/titles.ts:64-104` | `usageRun.ts` follows this shape |
| A process with a `PromptQueue` that is never pushed to stays up and answers control requests (list-only process, slice 42) | `src/main/sessions/manager.ts:632`, decision 269, `docs/SDK-FACTS.md` (slice 42 probe) | Same pattern; whether `get_usage` answers there is probe step 1 |
| `get_usage` call shape and answer, `skipBehaviors: true`; live values never probed (PU-1 not run) | `docs/SDK-FACTS.md:481-491`, `src/main/sessions/sdkClient.ts:63` | Probe P-1 (B5); real-login run is M1, not blocking (P13) |
| `chatFolder()` is a folder of Claunes' own, created 0700 | `src/main/sessions/chat.ts:30-40` | cwd of the runless process |
| Run files are removed with `runFiles.remove(id)` | `src/main/setups/runFiles.ts:138`, `manager.ts:634` | Removed in a `finally` (decision 80) |
| The meter is built in `getUsageMeter()` with `enabled` and `emit` only | `src/main/usage/instance.ts:9-15` | 49a adds a setter for the runless ask, called from `singleton.ts` |
| The session singleton has `currentSdk()`, `bundledClaudePath()`, `getLoginShellPath`, `getAccount` | `src/main/sessions/singleton.ts:7,13,28,40` | The wiring for the runless ask lives there (one block) |
| The dev fake SDK answers `usage()` (5h 24 %, 7d 60 %, Fable 0 %) | `src/main/sessions/devFakeSdk.ts:20,568` | Smoke works with the fake SDK |
| `AuthState` is `'unknown' \| 'checking' \| 'logged_in' \| 'needs_login' \| 'error'`; renderer reads it with `authStateOf` | `contracts.ts:20`, `src/renderer/src/shell/store.ts:71-73` | Card and fetch only for `logged_in` (P5) |
| Account screen: Login card (`AccountCard`) then Folder card | `src/renderer/src/accounts/AccountScreen.tsx:202-212` | The Usage card goes between them (P3) |
| Profile screen: `AccountSummary` then `SetupFacts` | `src/renderer/src/profiles/ProfileScreen.tsx:251-252` | The Usage card goes between them (P3); hidden when the profile has no account |
| `usage` is already an API group | `src/shared/ipc.ts:4` | New methods only; no new group |
| Settings: `usageMeter` default true | `src/main/appSettings/store.ts:8` | Off: no card, no call (P7) |

## Behaviour

### B1. Main: the runless ask (`src/main/usage/usageRun.ts`, 49a)

1. `askUsageOnce(deps, accountId)` starts one `claude` run for the account with `sessionSetupOptions({ purpose: 'title', profile: { id: '', sharedItems: [], telemetryEnabled: false }, account, sourceDir: '', setupDir: '', readJson: () => undefined, mcpConfigs: () => ({}), base: process.env, loginShellPath, sessionId, runFiles })`,
   plus `cwd: chatFolder()`, `pathToClaudeCodeExecutable: deps.claudePath`, `permissionMode: 'dontAsk'`, `tools: []`, `persistSession: false`, `sessionId`, an `AbortController`,
   and `prompt: new PromptQueue()` that is never pushed to. `options.sessionId` is a plain `randomUUID()` (the CLI rejects any other form, `docs/SDK-FACTS.md`, slice 49a); the run-folder key for `runFiles` and `sessionSetupOptions` is `usage-<that uuid>`.
2. It calls `run.usage()` once (the handle's method, which passes `{ skipBehaviors: true }`, `sdkClient.ts:63`).
3. The whole ask (start included) is limited to `USAGE_ONLY_TIMEOUT_MS = 20_000` (P12). Outcome: `{ kind: 'value', value }`, `{ kind: 'failed' }` (start threw, `usage` missing or rejected), or `{ kind: 'timeout' }`.
4. Always, in a `finally`: `queue.close()`, `run.close()` (errors logged at debug), abort, `runFiles.remove(sessionId)`. Never throws.
5. Logs `log('debug', 'usage', 'runless usage ask', { accountId, outcome: kind, ms })`. Never logs the answer.
6. An unknown account id gives `{ kind: 'failed' }` without starting anything.

### B2. Main: the meter (`src/main/usage/meter.ts`, 49a)

1. **Keep figures (P8).** `runEnded` with no runs left: clear the throttle and reset timers, keep `state.usage` (set `sessionIds: []`), emit `usage:changed` with that usage only if it had figures. Never emit null here. Do not delete the state.
2. **Failures keep figures (P9).** `failed`, `timeout`, `invalid` and `empty`: keep `state.usage` if present and set `state.lastFailed = true`; without figures the status becomes `failed`. `usage:changed` emits nothing for a failure. A success sets `lastFailed = false`.
3. **Unavailable.** `parseUsage` `unavailable`, or a live run without `usage`: `state.usage = null`, `state.unavailable = true`, emit `usage:changed` null if it had figures.
4. **`fetch(accountId, reason: 'open' | 'refresh')`** (new, public):
   - Meter off: nothing. Account not logged in (`deps.isLoggedIn(accountId)` false, B2.7): nothing.
   - `reason: 'open'` and `state.usage !== null` and `now - state.lastCallAt < minIntervalMs`: nothing (P10).
   - `state.unavailable` is cleared (an explicit open or refresh asks again; session triggers still skip an unavailable account, `meter.ts:93`).
   - A call already in flight: `open` does nothing, `refresh` sets `again`.
   - Inside the 60 s window: one trailing call, as `refresh()` does (`meter.ts:99-106`).
   - Otherwise call now. The call uses the latest live run of the account if one exists (P11), else `deps.askWithoutRun(accountId)` (B1). Without `askWithoutRun` set: status `failed`.
   - The runless path uses B1's 20 s limit, not the 15 s `callTimer`.
5. Session triggers (`refresh(accountId, reason)` from the manager) are unchanged: they do nothing when the account has no live run. The reset timer is only set while the account has a live run (B2.1 clears it).
6. **Status.** `status(accountId): AccountUsageStatus` (Interfaces). `loading` = no figures and a call in flight or scheduled; `refreshing` = figures and a call in flight. Every change of the status value emits `usage:status` `{ accountId, status }` (compare with a structural equality; no emit when equal).
7. `UsageMeterDeps` gets `isLoggedIn?(accountId): boolean` (default `() => true`) and `askWithoutRun?(accountId): Promise<UsageCallOutcome>`; `setAskWithoutRun(fn)` sets the latter after construction.
8. `setEnabled(false)` stays as today (forget all, emit `usage:changed` null) and also emits `usage:status` `{ kind: 'off' }` for every known account.

### B3. Main: wiring (49a)

1. `src/main/usage/instance.ts`: `isLoggedIn: (id) => getProfileStore().getAccount(id)?.lastAuthState === 'logged_in'`.
2. `src/main/sessions/singleton.ts`: one block after the manager is built: `getUsageMeter().setAskWithoutRun((accountId) => askUsageOnce({ sdk: currentSdk(), claudePath: bundledClaudePath(), getAccount, loginShellPath: getLoginShellPath, runFiles: defaultRunFiles() }, accountId))`.
3. `src/main/ipc/usage.ts`: `status(accountId)` and `fetch(accountId, reason)`. Both reject an empty or non-string `accountId` with `accountId must be a non-empty string` (as `get`); `fetch` rejects any other reason with `reason must be open or refresh`. `fetch` resolves at once (does not wait for the answer).

### B4. Renderer: the Usage card (49b)

1. **Where (P3).** Account screen: directly under the Login card (`AccountCard`), above Folder. Profile screen: directly under `AccountSummary`, above `SetupFacts`; not rendered when the profile has no account.
2. **When (P5, P7).** Rendered only when the account's `authStateOf(...)` is `logged_in` and the status is not `off`. Otherwise nothing, and no fetch.
3. **Fetch on open (P1, P10).** On mount and on every change of `accountId`, when B4.2 holds: `api.usage.fetch(accountId, 'open')`. Also when the auth state becomes `logged_in` while the screen is open.
4. `useUsageStatus(accountId)`: subscribe to `usage:status` first, then `api.usage.status(accountId)`; an event that arrives before the answer wins (same pattern as `useAccountUsage.ts:9-35`).
5. **Card** `<section className="card usage-card" aria-label="Usage">`, head `<h3>Usage</h3>` and a button `Refresh` (`Refreshing…` and disabled while `loading` or `refreshing`) that calls `api.usage.fetch(accountId, 'refresh')` (P4).
6. **Body by status** (literal strings, muted where marked; P14):

   | Status | Body |
   |---|---|
   | `loading` | muted `Loading usage…` |
   | `unavailable` | muted `This login has no plan limits.` |
   | `failed` (no figures) | muted `Usage could not be loaded.` |
   | `figures` | every row of `usageRows(usage, now)` in the markup of `UsageSection.tsx:39-54`, then muted small `Updated <time>` (P6), then, if `lastRefreshFailed`, muted small `Refresh failed.` (P9) |

7. **Updated time (P6)** — `updatedText(fetchedAt, nowMs)` in `usageCardRules.ts`: same local day `Updated 14:32` (`toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })`); another day `Updated 6 Nov 14:32`. The date (`toLocaleDateString(undefined, { day: 'numeric', month: 'short' })`) and the time (as above) are formatted with separate calls and joined with a space (P2), so the text has no comma: a combined `toLocaleString` puts a locale-dependent separator (`6 Nov, 14:32`) between them.
8. The countdown ticks every `USAGE_TICK_MS` (30 s, `usageModel.ts:6`) in the card; a tick never calls IPC.
9. The card has no fold (decision 162 is the panel's); the right panel and its dot are unchanged except that figures now stay (B2.1, decision 160).
10. CSS: append `.usage-card` rules to `src/renderer/src/usage/usage.css` only (spacing of the rows inside a card, the `Updated` line); themed variables only, no literal colours.

## Interfaces

```ts
// src/shared/contracts.ts (add only)
/** Slice 49: what the account and profile screens show for an account. */
export type AccountUsageStatus =
  | { kind: 'off' }
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'failed' }
  | { kind: 'figures'; usage: AccountUsage; refreshing: boolean; lastRefreshFailed: boolean }

// in ClaunesApi.usage:
    /** Slice 49: the account's status for the account and profile screens. Never calls the SDK. */
    status(accountId: AccountId): Promise<AccountUsageStatus>
    /** Slice 49: `open` skips figures younger than 60 s; `refresh` always asks (60 s limit, trailing call). Resolves at once. */
    fetch(accountId: AccountId, reason: 'open' | 'refresh'): Promise<void>

// in ClaunesEvents:
  /** Slice 49: the status of an account changed. */
  'usage:status': { accountId: AccountId; status: AccountUsageStatus }
```

```ts
// src/main/usage/usageRun.ts
export const USAGE_ONLY_TIMEOUT_MS = 20_000
export type UsageCallOutcome = { kind: 'value'; value: unknown } | { kind: 'failed' } | { kind: 'timeout' }
export interface UsageRunDeps {
  sdk: SdkClient
  claudePath: string
  getAccount(id: AccountId): Account | undefined
  loginShellPath?(): Promise<string | undefined>
  runFiles: RunFiles
  timeoutMs?: number
  cwd?: () => string // default chatFolder
}
export function askUsageOnce(deps: UsageRunDeps, accountId: AccountId): Promise<UsageCallOutcome>

// src/main/usage/meter.ts (additions)
export type UsageFetchReason = 'open' | 'refresh'
class UsageMeter {
  fetch(accountId: AccountId, reason: UsageFetchReason): void
  status(accountId: AccountId): AccountUsageStatus
  setAskWithoutRun(fn: (accountId: AccountId) => Promise<UsageCallOutcome>): void
}
// UsageMeterDeps gains: emitStatus(payload: ClaunesEvents['usage:status']): void; isLoggedIn?(id): boolean; askWithoutRun?(id): Promise<UsageCallOutcome>
// The internal CallOutcome type is replaced by UsageCallOutcome.

// src/renderer/src/usage/usageCardRules.ts (not usageCard.ts: on a case-insensitive disk `./UsageCard` then resolves to the .ts file instead of UsageCard.tsx)
export function updatedText(fetchedAt: string, nowMs: number, locale?: string, timeZone?: string): string
export function cardBody(status: AccountUsageStatus): 'loading' | 'unavailable' | 'failed' | 'figures' | 'none'   // 'none' for off
export function shouldFetch(authState: AuthState, status: AccountUsageStatus | null): boolean   // logged_in and not off

// src/renderer/src/usage/useUsageStatus.ts
export function useUsageStatus(accountId: AccountId | null): AccountUsageStatus | null

// src/renderer/src/usage/UsageCard.tsx
export function UsageCardView(props: { status: AccountUsageStatus; nowMs: number; onRefresh(): void }): React.JSX.Element | null
export function UsageCard(props: { account: Account }): React.JSX.Element | null
```

## Decisions

Follows 104 (one switch, off = no calls), 106 (P1 60 s per account, P2 no poll, P3 rows), 156-170 (row design, labels, colours,
status words, reset text), 160 (figures shown even without a process), 80 (run files), 63 (account env), 269 (process with no prompt).

Waldo's answers (2026-11-07), released as decisions 390-405 (P1 = 390 … P16 = 405):

- **P1. Where.** Account screen and profile screen. Not the sidebar rows, not an all-accounts screen.
- **P2. Source.** Fetch on open: a short process with no prompt asks `get_usage` and closes; bare login only (account env, no profile setup, no MCP servers, no plugins, `persistSession: false`).
- **P3. Place and words.** A card `Usage` with a `Refresh` button (`Refreshing…`), directly under Login (account) and under the Account card (profile); rows as in the right panel.
- **P4. Refresh.** On open, the `Refresh` button, and the reset-time refresh while a session runs. No polling.
- **P5. Signed out.** No fetch and no card unless the account is logged in.
- **P6. Updated time.** `Updated 14:32` under the rows, on these screens only; the panel keeps decision 166.
- **P7. Meter off.** No card and no call.
- **P8. Keep figures.** Main keeps the last figures per account in memory until quit, also after the last session ends; the right panel keeps showing them.
- **P9. Failed refresh.** Old rows stay with their time, plus `Refresh failed.`; the panel keeps them too.
- **P10. Recent figures.** Opening with figures younger than 60 s shows them without a call; older ones show at once and are refreshed in the background.
- **P11. Live run.** Use the running session process of the account when there is one; start the short process only when none runs.
- **P12. Timeout.** The short process may take 20 s in total.
- **P13. Probe.** P-1 on a logged-out scratch dir is step 1 for 49a; the real-login run is M1 by waldo after landing, not blocking.
- **P14. No figures.** Say why: `Loading usage…`, `This login has no plan limits.`, `Usage could not be loaded.`
- **P15. Profile detail.** Full rows on the profile screen too.
- **P16. Parts.** 49a main, then 49b renderer.

## Tests (Red first)

49a, `tests/usageRun.test.ts` (fake SDK `tests/fakes/fakeSdk.ts`, temp `CLAUNES_HOME`, fixture account):

- T1: account with `usageResponse` set → `askUsageOnce` → `{ kind: 'value' }`, `usageQueries === 1`, no user message was pushed to the prompt.
- T2: options passed to `sdk.start` → `settingSources` is `[]`, no `mcpServers`, no `plugins`, `persistSession: false`, `tools: []`, `cwd` is the injected cwd, `sessionId` is a UUID and the run folder (the folder of `settings`) is named `usage-<sessionId>`.
- T3: `env` of the options passes `assertScrubbed()` (`src/main/profiles/env.ts`) and has `CLAUDE_CONFIG_DIR` = the account's config dir.
- T4: `usageError` set → `{ kind: 'failed' }`, run closed, run folder `<CLAUNES_HOME>/run/<sessionId>/` does not exist afterwards.
- T5: `usageGate` never resolves, `timeoutMs: 50` → `{ kind: 'timeout' }` within 200 ms, run closed, run folder gone.
- T6: `sdk.start` throws → `{ kind: 'failed' }`, run folder gone.
- T7: unknown account id → `{ kind: 'failed' }`, `sdk.start` not called.
- T8: `argvExposure()` of the built options exposes no secret (same check as `tests/argvSecrets.test.ts`).

49a, `tests/usageMeterFetch.test.ts` (fake timers, `askWithoutRun` stub):

- T9: no live run, `fetch(a, 'open')` → `askWithoutRun` called once; status goes `loading` → `figures`; `usage:changed` emitted once.
- T10: live run of `a` exists → `fetch(a, 'refresh')` asks the run's `usage`, `askWithoutRun` not called (P11).
- T11: figures fetched 30 s ago, `fetch(a, 'open')` → no call (P10); at 61 s, `fetch(a, 'open')` → one call, status `figures` with `refreshing: true` meanwhile.
- T12: `fetch(a, 'refresh')` 10 s after a call → no call now, one call at 60 s.
- T13: figures, then `askWithoutRun` → `failed` → status `figures` with the old windows and `lastRefreshFailed: true`; no `usage:changed` null (P9).
- T14: no figures, `askWithoutRun` → `timeout` → status `failed`.
- T15: answer `rate_limits_available: false` → status `unavailable`; a later `fetch(a, 'open')` asks again.
- T16: meter off → `fetch` makes no call, `status` is `off`; `setEnabled(false)` emits `usage:status` `off`.
- T17: `isLoggedIn` false → `fetch` makes no call, status unchanged.
- T18: a session run ends as the last run of `a` → `get(a)` still returns the figures with `sessionIds: []`, no null emitted, no timer left (`vi.getTimerCount() === 0`) (P8).
- T19: two `usage:status` emits with equal status are collapsed to one.

49a, `tests/usageMeter.test.ts` (existing, slice 27): update 13 (an unavailable account is skipped by session triggers; the assertion "until its last run ends" becomes "until a fetch"), 14 (a failing call keeps the figures; status `lastRefreshFailed`), 16 (the last run ending keeps the figures, clears every timer). Every other test stays as is.

49b, `tests/usageCard.test.ts` (pure):

- T20: `updatedText` same day, locale `en-GB`, TZ `Europe/Brussels` → `Updated 14:32`; previous day → `Updated 6 Nov 14:32`.
- T21: `cardBody` for each of the five kinds → `loading`, `unavailable`, `failed`, `figures`, `none`.
- T22: `shouldFetch('needs_login', null)` false; `('logged_in', { kind: 'off' })` false; `('logged_in', null)` true.

49b, `tests/usageCardView.test.ts` (render to static markup, as `tests/usageSectionView.test.ts` does):

- T23: `loading` → text `Loading usage…`, button `Refreshing…` disabled.
- T24: `unavailable` → `This login has no plan limits.`; `failed` → `Usage could not be loaded.`, button `Refresh` enabled.
- T25: `figures` with 5h 42 %, 7d 93 % → rows `5-hour` `42%`, `Weekly` `Almost out · 93%`, `Updated …` line, no `Refresh failed.`.
- T26: `figures` with `lastRefreshFailed: true` → contains `Refresh failed.` and the rows.
- T27: `off` → renders nothing.

**Mutation (49a):** in `meter.ts` `runEnded`, restore `this.forget(accountId, state)` and the null emit when no runs are left → T18 fails.
**Mutation (49b):** in `usageCardRules.ts` `cardBody`, map `failed` to `loading` → T21 and T24 fail.

## Smoke

Fake SDK, scratch home, test copy only (`scripts/smoke.sh` sets `CLAUNES_HOME`, `--user-data-dir` and `CLAUNES_TEST_COPY=1`):

1. `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 scripts/smoke.sh` (`src/main/index.ts:129,137`) and create account `Test-Usage`, log it in (fake login), and profile `Test-Usage-P`.
2. Open account `Test-Usage` with no session running: within 3 s the `Usage` card under Login shows `5-hour 24%`, `Weekly 60%`, `Fable 0%` and `Updated HH:MM`.
3. Open profile `Test-Usage-P`: the same card under the Account card, no new process (the debug log has no second `runless usage ask` within 60 s).
4. Press `Refresh` within 60 s: the button reads `Refreshing…` until the trailing call; the log shows one `runless usage ask` at about 60 s.
5. Start a session on the profile, send `hi`, end it: the right panel block and the account card keep their rows.
6. Settings → turn the usage meter off: the card disappears on both screens; turn it on and reopen the account: the card returns.
7. `ls "$CLAUNES_HOME/run"` after each step: no `usage-*` folder remains.

## Manual steps for waldo

- **M1 (not blocking, P13):** with a logged-in `Test-*` account in a scratch home, run `scripts/probe-usage-noprompt.ts --live <configDir>` from Terminal; record in `docs/SDK-FACTS.md` whether `get_usage` answers with no prompt, its timing, and that no transcript appeared under `<configDir>/projects`. A contradiction comes back as a fix.
- **M2:** after deploy, click through two real accounts with no session running: each shows its figures.

### B5. Probe P-1 (`scripts/probe-usage-noprompt.ts`, step 1 of 49a)

Modelled on `scripts/probe-usage.ts` (same bundling with `rolldown`, same refusal of any path overlapping `~/.claude` or `~/.claunes`).
Default mode, run by the coder: a scratch config dir with no login; start a `query` with a `PromptQueue` never pushed to, the `purpose: 'title'` options of B1,
call the usage method with `{ skipBehaviors: true }` and print only: elapsed ms, whether it answered or threw (error class and first 120 characters of the message),
`rate_limits_available`, and whether any file appeared under `<configDir>/projects`. `--live <configDir>` does the same on a logged-in Test account (M1) and prints the
structure as `probe-usage.ts` does; it refuses to run when `CLAUNES_AGENTS_SESSION=1`. The coder records the default-mode result in `docs/SDK-FACTS.md` before Red.
If the default mode hangs past 20 s or the CLI refuses control requests before a prompt: stop 49a and report (that breaks P2).

## Files

- 49a owns: `src/main/usage/usageRun.ts`, `scripts/probe-usage-noprompt.ts`, `tests/usageRun.test.ts`, `tests/usageMeterFetch.test.ts`.
- 49a edits: `src/main/usage/meter.ts` (B2), `src/main/usage/instance.ts` (deps of B3.1), `src/main/ipc/usage.ts` (two methods), `src/main/sessions/singleton.ts` (one block, B3.2), `tests/usageMeter.test.ts` (tests 13, 14, 16), `src/shared/contracts.ts` (add only), `docs/SDK-FACTS.md` (append P-1).
- 49b owns: `src/renderer/src/usage/{UsageCard.tsx,usageCardRules.ts,useUsageStatus.ts}`, `tests/{usageCard,usageCardView}.test.ts`.
- 49b edits: `src/renderer/src/accounts/AccountScreen.tsx` (one import, `<UsageCard account={account} />` after `<AccountCard … />`), `src/renderer/src/profiles/ProfileScreen.tsx` (one import, the card after `<AccountSummary />` when the profile has an account), `src/renderer/src/usage/usage.css` (append `.usage-card` rules).

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; smoke steps 1-7 passed; README feature line, `STATUS.md` rows `49a` and `49b`; `claunes-reviewer` returns LAND; landed on main with `Slice 49a: …` / `Slice 49b: …`.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
