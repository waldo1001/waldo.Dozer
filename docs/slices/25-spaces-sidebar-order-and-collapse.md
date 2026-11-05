# Slice 25: Spaces sidebar: open spaces first, no folder hint, collapsible spaces

**Released by waldo 2026-11-05** (P1 = decision 102, P2-P7 = decision 103, all as recommended). Before coding, re-run "Verified against the code": slice 23 (`f57c8c3`) landed after it and changed the `SpacesSection` function, `spaces.css` and the Spaces header (section fold, filter chip, `SectionToggle` imported from `Sidebar.tsx`). Depends on: the spaces work of decisions 77 and 78 (`b297815`), **slice 20 landed on `main`**
(it edits the same five files; see "Coordination with slice 20"). Decisions: 77, 78, 20, 26, 43, 86, plus **P1 to P7** below.
Owns: see "Files". One slice, one Sonnet session: the three parts share `buildSpaces.ts`, `spaces/model.ts`,
`SpacesSection.tsx` and their tests.

waldo's requests (verbatim): "The sorting of spaces SEEMS to be: open sessions on top. If not, make it so. If so - what is
'DevOps Templates' doing there?" and "In the same spec - please remove the folder-location, and make it so I can collapse the
spaces (I don't have to see "Done" for every workspace, but I still need to be able to browse to it..)".

## Goal

Afterwards the sidebar lists every space with at least one open session above every space without one, so an idle folder whose
history was touched last (DevOps Templates) can no longer outrank a folder with a session waiting for waldo (waldo.Jarvis). The
folder-location line under each space name is gone (the full path stays as the tooltip), and a space is collapsed by default:
its name, "+", "…" and open sessions show, the "Done (n)" history does not, until the space is expanded with a caret.

**Out of scope, by name:** making a live session's activity tick while it runs; user-defined ordering or pinning of spaces;
sorting sessions inside a space; showing a running external session as open (see the finding in the report: the indexer marks
every outside session `done`); a per-space default model or mode; a "collapse all" command.

## Reproduction (read-only look at the real DB, 2026-11-05, by the session, not by this slice)

| Space | Open Claunes sessions | Sessions | Last activity | Today's rank | Wanted |
|---|---|---|---|---|---|
| waldo.Claunes.Agents | 5 | | 18:31:30 | 1 | 1 |
| DevOps Templates | 0 | 8 | 18:25:01 (an `external`, `done` session started 11-03 22:44 whose `ended_at` moved to 18:25:01) | 2 | 3 |
| waldo.Jarvis | 1 | | 18:21:25 | 3 | 2 |

The sort is not open-first: `buildSpaces.ts:81` orders only by `lastActivityAt`, and `lastActivityAt` (`:69`) is the newest start
or end over ALL sessions of the space, done and history included. That is decision 77 ("newest activity first") working as written.

## Verified against the code (2026-11-05, `main` at `5a89331`, clean; slice 20 inspected read-only in `../waldo.Claunes.Agents-wt/slice-20`, uncommitted)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Spaces are sorted by `lastActivityAt` desc, then `name.localeCompare`; nothing about open sessions | `src/main/spaces/buildSpaces.ts:81` | The comparator is the only logic change of part A (`compareSpaces`, B1) |
| `lastActivityAt` = `activityOf(ordered[0])`, the newest start or end of ANY session of the space (done, import, external included), else the project row's `lastUsedAt` | `buildSpaces.ts:20-23, 64, 69` | A done or external session moves a space; the new rule keeps that inside the second group |
| `active` = sessions with `origin === 'claunes' && status !== 'done'`; `finished` is the rest | `buildSpaces.ts:65-66` | "Open" in this spec means `active.length > 0`; `idle`, `working`, `waiting`, `interrupted`, `error` all count as open until marked Done |
| Sessions inside a space are ordered by `newestFirst` (own activity, then id) | `buildSpaces.ts:25-29, 64` | Untouched (out of scope) |
| The doc comment says "newest activity first" | `buildSpaces.ts:31-36`; also `src/renderer/src/spaces/model.ts:5` and `src/shared/contracts.ts:392` | All three comments are reworded (B1, Files) |
| `visibleSpaces` keeps the server order, filters hidden out, cuts at `SPACES_SHOWN = 15` unless a query or `showAll`; a query searches every visible space by name | `src/renderer/src/spaces/model.ts:6, 14-24` | No change: open spaces, being first, always land inside the 15 |
| `splitSpaces` puts a space in `hidden` by its `hidden` flag only, order kept | `model.ts:14-16` | A hidden space with an open session stays in "Hidden spaces" (B3); pinned by a test |
| Consumers of `Space[]` outside the section: `OverviewProvider` builds a path→profile map; `HistoryRoute` does `flatMap(done).find` | `src/renderer/src/overview/OverviewProvider.tsx:137`, `src/renderer/src/spaces/HistoryRoute.tsx:33`; `grep -rn "spaces" src/renderer/src` | Neither depends on the order. Nothing must keep the old order |
| New session folder chips and the Cmd+N default folder come from `api.sessions.recentProjects()` = `projectsRepo.recent(20)`, not from spaces | `src/renderer/src/overview/NewSessionDialog.tsx:35-39`, `src/main/ipc/sessions.ts:50-61` | Unaffected |
| Cmd+1..9 pick from `needsMe`, not from spaces | `OverviewProvider.tsx:115-118`; decision 26 | Unaffected |
| `useSpaces` reloads 400 ms after any `session:summary` event (debounced, replace) and 4 s after `archive:progress` | `src/renderer/src/spaces/useSpaces.ts:41-50` | A space moves between the groups without new code |
| `markDone` sets `endedAt`, then `publish()`, which upserts and emits `session:summary`; `start` publishes too (empty and launched) | `src/main/sessions/manager.ts:255-263, 202, 661-671` | Both transitions reach the renderer (question 2 of the brief: yes, it refreshes) |
| The main-process emitter forwards every event to all `BrowserWindow`s | `src/main/sessions/singleton.ts:72` | Same |
| An outside transcript is indexed with `status: 'done'` whatever it is doing, and `endedAt` = the newest `timestamp` of any user/assistant line, growing with every indexed line | `src/main/archive/index/indexer.ts:336, 347-348`, `src/main/archive/index/parse.ts:163-166` | Why DevOps Templates moved at 18:25:01 while waldo's outside runner was active. Out of scope here; reported as a finding |
| Tests that pin today's order: "sorts spaces by the newest session start OR end" (session `b` is `done` with the newest end and is expected FIRST), "keeps the order stable for equal activity (by name)", and "shows the 15 most recent (the list is already ordered)" | `tests/spacesBuild.test.ts:41-53, 55-59`; `tests/spacesModel.test.ts:14-19` | The first one contradicts the new rule and is rewritten (T1); the other two stay as they are |
| `project()` and `space()` test helpers build full literals | `tests/spacesBuild.test.ts:7`, `tests/spacesModel.test.ts:7-9` (slice 20 adds `defaultProfileId: null` to both) | New tests use them |
| `summary()` defaults: `origin 'claunes'`, `status 'idle'`, `startedAt 2026-11-05T10:00`, `endedAt null` | `tests/overviewHelpers.ts:3-21` | Test lines below rely on these defaults |
| The hint line: `<span className="sp-hint">{pathHint(space.path)}</span>` under the name for shown spaces and for hidden rows; the header carries `title={space.path}` | `src/renderer/src/spaces/SpacesSection.tsx:31, 39, 172, 175` | B4 removes the line from both places and keeps both `title`s |
| `pathHint` is used only there; its test and CSS rule | `model.ts:26-30`, `tests/spacesModel.test.ts:55-59`, `src/renderer/src/spaces/spaces.css:48-53`; `grep -rn "pathHint\|sp-hint" src tests` | Under the recommended P2 all three stay (hint only for duplicate names); under the alternative all three are deleted |
| A space's name is the folder basename | `buildSpaces.ts:15-18` | Two folders `/x/App` and `/y/App` become two spaces named `App` |
| Spaces come from every session's folder, archive imports included (about 300 imported folders, 140 projects in `~/.claude.json`) | `DECISIONS.md` rows 77, 78 and the spike table ("140 projects") | Same-named folders are plausible (every AL project in the iFacto layout has an `App/`); not verifiable without the DB, hence P2 |
| The "Done (n)" row is a toggle button rendered for every space with history, closed by default; its state is the component-local set `doneOpen` | `SpacesSection.tsx:67-92, 104, 137-145` | B5 replaces the row by a header caret and a label; `doneOpen` becomes `expanded` |
| `.sp-done-toggle` is also the style of the "Hidden spaces (n)" toggle | `SpacesSection.tsx:164`, `spaces.css:176-194` | The class stays for that toggle |
| The header `.sp-head` opens the "…" menu on `onContextMenu`; "+" and "…" are sibling buttons; `.sp-act` is invisible until hover (`opacity: 0`) | `SpacesSection.tsx:28-46`, `spaces.css:62-83` | The caret gets its own class, always visible (B7) |
| The only persisted sidebar UI state is the width, in `localStorage` key `claunes.sidebarWidth`, parsed by a pure function with its own test | `src/renderer/src/shell/Layout.tsx:6-12, 40-44`, `src/renderer/src/shell/sidebarWidth.ts`, `tests/shellMisc.test.ts:29-32` | The pattern for P5's alternative; nothing in the shell persists per-item state |
| `localStorage` lives in Chromium's user-data dir, which every test launch sets to scratch (`--user-data-dir`) | `scripts/smoke.sh:20-22`; decision 67 | Persisting there touches no config dir and no database |
| The detail route for a Done session is `{ kind: 'history', sessionId }`; the section reads it as `activeId` | `SpacesSection.tsx:107-108`, `src/renderer/src/App.tsx:21`, `HistoryRoute.tsx:28-33` | B6: that id decides which space auto-expands |
| Route kinds are add-only, string-keyed | `src/renderer/src/shell/store.ts:7-12` | No route change needed |
| Tests run under vitest `environment: 'node'`, no DOM library | `vitest.config.mts:10`, `package.json` | Every rule lives in a pure function in `spaces/model.ts` or `buildSpaces.ts`; components only wire them |
| `scripts/eval-window.mjs` (Runtime.evaluate with `awaitPromise`) exists only on the slice 20 branch | `ls scripts` on main; `git -C ../waldo.Claunes.Agents-wt/slice-20 status` shows it untracked | The smoke needs slice 20 landed |
| Slice 20's working tree edits `buildSpaces.ts` (`:10-13`, `:33-37` doc comment, `:69-74`), `model.ts` (imports `:1-2`, appended functions), `SpacesSection.tsx` (imports, `SpaceBlockProps`, the `.sp-menu` block `:47-80`, `SpacesSection` head), `spaces.css` (`.sp-menu` rules), `tests/spacesBuild.test.ts` (`:7` and an appended describe), `tests/spacesModel.test.ts` (`:3`, `:8`, appended describe) | `git -C ../waldo.Claunes.Agents-wt/slice-20 diff main --stat` and the diffs of those files | Same hunks (imports, helpers, the doc comment, the header around the menu): land 20 first, then branch 21 from `main` |
| A start on the fake SDK needs a profile on a live account, nothing else; `markDone` of an idle session is allowed and sets `endedAt` | `manager.ts:156-161, 255-263`; `tests/fakes/fakeSdk.ts` | The smoke moves spaces between the groups with `start` and `markDone` only |

Line numbers are those of `main` at `5a89331`; slice 20 shifts some by a few lines. Anchor on the quoted code, not on the number.

## Behaviour

Numbering is `B<n>`; each names its file and function. Strings are literal.

**Part A: order (P1, refines decision 77)**

1. **B1 Comparator.** `compareSpaces(a, b)` in `src/main/spaces/buildSpaces.ts` (exported): first `openRank` (a space with
   `active.length > 0` before one with `active.length === 0`), then `lastActivityAt` desc (ISO text compare, as today), then
   `name.localeCompare`. `buildSpaces` ends with `return spaces.sort(compareSpaces)`. Nothing else in `buildSpaces` changes:
   `lastActivityAt` keeps counting done and history sessions, so inside the second group a folder touched by history still
   rises. The doc comment `:31-36` reads "open spaces (at least one live Claunes session) first, then newest activity, then name".
2. **B2 Moving between the groups.** No new code: `useSpaces` reloads 400 ms after `session:summary`; `start` and `markDone`
   both publish one. A space enters the first group when a session starts in it and leaves it when its last open session is
   marked Done (`interrupted` and `error` sessions keep it open until marked Done, as they stay listed above Done today).
3. **B3 Hidden spaces.** Unchanged: `splitSpaces` (`model.ts:14-16`) files a space by its `hidden` flag only. A hidden space
   with an open session stays under "Hidden spaces (n)" (decision 77: starting a session there unhides it; an already open
   one does not). Inside each of the Hidden group and the shown list the server order (B1) is kept. `SPACES_SHOWN` stays 15; the
   comment on `model.ts:5` reads "open spaces first, then newest activity".

**Part A2: no folder location (P2)**

4. **B4 Hint line.** `SpacesSection.tsx`: the `<span className="sp-hint">` under the name is removed from the shown rows and the
   hidden rows; `title={space.path}` stays on both `.sp-head`s. Under the recommended P2 the span is rendered only when
   `duplicateNames(spaces).has(space.name)` (`model.ts`, computed once in `SpacesSection` with `useMemo` over ALL spaces, hidden
   included, and passed to `SpaceBlock` as `hint: string | null` = `pathHint(space.path)` or `null`); so two spaces named `App`
   show `~/x` and `~/y` under their names and every unique name shows nothing. Under the alternative P2 ("remove entirely")
   `pathHint`, its test (`tests/spacesModel.test.ts:55-59`) and `.sp-hint` (`spaces.css:48-53`) are deleted as dead code.

**Part B: collapsible spaces (P3 to P7)**

5. **B5 Collapsed and expanded** (`SpaceBlock`). A space is collapsed or expanded; the state is the set `expanded` of space paths
   in `SpacesSection` (replaces `doneOpen`, `:104`), empty at mount (P4: collapsed by default). Collapsed shows the header
   (caret, name, "+", "…") and every open session exactly as today (P3). Expanded adds, under the open sessions and only when
   `historyCount > 0`: a label `<div className="sp-done-label">Done ({historyCount})</div>` (not a button), the `done` list and the
   `Show all {historyCount} in Archive` link, all rendered as today's `doneOpen` branch (`:75-90`). The "Done (n)" toggle button
   (`:69-74`) is removed; `.sp-done-toggle` stays for "Hidden spaces (n)".
6. **B6 Auto-expand for a selected Done session.** `autoExpand(state, spaces, selectedId)` in `model.ts` (pure): when
   `selectedId` is the id of a session in some space's `done` list and `selectedId !== state.lastAuto`, the result has that
   path added to `expanded` and `lastAuto = selectedId`; otherwise the input state is returned unchanged (same object). `SpacesSection`
   runs it in a `useEffect` keyed on `[activeId, spaces]` (`activeId` as on `:108`): the space of a Done session opened through the
   `history` route (a click in the sidebar, the archive, or any later way) is expanded so the selected row is visible, and a
   user who collapses it afterwards is not overruled by the next spaces refresh (same id → unchanged). Selecting a live session
   never expands anything. The filter (`query`) does not touch `expanded`: a space keeps its state while filtered out and
   shows it again when it matches (P6).
7. **B7 Toggle control.** The header becomes: `<button className="sp-expand" aria-expanded={expanded} aria-label={expanded ?
   \`Collapse ${space.name}\` : \`Expand ${space.name}\`} disabled={space.historyCount === 0} onClick={onToggleExpanded}><span
   className="sp-caret" aria-hidden>{expanded ? '▾' : '▸'}</span></button>` as the first child of `.sp-head`, before `.sp-name`;
   `.sp-name` gets NO `onClick` (decision 107: a click on the name selects the space, which slice 21b adds; only the caret toggles). A space
   with `historyCount === 0` has nothing to expand: its button is disabled and `visibility: hidden` (width kept, so names align).
   The button is a real button, so Enter and Space work and it is reachable with Tab; the "+" and "…" buttons and the `onContextMenu`
   of `.sp-head` are untouched (clicks on them do not reach `.sp-name`). `toggleExpanded(expanded, path)` in `model.ts` returns a new
   set with the path added or removed (never mutates its input). The hidden-rows header (`:172`) gets no caret.
8. **B8 Persistence (P5, recommended: none).** `expanded` is component state, like `doneOpen` today: every launch starts with every
   space collapsed. If waldo picks the alternative (remember across restarts): `localStorage` key `claunes.spaces.expanded`, a JSON
   array of absolute paths, read once at mount through `parseExpanded(stored: string | null): Set<string>` (`model.ts`: `null`,
   invalid JSON, a non-array, non-string or non-absolute entries → dropped; at most 200 entries kept, the first 200) and written
   after every toggle through `serializeExpanded(expanded): string`, both wrapped in `try/catch` like `Layout.tsx:40-44`. No
   database column, no migration, no IPC: it is per user-data dir, so test copies never share it with the real app.
9. **B9 Keyboard and text.** `aria-expanded` is on the caret only; `.sp-done-label` has no role. The shown texts of this slice:
   `Done ({n})`, `Show all {n} in Archive` (unchanged), `Expand {name}`, `Collapse {name}`.

## Interfaces

`src/main/spaces/buildSpaces.ts` (addition; `buildSpaces` signature unchanged):

```ts
/** P1 (refines decision 77): spaces with an open session (`active.length > 0`) first; inside each group newest activity first, then name. */
export function compareSpaces(a: Pick<Space, 'active' | 'lastActivityAt' | 'name'>, b: Pick<Space, 'active' | 'lastActivityAt' | 'name'>): number
```

`src/renderer/src/spaces/model.ts` (additions; `pathHint` stays under the recommended P2):

```ts
/** P2: folder names shared by more than one space (hidden ones included); only those get the parent-path hint. */
export function duplicateNames(spaces: readonly Pick<Space, 'name'>[]): Set<string>

/** P3/P4: the set of expanded space paths; empty means every space is collapsed. */
export function toggleExpanded(expanded: ReadonlySet<string>, path: string): Set<string>

export interface AutoExpandState {
  expanded: ReadonlySet<string>
  /** The last selected Done session this state expanded for; the same id never expands twice (the user may have collapsed it). */
  lastAuto: string | null
}
/** B6: expands the space of a selected Done session once; returns the same object when nothing changes. */
export function autoExpand(state: AutoExpandState, spaces: readonly Pick<Space, 'path' | 'done'>[], selectedId: string | null): AutoExpandState

// Only if P5 = remember across restarts:
export const EXPANDED_STORAGE_KEY = 'claunes.spaces.expanded'
export const EXPANDED_MAX = 200
export function parseExpanded(stored: string | null): Set<string>
export function serializeExpanded(expanded: ReadonlySet<string>): string
```

`src/renderer/src/spaces/SpacesSection.tsx`: `SpaceBlockProps` loses `doneOpen`/`onToggleDone` and gains
`expanded: boolean`, `hint: string | null`, `onToggleExpanded(): void`. `SpacesSection` state: `const [expanded, setExpanded] =
useState<ReadonlySet<string>>(new Set())` and `const lastAuto = useRef<string | null>(null)` (or one `useState<AutoExpandState>`).

`src/shared/contracts.ts`: no field change. The comment on `sessions.spaces()` (`:392`) is reworded to "… remembered profile;
open spaces first, then newest activity. Hidden spaces are included, flagged."

`src/renderer/src/spaces/spaces.css` (exact rules):

```css
.sp-expand { flex: none; width: 16px; height: 22px; padding: 0; border: 0; background: transparent; color: var(--muted); cursor: pointer; -webkit-app-region: no-drag; }
.sp-expand:hover { color: var(--text); }
.sp-expand:disabled { visibility: hidden; }
.sp-name { cursor: default; } /* slice 21b sets pointer when it adds the select click (decision 107) */
.sp-done-label { padding: 3px 6px 2px 12px; color: var(--muted); font-size: 12px; }
```

`.sp-head` padding-left changes from `8px` to `4px` so the caret sits where the name started. The `.sp-done-toggle` rule stays.

## Decisions

Followed: 77 (a space is a project folder; hide deletes nothing; starting in a hidden space unhides it; 15 shown + Show all + filter),
78 (Done group bounded at 50, "Show all in Archive", a Done session opens through the history route), 20 and 26 (Needs me and
Cmd+1..9 are untouched), 43 (land only green), 86 (roles).

Open choices, `P<n>` until waldo releases the slice. Recommendation first.

- **P1 Sort rule (refines 77).** Proposed row: "Spaces with at least one open session (a live Claunes session, not Done) come
  first; inside each group newest activity (a session's start or end, history included) first, then name. Hidden spaces keep
  their group whatever they hold. A space drops back when its last open session is marked Done. Refines 77." Why: the
  sidebar exists to reach sessions that need waldo; history touched by an outside runner must not push them down.
  Alternative: keep 77 and only stop counting external sessions in `lastActivityAt`; rejected because a done Claunes session
  would still outrank an open one.
- **P2 Folder hint.** Recommended: show the parent-path hint only for spaces whose folder name is shared by another space
  (B4, `duplicateNames`); every unique name shows nothing. Why: the request is "remove the folder-location", and with
  basename-only names two `App/` folders would be told apart only by a tooltip; the duplicate case costs one pure function
  and keeps `pathHint`. Alternative: remove the hint entirely and delete `pathHint`, its test and `.sp-hint` (tooltip only).
- **P3 What a collapsed space shows.** Recommended: header plus open sessions; collapsing hides only the Done history (B5).
  Why: waldo named "Done" as the noise, and hiding open sessions would defeat P1 and the sidebar's purpose (Needs me, Cmd+1..9
  jump to them). Alternative: a full collapse that also hides open sessions and shows a count on the header; rejected because a
  waiting session would then be invisible in the one place that lists it.
- **P4 Default state.** Recommended: collapsed (`expanded` empty at mount). Why: "I don't have to see Done for every workspace"
  describes the normal view. Alternative: expanded by default, collapse per space.
- **P5 Persistence.** Recommended: none, component state like today's `doneOpen` (B8). Why: expanding is a browse action; a
  remembered expansion would quietly bring the Done rows back launch after launch, which is the noise waldo wants gone; it is
  also the smallest existing mechanism. Alternative: remember across restarts in `localStorage` key `claunes.spaces.expanded`
  (B8, the `sidebarWidth` pattern; no migration, no config dir, no DB). Not recommended: a `projects` column (migration, IPC).
- **P6 Filter and routes.** Recommended: the filter never changes `expanded`; opening a Done session (the `history` route)
  expands its space once, and a later collapse is respected (B6). Alternative: a filter expands every match; rejected as
  noisy for a one-letter filter.
- **P7 Toggle control.** Recommended: a caret button first in the header (`aria-expanded`, `Expand/Collapse <name>` labels,
  keyboard through the button) and a click on the name; hidden when there is nothing to expand (B7). Alternative: caret only.

Concrete choices this spec makes inside those (reversible, no `P`): `autoExpand` keys on the last auto-expanded id rather
than on a timestamp; the duplicate check is case-sensitive and spans hidden spaces; the `Done (n)` label is not a control.

## Coordination with slice 20

Slice 20 (`../waldo.Claunes.Agents-wt/slice-20`, branch `slice-20-space-default-profile`, in progress) edits `buildSpaces.ts`,
`spaces/model.ts`, `SpacesSection.tsx`, `spaces.css`, `tests/spacesBuild.test.ts` and `tests/spacesModel.test.ts` in the same
hunks this slice touches (imports, the `project()`/`space()` helpers, the `buildSpaces` doc comment, the header next to the
`.sp-menu` block). Landing order: **slice 20 lands on `main` first; slice 25 branches from that `main`.** Never edit the slice 20
worktree. If 20 is still open when 21 is released, the coder waits (STATUS `blocked (slice 20 not landed)`), it does not branch
from 20's branch. After 20: `SpaceBlock` already receives `startable` and the menu holds "Default profile ▸"; this slice adds
`expanded`, `hint`, `onToggleExpanded` beside them and leaves the menu block alone.

## Tests (Red first)

Rewrite, one line: `tests/spacesBuild.test.ts:45` session `b` loses `status: 'done'` (all three open) so "sorts spaces by the newest
session start OR end, newest first" keeps asserting `['ended-late', 'started-late', 'old']` inside one group (T1).

`tests/spacesBuild.test.ts`, new `describe('buildSpaces: open spaces first (P1)')`; import `compareSpaces` too:

- open before newer-but-done: `buildSpaces([summary({ id:'o', projectPath:'/w/open', startedAt:'2026-11-01T10:00:00.000Z' }), summary({ id:'q', projectPath:'/w/quiet', status:'done', startedAt:'2026-11-01T10:00:00.000Z', endedAt:'2026-11-05T18:00:00.000Z' })], [], [])` → names `['open','quiet']` and `spaces[1].lastActivityAt === '2026-11-05T18:00:00.000Z'` (activity still counts, only the group changed).
- an external session never lifts a space above an open one (DevOps Templates): `[summary({ id:'x', projectPath:'/w/ext', origin:'external', status:'done', profileId:'acc', startedAt:'2026-11-03T22:44:00.000Z', endedAt:'2026-11-05T18:25:01.000Z' }), summary({ id:'j', projectPath:'/w/live', startedAt:'2026-11-05T18:21:25.000Z' })]` → names `['live','ext']`, `spaces[1].active` is `[]`.
- inside each group newest activity then name: open `x` (11-02), `y` (11-04); done `m` (ended 11-05), `n` (ended 11-03) → `['y','x','m','n']`; equal activity `b2`/`a2` both done at the same instant → `['a2','b2']` after the open ones.
- a space drops when its last open session is done: the "open before newer-but-done" fixture with `o` also `status:'done'` → `['quiet','open']`.
- interrupted and error sessions keep a space open: `status:'interrupted'` in `/w/i` (11-01) vs a done session in `/w/d` (ended 11-05) → `['i','d']`; same with `status:'error'`.
- a hidden space is sorted like any other and still flagged: `[open '/w/h' hidden via project('/w/h', { hiddenAt:'x' }), done '/w/d' newer]` → `['h','d']` and `spaces[0].hidden === true`.
- `compareSpaces` is the exported rule: `[quiet, open].sort(compareSpaces)` on two hand-built `Pick`s → `open` first; two open with equal activity → by name.

`tests/spacesModel.test.ts`:

- `splitSpaces` keeps a hidden space with an open session in `hidden`: `splitSpaces([space('a', { hidden:true, active:[summary()] }), space('b')])` → `hidden` names `['a']`, `visible` `['b']`.
- `visibleSpaces` keeps the server order so open spaces fit the 15: 40 spaces where indexes 0..4 have `active:[summary()]` → `shown.slice(0,5)` all have `active.length === 1`, `more === 25`.
- `duplicateNames`: `[space('App', { path:'/x/App' }), space('App', { path:'/y/App' }), space('b')]` → `Set(['App'])`; `[space('a'), space('b')]` → empty; a hidden duplicate counts: `[space('App', { path:'/x/App' }), space('App', { path:'/y/App', hidden:true })]` → `Set(['App'])`; case-sensitive: `App` vs `app` → empty.
- `toggleExpanded` adds then removes and never mutates: `const s = new Set(['/w/a']); toggleExpanded(s, '/w/b')` → `Set(['/w/a','/w/b'])`, `s.size === 1`; `toggleExpanded(new Set(['/w/a']), '/w/a')` → empty.
- `autoExpand` expands the space of a selected Done session once: `autoExpand({ expanded:new Set(), lastAuto:null }, [space('a'), space('b', { done:[summary({ id:'d1', status:'done' })] })], 'd1')` → `expanded` has `/w/b`, `lastAuto 'd1'`.
- the same id does not re-expand after a collapse: `autoExpand({ expanded:new Set(), lastAuto:'d1' }, sameSpaces, 'd1')` returns the input object (`toBe`).
- a live session or no selection changes nothing: `autoExpand(state, [space('a', { active:[summary({ id:'l1' })] })], 'l1')` → same object; `selectedId null` → same object.
- spaces that arrive later still expand: `autoExpand({ expanded:new Set(), lastAuto:null }, [], 'd1')` → same object with `lastAuto` still `null`; then with the loaded spaces → `/w/b` expanded.
- (only if P5 = remember) `parseExpanded(null)` → empty; `parseExpanded('["/w/a","/w/b"]')` → both; `parseExpanded('{')`, `parseExpanded('"x"')`, `parseExpanded('[1,"rel"]')` → empty; 250 entries → the first 200; `serializeExpanded(new Set(['/w/a']))` → `'["/w/a"]'`.
- `pathHint` tests at `:55-59` stay (recommended P2) or are deleted (alternative).

**Mutation M1 (required):** in `compareSpaces` drop the open-first clause (start at the `lastActivityAt` compare). Must fail
`tests/spacesBuild.test.ts` "open before newer-but-done" and "an external session never lifts a space above an open one".
Revert.
**Mutation M2 (required):** make `autoExpand` return its input unchanged in every case. Must fail
`tests/spacesModel.test.ts` "autoExpand expands the space of a selected Done session once". Revert.
Optional M3: `duplicateNames` returns an empty set; must fail its first case.

## Smoke

Fake SDK, scratch home, `Test-*` only. Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app
(`CLAUNES_AGENTS_APP`); never write into `dist-next/` or the running app's folder. Build a copy first when a copy of this repo
runs: `scripts/build-app-copy.sh --adhoc`, then `SMOKE_APP=<the bundle it prints>`. `scripts/eval-window.mjs` is slice 20's.

```sh
export CLAUNES_HOME=$(mktemp -d)
mkdir -p "$CLAUNES_HOME/a" "$CLAUNES_HOME/b" "$CLAUNES_HOME/x/App" "$CLAUNES_HOME/y/App"
CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333          # window text (TEST COPY banner) and "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9333 "$1"; }
E "window.claunes.accounts.create({label:'Test-Acc'}).then(a => (window.__acc = a.id))"
E "window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', accountId: window.__acc}).then(p => (window.__p = p.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/a'}).then(s => (window.__s1 = s.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/b'}).then(s => (window.__s2 = s.id))"
E "window.claunes.sessions.spaces().then(l => l.map(s => s.name))"                                   # ["b","a"]: both open, b newer
E "window.claunes.sessions.markDone(window.__s2).then(() => window.claunes.sessions.spaces()).then(l => l.map(s => [s.name, s.active.length]))"
#   [["a",1],["b",0]]: b has the newest activity (its end) and nothing open, so it drops below a
E "new Promise(r => setTimeout(r, 600)).then(() => [...document.querySelectorAll('.sp-title')].map(e => e.textContent))"   # ["a","b"]: the sidebar moved on the 400 ms refresh
E "document.body.innerText.includes('Done (')"                                                        # false: collapsed by default
E "document.querySelector('[aria-label=\"Expand a\"]').disabled"                                      # true: a has no history, caret hidden
E "document.querySelector('[aria-label=\"Expand b\"]').click(); [document.body.innerText.includes('Done (1)'), document.querySelector('.sp-done-label') !== null]"   # [true, true]
E "document.querySelector('[aria-label=\"Collapse b\"]').click(); document.body.innerText.includes('Done (')"   # false
E "document.querySelector('[aria-label=\"Expand b\"]').getAttribute('aria-expanded')"               # "false"
E "document.querySelectorAll('.sp-hint').length"                                                      # 0: no folder location under unique names
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/x/App'}).then(() => window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/y/App'})).then(() => new Promise(r => setTimeout(r, 600))).then(() => [...document.querySelectorAll('.sp-hint')].map(e => e.textContent.slice(-2)))"
#   ["/y","/x"] (recommended P2: two spaces named App get their parent; alternative P2: expect [])
E "document.querySelector('.sp-head[title=\"$CLAUNES_HOME/a\"]') !== null"                            # true: the full path stays as the tooltip
E "window.claunes.sessions.hideSpace('$CLAUNES_HOME/a').then(() => new Promise(r => setTimeout(r, 300))).then(() => document.body.innerText.includes('Hidden spaces (1)'))"   # true: an open session does not keep a space out of Hidden
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/b'}).then(() => window.claunes.sessions.spaces()).then(l => l.map(s => s.name))"   # ["b","App","App","a"]: b is open again and first (a hidden, last)
E "document.querySelector('[aria-label=\"Expand b\"]').click(); new Promise(r => setTimeout(r, 100)).then(() => { document.querySelector('.sp-session.done').click(); return new Promise(r => setTimeout(r, 600)) }).then(() => document.querySelector('[aria-label=\"Collapse b\"]') !== null)"
#   true: the Done session is open in the history route and its space stays expanded across the spaces refresh
E "document.querySelector('[aria-label=\"Collapse b\"]').click(); new Promise(r => setTimeout(r, 600)).then(() => document.querySelector('[aria-label=\"Expand b\"]') !== null)"   # true: a collapse is not overruled while the same session stays selected
node scripts/read-window.mjs 9333        # still shows the TEST COPY banner text
kill <PID>                               # only the pid smoke.sh printed; then rm -rf "$CLAUNES_HOME"
```

If P5 = remember: before the `kill`, expand `b`, kill, relaunch with the same `CLAUNES_HOME` and `--user-data-dir` through
`smoke.sh`, and assert `[aria-label="Collapse b"]` exists. Record the outputs in the commit message. If `awaitPromise` is not
honoured (a `{}` instead of a value) stop and report; the fallback is the same expressions in the DevTools console of the test copy.

### Manual steps for waldo

None for the slice. After the deploy: open the real app and check that waldo.Claunes.Agents and waldo.Jarvis sit above DevOps
Templates, and that no "Done (n)" row shows until a space is expanded.

## Files

Owned by this slice (after slice 20 has landed; no other slice edits them meanwhile):

- `src/main/spaces/buildSpaces.ts` (the comparator and the doc comment only)
- `src/renderer/src/spaces/model.ts`, `src/renderer/src/spaces/SpacesSection.tsx`, `src/renderer/src/spaces/spaces.css`
- `tests/spacesBuild.test.ts`, `tests/spacesModel.test.ts`

One-line edits to shared files:

- `src/shared/contracts.ts`: the comment on `sessions.spaces()` (`:392`) only; no field, type or method changes (add-only kept).
- `DECISIONS.md`: append the rows waldo releases for P1 and for P2 to P7 (numbered by waldo, dated).
- `docs/slices/STATUS.md`: the `25 Spaces sidebar` row only. `docs/slices/README.md`: the slice 25 row only.

Not touched: `src/main/sessions/**`, `src/main/archive/**` (the external-session finding is not fixed here), `src/main/db/**`,
`src/main/ipc/**`, `src/preload/**`, `src/renderer/src/overview/**`, anything slice 18, 19 or 20 owns.

## Done when

`npm test`, `npm run typecheck`, `npm run build` green; M1 and M2 shown failing then reverted; the Smoke section run on a test copy
with the outputs in the commit message; `STATUS.md` row `done (<commit>)` and the README waves row updated; reviewed by
`claunes-reviewer` (`LAND`); landed on `main` with "Slice 25" in the commit title (decision 43).

## Sonnet-codeable checklist (the spec agent ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every open choice is a `P<n>` with a recommendation, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (No SDK, CLI or new Electron behaviour: the smoke reuses slice 20's `eval-window.mjs` and `localStorage` as `Layout.tsx` already does.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
