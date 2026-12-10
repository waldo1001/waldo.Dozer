---
slice: 157
title: Spaces quick pick
parts: 157a, 157b
depends:
notWith:
owns.157a: src/renderer/src/spaces/quickPick.ts, src/renderer/src/spaces/SpacesQuickPick.tsx, tests/spacesQuickPick.test.ts, tests/spacesQuickPickView.test.ts, tests/newSessionStartFocus.test.ts, tests/spacesFilterShortcut.test.ts
edits.157a: src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/spaces/model.ts, src/renderer/src/spaces/spaces.css, src/renderer/src/overview/shortcuts.ts, src/renderer/src/overview/OverviewProvider.tsx, src/renderer/src/overview/NewSessionDialog.tsx, tests/spacesModel.test.ts, tests/overviewShortcuts.test.ts, docs/user/spaces.md, docs/user/shortcuts.md, CHANGELOG.md
owns.157b: src/main/platform/reloadKey.ts, tests/platformReloadKey.test.ts
edits.157b: src/main/index.ts, docs/SDK-FACTS.md, docs/user/shortcuts.md, CHANGELOG.md
---

# Slice 157: Spaces quick pick

`queued`, released by waldo 2026-12-10 (P1-P20 = decisions 1793-1812). Depends on: nothing open (slices 51, 61, 102, 145 on the Spaces section are done). Decisions: 76, 88, 103, 121, 577, 1516, 1613
stand; P1-P20 below add to them. Owns: see the frontmatter. Two parts: 157a (renderer) then 157b (main, Windows only).

## Goal

waldo finds a space and starts a session in it from the keyboard, the way VS Code opens a workspace: Ctrl+R, type a few letters, Down, Enter
(the New Session dialog opens with Start focused), Enter (the session starts). The `Filter spaces` field gets a dropdown of fuzzy matches; Enter
without picking a row filters the tree, as before, but now only on Enter.

Out of scope: hidden spaces in the dropdown (P2); matching on the path (decision 1516 stands: name only); other dialogs' keyboard handling; a
shortcut on Cmd+R (Cmd+R stays Reload on macOS); any IPC or contract change.

## Verified against the code (2026-12-10, f34bc38)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The filter field is a controlled `<input type="search">` whose `onChange` sets `query`, and `query` filters the tree on every keystroke | `src/renderer/src/spaces/SpacesSection.tsx:207,327` | 157a splits it: `text` (the field) and `applied` (what the tree uses). |
| The tree reads `query` in `splitFavorites`, `foldFavorites`, `visibleSpaces`, `headToggle` and the "No space matches." note | `SpacesSection.tsx:221,228,230,284,337` | Each of these gets `applied` instead of `query`. |
| `filterSpaces` is a case-insensitive name `includes`; used by `splitFavorites` and `visibleSpaces` | `src/renderer/src/spaces/model.ts:8-12`, `favorites.ts:10`, `model.ts:24` | P11: becomes a fuzzy match (`fuzzyScore > 0`); tree order unchanged. |
| `fuzzyScore(query, target)` returns 0 for no match; `rankByQuery` keeps ties in input order and an empty query keeps everything | `src/renderer/src/overview/fuzzy.ts:7-29,37-40` | Reused as is; no change to `fuzzy.ts`. |
| Hidden spaces: `splitSpaces(spaces).visible` | `model.ts:14-16` | The dropdown lists `visible` only (P2). |
| A space's `+` button calls `openNewSession(preselect ?? undefined, space.path)` with `preselect = preselectProfileOf(space)` | `SpacesSection.tsx:68,93`, `model.ts:69-71` | A picked row makes the same call (P1). |
| `openNewSession` refreshes and sets `dialog = { kind: 'new', ... }` | `src/renderer/src/overview/OverviewProvider.tsx:189-196` | Ctrl+R is ignored while `dialog !== null` (P20). |
| Cmd+K's `QuickSwitcher` already has the keyboard pattern: ArrowDown/ArrowUp with `preventDefault`, Enter on `results[index]`, `onMouseEnter` sets active | `src/renderer/src/overview/QuickSwitcher.tsx:64-85` | Copy the pattern; the CSS classes `.sw-row`/`.sw-row.active` are not reused (they live in `overview.css`). |
| New Session dialog is a `<form>`; Start is `type="submit"`, `disabled={!ready}`; nothing gets focus on open | `src/renderer/src/overview/NewSessionDialog.tsx:94-105,174-176`; no `autoFocus`/`focus()` in the file (`grep -n "autoFocus\|focus()"`) | 157a focuses Start (P4). A disabled button cannot take focus, so focus follows `ready`. |
| Global shortcuts: one `keydown` listener on `window` calls `matchShortcut`; on a hit `preventDefault()` | `OverviewProvider.tsx:226-260` | New action `spaces-filter`. |
| `matchShortcut` returns `null` when the primary key is not held (macOS primary = Cmd) | `src/renderer/src/overview/shortcuts.ts:15-33` | The Ctrl+R test runs before the primary check, on raw `ctrlKey`, both platforms. `tests/overviewShortcuts.test.ts:23` (`ctrl+1` is null) stays true. |
| Terminal keys: on macOS the xterm handler never touches the event; on Windows it `stopPropagation`s Ctrl keys that go to the shell (`terminalKeyGoesToShell` returns true for Ctrl+R) | `src/renderer/src/terminal/TerminalView.tsx:41-55,66,76` | On macOS the window listener sees Ctrl+R in a terminal, so it must skip a target inside `.xterm` (P13). |
| The Spaces section is always mounted (sidebar slot `tree`), the input only while the section is unfolded | `src/renderer/src/overview/Slots.tsx:35-42`, `shell/Sidebar.tsx:59`, `SpacesSection.tsx:325-327` | Ctrl+R unfolds the section (`toggleSection('spaces')`) before focusing. |
| `collapsedSections` / `toggleSection(id)` come from `useShell()` | `src/renderer/src/shell/ShellProvider.tsx:39-40` | Used by the focus handler. |
| The app sets no application menu; Electron's default menu holds CmdOrCtrl+R (Reload) and Shift+CmdOrCtrl+R (Force Reload) | `docs/SDK-FACTS.md:496-499`; `grep -rn "setApplicationMenu" src/main` finds nothing | macOS Ctrl+R is free; Windows Ctrl+R is eaten by the menu until 157b. |
| `before-input-event`: `preventDefault` stops the page keydown AND menu shortcuts; "To only prevent the menu shortcuts, use `setIgnoreMenuShortcuts`"; `Input` has `type, key, shift, control, alt, meta` | `node_modules/electron/electron.d.ts:17062-17072,19539,23190-23222` (Electron 45.2.3) | 157b toggles `setIgnoreMenuShortcuts` per key, so the page (and a terminal) still gets Ctrl+R. |
| Dispatched CDP key events bypass the native menu | `docs/SDK-FACTS.md:501-502` | A real Ctrl+R press on Windows is a manual step (M2). |
| The main window is created in `createWindow` and passed to `guardWebContents(window)` | `src/main/index.ts:90-92` | 157b adds one call `installReloadKey(window)` after it. |
| Starting a session clears `hidden_at` of its folder | `src/main/db/repositories.ts:288` | Not used (hidden spaces are not offered), noted for the reviewer. |

## Behaviour

### 157a: the field and the dropdown (`SpacesSection.tsx`, `SpacesQuickPick.tsx`, `quickPick.ts`)

1. **State.** `SpacesSection` holds `text` (the field's value), `applied` (the tree's filter, was `query`), `open: boolean` (dropdown shown) and
   `active: number | null` (highlighted row, `null` = none). Every tree computation that read `query` reads `applied`.
2. **Typing** (`onChange`): `text = value`; `active = null` (P8). If `value.trim() === ''`: `applied = ''`, `open = false` (P15). Otherwise
   `open = true`. The tree does not change while typing (P3).
3. **Rows** (`quickPickRows` in `quickPick.ts`): the visible (non-hidden) spaces, first ordered favorites first, then by `name` with
   `localeCompare`, then `path`; then `rankByQuery(text, ordered, (s) => [s.name])`. Empty `text` keeps the base order. All rows, no cap (P10).
4. **Dropdown** (`SpacesQuickPick.tsx`): rendered directly under the field while `open`, `role="listbox"`, `aria-label="Matching spaces"`,
   class `sp-pick`; it scrolls (`max-height: 60vh; overflow-y: auto`) and floats over the tree (`position: absolute`, `z-index` above the tree).
   Each row: `<button type="button" role="option" class="sp-pick-row[ active]" aria-selected>` with a `★` (`class="sp-pick-star"`, `aria-hidden`)
   when `space.favorite === true`, then the name (`class="sp-pick-name"`). Nothing else (P12). No rows: one `<p class="sp-pick-empty">No space matches.</p>` (P17).
   The active row is scrolled into view (`scrollIntoView({ block: 'nearest' })`) when `active` changes.
5. **Keys in the field** (`onKeyDown`, `nextPickState` in `quickPick.ts` decides; the component applies):
   - `ArrowDown`: `preventDefault`. Closed and `rows.length > 0`: `open = true`, `active = 0` (also with an empty field, P14). Open: `active = null ? 0 : min(active + 1, rows.length - 1)`.
   - `ArrowUp`: `preventDefault`. Open and `active !== null`: `active = max(active - 1, 0)`. Otherwise nothing.
   - `Enter`: `preventDefault`. Open and `active !== null` and `rows[active]`: **pick** (rule 6). Otherwise: `applied = text`, `open = false`, `active = null` (P5).
   - `Escape`: open: `open = false`, `active = null`, nothing else changes (P6). Closed: `text = ''`, `applied = ''`, `input.blur()` (P16).
6. **Pick** (Enter on the active row, or a click on any row, P7): `openNewSession(preselectProfileOf(space) ?? undefined, space.path)`, then
   `text = ''`, `open = false`, `active = null`; `applied` is left as it was (P9). Hovering a row sets `active` to it. Row buttons use
   `onMouseDown={e => e.preventDefault()}` so the field keeps focus until the pick.
7. **Closing on the outside.** The field's `onBlur` closes the dropdown (`open = false`, `active = null`) without changing `text` or `applied`.
8. **Tree filter rule** (P11): `filterSpaces(spaces, query)` in `model.ts` keeps a space when `query.trim() === ''` or
   `fuzzyScore(query.trim(), space.name) > 0`. The tree's order does not change. Decision 1613 now reads on `applied`: the favorites fold is
   ignored while `applied` is not empty.

### 157a: Ctrl+R (`shortcuts.ts`, `OverviewProvider.tsx`, `SpacesSection.tsx`)

9. `matchShortcut`: before the primary-key check, `event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'r'`
   returns `{ type: 'spaces-filter' }`, on macOS and Windows (P18). Cmd+R is not matched (stays Reload).
10. `OverviewProvider` `onKey`: for `spaces-filter`, return **without** `preventDefault` when `dialog !== null` (P20) or when
    `(event.target as Element | null)?.closest?.('.xterm')` is not null (P13: the shell's reverse search). Otherwise `preventDefault()` and
    `window.dispatchEvent(new CustomEvent(SPACES_FILTER_FOCUS_EVENT))`.
11. `SpacesSection` listens for `SPACES_FILTER_FOCUS_EVENT`: if `collapsedSections.has('spaces')`, `toggleSection('spaces')`; then, after the
    render (`requestAnimationFrame` or an effect on a counter), focus the field and `select()` its text. The dropdown does not open on focus (P14).

### 157a: New Session dialog (`NewSessionDialog.tsx`, P4)

12. A `ref` on the Start button. An effect on `[ready, browsing]` focuses Start once per dialog the first time `ready && !browsing` is true,
    unless the focus is already on an element inside the form (the user moved it). Every way of opening the dialog gets this (Cmd+N, `+`
    buttons, the dropdown). Enter on the focused Start submits through the existing `onSubmit`; Tab and Shift+Tab move through the fields in
    DOM order; Escape still closes (`NewSessionDialog.tsx:98-100`).

### 157b: Ctrl+R on Windows (`src/main/platform/reloadKey.ts`, `src/main/index.ts`)

13. `ignoresMenuFor(input, platform)` is true only when `platform === 'win32'`, `input.type === 'keyDown'`, `input.key.toLowerCase() === 'r'`,
    `input.control`, and not `input.shift`, `input.alt`, `input.meta` (P19: Ctrl+Shift+R stays Force Reload).
14. `installReloadKey(window)` adds `window.webContents.on('before-input-event', (_e, input) => window.webContents.setIgnoreMenuShortcuts(ignoresMenuFor(input, process.platform)))`.
    It never calls `preventDefault`, so the page, and a terminal, still get the key. Called once in `createWindow` right after `guardWebContents(window)`.
15. Record in `docs/SDK-FACTS.md` (new section "Observed in slice 157b"): the result of M2 (a real Ctrl+R on a Windows test copy focuses the
    filter and does not reload; Ctrl+Shift+R reloads).

## Interfaces

```ts
// src/renderer/src/spaces/quickPick.ts (157a)
import type { Space } from '../../../shared/contracts'
export const SPACES_FILTER_FOCUS_EVENT = 'claunes:spaces-filter-focus'
export interface PickState { text: string; applied: string; open: boolean; active: number | null }
export type PickKey = 'ArrowDown' | 'ArrowUp' | 'Enter' | 'Escape'
export type PickResult =
  | { kind: 'state'; state: PickState }          // new state, nothing else
  | { kind: 'pick'; space: Space; state: PickState } // open the New Session dialog for `space`
  | { kind: 'blur'; state: PickState }           // second Escape: clear and leave the field
export function quickPickRows(spaces: readonly Space[], text: string): Space[]
export function onPickText(state: PickState, value: string): PickState
export function nextPickState(state: PickState, key: PickKey, rows: readonly Space[]): PickResult

// src/renderer/src/spaces/SpacesQuickPick.tsx (157a)
export interface SpacesQuickPickProps { rows: readonly Space[]; active: number | null; onHover(index: number): void; onPick(space: Space): void }
export function SpacesQuickPick(props: SpacesQuickPickProps): React.JSX.Element

// src/renderer/src/overview/shortcuts.ts (157a): ShortcutAction gains `| { type: 'spaces-filter' }`

// src/main/platform/reloadKey.ts (157b)
import type { BrowserWindow, Input } from 'electron'
export function ignoresMenuFor(input: Pick<Input, 'type' | 'key' | 'control' | 'shift' | 'alt' | 'meta'>, platform: NodeJS.Platform): boolean
export function installReloadKey(window: BrowserWindow): void
```

## Decisions

Standing: 76 (Start opens an empty chat), 88 (default profile per space), 121 (Cmd+R loses drafts), 1516 (filter matches the name only),
1613 (fold ignored while filtering; now on `applied`). Asked of waldo on 2026-12-10, released as decisions 1793-1812 (P<n> = 1792 + n):

- **P1** Enter on a highlighted row opens the New Session dialog for that space (the `+` button's call), Start focused; a second Enter starts.
- **P2** The dropdown lists visible spaces only; hidden spaces stay out (waldo first chose to include them, then reversed).
- **P3** The tree is filtered only on Enter, not while typing.
- **P4** Start gets the focus every time the New Session dialog opens, from any entry point.
- **P5** Enter without a highlighted row closes the dropdown and filters the tree by the text.
- **P6** Escape with the dropdown open closes it and changes nothing else.
- **P7** A click on a row is the same as Enter on it; hover moves the highlight.
- **P8** Typing clears the highlight, so a following Enter filters instead of opening.
- **P9** After a pick the field is cleared; the tree keeps the filter last applied.
- **P10** The dropdown shows every match and scrolls.
- **P11** Fuzzy matching like Cmd+K (`fuzzyScore` on the name), best first in the dropdown; the tree uses the same rule on Enter, in its own order.
- **P12** A row shows the name only, with a star for a favorite.
- **P13** Ctrl+R inside a terminal stays the shell's.
- **P14** The dropdown opens on typing, or on Down in an empty field (all visible spaces); not on focus.
- **P15** Clearing the field (× or deleting the text) unfilters the tree at once and closes the dropdown.
- **P16** Escape with the dropdown closed clears the field and the tree filter and leaves the field.
- **P17** No match: "No space matches." in the dropdown.
- **P18** The shortcut is Ctrl+R on macOS and Windows (not Cmd+R).
- **P19** On Windows, plain Reload gives way to Ctrl+R; Ctrl+Shift+R still reloads. Two parts: 157a renderer, 157b Windows main.
- **P20** Ctrl+R does nothing while a dialog is open.
- Changelog and guide lines as below (waldo: "as written").

## Tests (Red first)

157a:

- `tests/spacesQuickPick.test.ts`: spaces `[b, a(favorite), dynex, hidden-dyn(hidden)]`; `quickPickRows(list, '')` → names `['a', 'b', 'dynex']` (favorite first, hidden gone).
- `tests/spacesQuickPick.test.ts`: `quickPickRows(list, 'dnx')` → `['dynex']`; `quickPickRows(list, 'zzz')` → `[]`.
- `tests/spacesQuickPick.test.ts`: `onPickText({text:'',applied:'x',open:false,active:2}, 'dy')` → `{text:'dy',applied:'x',open:true,active:null}`; `onPickText(s, '  ')` → `applied:''`, `open:false`.
- `tests/spacesQuickPick.test.ts`: `nextPickState` ArrowDown from closed with 3 rows → `open:true, active:0`; ArrowDown at last row stays last; ArrowUp at 0 stays 0; ArrowDown closed with 0 rows → unchanged state.
- `tests/spacesQuickPick.test.ts`: Enter with `active:1` → `{kind:'pick', space: rows[1]}` and state `text:''`, `open:false`, `active:null`, `applied` unchanged.
- `tests/spacesQuickPick.test.ts`: Enter with `active:null`, `text:'dy'` → `kind:'state'`, `applied:'dy'`, `open:false`.
- `tests/spacesQuickPick.test.ts`: Escape open → `open:false`, `text` and `applied` unchanged; Escape closed → `{kind:'blur'}` with `text:''`, `applied:''`.
- `tests/spacesQuickPickView.test.ts`: `renderToStaticMarkup(SpacesQuickPick({rows:[fav a, b], active:1}))` contains `role="listbox"`, two `role="option"`, `sp-pick-row active` on the second, one `sp-pick-star`; with `rows:[]` contains `No space matches.`.
- `tests/spacesQuickPickView.test.ts` (source check, as `spacesFavoritesView.test.ts` does): `SpacesSection.tsx` passes `applied` (not `text`) to `splitFavorites`, `visibleSpaces` and `foldFavorites`, and the pick calls `openNewSession(preselectProfileOf(`.
- `tests/spacesModel.test.ts` (edit): `filterSpaces([waldo.Jarvis, other], 'wjv')` → `['waldo.Jarvis']`; existing cases still pass.
- `tests/spacesFilterShortcut.test.ts`: `matchShortcut({key:'r',ctrlKey:true,...}, false)` and `(..., true)` → `{type:'spaces-filter'}`; with `metaKey:true` (Cmd+R, mac) → `null`; with `shiftKey:true` → `null`.
- `tests/spacesFilterShortcut.test.ts` (source check): `OverviewProvider.tsx` handles `spaces-filter` by checking `dialog` and `closest?.('.xterm')` before `preventDefault`, and dispatches `SPACES_FILTER_FOCUS_EVENT`.
- `tests/newSessionStartFocus.test.ts` (source check): `NewSessionDialog.tsx` has a ref on the `type="submit"` button and an effect that calls `.focus()` on it guarded by `ready` and `!browsing`.

**Mutation (157a):** in `nextPickState`, make Enter pick `rows[0]` when `active === null` (VS Code style). `tests/spacesQuickPick.test.ts`
"Enter with `active:null` filters" must fail.

157b:

- `tests/platformReloadKey.test.ts`: `ignoresMenuFor({type:'keyDown',key:'r',control:true,shift:false,alt:false,meta:false}, 'win32')` → true; `'R'` → true.
- `tests/platformReloadKey.test.ts`: same input on `'darwin'` → false; `shift:true` → false; `type:'keyUp'` → false; `key:'t'` → false.
- `tests/platformReloadKey.test.ts`: `installReloadKey(fakeWindow)` registers one `before-input-event` listener; firing it with Ctrl+R calls `setIgnoreMenuShortcuts(true)` on win32 platform stub and `false` for Ctrl+T; the event's `preventDefault` is never called.

**Mutation (157b):** drop the `!input.shift` check. The `shift:true → false` test must fail.

## Smoke

157a, on a test copy with the fake SDK:

```
H=$(mktemp -d)
CLAUNES_HOME="$H" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9391   # TEST COPY banner; "app left running, pid <PID>"; scratch --user-data-dir is the script's own
E() { node scripts/eval-window.mjs 9391 "$1"; }
```

Create `Test-A` (fake account) and start sessions in three scratch folders `$H/work/alpha`, `$H/work/dynex`, `$H/work/beta`; end them all so
Show fewer hides them. Then through the eval helper (`E "..."`):

1. Dispatch a `keydown` Ctrl+R on `document.body`: `document.activeElement.className` is `sp-filter`.
2. Set the field to `dnx` (native setter + `input` event, as in slice 145's smoke): `.sp-pick-row` texts are `["dynex"]`; the tree's `.sp-title`s unchanged.
3. `keydown` ArrowDown, then Enter on the field: the New Session dialog is open, its folder input holds `$H/work/dynex`, `document.activeElement.textContent` is `Start`.
4. `keydown` Enter on the active element: a session in `dynex` starts (the dialog closes, the session view shows).
5. Type `al`, Enter without arrows: `.sp-pick` is gone and the tree shows `alpha` only. Escape, Escape: the field is empty and the tree is back.
6. Ctrl+R with the New Session dialog open (Cmd+N): the focus stays in the dialog.

Stop only the printed pid. 157b has no Mac smoke beyond `npm test`; see M2.

## Manual steps for waldo

- **M1** (Mac, after 157a lands, on the release build): a real Ctrl+R from the composer focuses the filter; Ctrl+R in a Terminal tab starts zsh's reverse search; Cmd+R still reloads.
- **M2** (Windows test copy, waldo or Gunter, after 157b lands; not blocking the land): a real Ctrl+R focuses the filter and does not reload; Ctrl+R in a Terminal tab reaches the shell; Ctrl+Shift+R reloads. The result goes in `docs/SDK-FACTS.md` (rule 15).

## User guide and changelog

157a:

- `docs/user/spaces.md`: replace "The filter field at the top searches all folders by name." (line 21) with "Press **Ctrl+R** or click the filter field at the top and type a few letters of a folder name: a list of matching spaces opens. Pick one with the arrow keys and press Enter (or click it) to open **New session** for that space; press Enter again to start. Enter without picking filters the Spaces list instead; Escape closes the list, a second Escape clears the filter." Line 42: "still finds any folder by name" becomes "finds any space that is not hidden".
- `docs/user/shortcuts.md`, Sessions and navigation table, after `⌘K`: `| Ctrl+R | Find a space and start a session in it (Ctrl+R on Mac too) |`. Under the New session row, a sentence after the table: "In the **New session** dialog, Enter starts the session."
- `CHANGELOG.md` under `## Unreleased`: `- New: press Ctrl+R (on Mac and Windows) to find a space by a few letters of its name, pick it with the arrow keys and press Enter to start a session there. Enter without picking filters the Spaces list. In the New session dialog, Enter now starts the session.`

157b:

- `docs/user/shortcuts.md`: one sentence under the table: "On Windows, Ctrl+R no longer reloads the window; Ctrl+Shift+R still does."
- `CHANGELOG.md` under `## Unreleased`: `- On Windows, Ctrl+R no longer reloads the window; Ctrl+Shift+R still does.`

## Files

157a owns `src/renderer/src/spaces/{quickPick.ts,SpacesQuickPick.tsx}` and `tests/{spacesQuickPick,spacesQuickPickView,newSessionStartFocus,spacesFilterShortcut}.test.ts`. Edits, one concern each:
`SpacesSection.tsx` (field state, dropdown, focus listener), `model.ts` (`filterSpaces` fuzzy), `spaces.css` (append `.sp-pick*` rules; the
field's wrapper gets `position: relative`), `shortcuts.ts` (one action), `OverviewProvider.tsx` (one `case`), `NewSessionDialog.tsx` (Start ref and
effect), `tests/{spacesModel,overviewShortcuts}.test.ts`, the two guide pages and the changelog.

157b owns `src/main/platform/reloadKey.ts`, `tests/platformReloadKey.test.ts`. Edits `src/main/index.ts` (one import, one call), `docs/SDK-FACTS.md`, `docs/user/shortcuts.md`, `CHANGELOG.md`.

Slice 156b also edits `docs/user/shortcuts.md` and `CHANGELOG.md`; the queue keeps them apart by the overlap check.

## Done when

README rules, the `STATUS.md` rows, `npm test`, `npm run typecheck`, the smoke above, the review by `claunes-reviewer` with LAND, then land. 157b after 157a.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (`setIgnoreMenuShortcuts` is documented in Electron's typings; its live effect on Windows is M2, recorded in SDK-FACTS.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
