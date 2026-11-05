# Slice 23: Collapsible sidebar sections, and filter open sessions by account or profile

**Released by waldo 2026-11-05.** At release: give
the `P<n>` choices below their numbers in `DECISIONS.md` and re-run the "Verified against the code" table (checked at `707f5be`; 22b landed after as `2feca80` and touches none of these files except `manager.ts`, whose lines are updated).

`queued`. One slice, one Sonnet session (both parts edit `Sidebar.tsx` and `SpacesSection.tsx`, so they cannot be split into
parallel slices with disjoint files). Depends on: slice 14c (accounts in the sidebar), the spaces work of decisions 77/78, and
**the Spaces-sidebar slice `25-spaces-sidebar-order-and-collapse.md` landed first if it is released before this one** (see
"Coordination"). Decisions: 18, 26, 62, 67, 77, 78, 90, 91, plus **P1 to P8** below. Owns: see "Files".

waldo's request (verbatim): "I would like to be able to collaps "Profiles", "Accounts" and "Spaces". and while clicking an
account, I'd like to filter the open sessions (in Spaces) that are running on that account. Same as if I would click on
Profiles."

## Goal

Afterwards the three sidebar section headers **Profiles**, **Accounts** and **Spaces** each fold their whole section away with a
caret, and the folded state survives a restart (P2). Clicking an account in the sidebar narrows the Spaces section to the open
sessions that run on that account, and clicking a profile narrows it to that profile's open sessions; a chip above the spaces
says what is shown and clears the filter.

**Important correction to the request:** clicking a profile does **not** filter Spaces today. It only opens the profile screen
(`Sidebar.tsx:48` → route `{ kind: 'profile' }` → `App.tsx:17` `ProfileScreen`); `SpacesSection` never reads that route, and
`overview/profileFilters.ts` holds only `startableProfiles` (which profiles may start a session), no session filter. So both
filters are new in this slice; the profile filter is P1.

**Out of scope, by name:** filtering Needs me, Cmd+K or Cmd+1..9 (decision 26 unchanged); filtering the Done/history group or
the Archive; collapsing the Needs me / Archive slot (`top`); a per-space collapse (that is slice 25's, see "Two different
collapses"); multi-select filters (two accounts at once); remembering the filter across restarts (P6); any main-process,
IPC, contract or database change.

## Verified against the code (2026-11-05, `main` at `707f5be`)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A profile row click only selects the route `{ kind: 'profile', profileId }` | `src/renderer/src/shell/Sidebar.tsx:46-48` | Today's profile click is navigation, not a filter |
| That route renders `ProfileScreen`; nothing else reads `route.kind === 'profile'` except the sidebar highlight and the reducer's "gone" check | `src/renderer/src/App.tsx:17`; `grep -rn "kind === 'profile'" src/renderer` → `App.tsx:17`, `Sidebar.tsx:29`, `store.ts:45` | **No profile filter of Spaces exists**; waldo's "same as Profiles" is not today's behaviour (P1) |
| `profileFilters.ts` exports only `startableProfiles` (live profile on a live account), used by `SpacesSection` (default-profile menu), `OverviewProvider` and one test | `src/renderer/src/overview/profileFilters.ts:1-7`; `grep -rn profileFilters src tests` | Not a session filter; untouched |
| `SpacesSection` reads `state.route` only for `kind === 'history'` (the active Done row) | `src/renderer/src/spaces/SpacesSection.tsx:138-139` | The filter must come from new state, not from the route |
| An account row click selects `{ kind: 'account', accountId }` → `AccountScreen` | `Sidebar.tsx:77-79`; `App.tsx:18` | Kept; the click additionally sets the filter (B6) |
| A session row click selects `{ kind: 'session', sessionId }` and `selectedId` is derived from that route | `SpacesSection.tsx:93`; `src/renderer/src/overview/OverviewProvider.tsx:100` | A filter derived from the route would vanish on the first session click; hence separate state (P3) |
| Section headers: Profiles `<div className="section-head"><span>Profiles</span><button className="icon-button" … aria-label="New profile">+` ; Accounts the same with `aria-label="Add account"` | `Sidebar.tsx:34-40, 65-71` | The caret button goes before the label; the "+" stays a sibling button (B2) |
| The Spaces header is `<div className="section-head"><span>Spaces</span></div>`: **no "+"** in the Spaces header; "+" exists per space (`sp-act`) and the footer button "New session ⌘N" | `SpacesSection.tsx:160-162, 49-51, 217-221` | "+ still works" applies to Profiles, Accounts and every per-space "+"; the footer stays visible when Spaces is folded (B3) |
| Below the Spaces head: filter input, space blocks, "Show all", empty note, "Hidden spaces (n)" group, footer | `SpacesSection.tsx:163-221` | The fold hides `:163-216`, never the footer (B3) |
| `.section-head` is flex, `justify-content: space-between`, uppercase 11.5 px muted; `.icon-button` 22×22 | `src/renderer/src/styles.css:161-185` | New `.section-toggle` sits inside it (Interfaces, CSS) |
| The tree slot is `flex: 1; overflow-y: auto` below the Profiles and Accounts sections | `styles.css:154-157`; `Sidebar.tsx:95` | Folding Profiles/Accounts gives Spaces the height; no layout code needed |
| The only persisted sidebar UI state is the width: `localStorage` key `claunes.sidebarWidth`, a pure parse function, `try/catch` around storage | `src/renderer/src/shell/sidebarWidth.ts:1-14`, `src/renderer/src/shell/Layout.tsx:6-12, 40-44`, `tests/shellMisc.test.ts:18-33` | The pattern for the fold state (P2): key `claunes.sidebar.collapsed` |
| `localStorage` lives in the Chromium user-data dir, which every test launch sets to scratch | `scripts/smoke.sh:18-20`; decision 67 | Persisting there touches no config dir, no DB; test copies never share it with the real app |
| `ShellState` = accounts, profiles, authByAccount, loaded, error, route; `initialShellState`; the `loaded` action resets a route whose profile or account is gone | `src/renderer/src/shell/store.ts:14-25, 33, 43-46` | `sessionFilter` joins `ShellState`; `loaded` clears a filter whose target is gone the same way (B7) |
| `ShellProvider` exposes `select`, sheets etc. through one memoised context value | `src/renderer/src/shell/ShellProvider.tsx:14-37, 107-133` | The fold state and `filterSessions` are added there (one owner for Sidebar and SpacesSection) |
| `tests/shellStore.test.ts` asserts `initialShellState` with `toMatchObject` | `tests/shellStore.test.ts:13-15` | Adding a field does not break it |
| A session records the account it runs under: `start` uses the stored account of a resumed session, else the request's, else the profile's, and writes `accountId: account.id` | `src/main/sessions/manager.ts:189-190, 203` | The account of a session is `SessionSummary.accountId`, not "its profile's account now" |
| A profile's account can be changed while it has open but not busy (`idle`, `interrupted`, `error`) sessions; only `working`/`waiting` refuse | `src/main/ipc/profiles.ts:70-72`; `manager.ts:126, 180` | "Account = union of its profiles' sessions" would be wrong after such a move; the recorded `accountId` wins (B5, P4) |
| `accountId` is optional on `SessionSummary`; the DB maps `account_id NULL` to absent | `src/shared/contracts.ts:130-131`; `src/main/db/repositories.ts:66` | Fallback for a summary without it: its profile's current account (B5) |
| `accountOfSummary` already does "recorded, else the profile's" but returns `undefined` for a deleted account | `src/renderer/src/accounts/labels.ts:66-72` | The filter compares ids with its own `sessionAccountId` (B5) so a filter never depends on the account being live |
| Handover (22a): the continuation is a NEW summary with `accountId` = the target account; the source keeps its `accountId` and is marked Done | `manager.ts:500-505, 543` (after 22b's `2feca80`); decision 91 (P4) | Nothing "moves" between accounts: the continuation counts for the target account, the source (Done) is not an open session (B5) |
| `Space.active` = live Claunes sessions (`origin === 'claunes' && status !== 'done'`), `done` + `historyCount` = the rest | `src/shared/contracts.ts:295-300`; `src/main/spaces/buildSpaces.ts:65-66` | "Open session" here = an entry of `Space.active` (P5) |
| `visibleSpaces` filters hidden spaces out, applies the name query, cuts at 15 unless a query or `showAll` | `src/renderer/src/spaces/model.ts:15-25` | The session filter runs before it and then shows every match (B8) |
| Tests run in vitest `environment: 'node'`, no DOM library | `vitest.config.mts`; `package.json` | Every rule is a pure function; components only wire them |
| `scripts/eval-window.mjs` exists on main (awaits promises) | `ls scripts`; `scripts/eval-window.mjs:1-3` | The smoke uses it |
| Sidebar, `store.ts`, `ShellProvider.tsx`, `styles.css` belong to slice 05 (done); no queued slice edits `Sidebar.tsx` or `store.ts` | `docs/slices/README.md` (05 row); `docs/slices/21-session-tabs.md:433` lists `store.ts`, `Sidebar.tsx` as not touched | No conflict there |
| `SpacesSection.tsx` is edited by queued slice 25 (spaces sidebar: `SpaceBlock`, `doneOpen` → `expanded`, `.sp-hint`) and by queued 21b (one line on `.sp-name`) | `docs/slices/25-spaces-sidebar-order-and-collapse.md` "Files"; `docs/slices/21-session-tabs.md:426` | Ordering rule in "Coordination"; this slice's hunks are in the `SpacesSection` function only |

## Behaviour

`B<n>` rules; each names its file and function. All strings literal.

**Part A: collapsible sections**

1. **B1 Sections and default.** Three foldable sections, ids `'profiles'`, `'accounts'`, `'spaces'`. Default: all expanded
   (P2: first launch and any unreadable stored value). State: `collapsedSections: ReadonlySet<SidebarSectionId>` in
   `ShellProvider`, initialised once with `readCollapsed()` (wraps `parseCollapsed(localStorage.getItem(SECTIONS_STORAGE_KEY))`
   in `try/catch`, falling back to an empty set), written after every change with
   `localStorage.setItem(SECTIONS_STORAGE_KEY, serializeCollapsed(set))` in a `useEffect`, also in `try/catch` (storage
   unavailable: the state just is not remembered). Pure helpers in `src/renderer/src/shell/sidebarSections.ts`.
2. **B2 Header control** (`Sidebar.tsx`, Profiles and Accounts; `SpacesSection.tsx`, Spaces). The `<span>{label}</span>` of the
   header becomes:
   `<button className="section-toggle" aria-expanded={!collapsed} aria-controls={`section-${id}`} onClick={() => toggleSection(id)}><span className="section-caret" aria-hidden>{collapsed ? '▸' : '▾'}</span>{label}</button>`
   with label `Profiles`, `Accounts`, `Spaces`. The folded content is wrapped in an element with `id={`section-${id}`}` that is
   not rendered while collapsed. The "+" buttons (`New profile`, `Add account`) stay sibling buttons after the toggle, are always
   visible and never toggle the section (they are not inside the toggle button). A click on "+" while the section is folded
   opens the sheet as today and leaves the section folded.
3. **B3 What folds.** Profiles: the `profile-list` and the note `No profiles yet.`; the error note (`state.error`) stays visible
   under the header even when folded (a failed load must not hide). Accounts: the list and `No accounts yet.`. Spaces:
   everything between the header and the footer (filter chip, filter input, space blocks, `Show all`, `Show fewer`, the empty
   note, the "Hidden spaces (n)" group); the footer `New session ⌘N` stays. Every per-space "+" is inside the fold, so it is
   reachable whenever Spaces is expanded. Cmd+N, Cmd+K, Cmd+1..9 and Needs me work regardless of folding.
4. **B4 Two different collapses.** This slice's **section fold** hides a whole sidebar section; its names are
   `collapsedSections`, `section-toggle`, `section-caret`, key `claunes.sidebar.collapsed`. Slice 25's **per-space collapse**
   hides one space's Done history; its names are `expanded`, `sp-expand`, `sp-caret`, key `claunes.spaces.expanded` (only under
   its P5 alternative). Neither reads or writes the other's state; folding Spaces and unfolding it keeps every space's own state.

**Part B: filter open sessions by account or profile**

5. **B5 Which sessions match** (`src/renderer/src/spaces/sessionFilter.ts`). A session belongs to an account by
   `sessionAccountId(s, profiles)` = `s.accountId` when it is a non-empty string, else the `accountId` of the profile with
   `id === s.profileId` (the live profiles of the shell, `state.profiles`), else `null`. Account filter: `sessionAccountId(s, profiles) ===
   filter.accountId`. Profile filter: `s.profileId === filter.profileId`. So an account filter is **not** the union of its
   profiles' sessions: a session started on account A by profile P keeps matching A after P was attached to account B (P4). A
   handover continuation matches its target account; its source is Done and is no open session (decision 91).
6. **B6 Setting the filter** (`Sidebar.tsx`). An account row click does `select({ kind: 'account', accountId })` (as today), then
   `filterSessions({ kind: 'account', accountId })`, then `expandSection('spaces')` (P7). A profile row click does the same with
   `{ kind: 'profile', profileId }` (P1). Clicking the row of the filter that is already active keeps it (no toggle). Clicking a
   profile in the account screen (`AccountScreen.tsx:36`) or anywhere else only navigates, as today. The row whose filter is
   active gets the extra class `filtering` (also while the route shows a session).
7. **B7 Keeping and clearing it** (`store.ts`, `shellReducer`). The filter is shell state, independent of the route (P3): selecting
   a session, Home, Settings, the archive or a history row keeps it. It is cleared by the chip's × (B9), by `filterSessions(null)`,
   and by the `loaded` action when its account or profile is no longer live (same rule as the route's "gone" check,
   `store.ts:43-46`). Not persisted: every launch starts unfiltered (P6).
8. **B8 What Spaces shows while filtered** (`filterSpacesBySession(spaces, filter, profiles)`, used in `SpacesSection`). For each
   space keep only the `active` sessions that match (B5), order kept; drop every space with no match; the kept spaces get
   `done: []`, `historyCount: 0` (no Done group, no per-space caret; P5) and `hidden: false` (a hidden space with a matching open
   session is listed among the others; P8). The result then goes through `visibleSpaces(result, { query, showAll: true })`, so the
   name filter still narrows it and there is no 15 cut. The "Hidden spaces (n)" group is not rendered while filtered. Without a
   filter everything is exactly as today.
9. **B9 The chip** (`SpacesSection.tsx`), first element inside the Spaces fold, only while a filter is set:
   `<div className="sp-filter-chip" role="status"><span>{chipText}</span><button className="sp-chip-clear" aria-label="Show all spaces" title="Show all spaces" onClick={() => filterSessions(null)}>×</button></div>`
   with `chipText = filterLabel(filter, profiles, accounts)` = `Open sessions on <account label>` or `Open sessions of <profile
   name>`; when the target is not in the lists (a race before `loaded` clears it) `Open sessions on an unknown account` /
   `Open sessions of an unknown profile`.
10. **B10 Empty notes** (`SpacesSection.tsx`, the existing `sidebar-note`, precedence top-down): a non-empty name query with no
    match → `No space matches.` (unchanged); a filter with no match → `No open session on <account label>.` /
    `No open session of <profile name>.` (`emptyFilterNote(filter, profiles, accounts)`); otherwise today's notes.

## Interfaces

`src/renderer/src/shell/sidebarSections.ts` (new, pure):

```ts
export type SidebarSectionId = 'profiles' | 'accounts' | 'spaces'
export const SIDEBAR_SECTIONS: readonly SidebarSectionId[] = ['profiles', 'accounts', 'spaces']
export const SECTIONS_STORAGE_KEY = 'claunes.sidebar.collapsed'
/** null, invalid JSON, a non-array → empty; keeps only known ids, duplicates once. */
export function parseCollapsed(stored: string | null): Set<SidebarSectionId>
/** JSON array in SIDEBAR_SECTIONS order, e.g. '["profiles","spaces"]'; an empty set → '[]'. */
export function serializeCollapsed(collapsed: ReadonlySet<SidebarSectionId>): string
/** New set with `id` added or removed; never mutates the input. */
export function toggleSection(collapsed: ReadonlySet<SidebarSectionId>, id: SidebarSectionId): Set<SidebarSectionId>
```

`src/renderer/src/shell/store.ts` (additions; `Route` unchanged):

```ts
export type SessionFilter = { kind: 'account'; accountId: AccountId } | { kind: 'profile'; profileId: ProfileId }
// ShellState gains:   sessionFilter: SessionFilter | null          (initialShellState: null)
// ShellAction gains:  | { type: 'filterSessions'; filter: SessionFilter | null }
// 'loaded' additionally: sessionFilter becomes null when its accountId / profileId is not among the live lists.
```

`src/renderer/src/shell/ShellProvider.tsx`, `ShellContextValue` additions:

```ts
filterSessions(filter: SessionFilter | null): void
collapsedSections: ReadonlySet<SidebarSectionId>
toggleSection(id: SidebarSectionId): void
/** No-op when already expanded. */
expandSection(id: SidebarSectionId): void
```

`src/renderer/src/spaces/sessionFilter.ts` (new, pure):

```ts
export function sessionAccountId(s: Pick<SessionSummary, 'accountId' | 'profileId'>, profiles: readonly Pick<Profile, 'id' | 'accountId'>[]): AccountId | null
export function matchesFilter(s: Pick<SessionSummary, 'accountId' | 'profileId'>, filter: SessionFilter, profiles: readonly Pick<Profile, 'id' | 'accountId'>[]): boolean
export function filterSpacesBySession(spaces: readonly Space[], filter: SessionFilter | null, profiles: readonly Pick<Profile, 'id' | 'accountId'>[]): Space[]   // null → the input array copied, untouched
export function filterLabel(filter: SessionFilter, profiles: readonly Pick<Profile, 'id' | 'name'>[], accounts: readonly Pick<Account, 'id' | 'label'>[]): string
export function emptyFilterNote(filter: SessionFilter, profiles: readonly Pick<Profile, 'id' | 'name'>[], accounts: readonly Pick<Account, 'id' | 'label'>[]): string
```

`profiles` passed to `sessionAccountId` is `state.profiles` from the shell (live ones). `src/shared/contracts.ts`: no change.

CSS, appended to `src/renderer/src/styles.css` (sidebar block):

```css
.section-toggle { display: flex; align-items: center; gap: 4px; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; letter-spacing: inherit; text-transform: inherit; cursor: pointer; -webkit-app-region: no-drag; }
.section-toggle:hover { color: var(--text); }
.section-caret { display: inline-block; width: 10px; font-size: 10px; }
.profile-row.filtering { box-shadow: inset 2px 0 0 var(--accent); }
```

Appended to `src/renderer/src/spaces/spaces.css`:

```css
.sp-filter-chip { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin: 2px 0 6px; padding: 3px 4px 3px 8px; border-radius: 7px; background: color-mix(in srgb, var(--accent) 14%, transparent); font-size: 12px; }
.sp-chip-clear { border: 0; background: transparent; color: var(--muted); cursor: pointer; font-size: 14px; line-height: 1; padding: 0 4px; -webkit-app-region: no-drag; }
.sp-chip-clear:hover { color: var(--text); }
```

## Decisions

Followed: 18 (dead logins stay in Needs me, so a folded Accounts section hides nothing urgent), 26 (Cmd+1..9 follow Needs me,
unfiltered), 62 (a session runs under one account, recorded on the session), 67 (test copies use their own user-data dir), 77 and
78 (spaces, Done group, hidden spaces), 90/91 (handover creates a new session on the target account), 43 and 86 (land and roles).

Open choices, recommendation first; each gets a number when waldo releases the slice.

**waldo chose (2026-11-05): P1, P3, P4, P5 explicitly as recommended; P2, P6, P7, P8 as recommended (not objected to).** The slice still waits for an explicit release.

- **P1 Profile click also filters.** Recommended: yes, same mechanism (B6, profile filter `s.profileId === profileId`). Why: waldo
  believes it already does ("Same as if I would click on Profiles"); it does not, and one mechanism for both rows is cheaper than
  explaining why only accounts filter. Alternative: account filter only, profile click unchanged.
- **P2 Fold state across restarts.** Recommended: remembered in `localStorage` `claunes.sidebar.collapsed` (B1), default all
  expanded. Why: folding a section is a layout preference like the remembered width, not a browse action; no DB, no config dir.
  Alternative: not remembered (every launch expanded). Not recommended: a DB column or `profiles.json` (main-process change).
- **P3 Filter independent of the route.** Recommended: shell state cleared only by ×, by a deleted target, or by another
  account/profile click (B7). Why: a filter derived from `route.kind === 'account'` disappears on the first session click, which
  is exactly when the user needs it. Alternative: the filter is the route (simpler, but useless after one click).
- **P4 Which account a session counts for.** Recommended: the recorded `SessionSummary.accountId`, else its profile's account
  (B5). Why: a profile can be re-attached while it has idle sessions (`ipc/profiles.ts:70`), and those sessions keep running on
  the old login (`manager.ts:189`); "union of the account's profiles" would show them under the wrong account. Alternative: union
  of the sessions of the profiles attached now.
- **P5 What "open sessions" means and the Done group.** Recommended: the space's `active` list (every non-Done Claunes session:
  idle, working, waiting, interrupted, error), and no Done/history rows while filtered (B8). Why: matches the existing meaning of a
  space's session rows and waldo's "open sessions"; Done rows are history, out of the request. Alternative A: only `working` and
  `waiting` ("running" literally); hides idle sessions waldo would expect. Alternative B: also filter the Done group by account.
- **P6 Filter across restarts.** Recommended: not remembered. Why: a filter left on silently hides sessions at the next launch.
  Alternative: remember in `localStorage`.
- **P7 Clicking an account or profile while Spaces is folded.** Recommended: unfold Spaces (`expandSection('spaces')`, which is
  then remembered by P2). Why: otherwise the click sets an invisible filter. Alternative: leave it folded; the chip shows on unfold.
- **P8 Hidden spaces while filtered.** Recommended: a hidden space with a matching open session is listed among the others and the
  "Hidden spaces (n)" group is not shown (B8). Why: the filter's purpose is to see every open session on that account; hiding
  never applied to sessions (decision 77: an open session does not unhide a space). Alternative: hidden spaces stay hidden under
  the filter, and their matching sessions are not shown.

Concrete choices this spec makes (reversible, no `P`): no toggle on a second click of the active row; the error note of Profiles
stays visible when folded; the footer `New session ⌘N` never folds; `filtering` marks the active filter row; the "Show fewer" link is hidden while a filter is on (`showAll` is forced then, so there is no 15 cut to undo).

## Coordination

- **Slice 25 (spaces sidebar, renumbered from a second 21: order, folder hint, per-space collapse; queued).** Overlap: `SpacesSection.tsx` and `spaces.css`.
  25 edits `SpaceBlock` (caret, `expanded`, hint) and replaces `doneOpen` in the `SpacesSection` function; this slice edits the
  `SpacesSection` function only (header, chip, the spaces fed to `visibleSpaces`, the hidden group condition) and appends to
  `spaces.css`. They never run in parallel: whichever is released second branches from `main` after the first has landed. If both
  are released together, 25 first (it is older and larger). The filtered spaces carry `historyCount: 0`, which disables 25's caret
  (`disabled={space.historyCount === 0}`) and hides today's Done toggle alike, so B8 works on either side of 25.
- **Slice 21b (session tabs; queued).** Overlap: one line in `SpacesSection.tsx` (`.sp-name` onClick). Trivial; same
  "second branches after the first lands" rule.
- **Slice 22b (handover UI).** Landed (`2feca80`) while this spec was written; it edited `handover/**`, `SessionView.tsx`, `NeedsMe.tsx`, `manager.ts`: no overlap.
- **Slice 17 (right panel; queued).** No file in common found (`grep -n "Sidebar.tsx\|SpacesSection\|store.ts" docs/slices/17-right-panel.md` before starting; stop if it lists one).

## Tests (Red first)

`tests/sidebarSections.test.ts` (new):

- `parseCollapsed(null)` → empty set; `parseCollapsed('[]')` → empty.
- `parseCollapsed('["spaces","profiles"]')` → set of `profiles`, `spaces`.
- junk is dropped: `parseCollapsed('{')`, `parseCollapsed('"spaces"')`, `parseCollapsed('{"a":1}')` → empty; `parseCollapsed('["spaces","nope",3,"spaces"]')` → `Set(['spaces'])` (size 1).
- `serializeCollapsed(new Set(['spaces','profiles']))` → `'["profiles","spaces"]'` (fixed order); empty → `'[]'`; round trip `parseCollapsed(serializeCollapsed(s))` equals `s` for all 8 subsets.
- `toggleSection`: `const s = new Set(['accounts'])`; `toggleSection(s, 'spaces')` → `{accounts, spaces}` and `s.size === 1`; `toggleSection(new Set(['spaces']), 'spaces')` → empty.
- `SECTIONS_STORAGE_KEY === 'claunes.sidebar.collapsed'` and differs from `'claunes.sidebarWidth'` and `'claunes.spaces.expanded'`.

`tests/spacesSessionFilter.test.ts` (new; `summary()` from `tests/overviewHelpers.ts`, `makeProfile`/`makeAccount` from `tests/authFakes.ts`, a local `space(name, overrides)` literal helper like `tests/spacesModel.test.ts`):

- `sessionAccountId`: `summary({ accountId: 'A', profileId: 'p' })` with `p` on `B` → `'A'` (recorded wins).
- `sessionAccountId`: `summary({ profileId: 'p' })` without `accountId`, `p` on `B` → `'B'`; unknown profile → `null`; `accountId: ''` treated as absent.
- account filter after a profile move: profiles `[p on B]`, space `/w/x` with `active: [summary({ id: 's1', accountId: 'A', profileId: 'p' })]` → `filterSpacesBySession(spaces, { kind: 'account', accountId: 'A' }, profiles)` keeps `s1`; with `accountId: 'B'` → `[]`.
- union is NOT used: profiles `[p1 on A, p2 on A]`, sessions `s1 (A, p1)`, `s2 (B, p2)` in one space → account `A` keeps only `s1`.
- profile filter: sessions `s1 (p1)`, `s2 (p2)` in one space → `{ kind: 'profile', profileId: 'p2' }` keeps only `s2`.
- spaces without a match are dropped, order kept: spaces `a` (match), `b` (none), `c` (match) → names `['a','c']`.
- a kept space has `done: []`, `historyCount: 0`, `hidden: false` even when the input space was hidden with history: `space('h', { hidden: true, historyCount: 3, done: [summary({ status: 'done' })], active: [match] })` → `{ hidden: false, historyCount: 0, done: [] }`.
- `active` order inside a space is kept: matches `m2, m1` in that order → `['m2','m1']`.
- a handover continuation counts for its target: source `summary({ id: 'src', accountId: 'A', status: 'done' })` is in `done`, continuation `summary({ id: 'c', accountId: 'B', continuedFromId: 'src' })` in `active` → account `B` keeps `c`; account `A` → `[]`.
- `null` filter returns a new array with the same space objects (`toEqual` input, `not.toBe` input).
- `filterLabel`: account `A` labelled `Test-A` → `'Open sessions on Test-A'`; profile named `Test-P` → `'Open sessions of Test-P'`; unknown account → `'Open sessions on an unknown account'`; unknown profile → `'Open sessions of an unknown profile'`.
- `emptyFilterNote`: → `'No open session on Test-A.'` and `'No open session of Test-P.'`.

`tests/shellStore.test.ts` (appended `describe('session filter')`):

- `initialShellState.sessionFilter` is `null`.
- `filterSessions` sets it and `select` keeps it: `loaded()` → `filterSessions {account a}` → `select { kind: 'session', sessionId: 'x' }` → `sessionFilter` still `{ kind: 'account', accountId: 'a' }`.
- `filterSessions(null)` clears it.
- `loaded` without account `a` clears an account filter on `a`; `loaded` without profile `p` clears a profile filter on `p`; `loaded` with both keeps the filter object (`toBe`).

**Mutation M1 (required):** in `sessionAccountId` look up the profile's account first and fall back to `s.accountId`. Must fail
`tests/spacesSessionFilter.test.ts` "account filter after a profile move" and "sessionAccountId: recorded wins". Revert.
**Mutation M2 (required):** make the `loaded` case keep `sessionFilter` unconditionally. Must fail the `shellStore` case "loaded
without account a clears an account filter". Revert.
Optional M3: `parseCollapsed` returns an empty set always → "parseCollapsed('[\"spaces\",\"profiles\"]')" fails.

## Smoke

Fake SDK, scratch home, `Test-*` only. Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app
(`CLAUNES_AGENTS_APP`); never write into `dist-next/` or the running app's folder. When a copy of this repo runs, build a copy
first: `scripts/build-app-copy.sh --adhoc`, then `SMOKE_APP=<the bundle it prints>`.

```sh
export CLAUNES_HOME=$(mktemp -d)
mkdir -p "$CLAUNES_HOME/x" "$CLAUNES_HOME/y"
CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333          # TEST COPY banner, "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9333 "$1"; }
# eval-window prints the JSON of the result; keep the ids in shell variables, because location.reload() wipes window.__* (and any window state)
A=$(E "window.claunes.accounts.create({label:'Test-A'}).then(a => a.id)" | tr -d '"')
B=$(E "window.claunes.accounts.create({label:'Test-B'}).then(a => a.id)" | tr -d '"')
PA=$(E "window.claunes.profiles.create({name:'Test-PA', color:'#336699', icon:'A', accountId: '$A'}).then(p => p.id)" | tr -d '"')
PB=$(E "window.claunes.profiles.create({name:'Test-PB', color:'#993366', icon:'B', accountId: '$B'}).then(p => p.id)" | tr -d '"')
E "window.claunes.sessions.start({profileId: '$PA', projectPath: '$CLAUNES_HOME/x'})"
E "window.claunes.sessions.start({profileId: '$PB', projectPath: '$CLAUNES_HOME/y'})"
E "location.reload()"; sleep 2                                   # the sidebar picks up the new accounts and profiles
# Part A: fold and "+"
E "[...document.querySelectorAll('.section-toggle')].map(b => [b.textContent, b.getAttribute('aria-expanded')])"   # [["▾Profiles","true"],["▾Accounts","true"],["▾Spaces","true"]]
E "[...document.querySelectorAll('.section-toggle')][0].click(); new Promise(r => setTimeout(r, 100)).then(() => document.querySelector('#section-profiles') === null)"   # true
E "document.querySelector('[aria-label=\"New profile\"]').click(); new Promise(r => setTimeout(r, 200)).then(() => document.querySelector('[role=dialog][aria-label="New profile"]') !== null)"   # true: "+" works while folded
E "window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'})); localStorage.getItem('claunes.sidebar.collapsed')"   # "[\"profiles\"]"
# Part B: filter
E "[...document.querySelectorAll('[aria-label=\"Accounts\"] .profile-row')].find(b => b.textContent.includes('Test-A')).click(); new Promise(r => setTimeout(r, 200)).then(() => [document.querySelector('.sp-filter-chip')?.textContent, [...document.querySelectorAll('.sp-title')].map(e => e.textContent)])"
#   ["Open sessions on Test-A×", ["x"]]
E "document.querySelector('.sp-session').click(); new Promise(r => setTimeout(r, 200)).then(() => document.querySelector('.sp-filter-chip') !== null)"   # true: the filter survives a session click
E "window.claunes.profiles.update('$PA', {accountId: '$B'}).then(p => p.accountId === '$B')"   # true: allowed, x's session is idle (ipc/profiles.ts:70)
E "new Promise(r => setTimeout(r, 800)).then(() => [...document.querySelectorAll('.sp-title')].map(e => e.textContent))"   # ["x"]: still under Test-A (recorded account)
E "document.querySelector('[aria-label=\"Show all spaces\"]').click(); new Promise(r => setTimeout(r, 200)).then(() => [...document.querySelectorAll('.sp-title')].map(e => e.textContent).sort())"   # ["x","y"]
E "[...document.querySelectorAll('.section-toggle')][2].click(); [...document.querySelectorAll('[aria-label=\"Accounts\"] .profile-row')].find(b => b.textContent.includes('Test-B')).click(); new Promise(r => setTimeout(r, 200)).then(() => [document.querySelector('#section-spaces') !== null, [...document.querySelectorAll('.sp-title')].map(e => e.textContent)])"
#   [true, ["y"]]: the click unfolded Spaces (P7); x's session ran on Test-A, so only y
node scripts/read-window.mjs 9333        # still shows the TEST COPY banner text
kill <PID>                               # only the pid smoke.sh printed
CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333          # relaunch on the same CLAUNES_HOME and user-data dir
E "[[...document.querySelectorAll('.section-toggle')].map(b => b.getAttribute('aria-expanded')), document.querySelector('.sp-filter-chip')]"   # [["false","true","true"], null]: fold remembered (P2), filter not (P6)
kill <PID>; rm -rf "$CLAUNES_HOME"
```

The profile move must happen while x's session is idle (never sent a message), else main refuses it. If `location.reload()` is refused, relaunch
through `smoke.sh` instead. Record the outputs in the commit message.

### Manual steps for waldo

None for the slice. After the deploy: fold a section, quit and reopen, check it stays folded; click one of his accounts and
check that only its open sessions show under Spaces.

## Files

Owned by this slice:

- `src/renderer/src/shell/sidebarSections.ts` (new), `src/renderer/src/spaces/sessionFilter.ts` (new)
- `tests/sidebarSections.test.ts` (new), `tests/spacesSessionFilter.test.ts` (new)
- `src/renderer/src/shell/Sidebar.tsx`, `src/renderer/src/shell/store.ts`, `src/renderer/src/shell/ShellProvider.tsx`

Edits to files other slices also touch (one line of rule each):

- `src/renderer/src/spaces/SpacesSection.tsx`: the `SpacesSection` function only (header toggle, fold wrapper, chip, filtered spaces, hidden-group condition, empty note); never `SpaceBlock`.
- `src/renderer/src/spaces/spaces.css`: append the three `.sp-filter-chip` / `.sp-chip-clear` rules at the end.
- `src/renderer/src/styles.css`: append the four rules of Interfaces after `.icon-button:hover`.
- `tests/shellStore.test.ts`: append one `describe` block.
- `docs/slices/STATUS.md`: the `23` row only. `docs/slices/README.md`: the `23` row only. `DECISIONS.md`: append the rows waldo releases for P1-P8.

Not touched: `src/main/**`, `src/preload/**`, `src/shared/contracts.ts`, `src/renderer/src/overview/**`, `App.tsx`, `Layout.tsx`.

## Done when

`npm test`, `npm run typecheck`, `npm run build` green; M1 and M2 shown failing then reverted; the Smoke section run on a test copy
with the outputs in the commit message; `STATUS.md` row `done (<commit>)` and the README row updated; reviewed by
`claunes-reviewer` (`LAND`); landed on `main` with "Slice 23" in the commit title (decision 43).

## Sonnet-codeable checklist (the spec agent ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every open choice is a `P<n>` with a recommendation, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (Renderer-only; `localStorage` as `Layout.tsx` already uses it; no probe.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
