# Slice 20: Default profile per space

`now`. Depends on: the spaces work of decisions 77 and 78 (landed in `b297815`), slice 14c. Decisions: **88** (released by waldo,
2026-11-05), 76, 77, 78, 43, 86. Owns: see "Files". One slice, one Sonnet session: the pieces share `Space`, the prefill rules and
the spaces tests, so two sessions would fight over the same files.

## Goal

A space (project folder) can pin a default profile. The New session dialog then preselects the pinned profile ahead of the
"last used" profile of decision 77, so waldo stops re-picking in a folder where he alternates accounts. The pin is set in two
places: the space's "…" menu ("Default profile ▸") and a checkbox in the New session dialog ("Make this the default for this
folder"). Every start still records the last-used profile.

**Out of scope, by name:** a per-space default model or mode; a global default profile; a sidebar badge for the pinned profile
(the menu's checked radio is the only indicator); keyboard navigation inside the menu beyond Escape; changing a running session;
backfilling pins from history.

## Verified against the code (2026-11-05, commit `8499478` + the uncommitted decision 88 in `DECISIONS.md`)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `projects` is `(id, path UNIQUE, last_used_at NOT NULL)`; 006 added `last_profile_id` and `hidden_at` idempotently via `PRAGMA table_info` | `src/main/db/migrations/001_initial.ts:9`, `006_project_spaces.ts:11-15` | Migration 007 copies the 006 shape for `default_profile_id` |
| Migrations are registered in a strictly increasing array | `src/main/db/migrations/index.ts:10-17` | One import and one array entry for `migration007` |
| `touch` upserts `last_used_at`, clears `hidden_at`, keeps `last_profile_id` with `COALESCE`; it names no other column | `src/main/db/repositories.ts:159-164` | `touch` stays untouched; an `ON CONFLICT ... DO UPDATE` that does not name `default_profile_id` leaves it alone (pinned by a test) |
| `setHidden` creates a row with `last_used_at = ''` for a folder without one | `repositories.ts:184-189` | `setDefaultProfile` uses the same pattern |
| `list()` selects four columns and maps them to `ProjectRecord` | `repositories.ts:173-181`, `ProjectRecord` at `:146-150` | Add `default_profile_id` to the SELECT and `defaultProfileId` to the record |
| `projectsRepo` singleton forwards each method by name | `repositories.ts:286-291` | Add `setDefaultProfile` there too |
| `buildSpaces` filters the stored or fallback `lastProfileId` through `liveProfiles` | `src/main/spaces/buildSpaces.ts:44, 67-68, 74` | Same filter for `defaultProfileId`; `lastProfileId` logic unchanged |
| `SpaceProject` is the repo slice `buildSpaces` reads | `buildSpaces.ts:7-13` | Add `defaultProfileId: string \| null` |
| `createSpacesService` validates paths with `assertFolder` (absolute, 1..4000 chars) and takes `profiles()` | `src/main/spaces/service.ts:17-20, 13` | `setDefaultProfile` reuses both for its own validation |
| `spacesService()` singleton wires `projectsRepo` and the profile store | `src/main/spaces/instance.ts:9` | No change needed once the repo has the method |
| `sessions.start` calls `spacesService().recordStart` after a successful start; `spaces`/`hideSpace`/`unhideSpace` are one-liners | `src/main/ipc/sessions.ts:24-31, 64-66` | Add `setSpaceDefaultProfile` beside them; `parseId` (`src/main/sessions/validate.ts:13-16`) validates the profile id |
| A new `sessions` method needs only the contract line and the handler: the preload is a generic bridge and `createApi` proxies any method name | `src/shared/ipc.ts:4, 25-34`, `src/preload/index.ts:4-6`, `src/renderer/src/lib/api.ts:13-14` | No edit to `ipc.ts`, the preload or `api.ts` |
| `Space` is add-only; `lastProfileId` is documented as the "+" preselect | `src/shared/contracts.ts:253-274` | Add `defaultProfileId` and reword nothing else |
| `window.claunes` is the typed API, kept on `window` for smoke checks | `src/renderer/src/lib/api.ts:7-8, 14` | Smoke drives `window.claunes.sessions.*` through the debugging port |
| Prefill rules are pure: `rememberedFor` is private, `PrefillContext.remembered` is `Record<path, id \| null>` | `src/renderer/src/overview/prefill.ts:13-23` | Add an optional `pinned` map and export the resolver as `preselectFor`; existing tests keep passing because `pinned` is optional |
| The dialog builds `context` from `rememberedProfiles`, calls `api.sessions.start`, then `onStarted` | `src/renderer/src/overview/NewSessionDialog.tsx:23-29, 55-65` | The pin call goes after a successful start, before `onStarted` |
| `OverviewProvider` builds `remembered` from `spaces` and passes it to the dialog; `onStarted` selects the session | `src/renderer/src/overview/OverviewProvider.tsx:137, 147` | Build `pinned` the same way; `onStarted` also refreshes spaces |
| `OverviewValue` exposes `profiles`, `accounts`, `authByAccount`, `hideSpace`, `unhideSpace` | `OverviewProvider.tsx:15-36` | Add `setSpaceDefaultProfile`; the menu takes profiles and accounts from here |
| `useSpaces` has `hide`/`unhide` that call the API then `load()` | `src/renderer/src/spaces/useSpaces.ts:52-59` | `setDefaultProfile` mirrors them |
| `SpaceBlock`: "+" passes `space.lastProfileId`; the "…" menu is `.sp-menu` with one `role="menuitem"` button "Hide space"; `profileHint` text | `src/renderer/src/spaces/SpacesSection.tsx:26, 41, 47-59` | "+" passes the resolved preselect; the menu gains the submenu |
| The menu closes on any window `mousedown` or Escape (`menuFor` effect); `.sp-menu` stops `mousedown` propagation | `SpacesSection.tsx:112-124, 48` | The submenu lives inside `.sp-menu`, so clicking it does not close the menu |
| `.sp-head` is `position: relative`; `.sp-menu` is absolute, `min-width: 130px` | `src/renderer/src/spaces/spaces.css:24-25, 83-94` | Widen the menu for profile labels |
| `startableProfiles(profiles, accounts)` is the dialog's profile list; `profileRowLabel(profile, account, status)` and `accountOfProfile` build the row text | `src/renderer/src/overview/profileFilters.ts:4-7`, `src/renderer/src/accounts/labels.ts:13-21`, used at `NewSessionDialog.tsx:48-52` | The submenu lists the same profiles with the same labels |
| `.ns-field` layout in the dialog | `src/renderer/src/overview/overview.css:305-313` | Add `.ns-check` beside it |
| Tests run under vitest `environment: 'node'`, `tests/**/*.test.ts` only; no DOM library in `package.json` | `vitest.config.mts:10`, `package.json` (no `@testing-library`, `jsdom`, `happy-dom`) | Every rule under test lives in a pure module; components only wire them |
| Existing spaces tests and their helpers | `tests/spacesDb.test.ts:25-43` (migration pattern), `:45-83` (repo), `:85-130` (service with `makeProfile`); `tests/spacesBuild.test.ts:7` (`project()` helper), `:117-146`; `tests/spacesPrefill.test.ts:4-5` (fixtures); `tests/spacesModel.test.ts:8-10` (`space()` helper builds a full `Space` literal) | The two helpers gain `defaultProfileId: null`; the migration test's `toEqual` at `spacesDb.test.ts:37` gains `defaultProfileId: null` |
| `smoke.sh` launches a TEST COPY with `--remote-debugging-port`, inherits the environment (`CLAUNES_FAKE_SDK=1` reaches main), `SMOKE_KEEP=1` leaves it running and prints its pid; `read-window.mjs` uses `Runtime.evaluate` on `document.body.innerText` | `scripts/smoke.sh:3, 21, 39`, `scripts/read-window.mjs:9` | Smoke adds `scripts/eval-window.mjs` (same protocol, any expression, `awaitPromise`) |
| A start on the fake SDK needs a profile with a live account, nothing else (no login check) | `src/main/sessions/manager.ts:377-382`, `src/main/sessions/devFakeSdk.ts:2` | Smoke creates one `Test-Acc` account and two `Test-*` profiles through `window.claunes` |
| Decision 76: `start` without `firstMessage` creates the record and starts no process | `DECISIONS.md` row 76 | Smoke starts need no prompt |

## Behaviour

Numbering is `B<n>`; each names its file and function.

1. **B1 Storage.** Migration 7, `src/main/db/migrations/007_project_default_profile.ts`, `name: 'project_default_profile'`:
   `ALTER TABLE projects ADD COLUMN default_profile_id TEXT`, only when `PRAGMA table_info(projects)` lacks the column (exact
   shape of 006). Existing rows read `NULL`. Registered as the last entry of `ALL_MIGRATIONS`.
2. **B2 Repo write.** `makeProjectsRepo(cdb).setDefaultProfile(path, profileId)` in `src/main/db/repositories.ts`:
   `INSERT INTO projects (path, last_used_at, default_profile_id) VALUES (@path, '', @profile) ON CONFLICT(path) DO UPDATE SET
   default_profile_id = excluded.default_profile_id`. A folder with no row gets one with `last_used_at = ''` (not a recent project,
   same as `setHidden`). `null` clears the pin. `touch` and `setHidden` are not edited and leave the column alone.
3. **B3 Repo read.** `list()` returns `defaultProfileId: string | null` on every `ProjectRecord`.
4. **B4 Space.** `buildSpaces` (`src/main/spaces/buildSpaces.ts`): `defaultProfileId` = the project row's value when that profile
   is in `liveProfiles`, else `null`. No fallback: a space without a pin has `null`. `lastProfileId` keeps its rule of decision 77
   (stored, else newest Claunes session's, filtered by liveness). Neither field influences the other.
5. **B5 Service.** `createSpacesService(deps).setDefaultProfile(path, profileId)` in `src/main/spaces/service.ts`: `assertFolder(path)`
   (throws `The space path must be an absolute folder path`); when `profileId !== null` and no profile in `deps.profiles()` has
   that id with `deletedAt === null`, throws `Error('Unknown profile: it cannot be the default of a space')`. Then
   `deps.projects.setDefaultProfile(path, profileId)`. The folder need not exist on disk (a history-only space can be pinned,
   like it can be hidden).
6. **B6 IPC.** `sessions.setSpaceDefaultProfile(path, profileId)` in `src/main/ipc/sessions.ts`, beside `hideSpace`:
   `spacesService().setDefaultProfile(path as string, profileId === null ? null : parseId(profileId, 'profile id'))`. An
   `undefined` profile id is `Invalid profile id` (from `parseId`), not a clear.
7. **B7 Preselect order** (decision 88), one function: `preselectFor(path, context)` in `src/renderer/src/overview/prefill.ts`
   (the exported successor of the private `rememberedFor`): the pin of `path` when it is in `startableIds`, else the last-used of
   `path` when startable, else `null`. `initialPrefill`, `chooseFolder` and `reconcileProfile` call it where they called
   `rememberedFor`, so the chain is: profile given by the caller → pin → last used → first startable → `''`. With
   `context.pinned` absent or without an entry for the path, behaviour is exactly today's.
8. **B8 "+" on a space.** `SpaceBlock` (`src/renderer/src/spaces/SpacesSection.tsx`) calls
   `openNewSession(preselectProfileOf(space) ?? undefined, space.path)` with `preselectProfileOf` from `spaces/model.ts`
   (`space.defaultProfileId ?? space.lastProfileId`). The "+" title stays `New session in <name>`; the hint
   `No profile remembered yet: pick one in the dialog` shows only when `preselectProfileOf(space) === null`.
9. **B9 Menu.** The "…" menu (`.sp-menu`, `role="menu"`) has, in this order: a trigger button `role="menuitem"`,
   `aria-haspopup="menu"`, `aria-expanded`, text `Default profile` followed by a `<span class="sp-caret" aria-hidden>` showing
   `▸` closed and `▾` open; when open, directly under it, a `<div class="sp-submenu" role="menu" aria-label="Default profile for <name>">`;
   then the existing `Hide space`. The submenu expands inline (the popup grows; nothing is positioned outside `.sp-menu`), so it
   is never clipped by the sidebar and the existing close-on-outside-mousedown keeps working. Clicking the trigger toggles it;
   it starts closed each time the menu opens (local state in `SpaceBlock`, reset when `menuOpen` turns false).
10. **B10 Submenu items**, from `defaultProfileItems(space, startable, accounts, authByAccount)` in `spaces/model.ts`:
    item 0 is `{ id: null, label: 'Last used (automatic)', checked: space.defaultProfileId === null }`; then one item per profile
    of `startableProfiles(profiles, accounts)` in list order, `label` = `profileRowLabel(p, accountOfProfile(p, accounts), authByAccount[account.id])`
    (identical to the dialog's option text minus the ` (needs login)` suffix), `checked` = `p.id === space.defaultProfileId`.
    Each renders as `<button role="menuitemradio" aria-checked={checked}>`; the checked one shows a leading `✓` (CSS `::before`,
    see Files). With no startable profile only item 0 exists. Clicking an item: `onOpenMenu(false)`, then
    `void setSpaceDefaultProfile(space.path, item.id)` (from `useOverview()`); the hook calls the API and reloads spaces. A
    click on the already-checked item still makes the call (idempotent). An API error is swallowed in the hook like `hide`'s
    (the next spaces refresh shows the real state).
11. **B11 Dialog checkbox.** `NewSessionDialog` gains the prop `pinnedProfiles?: Record<string, string | null>` (space path →
    `Space.defaultProfileId`) and renders, after the Project folder field and before the error line:
    `<label className="ns-check"><input type="checkbox" checked={pinChecked} disabled={!canPin} onChange=… /><span>Make this the default for this folder</span></label>`.
    `pin = pinnedFor(projectPath.trim(), pinnedProfiles)` (`src/renderer/src/overview/pinDefault.ts`, which trims too; `''` or unknown path → `null`).
    `canPin` = `profile !== undefined && projectPath.trim().startsWith('/')` (the same conditions as Start minus `busy`).
    `pinChecked` is recomputed to `isPinned(profileId, pin)` (`profileId !== '' && profileId === pin`) whenever `profileId`, `pin` or the
    trimmed folder changes (a `useEffect` keyed on those three strings, not on the map object, so a spaces refresh does not reset a
    toggle; the folder is in the list so that a tick on an unpinned folder is dropped when the folder changes, B14);
    a click toggles it and the toggle holds until the next profile or folder change.
12. **B12 Start.** `submit()` computes `action = pinActionOnStart({ checked: pinChecked, selectedProfileId: profileId, pinnedProfileId: pin })`
    before calling `api.sessions.start`. After `start` resolves (and only then: a failed start changes no pin, matching "every
    start records last-used" which also happens only after a successful start, `ipc/sessions.ts:30`): `set` →
    `await api.sessions.setSpaceDefaultProfile(projectPath.trim(), action.profileId)`; `clear` → the same with `null`; `none` →
    no call. A rejection of the pin call is caught and ignored (the session is already running; the sidebar shows the true pin
    after its refresh). Then `onStarted(summary)`. Rules of `pinActionOnStart`: checked and `selected !== pin` → `set selected`;
    unchecked and `pin !== null && selected === pin` → `clear`; otherwise `none`.
13. **B13 Provider.** `OverviewProvider` builds `pinned = Object.fromEntries(spaces.map((s) => [s.path, s.defaultProfileId]))`
    beside `remembered`, passes `pinnedProfiles={pinned}` to the dialog, exposes `setSpaceDefaultProfile` from `useSpaces` on
    `OverviewValue`, and its `onStarted` becomes `(summary) => { selectSession(summary.id); refreshSpaces() }`.
14. **B14 Cmd+N.** No folder → the box is disabled and unchecked. Choosing a folder (chip, Browse, typed path, or the recent
    default) recomputes the box per B11; the profile follows the folder per B7 unless the user picked one (decision 77).
15. **B15 Hidden spaces and deletes.** Hiding keeps the pin (B2: `setHidden` does not touch the column). Deleting the pinned
    profile keeps the row value but the space reads `null` (B4), the menu checks "Last used (automatic)", and the dialog
    falls through to last used. Nothing in this slice deletes anything.

## Interfaces

`src/shared/contracts.ts` (add-only, two lines):

```ts
export interface Space {
  // ... existing fields unchanged ...
  /** Decision 88: the profile pinned as this folder's default (beats `lastProfileId` in the New session dialog); null when none or that profile is deleted. */
  defaultProfileId: ProfileId | null
}

// in ClaunesApi.sessions, after unhideSpace:
    /** Decision 88: pins `profileId` as the default profile of the space at `path`; null clears the pin. Unknown or deleted profile: rejected. */
    setSpaceDefaultProfile(path: string, profileId: ProfileId | null): Promise<void>
```

`src/main/db/migrations/007_project_default_profile.ts`:

```ts
export const migration007: Migration = { version: 7, name: 'project_default_profile', up(db) { /* B1 */ } }
```

`src/main/db/repositories.ts`:

```ts
export interface ProjectRecord extends ProjectRow {
  lastProfileId: string | null
  hiddenAt: IsoDate | null
  /** Decision 88: the pinned default profile (may point at a deleted profile; `buildSpaces` filters). */
  defaultProfileId: string | null
}
// makeProjectsRepo(cdb) gains:
setDefaultProfile(path: string, profileId: string | null): void
// projectsRepo singleton gains the same forwarder.
```

`src/main/spaces/buildSpaces.ts` and `service.ts`:

```ts
export interface SpaceProject { path: string; lastUsedAt: IsoDate; lastProfileId: string | null; hiddenAt: IsoDate | null; defaultProfileId: string | null }
// SpacesDeps.projects gains:
setDefaultProfile(path: string, profileId: string | null): void
// createSpacesService(deps) gains:
setDefaultProfile(path: string, profileId: string | null): void
```

`src/renderer/src/overview/prefill.ts`:

```ts
export interface PrefillContext {
  startableIds: readonly string[]
  /** Space path -> last-used profile id (`Space.lastProfileId`). */
  remembered: Readonly<Record<string, string | null>>
  /** Decision 88: space path -> pinned profile id (`Space.defaultProfileId`); wins over `remembered`. Absent: no pins. */
  pinned?: Readonly<Record<string, string | null>>
}
/** The profile a folder preselects: its pin, else its last-used profile, each only when startable; null otherwise or for ''. */
export function preselectFor(path: string, context: PrefillContext): string | null
```

`src/renderer/src/overview/pinDefault.ts` (new, pure):

```ts
export type PinAction = { kind: 'set'; profileId: string } | { kind: 'clear' } | { kind: 'none' }
/** The pin of a folder from the dialog's map: null for '' or an unknown path. */
export function pinnedFor(path: string, pinned: Readonly<Record<string, string | null>>): string | null
/** Decision 88: the box is checked when the selected profile is the pin. */
export function isPinned(selectedProfileId: string, pin: string | null): boolean
export function pinActionOnStart(input: { checked: boolean; selectedProfileId: string; pinnedProfileId: string | null }): PinAction
```

`src/renderer/src/spaces/model.ts` (additions):

```ts
export interface DefaultProfileItem { id: string | null; label: string; checked: boolean }
/** B8: what "+" preselects. */
export function preselectProfileOf(space: Pick<Space, 'defaultProfileId' | 'lastProfileId'>): string | null
/** B10: the "Default profile" submenu, "Last used (automatic)" first. */
export function defaultProfileItems(space: Pick<Space, 'defaultProfileId'>, startable: readonly Profile[], accounts: readonly Account[], authByAccount: Readonly<Record<string, AccountStatus>>): DefaultProfileItem[]
```

`src/renderer/src/spaces/useSpaces.ts`: the returned object gains `setDefaultProfile(path: string, profileId: string | null): Promise<void>`
(calls `api.sessions.setSpaceDefaultProfile`, then `load()`; errors swallowed like `hide`).

`src/renderer/src/overview/OverviewProvider.tsx`: `OverviewValue` gains `setSpaceDefaultProfile(path: string, profileId: string | null): Promise<void>`.

`src/renderer/src/overview/NewSessionDialog.tsx`: `NewSessionDialogProps` gains `pinnedProfiles?: Record<string, string | null>`.

`src/renderer/src/spaces/SpacesSection.tsx`: `SpaceBlockProps` gains `startable: Profile[]` (computed once in `SpacesSection` with
`useMemo(() => startableProfiles(profiles, accounts), [profiles, accounts])` from `useOverview()`).

`scripts/eval-window.mjs` (new, read-write through the debugging port; usage line):

```
node scripts/eval-window.mjs <port> '<javascript expression>'
```

Same connection code as `read-window.mjs`; sends `Runtime.evaluate` with `{ expression, awaitPromise: true, returnByValue: true }`,
prints `JSON.stringify(result.result.value)` or, on `exceptionDetails`, prints `exceptionDetails.text` + the exception description
to stderr and exits 1. Exit 0 otherwise.

## Decisions

Followed: **88** (storage, preselect order, the two places, checkbox semantics, "every start still records last-used"), 77 (last
used, "+" and Cmd+N preselect, hide deletes nothing, an explicit pick is never overridden), 78 (history-only spaces are spaces),
76 (Start creates the record without a process), 43 (land only green), 86 (roles; this spec, a Sonnet coder, an Opus review).

Choices this spec makes that decision 88 leaves to implementation (concrete here, reversible, no `P<n>`):

- The pin call runs after a successful `start` (B12). Reason: a refused start (missing folder, profile without account) must not
  move the pin, and last-used is recorded after a successful start too.
- Writes with an unknown or deleted profile id are refused (B5). Reason: IPC handlers validate untrusted input; the read side
  still tolerates a stale id, as 88 requires.
- The submenu expands inline inside the popup (B9). Reason: a positioned fly-out would be clipped by the scrolling sidebar and
  would need its own outside-click handling.
- The checkbox recomputes on every profile or folder change and a toggle holds until the next such change (B11). Reason: the
  box must never silently re-pin a profile the user picked "for this one session" after an automatic check.

Open choices: none.

## Tests (Red first)

Edits to existing tests, one line each: `tests/spacesDb.test.ts:37` expected object gains `defaultProfileId: null`;
`tests/spacesBuild.test.ts:7` `project()` default gains `defaultProfileId: null`; `tests/spacesModel.test.ts:9` `space()` gains
`defaultProfileId: null`.

`tests/spacesDb.test.ts`

- migration 007: open `join(dir,'claunes.db')` with `ALL_MIGRATIONS.filter((m) => m.name !== 'project_default_profile')`, assert `columns('projects')` lacks `default_profile_id`, insert `('/w/old','2026-11-01T10:00:00.000Z')`, close; reopen with all → column present and `list()[0]` has `defaultProfileId: null`; reopen → `SELECT version FROM schema_migrations WHERE name = 'project_default_profile'` has length 1.
- `setDefaultProfile` on a folder without a row: `setDefaultProfile('/w/new','p2')` → `list()` row `{ path: '/w/new', lastUsedAt: '', defaultProfileId: 'p2', hiddenAt: null }` and `recent(10)` is `[]`.
- `touch` keeps the pin: `setDefaultProfile('/w/a','p2')`, `touch('/w/a','2026-11-02T10:00:00.000Z','p1')` → row `{ defaultProfileId: 'p2', lastProfileId: 'p1' }`; `touch('/w/a','2026-11-03T10:00:00.000Z')` → still `'p2'`.
- `setHidden` keeps the pin: `setDefaultProfile('/w/a','p2')`, `setHidden('/w/a','2026-11-05T12:00:00.000Z')` → `defaultProfileId 'p2'`, `hiddenAt` set; `setHidden('/w/a', null)` → still `'p2'`.
- clearing: `setDefaultProfile('/w/a','p2')`, `setDefaultProfile('/w/a', null)` → `defaultProfileId null`, row still listed.
- service pins and lists: `service().setDefaultProfile('/w/alpha','p2')` → `list()` alpha has `defaultProfileId 'p2'` and `lastProfileId 'p1'` (the s1 fallback is untouched).
- service refuses: `setDefaultProfile('relative','p1')` throws `/absolute/`; `setDefaultProfile('/w/alpha','nope')` throws `/Unknown profile/`; with `profiles[1]` marked `deletedAt` (restore afterwards as the existing test does) `setDefaultProfile('/w/alpha','p2')` throws `/Unknown profile/`.
- service reads a deleted pin as null: `setDefaultProfile('/w/alpha','p2')`, mark `profiles[1]` deleted → `list()` alpha `defaultProfileId` is `null` (restore afterwards).
- recordStart never clears a pin: `setDefaultProfile('/w/alpha','p2')`, `recordStart({ projectPath: '/w/alpha', profileId: 'p1' })` → `{ defaultProfileId: 'p2', lastProfileId: 'p1' }`.

`tests/spacesBuild.test.ts` (new `describe('buildSpaces: the pinned profile (decision 88)')`)

- live pin: `buildSpaces([summary({ id:'a', projectPath:'/w/a', profileId:'p1' })], [project('/w/a', { defaultProfileId:'p2', lastProfileId:'p3' })], [live('p1'), live('p2'), live('p3')])` → `defaultProfileId 'p2'` and `lastProfileId 'p3'`.
- deleted or unknown pin: same with `[live('p1'), gone('p2')]` → `defaultProfileId null`, `lastProfileId 'p1'` (fallback still works); with `defaultProfileId: 'nope'` → `null`.
- no row or no pin: `buildSpaces([summary({ id:'a', projectPath:'/w/a' })], [], [live('p1')])` → `null`; with `[project('/w/a')]` → `null`.
- history-only pinned space: `buildSpaces([], [project('/w/h', { lastUsedAt: '', defaultProfileId: 'p1' })], [live('p1')])` → one space, `defaultProfileId 'p1'`, `lastProfileId null`, `lastActivityAt ''`.

`tests/spacesPrefill.test.ts` (fixtures: add `const pinned = { '/w/a': 'p3', '/w/b': 'deleted', '/w/c': 'p1', '/w/d': null }`; new `describe('preselectFor and the pin (decision 88)')`)

- the pin beats the last used profile: `preselectFor('/w/a', { startableIds: startable, remembered, pinned })` → `'p3'` (last used there is `'p2'`).
- a pin that cannot start falls through to last used: `preselectFor('/w/b', …)` → `'p3'` (remembered) — set `pinned['/w/b']` to `'deleted'`; and `preselectFor('/w/d', …)` with pin `null` and remembered `'deleted'` → `null`.
- a pin for a folder without last used: `preselectFor('/w/c', …)` → `'p1'`.
- no pins at all is today's behaviour: `preselectFor('/w/a', { startableIds: startable, remembered })` → `'p2'`; `preselectFor('', { …, pinned })` → `null`.
- opened from a pinned space: `initialPrefill({ startableIds: startable, remembered, pinned, initialProjectPath: '/w/a', initialProfileId: 'p3' })` → `{ profileId: 'p3', projectPath: '/w/a', profileTouched: false }`; without `initialProfileId` → `profileId 'p3'`.
- Cmd+N then a pinned folder: `chooseFolder(initialPrefill({ startableIds: startable, remembered, pinned }), '/w/a', { startableIds: startable, remembered, pinned })` → `profileId 'p3'`; after `chooseProfile(…, 'p2')` the folder change keeps `'p2'`.
- reconcile prefers the pin: `reconcileProfile(initialPrefill({ startableIds: [], remembered, pinned, initialProjectPath: '/w/a' }), { startableIds: startable, remembered, pinned }).profileId` → `'p3'`.
- every existing test in the file passes unchanged (no edit to them).

`tests/spacesPin.test.ts` (new; imports `pinnedFor`, `isPinned`, `pinActionOnStart` from `../src/renderer/src/overview/pinDefault`)

- `pinnedFor('', { '/w/a': 'p3' })` → `null`; `pinnedFor('/w/zzz', { '/w/a': 'p3' })` → `null`; `pinnedFor('/w/a', { '/w/a': 'p3' })` → `'p3'`; `pinnedFor('/w/a', { '/w/a': null })` → `null`.
- `isPinned('p3', 'p3')` → `true`; `isPinned('p1', 'p3')` → `false`; `isPinned('', null)` → `false`; `isPinned('p1', null)` → `false`.
- set: `pinActionOnStart({ checked: true, selectedProfileId: 'p1', pinnedProfileId: null })` → `{ kind: 'set', profileId: 'p1' }`; with `pinnedProfileId: 'p3'` → `{ kind: 'set', profileId: 'p1' }`.
- none when already pinned: `{ checked: true, selectedProfileId: 'p3', pinnedProfileId: 'p3' }` → `{ kind: 'none' }`.
- clear: `{ checked: false, selectedProfileId: 'p3', pinnedProfileId: 'p3' }` → `{ kind: 'clear' }`.
- none when unchecked and another profile: `{ checked: false, selectedProfileId: 'p1', pinnedProfileId: 'p3' }` → `{ kind: 'none' }`; `{ checked: false, selectedProfileId: 'p1', pinnedProfileId: null }` → `{ kind: 'none' }`.

`tests/spacesModel.test.ts` (new `describe('the default profile of a space (decision 88)')`; profiles via `makeProfile` and accounts via `makeAccount({ id: 'a1', label: 'Test-Acc' })`, both from `./fakes/sessionsHarness`)

- `preselectProfileOf(space('x', { defaultProfileId: 'p2', lastProfileId: 'p1' }))` → `'p2'`; `{ defaultProfileId: null, lastProfileId: 'p1' }` → `'p1'`; both null → `null`.
- `defaultProfileItems(space('x'), [], [], {})` → `[{ id: null, label: 'Last used (automatic)', checked: true }]`.
- with two startable profiles `Test-A` (`p1`) and `Test-B` (`p2`) on account `a1` (label `Test-Acc`) and `defaultProfileId: 'p2'`: items are `[{ id: null, label: 'Last used (automatic)', checked: false }, { id: 'p1', label: 'Test-A · Test-Acc', checked: false }, { id: 'p2', label: 'Test-B · Test-Acc', checked: true }]` (labels from `profileRowLabel` with no status: name, account label, no plan).
- a pin that is not startable: `defaultProfileId: 'p9'` → item 0 `checked: false`, no item checked.

**Mutation M1 (required):** in `preselectFor`, swap the order to last-used-then-pin. Must fail
`tests/spacesPrefill.test.ts` "the pin beats the last used profile". Revert.
Optional M2: in `buildSpaces`, set `defaultProfileId` to `project?.defaultProfileId ?? null` without the `liveProfiles` filter;
must fail `tests/spacesBuild.test.ts` "deleted or unknown pin".

## Smoke

Fake SDK, scratch home, `Test-*` only. Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app
(`CLAUNES_AGENTS_APP`). Build a copy first if the running app is a build of this repo: `scripts/build-app-copy.sh --adhoc` and set
`SMOKE_APP` to the bundle it prints (otherwise `smoke.sh` builds `dist/`, which the self-hosting rule forbids while a copy runs).

```sh
export CLAUNES_HOME=$(mktemp -d)
mkdir -p "$CLAUNES_HOME/proj"
CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333          # prints the window text and "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9333 "$1"; }
E "window.claunes.accounts.create({label:'Test-Acc'}).then(a => (window.__acc = a.id))"
E "window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', accountId: window.__acc}).then(p => (window.__a = p.id))"
E "window.claunes.profiles.create({name:'Test-B', color:'#996633', icon:'B', accountId: window.__acc}).then(p => (window.__b = p.id))"
E "window.claunes.sessions.start({profileId: window.__a, projectPath: '$CLAUNES_HOME/proj'}).then(s => s.id)"
E "window.claunes.sessions.spaces().then(l => l.map(s => [s.name, s.lastProfileId === window.__a, s.defaultProfileId]))"
#   expect [["proj", true, null]]
E "window.claunes.sessions.setSpaceDefaultProfile('$CLAUNES_HOME/proj', window.__b)"
E "window.claunes.sessions.spaces().then(l => l.map(s => [s.name, s.lastProfileId === window.__a, s.defaultProfileId === window.__b]))"
#   expect [["proj", true, true]]
E "window.claunes.sessions.start({profileId: window.__a, projectPath: '$CLAUNES_HOME/proj'}).then(s => s.id)"
E "window.claunes.sessions.spaces().then(l => l[0].defaultProfileId === window.__b)"      # expect true: a start never clears the pin
E "window.claunes.sessions.setSpaceDefaultProfile('$CLAUNES_HOME/proj', 'nope')"          # expect exit 1, stderr contains "Unknown profile"
E "window.claunes.sessions.setSpaceDefaultProfile('relative', window.__b)"                # expect exit 1, stderr contains "absolute"
# Sidebar menu (after the 400 ms refresh):
E "document.querySelector('[aria-label=\"More for proj\"]').click(); document.body.innerText.includes('Default profile') && document.body.innerText.includes('Hide space')"   # true
E "[...document.querySelectorAll('.sp-menu [role=menuitem]')].find(b => b.textContent.startsWith('Default profile')).click(); [...document.querySelectorAll('[role=menuitemradio]')].map(b => [b.textContent.trim(), b.getAttribute('aria-checked')])"
#   expect [["Last used (automatic)","false"],["Test-A · Test-Acc","false"],["Test-B · Test-Acc","true"]]  (the ✓ is CSS, not text)
E "[...document.querySelectorAll('[role=menuitemradio]')][0].click(); new Promise(r => setTimeout(r, 300)).then(() => window.claunes.sessions.spaces()).then(l => l[0].defaultProfileId)"   # null
# Dialog checkbox:
E "window.claunes.sessions.setSpaceDefaultProfile('$CLAUNES_HOME/proj', window.__b).then(() => new Promise(r => setTimeout(r, 600))).then(() => { document.querySelector('[aria-label=\"New session in proj\"]').click(); return new Promise(r => setTimeout(r, 200)) }).then(() => [document.body.innerText.includes('Make this the default for this folder'), document.querySelector('.ns-check input').checked, document.querySelector('form.new-session select').value === window.__b])"
#   expect [true, true, true]: the pin is preselected and the box is checked
E "const s = document.querySelector('form.new-session select'); s.value = window.__a; s.dispatchEvent(new Event('change', {bubbles: true})); document.querySelector('.ns-check input').checked"   # false: another profile, box recomputed
E "document.querySelector('form.new-session button[type=submit]').click(); new Promise(r => setTimeout(r, 800)).then(() => window.claunes.sessions.spaces()).then(l => [l[0].defaultProfileId === window.__b, l[0].lastProfileId === window.__a, l[0].active.length])"
#   expect [true, true, 3]: a plain pick leaves the pin alone, last used follows, a third session
kill <PID>     # only the pid smoke.sh printed
```

Note: React renders after a microtask, so every `E` that clicks and then reads the DOM must wait about 300 ms between the click and the
read, e.g. `el.click(); new Promise(r => setTimeout(r, 300)).then(() => <read the DOM>)`; the one-liners above that read right after a
click need that wrap.

Then `node scripts/read-window.mjs 9333` before the kill must still show the `TEST COPY` banner text. Record the outputs in the
commit message. If the first `E` call reports that `awaitPromise` is not honoured (a `{}` instead of a value), stop and report:
the manual fallback is the same expressions in the DevTools console of the test copy, never of the running app.

### Manual steps for waldo

None.

## Files

Owned by this slice (no other slice edits them):

- `src/main/db/migrations/007_project_default_profile.ts` (new)
- `src/main/db/repositories.ts` (the `projects` section and the `projectsRepo` singleton only)
- `src/main/spaces/buildSpaces.ts`, `src/main/spaces/service.ts`
- `src/renderer/src/overview/prefill.ts`, `src/renderer/src/overview/pinDefault.ts` (new), `src/renderer/src/overview/NewSessionDialog.tsx`,
  `src/renderer/src/overview/OverviewProvider.tsx`
- `src/renderer/src/spaces/SpacesSection.tsx`, `src/renderer/src/spaces/useSpaces.ts`, `src/renderer/src/spaces/model.ts`, `src/renderer/src/spaces/spaces.css`
- `scripts/eval-window.mjs` (new)
- `tests/spacesDb.test.ts`, `tests/spacesBuild.test.ts`, `tests/spacesPrefill.test.ts`, `tests/spacesModel.test.ts`, `tests/spacesPin.test.ts` (new)

One-line edits to shared files:

- `src/shared/contracts.ts`: add `Space.defaultProfileId` and `sessions.setSpaceDefaultProfile` (Interfaces). Add only.
- `src/main/db/migrations/index.ts`: import `migration007` and append it to `ALL_MIGRATIONS`.
- `src/main/ipc/sessions.ts`: one handler line after `unhideSpace` (B6).
- `src/renderer/src/overview/overview.css`: one rule `.ns-check { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; font-size: 13px; }`.
- `src/renderer/src/spaces/spaces.css`: `.sp-menu` `min-width: 130px` → `min-width: 220px; max-width: 280px`; add
  `.sp-submenu { margin: 2px 0 4px 10px; border-left: 2px solid var(--line); padding-left: 4px; }`,
  `.sp-menu button { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }` (append to the existing rule),
  `.sp-menu [role=menuitemradio]::before { content: '\2003'; display: inline-block; width: 1.1em; }`,
  `.sp-menu [role=menuitemradio][aria-checked='true']::before { content: '\2713'; }`.
- `docs/slices/STATUS.md`: the `20 Default profile per space` row only. `docs/slices/README.md`: the slice 20 row only.

Not touched: `src/preload/**`, `src/shared/ipc.ts`, `src/renderer/src/lib/api.ts`, `src/main/index.ts` (slice 18b), anything under
`src/main/setups/**` or `src/main/accounts/**` (slice 19).

## Done when

`npm test`, `npm run typecheck`, `npm run build` green; M1 shown failing then reverted; the Smoke section run on a test copy with the
outputs in the commit message; `STATUS.md` row `done (<commit>)` and the README waves row updated; reviewed by `claunes-reviewer`
(`LAND`); landed on `main` with "Slice 20" in the commit title (decision 43).

## Sonnet-codeable checklist (the spec agent ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every open choice is a `P<n>` with a recommendation, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (The debugging-port `Runtime.evaluate` is already in use by `scripts/read-window.mjs`; `eval-window.mjs` adds `awaitPromise`, with the console fallback named in Smoke.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
