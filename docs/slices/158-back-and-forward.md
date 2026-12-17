---
slice: 158
title: Back and forward
parts: 158a, 158b
depends:
notWith:
owns.158a: src/renderer/src/navigation/history.ts, src/renderer/src/navigation/navKeys.ts, src/renderer/src/navigation/useNavHistory.ts, src/renderer/src/navigation/NavButtons.tsx, src/renderer/src/navigation/HistoryMenu.tsx, src/renderer/src/navigation/nav.css, tests/navHistory.test.ts, tests/navKeys.test.ts, tests/navButtonsView.test.ts
edits.158a: src/renderer/src/shell/Layout.tsx, src/renderer/src/App.tsx, src/renderer/src/icons/UiIcon.tsx, tests/uiIcon.test.ts, docs/user/shortcuts.md, docs/user/spaces.md, CHANGELOG.md
owns.158b: scripts/probe-nav-input.mjs, src/main/platform/navGestures.ts, src/renderer/src/navigation/navPointer.ts, tests/platformNavGestures.test.ts, tests/navPointer.test.ts
edits.158b: src/main/index.ts, src/shared/contracts.ts, src/renderer/src/navigation/NavButtons.tsx, tests/navButtonsView.test.ts, docs/SDK-FACTS.md, docs/user/shortcuts.md, CHANGELOG.md
---

# Slice 158: Back and forward

`queued`, released by waldo 2026-12-10 (P1-P14 = decisions 1831-1844). Depends on: nothing open (slices 05 shell, 21b workspace, 119a
Windows keys are done). Decisions: 22, 26, 99, 1812 stand; P1-P14 below add to them. Owns: see the frontmatter. Two parts: 158a (renderer:
history, buttons, keys, history list) then 158b (probe, main-process swipe and Windows app-command, mouse side buttons).

## Goal

waldo can go back to the space or screen he was on before, and forward again, as in a browser: two arrow buttons at the top-left of the detail
area, `⌘[` / `⌘]` everywhere, `⌘←` / `⌘→` outside a text field (Windows: `Alt+Left` / `Alt+Right` and `Ctrl+[` / `Ctrl+]`), a list of earlier
places on a long press or right-click, and (158b) the mouse's side buttons and a trackpad swipe.

Out of scope: tab and pane switches inside one space as steps (P1); remembering the history across a restart or a switch to another Mac (P5);
back and forward inside the built-in browser (its own `go_back` stays its own); a Back that undoes a dialog; any change to `⌘⇧B`'s own
"back to before Agents" (slice 97b, `brain/route.ts`).

## Verified against the code (2026-12-10, commit 35dd6ae)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The whole window has one route, changed only by `select(route)` (reducer action `select`) | `src/renderer/src/shell/store.ts:7-13,50-51`, `ShellProvider.tsx:117` | History watches `state.route`; Back/Forward call `select` |
| Route kinds rendered: `profile`, `account`, `settings`, `archive`, `brain`, `history`, `schedule`, `session`, `space`, `remote-session`, `fixture`, else Home | `src/renderer/src/App.tsx:25-52` | `placeOf` covers each of these, `home` for the rest |
| A tab or pane switch in a space calls `select({kind:'session'})` for the focused session | `src/renderer/src/workspace/WorkspaceProvider.tsx:91-99` | Without the place rule every tab switch would be a step (P1) |
| A `space` route is corrected to the focused session's route right after it is shown, and a session that stops being a tab is corrected to the space | `src/renderer/src/workspace/SpaceWorkspace.tsx:98-105` | Both routes of one space map to the same place, so the correction is never a new step |
| `routeTarget(route, summaries, visible)` gives `workspace` (path, focus), `single` (sessionId) or `missing` | `src/renderer/src/workspace/layout.ts:256-266` | `placeOf` builds on it: `workspace` is a space place, `single` a session place, `missing` is not recorded |
| `{kind:'space', path}` comes from the sidebar's space name | `src/renderer/src/spaces/SpacesSection.tsx:92` | Going back to a space selects `{kind:'space', path}`: the space opens with its current tabs and focus (P1) |
| The chat workspace is a space path tested by `isChatPath(path, chatFolder)`; `chatFolder` is on `useOverview()` | `src/shared/chat.ts:7`, `src/renderer/src/overview/OverviewProvider.tsx:62,266` | Label `Chats` for it (P9); it always exists |
| `Space` has `path` and `name` (folder basename); the list is `useOverview().spaces` with `spacesLoaded` | `src/shared/contracts.ts:582-586`, `OverviewProvider.tsx:266` | Label and the "still exists" check of a space |
| `ScheduleView` has `id` and `name`; `useSchedules()` returns `{ schedules, loaded }` | `src/shared/contracts.ts:321-323`, `src/renderer/src/schedules/useSchedules.ts:6` | Label and existence of a schedule place |
| `RemoteOpenGroup` has `hostId` and `sessions: SessionSummary[]`; `useOverview().remoteGroups` is `RemoteOpenGroup[] \| null` | `src/shared/remote.ts:60-66`, `OverviewProvider.tsx:39` | Label of a remote session place |
| Account has `label`, profiles have `name`; `profileById`, `accountById` on `useShell()` | `src/shared/contracts.ts:44-45`, `ShellProvider.tsx:19-21` | Labels and existence of account and profile places |
| The Brain is called **Agents** in the UI | `docs/user/needs-me.md:21` | Label `Agents` |
| Shortcut listeners are plain `window` `keydown` listeners with no focus check | `OverviewProvider.tsx:226-259`, `WorkspaceProvider.tsx:131-134` | `navKeys` adds its own text-field check (P2) |
| `⌘⇧[` / `⌘⇧]` = previous/next tab, `⌘⌥←` / `⌘⌥→` = focus pane; `⌘[`, `⌘]` and plain `⌘←` / `⌘→` are not used | `src/renderer/src/workspace/tabShortcuts.ts:12-24`, `src/renderer/src/overview/shortcuts.ts:15-33` | `navKeys` requires no Shift and no Alt on the Mac so they never clash (test K4, K5) |
| The default application menu holds no `⌘[`, `⌘]`, `⌘←`, `⌘→` | `docs/SDK-FACTS.md:497-500` (probe P-1, slice 21b) | Nothing to move |
| CDP `Input.dispatchKeyEvent` reaches the renderer's `keydown`; a real key press past the native menu is a manual step | `docs/SDK-FACTS.md:501-502` | Smoke uses CDP; M1 presses the real keys |
| `primaryKey(e, windows)` and `isWindowsRenderer()`; `shortcutLabel(keys, windows)` | `src/renderer/src/lib/platformKeys.ts` | `navKeys` and the tooltips use them |
| Windows keeps the native title bar with `autoHideMenuBar: true` (Alt shows the menu bar) | `src/main/index.ts:78-79` | `Alt+Left` must not leave the menu bar showing: M2 on Windows |
| The detail column starts with an empty `<div className="drag-strip" />` (38 px, `-webkit-app-region: drag`) | `src/renderer/src/shell/Layout.tsx:72`, `src/renderer/src/styles.css:65-69` | The buttons go in it with `-webkit-app-region: no-drag` (P3) |
| `Layout` is rendered inside `WorkspaceProvider` and `OverviewProvider` | `src/renderer/src/App.tsx:66-72` | `NavButtons` can use `useOverview`, `useWorkspace`, `useShell`; it is passed as a `Layout` prop so tests rendering `Layout` alone need no providers |
| `UiIcon` has `back` (`M13 8H3M7.5 3.5L3 8l4.5 4.5`) and no `forward` | `src/renderer/src/icons/UiIcon.tsx:3,14` | 158a adds `forward`, the mirror path |
| Every dialog renders inside `.ov-overlay` (7 files with `ov-dialog`, each with `ov-overlay`) or `Sheet`'s `.sheet-backdrop` | `grep -rln ov-dialog src/renderer/src` then `grep ov-overlay` per file; `src/renderer/src/shell/Sheet.tsx:13` | "A dialog is open" = `document.querySelector('.ov-overlay, .sheet-backdrop') !== null` (P13) |
| A switch to another Mac reloads the window | `src/renderer/src/remote/HostSwitch.tsx:9-11` | An in-memory history is empty after it (P5) |
| Main sends events with `emitEvent(windows, event, payload)`; the preload forwards any `event:<name>` channel, typed by `ClaunesEvents` | `src/main/ipc/registry.ts:49`, `src/preload/index.ts:13-16`, `src/shared/contracts.ts:1084` | 158b adds `'window:navigate'` to `ClaunesEvents` (add-only), no preload change |
| Electron is 45.2.3 | `package.json:46` | The probe records its version |
| Nothing in `docs/SDK-FACTS.md` on the `swipe` or `app-command` window events or on mouse buttons 3/4 in the renderer (`grep -n -i "swipe\|app-command\|auxclick\|button 3" docs/SDK-FACTS.md` is empty) | command | 158b step 1 is a probe; nothing is coded on these before its facts are written down |

## Behaviour

### 158a: the history (`src/renderer/src/navigation/history.ts`, pure)

1. A **place** is where the window is, independent of tabs (P1):
   - a `space` or `session` route whose `routeTarget` is `workspace` → `{ kind: 'space', path }` (the normalised path from `routeTarget`);
   - a `session` route whose `routeTarget` is `single` → `{ kind: 'session', sessionId }`;
   - a `session` route whose `routeTarget` is `missing` → `null` (not recorded; the trashed message is not a place);
   - `remote-session` → `{ kind: 'remote-session', hostId, sessionId }`;
   - every other route kind → `{ kind: 'screen', route }` with the route as is (`home`, `settings`, `archive`, `brain`, `fixture`, `profile`,
     `account`, `schedule`, `history`; an unknown kind is `home`'s place `{ kind: 'screen', route: { kind: 'home' } }`).
2. `placeKey(place)`: `space:<path>`, `session:<id>`, `remote:<hostId ?? ''>:<id>`, `screen:<kind>:<profileId|accountId|scheduleId|sessionId|''>`.
   Two places are the same when their keys are equal.
3. `record(h, place)`: same key as `h.entries[h.index]` → `h` unchanged. Otherwise drop every entry after `h.index` (like a browser, waldo's
   request, P14), append, and when there are more than `NAV_LIMIT = 50` entries drop the oldest (P7). The new index is the last entry.
4. `step(h, dir, exists)`: from `h.index` walk in direction `dir` (-1 back, +1 forward) to the nearest entry with `exists(entry) === true`; gone
   entries are skipped silently (P6). Returns the new history (same entries, new index) or `null` when there is none. `canStep(h, dir, exists)`
   is `step(...) !== null`.
5. `menuEntries(h, dir, exists)`: the indexes of existing entries in that direction, nearest first, at most `MENU_LIMIT = 15` (P7).
   `jump(h, index)` sets the index.
6. `routeOfPlace(place)`: space → `{ kind: 'space', path }`; session → `{ kind: 'session', sessionId }`; remote → `{ kind: 'remote-session',
   hostId, sessionId }`; screen → its route.
7. `placeLabel(place, ctx)` (P9): a space → `Chats` when `isChatPath(path, chatFolder)`, else the `Space.name` with that path, else the last path
   segment; a session → its summary's `title`, else `Session`; a remote session → the `title` of the session with that id in the `RemoteOpenGroup`
   with that `hostId`, else `Session`; screens: `Home`, `Settings`, `Agents` (brain), `Archive`, `Chat fixture` (fixture), the account's `label`,
   the profile's `name`, the schedule's `name`, a `history` route its session's `title` else `Session`. A missing account, profile or schedule
   never shows (it is gone, rule 8).
8. `placeExists(place, ctx)` (P6): space → `isChatPath(...)` or `!spacesLoaded` or a `Space` with that normalised path; session → `!listLoaded`
   or a summary with that id; remote session, `home`, `settings`, `archive`, `brain`, `fixture`, `history` → `true`; profile → `profileById`;
   account → `accountById`; schedule → `!loaded` or a schedule with that id.

### 158a: wiring (`useNavHistory.ts`, `NavButtons.tsx`)

9. `useNavHistory()` holds the history in a `useRef` + state, in memory only (P5). An effect on `state.route` (plus `summaries`, `visible`) computes
   `placeOf` and calls `record`. `go(dir)` and `goTo(index)` compute the new history, store it, then `select(routeOfPlace(entry))`; the route change
   that follows maps to the same key, so `record` leaves it (rule 3).
10. `NavButtons` renders in the detail column's drag strip, top-left (P3): `<div className="nav-buttons">` with two `<button className="nav-btn">`,
    `UiIcon` `back` and `forward`, `-webkit-app-region: no-drag` on the div. `aria-label` `Back` / `Forward`; `title` `Back (⌘[)` / `Forward (⌘])`
    on the Mac, `Back (Alt+Left)` / `Forward (Alt+Right)` on Windows (P9). A button is `disabled` when `canStep` is false (P6).
11. `Layout` gets an optional prop `nav?: React.ReactNode`, rendered inside the detail column's `drag-strip`; `App.tsx` passes `<NavButtons />`.
12. History list (`HistoryMenu.tsx`, P4, P10): `pointerdown` (primary button) on an enabled button starts a 500 ms timer; when it fires the list
    opens and the click that follows is swallowed; `pointerup` or `pointerleave` before it cancels the timer and the click goes back/forward.
    `contextmenu` on an enabled button opens the list at once (`preventDefault`). The list is `role="menu"` under the button, one
    `role="menuitem"` per `menuEntries` index with `placeLabel`, nearest first. A click on a row calls `goTo(index)` and closes the list; Escape or
    a `mousedown` outside closes it. A disabled button opens nothing.

### 158a: keys (`navKeys.ts`, P2, P8, P13)

13. `matchNavKey(event, windows, inText): 'back' | 'forward' | null`:
    - Mac: `⌘` held, no Ctrl, no Shift, no Alt: `[` → back, `]` → forward, always; `ArrowLeft` → back, `ArrowRight` → forward only when
      `inText` is false.
    - Windows: Alt held, no Ctrl, no Shift, no Meta: `ArrowLeft` → back, `ArrowRight` → forward, always; Ctrl held, no Alt, no Shift, no Meta:
      `[` → back, `]` → forward. `Ctrl+Left` / `Ctrl+Right` are not navigation (they stay word jumps).
    - anything else → `null`.
14. `isTextTarget(target)`: a `textarea`, a `select`, an `input` whose `type` is not one of `button checkbox radio range submit reset file color image`,
    or an element with `isContentEditable`. (The terminal's hidden textarea counts, so `⌘←` stays in the terminal.)
15. The `keydown` listener (on `window`, installed by `NavButtons`): when `document.querySelector('.ov-overlay, .sheet-backdrop')` is not null it
    returns without `preventDefault` (P13). Otherwise on a match it calls `preventDefault()` and `go(dir)` when `canStep`; with nothing to go to it
    still calls `preventDefault()` and does nothing.

### 158b: mouse buttons and swipe

16. **Step 1 is the probe** `scripts/probe-nav-input.mjs` (`npx electron scripts/probe-nav-input.mjs --user-data-dir="$(mktemp -d)"`): a visible
    400x300 window of its own (no app code, no preload of the app) that logs, for 60 seconds, every renderer `mouseup` / `auxclick` with its
    `button`, every `BrowserWindow` `swipe` event with its `direction`, and every `app-command` with its command name, then prints them and quits.
    waldo runs it on his Mac (M1: press the mouse's back and forward side buttons, swipe left and right on the trackpad with two and three
    fingers), Gunter on Windows (M2: the side buttons). The result goes into `docs/SDK-FACTS.md` (Electron version, macOS/Windows version, which
    events arrived, the swipe `direction` value of the gesture whose fingers move right, and which trackpad setting it needed). Nothing below is
    coded before those lines exist. Exception (decision 2179): the Windows half needs only M2 and is coded before M1; the Mac half waits for M1.
17. (Decision 1850, after M1: on the Mac nothing reaches Electron for the side buttons, so there is no Mac route; the guide sentence of decision 1850 goes into `docs/user/shortcuts.md`.) Mouse side buttons (`navPointer.ts`): on a platform where the probe saw renderer `mouseup` with `button` 3 and 4, a `window` `mouseup`
    listener maps 3 → back, 4 → forward, `preventDefault()`, same dialog rule as 15. On a platform where it did not, and `app-command` showed
    `browser-backward` / `browser-forward`, main sends them instead (rule 18). Exactly one route per platform, so a press never goes two steps.
18. `src/main/platform/navGestures.ts`: `navDirectionOf(kind: 'swipe' | 'app-command', value: string): 'back' | 'forward' | null` (the swipe
    value of "fingers move right" → back, the opposite → forward, `up`/`down` → null; `browser-backward` → back, `browser-forward` → forward, else
    null) and `installNavGestures(window, send)`, called once in `createWindow` (`src/main/index.ts`), which emits `'window:navigate'` with
    `{ direction }` through `emitEvent`. `app-command` is only wired on the platform rule 17 assigns it.
19. `NavButtons` subscribes to `api.on('window:navigate', ...)` and treats it as a key match (same dialog rule, same `canStep`).
20. When the probe shows the `swipe` event never fires with the default trackpad setting, the guide says which setting it needs (the probe's
    wording, M1), and nothing else changes.

## Interfaces

```ts
// src/renderer/src/navigation/history.ts
export type Place =
  | { kind: 'space'; path: string }
  | { kind: 'session'; sessionId: string }
  | { kind: 'remote-session'; hostId: string | null; sessionId: string }
  | { kind: 'screen'; route: Route }
export interface NavHistory { entries: Place[]; index: number } // index -1 when empty
export const NAV_LIMIT = 50
export const MENU_LIMIT = 15
export const EMPTY_HISTORY: NavHistory
export interface PlaceContext {
  summaries: readonly SessionSummary[]; listLoaded: boolean
  spaces: readonly Space[]; spacesLoaded: boolean; chatFolder: string
  remoteGroups: readonly RemoteOpenGroup[] | null
  profileById(id: string): Profile | undefined; accountById(id: string): Account | undefined
  schedules: readonly ScheduleView[]; schedulesLoaded: boolean
}
export function placeOf(route: Route, summaries: readonly SessionSummary[], visible: readonly SessionId[]): Place | null
export function placeKey(place: Place): string
export function record(h: NavHistory, place: Place): NavHistory
export function step(h: NavHistory, dir: -1 | 1, exists: (p: Place) => boolean): NavHistory | null
export function canStep(h: NavHistory, dir: -1 | 1, exists: (p: Place) => boolean): boolean
export function menuEntries(h: NavHistory, dir: -1 | 1, exists: (p: Place) => boolean): number[]
export function jump(h: NavHistory, index: number): NavHistory
export function routeOfPlace(place: Place): Route
export function placeLabel(place: Place, ctx: PlaceContext): string
export function placeExists(place: Place, ctx: PlaceContext): boolean

// src/renderer/src/navigation/navKeys.ts
export type NavDirection = 'back' | 'forward'
export function matchNavKey(event: KeyLike, windows: boolean, inText: boolean): NavDirection | null
export function isTextTarget(target: EventTarget | null): boolean
export function dialogOpen(doc?: Document): boolean // '.ov-overlay, .sheet-backdrop'

// src/renderer/src/navigation/useNavHistory.ts
export function useNavHistory(): { canBack: boolean; canForward: boolean; go(dir: NavDirection): void; goTo(index: number): void
  menu(dir: NavDirection): { index: number; label: string }[] }

// src/renderer/src/shell/Layout.tsx: LayoutProps gets
  nav?: React.ReactNode

// src/renderer/src/icons/UiIcon.tsx: UiIconName gets 'forward' (path M3 8h10M8.5 3.5L13 8l-4.5 4.5)

// 158b, src/shared/contracts.ts, ClaunesEvents (add-only)
  /** Slice 158b: a trackpad swipe or a Windows app-command asks the window to go back or forward. */
  'window:navigate': { direction: 'back' | 'forward' }

// 158b, src/main/platform/navGestures.ts
export function navDirectionOf(kind: 'swipe' | 'app-command', value: string): 'back' | 'forward' | null
export function installNavGestures(window: BrowserWindow, send: (payload: { direction: 'back' | 'forward' }) => void): void

// 158b, src/renderer/src/navigation/navPointer.ts
export function navButtonOf(button: number): NavDirection | null // 3 back, 4 forward
```

## Decisions

Numbered decisions this spec follows: 22 (closing the window keeps the app), 26 (shortcuts), 99 (tabs and panes), 1812 (no shortcut behind a dialog).

Choices waldo made on 2026-12-10 (P1-P14 = decisions 1831-1844):

- **P1** A step is a change of place: a space (incl. the Chats workspace), a single session, a remote session or a screen (Home, Settings, an
  account, a profile, Agents, a schedule, Archive, a history view). Tab and pane switches inside one space are not steps. Back to a space opens it
  with its current tabs and focus.
- **P2** Mac keys: `⌘[` and `⌘]` always; `⌘←` and `⌘→` only when the focus is not in a text field.
- **P3** The buttons sit at the top-left of the detail column's 38 px strip (right of the sidebar edge).
- **P4** Also: the mouse's side buttons, a history list on long press or right-click, and a trackpad swipe.
- **P5** The history lives in memory only; a restart or a switch to another Mac starts empty.
- **P6** A place that no longer exists is skipped silently; a button with nothing to go to is greyed out.
- **P7** The history list shows up to 15 places, nearest first; the history keeps 50.
- **P8** Windows keys: `Alt+Left` / `Alt+Right` always, plus `Ctrl+[` / `Ctrl+]`.
- **P9** Tooltips `Back (⌘[)` / `Forward (⌘])` (Windows `Back (Alt+Left)` / `Forward (Alt+Right)`); list rows: the space name, `Chats`, a session's
  title, `Home`, `Settings`, `Agents`, `Archive`, the account label, the profile name, the schedule name.
- **P10** The list opens after holding a button 500 ms; right-click opens it at once.
- **P11** Two parts: 158a core (renderer), 158b probe, swipe, Windows app-command and mouse side buttons.
- **P12** Changelog: the full line (below); the guide gets a Back and forward table on the Keyboard shortcuts page and a paragraph in Spaces.
- **P13** While a dialog is open, keys, mouse buttons and swipe do nothing.
- **P14** Like a browser (waldo's request "very much like a browser"): a new place after going back drops the forward places.

## Tests (Red first)

158a, `tests/navHistory.test.ts` (pure, fixtures of `SessionSummary` and `Space`):
- H1 `placeOf({kind:'session', sessionId:'s1'}, [s1 tab in /a], [])` → `{kind:'space', path:'/a'}`; same for `{kind:'space', path:'/a'}`.
- H2 two sessions s1, s2 both tabs in `/a`: `placeKey(placeOf(route s1))` equals that of s2 (tab switch is no step).
- H3 `placeOf` a session not in summaries → `null`; a session with `projectPath:''` → `{kind:'session'}`.
- H4 `placeOf({kind:'settings'})` → `{kind:'screen', route:{kind:'settings'}}`; `{kind:'xyz'}` → screen home.
- H5 `record` of the same key twice → identical object returned.
- H6 record A, B, C; `step(-1)` → index 1; record D → entries A, B, D (forward dropped).
- H7 record 55 distinct places → 50 entries, first is place 6, index 49.
- H8 entries A, B(gone), C at index 2: `step(-1, exists)` → index 0; with A gone too → `null`; `canStep` false.
- H9 `menuEntries(h, -1, all)` with 20 entries at index 19 → `[18, 17, ..., 4]` (15 items).
- H10 `placeLabel`: chat path → `Chats`; space → `Space.name`; unknown space → last segment; brain → `Agents`; account → its `label`; session
  without summary → `Session`.
- H11 `placeExists`: space path not in `spaces` with `spacesLoaded` true → false, with `spacesLoaded` false → true; deleted profile → false.
- H12 `routeOfPlace({kind:'space', path:'/a'})` → `{kind:'space', path:'/a'}`.

158a, `tests/navKeys.test.ts`:
- K1 mac `{key:'[', metaKey}` → back; `{key:']', metaKey}` → forward, with `inText` true and false.
- K2 mac `{key:'ArrowLeft', metaKey}` → back when `inText` false, `null` when true.
- K3 windows `{key:'ArrowLeft', altKey}` → back with `inText` true; `{key:'[', ctrlKey}` → back; `{key:'ArrowLeft', ctrlKey}` → null.
- K4 mac `{key:'[', metaKey, shiftKey}` → null and `matchTabShortcut` of it → prev-tab (no clash).
- K5 mac `{key:'ArrowLeft', metaKey, altKey}` → null (focus-pane keeps it).
- K6 `isTextTarget`: textarea true, `input type=text` true, `input type=checkbox` false, `div contenteditable` true, button false.
- K7 `dialogOpen` with a `.ov-overlay` in the document → true; with a `.sheet-backdrop` → true; empty body → false.

158a, `tests/navButtonsView.test.ts` (jsdom, providers with fixtures, `select` spied):
- V1 first render: both buttons disabled, titles `Back (⌘[)` and `Forward (⌘])` (windows flag: `Back (Alt+Left)`).
- V2 route home → space /a → space /b: Back enabled; click → `select` called with `{kind:'space', path:'/a'}`; Forward enabled after it.
- V3 route space /a → session s2 (tab in /a): Back still disabled.
- V4 `keydown` `{key:'[', metaKey}` on window with history → `select` called, `defaultPrevented` true; with a `.ov-overlay` element in the body →
  no `select`, `defaultPrevented` false.
- V5 `keydown` `{key:'ArrowLeft', metaKey}` with target a textarea → no `select`.
- V6 `contextmenu` on Back → `role="menu"` with rows labelled `b`, `a`, nearest first; click on `a` → `select({kind:'space', path:'/a'})`; menu gone.
- V7 fake timers: `pointerdown` on Back, advance 500 ms → menu open; the following `click` does not call `select`; `pointerdown`, advance 300 ms,
  `pointerup`, `click` → `select` called, no menu.
- V8 a space removed from `spaces` between steps: Back skips it to the one before.
- `tests/uiIcon.test.ts`: `forward` renders an svg path.

158b:
- G1 `tests/platformNavGestures.test.ts`: `navDirectionOf('swipe', <fingers-right value from SDK-FACTS>)` → back, the opposite → forward, `up` →
  null; `navDirectionOf('app-command', 'browser-backward')` → back, `'browser-refresh'` → null.
- G2 same file: `installNavGestures` on a fake window emitter: emitting `swipe` with the back value calls `send({direction:'back'})` once.
- G3 `tests/navPointer.test.ts`: `navButtonOf(3)` → back, `navButtonOf(4)` → forward, `navButtonOf(0)` → null.
- G4 `tests/navButtonsView.test.ts`: an `api.on('window:navigate')` payload `{direction:'back'}` with history → `select` called; with `.ov-overlay`
  present → not.

**Mutation (158a):** in `record`, do not drop the entries after `h.index` before appending. H6 must fail (entries A, B, C, D).
**Mutation (158b):** in `navDirectionOf`, swap the two swipe values. G1 must fail.

## Smoke

Test copy only: `scripts/smoke.sh` with a scratch `CLAUNES_HOME` and `--user-data-dir`, the fake SDK, a `Test-Nav` profile, set on the launch
command itself. Restart with `SMOKE_RESTART=<pid>`.

1. `H=$(mktemp -d); mkdir -p $H/work/alpha $H/work/beta`; launch with `CLAUNES_HOME=$H/home scripts/smoke.sh`. Create profile `Test-Nav`, start a
   fake session in `$H/work/alpha` and one in `$H/work/beta` (New session, Start, one message).
2. Click `alpha` in the sidebar, then `beta`, then Settings. Over CDP read `.nav-buttons button[aria-label="Back"]`: not disabled; Forward
   disabled.
3. CDP `Input.dispatchKeyEvent` `[` with meta (modifiers 4): the detail shows `beta`'s workspace. Again: `alpha`. Forward button: `beta`.
4. Focus the composer; dispatch `ArrowLeft` with meta: the space does not change.
5. Open `⌘K` (the quick switcher), dispatch `[` with meta: the switcher stays open and the space does not change.
6. Right-click Back over CDP: a `role="menu"` lists `alpha` (and `Home` if it was a step). Escape closes it.
7. 158b only: the probe itself runs on waldo's hardware (M1); in the smoke, dispatch `window:navigate` is not possible from CDP, so G4 covers it.

## Manual steps for waldo

- **M1 (158b step 1, Mac):** run `npx electron scripts/probe-nav-input.mjs --user-data-dir="$(mktemp -d)"`, press the mouse side buttons, swipe
  left and right with two and with three fingers; paste the output to the coder session (or into SDK-FACTS as the probe prints it).
- **M2 (Windows, Gunter):** the same probe with a mouse with side buttons; plus in a 158a test copy: `Alt+Left` goes back and the menu bar does not
  stay visible.
- **M3 (after 158a lands, real keys):** in a test copy, press `⌘[`, `⌘]`, and `⌘←` with the focus outside a text field.

## User guide and changelog

- `docs/user/shortcuts.md`, 158a: a new table under "Sessions and navigation" or right after it, headed `Back and forward:`, rows
  `| ⌘[ , ⌘] | Back and forward to the previous space or screen |`, `| ⌘←, ⌘→ | The same, when you are not typing in a text field |`, and in the
  Windows sentence of "What it is": `Back and forward are Alt+Left and Alt+Right on Windows (and Ctrl+[ and Ctrl+]).` 158b adds a row
  `| Mouse side buttons, trackpad swipe | Back and forward |` (with the trackpad setting from the probe when it needs one).
- `docs/user/spaces.md`, 158a, under "How to use it": `The arrows at the top-left of the window go back and forward between the spaces and screens
  you opened, as in a browser. Switching tabs inside a space is not a step. Hold an arrow or right-click it for a list of the last places.`
- `CHANGELOG.md` `## Unreleased`, 158a: `- New: Back and Forward buttons at the top of the window take you to the space or screen you were on before,
  as in a browser: ⌘[ and ⌘] (Alt+Left and Alt+Right on Windows), ⌘← and ⌘→ outside a text field. Hold or right-click a button for the list.`
  158b changes that line (or adds to it when 158a already shipped) so it reads (P12): `... ⌘← and ⌘→ outside a text field, your mouse's side
  buttons or a trackpad swipe. Hold or right-click a button for the list.`

## Files

158a owns: `src/renderer/src/navigation/{history.ts,navKeys.ts,useNavHistory.ts,NavButtons.tsx,HistoryMenu.tsx,nav.css}`,
`tests/{navHistory,navKeys,navButtonsView}.test.ts`. One-concern edits:
- `src/renderer/src/shell/Layout.tsx`: the `nav?` prop, rendered inside the detail column's `drag-strip`.
- `src/renderer/src/App.tsx`: `nav={<NavButtons />}` on `<Layout>` and its import.
- `src/renderer/src/icons/UiIcon.tsx`: `'forward'` in `UiIconName` and its path; `tests/uiIcon.test.ts` one case.
- `docs/user/shortcuts.md`, `docs/user/spaces.md`, `CHANGELOG.md` as above.

158b owns: `scripts/probe-nav-input.mjs`, `src/main/platform/navGestures.ts`, `src/renderer/src/navigation/navPointer.ts`,
`tests/{platformNavGestures,navPointer}.test.ts`. One-concern edits:
- `src/main/index.ts`: one `installNavGestures(window, (p) => emitEvent(...,'window:navigate', p))` call in `createWindow`.
- `src/shared/contracts.ts`: `'window:navigate'` in `ClaunesEvents` (add-only).
- `src/renderer/src/navigation/NavButtons.tsx`: the `window:navigate` subscription and the `mouseup` listener; `tests/navButtonsView.test.ts` G4.
- `docs/SDK-FACTS.md` (the probe's facts), `docs/user/shortcuts.md`, `CHANGELOG.md`.

Slice 157 edits `docs/user/shortcuts.md` and `CHANGELOG.md` (157a, 157b) and `src/main/index.ts` (157b): the queue's overlap check keeps them apart.

## Done when

README rules, the `STATUS.md` rows 158a and 158b, the review by `claunes-reviewer` (LAND), then land. 158b also: M1 (and M2 for Windows) results
in `docs/SDK-FACTS.md` before its code.
Exception (decision 2179): 158b lands in two halves. The Windows half (side buttons 3 and 4) needs only M2, which is recorded, so it is coded
before M1. The Mac half (trackpad swipe) waits for M1 and still owes the G1 mutation; until it lands, the Windows half's mutations "swap 3 and 4"
and "drop `blocked ||`" stand in for the spec's mutation, and the guide row "Mouse back and forward side buttons (Windows)" is allowed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
