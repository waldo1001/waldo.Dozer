---
slice: 27
title: Usage meter above the composer
parts: 27
depends: 06, 07, 12, 14c, 22
notWith: 17b, 17c, 21b, 24b, 29
owns.27: src/main/usage/**, src/main/appSettings/**, src/main/ipc/usage.ts, src/main/ipc/settings.ts, src/renderer/src/chat/UsageBandView.tsx, src/renderer/src/chat/usageBand.ts, src/renderer/src/chat/useAccountUsage.ts, scripts/probe-usage.ts, tests/usageAdapter.test.ts, tests/usageMeter.test.ts, tests/usageSessions.test.ts, tests/usageBand.test.ts, tests/appSettings.test.ts
edits.27: src/shared/contracts.ts, src/shared/ipc.ts, src/main/ipc/index.ts, src/main/sessions/sdkClient.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/sessions/fakeMessages.ts, src/main/sessions/devFakeSdk.ts, tests/fakes/fakeSdk.ts, tests/overviewDevFakeSdk.test.ts, src/renderer/src/chat/ChatPane.tsx, src/renderer/src/chat/chat.css, src/renderer/src/overview/SessionView.tsx, src/renderer/src/shell/SettingsScreen.tsx, docs/SDK-FACTS.md, README.md, docs/slices/STATUS.md, docs/slices/README.md
---
# Slice 27: Usage meter above the composer

**Released 2026-11-05** by waldo's request (decision 104). `todo`. One slice, one Sonnet session. Depends on: 06 (session manager),
07 (chat UI), 12 (the model-cache pattern this copies), 14c (accounts), 22 (`onRateLimitEvent`). Decisions: 5, 43, 62, 65, 76, 80, 86, 90,
91 (P11), **104**, 106, and the `P<n>` below (answered at release; until then the coder follows each recommendation). Owns:
`src/main/usage/**`, `src/main/appSettings/**`, `src/main/ipc/{usage,settings}.ts`,
`src/renderer/src/chat/{UsageBand.tsx,usageBand.ts,useAccountUsage.ts}`, `scripts/probe-usage.ts`,
`tests/{usageAdapter,usageMeter,usageSessions,usageBand,appSettings}.test.ts`; edits to shared files under "Files".

Never in parallel with 17b/17c, 21b or 24b (each adds a `ChatPane` prop, edits `SessionView.tsx`, `chat.css` or the fakes) or with 29
while both edit `SessionManagerDeps` (merge the one added field by hand if both are open).

## Goal

A live chat shows one row above the message box with the plan limits of the session's account, as waldo's `usage-meter` mod draws it
in the terminal: `5h ██░░░░░░░░ 24% ↻1h32m   7d ██████░░░░ 60% ↻2d17h   Fable ░░░░░░░░░░ 0% ↻2d17h`. Sessions on one account share
the figures; the countdown ticks in the window. One app-wide switch in Settings (default on) turns the band and its usage requests off.

Out of scope: drawing mods (`ui.render` trees) or any generic mod system, and anything built on the CLI's internal surface protocol
(decision 104); the session cost/token totals and the `behaviors` section of the usage answer; `seven_day_opus`, `seven_day_sonnet`,
`seven_day_oauth_apps` and `extra_usage` (P3); a periodic poll (P2); per-profile or per-account switches; the band in the archive
replay, the chat fixture or the sidebar; changing slice 22's banner, notice or Needs me texts; moving `notifications.json`
(decision 50) into the new settings file.

## Verified against the code (2026-11-05, commit `182e072`, SDK 0.3.318, CLI 2.1.318)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `Query.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET(opts?: { skipBehaviors?: boolean }): Promise<SDKControlGetUsageResponse>`; documented "EXPERIMENTAL … may change or be removed in any release" | `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:3153-3172` | Called in exactly one place (`realSdkClient`), parsed defensively from `unknown` in one adapter (B2); anything unexpected hides the band |
| `skipBehaviors: true` sends `skip_behaviors: true` in a `get_usage` control request; the doc says it skips the scan of every transcript touched in 7 days, "for … a usage meter" | `sdk.mjs` (`grep -o 'get_usage[^}]*}' node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs`), `sdk.d.ts:4424-4431` | Always pass `{ skipBehaviors: true }` |
| The response: `rate_limits_available: boolean` ("False when plan rate limits do not apply (API key, Bedrock, Vertex, or missing profile scope) — rate_limits will be null"), `rate_limits: { five_hour?, seven_day?, seven_day_oauth_apps?, seven_day_opus?, seven_day_sonnet?: { utilization: number \| null /* 0-100 */; resets_at: string \| null /* ISO 8601 */ } \| null; model_scoped?: { display_name; utilization; resets_at }[]; extra_usage? } \| null` | `sdk.d.ts:4435-4527` (`rate_limits_available` 4454, `model_scoped` 4509-4519) | The adapter reads `five_hour`, `seven_day`, `model_scoped` only; `rate_limits_available === false` stops calls for that account (B4.6) |
| **Fable window**: `model_scoped` is "Per-model weekly windows from the server limits[] array, filtered by the overage-included-models allowlist"; `display_name` is "Server-supplied label for the model bucket (e.g. 'Fable')". The CLI builds it as `p9t(m.limits, mMe()).map(l => ({ display_name: l.displayName, utilization: l.limit.utilization ?? null, resets_at: … }))` | `sdk.d.ts:4509-4519`; `strings -n 6 node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude \| grep -o '.\{200\}model_scoped projection failed.\{50\}'` | The Fable row is a `model_scoped` entry, labelled with its `display_name`; no key in the response is named for Fable. Live value unverified: probe PU-1 (M1) |
| The `limits[]` form with `scope.model` / `scope.surface`, `kind`, `group`, `percent`, `severity` is NOT in the `get_usage` answer: it is `SDKUsageReport.rate_limits.limits`, carried only as `usage_report` on the synthetic assistant message of a `/usage` command | `sdk.d.ts:3799-3803` (`usage_report?: SDKUsageReport`), `6580-6640` | Not used; Claunes never sends `/usage` |
| `SDKRateLimitInfo.rateLimitType` is `'five_hour' \| 'seven_day' \| 'seven_day_opus' \| 'seven_day_sonnet' \| 'seven_day_overage_included' \| 'overage'`; `utilization?: number` (scale not documented) | `sdk.d.ts:5959-5975` | The event is a refresh trigger only; its numbers are never shown (scale and the Fable mapping are not recorded facts) |
| waldo's mod labels `seven_day_overage_included` as Fable ("the weekly included Fable allowance") and shows exactly `five_hour` 5h, `seven_day` 7d, Fable | `~/.claude/plugins/cache/waldo-mods/usage-meter/0.2.0/hooks/register.tsx:9-10` (read-only) | Consistent with `model_scoped` being filtered by the overage-included allowlist; P3 |
| Mod rules: bar width 10, `filled = clamp(round(p/100*10), 0, 10)`, `█`/`░`; countdown `m = max(0, round((reset-now)/60000))`, `≥1440` → `${floor(m/1440)}d${floor((m%1440)/60)}h`, `≥60` → `${floor(m/60)}h${m%60}m`, else `${m}m`, empty without a reset; colour `≥90` error, `≥70` warning, else success; text `<label> <bar> <round(p)>%` + ` ↻<countdown>` + 3 spaces; no band when no window | `register.tsx:8-27, 52-71`; its test `tests/meter.test.ts` | B6 copies these exactly. Note: waldo's sample row (`███` at 24 %, `███████` at 60 %) does not follow `round`; the rule wins (24 % → 2 cells) |
| The public SDK types have no mod surface (`AbovePrompt`, `ui.render`); the CLI's band protocol is `@internal` and drawn only for a client that attached to the site | `grep -c 'AbovePrompt\|ui\.render' sdk.d.ts` → 0; `strings … claude \| grep -o '.\{60\}AbovePrompt.\{120\}'` ("The client drawing the site, as it attached") | waldo's mod, if loaded in a Claunes session through the injected setup, has no client to draw for: no double band. Not disabled |
| `SdkQueryHandle` is the seam; "Add a method here when a slice needs one"; `realSdkClient` wraps `query()` | `src/main/sessions/sdkClient.ts:3-14, 25-38` | Add optional `usage?(): Promise<unknown>` (optional keeps every other handle compiling) |
| Slice 12's precedent: a per-ACCOUNT cache filled from the live run (`modelCache`, `refreshModels(accountId, run)`, called right after launch) | `manager.ts:153-154, 369-378, 625` | Same shape: state per account, fed from a live run of that account |
| The live run is set in `launch` (`live.run = run`, 618; `live.summary.accountId = account.id`, 585) and cleared in exactly two places: the end of `pump` (664) and `closeRun` (790-803), which `markDone` (292), `quitAll` (395) and a handover (482) call | `grep -n 'live.run = \|closeRun(' src/main/sessions/manager.ts` | `runStarted` after 618-625, `runEnded` at 664 and in `closeRun` |
| Slice 22 has ONE `rate_limit_event` listener: `handleMessage` → `onRateLimitEvent(live, info)`, which logs every event and acts only on top-level `rejected` (decision 91 P11) | `manager.ts:686-687, 695-721` | B5: one added line in `onRateLimitEvent` before its `rejected` check; no second listener; slice 22's behaviour unchanged |
| Every turn ends in `onTurnResult(live, event)` (success and error) | `manager.ts:723-748` | B5: one added line after `denyPending` |
| Title runs start through `TitleService` on its own `deps.sdk.start`, not through `launch` | `src/main/overview/titles.ts:99` | Title runs never feed the meter |
| The manager gets its deps in `sessionManager()`; the optional `handover` dep is the pattern for an optional collaborator | `src/main/sessions/singleton.ts:62-103`; `manager.ts:60-67, 91-92` | One `usage: getUsageMeter()` line there |
| The test fake `FakeRun implements SdkQueryHandle`; `calls` is compared exactly by tests, so counters live outside it (`modelQueries`) | `tests/fakes/fakeSdk.ts:12-90` (comment at 77) | `usageQueries`, `usageResponse`, `usageError`, `usageGate` outside `calls` |
| The dev fake: header lists scripts (1-16), `usage limit` branch yields a rejected `rate_limit_event` (221-226), the handle object (311-329); loaded only with `CLAUNES_FAKE_SDK=1` | `src/main/sessions/devFakeSdk.ts`; `src/main/index.ts:110-113` | Add `usage` to the handle and a `limited` flag set in that branch |
| `rateLimitEvent(sessionId, info)` builder | `src/main/sessions/fakeMessages.ts:123-128` | Add `usageResponse(...)` next to it |
| No app-level settings store exists: the Settings screen shows diagnostics and the chat fixture only; `notifications.json` is read-only, read once by main (decision 50); UI prefs use renderer `localStorage` | `src/renderer/src/shell/SettingsScreen.tsx:16-56`; `src/main/overview/runtime.ts:50`, `overview/notifications.ts:15-28`; `grep -rn localStorage src` | B1: smallest add-only store, `<CLAUNES_HOME>/app-settings.json`, read and written by main (main must know it to skip calls) |
| Atomic JSON write pattern: temp file, then `renameSync` | `src/main/profiles/store.ts:195-202` | Same in `saveAppSettings` |
| `paths.home()` honours `CLAUNES_HOME` | `src/main/platform/paths.ts:8-13` | Settings file at `join(paths.home(), 'app-settings.json')`; tests use a temp dir |
| IPC: a group is an entry in `API_GROUPS`; the frozen preload only calls `isApiChannel`, which reads that list; a group registers in `src/main/ipc/<group>.ts` and one line in `ipc/index.ts`; `emitEvent` sends to every window | `src/shared/ipc.ts:4, 13-16`; `src/preload/index.ts:2, 10`; `src/main/ipc/index.ts:1-17`; `src/main/ipc/registry.ts` | Two groups `settings`, `usage`; two events. The preload source is not edited (slices 14a, 17, 24 add groups the same way) |
| `ChatPane` renders the composer inside `.chat-footer > .chat-column` only when not `readOnly`; the archive replay passes `readOnly` | `src/renderer/src/chat/ChatPane.tsx:10-20, 51-57`; `src/renderer/src/archive/ArchiveBrowser.tsx:180` | The band goes in that column above `<Composer>`: no band in the replay by construction |
| `SessionView` renders the live `ChatPane` and knows `summary.id` and `summary.accountId` | `src/renderer/src/overview/SessionView.tsx:24-31, 136-146` | It reads the account's usage and passes it filtered to this session |
| Chat colours: `--c-ok` (`--ok`), `--c-bad` (`--failed`), `--c-muted`, `--c-mono`; `--warn` is global | `src/renderer/src/chat/chat.css:2-12`; `src/renderer/src/styles.css:8-10` | Tones `ok`/`warn`/`failed` map to these |
| Tests run in `environment: 'node'`; no renderer DOM tests exist | `vitest.config.mts:10`; `ls tests` | Renderer logic is tested through pure helpers in `usageBand.ts` |
| A session's process stays alive between turns; it ends on Done, quit, a handover or a crash; a session from an earlier app run has no process until its next send (decision 76) | `manager.ts:249-262, 556-562, 790-803` | "A session with no run" = never sent, from an earlier run, or Done: no band (B7.3) |

## Behaviour

### B1. The app-wide setting (`src/main/appSettings/store.ts`, `instance.ts`, `validate.ts`; `src/main/ipc/settings.ts`)

1. File `<CLAUNES_HOME>/app-settings.json` (`appSettingsFile()` = `join(paths.home(), 'app-settings.json')`), JSON object. Known key:
   `usageMeter: boolean`. Default `{ usageMeter: true }` (`DEFAULT_APP_SETTINGS`).
2. `loadAppSettings(file)`: missing file, unreadable file, invalid JSON, a non-object, or a non-boolean `usageMeter` → the default for that
   key. Never throws. Unknown keys are ignored on read.
3. `saveAppSettings(file, settings)`: reads the existing object (if valid; else `{}`), sets the known keys, keeps unknown keys, `mkdirSync`
   the folder, writes `${file}.tmp`, `renameSync` over the file. Pretty JSON with 2 spaces and a trailing newline. Throws on a write error.
4. `instance.ts`: `appSettings()` loads lazily once and caches; `setAppSettings(next)` saves first, then replaces the cache (a failed save
   leaves the cache and the file unchanged and rethrows).
5. `validate.ts` `parseSettingsChanges(raw: unknown): Partial<AppSettings>`: not a plain object → `Error('Settings changes must be an object')`;
   a key other than `usageMeter` → `Error('Unknown setting: <key>')`; `usageMeter` not a boolean → `Error('usageMeter must be true or false')`.
6. IPC group `settings` (`ipc/settings.ts`, `registerSettings()`): `get()` → `appSettings()`. `update(changes)` → `parseSettingsChanges`, merge
   onto `appSettings()`, `setAppSettings(next)`, then `getUsageMeter().setEnabled(next.usageMeter)`, then emit `settings:changed` with `next`,
   return `next`. No restart needed.
7. Settings screen (`SettingsScreen.tsx`): a new card after "Diagnostics", `aria-label="Usage meter"`: heading `Usage meter`, muted small text
   `Shows the 5-hour, weekly and per-model limits of the session's account above the message box. Off: no band and no usage requests.`,
   and `<label><input type="checkbox"> Show the usage meter</label>`. The box is disabled until `api.settings.get()` answered; a change calls
   `api.settings.update({ usageMeter })` and shows the returned value; a rejection shows `Could not save the setting: <message>` (message
   with the `Error invoking remote method …:` prefix stripped as `SessionView.report` does) in a `<p className="muted small">` under it. It
   also follows `settings:changed`.

### B2. The adapter (`src/main/usage/adapter.ts`; the SDK call in `src/main/sessions/sdkClient.ts`)

1. `realSdkClient.start` returns `usage: () => q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })`. This is
   the only occurrence of that name under `src/` (a test greps for it).
2. `parseUsage(raw: unknown): UsageParse`:
   - `raw` not an object → `{ kind: 'invalid' }`.
   - `raw.rate_limits_available === false` → `{ kind: 'unavailable' }`.
   - `raw.rate_limits_available !== true`, or `raw.rate_limits` not an object → `{ kind: 'invalid' }`.
   - Otherwise `{ kind: 'ok', windows }`, windows in this order: `five_hour` (key `five_hour`, label `5h`), `seven_day` (key `seven_day`,
     label `7d`), then each `model_scoped` entry in the server's order (key `model:<display_name>`, label `<display_name>`).
   - A window is skipped when it is missing, `null`, not an object, its `utilization` is not a finite number, or (model_scoped) its
     `display_name` is not a non-empty string. Duplicate `model_scoped` names: the first wins.
   - `percent` = `utilization` as given (no clamp; the bar clamps). `resetsAt` = `resets_at` when it is a string that `Date.parse` accepts,
     normalised with `new Date(x).toISOString()`; else `null`.
   - `seven_day_opus`, `seven_day_sonnet`, `seven_day_oauth_apps`, `extra_usage`, `session`, `subscription_type`, `behaviors` are ignored (P3).

### B3. Where the state lives

Main process, one `UsageMeter` (`src/main/usage/meter.ts`, singleton via `getUsageMeter()` in `src/main/usage/instance.ts`), state per
account id. The renderer never calls the SDK and never decides when to refresh. Nothing is persisted: figures exist only while a
process of that account runs in this app run.

### B4. The meter (`UsageMeter`, constants in `meter.ts`)

Constants: `USAGE_MIN_INTERVAL_MS = 60_000` (P1), `USAGE_CALL_TIMEOUT_MS = 15_000`, `USAGE_RESET_GRACE_MS = 5_000`.

1. `runStarted(sessionId, accountId, run)`: remembers the run (latest per account last). If the account has figures, re-emits them with the new
   `sessionIds`. Then `refresh(accountId, 'start')`. Runs are tracked even while disabled.
2. `runEnded(sessionId)`: forgets the run (unknown id: no-op). If the account has no run left: clears its timers, forgets its state (figures,
   `unavailable`, `lastCallAt`), and emits `{ accountId, usage: null }` when it had figures. Otherwise, if it has figures, emits them with
   the shorter `sessionIds`.
3. `refresh(accountId, reason)` (`reason`: `'start' | 'rate_limit' | 'turn_end' | 'reset' | 'enabled' | 'coalesced'`, logged only):
   returns at once when disabled, when the account has no run, or when it is marked `unavailable`. When a call is in flight: mark
   `again` and return. When `now < lastCallAt + USAGE_MIN_INTERVAL_MS`: if no throttle timer is set for the account, set one for the
   remaining time that calls `refresh(accountId, 'coalesced')`; return. Otherwise call (B4.4). So: at most one call per account per 60 s,
   and any number of triggers inside the window collapse into one trailing call.
4. The call: `lastCallAt = now`; the run is the account's most recently started live run; when it has no `usage` method, mark the account
   `unavailable` (no call). Otherwise `run.usage()` raced against `USAGE_CALL_TIMEOUT_MS`. When the answer arrives after `setEnabled(false)`,
   after the account lost its last run, or after a newer call started (a generation counter per account), it is dropped.
5. Results: `ok` with at least one window → figures `{ accountId, windows, fetchedAt: ISO now, sessionIds }`; emit when windows differ from
   the previous figures (deep compare of `key`, `label`, `percent`, `resetsAt`) or there were none. `ok` with no windows, `invalid`, a
   rejection or the timeout → figures cleared, emit `{ accountId, usage: null }` only when there were figures; log
   `log('debug', 'usage', 'usage unavailable', { accountId, reason })` with `reason` one of `empty`, `invalid`, `failed`, `timeout`
   (never the error text, never the response). `unavailable` → same as cleared plus the `unavailable` mark (no further calls until the
   account's last run ends, B4.2). No `warn`/`error` log and no notice in any of these cases.
6. After the result, when `again` is set: clear it and `refresh(accountId, 'coalesced')`.
7. Reset timer: after an `ok` result, clear the account's reset timer; take the earliest `resetsAt` later than now; set one timer at
   `resetsAt - now + USAGE_RESET_GRACE_MS` that calls `refresh(accountId, 'reset')`. One reset timer per account at most.
8. `setEnabled(false)`: clears every timer, emits `{ accountId, usage: null }` for each account that had figures, forgets all figures,
   `unavailable` marks and `lastCallAt`; in-flight answers are dropped (B4.4). `setEnabled(true)` from false: `refresh(accountId, 'enabled')`
   for each account with a live run (immediate: `lastCallAt` was forgotten). Same value again: no-op.
9. `get(accountId)`: the figures when enabled, else `null`. `dispose()`: clears every timer (tests).
10. No interval timer exists besides the throttle timer (B4.3) and the reset timer (B4.7), at most one of each per account and only while the
    account has a live run (P2).

### B5. Triggers from the session manager (`src/main/sessions/manager.ts`)

`SessionManagerDeps` gets `usage?: UsageHooks` (interface defined in `manager.ts`, like `HandoverDeps`). A private
`usageHook(fn: (u: UsageHooks) => void)` calls it in `try/catch`, logging `log('warn', 'sessions', 'usage hook failed', { error: String(e) })`;
a hook can never break a session. Exactly these calls:

1. `launch`: after `live.pumpDone = …` (and before the `refreshModels` line): `runStarted(summary.id, account.id, run)`.
2. `pump`: right after `live.run = null` at its end (664): `runEnded(live.summary.id)`.
3. `closeRun`: after `live.run = null`, only when there was a `run`: `runEnded(live.summary.id)`. (A run is ended once: `pump` returns early
   when `live.run !== run`.)
4. `onRateLimitEvent`: after the `log(...)` call, before `if (info['status'] !== 'rejected') return`: `refresh(accountId, 'rate_limit')` for
   every status. This is slice 22's single listener; nothing else listens to `rate_limit_event`. Slice 22's own handling is unchanged.
5. `onTurnResult`: after `this.denyPending(live, 'The turn ended')`: `refresh(accountId, 'turn_end')` for success and error alike.
   `accountId` in 4 and 5 is `live.summary.accountId`; when it is null or undefined the call is skipped.

### B6. The band text and look (`src/renderer/src/chat/usageBand.ts`, `UsageBand.tsx`, `chat.css`)

1. `usageBar(percent)`: `USAGE_BAR_WIDTH = 10`; filled = `Math.max(0, Math.min(10, Math.round((percent / 100) * 10)))`; `'█'.repeat(filled) + '░'.repeat(10 - filled)`.
2. `untilReset(resetsAt: string | null, nowMs: number)`: `''` for null; minutes = `Math.max(0, Math.round((Date.parse(resetsAt) - nowMs) / 60000))`;
   `≥ 1440` → `${Math.floor(m / 1440)}d${Math.floor((m % 1440) / 60)}h`; `≥ 60` → `${Math.floor(m / 60)}h${m % 60}m`; else `${m}m`.
3. `usageTone(percent)`: `>= 90` → `'failed'`, `>= 70` → `'warn'`, else `'ok'`.
4. `bandItems(usage, nowMs)`: per window `{ key, label, bar: usageBar(p), percentText: `${Math.round(p)}%`, reset: untilReset(...), tone }`.
5. `bandText(usage, nowMs)`: items joined with three spaces; each item `${label} ${bar} ${percentText}` plus ` ↻${reset}` when `reset` is
   not empty. Example for 24 %/1h32m, 60 %/2d17h, Fable 0 %/2d17h:
   `5h ██░░░░░░░░ 24% ↻1h32m   7d ██████░░░░ 60% ↻2d17h   Fable ░░░░░░░░░░ 0% ↻2d17h`.
6. `UsageBand({ usage })`: `<div className="usage-band" role="status" aria-label="Usage limits">`, one
   `<span className="usage-item">` per item containing `<span className="usage-label">{label}</span>`, a space,
   `<span className={`usage-bar tone-${tone}`}>{bar}</span>`, a space, `<span className="usage-pct">{percentText}</span>` and, when
   `reset`, `<span className="usage-reset"> ↻{reset}</span>`. Items are separated by CSS gap (`innerText` then shows the items on one line
   separated by whitespace; the smoke matches each item, not the separators).
7. The countdown: `UsageBand` keeps `now` in state, `setInterval` every `USAGE_TICK_MS = 30_000` updates it, cleared on unmount. No SDK or
   IPC call on a tick. A window whose reset has passed shows `↻0m` until main's reset refresh (B4.7) replaces it.
8. CSS (append to `chat.css`): `.chat .usage-band { display: flex; flex-wrap: wrap; gap: 4px 18px; margin: 0 0 6px; font: 12px/1.4 var(--c-mono); color: var(--c-muted); }`,
   `.chat .usage-label, .chat .usage-reset { color: var(--c-muted); }`, `.chat .usage-pct { color: var(--c-fg); }`,
   `.chat .usage-bar.tone-ok { color: var(--c-ok); }`, `.chat .usage-bar.tone-warn { color: var(--warn, #b5651d); }`,
   `.chat .usage-bar.tone-failed { color: var(--c-bad); }`.

### B7. When the band shows (`SessionView.tsx`, `useAccountUsage.ts`, `usageBand.ts` `visibleUsage`, `ChatPane.tsx`)

1. `useAccountUsage(accountId: AccountId | null): AccountUsage | null`: null for a null id; otherwise subscribes to `usage:changed` first,
   then asks `api.usage.get(accountId)`. An event for this account sets the state and marks the answer of `get` as stale (ignored when it
   arrives later). Changing `accountId` resets to null and starts over. A rejected `get` leaves null and logs nothing.
2. `visibleUsage(usage, sessionId)`: `null` when `usage` is null, has no windows, or `usage.sessionIds` does not include `sessionId`; else
   `usage`.
3. So: no band when the setting is off (main answers null and emits null), for API key / Bedrock / Vertex accounts (`unavailable`), when the
   call failed, timed out or returned no windows, for a session whose own process does not run (never sent, from an earlier app run, Done),
   and in the archive replay (`readOnly` renders no footer). Sessions of one account that all run show the same figures.
4. `SessionView` passes `usage={visibleUsage(useAccountUsage(summary.accountId ?? null), id)}` to `ChatPane`. `ChatPane` gets the optional
   prop `usage?: AccountUsage | null` and renders `{usage && <UsageBand usage={usage} />}` inside `.chat-column`, directly before
   `<Composer …/>`. `ArchiveBrowser` and `ChatFixtureRoute` are not changed.
5. Slice 22's banner (`.ho-banner`, top of the session) and the band can show together after a rejection; the band then reads the refreshed
   window (for example `5h ██████████ 100%`). Neither hides the other.
6. waldo's `usage-meter` mod is not disabled: inside a Claunes session it has no client to draw for (verification table), so there is never
   a second band.

### B8. Fakes (`tests/fakes/fakeSdk.ts`, `src/main/sessions/fakeMessages.ts`, `src/main/sessions/devFakeSdk.ts`)

1. `fakeMessages.ts`: `usageResponse(rateLimits: FakeRateLimits | null): unknown` returns `{ session: { total_cost_usd: 0, total_api_duration_ms: 0,
   total_duration_ms: 0, total_lines_added: 0, total_lines_removed: 0, model_usage: {} }, subscription_type: rateLimits ? 'max' : null,
   rate_limits_available: rateLimits !== null, rate_limits: rateLimits, behaviors: null }`.
2. `FakeRun`: `usageResponse: unknown = null`, `usageQueries = 0`, `usageError: Error | null = null`, `usageGate: Promise<void> | null = null`;
   `async usage()` increments `usageQueries`, awaits `usageGate` when set, throws `usageError` when set, returns `usageResponse`. Not in `calls`.
3. Dev fake: exported `FAKE_USAGE = { fiveHour: 24, sevenDay: 60, fable: 0, fiveHourResetMin: 92, weekResetMin: 3900 }` (3900 min = 2d17h).
   The handle gets `usage: async () => usageResponse({ five_hour: { utilization: limited ? 100 : 24, resets_at: iso(now + 92 min) },
   seven_day: { utilization: 60, resets_at: iso(now + 3900 min) }, model_scoped: [{ display_name: 'Fable', utilization: 0, resets_at: iso(now + 3900 min) }] })`
   with `now = Date.now()` at the call; `limited` is a `let` per run set to `true` in the `usage limit` branch. Header comment gets the line
   `usage()                -> 5h 24 % (100 % after "usage limit"), 7d 60 %, Fable 0 % (slice 27)`.

### B9. Probe PU-1 (`scripts/probe-usage.ts`; written by the coder at step 1, run by waldo as M1)

Header in the style of `scripts/probe-account-handover.ts` (bundle with rolldown into `out/probe/usage.mjs`; refuses a config dir that
overlaps `~/.claude` or `~/.claunes`). Args: `<configDir> <work> [model]` (default `haiku`). Starts one `query` with
`env: buildSessionEnv(...)` for that config dir, `cwd: <work>`, prompt `Reply with the single word OK.`; calls
`usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })` (a) right after the `system/init` message, while the turn
runs, and (b) after the `result`. Prints only structure, never tokens, ids or emails: elapsed ms per call; `rate_limits_available`; the keys of
`rate_limits` present and non-null; per window `typeof utilization`, whether `0 <= utilization <= 100`, whether `resets_at` parses as ISO;
the `model_scoped` `display_name`s; whether `behaviors` is null; and for every `rate_limit_event` its `status`, `rateLimitType`,
`typeof utilization` and value range. PASS/FAIL lines: call (a) answers; call (b) answers; `behaviors === null`; `five_hour` and `seven_day`
have numeric utilization in 0..100; a `model_scoped` row exists (records its labels; FAIL is not fatal, it only means no Fable row on that
plan). Exit 1 only when (a) or (b) fails.

## Interfaces

```ts
// src/shared/contracts.ts (add only)
/** Decision 104: app-wide settings, not per profile or account. Stored in `<CLAUNES_HOME>/app-settings.json`. */
export interface AppSettings {
  /** Usage band above the composer and its usage requests. Default true. */
  usageMeter: boolean
}
/** Decision 104: one plan window of an account, as the band shows it. */
export interface UsageWindow {
  /** `five_hour`, `seven_day` or `model:<display_name>`. */
  key: string
  /** `5h`, `7d`, or the server's label (e.g. `Fable`). */
  label: string
  /** 0-100 as the SDK reports it; not clamped. */
  percent: number
  resetsAt: IsoDate | null
}
/** Decision 104: the figures of one account, shared by its sessions. */
export interface AccountUsage {
  accountId: AccountId
  windows: UsageWindow[]
  fetchedAt: IsoDate
  /** Sessions of this account whose process runs now; only they show the band. */
  sessionIds: SessionId[]
}
// in ClaunesApi:
  /** Decision 104. */
  settings: {
    get(): Promise<AppSettings>
    /** Validates (`Unknown setting: <key>`, `usageMeter must be true or false`), saves, applies at once, emits `settings:changed`. */
    update(changes: Partial<AppSettings>): Promise<AppSettings>
  }
  /** Decision 104. */
  usage: {
    /** The account's current figures; null when the meter is off, nothing is known, or no process of the account runs. Never calls the SDK. */
    get(accountId: AccountId): Promise<AccountUsage | null>
  }
// in ClaunesEvents:
  /** Decision 104. */
  'settings:changed': AppSettings
  /** Decision 104: new figures for an account, or null when they went away. */
  'usage:changed': { accountId: AccountId; usage: AccountUsage | null }
```

```ts
// src/shared/ipc.ts: API_GROUPS gains 'settings' and 'usage' (append, keep the order)
export const API_GROUPS = ['diagnostics', 'accounts', 'profiles', 'sessions', 'archive', 'settings', 'usage'] as const …
```

```ts
// src/main/sessions/sdkClient.ts
export interface SdkQueryHandle {
  // … unchanged …
  /** Slice 27: the plan usage of the run's login (`get_usage`, experimental). Optional: handles without it show no band. */
  usage?(): Promise<unknown>
}

// src/main/sessions/manager.ts
export type UsageRefreshReason = 'start' | 'rate_limit' | 'turn_end' | 'reset' | 'enabled' | 'coalesced'
/** Slice 27: what the usage meter needs from the manager. Real implementation: `src/main/usage/meter.ts`. */
export interface UsageHooks {
  runStarted(sessionId: SessionId, accountId: AccountId, run: Pick<SdkQueryHandle, 'usage'>): void
  runEnded(sessionId: SessionId): void
  refresh(accountId: AccountId, reason: UsageRefreshReason): void
}
// SessionManagerDeps:
  /** Slice 27 (decision 104): the usage meter. Without it nothing is measured. */
  usage?: UsageHooks
```

```ts
// src/main/usage/adapter.ts
export type UsageParse = { kind: 'ok'; windows: UsageWindow[] } | { kind: 'unavailable' } | { kind: 'invalid' }
export function parseUsage(raw: unknown): UsageParse

// src/main/usage/meter.ts
export const USAGE_MIN_INTERVAL_MS = 60_000
export const USAGE_CALL_TIMEOUT_MS = 15_000
export const USAGE_RESET_GRACE_MS = 5_000
export interface UsageMeterDeps {
  enabled: boolean
  emit(payload: ClaunesEvents['usage:changed']): void
  now?: () => number            // default Date.now
  minIntervalMs?: number        // default USAGE_MIN_INTERVAL_MS
  callTimeoutMs?: number        // default USAGE_CALL_TIMEOUT_MS
}
export class UsageMeter implements UsageHooks {
  constructor(deps: UsageMeterDeps)
  runStarted(sessionId: SessionId, accountId: AccountId, run: Pick<SdkQueryHandle, 'usage'>): void
  runEnded(sessionId: SessionId): void
  refresh(accountId: AccountId, reason: UsageRefreshReason): void
  get(accountId: AccountId): AccountUsage | null
  setEnabled(enabled: boolean): void
  dispose(): void
}

// src/main/usage/instance.ts
export function getUsageMeter(): UsageMeter   // lazily: new UsageMeter({ enabled: appSettings().usageMeter, emit: (p) => emitEvent(() => BrowserWindow.getAllWindows(), 'usage:changed', p) })

// src/main/appSettings/store.ts
export const DEFAULT_APP_SETTINGS: AppSettings
export function appSettingsFile(env?: NodeJS.ProcessEnv): string
export function loadAppSettings(file: string): AppSettings
export function saveAppSettings(file: string, settings: AppSettings): void
// src/main/appSettings/instance.ts
export function appSettings(): AppSettings
export function setAppSettings(next: AppSettings): void
// src/main/appSettings/validate.ts
export function parseSettingsChanges(raw: unknown): Partial<AppSettings>

// src/main/ipc/settings.ts, src/main/ipc/usage.ts
export function registerSettings(): void
export function registerUsage(): void   // get(accountId): non-empty string else Error('accountId must be a non-empty string'); returns getUsageMeter().get(accountId)

// src/main/sessions/fakeMessages.ts
export interface FakeWindow { utilization: number | null; resets_at: string | null }
export interface FakeRateLimits { five_hour?: FakeWindow | null; seven_day?: FakeWindow | null; model_scoped?: (FakeWindow & { display_name: string })[] }
export function usageResponse(rateLimits: FakeRateLimits | null): unknown

// src/renderer/src/chat/usageBand.ts
export const USAGE_BAR_WIDTH = 10
export const USAGE_TICK_MS = 30_000
export type UsageTone = 'ok' | 'warn' | 'failed'
export interface BandItem { key: string; label: string; bar: string; percentText: string; reset: string; tone: UsageTone }
export function usageBar(percent: number): string
export function untilReset(resetsAt: string | null, nowMs: number): string
export function usageTone(percent: number): UsageTone
export function bandItems(usage: AccountUsage, nowMs: number): BandItem[]
export function bandText(usage: AccountUsage, nowMs: number): string
export function visibleUsage(usage: AccountUsage | null, sessionId: SessionId): AccountUsage | null
// src/renderer/src/chat/useAccountUsage.ts
export function useAccountUsage(accountId: AccountId | null): AccountUsage | null
// src/renderer/src/chat/UsageBand.tsx
export function UsageBand({ usage }: { usage: AccountUsage }): React.JSX.Element
```

## Decisions

Followed: 5 (SDK in main), 43 (land on main), 62 (limits belong to an account), 65 (never `~/.claude`: the meter only uses runs the manager
started through `accountFor`), 76 (no process before the first send), 80 (nothing new on the command line), 86 (roles), 90 and 91 P11
(slice 22's `rejected` handling stays as it is), **102** (built-in band instead of mods; one app-wide setting, default on).

Answered at release: all as recommended (decision 106).

- **P1. Call frequency.** Recommended: at most one usage call per account per 60 s, triggers inside the window collapse into one trailing
  call (B4.3). Alternative: 30 s (fresher after a burst of turns, twice the calls) or 120 s. Why: `rate_limit_event` may arrive on every
  API response (frequency unrecorded until PU-1), and parallel sessions on one account would otherwise each call at turn end.
- **P2. No periodic poll.** Recommended: no timer besides the throttle and one reset-time refresh per account (B4.7); usage spent on another
  device or on claude.ai shows up at the next trigger. Alternative: a 5-minute poll per account while a process runs.
- **P3. Which windows.** Recommended: `5h`, `7d` and every `model_scoped` row under the server's label (today the Fable row), like the mod;
  no `seven_day_opus`/`seven_day_sonnet`/`extra_usage`. Alternative: only a `model_scoped` row labelled exactly `Fable`, or also Opus/Sonnet.
- **P4. Does M1 (PU-1 on a real account) block landing?** Recommended: no. The adapter follows the published types and hides the band on
  anything else, so a wrong guess costs a missing row, not an error; M1 results go into `docs/SDK-FACTS.md` when waldo runs them, and a
  contradiction (no `model_scoped`, a 0-1 scale) comes back as a fix. Alternative: block landing until M1 passed.

## Tests (Red first)

`tests/usageAdapter.test.ts` (no SDK, fixtures from `usageResponse`):
1. A full answer (five_hour 24/ISO, seven_day 60/ISO, model_scoped `[Fable 0]`) → `kind 'ok'`, windows `five_hour/5h`, `seven_day/7d`, `model:Fable/Fable` in that order with those percents and ISO `resetsAt`.
2. `usageResponse(null)` → `{ kind: 'unavailable' }`.
3. `42`, `null`, `{}`, `{ rate_limits_available: true, rate_limits: null }` → `{ kind: 'invalid' }` each.
4. five_hour `utilization: null` → no `five_hour` window; seven_day `resets_at: null` → window with `resetsAt: null`; `resets_at: 'soon'` → `null`.
5. `seven_day_opus`, `seven_day_sonnet`, `extra_usage` present → not in windows; `model_scoped` missing → two windows; an entry with `display_name: ''` → skipped; two `Fable` rows → one.
6. `utilization: 130` → `percent: 130`.
7. Source guard: walk `src/` (fs, no glob dependency); exactly one file contains `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET`, and it is `src/main/sessions/sdkClient.ts`, with `skipBehaviors: true` on that line.

`tests/usageMeter.test.ts` (`vi.useFakeTimers()`, `now: () => Date.now()`, runs are `{ usage: vi.fn() }` resolving `usageResponse(...)`, emits collected):
8. `runStarted('s1','a1',run)` → `usage` called once at once; after flush `get('a1')` has 3 windows and `sessionIds ['s1']`; one emit with that usage.
9. `refresh('a1','turn_end')` twice within 60 s → still 1 call; advance 60 s → exactly 2 calls total.
10. `refresh` while the first call's promise is pending → after it resolves and 60 s pass, exactly one more call (not two).
11. `runStarted('s2','a1',run2)` 1 s after s1 → no immediate call; `get('a1').sessionIds` is `['s1','s2']` after the emit; the trailing call uses `run2`.
12. Accounts `a1` and `a2` → one immediate call each.
13. Answer `usageResponse(null)` → `get` null, no emit with usage; `refresh` after 60 s → no new call; `runEnded` of the last run, then `runStarted` again → a call.
14. `usage` rejects after a successful answer → emit `{ accountId: 'a1', usage: null }`, `get` null, no throw.
15. `usage` never settles → after 15 s the account reads null; after 60 s a `refresh` calls again.
16. `runEnded('s1')` as the last run → emit null; `vi.getTimerCount() === 0`.
17. `runEnded('s1')` with s2 still running → emit with `sessionIds ['s2']`.
18. `setEnabled(false)` → emit null for a1; `get` null; `refresh`/`runStarted` → no call; a pending answer resolving afterwards → no emit.
19. `setEnabled(true)` after 18 with s1 still tracked → one immediate call.
20. Constructed with `enabled: false` → `runStarted` makes no call; `get` null.
21. A run without `usage` → no call, `get` null; later `refresh` → still no call.
22. A second answer with identical windows → no second emit.
23. five_hour `resets_at` now + 10 min → advancing 10 min + 5 s triggers exactly one call (beyond the interval).

`tests/usageSessions.test.ts` (`createHarness(..., ..., { usage: recorder })`, the recorder records calls):
24. `manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })` → `runStarted(s.id, 'a1', run)` once, `run` is `h.runs.at(-1)`.
25. `run.emit(rateLimitEvent(id, { status: 'allowed' }))` → `refresh('a1','rate_limit')`; with `status: 'rejected'` → `refresh` too AND `usageLimit` still set as in `sessionsUsageLimit.test.ts`.
26. `resultSuccess` → `refresh('a1','turn_end')`; `resultError` → `refresh('a1','turn_end')`.
27. `markDone` of an idle session → `runEnded(s.id)` once; `run.end()` (stream end) on another session → `runEnded` once for it; `quitAll` → `runEnded` for each live one.
28. A recorder whose methods throw → start, the turn, the rejected event and Done behave exactly as without it (status, `usageLimit`, notices).
29. Without a `usage` dep → no error anywhere (the existing harness tests stay green).

`tests/appSettings.test.ts` (temp dir):
30. No file → `{ usageMeter: true }`; `not json` → default; `{"usageMeter":"no"}` → default; `{"usageMeter":false}` → false; `[]` → default.
31. `saveAppSettings(file, { usageMeter: false })` over `{"other":1}` → file is `{"other":1,"usageMeter":false}` (2-space JSON, trailing newline), no `.tmp` left.
32. `parseSettingsChanges({ usageMeter: false })` → same; `{ usageMeter: 'x' }` → throws `usageMeter must be true or false`; `{ foo: true }` → throws `Unknown setting: foo`; `null` → throws `Settings changes must be an object`.

`tests/usageBand.test.ts` (pure helpers):
33. `usageBar`: 0 → `░░░░░░░░░░`, 34 → `███░░░░░░░`, 100 and 130 → `██████████`, -5 → `░░░░░░░░░░`.
34. `untilReset` with now `2026-10-12T10:00:00Z`: `12:10` → `2h10m`; `2026-10-15T13:00` → `3d3h`; `10:05` → `5m`; `09:00` → `0m`; null → `''`.
35. `usageTone`: 69 → ok, 70 → warn, 89.6 → warn, 90 → failed.
36. `bandText` for 24 %/now+92 min, 60 %/now+3900 min, Fable 0 %/now+3900 min → exactly `5h ██░░░░░░░░ 24% ↻1h32m   7d ██████░░░░ 60% ↻2d17h   Fable ░░░░░░░░░░ 0% ↻2d17h`; with `resetsAt: null` the item has no ` ↻`.
37. `visibleUsage`: null → null; `sessionIds` without the id → null; `windows: []` → null; with the id → the same object.

`tests/overviewDevFakeSdk.test.ts` (append):
38. A dev-fake run's `usage()` → `parseUsage` gives `5h` 24, `7d` 60, `Fable` 0; after a turn with `usage limit`, `5h` is 100.

**Named mutation:** in `UsageMeter.refresh`, remove the `lastCallAt + minIntervalMs` check (call on every trigger) → test 9 fails
(3 calls instead of 1 before the advance). Show the failure, then revert.

## Smoke

Fake SDK, scratch home, test copy, no login:

```sh
export CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1
mkdir -p "$CLAUNES_HOME/work"
scripts/smoke.sh 9347
```

With `node scripts/eval-window.mjs 9347 '<expr>'`:

1. `window.claunes.accounts.create({ label: 'Test-A' })` → `id`; `window.claunes.profiles.create({ name: 'Test-One', color: '#d97757', icon: 'T', accountId: id })`
   → `profileId`; `window.claunes.sessions.start({ profileId, projectPath: '<CLAUNES_HOME>/work', firstMessage: 'hello' })`.
2. `document.querySelector('.sp-session').click()`, wait 3 s, read `document.querySelector('.usage-band')?.innerText`: matches
   `/5h\s+██░░░░░░░░\s+24%\s+↻1h3[012]m/`, `/7d\s+██████░░░░\s+60%\s+↻2d1[67]h/` and `/Fable\s+░░░░░░░░░░\s+0%\s+↻2d1[67]h/`;
   `document.querySelector('.usage-bar.tone-ok')` is not null.
3. `await window.claunes.settings.update({ usageMeter: false })` → `{ usageMeter: false }`; after 1 s `document.querySelector('.usage-band') === null`;
   `cat "$CLAUNES_HOME/app-settings.json"` shows `"usageMeter": false`.
4. `await window.claunes.settings.update({ usageMeter: true })`; after 2 s the band is back (step 2 regexes).
5. `window.claunes.sessions.send(<id>, 'please hit the usage limit')`, wait 65 s (P1 throttle), read again: `/5h\s+██████████\s+100%/` and
   `.usage-bar.tone-failed` exists; the slice 22 banner `Out of usage on Test-A` is also there.
6. Click Settings in the sidebar (`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Settings').click()`); the
   body text holds `Usage meter` and `Show the usage meter`, and the checkbox is checked.
7. Mark the session Done (`window.claunes.sessions.markDone(<id>)`), reopen it from Done: no `.usage-band`.

Stop the app by the pid `smoke.sh` printed; never another pid.

### Manual steps for waldo

- **M1 (PU-1, P4 decides whether it blocks landing):** with a logged-in `Test-*` account on a plan with Fable, in a scratch home (never
  `~/.claude`, never the real `~/.claunes`): bundle and run `scripts/probe-usage.ts` as its header says; paste the PASS/FAIL lines and
  the printed structure to the session for `docs/SDK-FACTS.md`. Costs one tiny `haiku` turn.
- **M2 (after landing):** in a test copy with that logged-in `Test-*` account: start a session, send one message, compare the band with
  `/usage` in a terminal `claude` on the SAME test config dir (`CLAUDE_CONFIG_DIR=<scratch>/accounts/<id>/claude claude`, then `/usage`):
  same 5h, 7d and Fable percentages (±1) and reset times.

## Files

Owned (new): `src/main/usage/{adapter,meter,instance}.ts`, `src/main/appSettings/{store,instance,validate}.ts`, `src/main/ipc/{settings,usage}.ts`,
`src/renderer/src/chat/{UsageBand.tsx,usageBand.ts,useAccountUsage.ts}`, `scripts/probe-usage.ts`,
`tests/{usageAdapter,usageMeter,usageSessions,usageBand,appSettings}.test.ts`.

Edits to files of other slices, one concern each:

- `src/shared/contracts.ts`: add `AppSettings`, `UsageWindow`, `AccountUsage`, the `settings` and `usage` groups, the two events (add only).
- `src/shared/ipc.ts`: append `'settings', 'usage'` to `API_GROUPS`.
- `src/main/ipc/index.ts`: two imports (in group order) and `registerSettings()`, `registerUsage()` after `registerArchive()`.
- `src/main/sessions/sdkClient.ts`: the optional `usage?()` on `SdkQueryHandle` and the one `usage:` line in `realSdkClient`.
- `src/main/sessions/manager.ts`: `UsageRefreshReason`, `UsageHooks`, the `usage?` dep, `usageHook`, the five calls of B5. Nothing else.
- `src/main/sessions/singleton.ts`: one import and `usage: getUsageMeter(),` in the deps.
- `src/main/sessions/fakeMessages.ts`: `FakeWindow`, `FakeRateLimits`, `usageResponse`.
- `src/main/sessions/devFakeSdk.ts`: the header line, `FAKE_USAGE`, `limited`, the `usage` method.
- `tests/fakes/fakeSdk.ts`: the four `usage*` members of `FakeRun`.
- `tests/overviewDevFakeSdk.test.ts`: test 38.
- `src/renderer/src/chat/ChatPane.tsx`: the `usage` prop and the `UsageBand` element (B7.4). `chat.css`: the B6.8 rules appended.
- `src/renderer/src/overview/SessionView.tsx`: the two imports and the `usage=` prop (B7.4).
- `src/renderer/src/shell/SettingsScreen.tsx`: the Usage meter card (B1.7).
- `docs/SDK-FACTS.md`: append "Usage meter (slice 27; read from types and `sdk.mjs`, SDK 0.3.318)" with the first five rows of the verification
  table; M1 results later.
- `README.md`: one sentence where the chat is described: "Above the message box a band shows the plan limits of the session's account (5-hour,
  weekly, per model, with the time to reset); Settings → Usage meter turns it off."
- `docs/slices/STATUS.md` (row 27 only), `docs/slices/README.md` (row 27 only).

Not touched: `src/preload/**`, `Composer.tsx`, `ArchiveBrowser.tsx`, `ChatFixtureRoute.tsx`, slice 22's `usageLimit.ts`, `handover/**`,
`needsMe.ts`, `notifications.json` handling, `package.json` (no new dependency), anything under `~/.claude`.

## Done when

README rules 1-5: Red (tests 1-38 failing for the right reason), Green, the named mutation shown failing and reverted, `npm test`,
`npm run typecheck`, `npm run build`, the smoke above passed (outputs in the commit body); `docs/SDK-FACTS.md` appended; `STATUS.md` row 27;
the review by `claunes-reviewer` returned `LAND`; landed on `main` with "Slice 27" in the title. The final report lists M1 and M2.

## Sonnet-codeable checklist (the spec agent ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every open choice is a `P<n>` with a recommendation, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
  (The usage call's shape is read from `sdk.d.ts`/`sdk.mjs` and goes into `SDK-FACTS.md` at step 1; its live values are PU-1, written at
  step 1 and run by waldo, M1.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
