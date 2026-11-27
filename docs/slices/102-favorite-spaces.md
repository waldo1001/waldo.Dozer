---
slice: 102
title: Favorite spaces
parts: 102
depends: 103
owns.102: src/main/db/migrations/016_space_favorite.ts, src/renderer/src/spaces/favorites.ts, src/renderer/src/spaces/FavoriteStar.tsx, tests/spacesFavorite.test.ts, tests/spacesFavoritesModel.test.ts, tests/spacesFavoritesView.test.ts
edits.102: src/main/db/migrations/index.ts, src/main/db/repositories.ts, src/main/spaces/buildSpaces.ts, src/main/spaces/service.ts, src/main/ipc/sessions.ts, src/renderer/src/spaces/useSpaces.ts, src/renderer/src/overview/OverviewProvider.tsx, src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/spaces/spaces.css, tests/spacesDb.test.ts
---

# Slice 102: Favorite spaces

`queued`, released by waldo 2026-11-24 (decisions 1195-1206). Depends on: 103 (103b removes the account/profile filter and edits
`SpacesSection.tsx`, decisions 1175, 1178; P12), and on 90 and 61, both done. Decisions: 77, 78, 102, 103, 426-430, 572-575, 1040-1056,
1175, 1178; 1195-1206 (P1-P12 below, in order). Owns: `src/main/db/migrations/016_space_favorite.ts`,
`src/renderer/src/spaces/{favorites.ts,FavoriteStar.tsx}`, `tests/{spacesFavorite,spacesFavoritesModel,spacesFavoritesView}.test.ts`.

## Goal

waldo can mark a space as a favorite. Favorites stand in their own group at the top of the Spaces section, labelled `Favorites`, always
listed, also when they have no open session and the list is collapsed (decision 426 hides such spaces behind `Show all (n)` today). A favorite
carries a ★ before its name; clicking it, or `Remove from favorites` in the space menu, takes the favorite away.

Out of scope, by name: favorites of sessions, chats, profiles or accounts (P4: this slice stores a flag on `projects` only); favorites in the
New session dialog's recent folder list (P8); dragging favorites into an order (P2); a ☆ on non-favorite rows (P5); favorites on hidden-space
rows; Cmd+K; the tab strip; the account/profile filter (gone with 103b, decision 1178).

## Verified against the code (2026-11-24, 7d72f17; spec 103 read at ae7ce9a)

Line numbers in `SpacesSection.tsx`, `headToggle.ts` and `spaces.css` are those before 103b; 103b changes them. Find each place by the
content named here, never by number alone.

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A space's stored state is a `projects` row: `path`, `last_used_at`, `last_profile_id`, `hidden_at`, `default_profile_id`, `removed_at` | `src/main/db/repositories.ts:256-303` (`ProjectRecord`, `list()`) | The favorite is one more nullable column `favorite_at` (P4) |
| The last migration is 15; migrations are listed in `ALL_MIGRATIONS` | `ls src/main/db/migrations` (`015_session_tokens.ts`); `src/main/db/migrations/index.ts:16, 34` | The new one is `016_space_favorite.ts`, `migration016`, version 16 |
| Migration 14 adds a column idempotently with `PRAGMA table_info` | `src/main/db/migrations/014_space_removal.ts:8-14` | Migration 16 copies that pattern |
| `setHidden` and `setDefaultProfile` upsert with `last_used_at = ''` for a folder without a row; `recent()` skips `last_used_at = ''` | `repositories.ts:270-285, 306-311, 324-329` | `setFavorite` upserts the same way; a favorite-only row is never a recent project |
| `touch` (a session start) clears `hidden_at` and `removed_at` and leaves other columns | `repositories.ts:274-280` | A start keeps `favorite_at` (P11.5); no change to `touch` |
| `projectsRepo` is a delegating object with one line per repo method, typed as `ReturnType<typeof makeProjectsRepo>` | `repositories.ts:432-440` | `setFavorite` needs a line there, or typecheck fails |
| `SpacesService.hide(path)` calls `deps.projects.setHidden(path, now)`; `unhide` sets null; `SpacesDeps.projects` lists the repo methods it uses | `src/main/spaces/service.ts:6-13, 38-43` | `hide` also clears the favorite (P5); `SpacesDeps.projects` gains `setFavorite` |
| `buildSpaces` maps `SpaceProject` fields onto `Space`; `hidden: project?.hiddenAt != null` | `src/main/spaces/buildSpaces.ts:8-19, 130-146` | `favorite` is set there; `SpaceProject.favoriteAt` optional so the fixtures in `tests/spacesBuild.test.ts` stay valid |
| `Space` has optional fields "for fixtures" (`worktreePaths?`, `branch?`) | `src/shared/contracts.ts:549-572` | `favorite?: boolean`, add-only, always set by `buildSpaces` (P11.2) |
| The `sessions` API holds `hideSpace`, `unhideSpace`, `setSpaceDefaultProfile`; handlers in `src/main/ipc/sessions.ts:79-88`; the renderer builds `api.sessions.*` from `API_GROUPS` by name, the preload only forwards | `contracts.ts:811-826`; `src/shared/ipc.ts:4, 26-34`; `src/renderer/src/lib/api.ts:13` | New method `setSpaceFavorite` in `contracts.ts` and one handler; no preload change |
| `useSpaces` wraps each space call and reloads after it; `OverviewProvider` spreads them into the context | `src/renderer/src/spaces/useSpaces.ts:66-93`; `src/renderer/src/overview/OverviewProvider.tsx:36-43, 87, 188-189` | `setFavorite` added the same way; context key `setSpaceFavorite` |
| Today the list pipeline is `filterSpacesBySession` (chip) → `visibleSpaces` → `shown.map(SpaceBlock)`; `more`/`collapsible` feed `headToggle` | `src/renderer/src/spaces/SpacesSection.tsx:161-164, 213, 237-248`; `src/renderer/src/spaces/model.ts:22-29`; `headToggle.ts:4-9` | Context only: 103b replaces it |
| 103b deletes `spaces/sessionFilter.ts` and the chip; afterwards `SpacesSection` calls `visibleSpaces(spaces, { query, showAll, keepPath })` and the empty note has no chip branch | `docs/slices/103-profiles-accounts-under-settings.md` rules 11-13 (origin/main ae7ce9a); decisions 1175, 1178 | 102 codes on top of that: favorites are split off `spaces` before `visibleSpaces`, so `more` never counts them (P11.4); only the name filter applies (P7) |
| `visibleSpaces` returns `shown` in input order, which is the `compareSpaces` order from main | `model.ts:22-29`; `buildSpaces.ts:26-33, 147` | Non-favorites keep decision 102's order; favorites get their own name order (P2) |
| The empty note at `shown.length === 0` (after 103b: `No space matches.` / `No spaces yet. ...` / `No open sessions.` / `Every space is hidden.`) | `SpacesSection.tsx:250-252`; spec 103 rule 12 | It shows only when favorites and the rest are both empty (P10) |
| The space menu `div.sp-menu`: `CopyPathItem`, `Reveal in Finder`, `Open in VS Code`, `Default profile ▸`, `Hide space`; it opens on right-click and on `…` | `SpacesSection.tsx:49-52, 79-118` | The favorite item goes first, before `CopyPathItem` (P9) |
| The space header: `button.sp-expand` (caret), `div.sp-name` (`span.sp-title` + hint), `+` and `…` | `SpacesSection.tsx:54-80` | The ★ goes between `sp-expand` and `sp-name` (P6) |
| `.sp-done-label` is the small muted label style; `--accent` is used in `spaces.css` | `src/renderer/src/spaces/spaces.css:212, 261` | The `Favorites` label reuses that look; the ★ uses `var(--accent)` |
| Hidden spaces have their own row component without the space menu | `src/renderer/src/spaces/HiddenSpaceRow.tsx`; `SpacesSection.tsx:255-282` | No favorite control on hidden rows; main refuses a hidden space anyway (P11.1) |
| Remove and Trash work only on hidden spaces | decision 1056 (`Hide the space first`) | A removed or trashed space was hidden first, so its favorite is already cleared (P5) |
| `tests/spacesDb.test.ts` compares `list()` with `toEqual` on full objects | `tests/spacesDb.test.ts:37, 72` | Both expectations gain `favoriteAt: null` (one-concern edit) |
| Tests have no DOM: `renderToStaticMarkup` and comment-stripped source checks | `tests/spacesCopyPath.test.ts:1-30`; `tests/spacesHeadToggle.test.ts:47-48` | Same kinds of test here |
| Slice 103 (103a, 103b) is the only other open spec touching the sidebar; 103b edits `SpacesSection.tsx`, `spaces.css`, `headToggle.ts` | `docs/slices/103-profiles-accounts-under-settings.md` frontmatter (origin/main ae7ce9a) | `depends: 103` (P12); no `notWith` needed |

## Behaviour

1. **Storage** (P4). Migration 16 (`src/main/db/migrations/016_space_favorite.ts`, `migration016`, name `space_favorite`) adds
   `projects.favorite_at TEXT` when it is missing. A favorite is a row with `favorite_at` not null (the moment it was added). No row is deleted.
2. **Repository**. `makeProjectsRepo(...).setFavorite(path, at)` upserts: `INSERT INTO projects (path, last_used_at, favorite_at) VALUES
   (@path, '', @at) ON CONFLICT(path) DO UPDATE SET favorite_at = excluded.favorite_at`. `list()` also selects `favorite_at` as `favoriteAt`.
   `projectsRepo` gets the delegating line `setFavorite`.
3. **Service** (`createSpacesService`, `src/main/spaces/service.ts`):
   - `setFavorite(path, favorite)`: `assertFolder(path)`; `favorite` must be a boolean, else throw `Favorite must be true or false`.
     When `favorite` is true and the stored row of that path has `hiddenAt !== null`: throw `Unhide the space first` (P11.1) and write
     nothing. Otherwise `deps.projects.setFavorite(path, favorite ? now().toISOString() : null)`.
   - `hide(path)`: after `setHidden(path, now)`, also `deps.projects.setFavorite(path, null)` (P5). `unhide` does not restore it.
   - `recordStart` is unchanged: a start keeps the favorite (P11.5).
4. **Space** (`buildSpaces`). `favorite: project?.favoriteAt != null && project?.hiddenAt == null`. Always set (true or false).
   `compareSpaces` is unchanged: main's order stays decision 102's.
5. **IPC**. `sessions.setSpaceFavorite(path, favorite)` → `spacesService().setFavorite(path as string, favorite as boolean)` in
   `src/main/ipc/sessions.ts`, next to `setSpaceDefaultProfile`. Rejections reach the renderer as errors.
6. **Split** (P1, P2, P7, P11.4). `splitFavorites(spaces, query)` in `src/renderer/src/spaces/favorites.ts`, called in `SpacesSection` on
   `spaces` (the list from `useOverview()`, as 103b leaves it):
   - `favorites`: spaces with `favorite === true` and `hidden === false` whose name matches `query` (same rule as `filterSpaces`:
     trimmed, case-insensitive substring; empty query keeps all), sorted by `name.localeCompare`, then `path.localeCompare`.
   - `others`: every space that is not in `favorites` by the favorite rule alone (a favorite that fails the name query is in neither list).
   `visibleSpaces(others, { query, showAll, keepPath })` then gives `shown`, `more`, `collapsible` exactly as
   today, so `Show all (n)` counts only non-favorites and a favorite is never listed twice, also when it is the selected space (P11.4).
7. **Group** (P1, P3). Inside `#section-spaces`, after the `Filter spaces` field, when `favorites.length > 0`:
   `<div className="sp-group-label">Favorites</div>`, one `SpaceBlock` per favorite (same props as today), then
   `<div className="sp-fav-rule" role="separator" />`. The rule is rendered only when `shown.length > 0` (P10). Then the `shown` blocks.
   With no favorites: no label, no rule; the list looks as today. The group has no caret and no fold of its own.
8. **Empty note** (P10). The existing note (as 103b leaves it, texts unchanged) shows only when `favorites.length === 0` and
   `shown.length === 0`. Favorites present and `shown` empty: no note, no rule.
9. **Star** (P6, P11.3). `FavoriteStar` (`src/renderer/src/spaces/FavoriteStar.tsx`) renders, only when `space.favorite === true`, between
   `button.sp-expand` and `div.sp-name`:
   `<button type="button" className="sp-star" aria-label={`Remove ${name} from favorites`} title="Remove from favorites" onClick={onRemove}>★</button>`
   (U+2605, colour `var(--accent)`). A click calls `setSpaceFavorite(space.path, false)` and does not select the space or toggle the caret
   (`e.stopPropagation()`). Non-favorite rows render nothing there, also on hover.
10. **Menu item** (P9). First child of `div.sp-menu`, before `CopyPathItem`: a `button[role=menuitem]` with
    `Add to favorites` when `space.favorite !== true`, `Remove from favorites` when it is true. Click: close the menu (`onOpenMenu(false)`),
    then `setSpaceFavorite(space.path, !space.favorite)`. The label comes from `favoriteMenuLabel(favorite)` in `favorites.ts`.
11. **Errors**. `useSpaces().setFavorite` catches a rejection (as `setDefaultProfile`, `useSpaces.ts:85-92`) and reloads; the next list shows
    the real state. No toast.
12. **Same as any space** (P11.6). A favorite keeps the caret and its Done group (decision 103), `+`, the full menu (also `Hide space`),
    selection, branch label and the parent-path hint for duplicate names. Hiding it moves it to `Hidden spaces` and clears the favorite (P5).

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
// in `interface Space`, after `branch?`:
  /** Slice 102: marked as a favorite and not hidden; listed in the Favorites group. `buildSpaces` always sets it. Optional for fixtures. */
  favorite?: boolean
// in `sessions`, after setSpaceDefaultProfile:
    /** Slice 102: adds (true) or removes (false) a space from the favorites. A hidden space is refused: `Unhide the space first`. */
    setSpaceFavorite(path: string, favorite: boolean): Promise<void>

// src/main/db/migrations/016_space_favorite.ts
export const migration016: Migration  // version 16, name 'space_favorite'

// src/main/db/repositories.ts
export interface ProjectRecord extends ProjectRow {
  // ...existing fields
  /** Slice 102: when the space was made a favorite; null when it is none. */
  favoriteAt: IsoDate | null
}
// in makeProjectsRepo:
    setFavorite(path: string, at: IsoDate | null): void

// src/main/spaces/buildSpaces.ts
export interface SpaceProject {
  // ...existing fields
  /** Slice 102: optional so older fixtures stay valid; absent means not a favorite. */
  favoriteAt?: IsoDate | null
}

// src/main/spaces/service.ts
//   SpacesDeps.projects gains: setFavorite(path: string, at: string | null): void
//   service gains:            setFavorite(path: string, favorite: boolean): void

// src/renderer/src/spaces/favorites.ts (new, pure)
export function splitFavorites(spaces: readonly Space[], query: string): { favorites: Space[]; others: Space[] }
export function favoriteMenuLabel(favorite: boolean): 'Add to favorites' | 'Remove from favorites'

// src/renderer/src/spaces/FavoriteStar.tsx (new)
export function FavoriteStar(props: { name: string; onRemove(): void }): React.JSX.Element

// src/renderer/src/spaces/useSpaces.ts: the hook's result gains
  setFavorite(path: string, favorite: boolean): Promise<void>
// src/renderer/src/overview/OverviewProvider.tsx: the context gains
  setSpaceFavorite(path: string, favorite: boolean): Promise<void>
```

## Decisions

Follows 77, 78 (a space is a folder, hidden spaces), 102 (order of the rest), 103 (caret, Done group), 426-430 (active spaces only, selected
stays, `No open sessions.`), 572-575 (header toggle), 1040-1056 (Remove and Trash only after Hide).

- **P1** Place: a group of its own at the top of the Spaces section, always listed (also without an open session and in the collapsed
  list); a favorite is not repeated in the list below. waldo, 2026-11-24.
- **P2** Order inside the group: alphabetical by name, then path. waldo, 2026-11-24.
- **P3** Look: a small label `Favorites` (the `Done (n)` style) above the favorites, then a thin rule, then the other spaces without a label;
  no caret of its own; no favorites means no label and no rule. waldo, 2026-11-24.
- **P4** Data: only spaces now, as `projects.favorite_at` (migration 16), like `hidden_at`; favorites of other kinds get their own slice.
  waldo, 2026-11-24.
- **P5** Hide clears the favorite (`favorite_at = null`); Unhide gives back a plain space. waldo, 2026-11-24.
- **P6** Star: a filled ★ in the accent colour between the caret and the name, always on favorites; a click removes the favorite; plain rows
  get no star, also not on hover. waldo, 2026-11-24.
- **P7** Filters: the name filter applies to the favorites, as to every space. waldo chose "both filters apply"; the account/profile chip
  part lapsed when decision 1178 removed the chip. waldo, 2026-11-24.
- **P8** Scope: the Spaces sidebar only; the New session dialog is unchanged. waldo, 2026-11-24.
- **P9** Menu item: `Add to favorites` / `Remove from favorites` as the first item of the space menu, before `Copy path`. waldo, 2026-11-24.
- **P10** Favorites but no other space in view: nothing below the favorites (no rule, no note); `No open sessions.` only when the favorites
  group is empty too. waldo, 2026-11-24.
- **P11** Details found while writing, accepted by waldo 2026-11-24: (1) main refuses a hidden space as favorite: `Unhide the space first`;
  (2) IPC `sessions.setSpaceFavorite(path, favorite: boolean)`, `Space.favorite?: boolean` add-only; (3) the star is a button `★`, tooltip
  `Remove from favorites`, aria-label `Remove <name> from favorites`; (4) `Show all (n)` counts only non-favorites; (5) starting a session in
  a favorite keeps it; (6) a favorite otherwise behaves as any space (caret, Done group, `+`, menu, selection). One part.
- **P12** Order: 102 runs after 103 (depends on 103) and is written without the account/profile filter. waldo, 2026-11-24.

## Tests (Red first)

`tests/spacesFavorite.test.ts` (main; temp dir with `openDatabase(join(dir, 'claunes.db'))`, as `tests/spacesDb.test.ts:15-22`; fixed `now`):

- Migration: open with `ALL_MIGRATIONS.filter(m => m.version < 16)`, insert `/w/old`; reopen with all: `PRAGMA table_info(projects)` holds `favorite_at`; `list()[0].favoriteAt` is `null`; a third open does not throw.
- `setFavorite('/w/new', '2026-11-24T10:00:00.000Z')` on an empty table: `list()` has one row with that `favoriteAt` and `lastUsedAt: ''`; `recent(10)` is empty.
- `setFavorite(path, null)` after a set: `favoriteAt` is null; `hiddenAt`, `defaultProfileId`, `lastUsedAt` unchanged.
- Service `setFavorite('/w/a', true)` → stored `favoriteAt` equals the fixed `now`; `setFavorite('/w/a', false)` → null.
- Service `setFavorite('relative', true)` throws `The space path must be an absolute folder path`; `setFavorite('/w/a', 'yes' as never)` throws `Favorite must be true or false`; neither writes a row.
- Service on a hidden space: `hide('/w/a')`, then `setFavorite('/w/a', true)` throws `Unhide the space first`; `favoriteAt` stays null.
- Service `setFavorite('/w/a', false)` on a hidden space does not throw.
- Hide clears: `setFavorite('/w/a', true)`, `hide('/w/a')` → `favoriteAt` null; `unhide('/w/a')` → `favoriteAt` still null.
- Start keeps: `setFavorite('/w/a', true)`, `recordStart({ projectPath: '/w/a', profileId: 'p1' })` → `favoriteAt` unchanged.
- `service.list()` with one session in `/w/a` and `/w/b`, favorite on `/w/b`: `/w/b` has `favorite: true`, `/w/a` has `favorite: false`; the order of `list()` equals the order without the favorite (decision 102 untouched).
- `buildSpaces` with a project `{ ..., hiddenAt: '2026-11-01T00:00:00.000Z', favoriteAt: '2026-11-01T00:00:00.000Z' }`: that space has `favorite: false`, `hidden: true`.
- `buildSpaces` with a project without the `favoriteAt` key: `favorite: false`.
- `sessionsHandlers`-level: the `setSpaceFavorite` handler of `src/main/ipc/sessions.ts` exists (source check: contains `setSpaceFavorite: async (path, favorite) => spacesService().setFavorite(`).

`tests/spacesFavoritesModel.test.ts` (pure, `favorites.ts` and `model.ts`; spaces from a small `space()` helper):

- `splitFavorites([b★, a★, c], '')` → favorites `[a, b]` (by name), others `[c]`.
- Same name `app` in `/x/app` and `/y/app`, both favorites: order `/x/app`, `/y/app`.
- A favorite with `hidden: true` is not in `favorites` (it stays in `others`, where `splitSpaces` puts it under Hidden).
- Query `'AL'` on favorites `alpha`, `beta` and plain `gamma-al`: favorites `[alpha]`; others hold `gamma-al` and not `beta` and not `alpha`.
- Collapsed list: favorites `[a]` with no open session, others `[b]` open and `[c]` closed: `visibleSpaces(others, { query: '', showAll: false, keepPath: null })` gives `shown [b]`, `more 1`; `a` is never in `shown`.
- Selected favorite: `keepPath = a.path` → `a` only in `favorites`, not in `shown`; `more` unchanged.
- `favoriteMenuLabel(false)` → `'Add to favorites'`; `favoriteMenuLabel(true)` → `'Remove from favorites'`.

`tests/spacesFavoritesView.test.ts` (no DOM; `vi.mock('../src/renderer/src/lib/api', ...)` as `tests/panelOverviewVsCode.test.ts:6-12`; `src()` strips comments as `tests/spacesCopyPath.test.ts:10-11`):

- `renderToStaticMarkup(<FavoriteStar name="alpha" onRemove={fn} />)` contains `type="button"`, `class="sp-star"`, `aria-label="Remove alpha from favorites"`, `title="Remove from favorites"`, `>★</button>`; `fn` not called on render.
- Source check `FavoriteStar.tsx`: the click handler calls `stopPropagation()` before `onRemove()`.
- Source check `SpacesSection.tsx`: inside `sp-menu`, `favoriteMenuLabel(` comes before `<CopyPathItem`.
- Source check `SpacesSection.tsx`: `<FavoriteStar` comes after `className="sp-expand"` and before `className="sp-name"`, and is guarded by `space.favorite`.
- Source check `SpacesSection.tsx`: contains `splitFavorites(spaces, query)`, contains no `sessionFilter`, `visibleSpaces(others,`, the literal `>Favorites<`, `sp-fav-rule`, and the empty note's condition contains `favorites.length === 0`.
- Source check `spaces.css`: contains `.sp-star` with `var(--accent)`, `.sp-group-label` and `.sp-fav-rule`.

`tests/spacesDb.test.ts` (one-concern edit): the two `toEqual` objects at lines 37 and 72 gain `favoriteAt: null`.

**Mutation:** in `createSpacesService().hide`, delete the call `deps.projects.setFavorite(path, null)`. The test "Hide clears" in
`tests/spacesFavorite.test.ts` must fail. Restore it.

## Smoke

Scratch only, fake SDK, `Test-*` profiles. Inside Claunes (`CLAUNES_AGENTS_SESSION=1`) build a copy first with `scripts/build-app-copy.sh --adhoc`
and `export SMOKE_APP=<bundle it prints>`; never touch the running app. Expected output after `#`.

```sh
CLAUNES_HOME=$(mktemp -d); export CLAUNES_HOME
mkdir -p "$CLAUNES_HOME/Alpha" "$CLAUNES_HOME/Beta"
CLAUNES_HOME="$CLAUNES_HOME" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9391     # TEST COPY banner; "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9391 "$1"; }
W='new Promise(r => setTimeout(r, 900))'
ACC=$(E "window.claunes.accounts.create({label:'Test-Acc'}).then(a => a.id)" | tr -d '"')
P=$(E "window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', accountId: '$ACC'}).then(p => p.id)" | tr -d '"')
SA=$(E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/Alpha'}).then(s => s.id)" | tr -d '"')
SB=$(E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/Beta'}).then(s => s.id)" | tr -d '"')
E "window.claunes.sessions.markDone('$SA').then(() => $W).then(() => [...document.querySelectorAll('.sp-title')].map(e => e.textContent))"
#   ["Beta"]: Alpha has no open session, it is behind Show all (1)
E "window.claunes.sessions.setSpaceFavorite('$CLAUNES_HOME/Alpha', true).then(() => $W)"
#   the API call bypasses useSpaces, so the next line fires the window focus refresh (useSpaces.ts:57) before reading
E "window.dispatchEvent(new Event('focus')); $W.then(() => [document.querySelector('.sp-group-label')?.textContent, [...document.querySelectorAll('.sp-title')].map(e => e.textContent), document.querySelectorAll('.sp-star').length, document.querySelector('.sp-fav-rule') !== null])"
#   ["Favorites",["Alpha","Beta"],1,true]
E "[...document.querySelectorAll('.sp-head')][0].dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})); $W.then(() => [...document.querySelectorAll('.sp-menu > [role=menuitem]')].map(b => b.textContent.trim()).slice(0,2))"
#   ["Remove from favorites","Copy path"]
E "document.body.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); [...document.querySelectorAll('.sp-head')][1].dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})); $W.then(() => document.querySelector('.sp-menu > [role=menuitem]').textContent.trim())"
#   "Add to favorites"   (Beta)
E "window.claunes.sessions.markDone('$SB').then(() => $W).then(() => [[...document.querySelectorAll('.sp-title')].map(e => e.textContent), document.querySelector('.sp-fav-rule') !== null, document.querySelector('.sidebar-note')?.textContent ?? null])"
#   [["Alpha"],false,null]: only the favorite, no rule, no "No open sessions."
E "document.querySelector('.sp-star').click(); $W.then(() => [document.querySelector('.sp-group-label'), document.querySelector('.sidebar-note')?.textContent])"
#   [null,"No open sessions."]
E "window.claunes.sessions.setSpaceFavorite('$CLAUNES_HOME/Beta', true).then(() => window.claunes.sessions.hideSpace('$CLAUNES_HOME/Beta')).then(() => window.claunes.sessions.spaces()).then(l => l.find(s => s.name === 'Beta').favorite)"
#   false: hiding cleared it
E "window.claunes.sessions.setSpaceFavorite('$CLAUNES_HOME/Beta', true).then(() => 'ok', e => e.message)"
#   ...Unhide the space first
```

Then stop only the printed test copy: `kill <PID>`.

Manual steps for waldo (after landing, on his real build):

- **M1** Right-click a space without an open session (via `Show all`), `Add to favorites`: it moves to the `Favorites` group at the top and
  stays there after `Show fewer` and after a restart of the app.
- **M2** Click the ★ of that favorite: it leaves the group; the space menu shows `Add to favorites` again.

## Files

Owned: `src/main/db/migrations/016_space_favorite.ts`, `src/renderer/src/spaces/favorites.ts`, `src/renderer/src/spaces/FavoriteStar.tsx`,
`tests/spacesFavorite.test.ts`, `tests/spacesFavoritesModel.test.ts`, `tests/spacesFavoritesView.test.ts`.

One-concern edits:

- `src/shared/contracts.ts`: `Space.favorite?` and `sessions.setSpaceFavorite` (add-only).
- `src/main/db/migrations/index.ts`: import and list `migration016`.
- `src/main/db/repositories.ts`: `ProjectRecord.favoriteAt`, `favorite_at` in `list()`, `setFavorite`, its `projectsRepo` line.
- `src/main/spaces/buildSpaces.ts`: `SpaceProject.favoriteAt?`, `favorite` on each space.
- `src/main/spaces/service.ts`: `SpacesDeps.projects.setFavorite`, `setFavorite`, the extra call in `hide`.
- `src/main/ipc/sessions.ts`: the `setSpaceFavorite` handler next to `setSpaceDefaultProfile`.
- `src/renderer/src/spaces/useSpaces.ts`: `setFavorite`.
- `src/renderer/src/overview/OverviewProvider.tsx`: `setSpaceFavorite` in the context type, value and deps.
- `src/renderer/src/spaces/SpacesSection.tsx`: the split, the group, the rule, the star, the menu item, the empty-note condition.
- `src/renderer/src/spaces/spaces.css`: append `.sp-star`, `.sp-group-label`, `.sp-fav-rule`.
- `tests/spacesDb.test.ts`: `favoriteAt: null` in the two `toEqual` objects.
- `docs/slices/STATUS.md` row 102; `README.md` one line in the feature list where Spaces are described.

## Done when

All tests green (`npm test`, `npm run typecheck`), the mutation failed and was restored, the smoke output matches, `STATUS.md` row 102 and
the `README.md` line updated, `claunes-reviewer` returned LAND, then land on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
