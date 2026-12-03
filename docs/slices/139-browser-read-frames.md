---
slice: 139
title: Browser reads inside frames
parts: 139
depends: 138
owns.139: src/main/browser/readPage.ts, src/main/browser/signIn.ts, src/main/browser/toolset/readPage.ts, src/main/browser/toolset/load.ts, tests/browserReadPage.test.ts, tests/browserSignIn.test.ts, tests/browserToolReadPage.test.ts
edits.139: docs/slices/STATUS.md, README.md
---

# Slice 139: Browser reads inside frames

`queued`, released by waldo 2026-12-03. Depends on: 138 (the toolset, the fixture, probe checks F-1 and F-2). Decisions: P1, P3, P5, P9, P11, P12 of `138-browser-toolset-foundation.md`
(decisions 1591-1611). One part. Runs in parallel with 140, 141 and 142: it touches none of their files. Issue #20, root causes RC1, RC6 and RC7.

## Goal

`read_page` sees an app that draws inside a frame of the same site (Business Central does): the frame's text, its buttons, fields and checkboxes with page
coordinates and state, open dialogs first, and every grid as one numbered line. Every element gets a number that slice 141 can click. A page that wants a
sign-in says so, in `read_page` and after every load.

Out of scope, by name: clicking, typing or scrolling by number (141); `wait_for` (140); `read_table` (142); the content of a frame of another site (it is listed as
a box, P13); the server instructions (143).

## Verified against the code (2026-12-03, dd2ae2c, and slice 138's spec)

| Fact | Where | Consequence |
|---|---|---|
| `READ_PAGE_SCRIPT` reads `document.body.innerText` and `document.querySelectorAll(...)` of the top document only, 200 elements, 20,000 characters | `src/main/browser/tools.ts:45-60`; after 138 in `src/main/browser/toolset/readPage.ts` | Replaced by B1. Reproduced on the fixture on 2026-12-03 in the installed 0.20.1: only `button "Shell button"` came back. |
| The handler evaluates it once with `returnByValue` and formats `Size`, `URL`, `Title`, `Text`, `Elements` | `tools.ts:125-131` | Replaced by B3. |
| `off` is true when the centre is outside the window | `tools.ts:57` | Wrong for an element scrolled out of a container; B1.6. |
| A load answers `Opened <url>\nTitle: <title>`; nothing looks at the page | `tools.ts:67-71`; after 138 `toolset/load.ts` `loadOutcome`, `signIn: false` | B4 fills `signIn`. |
| `loadOutcome`, `BrowserTool`, the registry C1, the label C2 and page coordinates C3 | `docs/slices/138-browser-toolset-foundation.md`, Interfaces and Contracts | This slice implements C1 and C2 and follows C3. |
| A top-level evaluate reads a same-site frame; a frame of another site gives no document | SDK-FACTS "Built-in browser (slice 138)", F-1, F-2 | Step 0: read both bullets. If F-1 failed this slice is blocked. B1.2 handles `null` and a throw alike. |
| `tests/browserToolReadPage.test.ts` holds the `read_page (T19)` tests moved by 138 | 138 B6 | Edited here: the old format assertions are replaced by T7 to T9. |

## Behaviour

### B1. The script (`src/main/browser/readPage.ts`, `READ_PAGE_SCRIPT`)

One self-contained expression (an IIFE, no dependencies, no `const` at top level), evaluated in the top context with `returnByValue`. It returns `ReadValue`
(Interfaces) and stores the registry of contract C1.

1. **Walk.** Start at the top document as frame 0. In a document, in this order: its dialogs, its grids, its elements, then its frames (`iframe, frame`) in
   document order, each read in full before the next (depth first). Stop descending below depth 5; stop numbering frames after 20.
2. **Frames.** Every `iframe`/`frame` element with a box (`clientWidth > 0 || clientHeight > 0`, or not: it is listed either way) gets the next frame number `n`
   (from 1) and is pushed to `frames`. Its document is `contentDocument` inside a `try`; `null` or a throw means not readable. Reported: `{ n, src, readable, x, y,
   w, h }` with `x, y` the page coordinates (C3) of its content box's top left, rounded, `w, h` its `clientWidth`, `clientHeight`; `src` is, when readable, the
   inner `location.href`, else the origin of `new URL(el.src, doc.baseURI)`, else `about:blank`; cut at 120 characters.
3. **Text.** Per readable document `{ frame, text }` with `text = body ? body.innerText : ''`. The total over all documents, in walk order, is cut at 20,000
   characters (`cut: true` when anything was dropped; a document that got no characters is left out).
4. **Elements.** `querySelectorAll` of today's selector plus `summary, [role="checkbox"], [role="radio"], [role="switch"], [role="menuitem"],
   [role="menuitemcheckbox"], [role="menuitemradio"], [role="tab"], [role="option"], [role="combobox"], [role="textbox"], [role="searchbox"], [role="treeitem"]`.
   Skipped: a rect without width or height; `getComputedStyle(el).visibility === 'hidden'`. `total` counts every kept element; only the first 300 get a number
   (from 1, in walk order), go into `elements` and `labels`, and are reported.
   - `role`: the `role` attribute; else for an `input` of type `checkbox` or `radio` that type; else the lower-case tag name.
   - `name`: the first non-empty of `aria-label`, `innerText`, `value`, `placeholder`, `title`, `name`; whitespace runs made one space, trimmed, cut at 80.
   - `row`: for an element inside `tr, [role="row"]` (`closest`): the cleaned text of the first of that row's `td, th, [role="gridcell"], [role="cell"],
     [role="rowheader"]` whose text is not empty, cut at 40; `''` when there is none or when it equals `name`.
   - `state`: `checked`/`unchecked` from `el.checked` for a checkbox or radio `input`; else from `aria-checked` `true`/`false`, `mixed` for `mixed`; else `''`.
   - `x, y`: the rounded page coordinates (C3) of the rect's centre. `frame`: the number of its document (0 for the page).
   - `dialog`: the 1-based index in `dialogs` of its closest dialog in the same document (B1.5), else 0.
   - label (C2), pushed to `labels`: `<role> "<name>"` plus ` in row "<row>"` when `row` is not empty.
5. **Dialogs.** `[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]`, visible by the rule of B1.4, the first 5 in walk order:
   `{ frame, role, text }` with `role` the attribute or the tag name and `text` its cleaned `innerText` cut at 500.
6. **`off`.** Take the element's rect. For every ancestor `p` in its document whose computed `overflowX` or `overflowY` is not `visible`, intersect with `p`'s
   rect. Convert to page coordinates, then intersect with the content box of every frame element up the chain and with `0, 0, innerWidth, innerHeight` of the top
   window. `off` is true when the centre `(x, y)` is not inside that intersection.
7. **Grids.** `table, [role="grid"], [role="treegrid"]` except `[role="presentation"], [role="none"]`, visible by B1.4, the first 20: `{ n, name, rows, cols,
   frame }`. Only descendants whose closest grid is this one count. `cols`: the header cells (`th, [role="columnheader"]`) of the first row that has any, else the
   cells of the first row. `rows`: the rows (`tr, [role="row"]`) holding at least one `td, [role="gridcell"], [role="cell"]`. A grid with 0 rows and 0 columns is
   skipped. `name`: `aria-label`, else the caption's text, cleaned, cut at 80. The element is pushed to `grids`.
8. **Password.** `password` is true when any readable document holds an `input[type="password"]` visible by B1.4.
9. `window[Symbol.for('claunes.read')] = { elements, labels, frames, grids }` on the top window, then the value is returned.

`SIGN_IN_SCRIPT` (same file) is a second, small IIFE returning only that boolean of B1.8 (same walk, depth 5).

### B2. Sign-in (`src/main/browser/signIn.ts`)

`signInHost(url)`: false when `new URL(url)` throws; true when the hostname is `login.microsoftonline.com`, `login.live.com`, `login.windows.net` or
`accounts.google.com`, or is `github.com` with a pathname starting with `/login`. `SIGN_IN_TEXT` =
`Sign-in: this page asks for a sign-in. Ask the user to sign in in the Browser tab, then continue. Do not type a password.`

### B3. The answer (`formatRead` in `readPage.ts`; the tool in `toolset/readPage.ts`)

The tool: one `Runtime.evaluate { expression: READ_PAGE_SCRIPT, returnByValue: true }`; `exceptionDetails` or no value: `fail('The page could not be read.')`
as today; else `formatRead(value, page.pageHeight, value.password || signInHost(value.url))`. Lines, in order (a `|` separates alternatives):

```
Size: 1280x<pageHeight>
URL: <url>
Title: <title>
Sign-in: no | <SIGN_IN_TEXT>
<empty>
Dialog (<role>): "<text>" | Dialog (frame <n>, <role>): "<text>"        <- per dialog; then its elements, indented two spaces:
  <n>. <label>[ [<state>]] at (<x>, <y>)[ (off screen)]
<empty>                                                                 <- after each dialog block
Frames:                                                                 <- this block and its empty line only when there is a frame
frame <n> <src> at (<x>, <y>) <w>x<h> | frame <n> <src> (not readable) at (<x>, <y>) <w>x<h>
<empty>
Text:
<text of frame 0>
--- frame <n> ---                                                       <- before the text of every other document
<text>
(text cut at 20,000 characters)                                         <- only when cut
<empty>
Elements: | Elements: none                                              <- the elements with dialog 0
<n>. <label>[ [<state>]] at (<x>, <y>)[ (frame <n>)][ (off screen)]
(<listed> of <total> elements listed)                                   <- only when total > 300; <listed> is 300
<empty>                                                                 <- this and the block below only when there is a grid
Grids:
grid <n> "<name>": <rows> rows x <cols> columns[ (frame <n>)]
```

`[<state>]` is `[checked]`, `[unchecked]` or `[mixed]`. Numbers above 999 in `(… of … elements listed)` use `toLocaleString('en-US')`.

The tool's `description` (P11): `Read the page and its frames: address, title, whether it asks for a sign-in, open dialogs, visible text, numbered links, buttons
and fields with their state and coordinates, and numbered grids.` Schema `{}`, `kind: 'read'`.

### B4. After a load (`toolset/load.ts`, `loadOutcome`)

For `loaded`: one `Runtime.evaluate { expression: SIGN_IN_SCRIPT, returnByValue: true }` (a rejection or an exception counts as false);
`signIn = value === true || signInHost(result.url)`. The text is `Opened <url>\nTitle: <title>` plus `\n<SIGN_IN_TEXT>` when `signIn`. `failed` and `timeout`
are unchanged and send nothing. So `navigate`, `go_back`, `go_forward` and `reload` all carry the hint.

## Interfaces

```ts
// src/main/browser/readPage.ts
export interface ReadElement { n: number; role: string; name: string; row: string; state: '' | 'checked' | 'unchecked' | 'mixed'; x: number; y: number; frame: number; off: boolean; dialog: number }
export interface ReadFrame { n: number; src: string; readable: boolean; x: number; y: number; w: number; h: number }
export interface ReadDialog { frame: number; role: string; text: string }
export interface ReadGrid { n: number; name: string; rows: number; cols: number; frame: number }
export interface ReadValue { url: string; title: string; password: boolean; dialogs: ReadDialog[]; frames: ReadFrame[]; texts: Array<{ frame: number; text: string }>; cut: boolean; elements: ReadElement[]; total: number; grids: ReadGrid[] }
export const ELEMENT_MAX = 300, FRAME_MAX = 20, FRAME_DEPTH = 5, GRID_MAX = 20, DIALOG_MAX = 5
export const READ_PAGE_SCRIPT: string
export const SIGN_IN_SCRIPT: string
export function formatRead(value: ReadValue, pageHeight: number, signIn: boolean): string
// src/main/browser/signIn.ts
export const SIGN_IN_TEXT: string
export function signInHost(url: string): boolean
```

`toolset/readPage.ts` re-exports `READ_PAGE_SCRIPT` (138's `toolset/index.ts` re-exports it from there).

## Decisions

P1, P3, P5, P9, P11 and rules 4, 5 and 6 of P12 in `138-browser-toolset-foundation.md`. Nothing new was left open.

## Tests (Red first)

- `tests/browserSignIn.test.ts` T1: `signInHost` is true for `https://login.microsoftonline.com/x/oauth2/authorize`, `https://login.live.com/`, `https://login.windows.net/a`, `https://accounts.google.com/signin`, `https://github.com/login?return_to=x`; false for `https://github.com/waldo1001`, `https://example.com/login`, `not a url`, `''`.
- `tests/browserReadPage.test.ts` T2: `formatRead` of a value with one dialog in frame 1 holding element 14, two frames (one not readable), texts of frame 0 and 1, elements 1 (frame 0), 2 (frame 1) and 12 (`row: 'USER.J'`, `state: 'checked'`, `off: true`, frame 1), one grid, `signIn: false`, height 800, equals, line for line, the block of B3 filled in (`Sign-in: no`, `Dialog (frame 1, alertdialog): "..."`, `  14. button "OK" at (411, 537)`, `frame 2 https://other.example (not readable) at (0, 0) 0x0`, `--- frame 1 ---`, `12. checkbox "Register Time" in row "USER.J" [checked] at (5363, 377) (frame 1) (off screen)`, `grid 1 "User Setup": 10 rows x 45 columns (frame 1)`).
- T3: a value without dialogs, frames, grids and elements gives exactly `Size: 1280x800`, `URL:`, `Title:`, `Sign-in: no`, an empty line, `Text:`, the text, an empty line, `Elements: none`, and no `Frames:` or `Grids:` line.
- T4: `cut: true` adds `(text cut at 20,000 characters)`; `total: 412` with 300 elements adds `(300 of 412 elements listed)`; `total: 1240` prints `1,240`.
- T5: `signIn: true` makes the fourth line `SIGN_IN_TEXT`.
- T6: `READ_PAGE_SCRIPT` and `SIGN_IN_SCRIPT` each compile (`new Function('return ' + script)`); `READ_PAGE_SCRIPT` contains `Symbol.for('claunes.read')`, `300`, `20000`, `[role="checkbox"]`, `alertdialog` and `type="password"`.
- `tests/browserToolReadPage.test.ts` (edit) T7: with `view.evaluate(READ_PAGE_SCRIPT, <a ReadValue with password false>)` and `view.currentUrl = 'https://login.microsoftonline.com/x'`, `read_page({})` sends one evaluate of `READ_PAGE_SCRIPT` and its text equals `formatRead(value, 800, true)`.
- T8: an evaluate answering `{ exceptionDetails: {} }` gives `{ text: 'The page could not be read.', isError: true }`.
- T9: the tool's `description` equals the text of B3 and its `kind` is `read`.
- T10 (in `tests/browserReadPage.test.ts`, on `loadOutcome`): `loaded` with the `SIGN_IN_SCRIPT` evaluate answering `true` gives text `Opened https://a/\nTitle: A\n` + `SIGN_IN_TEXT`, `signIn: true`; answering `false` on `https://login.live.com/` the same; answering `false` on `https://a/` gives `Opened https://a/\nTitle: A` and `signIn: false`; a rejecting evaluate is `false`; `failed` sends no evaluate.

**Mutation (named `M-signin`):** in `loadOutcome`, ignore the evaluate's answer (`signIn = signInHost(url)`). T10 must fail.

## Smoke

The build, server and launch lines of slice 138's Smoke (fixture folder `scripts/fixtures/browser-frames`, port 8765, test copy on 9333, profile `Test-Browser`).

1. `browse http://127.0.0.1:8765/`, wait 3 s, then `browser call read_page {}`. In `node scripts/read-window.mjs 9333` the last result holds: `Sign-in: no`; a line starting `frame 1 about:srcdoc at (0, 48)`; a line starting `frame 2 http://localhost:8765 (not readable)`; `--- frame 1 ---`; `button "New" at` with `(frame 1)`; a line matching `checkbox "Register Time" in row "USER.J" [checked] at (` ending `(frame 1) (off screen)`; `grid 1 "User Setup": 10 rows x 45 columns (frame 1)`.
2. `node scripts/eval-window.mjs 9333 'window[Symbol.for("claunes.read")].elements.length' 8765` is at least 14.
3. `browser call click {"x":100,"y":114}` (the `Raise error` button; take its coordinates from step 1), then `browser call read_page {}`: the result starts its fifth line with `Dialog (frame 1, alertdialog): "The field No. of table Sales Line`, followed by an indented `button "OK"` line, and no `button "OK"` under `Elements:`.
4. `browse http://127.0.0.1:8765/signin.html`: the navigate result ends with the `Sign-in: this page asks for a sign-in.` line, and the read_page result has it as its fourth line.

### Manual steps for waldo

- M1: in the installed app, a session opens a Business Central sandbox page (after you signed in in the Browser tab) and calls `read_page`: the action bar and the list show under `(frame 1)`.
- M2: with no session cookie, the same address answers the `Sign-in:` line after `navigate`.

## Files

Owned: the frontmatter (the three `toolset` and test files were created by 138 and pass to this slice). `README.md`: one line in the browser paragraph.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the smoke passed; `M-signin` made T10 fail and was reverted; README and the STATUS row updated;
`claunes-reviewer` returned LAND; landed with `Slice 139:` in the title, the PR body naming issue #20 without closing it.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs Electron behaviour that `docs/SDK-FACTS.md` does not record after slice 138 (F-1, F-2).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
