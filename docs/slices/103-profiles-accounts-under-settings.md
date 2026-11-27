---
slice: 103
title: Profiles and Accounts under Settings
parts: 103a, 103b
depends: 51
owns.103a: src/renderer/src/shell/SettingsAccountsCards.tsx, src/renderer/src/shell/settingsPill.ts, tests/settingsPill.test.ts, tests/settingsAccountsCards.test.ts
edits.103a: src/renderer/src/shell/Sidebar.tsx, src/renderer/src/shell/Layout.tsx, src/renderer/src/shell/SettingsScreen.tsx, src/renderer/src/shell/sidebarSections.ts, src/renderer/src/App.tsx, src/renderer/src/profiles/ProfileScreen.tsx, src/renderer/src/accounts/AccountScreen.tsx, src/renderer/src/styles.css, src/renderer/src/sidebarActions/model.ts, src/renderer/src/sidebarActions/ProfileRowActions.tsx, src/renderer/src/sidebarActions/sidebarActions.css, tests/sidebarActions.test.ts, tests/sidebarActionsView.test.ts, tests/sidebarSections.test.ts
owns.103b: src/renderer/src/spaces/sessionFilter.ts, tests/spacesSessionFilter.test.ts
edits.103b: src/renderer/src/styles.css, src/renderer/src/shell/store.ts, src/renderer/src/shell/ShellProvider.tsx, src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/spaces/headToggle.ts, src/renderer/src/spaces/spaces.css, src/renderer/src/chats/model.ts, src/renderer/src/chats/ChatsSection.tsx, src/renderer/src/schedules/model.ts, src/renderer/src/schedules/ScheduledSection.tsx, tests/shellStore.test.ts, tests/spacesHeadToggle.test.ts, tests/spacesModel.test.ts, tests/chatsModel.test.ts, tests/schedulesModel.test.ts
---

# Slice 103: Profiles and Accounts under Settings

`now`. Depends on: 51 (done). Decisions: 62, 92 (revised), 409, 424 (revised); 1174-1182 (P1-P9 below). Owns: see the frontmatter.
Two parts, 103a then 103b; never in parallel with each other (both edit `Sidebar.tsx` and `ShellProvider.tsx` territory). Renderer only.

## Goal

waldo does nothing with the Profiles and Accounts sections at the top of the sidebar (waldo, 2026-11-24: "Het heeft geen zin om die
bovenaan te hebben staan - doe ik niets mee."). After this slice the sidebar holds Needs me, Chats, Scheduled, Spaces and the footer
only; profiles and accounts are managed from two cards at the top of the Settings screen. A lost login stays visible through an amber
pill on the Settings row. The Spaces/Chats/Scheduled account-or-profile filter (decision 92) and the profile row icons (decision 424)
are removed, because the sidebar rows were their only entry point.

Out of scope: the profile and account screens themselves (only a back link is added), Home's onboarding cards (unchanged), the
New session and New chat dialogs (unchanged), a Settings sub-navigation, any main-process or IPC change.

## Verified against the code (2026-11-24, 7d72f17)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The Profiles section (header, "+" New profile, rows, "No profiles yet.", `state.error`) renders in `Sidebar` | `src/renderer/src/shell/Sidebar.tsx:60-101` | Moves to `ProfilesCard` (103a) |
| The Accounts section (header, "+" Add account, rows, "changed" pill, "No accounts yet.") renders in `Sidebar` | `Sidebar.tsx:103-137` | Moves to `AccountsCard` (103a) |
| A row click does `select(...)`, `filterSessions(...)` and `expandSection('spaces')` | `Sidebar.tsx:75-79`, `Sidebar.tsx:118-122` | The only callers that set the filter; grep `filterSessions(` finds only these and the chip's clear at `spaces/SpacesSection.tsx:231` |
| `expandSection` has no caller outside `Sidebar.tsx` | `grep -rn expandSection src/renderer/src` → `ShellProvider.tsx:44,159` and `Sidebar.tsx` only | Removed in 103b |
| Footer: `UpdateLine`, Agent Brain row with `.brain-pill` count, Archive, Settings (no `aria-current`) | `Sidebar.tsx:142-161` | Settings row gets the pill and the wider `selected` rule (103a) |
| `.brain-pill` is the amber footer pill (`color: var(--warn)`) | `src/renderer/src/brain/brain.css:325-335` | Reused as-is for the Settings pill; brain.css is not edited |
| `AuthBadge`, `ProfileIcon`, `SectionToggle` are exported from `Sidebar.tsx`; `ProfileScreen` and `AccountScreen` import `AuthBadge`/`ProfileIcon` from there | `Sidebar.tsx:11-38`, `profiles/ProfileScreen.tsx:8`, `accounts/AccountScreen.tsx:7` | They stay exported from `Sidebar.tsx`; the cards import them too |
| `authStateOf(account, authByAccount)` gives `'logged_in' \| 'needs_login' \| 'error' \| ...` | `shell/store.ts:71-73`, `Sidebar.tsx:11-16` | The pill counts `needs_login` and `error` |
| `sortedProfiles` / `sortedAccounts` sort by name / label, case-insensitive | `shell/store.ts:77-83` | Cards use the same order as the sidebar today |
| Section ids `'profiles' \| 'accounts' \| 'chats' \| 'spaces' \| 'scheduled'`; `parseCollapsed` keeps only known ids | `shell/sidebarSections.ts:3-18` | Dropping two ids silently drops them from an old stored `claunes.sidebar.collapsed`; no migration |
| `Layout` and `Sidebar` take `profileActions`; `App` passes `<ProfileRowActions>` | `shell/Layout.tsx:23,31,68`, `Sidebar.tsx:41-48,93`, `App.tsx:14,62` | Prop removed (103a) |
| `ProfileRowActions.tsx` and `profileRowActions/sessionWithLabel/chatOnLabel` in `sidebarActions/model.ts` are used only by the sidebar rows and `tests/sidebarActions.test.ts` | `grep -rn "profileRowActions\|ProfileRowActions\|sessionWithLabel\|chatOnLabel" src tests` | Removed (103a); `ActionIcon.tsx` stays (Spaces and Chats headers) |
| `.profile-row-actions` rules | `sidebarActions/sidebarActions.css:18-26` | Removed (103a) |
| Routes `profile`, `account`, `settings` render `ProfileScreen`, `AccountScreen`, `SettingsScreen` | `App.tsx:28-30` | No new route |
| Settings card order: Theme, Diagnostics, Usage meter, Keep Mac awake, Updates, Chat fixture | `shell/SettingsScreen.tsx:113-143` | The two new cards go before `ThemeCard` |
| Screen heads of the profile and account screens | `profiles/ProfileScreen.tsx:243-247`, `accounts/AccountScreen.tsx:202-210` | Back link goes as first child of `.screen`, before `<header>` |
| `sessionFilter` lives in `ShellState`, action `filterSessions`, cleared on `loaded` when its target is gone | `shell/store.ts:15,29,37,39,52-55,65-66` | Removed (103b) |
| Filter readers: Spaces (`SpacesSection.tsx:146,160-163,206,227-236,247,249`), Chats (`chats/ChatsSection.tsx:28-29,57`, `chats/model.ts:29-45,96-101`), Scheduled (`schedules/ScheduledSection.tsx:93-94`, `schedules/model.ts:30-38`) | those lines | Each loses its filter parameter (103b) |
| `headToggle` takes `filtered` | `spaces/headToggle.ts:4,7`; `tests/spacesHeadToggle.test.ts:9,28` | Parameter removed (103b) |
| `sessionAccountId` is used only by `chats/model.ts:40`, inside the filter branch | `grep -rn sessionAccountId src` | `sessionFilter.ts` is deleted whole (103b) |
| Filter tests: `tests/shellStore.test.ts:96-128` (describe 'session filter'), `tests/spacesSessionFilter.test.ts`, `tests/spacesModel.test.ts:4,154-156,197-202`, `tests/chatsModel.test.ts:40`, `tests/schedulesModel.test.ts:34-43` | those lines | Removed or rewritten as stated under Tests |
| `Home` onboarding uses `openCreate` / `openAddAccount`, not the sidebar | `shell/Home.tsx:10-45` | Unchanged |

## Behaviour

### 103a: cards, sidebar, pill, back navigation

1. **Sidebar** (`Sidebar.tsx`, `Sidebar`): the `<div className="sidebar-section" aria-label="Profiles">` and `aria-label="Accounts"`
   blocks are removed. The sidebar renders `top`, then `tree` (or `sidebar-grow`), then the footer. The `profileActions` prop is gone
   from `SidebarProps` and `LayoutProps`; `App.tsx` no longer imports or passes `ProfileRowActions`. The doc comment of `Sidebar`
   becomes: `/** The Needs me slot, the session tree and the footer. Profiles and Accounts live on the Settings screen (slice 103). */`
2. **Section ids** (`sidebarSections.ts`): `SidebarSectionId = 'chats' | 'spaces' | 'scheduled'`, `SIDEBAR_SECTIONS = ['chats', 'spaces', 'scheduled']`.
3. **Settings cards** (`SettingsAccountsCards.tsx`, exports `ProfilesCard()` and `AccountsCard()`; `SettingsScreen` renders
   `<ProfilesCard />` then `<AccountsCard />` directly after `</header>`, before `<ThemeCard />`):
   - `ProfilesCard`: `<section className="card" aria-label="Profiles">`, `card-head` with `<h3>Profiles</h3>` and
     `<button className="button" onClick={() => openCreate()}>+ New profile</button>`. Then `<ul className="profile-list">` with one
     `<li>` per `sortedProfiles(state.profiles)`: a `<button className="profile-row">` with exactly the row content of today's
     sidebar row (`ProfileIcon`, name, `ProviderTag`, sub line `account.label` or `no account`, `AuthBadge` or the `no account` pill)
     whose click is only `select({ kind: 'profile', profileId })`. No `selected`, `filtering` or `aria-current`. With
     `state.loaded && state.profiles.length === 0`: `<p className="muted small">No profiles yet.</p>`. With `state.error`:
     `<p className="muted small error">{state.error}</p>`.
   - `AccountsCard`: same frame, `aria-label="Accounts"`, `<h3>Accounts</h3>`, button `+ Add account` calling `openAddAccount()`.
     Rows from `sortedAccounts(state.accounts)` with today's content (label, `ProviderTag`, `accountMeta` sub line, the `changed`
     pill when `pendingAccountChange`, `AuthBadge`); click is only `select({ kind: 'account', accountId })`. Empty:
     `No accounts yet.`
   - CSS: none new for the rows; `.profile-list`, `.profile-row`, `.row-text`, `.row-sub`, `.profile-name` are global rules in
     `styles.css:192-220,673-690`, not scoped to the sidebar.
4. **Settings pill** (`settingsPill.ts`):
   - `attentionCount(accounts, authByAccount): number` counts the accounts in `accounts` whose `authStateOf` is `'needs_login'` or
     `'error'`.
   - `attentionLabel(n: number): string` returns `'1 account needs attention'` for 1 and `` `${n} accounts need attention` `` otherwise.
   - `settingsSelected(kind: string): boolean` is true for `'settings'`, `'profile'`, `'account'`, false otherwise.
   - In the footer the Settings button renders, after the text `Settings`, when the count is above 0:
     `<span className="brain-pill" title={attentionLabel(n)} aria-label={attentionLabel(n)}>{n}</span>`.
5. **Settings highlight** (`Sidebar.tsx`): the Settings row has class `footer-row selected` and `aria-current="page"` when
   `settingsSelected(state.route.kind)`; otherwise `footer-row` and no `aria-current`.
6. **Back link** (`ProfileScreen.tsx`, `AccountScreen.tsx`): first child of `<div className="screen">`, before `<header>`:
   `<button className="screen-back" onClick={() => select({ kind: 'settings' })}>‹ Settings</button>`. `styles.css`:
   `.screen-back { align-self: flex-start; margin: 0 0 6px; padding: 0; border: 0; background: none; color: var(--muted); font-size: 12px; cursor: pointer; } .screen-back:hover { color: var(--text); }`.
   Take `select` from `useShell()` in each screen (add it to the existing destructuring where missing).
7. **Profile row icons removed**: delete `sidebarActions/ProfileRowActions.tsx`; remove `ProfileRowActionTarget`,
   `profileRowActions`, `sessionWithLabel`, `chatOnLabel` from `sidebarActions/model.ts` (delete the file when nothing is left in it,
   and its import sites); remove the `.profile-row-actions` rules from `sidebarActions.css`.
8. Nothing else in the sidebar moves. The filter state, chip and `expandSection` still exist after 103a (dormant: nothing sets the
   filter); 103b removes them.

### 103b: remove the account/profile filter

9. `store.ts`: remove `SessionFilter`, `ShellState.sessionFilter`, the `filterSessions` action and its reducer case, and the
   `filterGone` logic in `loaded`; `initialShellState` has no `sessionFilter`.
10. `ShellProvider.tsx`: remove `filterSessions` and `expandSection` from the context type and value.
11. `spaces/sessionFilter.ts` is deleted, and `tests/spacesSessionFilter.test.ts` with it.
12. `SpacesSection.tsx`: no `filter`; `visibleSpaces(spaces, { query, showAll, keepPath })` gets `spaces` (not `filtered`) and
    `showAll` alone; the chip block is gone; the empty note is
    `query.trim() !== '' ? 'No space matches.' : spaces.length === 0 ? 'No spaces yet. A space appears when you start a session in a folder.' : more > 0 ? 'No open sessions.' : 'Every space is hidden.'`;
    the Hidden spaces group shows whenever `hidden.length > 0`. `spaces.css`: remove the `.sp-filter-chip` block and any
    `.sp-chip-clear` rule.
13. `headToggle.ts`: the `filtered` field is removed from the parameter; the Show fewer rule is `o.showAll && o.query.trim() === '' && o.collapsible`.
14. `chats/model.ts`: `chatsOf(summaries, chatFolder)` (no filter, no profiles): live chats newest first, Done newest `CHAT_DONE_LIMIT`
    with `doneCount`, as the unfiltered path today. `chatsNote()` is removed; `ChatsSection` shows `No chats yet.` literally.
    Update the doc comments that mention a filter.
15. `styles.css`: remove the `.profile-row.filtering` rule (`styles.css:189-191`).
16. `schedules/model.ts`: `scheduledOf(schedules, summaries)` (no filter, no profiles); `ScheduledSection` passes those two.

## Interfaces

```ts
// src/renderer/src/shell/settingsPill.ts (103a)
import type { Account, AccountId, AccountStatus } from '../../../shared/contracts'
export function attentionCount(accounts: readonly Pick<Account, 'id' | 'lastAuthState'>[], authByAccount: Record<AccountId, AccountStatus>): number
export function attentionLabel(n: number): string
export function settingsSelected(kind: string): boolean

// src/renderer/src/shell/SettingsAccountsCards.tsx (103a)
export function ProfilesCard(): React.JSX.Element
export function AccountsCard(): React.JSX.Element

// src/renderer/src/shell/sidebarSections.ts (103a)
export type SidebarSectionId = 'chats' | 'spaces' | 'scheduled'

// 103b
export function headToggle(o: { folded: boolean; query: string; showAll: boolean; more: number; collapsible: boolean }): HeadToggle
export function chatsOf(summaries: readonly SessionSummary[], chatFolder: string): { live: SessionSummary[]; done: SessionSummary[]; doneCount: number }
export function scheduledOf(schedules: readonly ScheduleView[], summaries: readonly SessionSummary[]): ScheduledEntry[]
```

No change to `src/shared/contracts.ts`, `src/preload`, IPC or main.

## Decisions

Followed: 62 (accounts and profiles as concepts), 409 (update line above Settings stays), 61 (Home onboarding unchanged).
Revised on release: 92 (the filter and P7's unfold of Spaces are removed), 424 (profile row icons removed), the sidebar comment of 62.

- **P1** (decision 1174) Shape: two cards, Profiles and Accounts, on the Settings screen with the same rows as the sidebar today and `+ New profile` /
  `+ Add account`; a row opens the existing screen. No sub-navigation. (waldo, 2026-11-24)
- **P2** (decision 1175) The Spaces account/profile filter is dropped. (waldo, 2026-11-24)
- **P3** (decision 1176) The profile row icons New session / New chat (decision 424) are dropped; Cmd+N and Cmd+Shift+N and the header icons remain. (waldo, 2026-11-24)
- **P4** (decision 1177) A lost login shows as an amber count pill on the Settings row in the sidebar footer. (waldo, 2026-11-24)
- **P5** (decision 1178) The filter is removed everywhere: store, provider, Spaces chip, Chats and Scheduled models, `sessionFilter.ts`. (waldo, 2026-11-24)
- **P6** (decision 1179) The two cards sit at the top of Settings, Profiles first, before Theme. (waldo, 2026-11-24)
- **P7** (decision 1180) Profile and account screens get a `‹ Settings` back link, and the Settings row stays highlighted on them. (waldo, 2026-11-24)
- **P8** (decision 1181) The pill counts accounts in `needs_login` or `error`, not `pendingAccountChange`. (waldo, 2026-11-24)
- **P9** (decision 1182) Two parts, 103a then 103b. (waldo, 2026-11-24)

## Tests (Red first)

103a:

- `tests/settingsPill.test.ts`: accounts a (`lastAuthState: 'logged_in'`), b (`'needs_login'`), c (`'unknown'`), `{}` → `attentionCount` is 1.
- `tests/settingsPill.test.ts`: account a stored `'logged_in'`, live status `{ a: { state: 'error' } }` → 1 (live wins).
- `tests/settingsPill.test.ts`: `pendingAccountChange: true` with `'logged_in'` → 0.
- `tests/settingsPill.test.ts`: `attentionLabel(1)` is `'1 account needs attention'`, `attentionLabel(3)` is `'3 accounts need attention'`.
- `tests/settingsAccountsCards.test.ts` (source, as `tests/sidebarActionsView.test.ts` does): `shell/Sidebar.tsx` contains neither `aria-label="Profiles"` nor `aria-label="Accounts"` nor `profileActions`.
- `tests/settingsAccountsCards.test.ts` (source): `shell/SettingsScreen.tsx` has `<ProfilesCard />` before `<AccountsCard />` before `<ThemeCard />` (index order).
- `tests/settingsAccountsCards.test.ts` (source): `SettingsAccountsCards.tsx` contains `+ New profile`, `+ Add account`, `No profiles yet.`, `No accounts yet.` and no `filterSessions` and no `expandSection`.
- `tests/settingsAccountsCards.test.ts` (source): `ProfileScreen.tsx` and `AccountScreen.tsx` each contain `className="screen-back"` and `‹ Settings`.
- `tests/settingsPill.test.ts`: `settingsSelected` is true for `'settings'`, `'profile'`, `'account'` and false for `'brain'`, `'archive'`, `'home'`.
- `tests/settingsAccountsCards.test.ts` (source): `Sidebar.tsx` contains `attentionLabel(` and `settingsSelected(state.route.kind)`.
- `tests/sidebarSections.test.ts`: rewrite the cases using `'profiles'`/`'accounts'` with `'chats'`/`'spaces'`; add: `parseCollapsed('["profiles","spaces"]')` → `Set(['spaces'])`.
- `tests/sidebarActions.test.ts`: remove the `profileRowActions` cases (the file goes if empty); `tests/sidebarActionsView.test.ts`: remove the two `profileActions` cases (lines 40-48), keep the `ov-sidebar-foot` assertion.

103b:

- `tests/shellStore.test.ts`: the `describe('session filter')` block (96-128) is replaced by one case: `'sessionFilter' in initialShellState` is false.
- `tests/spacesHeadToggle.test.ts`: drop `filtered` from `base`; replace the `filtered: true` case by: `{ showAll: true, query: 'x', more: 0 }` → `null`.
- `tests/spacesModel.test.ts`: drop the import of `filterSpacesBySession` and the two cases at 154-156 and 197-202.
- `tests/chatsModel.test.ts`: the filter case (line 40) is replaced by: two live chats and 60 Done chats → `live` 2, `done` 50, `doneCount` 60 through `chatsOf(summaries, folder)`.
- `tests/schedulesModel.test.ts`: the two filter cases (34-43) are removed; the remaining cases call `scheduledOf(schedules, summaries)`.
- Source test in `tests/settingsAccountsCards.test.ts` (added by 103b): no file under `src/renderer/src` contains `sessionFilter`, `filterSessions` or `expandSection` (walk the tree with `readdirSync`).

**Mutation (103a):** in `attentionCount`, count only `'needs_login'` (drop `'error'`). `tests/settingsPill.test.ts` "live wins" must fail.
**Mutation (103b):** in `headToggle`, change the Show fewer rule to ignore `o.query`. The new `spacesHeadToggle` case must fail.

## Smoke

```
H=$(mktemp -d) && CLAUNES_HOME="$H" scripts/smoke.sh
```

With the fake SDK and two `Test-*` profiles on one `Test-*` account (create them through the UI of the test copy):

1. The sidebar shows no Profiles and no Accounts section; Needs me, Chats, Scheduled, Spaces and the footer are there. The yellow
   "Test copy" banner is visible.
2. Settings: the first cards are Profiles (both `Test-*` profiles, `+ New profile`) and Accounts (`+ Add account`), then Theme.
3. Click a profile row: the profile screen opens, the sidebar's Settings row is highlighted, `‹ Settings` returns to Settings. Same for an account.
4. A `Test-*` account that never logged in shows `needs login`; the Settings row carries the amber pill `1` with tooltip `1 account needs attention`.
5. 103b only: Spaces shows no filter chip; Chats and Scheduled list as before; Hidden spaces group visible when a space is hidden.

Stop only the test copy's own pid. Never the app at `CLAUNES_AGENTS_APP`.

## Files

103a owns `src/renderer/src/shell/{SettingsAccountsCards.tsx,settingsPill.ts}`, `tests/{settingsPill,settingsAccountsCards}.test.ts`;
edits and deletions as in the frontmatter. 103b owns `src/renderer/src/spaces/sessionFilter.ts` and `tests/spacesSessionFilter.test.ts`
(both deleted) and edits the files in its frontmatter. No shared-file edits beyond `STATUS.md` rows.

## Done when

`npm test`, `npm run typecheck`, `npm run build` green; the smoke above passes; README rules followed; the `STATUS.md` row of the part
set to `done (commit)`; `claunes-reviewer` returned LAND; then land on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
