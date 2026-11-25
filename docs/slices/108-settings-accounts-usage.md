---
slice: 108
title: Usage in the Settings accounts list
parts: 108
depends: 49, 60, 103
owns.108: src/renderer/src/usage/AccountRowUsage.tsx, src/renderer/src/usage/rowUsageRules.ts, src/renderer/src/usage/useUsageStatuses.ts, tests/settingsAccountsUsage.test.ts, tests/settingsAccountsUsageView.test.ts
edits.108: src/renderer/src/shell/SettingsAccountsCards.tsx, src/renderer/src/usage/UsageRing.tsx, src/renderer/src/usage/usage.css
---

# Slice 108: Usage in the Settings accounts list

`queued`. Depends on: 49 (usage on the account screen, `usage.fetch` / `usage.status`), 60 (usage rings), 103 (Profiles and
Accounts under Settings). Decisions: 104, 390-405, 563-570, 1174; released as 1242-1251 (P1-P10); revises 390. Owns: see the frontmatter. Renderer only.

## Goal

Opening Settings shows, in every row of the Accounts card, that account's current plan limits as the small usage rings of the right
panel (5h, 7d, model / Premium / the Codex window), fetched on open for every logged-in account at once, plus one refresh icon for
all rows. You see all accounts' usage on one screen without clicking through them.

Out of scope: usage in the Profiles card (P4), any main-process or contract change, a new fetch path, polling (decision 393 stands),
the account and profile screens' Usage card (unchanged), the right panel (unchanged), a visible `Updated` line in the rows (P6).

## Verified against the code (2026-11-25, 1eedd85)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The Accounts card maps `sortedAccounts(state.accounts)` to a `<button className="profile-row">` per account: `row-text` (label, `ProviderTag`, `row-sub` meta), optional `changed` pill, `AuthBadge` | `src/renderer/src/shell/SettingsAccountsCards.tsx:45-82` | The rings go inside the button between `row-text` and the `changed` pill / `AuthBadge` (P8) |
| The card head is `<div className="card-head"><h3>Accounts</h3><button className="button" …>+ Add account</button></div>` | `SettingsAccountsCards.tsx:49-54` | The refresh icon goes in the head, left of `+ Add account` (P3) |
| `.profile-row` is `display: flex; align-items: center; gap: 9px`; `.row-text` is `flex: 1; min-width: 0` | `src/renderer/src/styles.css:194-206`, `styles.css:670-676` | The ring block is `flex: none` and sits right of the text; the text keeps shrinking with ellipsis |
| `usage.fetch(accountId, 'open' \| 'refresh')` and `usage.status(accountId)` exist; `usage:status` event carries `{ accountId, status }` | `src/shared/contracts.ts:864-866`, `contracts.ts:960` | No contract change; the card uses these only |
| One runless ask covers Claude, Codex (short `codex app-server`) and Copilot (short runtime) accounts | `src/main/sessions/singleton.ts:178-200` | The same call works for every provider row |
| `fetch`: nothing when the meter is off or main thinks the account is not logged in; `open` skips figures younger than 60 s; `refresh` always asks (trailing call inside 60 s) | `src/main/usage/meter.ts:127-136` | Fetch on open for all rows is cheap on a reopen within 60 s (decision 399) |
| `status`: `off` when the meter is off; `loading` for an account never asked; `figures` with `refreshing` and `lastRefreshFailed`; `unavailable`; `failed` | `meter.ts:139-148`, `contracts.ts:687` | Drives the row body (B2) and the icon's busy state (B4) |
| Main's logged-in test is `getAccount(id)?.lastAuthState === 'logged_in'` | `src/main/usage/instance.ts:16` | The renderer still gates on `authStateOf` (as `UsageCard`), so a row shows nothing for an account that is not logged in |
| `UsageCard` fetches `open` in an effect keyed on `[account.id, wantFetch]` where `wantFetch = shouldFetch(authState, status)`, and ticks `now` every `USAGE_TICK_MS` | `src/renderer/src/usage/UsageCard.tsx:68-83`, `usageCardRules.ts:35-37` | Same rule per row; same tick in the card |
| `useUsageStatus(accountId)` subscribes to `usage:status` first, then asks `usage.status`; an event before the answer wins | `src/renderer/src/usage/useUsageStatus.ts:10-36` | `useUsageStatuses` does the same for a list of ids |
| `updatedText(fetchedAt, nowMs)` gives `Updated 14:32` / `Updated 6 Nov 14:32` | `src/renderer/src/usage/usageCardRules.ts:6-13` | Used for the tooltip line (P6) |
| `UsageRing({ window, nowMs })` renders `.usage-ring-item` with `title={ringTitle(window)}`, the 44 px SVG, label, `%`, short reset | `src/renderer/src/usage/UsageRing.tsx:5-24` | Reused unchanged in size (P7); gets an optional `titleSuffix` prop for the tooltip line |
| The panel maps `usage.windows` in order to `UsageRing` inside `.usage-rings` | `src/renderer/src/usage/UsageSection.tsx:38-43` | Same order in the rows |
| `.usage-rings` is `display: flex; flex-wrap: wrap; gap: 10px 12px; margin-top: 8px`; ring item 64 px wide, ring 44 px | `src/renderer/src/usage/usage.css:24-35` | The row block uses its own class without the top margin |
| `UiIcon({ name, spin })` with `name="refresh"`; the Usage card's button is `className="button icon"` with `aria-label` and `title` | `src/renderer/src/icons/UiIcon.tsx:41`, `UsageCard.tsx:28-30` | The refresh-all icon copies that markup |
| `USAGE_TICK_MS = 30_000` | `src/renderer/src/usage/usageModel.ts:6` | Countdown tick; never calls IPC |
| View tests render with `renderToStaticMarkup` and mock `lib/api` | `tests/usageCardView.test.ts:1-8` | Same pattern for `settingsAccountsUsageView.test.ts` |
| Existing source test of the Settings cards | `tests/settingsAccountsCards.test.ts:25-30` | Must stay green (`+ Add account`, `No accounts yet.`) |
| Fakes answer usage: fake SDK 5h 24 %, 7d 60 %, Fable 0 %; fake Codex one 30-day window; fake Copilot `getQuota` | `src/main/sessions/devFakeSdk.ts:24`, `src/main/codex/devFakeCodex.ts:22`, `src/main/copilot/devFakeCopilot.ts:75` | Smoke shows rings for all three providers |
| `node scripts/slice-queue.mjs next --parallel 4 --json` | `{"start":["107"],…}` | 107 edits the sidebar only; no shared file with this slice |

## Behaviour

### B1. Which rows get usage (`AccountsCard`, `SettingsAccountsCards.tsx`)

1. A row shows usage only when `authStateOf(account, state.authByAccount) === 'logged_in'` and its status is known and not `off`
   (decisions 394, 396). Otherwise the row renders exactly as today, and nothing is fetched for it.
2. The Profiles card is unchanged (P4).

### B2. The row block (`AccountRowUsage`, `src/renderer/src/usage/AccountRowUsage.tsx`)

Rendered inside the row's `<button className="profile-row">`, after the `row-text` span and before the `changed` pill and the
`AuthBadge`. Root: `<span className="account-row-usage">`. Clicking it opens the account screen like the rest of the row (P8); it has
no click handler of its own.

| Status | Content (literal) |
|---|---|
| `loading` | `<span className="muted small">Loading…</span>` |
| `unavailable` | `<span className="muted small">No plan limits</span>` |
| `failed` | `<span className="muted small">Usage unavailable</span>` |
| `figures` | one `UsageRing` per `usage.windows` entry, in that order, each with `titleSuffix` (B3) |
| `off` or `null` | nothing (the component returns `null`) |

Rule function: `rowUsageBody(status)` in `rowUsageRules.ts` (Interfaces). Ring size unchanged (44 px ring, 64 px item, P7); four or
more windows wrap inside the block (decision 565).

### B3. Tooltip freshness (P6)

1. `rowTitleSuffix(status, nowMs)`: for `figures`, `updatedText(status.usage.fetchedAt, nowMs)`, plus `\nRefresh failed.` when
   `lastRefreshFailed`; for any other status `undefined`.
2. `UsageRing` gets an optional prop `titleSuffix?: string`; its `title` becomes `ringTitle(window)` when absent, else
   `` `${ringTitle(window)}\n${titleSuffix}` ``. The right panel passes nothing and is unchanged.
3. No visible `Updated` line in the rows.

### B4. Fetch on open (P2)

1. `AccountsCard` reads all statuses with `useUsageStatuses(ids)` for `ids = sortedAccounts(state.accounts).map((a) => a.id)`.
2. For each account, `wantFetch = shouldFetch(authStateOf(account, state.authByAccount), statuses[account.id] ?? null)` (the existing
   rule of `usageCardRules.ts`).
3. One effect keyed on the string `fetchKey = ids.filter(wantFetch).join(',')`: for every id in it that was not in the previous
   `fetchKey` (held in a `useRef<Set<AccountId>>`), call `api.usage.fetch(id, 'open').catch(() => undefined)`; then store the current
   set. So every wanted account is asked once on mount, all at once (no queue), and again when it becomes wanted (logged in, meter
   switched on). Main skips figures younger than 60 s (decision 399).
4. The card ticks `now` every `USAGE_TICK_MS` with `setInterval` (cleared on unmount); a tick never calls IPC.

### B5. The refresh-all icon (P3, P5)

1. Rendered in the card head, directly before `+ Add account`, only when `refreshAllState(...)` says `visible`: at least one
   logged-in account has a status that is not `null` and not `off`.
2. Markup as the Usage card: `<button className="button icon" onClick=… disabled={busy} aria-label={label} title={label}><UiIcon name="refresh" spin={busy} /></button>`.
   `label` is `Refresh usage`, or `Refreshing usage…` while `busy`.
3. `busy`: any logged-in account with status `loading`, or `figures` with `refreshing: true`.
4. Click: `api.usage.fetch(id, 'refresh').catch(() => undefined)` for every logged-in account whose status is not `null` and not `off`.
5. Known edge: if main thinks an account is not logged in while the renderer shows `logged_in`, main never answers and that row stays
   `Loading…`, keeping the icon disabled. Same behaviour as the account screen's card today; not fixed here.

### B6. CSS (`src/renderer/src/usage/usage.css`, append only)

`.account-row-usage { display: flex; flex: none; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 6px 8px; max-width: 280px; }`.
Themed variables only, no literal colours. No change to `.profile-row` in `styles.css`.

## Interfaces

```ts
// src/renderer/src/usage/rowUsageRules.ts  (name chosen so it never collides with AccountRowUsage.tsx on a case-insensitive disk)
import type { AccountId, AccountUsageStatus, AuthState } from '../../../shared/contracts'
export function rowUsageBody(status: AccountUsageStatus | null): 'none' | 'loading' | 'unavailable' | 'failed' | 'figures'
export function rowTitleSuffix(status: AccountUsageStatus | null, nowMs: number, locale?: string, timeZone?: string): string | undefined
export interface RowUsageInput { accountId: AccountId; authState: AuthState; status: AccountUsageStatus | null }
export function refreshAllState(rows: RowUsageInput[]): { visible: boolean; busy: boolean; targets: AccountId[] }
// targets = logged-in ids with a status that is not null and not off, in input order
export type StatusMap = Record<AccountId, AccountUsageStatus | null>
/** A `usage:status` event: a new map with that id set, or the same object when the id is not in `ids`. */
export function mergeStatusEvent(held: StatusMap, payload: { accountId: AccountId; status: AccountUsageStatus }, ids: AccountId[]): StatusMap
/** A `usage.status` answer: ignored (same object) when an event for that id was already seen. */
export function mergeStatusAnswer(held: StatusMap, accountId: AccountId, answer: AccountUsageStatus, eventSeen: ReadonlySet<AccountId>): StatusMap
/** B4.3: ids in `wanted` that were not in `previous`, in `wanted` order. */
export function newFetchIds(previous: ReadonlySet<AccountId>, wanted: AccountId[]): AccountId[]

// src/renderer/src/usage/useUsageStatuses.ts
export function useUsageStatuses(accountIds: AccountId[]): Record<AccountId, AccountUsageStatus | null>
// one `usage:status` subscription for all ids (registered first), then `usage.status(id)` per id; an event for an id before its
// answer wins; re-runs when the joined id list changes; ids not in the list are dropped.

// src/renderer/src/usage/AccountRowUsage.tsx
export function AccountRowUsage(props: { status: AccountUsageStatus | null; nowMs: number }): React.JSX.Element | null

// src/renderer/src/usage/UsageRing.tsx (edit)
export function UsageRing(props: { window: UsageWindow; nowMs: number; titleSuffix?: string }): React.JSX.Element
```

## Decisions

Follows 104 (one switch), 393 (no polling), 394 (signed out: no fetch, no usage), 396 (meter off: no call), 399 (60 s reuse),
400 (live run first), 403 (say why there are no figures), 563-570 (ring design), 1174 (Accounts card on Settings).
Revises 390 ("not an all-accounts screen"): the Settings Accounts card now shows every account's usage.

Waldo's answers (2026-11-25), released as decisions 1242-1251 (P1 = 1242 … P10 = 1251):

- **P1. Row form.** Small usage rings, reusing `UsageRing`, one per window, between the account text and the status dot.
- **P2. Fetch.** All logged-in accounts at once on open (`usage.fetch(id, 'open')` per row); figures younger than 60 s are reused.
- **P3. Refresh.** A refresh-all icon in the Accounts card head, left of `+ Add account`, calling `usage.fetch(id, 'refresh')` for every logged-in account.
- **P4. Profiles.** Accounts card only; the Profiles card shows no usage.
- **P5. No figures.** Short muted text in the ring area: `Loading…`, `No plan limits`, `Usage unavailable`.
- **P6. Freshness.** Tooltip only: `Updated 14:32`, plus `Refresh failed.` when the last refresh failed. No visible line.
- **P7. Ring size.** Same 44 px rings as the right panel; rows grow to fit.
- **P8. Ring click.** The rings sit inside the row button; a click anywhere opens the account screen.
- **P9. Refresh icon.** Shown only when the meter is on and at least one account is logged in; tooltip `Refresh usage`; spins and is disabled while any row is loading or refreshing.
- **P10. Parts.** One renderer part; no main or contract change.

## Tests (Red first)

`tests/settingsAccountsUsage.test.ts` (pure rules, no DOM):

1. `rowUsageBody(null)` and `rowUsageBody({ kind: 'off' })` → `'none'`; `loading`/`unavailable`/`failed`/`figures` map to themselves.
2. `rowTitleSuffix` for `figures` with `fetchedAt` today at 14:32 (locale `en-GB`, timeZone `UTC`, `nowMs` same day) → `'Updated 14:32'`.
3. Same with `lastRefreshFailed: true` → `'Updated 14:32\nRefresh failed.'`.
4. `rowTitleSuffix({ kind: 'loading' }, now)` → `undefined`.
5. `refreshAllState([])` → `{ visible: false, busy: false, targets: [] }`.
6. `refreshAllState` with one `needs_login` account (status `loading`) and one `logged_in` account (status `off`) → `visible: false`, `targets: []`.
7. `refreshAllState` with `logged_in` A (`figures`, `refreshing: false`) and `logged_in` B (`failed`) → `visible: true`, `busy: false`, `targets: ['A','B']`.
8. Same with B `loading` → `busy: true`; with A `figures` `refreshing: true` and B `failed` → `busy: true`.
9. `refreshAllState` with a `logged_in` account whose status is `null` → not in `targets`, not busy.

`tests/settingsAccountsUsageView.test.ts` (`renderToStaticMarkup`, `lib/api` mocked as in `tests/usageCardView.test.ts:6`):

10. `AccountRowUsage` with `{ kind: 'loading' }` → contains `class="account-row-usage"` and `Loading…`.
11. `unavailable` → `No plan limits`; `failed` → `Usage unavailable`.
12. `figures` with windows `5h` 42 % and `7d` 93 % → two `usage-ring-item` elements in that order; the first `title` ends with `\nUpdated ` + time (`&#10;` or a newline in the markup).
13. `null` and `{ kind: 'off' }` → empty string.
14. `UsageRing` without `titleSuffix` → `title` equals `ringTitle(window)` exactly (panel unchanged).

`tests/settingsAccountsUsage.test.ts`, source checks (read the file as `tests/settingsAccountsCards.test.ts:5` does):

15. `shell/SettingsAccountsCards.tsx` contains `<AccountRowUsage`, `useUsageStatuses(`, `api.usage.fetch(` with `'open'` and with `'refresh'`, and the `Refresh usage` label; `ProfilesCard`'s body (text between `export function ProfilesCard` and `export function AccountsCard`) contains none of `AccountRowUsage`, `useUsageStatuses`.
16. In `SettingsAccountsCards.tsx` the index of `<AccountRowUsage` is after `className="row-text"` within `AccountsCard` and before `<AuthBadge`; the refresh button's index is before `+ Add account`.

Hook and fetch logic as pure functions (the repo has no hook harness: no testing-library or jsdom in `package.json`), in `settingsAccountsUsage.test.ts`:

17. `mergeStatusEvent({ A: null }, { accountId: 'A', status: { kind: 'loading' } }, ['A'])` → `{ A: { kind: 'loading' } }`; an event for `Z` not in ids returns the same object (`toBe`).
18. `mergeStatusAnswer({ A: { kind: 'failed' } }, 'A', { kind: 'loading' }, new Set(['A']))` (event already seen for A) → unchanged (`toBe`); with an empty seen set → `A` becomes `loading`.
19. `newFetchIds(new Set(['A']), ['A', 'B'])` → `['B']`; `newFetchIds(new Set(['A','B']), ['B'])` → `[]`.

**Mutation:** in `refreshAllState`, drop the `figures && refreshing` case from `busy` (only `loading` counts). Test 8's second assertion must fail.

## Smoke

Fake SDK, fake Codex, fake Copilot, scratch home, test copy only:

```
H=$(mktemp -d) && CLAUNES_HOME="$H" CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 CLAUNES_FAKE_CODEX=1 CLAUNES_FAKE_COPILOT=1 scripts/smoke.sh
```

1. Through the test copy's UI create and log in accounts `Test-Claude`, `Test-Codex` (Codex), `Test-Copilot` (Copilot), and create
   `Test-Out` without logging in. The yellow "Test copy" banner is visible.
2. Open Settings: within 5 s `Test-Claude` shows rings `5h 24%`, `7d 60%`, `Fable 0%`; `Test-Codex` shows its one window;
   `Test-Copilot` shows `Premium`; `Test-Out` shows `needs login` and no ring area. The refresh icon is left of `+ Add account`.
3. Hover a ring: the tooltip ends with `Updated HH:MM`.
4. Click a ring: the account screen opens; `‹ Settings` returns.
5. Reopen Settings within 60 s: the debug log has no new `runless usage ask`. Click the refresh icon: it spins, the log shows one ask per
   logged-in account (trailing at about 60 s).
6. Settings → turn the usage meter off: all ring areas and the refresh icon disappear; turn it on: rings return after a fetch.
7. `ls "$H/run"`: no `usage-*` folder remains.

Stop only the test copy's own pid. Never the app at `CLAUNES_AGENTS_APP`.

## Manual steps for waldo

- **M1 (not blocking):** after deploy, open Settings with no session running: the five real accounts show their rings (Dynex Max,
  ChatGPT Go, Copilot Premium, two Team accounts) within about 20 s.

## Files

Owned (created): `src/renderer/src/usage/AccountRowUsage.tsx`, `src/renderer/src/usage/rowUsageRules.ts`,
`src/renderer/src/usage/useUsageStatuses.ts`, `tests/settingsAccountsUsage.test.ts`, `tests/settingsAccountsUsageView.test.ts`.

Edits:
- `src/renderer/src/shell/SettingsAccountsCards.tsx`: `AccountsCard` only (statuses, fetch effect, tick, row block, refresh icon).
- `src/renderer/src/usage/UsageRing.tsx`: the optional `titleSuffix` prop (B3.2).
- `src/renderer/src/usage/usage.css`: append `.account-row-usage` (B6).
- `STATUS.md`, `docs/slices/README.md`: the row of this slice.

## Done when

`npm test`, `npm run typecheck`, `npm run build` green; smoke steps 1-7 pass; `STATUS.md` row `done`; the README row updated;
`claunes-reviewer` returns LAND; then land on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
