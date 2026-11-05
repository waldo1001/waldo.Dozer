# Slice 21: Session tabs per space and two panes side by side

**Released 2026-11-05 (decision 97, P1-P7 as recommended).** Before coding: re-run the "Verified against the code" table. Was: give the
`P<n>` choices below their numbers in `DECISIONS.md`, drop 21a if P4 picks option (a), and re-run the "Verified against the code"
table (checked at commit `5a89331`, 2026-11-05; slices 18 and 20 keep changing the code).

`queued`. Two slices, in order: **21a** main (the visible-sessions set, only with P4 option b), then **21b** renderer (tabs, panes,
shortcuts, persistence). Depends on: slice 20 landed (it owns `src/renderer/src/spaces/**` and `OverviewProvider.tsx`, adds
`Space.defaultProfileId` and `scripts/eval-window.mjs`, all used here), slices 08, 12, 14c. Decisions: 20, 22, 23, 26, 43, 67, 76,
77, 78, 79, 86, 87 and the `P<n>` below. Owns: see "Files".

## Goal

Selecting a space (project folder) shows its live sessions as tabs across the top of the detail area, and the user can show two of
them side by side in a left and a right pane, each with its own chat and composer. The tab strip, the split and the pane widths are
remembered per space across restarts. Cmd+1..9, Cmd+K, Needs me and the sidebar rows keep working and land in the focused pane.

**Out of scope, by name:** drag-and-drop of tabs (P3), more than two panes (P3), tabs for Done or history sessions (P1 d), manual
tab reordering, renaming from a tab, a per-tab unread count, keyboard navigation inside the tab menu beyond Escape, and any change to
how a session runs in main (no SDK, process or database change; the only main-process change is 21a's visible-sessions set).

## Verified against the code (2026-11-05, commit `5a89331`)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A space is not a route; the only session route is `{ kind: 'session', sessionId }`, set by `selectSession` | `src/renderer/src/overview/OverviewProvider.tsx:68-71`; `src/renderer/src/shell/store.ts:7-12` (`Route` has an open `{ kind: string }` member) | `{ kind: 'space', path }` needs no edit to `store.ts`; `selectSession` stays as it is and means "show this session in the focused pane of its space" |
| `selectedId` is derived from the route; Cmd+. stops that session; Cmd+1..9 and `app:select-session` call `selectSession` | `OverviewProvider.tsx:98, 115-118, 126-130, 81` | The route must always name the **focused pane's** session (B5), then Cmd+., the sidebar highlight and Needs me need no change |
| The space head in the sidebar has no click handler (only `onContextMenu`); session rows call `selectSession`; "+" passes the space's preselected profile and path | `src/renderer/src/spaces/SpacesSection.tsx:29-36, 41, 61-66` (slice 20 changes `:41` to `preselectProfileOf(space)`) | Two one-line edits to `SpacesSection.tsx` after slice 20 lands (Files) |
| `Space.active` is sorted newest activity first; it is the set `origin === 'claunes' && status !== 'done'`; paths are normalised by stripping trailing slashes | `src/main/spaces/buildSpaces.ts:25-29, 48, 64-65` | Tabs are the same set but computed from `summaries` with a **stable** order (B2): an activity order would move tabs under the cursor; `normalizePath` copies line 48 |
| `spaces` refresh 400 ms after a `session:summary`; `summaries` update at once | `src/renderer/src/spaces/useSpaces.ts:43`; `OverviewProvider.tsx:77-80` | Tabs come from `summaries`, not from `Space.active`, so a new session has its tab the moment `start` resolves |
| `App.tsx` routes `session` to `SessionRoute` and `history` to `HistoryRoute`; slice 05 owns it, later slices add one import and one element each | `src/renderer/src/App.tsx:4, 21-22, 39-56`; `docs/slices/README.md` shared-file rules | 21b replaces line 22, adds `WorkspaceProvider` around `Layout` and drops the `SessionRoute` import (Files) |
| `SessionRoute` is used only by `App.tsx:22` | `grep -rn SessionRoute src` | It is deleted in 21b (`Slots.tsx:30-50`); `NeedsMeSlot` and `TreeSlot` stay |
| `SessionView` subscribes to `session:event` with its own `api.on` and filters by id; the snapshot comes from `sessions.events(id)` | `src/renderer/src/overview/SessionView.tsx:27-40`; `src/preload/index.ts:13-18` (every `on` call adds its own `ipcRenderer` listener); `src/main/sessions/manager.ts:651` and `src/main/ipc/registry.ts:19-23` (events go to every window) | Two mounted `SessionView`s each get their own events: no change needed for two panes |
| `SessionView` reports `setViewed(id)` on mount and focus, `setViewed(null)` on blur and unmount; main keeps ONE id | `SessionView.tsx:42-54`; `src/main/overview/viewed.ts:3-11`; `src/main/overview/runtime.ts:57`; `src/main/overview/notifications.ts:53` | Two mounted views race (the last mount wins, the first unmount clears both). 21b removes that effect from `SessionView`; the workspace reports what is on screen (B9, P4) |
| `SessionView` marks read on mount and when `unread` turns true; `Done` is enabled only for idle, error, interrupted | `SessionView.tsx:17, 55-57, 60, 83` | The tab's × follows the same `DONE_FROM` rule (B4); `markRead` stays per pane |
| `Composer` registers a **window** keydown for Cmd+Shift+A and focuses itself on `autoFocus` | `src/renderer/src/chat/Composer.tsx:32-34, 44-54` | Two mounted composers would open the picker twice and fight for focus: a `shortcutsActive` prop gates both (B10) |
| `ChatPane` props; `.chat` is a 100 % column flex; the chat column is 760 px max with 24 px padding | `src/renderer/src/chat/ChatPane.tsx:10-20`; `chat.css:2-21, 54-57` | A pane of 350 px still renders; the split minimum is 720 px of workspace width (B7) |
| `matchShortcut` returns null for any Ctrl, Shift or Alt combination and for Cmd+T; it knows Cmd+1..9, K, ., N | `src/renderer/src/overview/shortcuts.ts:13-24`; `tests/overviewShortcuts.test.ts` | The tab shortcuts (B11) live in a separate matcher and never overlap (a test proves it) |
| Slice 17 (queued) reserves Cmd+\ and plans edits to `SessionView.tsx` and `shortcuts.ts` | `docs/slices/17-right-panel.md`, P6 and "Allowed edits" | Cmd+\ is not used here; 17 must re-verify `SessionView` and its "one `SessionView` at a time" assumption after 21b lands (Notes for slice 17) |
| No application menu is set, so Electron 45.2.3's default menu applies | `grep -n setApplicationMenu src/main/index.ts` (none); `package.json:33` | Which accelerators the default menu takes is not recorded in `docs/SDK-FACTS.md`: probe P-1 is step 1 of 21b |
| The window is 1200×780, min 900×560, `titleBarStyle: 'hiddenInset'`; the sidebar is 200..400 px; the detail column is `minmax(0, 1fr)` with a 38 px drag strip, `.detail-body` scrolls | `src/main/index.ts:32-38`; `src/renderer/src/shell/sidebarWidth.ts:1-3`; `styles.css:81-84, 86-89, 125-135` | The workspace has 500..1000 px at the minimum window: two panes only above 720 px (B7); the strip sits below the drag strip and is `no-drag` |
| `.session-route`/`.session-view` are 100 % height column flexes; `.sv-header` is a drag region | `overview.css:168-187` | A pane wraps `SessionView` unchanged; the header keeps dragging the window |
| The sidebar width is remembered in `localStorage` under `claunes.sidebarWidth` through a pure parse/clamp module and the resize pointer pattern | `sidebarWidth.ts`; `src/renderer/src/shell/Layout.tsx:6-12, 31-49` | Same pattern for `claunes.workspaces` (P5) and the pane divider (B7) |
| `HistoryRoute` opens Done and history sessions read-only through the archive `Detail` | `src/renderer/src/spaces/HistoryRoute.tsx:30-65`; `src/renderer/src/archive/ArchiveBrowser.tsx:67` | Unchanged: Done sessions are not tabs (P1) |
| `sessions.events(id)` rehydrates a session from an earlier run with an empty log and a notice | `manager.ts:145-148`; README "Many sessions" | A restored tab after a restart shows that notice; nothing to add |
| Tests run under Vitest with `environment: 'node'`, no DOM; renderer tests cover pure modules only | `vitest.config.ts`; `tests/shellStore.test.ts`, `tests/spacesModel.test.ts` | All logic goes in pure modules (`layout.ts`, `tabShortcuts.ts`); components are checked in the smoke |
| `parseId` accepts a non-empty string of at most 200 characters | `src/main/sessions/validate.ts:13-16` | 21a's `parseIdList` reuses it |
| `scripts/eval-window.mjs` (slice 20) evaluates an expression with `awaitPromise` through the debugging port; `smoke.sh` launches a TEST COPY with its own `--user-data-dir` | `docs/slices/20-space-default-profile.md`, Interfaces and Smoke; `scripts/smoke.sh:21` | The smoke drives the UI with it; `localStorage` of a test copy lives in the scratch user-data dir (decision 67) |
| `Space.defaultProfileId` and `preselectProfileOf(space)` arrive with slice 20 | `20-space-default-profile.md`, Interfaces | The strip's "+" preselects `preselectProfileOf(space)`; 21b depends on 20 |
| `summary()` test helper and `statusBadge`, `projectName` | `tests/overviewHelpers.ts`; `src/renderer/src/overview/sessionTree.ts:16-23` | Reused by tests and the strip |

## Behaviour

Paths: `normalizePath(p)` = `p.length > 1 ? p.replace(/\/+$/, '') : p` (`buildSpaces.ts:48`). Every comparison of a space path below
uses it. "The workspace" is the component `SpaceWorkspace` for one path; "the strip" is its tab strip; "a pane" is one of its two
`SessionView` hosts.

1. **B1 Routes** (`src/renderer/src/workspace/WorkspaceRoute.tsx`). `App.tsx` renders `WorkspaceRoute` for `route.kind === 'session'`
   and `route.kind === 'space'`. For `session`, the path is the summary's `projectPath` (normalised); an unknown session id shows the
   existing text "This session is not in the list." with a "Back" button to `{ kind: 'home' }` (copied from `Slots.tsx:36-43`). For
   `space`, the path is `route.path`. `WorkspaceRoute` renders `<SpaceWorkspace key={path} path={path} focusSessionId={…} />`, keyed by
   path so that switching sessions inside a space never remounts the panes.
2. **B2 Tabs** (`layout.ts`, `tabsOf`). The tabs of a space are the summaries with `origin === 'claunes'`, `status !== 'done'` and
   `normalizePath(projectPath) === path`, sorted by `startedAt` ascending, then `id` ascending (ISO strings compare as text). Nothing is
   opened or closed by hand (P1): a new session appends a tab on the right, Done removes it. A tab shows `statusBadge(status)`, the
   title (`title || 'Untitled'`, `font-weight: 700` while `unread`, `title` attribute = full title), min width 120 px, max width 220 px,
   ellipsis; the strip is 34 px high, scrolls horizontally (`overflow-x: auto`, no wrap), and scrolls the focused tab into view
   (`scrollIntoView({ inline: 'nearest', block: 'nearest' })`) when it changes. The strip ends with two buttons: **+** (`aria-label`
   "New session in <name>", calls `openNewSession(preselectProfileOf(space) ?? undefined, path)`; `space` is `spaces.find(s => s.path === path)`,
   and with no such space yet the profile argument is `undefined`) and **Split** / **Unsplit** (`aria-pressed`; B6).
3. **B3 Tab states.** The tab of the focused pane's session is `active` (2 px accent bottom border, `aria-selected="true"`); the tab
   of the other visible pane's session is `shown` (2 px muted border); all others plain. Clicking a tab shows that session in the
   **focused** pane (`showInPane(layout, id, layout.focused, tabIds)`) and selects it (B5). Right-click, or the ⋯ button that appears on
   hover and on the active tab (`aria-label` "More for <title>"), opens a menu (`role="menu"`, closed by Escape, a click elsewhere or
   choosing an item; pattern of `SpacesSection`'s `.sp-menu`) with, in this order: **Show on the left**, **Show on the right**,
   **Mark done**. "Show on the left" = `openInPane(layout, id, 0, tabIds)`; "Show on the right" = `openInPane(layout, id, 1, tabIds)`
   (turns the split on when it is off). An item that would change nothing is `disabled` (the session is already in that pane; the
   split cannot open because there is one tab, title "Needs two live sessions"). "Mark done" follows B4.
4. **B4 Closing a tab is Done** (P1). Each tab has a × (`aria-label` "Mark <title> done", visible on hover and on the active tab),
   enabled only when `DONE_FROM.has(status)` (idle, error, interrupted; `SessionView.tsx:17`); otherwise `disabled` with the title
   "Only a session that is not working can be marked done" (the existing text of `SessionView.tsx:83`). It calls
   `api.sessions.markDone(id)`; errors go to the pane's `.sv-error` when the session is in a pane, else are logged with `console.warn`.
   Nothing ever stops a session from the strip; Cmd+. (decision 26) still stops the focused pane's session. No confirmation: the
   session reappears under "Done (n)" in the sidebar (decision 78) and "Open session" there brings it back.
5. **B5 The route follows the focused pane.** Whenever the focused pane's session changes (tab click, menu, shortcut, pane focus,
   reconciliation after Done), `WorkspaceProvider` calls `select({ kind: 'session', sessionId })`; when the space has no tabs it calls
   `select({ kind: 'space', path })`. Conversely, when the route names a session (sidebar row, Needs me, Cmd+1..9, Cmd+K, a notification
   click, "Open session"), the workspace applies `focusSession(layout, id, tabIds)`: a session already in a pane gets that pane focused;
   any other replaces the focused pane's session. A `space` route with tabs resolves at once to its remembered focused session (or
   the first tab) through the same call. Both directions are idempotent, so they cannot loop (test T10).
6. **B6 Split** (P3). At most two panes, left (0) and right (1). **Split** turns the split on with the first tab that is not the left
   pane's session shown on the right and focus on the right (`toggleSplit`); it is `disabled` with fewer than two tabs (title "Needs
   two live sessions") or below the width of B7 (title "Window too narrow for two panes"). **Unsplit** keeps the focused pane's session
   on the left and clears the right. The same session is never in both panes (`reconcileLayout` R3). Clicking anywhere in a pane
   (`onPointerDownCapture`) or moving keyboard focus into it (`onFocusCapture`) focuses it (`focusPane`) and selects its session (B5).
   The unfocused pane is dimmed (`.ws-pane:not(.focused) .sv-header { opacity: 0.6 }`); the focused pane has no extra chrome.
7. **B7 Widths.** A 6 px divider between the panes drags the left share `ratio` between 0.3 and 0.7 (default 0.5; pointer pattern of
   `Layout.tsx:31-49`, `document.body.classList.add('resizing')`), stored on pointer-up. A `ResizeObserver` on the workspace root
   measures its width `W`; the split is rendered only when `layout.split && W >= 720` (`splitVisible`); below that the focused pane fills
   the width, the Split button is disabled as in B6, and the stored `split` is not changed. Each pane is `min-width: 0`, so the chat
   column shrinks instead of overflowing.
8. **B8 Empty space** (P2). A space with no tabs shows the strip (only + and a disabled Split) and, centred (`.ov-empty`), the text
   "No live session in <name>." (`<name>` = `projectName(path)`), a primary button **New session** (same call as the strip's +) and,
   when the space has `historyCount > 0`, the line "<n> done or history sessions are in the sidebar under Done (<n>)." A path that is
   neither in `spaces` nor in any summary (after `spacesLoaded`) shows "This folder is not a space." with Back to home; before
   `spacesLoaded` it shows "Loading…".
9. **B9 What is on screen** (P4). `SpaceWorkspace` computes `visibleIds` = the sessions of the rendered panes (both when the split is
   rendered, else the focused one) and reports them: with P4 option (b) `api.sessions.setVisible(document.hasFocus() ? visibleIds : [])`
   on every change of the list, on window `focus` and `blur`, and `setVisible([])` on unmount; with option (a) `api.sessions.setViewed(…)`
   with the focused pane's session the same way. `SessionView` no longer calls `setViewed` (Files). `markRead` on mount stays per pane
   (a session shown in the unfocused pane is read too: it is on screen).
10. **B10 One composer owns the shortcuts.** `SessionView`, `ChatPane` and `Composer` get the optional prop `shortcutsActive?: boolean`
    (default `true`). The workspace passes `shortcutsActive={pane === layout.focused}`. `Composer` registers the Cmd+Shift+A window
    listener only while `shortcutsActive`, and `autoFocus` applies only while `shortcutsActive` (`SessionView` passes
    `autoFocusComposer={emptySession && shortcutsActive}`). Archive replay and fixtures pass nothing and behave as today.
11. **B11 Shortcuts** (P6; `tabShortcuts.ts`, `matchTabShortcut(event): TabAction | null`), handled by one window keydown listener in
    `WorkspaceProvider`, `preventDefault` on a match. `matchShortcut` of slice 08 and `matchTabShortcut` never both match (test T17).
    With `path = currentSpacePath(route, summaries)`:

    | Keys (`event.key`, modifiers) | `TabAction` | Effect |
    |---|---|---|
    | Ctrl+Tab (`key === 'Tab'`, ctrl, no meta) and Cmd+Shift+] (`key === ']'` or `'}'`, meta+shift) | `{ type: 'next-tab' }` | `stepTab(layout, tabIds, 1)` in the focused pane, wraps, skips the other pane's session; then B5 |
    | Ctrl+Shift+Tab and Cmd+Shift+[ (`'['` or `'{'`) | `{ type: 'prev-tab' }` | `stepTab(…, -1)` |
    | Cmd+T (meta only, `key` `t`/`T`) | `{ type: 'new-tab' }` | with a path: the strip's + ; without: `openNewSession()` (as Cmd+N) |
    | Cmd+Shift+D | `{ type: 'toggle-split' }` | `toggleSplit` when allowed by B6, else nothing |
    | Cmd+Alt+ArrowLeft / Cmd+Alt+ArrowRight (meta+alt, no shift, no ctrl) | `{ type: 'focus-pane'; pane: 0 \| 1 }` | `focusPane` when the split is rendered and that pane has a session; then B5 |

    Anything else, and any of these with an extra modifier, returns null. Tabs are never numbered (decision 26 keeps Cmd+1..9 on
    Needs me). Shortcuts fire also while a composer has focus; they do not fire while the quick switcher or a dialog is open? They do:
    the dialogs stop no key events today (`OverviewProvider.tsx:109-135`), and the actions are harmless there. Probe P-1 confirms the
    default menu does not take any of them.
12. **B12 Persistence** (P5; `layout.ts`, `WorkspaceProvider.tsx`). `localStorage` key `claunes.workspaces` holds
    `WorkspaceState` (Interfaces): `version: 1`, `spaces` keyed by normalised path, `lastSpace`. It is read once at mount
    (`parseWorkspaceState`, any error or unknown shape → the empty state) and written after every user action (`rememberLayout`, then
    `localStorage.setItem` in a `try` that swallows errors). `rememberLayout` moves the path to the end of the key order and drops the
    oldest entries beyond 200 spaces. Stale session ids are harmless: `reconcileLayout` is applied at every render over the current
    tabs and is never written back by itself. Nothing about the layout goes to SQLite or under `~/.claunes`.
13. **B13 Reopen at start** (P5 b). When the window loads and the route is still `home`, `WorkspaceProvider` calls `api.sessions.list()`
    once; if `state.lastSpace` has at least one tab in that list it selects `restoreTarget(state, list)` (the remembered focused pane's
    session when it is a tab, else the first tab) as `{ kind: 'session', sessionId }`. Otherwise the route stays `home`. With P5 option
    (a) this rule is dropped.
14. **B14 Reconciliation rules** (`reconcileLayout(layout, tabIds)`, applied in this order): R1 a pane id not in `tabIds` becomes `null`;
    R2 `ratio = clampRatio(ratio)` (`0.3..0.7`, NaN → 0.5); R3 when both panes hold the same id, the right pane takes the first tab that
    differs, else `null`; R4 with `tabIds.length < 2`, `split = false`; R5 when `!split`: `panes[1] = null`, `focused = 0`; R6 when
    `split` and a pane is `null`, it takes the first tab not shown in the other pane; R7 when `panes[0] === null` and there is a tab,
    `panes[0] = tabIds[0]`; R8 `focused` is 1 only when `split`, else 0. The result is referentially equal to the input when nothing
    changed.
15. **B15 Space gone while open.** Hiding a space (decision 78) changes nothing on screen (it is still a space). A session whose
    summary disappears from `summaries` (never happens today: there is no delete) is treated as "not a tab" by R1.

### Notes for slice 17 (queued)

After 21b, two `SessionView`s can be mounted and `.session-view` is the pane, not the detail. 17's narrow rule must measure the pane,
its file watcher is still app-wide (one preview at a time), its panel state should become per pane or follow the focused pane, and its
P6 (Cmd+\) stays free. Its planned edits to `SessionView.tsx` (row wrapper, header button, `onOpenPath`) do not collide with 21b's
(prop passthrough and the removed effect), but 17 re-verifies the line numbers.

## Interfaces

`src/shared/contracts.ts` (add-only; 21a, only with P4 option b):

```ts
// in ClaunesApi.sessions, after setViewed:
    /**
     * Slice 21 (decision P4): the sessions on screen right now, both panes of a split (at most 8). None of them gets a
     * notification (decision 23). `setViewed(id)` is kept and equals `setVisible(id === null ? [] : [id])`. An empty list means
     * "nothing is viewed" (window in the background, no workspace open).
     */
    setVisible(ids: SessionId[]): Promise<void>
```

`src/main/overview/viewed.ts` (21a):

```ts
export function setVisibleSessions(ids: readonly SessionId[]): void          // replaces the set
export function setViewedSession(id: SessionId | null): void                 // kept: setVisibleSessions(id === null ? [] : [id])
export function isViewedSession(id: SessionId): boolean
/** For `planNotification(previous, next, viewedId, prefs)` (runtime.ts:57), whose signature stays: the id when it is viewed, else null. */
export function viewedIdFor(id: SessionId): SessionId | null
export function getViewedSession(): SessionId | null                         // kept for callers and tests: the first id of the set, or null
```

`src/main/sessions/validate.ts` (21a): `export function parseIdList(value: unknown, max = 8, what = 'session ids'): string[]` — throws
`Invalid <what>` unless `value` is an array of at most `max` entries, each accepted by `parseId`. `src/main/ipc/sessions.ts` gets the
one line `setVisible: async (ids) => setVisibleSessions(parseIdList(ids)),` after `setViewed`; `runtime.ts:57` passes
`viewedIdFor(next.id)` instead of `getViewedSession()`.

`src/renderer/src/workspace/layout.ts` (21b, pure):

```ts
import type { SessionId, SessionSummary } from '../../../shared/contracts'
import type { Route } from '../shell/store'

export type PaneIndex = 0 | 1
export interface SpaceLayout {
  /** The session of the left (0) and right (1) pane; null = none. */
  panes: [SessionId | null, SessionId | null]
  split: boolean
  /** Width share of the left pane, RATIO_MIN..RATIO_MAX. */
  ratio: number
  focused: PaneIndex
}
export interface WorkspaceState {
  version: 1
  /** Keyed by normalised path; key order = last write order (oldest first). */
  spaces: Record<string, SpaceLayout>
  lastSpace: string | null
}
export const WORKSPACE_STORAGE_KEY = 'claunes.workspaces'
export const MAX_REMEMBERED_SPACES = 200
export const RATIO_MIN = 0.3
export const RATIO_MAX = 0.7
export const RATIO_DEFAULT = 0.5
export const MIN_SPLIT_WIDTH = 720
export const EMPTY_LAYOUT: SpaceLayout
export const EMPTY_STATE: WorkspaceState

export function normalizePath(path: string): string
/** B2. */
export function tabsOf(summaries: readonly SessionSummary[], path: string): SessionSummary[]
export function clampRatio(ratio: number): number
/** B14. */
export function reconcileLayout(layout: SpaceLayout, tabIds: readonly SessionId[]): SpaceLayout
/** B3: `id` into `pane`, focus it; the other pane never keeps the same id. */
export function showInPane(layout: SpaceLayout, id: SessionId, pane: PaneIndex, tabIds: readonly SessionId[]): SpaceLayout
/** B3 menu: as showInPane, and `pane === 1` turns the split on first. */
export function openInPane(layout: SpaceLayout, id: SessionId, pane: PaneIndex, tabIds: readonly SessionId[]): SpaceLayout
/** B5: the route named `id`. */
export function focusSession(layout: SpaceLayout, id: SessionId, tabIds: readonly SessionId[]): SpaceLayout
export function focusPane(layout: SpaceLayout, pane: PaneIndex): SpaceLayout
/** B6. */
export function toggleSplit(layout: SpaceLayout, tabIds: readonly SessionId[]): SpaceLayout
/** B11: next (+1) or previous (-1) tab in the focused pane, wrapping, skipping the other pane's session; unchanged with < 2 candidates. */
export function stepTab(layout: SpaceLayout, tabIds: readonly SessionId[], delta: 1 | -1): SpaceLayout
/** B7. */
export function splitVisible(layout: SpaceLayout, width: number): boolean
/** B9: the sessions of the rendered panes, left first, nulls dropped. */
export function visibleSessions(layout: SpaceLayout, width: number): SessionId[]
/** B12. */
export function parseWorkspaceState(raw: string | null): WorkspaceState
export function serializeWorkspaceState(state: WorkspaceState): string
export function rememberLayout(state: WorkspaceState, path: string, layout: SpaceLayout): WorkspaceState
export function layoutOf(state: WorkspaceState, path: string): SpaceLayout
/** B1/B11: the space of the current route (`space` → its path; `session` → the summary's normalised projectPath), else null. */
export function currentSpacePath(route: Route, summaries: readonly SessionSummary[]): string | null
/** B13. */
export function restoreTarget(state: WorkspaceState, summaries: readonly SessionSummary[]): SessionId | null
```

`src/renderer/src/workspace/tabShortcuts.ts` (21b, pure):

```ts
import type { KeyLike } from '../overview/shortcuts'
export type TabAction = { type: 'next-tab' } | { type: 'prev-tab' } | { type: 'new-tab' } | { type: 'toggle-split' } | { type: 'focus-pane'; pane: 0 | 1 }
export function matchTabShortcut(event: KeyLike): TabAction | null
```

`src/renderer/src/workspace/WorkspaceProvider.tsx` (21b):

```ts
export interface WorkspaceValue {
  state: WorkspaceState
  /** The stored layout of a path (EMPTY_LAYOUT when none); callers reconcile it against their tabs. */
  layoutOf(path: string): SpaceLayout
  /** Stores `fn(layoutOf(path))` (B12) and applies B5 to the result. */
  update(path: string, fn: (layout: SpaceLayout) => SpaceLayout): void
}
export function useWorkspace(): WorkspaceValue
export function WorkspaceProvider({ children }: { children: React.ReactNode }): React.JSX.Element   // keydown of B11, B13
```

`src/renderer/src/workspace/WorkspaceRoute.tsx`: `export function WorkspaceRoute({ route }: { route: Route }): React.JSX.Element` (B1).
`src/renderer/src/workspace/SpaceWorkspace.tsx`: `export function SpaceWorkspace({ path, focusSessionId }: { path: string; focusSessionId: SessionId | null }): React.JSX.Element`
(strip, panes, divider, B6-B9). `src/renderer/src/workspace/TabStrip.tsx` and `Pane.tsx` are its parts; `workspace.css` is scoped to `.ws-*`.

Prop additions (one line each, Files): `ChatPaneProps.shortcutsActive?: boolean`, `Composer` `Props.shortcutsActive?: boolean`,
`SessionViewProps.shortcutsActive?: boolean`.

## Decisions

Followed: 20 (Needs me order; Cmd+1..9 land in the focused pane), 22 (quit guard untouched), 23 (no notification for what is on
screen: P4), 26 (Cmd+1..9/K/./N unchanged, tabs unnumbered), 43, 67 (test copies have their own user-data dir, so their `localStorage`
is scratch), 76 (an empty session's composer autofocus, now only in the focused pane), 77/78 (spaces, Done group untouched), 79
(Cmd+Shift+A gated to one composer), 86, 87 (the strip's + uses the pin through `preselectProfileOf`).

Choices not covered, `P<n>` until waldo releases the slice (recommendation first):

| Id | Choice | Options and consequences |
|---|---|---|
| P1 | **Which sessions are tabs.** Recommended (a): every live Claunes session of the folder (`origin === 'claunes' && status !== 'done'`, the same set as the sidebar rows and `Space.active`), automatically, ordered by `startedAt`; the strip is a view of the folder, not a managed set; × = Done. | (a) nothing to open, nothing to persist but the active tab per pane and the split; a working session cannot be closed (× disabled; Cmd+. stops it); Done sessions are not tabs and open full-width read-only as today. (b) running only (working/waiting): tabs vanish as turns end, under the cursor; a finished session has no tab to read its reply in. (c) user-managed tabs (open on click, × hides only): a persisted open-set per space plus a "live but closed" state the sidebar does not show; strip and sidebar disagree. (d) = (a) plus one transient read-only tab for a Done or history session clicked in the Done group (the archive `Detail` inside a pane): side-by-side reading of a past transcript; one more component and a persist rule; can be a follow-up slice. |
| P2 | **A space without live sessions.** Recommended: the empty state of B8 (strip with +, "No live session in <name>.", a New session button, the Done count line). | Alternative: open the New session dialog automatically on selecting such a space: a dialog on a sidebar click; Escape leaves an empty detail anyway, so B8's text is needed regardless. |
| P3 | **Side by side.** Recommended: two panes, left and right, divider 0.3..0.7, not rendered below 720 px; a session reaches a pane by focusing the pane and clicking a tab, or through the tab menu "Show on the left / right"; no drag-and-drop. | Two panes: the layout is four fields and the window minimum (900 px minus the 200..400 px sidebar) fits two 350 px chat columns, not three. n panes: a layout tree, a resizer per edge, persistence of a tree, and chat columns below 300 px wrap tool cards badly. Tab drag-and-drop onto a pane (HTML5 DnD): no unit test possible (DOM only), smoke only; a follow-up once the two-pane model is in use. |
| P4 | **Notifications with two sessions on screen.** Recommended (b): `sessions.setVisible(ids)` (add-only) and a set in `viewed.ts` (21a, about 25 lines in main + one contract line + one IPC line + one call site); both visible sessions count as "in view" (decision 23): no banner and no sound for either while the window is focused. | (a) no IPC change: only the focused pane's session is viewed; the other visible session still fires a banner with sound when it starts waiting although it is on screen. 21a is dropped and B9 uses `setViewed`. |
| P5 | **Persistence.** Recommended (b): `localStorage` key `claunes.workspaces` (renderer only, version 1, per space `panes`, `split`, `ratio`, `focused`, plus `lastSpace`, at most 200 spaces), and at startup the last space is reopened on its remembered session when it still has a live session (B13). | `localStorage` survives restarts and `deploy.sh` (same Electron user-data dir); a test copy's lives in its scratch dir (decision 67); a cleared Chromium profile loses a view preference, not data; no migration, no IPC, nothing under `~/.claunes`. (a) same storage, no reopen at start: the app starts on Home every time as today. (c) columns on the `projects` table through a migration and `sessions.*` IPC: durable across user-data dirs, but main-process code and a schema for a renderer preference. |
| P6 | **Shortcuts** (B11). Recommended: Ctrl+Tab / Ctrl+Shift+Tab and Cmd+Shift+] / Cmd+Shift+[ next/previous tab, Cmd+T new session in this space, Cmd+Shift+D split/unsplit, Cmd+Alt+← / → focus the left/right pane. | None collides with decision 26 (Cmd+1..9/K/./N), Cmd+Shift+A (decision 79) or Cmd+\ (slice 17); probe P-1 checks Electron's default menu (expected takers: Cmd+W, Q, H, M, R, Shift+R, Alt+I, Ctrl+Cmd+F). Alternatives: Cmd+\ for split (VS Code) collides with 17; Cmd+W for Done is "Close Window" in the default menu, which wins over the renderer, so it is not used; numbering tabs Cmd+1..9 would take them from Needs me. |
| P7 | **Sidebar.** Recommended: complement. The session rows under each space stay (they are the cross-space overview with badges; Needs me, Cmd+K and Cmd+1..9 need the global list); the space name becomes clickable and selects the space; the strip is navigation inside a space. | (a) rows stay: no change to the Spaces section beyond two one-line edits. (b) collapse the rows of the selected space under its head: saves height (the sidebar is cramped, `docs/HANDOFF.md`) but needs state in slice 20's component and shows other spaces' rows anyway. (c) drop the rows everywhere: the sidebar no longer shows which space has a waiting session beyond Needs me. |

Implementation choices made here, consistent with today's behaviour and reversible, not for waldo: only visible panes are mounted
(a tab in the background has no component; its composer draft is lost on switch, exactly as switching sessions loses it today); the
sidebar highlights the focused pane's session only (as today); a Done tab is reconciled away without confirmation (B4).

## Probes (step 1 of 21b, before any code)

| Id | Question | How | Consequence |
|---|---|---|---|
| P-1 | Which accelerators does Electron 45.2.3's default application menu hold on macOS, and does it include any of B11's keys? | `scripts/probe-menu-accelerators.mjs`, run as `npx electron scripts/probe-menu-accelerators.mjs`: `app.whenReady()`, walk `Menu.getApplicationMenu()` recursively, print `label` and `accelerator` per item, `app.quit()`. No window, no user data of the app (pass `--user-data-dir=$(mktemp -d)`). | Record the list in `docs/SDK-FACTS.md` under "Observed in slice 21b". A B11 key that is taken moves to the first free one of this fallback order and the spec line is updated: next/prev tab → Cmd+Alt+→ / ←, focus pane → Cmd+Alt+↓ / ↑; Cmd+T taken → Cmd+Shift+T; Cmd+Shift+D taken → Cmd+Shift+S. Report the change. |
| P-2 | Do Ctrl+Tab and Ctrl+Shift+Tab reach the renderer's `keydown` in Electron, or does Chromium swallow them? | During the smoke: `node scripts/eval-window.mjs 9333 "new Promise(r => { window.addEventListener('keydown', e => r([e.key, e.ctrlKey, e.shiftKey]), { once: true }) })"` in the background while a CDP `Input.dispatchKeyEvent` (`type: 'keyDown'`, `key: 'Tab'`, `modifiers: 2`) is sent; and a manual press by waldo on the test copy (Manual steps), since dispatched events bypass the menu. | If swallowed: Ctrl+Tab is dropped from B11, Cmd+Shift+] / [ remain; record in `SDK-FACTS.md`. |

## Tests (Red first)

**21a** (`tests/overviewViewed.test.ts`; node, no Electron):

- T1 `setVisibleSessions(['a','b'])` then `isViewedSession('a')`, `('b')` true and `('c')` false; `viewedIdFor('a')` is `'a'`, `viewedIdFor('c')` is null.
- T2 `setViewedSession('x')` after T1: only `'x'` is viewed; `setViewedSession(null)`: nothing is; `getViewedSession()` returns `'x'` then null.
- T3 `parseIdList(['a','b'])` returns the list; `parseIdList('a')`, `parseIdList([1])`, `parseIdList([''])`, a list of 9 ids each throw `Invalid session ids`; `parseIdList([])` returns `[]`.
- T4 (`tests/overviewNotifications.test.ts`, one added case) `planNotification(working, waiting, viewedIdFor('s1'), prefs)` is null after `setVisibleSessions(['s1','s2'])` and not null after `setVisibleSessions(['s2'])`.
- Mutation 21a: invert `isViewedSession` (`!this.set.has(id)`) → T1 fails.

**21b** (`tests/workspaceLayout.test.ts`, with `summary()` from `tests/overviewHelpers.ts`):

- T5 `tabsOf`: given sessions in `/w/a`, `/w/a/` (trailing slash), `/w/b`, one done, one `origin: 'import'`, with startedAt out of order → the two live Claunes ones of `/w/a`, sorted by startedAt ascending, then id.
- T6 `reconcileLayout({ panes: ['gone', null], split: false, ratio: 0.5, focused: 0 }, ['x','y'])` → `panes: ['x', null]` (R1, R7); with `tabIds = []` → `panes: [null, null]`.
- T7 `reconcileLayout` with `split: true` and one tab → `split: false`, `panes[1] === null`, `focused: 0` (R4, R5, R8).
- T8 `reconcileLayout` with `panes: ['x','x']`, split, tabs `['x','y','z']` → `panes: ['x','y']` (R3); with tabs `['x']` → unsplit.
- T9 `reconcileLayout` clamps `ratio` 0.1 → 0.3, 0.9 → 0.7, NaN → 0.5, and `focused: 1` without split → 0; an unchanged layout is returned by reference (`toBe`).
- T10 `focusSession`: an id in the right pane → `focused: 1`, panes unchanged; an id not in any pane → replaces the focused pane's id; applying it twice gives the same object (`toBe`) — idempotent (B5).
- T11 `showInPane(layout, 'y', 0, …)` when the right pane shows `'y'` → right pane becomes the first other tab (`'z'`), left `'y'`, `focused: 0`.
- T12 `openInPane(unsplit, 'y', 1, ['x','y'])` → `split: true`, `panes: ['x','y']`, `focused: 1`; `openInPane` with one tab stays unsplit.
- T13 `toggleSplit` on with tabs `['x','y','z']` and left `'x'` → `panes: ['x','y']`, `focused: 1`; off from `focused: 1` → `panes: ['y', null]`, `split: false`, `focused: 0`; on with one tab → unchanged.
- T14 `stepTab` wraps (`'z'` +1 → `'x'`), skips the other pane's session (`['x','y']` split, left focused, tabs `['x','y','z']`, +1 → `'z'`), and returns the input with a single tab.
- T15 `parseWorkspaceState`: `null`, `'garbage'`, `'{"version":2}'`, `'[]'` → `EMPTY_STATE`; an entry with `ratio: 'a'`, `focused: 5`, `panes: ['x']` → `ratio: 0.5`, `focused: 0`, `panes: ['x', null]`; `lastSpace` of a non-string → null.
- T16 `rememberLayout` over 201 paths keeps 200, drops the oldest key, puts the written path last and sets `lastSpace`; `serializeWorkspaceState` then `parseWorkspaceState` round-trips.
- T17 (`tests/workspaceShortcuts.test.ts`) every row of the B11 table maps to its action (both `]`/`}` and `[`/`{`); plain keys, Cmd+Tab, Cmd+D, Cmd+Shift+T, Ctrl+Alt+Tab and Cmd+Alt+Shift+ArrowLeft return null; for every key in B11's table and in `tests/overviewShortcuts.test.ts`'s table, `matchShortcut(k) === null || matchTabShortcut(k) === null`.
- T18 `splitVisible`: split at 719 → false, 720 → true, unsplit at 2000 → false; `visibleSessions` gives `['x','y']` at 800 and `['y']` when `focused: 1` at 600.
- T19 `currentSpacePath`: `{ kind: 'space', path: '/w/a/' }` → `/w/a`; `{ kind: 'session', sessionId: 's1' }` with a summary in `/w/a` → `/w/a`; unknown session, `home`, `settings` → null.
- T20 `restoreTarget`: the remembered focused pane's session when it is a tab; else the first tab of `lastSpace`; null when `lastSpace` is null or has no tab.
- Mutation 21b: in `reconcileLayout` remove R3 → T8 fails (and T11).

## Smoke

Fake SDK, scratch home, `Test-*` only. Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app
(`CLAUNES_AGENTS_APP`). Build a copy first (`scripts/build-app-copy.sh --adhoc`, `SMOKE_APP` = the bundle it prints). Uses slice 20's
`scripts/eval-window.mjs`.

```sh
export CLAUNES_HOME=$(mktemp -d); mkdir -p "$CLAUNES_HOME/alpha" "$CLAUNES_HOME/beta"
CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_STEP_MS=50 SMOKE_KEEP=1 scripts/smoke.sh 9333      # prints "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9333 "$1"; }
W() { node scripts/eval-window.mjs 9333 "new Promise(r => setTimeout(r, $1))"; }
E "window.claunes.accounts.create({label:'Test-Tabs-Acc'}).then(a => (window.__acc = a.id))"
E "window.claunes.profiles.create({name:'Test-Tabs', color:'#336699', icon:'T', accountId: window.__acc}).then(p => (window.__p = p.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/alpha'}).then(s => (window.__s1 = s.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/alpha'}).then(s => (window.__s2 = s.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/beta'}).then(s => (window.__s3 = s.id))"
W 600
# Select the space alpha from the sidebar: two tabs, the first (oldest) focused, no split.
E "[...document.querySelectorAll('.sp-title')].find(e => e.textContent === 'alpha').click(); new Promise(r => setTimeout(r, 200)).then(() => [[...document.querySelectorAll('.ws-tab')].length, document.querySelector('.ws-tab.active') !== null, document.querySelectorAll('.ws-pane').length])"
#   expect [2, true, 1]
# Split: both panes show a session, focus is on the right, the strip has one active and one shown tab.
E "document.querySelector('[aria-label=\"Split panes\"]').click(); new Promise(r => setTimeout(r, 200)).then(() => [document.querySelectorAll('.ws-pane').length, document.querySelector('.ws-pane.focused').dataset.pane, document.querySelectorAll('.ws-tab.active').length, document.querySelectorAll('.ws-tab.shown').length])"
#   expect [2, "1", 1, 1]
# Both panes stream independently: send in both, both get an assistant reply.
E "Promise.all([window.claunes.sessions.send(window.__s1, 'hello one'), window.claunes.sessions.send(window.__s2, 'hello two')]).then(() => new Promise(r => setTimeout(r, 2500))).then(() => [...document.querySelectorAll('.ws-pane')].map(p => p.querySelectorAll('.assistant').length))"
#   expect [1, 1]
# The route follows the focused pane (B5): clicking the left pane selects its session; Cmd+. target = left session.
E "document.querySelector('.ws-pane[data-pane=\"0\"] .sv-header').dispatchEvent(new PointerEvent('pointerdown', {bubbles: true})); new Promise(r => setTimeout(r, 100)).then(() => [document.querySelector('.ws-pane.focused').dataset.pane, document.querySelector('.sp-session.selected .sp-session-title').textContent])"
#   expect ["0", "hello one"]
# Visible sessions (P4 b): both are reported; a permission in the unfocused pane gives NO notification (main log) but shows in Needs me.
E "window.claunes.sessions.send(window.__s2, 'please ask permission').then(() => new Promise(r => setTimeout(r, 1500))).then(() => document.querySelector('.needs-me').innerText.includes('needs permission'))"
#   expect true; and `grep -c '"notification"' "$CLAUNES_HOME"/logs/*.log` is 0
# Mark the idle left session done from its tab: the tab disappears, the split collapses (one tab left), the Done group grows.
E "document.querySelector('.ws-tab.active .ws-tab-close').click(); new Promise(r => setTimeout(r, 600)).then(() => [document.querySelectorAll('.ws-tab').length, document.querySelectorAll('.ws-pane').length, document.body.innerText.includes('Done (1)')])"
#   expect [1, 1, true]
# Needs me / Cmd+1 lands in the focused pane of the right space: beta's session via the sidebar row, then back by keyboard.
E "[...document.querySelectorAll('.sp-session-title')].find(e => e.textContent === 'New session').closest('button').click(); new Promise(r => setTimeout(r, 200)).then(() => document.querySelector('.sv-sub [title=\"$CLAUNES_HOME/beta\"]') !== null)"
#   expect true
E "window.dispatchEvent(new KeyboardEvent('keydown', {key: '1', metaKey: true, bubbles: true})); new Promise(r => setTimeout(r, 200)).then(() => document.querySelector('.sv-sub [title=\"$CLAUNES_HOME/alpha\"]') !== null)"
#   expect true (the waiting session of alpha, decision 20)
# Cmd+T opens the New session dialog prefilled with alpha; Escape closes it.
E "window.dispatchEvent(new KeyboardEvent('keydown', {key: 't', metaKey: true, bubbles: true})); new Promise(r => setTimeout(r, 200)).then(() => document.querySelector('form.new-session input').value)"
#   expect "$CLAUNES_HOME/alpha"
E "document.querySelector('form.new-session').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); document.querySelector('form.new-session') === null"
# Persistence: the stored state names alpha with its session; restart the test copy and the same session is open on the same space.
E "JSON.parse(localStorage.getItem('claunes.workspaces')).lastSpace"            # expect "$CLAUNES_HOME/alpha"
kill <PID>        # only the pid smoke.sh printed
CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333
W 1500; E "[document.querySelector('.ws-tab.active') !== null, document.querySelector('.sv-sub [title=\"$CLAUNES_HOME/alpha\"]') !== null]"
#   expect [true, true] (B13; the session is ⏸ interrupted after the restart, which is fine)
node scripts/read-window.mjs 9333 | grep -c 'TEST COPY'     # expect ≥ 1
kill <PID>
```

Also run the P-2 probe during the first launch. Record every output in the commit message. The DevTools console of the test copy is the
fallback if `awaitPromise` misbehaves; never the console of the running app.

### Manual steps for waldo

- On a test copy (`CLAUNES_HOME` scratch, `CLAUNES_FAKE_SDK=1`, visible window): press Ctrl+Tab, Ctrl+Shift+Tab, Cmd+Shift+], Cmd+T,
  Cmd+Shift+D and Cmd+Alt+← / → once each and confirm the tab or pane changes (P-2; dispatched events cannot prove the menu does not
  eat a key). Then drag the divider and check it stops at 30 % and 70 %.
- On his real app, after the deploy: two real sessions side by side in one folder, both streaming; a permission request in the
  unfocused pane must show in Needs me without a banner or sound while the window is focused (P4 b), and with a banner once the
  window is in the background.
- Quit and reopen the real app: the last space and its tabs return (P5 b).

## Files

**21a owns** (only with P4 option b): `src/main/overview/viewed.ts`, `tests/overviewViewed.test.ts`. One-line edits: `src/shared/contracts.ts`
(`sessions.setVisible`, add only), `src/main/ipc/sessions.ts` (the `setVisible` handler line after `setViewed`), `src/main/sessions/validate.ts`
(`parseIdList`, appended), `src/main/overview/runtime.ts:57` (`viewedIdFor(next.id)` and its import), `tests/overviewNotifications.test.ts` (T4),
`docs/slices/STATUS.md` (row 21a).

**21b owns:** `src/renderer/src/workspace/**` (`layout.ts`, `tabShortcuts.ts`, `WorkspaceProvider.tsx`, `WorkspaceRoute.tsx`, `SpaceWorkspace.tsx`,
`TabStrip.tsx`, `Pane.tsx`, `workspace.css`), `scripts/probe-menu-accelerators.mjs`, `tests/workspace*.test.ts`.

**21b allowed edits elsewhere** (one concern each):

- `src/renderer/src/App.tsx`: import `WorkspaceProvider` and `WorkspaceRoute` (one import line); wrap `<Layout …>` in `<WorkspaceProvider>`;
  replace line 22 with `if (route.kind === 'session' || route.kind === 'space') return <WorkspaceRoute route={route} />`; drop `SessionRoute`
  from the import on line 4.
- `src/renderer/src/overview/Slots.tsx`: delete `SessionRoute` (lines 30-50) and the imports it alone used (`accountOfSummary`, `useShell`, `SessionView`).
- `src/renderer/src/overview/SessionView.tsx`: delete the `setViewed` effect (lines 42-54, B9); add `shortcutsActive?: boolean` to the props
  (default `true`) and pass it to `ChatPane`; `autoFocusComposer={emptySession && shortcutsActive}` (B10).
- `src/renderer/src/chat/ChatPane.tsx`: `shortcutsActive?: boolean` prop passed to `Composer`. `src/renderer/src/chat/Composer.tsx`: the same prop;
  the Cmd+Shift+A effect returns early when it is false (line 45: `if (blocked || !shortcutsActive) return`); `autoFocus` effect likewise.
- `src/renderer/src/spaces/SpacesSection.tsx` (after slice 20): `onClick={() => select({ kind: 'space', path: space.path })}` on the `.sp-name`
  div (line 37) and `className={route.kind === 'space' && route['path'] === space.path ? 'sp-head selected' : 'sp-head'}` on line 30.
  `src/renderer/src/spaces/spaces.css`: one rule `.sp-head.selected { background: var(--selected); }`.
- `docs/SDK-FACTS.md`: append "Observed in slice 21b" (P-1, P-2). `docs/slices/STATUS.md` (row 21b), `README.md` (a "Tabs and panes" paragraph
  under Spaces), `docs/slices/17-right-panel.md` (the "Notes for slice 17" line, only if 17 has not started).

**Not touched:** `src/preload/**`, `src/shared/ipc.ts`, `src/main/sessions/manager.ts`, `src/main/spaces/**`, `src/main/db/**`, `src/main/index.ts`
(slice 18b), `OverviewProvider.tsx`, `NewSessionDialog.tsx`, `shortcuts.ts` (slice 17 plans an edit there), `store.ts`, `Layout.tsx`, `Sidebar.tsx`.
No new dependency. No IPC change at all with P4 option (a); with (b) exactly one added method.

## Done when

README rules per slice; `STATUS.md` rows `21a` and `21b`; the `P<n>` numbered in `DECISIONS.md` at release; P-1 and P-2 recorded in
`docs/SDK-FACTS.md`; the review by `claunes-reviewer` returned `LAND`; landed on `main` (decision 43) with the smoke outputs in the commit
body. 21b's final report lists the manual steps above and any B11 key moved by P-1.

## Sonnet-codeable checklist (the spec agent ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs (strings in B2-B8, B11; 120/220/34 px, 720 px, 0.3..0.7, 200 spaces, 8 ids; `eval-window.mjs` exit 0/1).
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks (T1 for 21a, T8 for 21b).
- [x] Every open choice is a `P<n>` with a recommendation, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1 (P-1 default menu accelerators, P-2 Ctrl+Tab delivery; `localStorage` and `Runtime.evaluate` are already in use by `Layout.tsx` and `read-window.mjs`).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
