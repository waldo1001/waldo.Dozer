---
slice: 51
title: Sidebar action icons and active spaces
parts: 51
depends: 25, 30, 45
owns.51: src/renderer/src/sidebarActions/**, tests/{sidebarActions,sidebarActionsView}.test.ts
edits.51: src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/spaces/model.ts, src/renderer/src/spaces/spaces.css, src/renderer/src/chats/ChatsSection.tsx, src/renderer/src/shell/Sidebar.tsx, src/renderer/src/shell/Layout.tsx, src/renderer/src/App.tsx, src/renderer/src/overview/overview.css, src/renderer/src/overview/Slots.tsx, src/renderer/src/styles.css, tests/spacesModel.test.ts
---

# Slice 51: Sidebar action icons and active spaces

`now`, released by waldo 2026-11-08. Depends on: 25 (Spaces order and collapse), 30 (spaces are repos), 45 (Chats section, New chat), all done. Decisions: 77, 92, 102,
103, 107, 112; 422-432 (P1-P11 below). Owns: see the frontmatter. Renderer only; no main, IPC, contract or storage change.

## Goal

The two text buttons at the bottom of the sidebar ("New session ⌘N", "New chat ⌘⇧N") go away. New session and New chat become small
line icons at the top of the section they add to (Spaces and Chats), and on hover of a Profiles row, so waldo can start a session with that
profile or a chat on its account in one click. The Spaces list shows only spaces with an open session (plus the one being looked at); every
other space sits under "Show all".

Out of scope: the Accounts rows (no icons there, P8), the keyboard shortcuts (⌘N, ⌘⇧N, ⌘T unchanged), the New session and New chat
dialogs, the tab strip and workspace buttons (`TabStrip.tsx`, `SpaceWorkspace.tsx`), the sort order (decision 102), Hidden spaces, the
name filter and the account/profile filter rules, an icon library.

## Verified against the code (2026-11-08, d4894a0)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The bottom bar is `div.ov-sidebar-foot` with two `button.ov-button`: `New session <kbd>⌘N</kbd>` → `openNewSession()`, `New chat <kbd>⌘⇧N</kbd>` → `openNewChat()` | `src/renderer/src/spaces/SpacesSection.tsx:239-246` | Removed (rule 1) |
| Its CSS is `.ov-sidebar-foot` and `.ov-sidebar-foot kbd`; no other element uses the class | `src/renderer/src/overview/overview.css:89-92, 159-161`; `grep -rn ov-sidebar-foot src` | Both rules deleted |
| No test asserts the footer, the `kbd` or the header "+" glyphs | `grep -rn "kbd\|New chat\|icon-button\|'+'" tests/chats*.test.ts tests/sidebarSections.test.ts tests/spaces*.test.ts` (no output) | No existing test breaks on the markup change |
| The Spaces header holds only `SectionToggle` | `SpacesSection.tsx:175-177` | The session icon button goes after it (rule 2) |
| The Chats header has `button.icon-button` "+" with `title="New chat"`, `aria-label="New chat"` → `openNewChat()` | `src/renderer/src/chats/ChatsSection.tsx:43-48` | Glyph becomes the chat icon, title gets the shortcut (rule 3) |
| Each space header has `button.sp-act` "+" with `aria-label="New session in <name>"`, title `profileHint ?? "New session in <name>"` | `SpacesSection.tsx:65-67` | Glyph becomes the session icon; attributes and click unchanged (rule 4) |
| `.icon-button` is 22×22, transparent, muted colour, hover background | `src/renderer/src/styles.css:151-165` | The header icons reuse it |
| `.sp-act` is 22 px high, hidden until the header is hovered or focused | `src/renderer/src/spaces/spaces.css:55-82` | Unchanged; the svg inherits `color` |
| Icons in the app are inline SVG, no icon package: `KindIcon` draws 14×14 with `viewBox="0 0 16 16"`, `stroke="currentColor"`, `strokeWidth="1.3"`, round caps and joins, `aria-hidden` | `src/renderer/src/chat/KindIcon.tsx:35-41`; `grep -n "icon\|lucide\|svg" package.json` (no output) | `ActionIcon` follows the same pattern (rule 5); no new dependency |
| `openNewSession(profileId?: string, projectPath?: string)` and `openNewChat(accountId?: AccountId)` are on `useOverview()`; ⌘N and ⌘⇧N call them with no argument | `src/renderer/src/overview/OverviewProvider.tsx:29, 40, 113-128, 144-149`; `src/renderer/src/overview/shortcuts.ts:14, 23` | The icons call the same functions; shortcuts untouched |
| `openNewChat(accountId)` preselects the account only when it is live (comment on the provider field) | `OverviewProvider.tsx:39` | The profile-row chat icon passes the account id |
| The Sidebar (shell) only knows `useShell()`; `OverviewProvider` wraps `Layout` in `App` | `src/renderer/src/shell/Sidebar.tsx:43-44`; `src/renderer/src/App.tsx:44-58` | The profile-row actions come in as a render prop from `App` through `Layout` (rule 6), so `shell/` does not import `overview/` |
| `SidebarProps` is `{ top?, tree? }`; `Layout` passes `top` and `tree` to `<Sidebar>` | `Sidebar.tsx:37-40`; `src/renderer/src/shell/Layout.tsx:15-21, 27, 62` | Add `profileActions?` to both (add-only) |
| A Profiles row is one `<button className="profile-row">` inside `<li>`: icon, name, account label, auth badge; click selects the profile, filters Spaces and unfolds it | `Sidebar.tsx:63-83` | Buttons cannot nest: the actions go beside the row button inside the `li` (rule 6) |
| `.profile-row` is `display:flex; width:100%`; `.profile-name` is `flex:1; min-width:0` with ellipsis | `styles.css:197-225` | The `li` becomes a flex row; the name truncates while actions show |
| `accountOfProfile(profile, accounts)` returns the live account or `undefined`; `authStateOf(account, authByAccount)` returns `AuthState` = `'unknown' \| 'checking' \| 'logged_in' \| 'needs_login' \| 'error'` | `src/renderer/src/accounts/labels.ts:13-15`; `src/renderer/src/shell/store.ts:71-73`; `src/shared/contracts.ts:20` | The rule of P4 is written on these (rule 7) |
| The Profiles row badge shows "needs login" for `needs_login`, "check failed" for `error`, "no account" without an account | `Sidebar.tsx:9-12, 81` | Those are exactly the rows without icons (P4) |
| `Route` is a union ending in `{ kind: string; [key: string]: unknown }`; a space route is `{ kind: 'space', path }`, a Done session `{ kind: 'history', sessionId }` | `store.ts:7-12`; `SpacesSection.tsx:43, 118, 147` | `selectedSpacePath` reads these (rule 9) |
| `visibleSpaces(spaces, { query, showAll, limit? })` cuts to `SPACES_SHOWN = 15` unless a name query or `showAll`; the only caller passes `showAll: filter !== null \|\| showAll` | `src/renderer/src/spaces/model.ts:7, 19-25`; `SpacesSection.tsx:151`; `grep -rn "visibleSpaces\|SPACES_SHOWN" src` | Signature changes (rule 8); one caller |
| The server sorts spaces with an open session first (decision 102), then newest activity | `src/main/spaces/buildSpaces.ts:24, 140` | Filtering keeps server order, so a kept inactive space sits after the active ones |
| `tests/spacesModel.test.ts` imports `SPACES_SHOWN` and tests the 15 cut (lines 3, 15-38, 121-126) | `tests/spacesModel.test.ts` | Those tests are rewritten (Tests) |
| "Show fewer" today: `filter === null && showAll && query.trim() === '' && more === 0 && shown.length > 15` | `SpacesSection.tsx:207` | Replaced by `collapsible` (rule 10) |
| Empty note today: query → "No space matches.", filter → `emptyFilterNote`, no spaces → "No spaces yet. …", else "Every space is hidden." | `SpacesSection.tsx:212-214` | Gets a "No open sessions." branch (rule 11) |
| Static-markup view tests use `renderToStaticMarkup` and a comment-stripped source read | `tests/sessionLinksMenu.test.ts:1-13` | `tests/sidebarActionsView.test.ts` follows it |
| Slice 50b landed (d4894a0): `Sidebar.tsx` imports `UpdateLine` (line 6) and renders it before the Settings footer row (lines 132-133) | `git log --oneline -1`; `Sidebar.tsx:6, 132` | Untouched by this slice; the edits here are the props and the Profiles `li` only |

## Behaviour

1. **Bottom bar gone.** `SpacesSection.tsx`: delete the `div.ov-sidebar-foot` block and `openNewChat` from the `useOverview()` destructure.
   `overview.css`: delete `.ov-sidebar-foot` and `.ov-sidebar-foot kbd`. `Slots.tsx:23` comment: drop "with the New session and New chat
   buttons". ⌘N and ⌘⇧N keep working (`shortcuts.ts` untouched).
2. **Spaces header.** `SpacesSection.tsx`, after `<SectionToggle id="spaces" label="Spaces" />`:
   `<button className="icon-button" onClick={() => openNewSession()} title="New session (⌘N)" aria-label="New session"><ActionIcon kind="session" /></button>`.
   Shown also while the section is folded (the header always renders).
3. **Chats header.** `ChatsSection.tsx:45-47`: the "+" text becomes `<ActionIcon kind="chat" />`; `title="New chat (⌘⇧N)"`; `aria-label="New chat"`
   and the click stay.
4. **Per-space button.** `SpacesSection.tsx:65-67`: the "+" text becomes `<ActionIcon kind="session" />`; class, `aria-label`, `title` and click unchanged.
5. **Icons.** `src/renderer/src/sidebarActions/ActionIcon.tsx`, `ActionIcon({ kind })`: `<svg className="action-icon" width="14" height="14"
   viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">`.
   - `session` (P1): a terminal window with a `>_` prompt and a plus badge at the bottom right:
     `<rect x="1.5" y="2.5" width="10" height="9" rx="1.5" />`, `<path d="M4 5.5l2 1.5-2 1.5" />`, `<path d="M7 9h2" />`, `<path d="M13 9.5v5M10.5 12h5" />`.
   - `chat` (P1): a speech bubble with a plus inside:
     `<path d="M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v5.5A1.5 1.5 0 0 1 12 11H7.5L4.5 13.5V11H4a1.5 1.5 0 0 1-1.5-1.5z" />`, `<path d="M8 4.5v4M6 6.5h4" />`.
   The coder may adjust coordinates so the shapes read well at 14 px in light and dark themes; the shapes themselves (window + `>_` + plus badge;
   bubble + plus) may not change. `.action-icon { display: block; }` in `src/renderer/src/sidebarActions/sidebarActions.css`, imported by `ActionIcon.tsx`.
6. **Profiles row actions (P3).** `Sidebar.tsx`: `SidebarProps` gets `profileActions?: (profile: Profile) => React.ReactNode`; the `li` gets
   `className="profile-li"` and renders `{profileActions?.(profile)}` right after the row `<button>` (a sibling, never inside it). `Layout.tsx`:
   `LayoutProps` gets the same optional field and passes it to `<Sidebar>`. `App.tsx`: one import and
   `profileActions={(p) => <ProfileRowActions profile={p} />}` on `<Layout>`.
   `src/renderer/src/sidebarActions/ProfileRowActions.tsx`, `ProfileRowActions({ profile })`: reads `openNewSession`, `openNewChat`, `accounts`,
   `authByAccount` from `useOverview()`; `const a = profileRowActions(profile, accounts, authByAccount)`; `null` → render nothing; else
   `<span className="profile-row-actions">` with two `button.icon-button`:
   - `<ActionIcon kind="session" />`, `title` and `aria-label` = `sessionWithLabel(profile.name)` → `New session with <profile name>` (P10),
     `onClick` → `openNewSession(a.profileId)`.
   - `<ActionIcon kind="chat" />`, `title` and `aria-label` = `chatOnLabel(a.accountLabel)` → `New chat on <account label>` (P10),
     `onClick` → `openNewChat(a.accountId)`.
   CSS in `sidebarActions.css`: `.profile-li { display: flex; align-items: center; }`, `.profile-li > .profile-row { flex: 1; min-width: 0; }`,
   `.profile-row-actions { display: none; flex: none; gap: 2px; padding-right: 4px; }`, and
   `.profile-li:hover .profile-row-actions, .profile-li:focus-within .profile-row-actions, .profile-li:has(> .profile-row.selected) .profile-row-actions { display: flex; }`.
   The auth badge stays inside the row button and stays visible; the profile name truncates while the actions show.
7. **Which rows get actions (P4).** `src/renderer/src/sidebarActions/model.ts`, `profileRowActions(profile, accounts, authByAccount)`:
   `null` when `profile.deletedAt !== null`, when `accountOfProfile(profile, accounts)` is `undefined`, or when
   `authStateOf(account, authByAccount)` is `'needs_login'` or `'error'`. Otherwise `{ profileId: profile.id, accountId: account.id, accountLabel: account.label }`.
   `'unknown'`, `'checking'` and `'logged_in'` get actions.
8. **Active spaces only (P5).** `src/renderer/src/spaces/model.ts`: `SPACES_SHOWN` and the `limit` option are removed.
   `visibleSpaces(spaces, { query, showAll, keepPath })`: `matching = filterSpaces(splitSpaces(spaces).visible, query)`; `inView(s) = s.active.length > 0 || s.path === keepPath`.
   - Name query not empty, or `showAll`: `shown = matching`, `more = 0`, `collapsible = matching.some((s) => !inView(s))`.
   - Else: `shown = matching.filter(inView)` (input order kept), `more = matching.length - shown.length`, `collapsible = more > 0`.
   The caller still passes `showAll: filter !== null || showAll`, so the account/profile filter and the name filter search every space as today.
   Decision 77's "15 most recent with Show all" is superseded by this rule (P5).
9. **The space being looked at stays (P6).** `model.ts`, `selectedSpacePath(spaces, route, activeId)`: `route.kind === 'space'` → `String(route.path)`;
   else `activeId !== null` → the `path` of the first space whose `active` or `done` holds a session with `id === activeId`; else `null`.
   `SpacesSection` passes it as `keepPath`. A kept inactive space appears where the server order puts it (after every active space) and leaves the
   collapsed list as soon as something else is selected.
10. **Show all / Show fewer (P7).** `SpacesSection.tsx`: "Show all ({more} more)" when `more > 0` (string unchanged, sets `showAll` true). "Show fewer"
    when `filter === null && showAll && query.trim() === '' && collapsible` (sets `showAll` false). `showAll` stays component state: it holds until
    "Show fewer" or an app restart; a restart starts collapsed. Nothing is stored.
11. **Empty note (P9).** `SpacesSection.tsx`, when `spacesLoaded && shown.length === 0`, in this order: query not empty → `No space matches.`;
    `filter !== null` → `emptyFilterNote(...)`; `spaces.length === 0` → `No spaces yet. A space appears when you start a session in a folder.`;
    `more > 0` → `No open sessions.` (then the "Show all (n more)" link below it); else `Every space is hidden.`

## Interfaces

```ts
// src/renderer/src/sidebarActions/ActionIcon.tsx
export type ActionIconKind = 'session' | 'chat'
export function ActionIcon({ kind }: { kind: ActionIconKind }): React.JSX.Element

// src/renderer/src/sidebarActions/model.ts
import type { Account, AccountId, AccountStatus, Profile } from '../../../shared/contracts'
export interface ProfileRowActionTarget { profileId: string; accountId: AccountId; accountLabel: string }
export function profileRowActions(profile: Profile, accounts: readonly Account[], authByAccount: Record<AccountId, AccountStatus>): ProfileRowActionTarget | null
export function sessionWithLabel(profileName: string): string   // `New session with ${profileName}`
export function chatOnLabel(accountLabel: string): string       // `New chat on ${accountLabel}`

// src/renderer/src/sidebarActions/ProfileRowActions.tsx
export function ProfileRowActions({ profile }: { profile: Profile }): React.JSX.Element | null

// src/renderer/src/spaces/model.ts (changed; SPACES_SHOWN removed)
export function visibleSpaces(spaces: readonly Space[], options: { query: string; showAll: boolean; keepPath?: string | null }): { shown: Space[]; more: number; collapsible: boolean }
export function selectedSpacePath(spaces: readonly Pick<Space, 'path' | 'active' | 'done'>[], route: Route, activeId: string | null): string | null

// src/renderer/src/shell/Sidebar.tsx and Layout.tsx (add-only)
export interface SidebarProps { top?: React.ReactNode; tree?: React.ReactNode; profileActions?: (profile: Profile) => React.ReactNode }
export interface LayoutProps { top?: React.ReactNode; tree?: React.ReactNode; profileActions?: (profile: Profile) => React.ReactNode; children: React.ReactNode }
```

`Route` is imported from `../shell/store` into `spaces/model.ts`.

## Decisions

Follows 77 (refined by P5), 92 (filter shows every match), 102 (open spaces first), 103 (expansion is component state), 107, 112.
Choices by waldo, 2026-11-07, released 2026-11-08 as decisions 422-432 (P1 = 422 ... P11 = 432):

- **P1** Icons: New session = terminal window with `>_` and a plus badge; New chat = speech bubble with a plus. Inline SVG, no icon library.
- **P2** Placement: each icon in the header of the section it adds to (session icon in the Spaces header, the Chats header's "+" becomes the chat
  icon); the bottom bar is removed. Tooltips carry the shortcut: "New session (⌘N)", "New chat (⌘⇧N)".
- **P3** Profiles rows: both icons, shown on hover, keyboard focus or when the row is selected; session preselects the profile, chat preselects the
  profile's account. The auth badge stays visible.
- **P4** A profile that cannot start (no account, `needs_login`, `error`) shows no icons.
- **P5** The Spaces list shows only spaces with an open session; everything else under "Show all (n more)". Replaces decision 77's 15-cut. The name
  filter and the account/profile filter still search every space.
- **P6** The space being looked at (its workspace or one of its sessions is open) stays listed while collapsed.
- **P7** "Show all" holds until "Show fewer" or a restart; not stored.
- **P8** The per-space "+" also becomes the session icon. Accounts rows get no icons.
- **P9** With no active space the collapsed list shows the note "No open sessions." above the "Show all" link.
- **P10** Row labels: "New session with <profile name>", "New chat on <account label>".
- **P11** One part.

## Tests (Red first)

- `tests/sidebarActions.test.ts` — fixtures: profile `p` on account `a` (label `waldo@x`), `authByAccount = {}`, `a.lastAuthState = 'logged_in'`:
  `profileRowActions(p, [a], {})` equals `{ profileId: p.id, accountId: a.id, accountLabel: 'waldo@x' }`.
- `tests/sidebarActions.test.ts` — same with `lastAuthState` `'unknown'`, then `'checking'`: not `null`.
- `tests/sidebarActions.test.ts` — `authByAccount = { [a.id]: { state: 'needs_login', … } }`: `null`; same with `'error'`: `null`.
- `tests/sidebarActions.test.ts` — `p.accountId = null`: `null`; `a.deletedAt` set: `null`; `p.deletedAt` set: `null`.
- `tests/sidebarActions.test.ts` — `sessionWithLabel('Work')` is `New session with Work`; `chatOnLabel('waldo@x')` is `New chat on waldo@x`.
- `tests/spacesModel.test.ts` (rewrite the 15-cut tests) — 40 spaces, the first 5 with an open session: `visibleSpaces(list, { query: '', showAll: false })`
  gives the 5 in input order, `more` 35, `collapsible` true.
- `tests/spacesModel.test.ts` — same list, `keepPath` = path of space 20 (inactive): `shown` is the 5 then space 20, `more` 34.
- `tests/spacesModel.test.ts` — same list, `showAll: true`: 40 shown, `more` 0, `collapsible` true; a list where every space is active with `showAll: true`: `collapsible` false.
- `tests/spacesModel.test.ts` — no active space, no keepPath: `shown` empty, `more` = number of visible spaces.
- `tests/spacesModel.test.ts` — query `PROJ-3` with `showAll: false` returns every name match, active or not, `more` 0 (unchanged rule).
- `tests/spacesModel.test.ts` — a hidden space with an open session is not in `shown` (hidden stays out, decision 78 test kept).
- `tests/spacesModel.test.ts` — `selectedSpacePath`: `{ kind: 'space', path: '/x' }` → `'/x'`; `{ kind: 'history', sessionId: 'd1' }` with activeId `d1` in space `/y`'s `done` → `'/y'`;
  activeId in `/z`'s `active` → `'/z'`; `{ kind: 'home' }` with activeId `null` → `null`; unknown activeId → `null`.
- `tests/sidebarActionsView.test.ts` (static markup) — `renderToStaticMarkup(ActionIcon({ kind: 'session' }))` contains `class="action-icon"`, `aria-hidden="true"`, `<rect`;
  `kind: 'chat'` contains no `<rect` and two `<path`.
- `tests/sidebarActionsView.test.ts` (source read, comments stripped) — `SpacesSection.tsx` contains no `ov-sidebar-foot` and no `<kbd>`; contains
  `title="New session (⌘N)"`; `ChatsSection.tsx` contains `title="New chat (⌘⇧N)"` and `<ActionIcon kind="chat"`; `Sidebar.tsx` renders
  `profileActions?.(profile)` after the closing `</button>` of the row and before `</li>`; `App.tsx` contains `profileActions=`; `overview.css` contains no `ov-sidebar-foot`.
- `tests/sidebarActionsView.test.ts` (source read) — `SpacesSection.tsx` contains `No open sessions.` and calls `visibleSpaces(` with `keepPath`.

**Mutation:** in `visibleSpaces`, change `inView` to `s.active.length > 0` (drop `|| s.path === keepPath`). The test "same list, `keepPath` = path of
space 20" must fail.

## Smoke

Scratch only, fake SDK, `Test-*` profiles. Inside Claunes (`CLAUNES_AGENTS_SESSION=1`) build a copy first with `scripts/build-app-copy.sh --adhoc` and
`export SMOKE_APP=<bundle it prints>`; never touch the running app. Expected output after `#`.

```sh
CLAUNES_HOME=$(mktemp -d); export CLAUNES_HOME
mkdir -p "$CLAUNES_HOME/a" "$CLAUNES_HOME/b"
CLAUNES_HOME="$CLAUNES_HOME" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333     # TEST COPY banner; "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9333 "$1"; }
W='new Promise(r => setTimeout(r, 900))'
ACC=$(E "window.claunes.accounts.create({label:'Test-Acc'}).then(a => a.id)" | tr -d '"')
P=$(E "window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', accountId: '$ACC'}).then(p => p.id)" | tr -d '"')
E "location.reload()"; sleep 2
E "[document.querySelector('.ov-sidebar-foot'), document.body.innerText.includes('⌘⇧N')]"                    # [null,false]: bottom bar gone
E "[document.querySelector('[aria-label=\"Spaces\"] .section-head [aria-label=\"New session\"] svg.action-icon') !== null, document.querySelector('[aria-label=\"Chats\"] .section-head [aria-label=\"New chat\"] svg.action-icon') !== null]"   # [true,true]
E "document.querySelector('[aria-label=\"Spaces\"] .section-head [aria-label=\"New session\"]').click(); $W.then(() => document.querySelector('form.new-session') !== null)"   # true: the New session dialog opened
E "document.querySelector('.ov-overlay').dispatchEvent(new MouseEvent('mousedown', {bubbles:true})); $W.then(() => [document.querySelector('form.new-session'), document.querySelectorAll('.profile-row-actions button').length])"   # [null,2]: dialog closed (overlay mousedown, NewSessionDialog.tsx:85); Test-A on Test-Acc (auth unknown) gets both icons
E "[...document.querySelectorAll('.profile-row-actions button')].map(b => b.getAttribute('aria-label'))"      # ["New session with Test-A","New chat on Test-Acc"]
S1=$(E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/a'}).then(s => s.id)" | tr -d '"')
S2=$(E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/b'}).then(s => s.id)" | tr -d '"')
E "window.claunes.sessions.markDone('$S2').then(() => new Promise(r => setTimeout(r, 1500))).then(() => [...document.querySelectorAll('.sp-title')].map(e => e.textContent))"   # ["a"]: b has no open session
E "[...document.querySelectorAll('.sp-link')].map(b => b.textContent)"                                       # ["Show all (1 more)"]
E "[...document.querySelectorAll('.sp-link')][0].click(); $W.then(() => [[...document.querySelectorAll('.sp-title')].map(e => e.textContent), [...document.querySelectorAll('.sp-link')].map(b => b.textContent)])"   # [["a","b"],["Show fewer"]]
E "[...document.querySelectorAll('.sp-name')].find(n => n.textContent === 'b').click(); $W.then(() => [[...document.querySelectorAll('.sp-title')].map(e => e.textContent), [...document.querySelectorAll('.sp-link')].map(b => b.textContent)])"   # [["a","b"],[]]: b is selected and a is open, so nothing is out of view and "Show fewer" is correctly absent
E "window.claunes.sessions.markDone('$S1').then(() => { document.querySelector('.footer-row').click(); return new Promise(r => setTimeout(r, 1500)) }).then(() => { [...document.querySelectorAll('.sp-link')].find(b => b.textContent === 'Show fewer').click(); return $W }).then(() => [document.body.innerText.includes('No open sessions.'), [...document.querySelectorAll('.sp-link')].map(b => b.textContent)])"
#   [true,["Show all (2 more)"]]: Settings is selected (no space kept), nothing is open
```

Then stop only the printed test copy: `kill <PID>`.

Manual steps for waldo (after landing, on his real build): look at both icons at 14 px in light and dark theme; hover a Profiles row and check the name
truncation looks fine at the narrowest sidebar (200 px).

## Files

Owned (created): `src/renderer/src/sidebarActions/{ActionIcon.tsx,ProfileRowActions.tsx,model.ts,sidebarActions.css}`,
`tests/{sidebarActions,sidebarActionsView}.test.ts`.

Edits, one concern each:
- `src/renderer/src/spaces/SpacesSection.tsx`: rules 1, 2, 4, 8-11 (header button, per-space icon, footer removal, `keepPath`, Show fewer, empty note).
- `src/renderer/src/spaces/model.ts`: `visibleSpaces` new rule, `selectedSpacePath`, `SPACES_SHOWN` removed.
- `src/renderer/src/spaces/spaces.css`: only if the svg inside `.sp-act` needs `display:flex` centring; nothing else.
- `src/renderer/src/chats/ChatsSection.tsx`: the header glyph and title (rule 3).
- `src/renderer/src/shell/Sidebar.tsx`: `profileActions` prop, `li.profile-li`, the call after the row button.
- `src/renderer/src/shell/Layout.tsx`: pass `profileActions` through.
- `src/renderer/src/App.tsx`: one import, one prop on `<Layout>`.
- `src/renderer/src/overview/overview.css`: delete the two `.ov-sidebar-foot` rules.
- `src/renderer/src/overview/Slots.tsx`: the comment on line 23.
- `src/renderer/src/styles.css`: nothing unless `.icon-button` needs `display:inline-flex; align-items:center; justify-content:center` to centre an svg; that line only.
- `tests/spacesModel.test.ts`: replace the 15-cut tests (lines 15-38, 121-126) and the `SPACES_SHOWN` import.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the smoke above passed; README (sidebar description: icons, active-only Spaces) and the
`STATUS.md` row updated; `claunes-reviewer` returns LAND; committed on main as `Slice 51: Sidebar action icons and active spaces`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, `/Applications` or the running app.
