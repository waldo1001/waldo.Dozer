# Slice 25: Spaces sidebar: open spaces first, no folder hint, collapsible spaces

`now` (released 2026-11-05, decisions 102 and 103; the name click is decision 107). Depends on: the spaces work of decisions 77 and 78, slice 20 (decision 88) and slice 23
(decision 92), all on `main`. Decisions: 77, 78, 88, 92, 102, 103, 107, 20, 26, 43, 86. Owns: see "Files". One slice, one Sonnet session:
the three parts share `buildSpaces.ts`, `spaces/model.ts`, `SpacesSection.tsx` and their tests.

waldo's requests (verbatim): "The sorting of spaces SEEMS to be: open sessions on top. If not, make it so. If so - what is
'DevOps Templates' doing there?" and "In the same spec - please remove the folder-location, and make it so I can collapse the
spaces (I don't have to see "Done" for every workspace, but I still need to be able to browse to it..)".

## Goal

Afterwards the sidebar lists every space with at least one open session above every space without one, so an idle folder whose
history was touched last (DevOps Templates) can no longer outrank a folder with a session waiting for waldo (waldo.Jarvis). The
folder-location line under each space name is gone (the full path stays as the tooltip; only spaces sharing a folder name keep
it), and a space is collapsed by default: its name, "+", "…" and open sessions show, the Done history does not, until the space
is expanded with a caret.

**Out of scope, by name:** making a live session's activity tick while it runs; user-defined ordering or pinning of spaces;
sorting sessions inside a space; showing a running external session as open (the indexer marks every outside session `done`,
see the table); a per-space default model or mode; a "collapse all" command; remembering the expansion across restarts
(decision 103); any change to slice 23's section fold or session filter.

## Reproduction (read-only look at the real DB, 2026-11-05, by the session, not by this slice)

| Space | Open Claunes sessions | Sessions | Last activity | Today's rank | Wanted |
|---|---|---|---|---|---|
| waldo.Claunes.Agents | 5 | | 18:31:30 | 1 | 1 |
| DevOps Templates | 0 | 8 | 18:25:01 (an `external`, `done` session started 11-03 22:44 whose `ended_at` moved to 18:25:01) | 2 | 3 |
| waldo.Jarvis | 1 | | 18:21:25 | 3 | 2 |

The sort is not open-first: `buildSpaces.ts:86` orders only by `lastActivityAt`, and `lastActivityAt` (`:73`) is the newest start
or end over ALL sessions of the space, done and history included. That is decision 77 ("newest activity first") working as written.

## Verified against the code (2026-11-05, `main` at `fc3b777`, clean; slices 20, 22 and 23 landed)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Spaces are sorted by `lastActivityAt` desc, then `name.localeCompare`; nothing about open sessions | `src/main/spaces/buildSpaces.ts:86` | The comparator is the only logic change of part A (`compareSpaces`, B1) |
| `lastActivityAt` = `activityOf(ordered[0])`, the newest start or end of ANY session of the space (done, import, external included), else the project row's `lastUsedAt` | `buildSpaces.ts:23-25, 67, 73` | A done or external session moves a space; the new rule keeps that inside the second group |
| `active` = sessions with `origin === 'claunes' && status !== 'done'`; `finished` is the rest | `buildSpaces.ts:68-69` | "Open" in this spec means `active.length > 0`; `idle`, `working`, `waiting`, `interrupted`, `error` all count as open until marked Done |
| Sessions inside a space are ordered by `newestFirst` (own activity, then id) | `buildSpaces.ts:27-31, 67` | Untouched (out of scope) |
| The doc comment says "newest activity first" | `buildSpaces.ts:33-39` (line 35); also `src/renderer/src/spaces/model.ts:6` and `src/shared/contracts.ts:421` | All three comments are reworded (B1, B3, Interfaces) |
| `visibleSpaces` keeps the server order, filters hidden out, cuts at `SPACES_SHOWN = 15` unless a query or `showAll`; a query searches every visible space by name | `src/renderer/src/spaces/model.ts:7, 20-25` | No change: open spaces, being first, always land inside the 15 |
| `splitSpaces` puts a space in `hidden` by its `hidden` flag only, order kept | `model.ts:15-17` | A hidden space with an open session stays in "Hidden spaces" (B3); pinned by a test |
| Consumers of `Space[]` outside the section: `OverviewProvider` builds path→profile maps; `HistoryRoute` does `flatMap(done).find` | `src/renderer/src/overview/OverviewProvider.tsx:139-140`, `src/renderer/src/spaces/HistoryRoute.tsx:34`; `grep -rn "spaces" src/renderer/src` | Neither depends on the order. Nothing must keep the old order |
| New session folder chips and the Cmd+N default folder come from `api.sessions.recentProjects()` = `projectsRepo.recent(20)`, not from spaces | `src/renderer/src/overview/NewSessionDialog.tsx:45`, `src/main/ipc/sessions.ts:51-61` | Unaffected |
| Cmd+1..9 pick from `needsMe`, not from spaces | `OverviewProvider.tsx:96, 118`; decision 26 | Unaffected |
| `useSpaces` reloads 400 ms after any `session:summary` event (debounced, replace) and 4 s after `archive:progress`; its `hide`/`unhide` reload at once | `src/renderer/src/spaces/useSpaces.ts:48-57, 59-66` | A space moves between the groups without new code |
| `api.sessions.hideSpace` called directly (not through `useSpaces.hide`) emits nothing, so the sidebar does not refresh | `src/main/ipc/sessions.ts:65` (`spacesService().hide(path)`, no emit) | The smoke hides through the "…" menu, not the API |
| `markDone` sets `endedAt`, then `publish()`, which upserts and emits `session:summary`; an empty `start` publishes too | `src/main/sessions/manager.ts:289-298, 233, 887-898` | Both transitions reach the renderer |
| The main-process emitter forwards every event to all `BrowserWindow`s | `src/main/sessions/singleton.ts:74` | Same |
| `sessions.start` IPC calls `spacesService().recordStart(...)` after the manager's start (records the folder, unhides it, decision 77) | `src/main/ipc/sessions.ts:25-31` | A start in a hidden space unhides it; the smoke never starts in the hidden one |
| An outside transcript is indexed with `status: 'done'` whatever it is doing, and `endedAt` = the newest `timestamp` of any user/assistant line, growing with every indexed line | `src/main/archive/index/indexer.ts:336, 347-348`, `src/main/archive/index/parse.ts:165` | Why DevOps Templates moved at 18:25:01 while an outside runner was active. Out of scope here; reported as a finding |
| Tests that pin today's order: "sorts spaces by the newest session start OR end, newest first" (session `b` is `done` with the newest end and is expected FIRST), "keeps the order stable for equal activity (by name)", and "shows the 15 most recent (the list is already ordered)" | `tests/spacesBuild.test.ts:41-53, 55-59`; `tests/spacesModel.test.ts:15-20` | The first one contradicts the new rule and is rewritten (T1); the other two stay as they are |
| `project()` and `space()` test helpers build full literals (with `defaultProfileId: null`, slice 20) | `tests/spacesBuild.test.ts:7`, `tests/spacesModel.test.ts:8-10` (`path` is `/w/<name>`) | New tests use them |
| `summary()` defaults: `id 's1'`, `profileId 'p1'`, `origin 'claunes'`, `status 'idle'`, `startedAt 2026-11-05T10:00:00.000Z`, `endedAt null` | `tests/overviewHelpers.ts:3-21` | Test lines below rely on these defaults |
| The hint line `<span className="sp-hint">{pathHint(space.path)}</span>` sits under the name in shown rows and in hidden rows; both `.sp-head`s carry `title={space.path}` | `src/renderer/src/spaces/SpacesSection.tsx:49, 223` (hint), `:41, 220` (title) | B4 renders it only for duplicate names and keeps both `title`s |
| `pathHint` is used only there; its test and CSS rule | `model.ts:27-31`, `tests/spacesModel.test.ts:56-60`, `src/renderer/src/spaces/spaces.css:48-54`; `grep -rn "pathHint\|sp-hint" src tests` | All three stay (decision 103: hint only for duplicate names) |
| A space's name is the folder basename | `buildSpaces.ts:17-20, 76` | Two folders `/x/App` and `/y/App` become two spaces named `App` |
| The "Done (n)" row is a toggle button rendered for every space with history, closed by default; its state is the component-local set `doneOpen`, wired through `SpaceBlockProps.doneOpen`/`onToggleDone` | `SpacesSection.tsx:102-125` (row and list), `:137` (state), `:20, 23` (props), `:184-193` (wiring) | B5 replaces the row by a header caret and a label; `doneOpen` becomes `expanded` |
| `.sp-done-toggle` is also the style of the "Hidden spaces (n)" toggle | `SpacesSection.tsx:212`, `spaces.css:181-200` | The class stays for that toggle |
| `.sp-caret` is used by the Done toggle, the Hidden toggle and slice 20's "Default profile ▸" menu item | `SpacesSection.tsx:103, 213, 61`; `spaces.css:201-205` | The class stays; the new caret reuses it inside `.sp-expand` |
| The header `.sp-head` opens the "…" menu on `onContextMenu`; "+" and "…" are sibling `.sp-act` buttons after `.sp-name`; `.sp-act` is invisible until hover (`opacity: 0`); the menu block (slice 20) follows "…" inside `.sp-head` | `SpacesSection.tsx:39-93`, `spaces.css:55-82` | The caret gets its own class, always visible (B7), and goes before `.sp-name`; the menu block is not touched |
| `.sp-head` padding is `3px 2px 3px 8px`; hidden rows reuse `.sp-head` with `hidden-row` | `spaces.css:29`, `SpacesSection.tsx:220`, `spaces.css:224-227` | B7 moves the left padding to 4px for space rows and keeps 8px for hidden rows |
| `SpaceBlock` receives `space`, `activeId`, `doneOpen`, `menuOpen`, `startable`, `onToggleDone`, `onOpenMenu` (slice 20 added `menuOpen`, `startable` and the menu) | `SpacesSection.tsx:17-27` | This slice swaps `doneOpen`/`onToggleDone` for `expanded`/`hint`/`onToggleExpanded` and leaves the rest |
| Slice 23: Spaces is a foldable section; `collapsedSections.has('spaces')` hides only the inner `<div id="section-spaces">`, so `SpacesSection` stays mounted while folded | `SpacesSection.tsx:164-168`; `src/renderer/src/shell/Sidebar.tsx:23-33` (`SectionToggle`) | The per-space `expanded` state survives a fold; the two collapses never read each other's state (slice 23 B4) |
| Slice 23: while an account or profile filter is set, `SpacesSection` renders `filterSpacesBySession(spaces, filter, state.profiles)`, which keeps only matching `active` sessions, drops spaces without one, and sets `done: []`, `historyCount: 0`, `hidden: false` on the kept ones; the "Hidden spaces (n)" group is not rendered | `SpacesSection.tsx:142-146, 210`; `src/renderer/src/spaces/sessionFilter.ts:20-28` | While filtered every shown space has nothing to expand: its caret is disabled and hidden, `.sp-name` does nothing, and a collapsed and an expanded space look the same (B10) |
| Slice 23: the section's `spaces` (from `useOverview`) is the unfiltered list; `filtered` and `shown` derive from it | `SpacesSection.tsx:132, 143, 145` | `autoExpand` and `duplicateNames` take the unfiltered `spaces` (B4, B6) |
| Slice 23: an account row click filters and unfolds Spaces; the chip's × has `aria-label="Show all spaces"`; account rows are `.profile-row` inside `[aria-label="Accounts"]` | `Sidebar.tsx:91, 106-110`; `SpacesSection.tsx:170-176` | The smoke drives the filter the same way slice 23's smoke did |
| Persisted sidebar UI state today: the width (`claunes.sidebarWidth`) and the section fold (`claunes.sidebar.collapsed`, slice 23); nothing per space | `src/renderer/src/shell/Layout.tsx:8, 41`; `src/renderer/src/shell/ShellProvider.tsx:49, 116` | Decision 103: the per-space expansion is component state, not persisted |
| The detail route for a Done session is `{ kind: 'history', sessionId }`; the section reads it as `activeId`, else the selected live session | `SpacesSection.tsx:140-141`, `src/renderer/src/App.tsx:21`, `HistoryRoute.tsx:34` | B6: that id decides which space auto-expands |
| Route kinds are add-only, string-keyed | `src/renderer/src/shell/store.ts:7-12` | No route change needed |
| Tests run under vitest `environment: 'node'`, no DOM library | `vitest.config.mts:10` | Every rule lives in a pure function in `spaces/model.ts` or `buildSpaces.ts`; components only wire them |
| `scripts/eval-window.mjs` is on `main` (Runtime.evaluate with `awaitPromise: true`, `returnByValue: true`; prints JSON, exit 1 on an exception) | `scripts/eval-window.mjs:1-3, 15-23` | The smoke uses it |
| A start on the fake SDK needs a profile on an account; slice 23's smoke started sessions on freshly created `Test-*` accounts that way and kept ids in shell variables because `location.reload()` wipes `window.__*` | `manager.ts:185-197`; `docs/slices/23-sidebar-collapse-and-account-filter.md` Smoke (`A=$(E ...)`, `location.reload()`) | The smoke follows the same pattern |
| `smoke.sh` launches with `--user-data-dir="$CLAUNES_HOME/electron-user-data"` and `CLAUNES_TEST_COPY=1`; `SMOKE_KEEP=1` prints `app left running, pid <PID>` | `scripts/smoke.sh:19-21, 39` | Scratch only |
| Slice 21b (session tabs) plans `onClick={() => select({ kind: 'space', path: space.path })}` on the `.sp-name` div | `docs/slices/21-session-tabs.md` | Decision 107: this slice gives `.sp-name` NO `onClick`; only the caret button toggles, and 21b adds the select click, so the two never share a handler |
| Slice 22 (account handover) touched none of this slice's files | `git log --oneline 5a89331..fc3b777 -- src/main/spaces src/renderer/src/spaces tests/spacesBuild.test.ts tests/spacesModel.test.ts` lists only slice 20 and 23 commits | Nothing to adapt |

Line numbers are those of `main` at `fc3b777`. Anchor on the quoted code, not on the number.

## Behaviour

Numbering is `B<n>`; each names its file and function. Strings are literal.

**Part A: order (decision 102, refines decision 77)**

1. **B1 Comparator.** `compareSpaces(a, b)` in `src/main/spaces/buildSpaces.ts` (exported): first the open rank (a space with
   `active.length > 0` before one with `active.length === 0`), then `lastActivityAt` desc (ISO text compare, as today), then
   `a.name.localeCompare(b.name)`, then `a.path.localeCompare(b.path)` (reversible choice of the review, not a decision: two folders
   with one name and equal activity, such as `/x/App` and `/y/App`, otherwise keep the arbitrary order the database returned). `buildSpaces` ends with `return spaces.sort(compareSpaces)` (replaces the inline comparator on
   `:86`). Nothing else in `buildSpaces` changes: `lastActivityAt` keeps counting done and history sessions, so inside the second
   group a folder touched by history still rises. In the doc comment (`:33-39`) the words "newest activity first" become "open
   spaces (at least one live Claunes session) first, then newest activity, then name".
2. **B2 Moving between the groups.** No new code: `useSpaces` reloads 400 ms after `session:summary`; `start` and `markDone`
   both publish one. A space enters the first group when a session starts in it and leaves it when its last open session is
   marked Done (`interrupted` and `error` sessions keep it open until marked Done, as they stay listed above Done today).
3. **B3 Hidden spaces.** Unchanged: `splitSpaces` (`model.ts:15-17`) files a space by its `hidden` flag only. A hidden space
   with an open session stays under "Hidden spaces (n)" (decision 77: starting a session there unhides it; an already open
   one does not). Inside each of the Hidden group and the shown list the server order (B1) is kept. `SPACES_SHOWN` stays 15; the
   comment on `model.ts:6` reads "With no filter the sidebar lists this many spaces (open spaces first, then newest activity) and
   offers "Show all"."

**Part A2: folder hint only for duplicate names (decision 103)**

4. **B4 Hint line.** `SpacesSection` computes `const dupes = useMemo(() => duplicateNames(spaces), [spaces])` over the unfiltered
   `spaces` of `useOverview()` (hidden included). A shown row gets `hint={dupes.has(space.name) ? pathHint(space.path) : null}`
   and `SpaceBlock` renders `{hint !== null && <span className="sp-hint">{hint}</span>}` under `.sp-title`. The hidden rows
   (`:220-224`) apply the same condition inline. So two spaces named `App` show `~/x` and `~/y` under their names and every
   unique name shows nothing. `title={space.path}` stays on both `.sp-head`s. `pathHint`, its test and `.sp-hint` stay.

**Part B: collapsible spaces (decision 103)**

5. **B5 Collapsed and expanded** (`SpaceBlock`). A space is collapsed or expanded. The state lives in `SpacesSection` as
   `const [auto, setAuto] = useState<AutoExpandState>({ expanded: new Set(), lastAuto: null })`, which replaces `doneOpen`
   (`:137`); empty at mount, so every space starts collapsed. Collapsed shows the header (caret, name, "+", "…", the menu) and
   every open session exactly as today. Expanded adds, under the open sessions and only when `space.historyCount > 0`: a label
   `<div className="sp-done-label">Done ({space.historyCount})</div>` (not a button), the `done` list and the
   `Show all {space.historyCount} in Archive` link, rendered exactly as today's `doneOpen` branch (`:110-121`). The "Done (n)"
   toggle button (`:102-107`) is removed; `.sp-done-toggle` stays for "Hidden spaces (n)".
6. **B6 Auto-expand for a selected Done session.** `autoExpand(state, spaces, selectedId)` in `model.ts` (pure): when
   `selectedId` is the id of a session in some space's `done` list and `selectedId !== state.lastAuto`, the result is a new
   object with that space's path added to `expanded` (a new set) and `lastAuto = selectedId`; otherwise the input state object is
   returned unchanged. `SpacesSection` runs `useEffect(() => setAuto((s) => autoExpand(s, spaces, activeId)), [activeId, spaces])`
   with the unfiltered `spaces` and `activeId` as on `:141` (returning the same object makes React skip the render). The space of
   a Done session opened through the `history` route (a click in the sidebar, the archive, a handover link, any later way) is
   expanded so the selected row is visible, and a user who collapses it afterwards is not overruled by the next spaces refresh
   (same id → unchanged). Selecting a live session never expands anything. A selected Done session whose space has not loaded
   yet expands it once it arrives (`lastAuto` is only set when a space was found). The name filter (`query`) does not touch
   `expanded`: a space keeps its state while filtered out and shows it again when it matches.
7. **B7 Toggle control.** The header becomes, as the first child of `.sp-head`, before `.sp-name`:
   `<button className="sp-expand" aria-expanded={expanded} aria-label={expanded ? \`Collapse ${space.name}\` : \`Expand ${space.name}\`} disabled={!canExpand(space)} onClick={onToggleExpanded}><span className="sp-caret" aria-hidden>{expanded ? '▾' : '▸'}</span></button>`.
   `.sp-name` gets NO `onClick` (decision 107: a click on the name is reserved for slice 21b, which selects the space; only the
   caret toggles). A space with nothing to expand has its button disabled and `visibility: hidden` (width kept, so names align). The button is a real
   button, so Enter and Space work and it is reachable with Tab; the "+" and "…" buttons, the menu block and the `onContextMenu`
   of `.sp-head` are untouched (clicks on them do not reach `.sp-name`). `SpacesSection` passes
   `expanded={auto.expanded.has(space.path)}` and `onToggleExpanded={() => setAuto((s) => ({ ...s, expanded: toggleExpanded(s.expanded, space.path) }))}`.
   `toggleExpanded(expanded, path)` in `model.ts` returns a new set with the path added or removed (never mutates its input).
   `canExpand(space)` in `model.ts` is `space.historyCount > 0`. The hidden-rows header (`:220`) gets no caret.
8. **B8 No persistence.** `auto` is component state: every launch (and every `location.reload()`) starts with every space
   collapsed. No `localStorage` key, no database column, no IPC.
9. **B9 Keyboard and text.** `aria-expanded` is on the caret only; `.sp-done-label` has no role. The shown texts of this slice:
   `Done ({n})`, `Show all {n} in Archive` (unchanged), `Expand {name}`, `Collapse {name}`.
10. **B10 With slice 23's fold and filter.**
    - Section fold: folding Spaces hides everything under the Spaces header; `SpacesSection` stays mounted, so `auto` is kept and
      unfolding shows every space in the state it had. Neither collapse reads or writes the other's state (slice 23 B4).
    - Account or profile filter: the shown spaces come from `filterSpacesBySession`, which gives every kept space
      `historyCount: 0`, so `canExpand` is false: the caret is disabled and invisible, no Done label or
      Done rows show, and a collapsed and an expanded space look the same (the header plus the matching open sessions). The
      filter does not change `auto`; clearing the chip shows every space in its earlier state. Open sessions that the filter
      drops are not shown in collapsed or expanded spaces (they belong to another account or profile); a space whose open
      sessions all belong elsewhere is not listed while filtered (slice 23 B8). The order while filtered is the server order
      (B1); every kept space is open, so it reduces to newest activity, then name.
    - `autoExpand` runs on the unfiltered `spaces`, so opening a Done session while a filter is set expands its space in `auto`;
      it shows expanded once the filter is cleared.

## Interfaces

`src/main/spaces/buildSpaces.ts` (addition; `buildSpaces` signature unchanged):

```ts
/** Decision 102 (refines 77): spaces with an open session (`active.length > 0`) first; inside each group newest activity first, then name, then path. */
export function compareSpaces(a: Pick<Space, 'active' | 'lastActivityAt' | 'name' | 'path'>, b: Pick<Space, 'active' | 'lastActivityAt' | 'name' | 'path'>): number
```

`src/renderer/src/spaces/model.ts` (additions, appended after `shouldOfferArchiveLink`; `pathHint` stays):

```ts
/** Decision 103: folder names shared by more than one space (hidden ones included, case-sensitive); only those get the parent-path hint. */
export function duplicateNames(spaces: readonly Pick<Space, 'name'>[]): Set<string>

/** Decision 103: a space can be expanded only when it has Done or history sessions. */
export function canExpand(space: Pick<Space, 'historyCount'>): boolean

/** Decision 103: new set with `path` added or removed; never mutates the input. Empty means every space is collapsed. */
export function toggleExpanded(expanded: ReadonlySet<string>, path: string): Set<string>

export interface AutoExpandState {
  expanded: ReadonlySet<string>
  /** The last selected Done session this state expanded for; the same id never expands twice (the user may have collapsed it). */
  lastAuto: string | null
}
/** Decision 103: expands the space of a selected Done session once; returns the same object when nothing changes. */
export function autoExpand(state: AutoExpandState, spaces: readonly Pick<Space, 'path' | 'done'>[], selectedId: string | null): AutoExpandState
```

`src/renderer/src/spaces/SpacesSection.tsx`: `SpaceBlockProps` loses `doneOpen` and `onToggleDone` and gains `expanded: boolean`,
`hint: string | null`, `onToggleExpanded(): void`; `space`, `activeId`, `menuOpen`, `startable`, `onOpenMenu` stay. `SpacesSection`
state: `const [auto, setAuto] = useState<AutoExpandState>({ expanded: new Set(), lastAuto: null })` replaces `doneOpen`. Imports
gain `duplicateNames`, `canExpand`, `toggleExpanded`, `autoExpand`, `type AutoExpandState` from `./model`.

`src/shared/contracts.ts`: no field change. The comment on `sessions.spaces()` (`:421`) is reworded to "Decisions 77, 78, 102, 103:
every project folder with its active sessions, Done and history group, remembered profile; open spaces first, then newest
activity. Hidden spaces are included, flagged."

`src/renderer/src/spaces/spaces.css` (exact rules, appended at the end of the file):

```css
/* Collapsible spaces (decision 103) */
.sp-expand { flex: none; width: 16px; height: 22px; padding: 0; border: 0; background: transparent; color: var(--muted); cursor: pointer; -webkit-app-region: no-drag; }
.sp-expand:hover { color: var(--text); }
.sp-expand:disabled { visibility: hidden; }
.sp-name { cursor: default; } /* slice 21b sets pointer when it adds the select click (decision 107) */
.sp-done-label { padding: 3px 6px 2px 12px; color: var(--muted); font-size: 12px; }
.sp-head.hidden-row { padding-left: 8px; }
```

and in the existing `.sp-head` rule (`:29`) `padding: 3px 2px 3px 8px;` becomes `padding: 3px 2px 3px 4px;` so the caret sits where
the name started; hidden rows keep 8px through the appended rule. The `.sp-done-toggle`, `.sp-caret` and `.sp-hint` rules stay.

## Decisions

Followed: 77 (a space is a project folder; hide deletes nothing; starting in a hidden space unhides it; 15 shown + Show all +
filter), 78 (Done group bounded at 50, "Show all in Archive", a Done session opens through the history route), 88 (the space's
"…" menu with "Default profile ▸" stays as it is), 92 (slice 23: section fold, account/profile filter, no Done rows while
filtered), 20 and 26 (Needs me and Cmd+1..9 are untouched), 43 (land only green), 86 (roles).

Released as **decisions 102 (P1) and 103 (P2-P7)** (waldo, 2026-11-05, every choice as recommended):

- 102 (was P1) Sort: open spaces (a live Claunes session, not Done) first; inside each group newest activity (start or end, history
  included), then name; hidden spaces keep their group; a space drops back when its last open session is marked Done. Refines 77.
- 103 (was P2) Folder hint: shown only for spaces whose folder name is shared by another space (hidden included); the full path stays the tooltip.
- 103 (was P3) A collapsed space shows its header and open sessions; collapsing hides only the Done history.
- 103 (was P4) Default: collapsed.
- 103 (was P5) No persistence: component state, every launch starts collapsed.
- 103 (was P6) The name filter never changes the expansion; opening a Done session expands its space once and a later collapse is respected.
- 103 (was P7) Toggle: a caret button first in the header (`aria-expanded`, `Expand/Collapse <name>`), hidden when there is
  nothing to expand. Decision 107 (was slice 21 P9): a click on the name does not toggle; only the caret does.

Concrete choices this spec makes inside those (reversible): `autoExpand` keys on the last auto-expanded id rather than on a
timestamp; the duplicate check is case-sensitive and spans hidden spaces; the `Done (n)` label is not a control; `canExpand` is a
named helper so the filter case is testable.

## State of `main` this slice builds on

- Slice 20 (decision 88) is on `main` (`e9706ce`, landed `fed9629`): `Space.defaultProfileId`, `SpaceProject.defaultProfileId`,
  `SpaceBlock` with `menuOpen`, `startable` and the "…" menu holding "Default profile ▸" and "Hide space"
  (`SpacesSection.tsx:57-92`), `preselectProfileOf` and `defaultProfileItems` in `model.ts:49-68`, both test helpers with
  `defaultProfileId: null`, and `scripts/eval-window.mjs`.
- Slice 22 (decisions 90, 91) is on `main` and touches none of this slice's files.
- Slice 23 (decision 92) is on `main` (`4d77bab`, landed `f57c8c3`): the Spaces header is `SectionToggle id="spaces"`, the
  section body is `<div id="section-spaces">` rendered only when not folded, the filter chip and `filterSpacesBySession` decide
  what is shown, and "Hidden spaces (n)" is rendered only without a filter (`SpacesSection.tsx:163-233`). Its spec's B4 "Two
  different collapses" names this slice's per-space collapse (`expanded`, `sp-expand`, `sp-caret`); the key
  `claunes.spaces.expanded` it mentions is not used (decision 103: no persistence).
- No other open slice edits this slice's files now. Slice 21b plans the select click on `.sp-name`; decision 107 keeps this slice
  off that element (no `onClick`), so whichever of the two lands second needs no merge of handlers.

## Tests (Red first)

Rewrite, one line: in `tests/spacesBuild.test.ts:45` session `b` loses `status: 'done'` (all three open) so "sorts spaces by the
newest session start OR end, newest first" keeps asserting `['ended-late', 'started-late', 'old']` inside one group (T1).

`tests/spacesBuild.test.ts`, new `describe('buildSpaces: open spaces first (decision 102)')`; add `compareSpaces` to the import on `:2`:

- open before newer-but-done: `buildSpaces([summary({ id:'o', projectPath:'/w/open', startedAt:'2026-11-01T10:00:00.000Z' }), summary({ id:'q', projectPath:'/w/quiet', status:'done', startedAt:'2026-11-01T10:00:00.000Z', endedAt:'2026-11-05T18:00:00.000Z' })], [], [])` → names `['open','quiet']` and `spaces[1].lastActivityAt === '2026-11-05T18:00:00.000Z'` (activity still counts, only the group changed).
- an external session never lifts a space above an open one (DevOps Templates): `[summary({ id:'x', projectPath:'/w/ext', origin:'external', status:'done', profileId:'acc', startedAt:'2026-11-03T22:44:00.000Z', endedAt:'2026-11-05T18:25:01.000Z' }), summary({ id:'j', projectPath:'/w/live', startedAt:'2026-11-05T18:21:25.000Z' })]` → names `['live','ext']`, `spaces[1].active` is `[]`.
- inside each group newest activity then name: open `x` (`/w/x`, started 11-02), `y` (`/w/y`, started 11-04); done `m` (`/w/m`, ended 11-05), `n` (`/w/n`, started 11-02, ended 11-03: its start is before its end so the order comes from activity, not from the name); done `b2` (`/w/b2`) and `a2` (`/w/a2`) both ended `2026-11-01T00:00:00.000Z` → `['y','x','m','n','a2','b2']`.
- a space drops when its last open session is done: the "open before newer-but-done" fixture with `o` also `status:'done'` (no `endedAt`) → `['quiet','open']`.
- interrupted and error sessions keep a space open: `summary({ id:'i', projectPath:'/w/i', status:'interrupted', startedAt:'2026-11-01T10:00:00.000Z' })` vs `summary({ id:'d', projectPath:'/w/d', status:'done', endedAt:'2026-11-05T10:00:00.000Z' })` → `['i','d']`; the same with `status:'error'`.
- a hidden space is sorted like any other and still flagged: sessions `summary({ id:'h', projectPath:'/w/h', startedAt:'2026-11-01T10:00:00.000Z' })` (open) and `summary({ id:'d', projectPath:'/w/d', status:'done', endedAt:'2026-11-05T10:00:00.000Z' })`, projects `[project('/w/h', { hiddenAt:'2026-11-02T00:00:00.000Z' })]` → `['h','d']` and `spaces[0].hidden === true`.
- `compareSpaces` is the exported rule: `const open = { path:'/w/open', name:'open', lastActivityAt:'2026-11-01T00:00:00.000Z', active:[summary()] }; const quiet = { path:'/w/quiet', name:'quiet', lastActivityAt:'2026-11-05T00:00:00.000Z', active:[] }; [quiet, open].sort(compareSpaces)` → `open` first; two open with equal `lastActivityAt` named `b` and `a` (paths `/w/b`, `/w/a`) → `a` first.
- equal name and equal activity fall back to the path: `const y = { path:'/y/App', name:'App', lastActivityAt:'2026-11-01T00:00:00.000Z', active:[] }; const x = { ...y, path:'/x/App' }; [y, x].sort(compareSpaces).map((s) => s.path)` → `['/x/App','/y/App']`.

`tests/spacesModel.test.ts` (add `duplicateNames`, `canExpand`, `toggleExpanded`, `autoExpand` to the import on `:3`; import `filterSpacesBySession` from `../src/renderer/src/spaces/sessionFilter`), new `describe('collapsible spaces (decision 103)')`:

- `splitSpaces` keeps a hidden space with an open session in `hidden`: `splitSpaces([space('a', { hidden:true, active:[summary()] }), space('b')])` → `hidden` names `['a']`, `visible` names `['b']`.
- `visibleSpaces` keeps the server order so open spaces fit the 15: 40 spaces where indexes 0..4 have `active:[summary()]` → `shown.slice(0,5)` all have `active.length === 1`, `more === 25`.
- `duplicateNames`: `[space('App', { path:'/x/App' }), space('App', { path:'/y/App' }), space('b')]` → `new Set(['App'])`; `[space('a'), space('b')]` → empty; a hidden duplicate counts: `[space('App', { path:'/x/App' }), space('App', { path:'/y/App', hidden:true })]` → `new Set(['App'])`; case-sensitive: `[space('App', { path:'/x/App' }), space('app', { path:'/y/app' })]` → empty.
- `canExpand`: `space('a', { historyCount: 1 })` → `true`; `space('a')` → `false`.
- a filtered space has nothing to expand (slice 23): `filterSpacesBySession([space('a', { active:[summary({ profileId:'p1' })], done:[summary({ id:'d1', status:'done' })], historyCount:1 })], { kind:'profile', profileId:'p1' }, [])` → one space, `canExpand(result[0]) === false`.
- `toggleExpanded` adds then removes and never mutates: `const s = new Set(['/w/a']); toggleExpanded(s, '/w/b')` → equals `new Set(['/w/a','/w/b'])` and `s.size === 1`; `toggleExpanded(new Set(['/w/a']), '/w/a')` → empty.
- `autoExpand` expands the space of a selected Done session once: `autoExpand({ expanded:new Set(), lastAuto:null }, [space('a'), space('b', { done:[summary({ id:'d1', status:'done' })] })], 'd1')` → `expanded` has `/w/b` only, `lastAuto === 'd1'`.
- the same id does not re-expand after a collapse: `const st = { expanded:new Set<string>(), lastAuto:'d1' }; autoExpand(st, sameSpaces, 'd1')` → `toBe(st)`.
- a live session or no selection changes nothing: `const st = { expanded:new Set<string>(), lastAuto:null }; autoExpand(st, [space('a', { active:[summary({ id:'l1' })] })], 'l1')` → `toBe(st)`; `autoExpand(st, sameSpaces, null)` → `toBe(st)`.
- spaces that arrive later still expand: `autoExpand(st, [], 'd1')` → `toBe(st)` (so `lastAuto` stays `null`); then `autoExpand(st, sameSpaces, 'd1')` → `expanded` has `/w/b`.
- `pathHint` tests at `:56-60` stay unchanged.

**Mutation M1 (required):** in `compareSpaces` drop the open-first clause (start at the `lastActivityAt` compare). Must fail
`tests/spacesBuild.test.ts` "open before newer-but-done" and "an external session never lifts a space above an open one".
Revert.
**Mutation M2 (required):** make `autoExpand` return its input unchanged in every case. Must fail
`tests/spacesModel.test.ts` "autoExpand expands the space of a selected Done session once". Revert.
Optional M3: `duplicateNames` returns an empty set; must fail its first case.

## Smoke

Fake SDK, scratch home, `Test-*` only. Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app
(`CLAUNES_AGENTS_APP`); never write into `dist-next/` or the running app's folder. When a copy of this repo runs (you are inside
Claunes: `CLAUNES_AGENTS_SESSION=1`), build a copy first: `scripts/build-app-copy.sh --adhoc`, then `export SMOKE_APP=<the bundle
it prints>`. `W` waits so the 400 ms spaces refresh or a React render has happened. Expected outputs follow `#`.

```sh
export CLAUNES_HOME=$(mktemp -d)
mkdir -p "$CLAUNES_HOME/a" "$CLAUNES_HOME/b" "$CLAUNES_HOME/c" "$CLAUNES_HOME/x/App" "$CLAUNES_HOME/y/App"
CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333          # window text (TEST COPY banner) and "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9333 "$1"; }
W='new Promise(r => setTimeout(r, 700))'                        # step 3 below waits 1500 ms: the first refresh after launch can take longer than 700 ms
ACC=$(E "window.claunes.accounts.create({label:'Test-Acc'}).then(a => a.id)" | tr -d '"')
P=$(E "window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', accountId: '$ACC'}).then(p => p.id)" | tr -d '"')
E "location.reload()"; sleep 2                                 # the sidebar picks up the account (needed for the filter step)
S1=$(E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/a'}).then(s => s.id)" | tr -d '"')
S2=$(E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/b'}).then(s => s.id)" | tr -d '"')
E "window.claunes.sessions.spaces().then(l => l.map(s => s.name))"                                   # ["b","a"]: both open, b newer
E "window.claunes.sessions.markDone('$S2').then(() => window.claunes.sessions.spaces()).then(l => l.map(s => [s.name, s.active.length]))"
#   [["a",1],["b",0]]: b has the newest activity (its end) and nothing open, so it drops below a
E "new Promise(r => setTimeout(r, 1500)).then(() => [...document.querySelectorAll('.sp-title')].map(e => e.textContent))"   # ["a","b"]: the sidebar followed
E "document.body.innerText.includes('Done (')"                                                       # false: collapsed by default
E "document.querySelector('[aria-label=\"Expand a\"]').disabled"                                     # true: a has no history, caret hidden
E "document.querySelector('[aria-label=\"Expand b\"]').click(); $W.then(() => [document.body.innerText.includes('Done (1)'), document.querySelector('.sp-done-label') !== null, document.querySelector('.sp-done-toggle') === null])"   # [true,true,true]
E "document.querySelector('[aria-label=\"Collapse b\"]').click(); $W.then(() => [document.body.innerText.includes('Done ('), document.querySelector('[aria-label=\"Expand b\"]').getAttribute('aria-expanded')])"   # [false,"false"]
E "[...document.querySelectorAll('.sp-name')].forEach(n => n.click()); $W.then(() => [document.querySelector('[aria-label=\"Expand b\"]').getAttribute('aria-expanded'), document.body.innerText.includes('Done (')])"   # ["false",false]: a click on a name toggles nothing (decision 107)
E "document.querySelectorAll('.sp-hint').length"                                                     # 0: no folder location under unique names
E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/x/App'}).then(() => window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/y/App'})).then(() => new Promise(r => setTimeout(r, 1800))).then(() => window.claunes.sessions.spaces()).then(l => { const app = l.filter(s => s.name === 'App'); return [[...document.querySelectorAll('.sp-hint')].map(e => e.textContent.slice(-2)), app.map(s => s.path.slice(-6)), app[0].lastActivityAt === app[1].lastActivityAt] })"
#   [["/y","/x"],["/y/App","/x/App"],false] when y started in a later millisecond, [["/x","/y"],["/x/App","/y/App"],true] when both started in the
#   same millisecond (the path tie-break, unit-tested in "equal name and equal activity fall back to the path"). Either way the first two
#   lists agree: only the two spaces named App get their parent folder, in the server's order. (The 1800 ms wait covers a slow first refresh.)
E "document.querySelector('.sp-head[title=\"$CLAUNES_HOME/a\"]') !== null"                           # true: the full path stays as the tooltip
E "document.querySelector('[aria-label=\"More for a\"]').click(); $W.then(() => { [...document.querySelectorAll('.sp-menu [role=menuitem]')].find(b => b.textContent === 'Hide space').click(); return $W }).then(() => document.body.innerText.includes('Hidden spaces (1)'))"   # true: an open session does not keep a space out of Hidden
E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/b'}).then(() => window.claunes.sessions.spaces()).then(l => l.map(s => s.name))"   # ["b","App","App","a"]: b is open again and first; a (hidden, open, oldest) last
E "$W.then(() => { document.querySelector('[aria-label=\"Expand b\"]').click(); return $W }).then(() => { document.querySelector('.sp-session.done').click(); return $W }).then(() => [document.querySelector('[aria-label=\"Collapse b\"]') !== null, document.querySelector('.sp-session.done.selected') !== null])"
#   [true,true]: the Done session is open in the history route and its space stays expanded across the refresh
E "document.querySelector('[aria-label=\"Collapse b\"]').click(); window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/c'}).then(() => $W).then(() => document.querySelector('[aria-label=\"Expand b\"]') !== null)"
#   true: a collapse is not overruled by the next spaces refresh while the same Done session stays selected
E "document.querySelector('[aria-label=\"Expand b\"]').click(); $W.then(() => document.body.innerText.includes('Done (1)'))"   # true: b expanded again
E "[...document.querySelectorAll('[aria-label=\"Accounts\"] .profile-row')].find(b => b.textContent.includes('Test-Acc')).click(); $W.then(() => [document.querySelector('.sp-filter-chip')?.textContent, [...document.querySelectorAll('.sp-title')].map(e => e.textContent), [...document.querySelectorAll('.sp-expand')].every(b => b.disabled), document.body.innerText.includes('Done (')])"
#   ["Open sessions on Test-Acc×",["c","b","App","App","a"],true,false]: filtered, no carets and no Done rows (a, hidden, is listed: decision 92 P8)
E "document.querySelector('[aria-label=\"Show all spaces\"]').click(); $W.then(() => [document.querySelector('[aria-label=\"Collapse b\"]') !== null, document.body.innerText.includes('Done (1)')])"   # [true,true]: the filter left b's expansion alone
E "[...document.querySelectorAll('.section-toggle')][2].click(); $W.then(() => { [...document.querySelectorAll('.section-toggle')][2].click(); return $W }).then(() => document.querySelector('[aria-label=\"Collapse b\"]') !== null)"   # true: folding Spaces keeps every space's state
E "location.reload()"; sleep 2
E "document.querySelector('[aria-label=\"Expand b\"]') !== null && !document.body.innerText.includes('Done (')"   # true: not remembered across a reload (decision 103)
node scripts/read-window.mjs 9333        # still shows the TEST COPY banner text
kill <PID>                               # only the pid smoke.sh printed; then rm -rf "$CLAUNES_HOME"
```

If an expected value differs only in the chip text (the × glyph) adapt the comparison, not the code. If `eval-window.mjs` prints
`{}` instead of a value, `awaitPromise` was not honoured: stop and report. Record the outputs in the commit message.

### Manual steps for waldo

None for the slice. After the deploy: open the real app and check that waldo.Claunes.Agents and waldo.Jarvis sit above DevOps
Templates, and that no "Done (n)" row shows until a space is expanded.

## Files

Owned by this slice (no other slice edits them meanwhile):

- `src/main/spaces/buildSpaces.ts` (the comparator and the doc comment only)
- `src/renderer/src/spaces/model.ts` (appended functions and the `:6` comment), `src/renderer/src/spaces/SpacesSection.tsx`
  (`SpaceBlock`, `SpaceBlockProps`, the hidden-row hint, the `doneOpen` → `auto` state and its wiring; the filter chip, the fold
  and the menu block stay as they are), `src/renderer/src/spaces/spaces.css` (the `.sp-head` padding and the appended block)
- `tests/spacesBuild.test.ts`, `tests/spacesModel.test.ts`

One-line edits to shared files:

- `src/shared/contracts.ts`: the comment on `sessions.spaces()` (`:421`) only; no field, type or method changes (add-only kept).
- `docs/slices/STATUS.md`: the `25 Spaces sidebar order and collapse` row only. `docs/slices/README.md`: the slice 25 row only.

Not touched: `src/main/sessions/**`, `src/main/archive/**` (the external-session finding is not fixed here), `src/main/db/**`,
`src/main/ipc/**`, `src/preload/**`, `src/renderer/src/overview/**`, `src/renderer/src/shell/**` and
`src/renderer/src/spaces/sessionFilter.ts` (slice 23), `useSpaces.ts`, `HistoryRoute.tsx`, `DECISIONS.md` (102 and 103 are already there).

## Done when

`npm test`, `npm run typecheck`, `npm run build` green; M1 and M2 shown failing then reverted; the Smoke section run on a test copy
with the outputs in the commit message; `STATUS.md` row `done (<commit>)` and the README waves row updated; reviewed by
`claunes-reviewer` (`LAND`); landed on `main` with "Slice 25" in the commit title (decision 43).

## Sonnet-codeable checklist (the spec agent ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every open choice is a `P<n>` with a recommendation, or already a numbered decision. (All are decisions 102 and 103.)
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (No SDK, CLI or new Electron behaviour: the smoke reuses `eval-window.mjs` and slice 23's smoke pattern.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
