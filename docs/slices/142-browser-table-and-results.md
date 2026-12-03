---
slice: 142
title: Browser read_table and action results
parts: 142a, 142b
depends: 138
owns.142a: src/main/browser/table.ts, src/main/browser/toolset/readTable.ts, tests/browserReadTable.test.ts
edits.142a: docs/slices/STATUS.md, README.md
owns.142b: src/main/browser/settle.ts, src/main/browser/toolset/effects.ts, tests/browserEffects.test.ts
edits.142b: docs/slices/STATUS.md, README.md
---

# Slice 142: Browser read_table and action results

`queued`, released by waldo 2026-12-03. Depends on: 138 (the toolset, the fixture, probe check F-1). Decisions: P14, P15, P16, P17 of `138-browser-toolset-foundation.md` (numbered at
release). Parts 142a, then 142b. Runs in parallel with 139, 140 and 141: it touches none of their files. Issue #20, requirements R7, R8 and R9.

## Goal

142a: a new tool `read_table` returns a grid of the last `read_page` as text, with every column, also the ones scrolled out of view. 142b: `click`, `type` and
`press_key` say what they caused (a new address, a dialog that opened or closed, a checkbox or value that changed), so the model does not need a screenshot
after every step.

Out of scope, by name: how grids and elements get their numbers (139 writes the registry); grids and dialogs in a frame of another site (P13); scrolling a
list to make it draw more rows; action results for `scroll`, `navigate` or `run_javascript`; the server instructions (143).

## Verified against the code (2026-12-03, dd2ae2c, and slice 138's spec)

| Fact | Where | Consequence |
|---|---|---|
| `click` answers `Clicked at (x, y).`, `type` `Typed <n> characters.`, `press_key` `Pressed <key>.`; none looks at the page afterwards | `src/main/browser/tools.ts:144`, `:150`, `:159` | 142b adds lines after that first line; the first line is not touched. |
| `readTable.ts` exports `null`; `effects.ts` holds `withEffects` that only calls `action`; `click`, `type`, `press_key` carry `effects: true`; `run` calls `withEffects(page, input, action)` inside the action's turn | `docs/slices/138-browser-toolset-foundation.md` B1, B2.2, Interfaces | 142a fills the first, 142b the second. No tool file is edited, so 141 can change `click.ts` and `type.ts` at the same time. |
| The registry C1 holds `grids`, `elements`, `frames` on the top window; page coordinates C3 | 138 Contracts | Read here, never written. The registry may be absent (no `read_page` yet): B1.1 and B4.2 cover it. |
| `input.element` is the element number of `click` and `type` once 141 has landed; before that it is `undefined` | `141-browser-act-on-elements.md` B2, B3 | 142b reads `input.element` whatever landed first: `undefined` means "no element number". |
| A tool call is capped at 60,000 ms; `click` waits 100 ms after the mouse events | `src/main/browser/server.ts:19`; `tools.ts:39`, `:143` | The settle wait of at most 1,000 ms fits. |
| A top-level evaluate reads a same-site frame | SDK-FACTS "Built-in browser (slice 138)", F-1 | Step 0: read that bullet. F-1 failed: this slice is blocked. |
| `FakeView.send` answers `{ result: {} }` to an unscripted evaluate | `tests/fakes/fakeBrowserHost.ts:95` | An unscripted snapshot is "no snapshot": every existing click, type and press_key test keeps its exact result (B4.2). |

## Behaviour

### B1. The table script (142a, `src/main/browser/table.ts`)

`tableScript(n, columns)` is an IIFE evaluated in the top context with `returnByValue: true`; `n` is a checked integer, `columns` enters through
`JSON.stringify` (`null` for all).

1. `reg = window[Symbol.for('claunes.read')]`, `grid = reg && reg.grids[n - 1]`; none: `{ kind: 'none' }`. `!grid.isConnected`: `{ kind: 'gone' }`.
2. Rows and cells count only when their closest `table, [role="grid"], [role="treegrid"]` is this grid. Header cells: `th, [role="columnheader"]` of the first
   row (`tr, [role="row"]`) that has any. `cols`: their cleaned text cut at 80; an empty one is `Column <position>` (from 1). Without header cells: `Column 1` to
   `Column <cells of the first data row>`.
3. Data rows: the rows holding at least one `td, [role="gridcell"], [role="cell"]`. `rowCount` is their number; only the first 200 are read.
4. A row's cells: its `td, th, [role="gridcell"], [role="cell"], [role="rowheader"]` in order; cell `i` belongs to column `i`; a missing cell is `''`.
   A cell's value, the first that applies: it holds an `input[type="checkbox"]` or `input[type="radio"]`: `String(checked)`; it is, or holds, a
   `[role="checkbox"], [role="switch"]` with `aria-checked`: that attribute; it holds an `input` or `textarea`: its `value`; it holds a `select`: the text of
   its selected option; else its `innerText`. Then cleaned (every whitespace run, tabs and line breaks included, one space; trimmed) and cut at 80.
5. `columns` given: each name must equal one of `cols` exactly (the first match counts); the first that does not: `{ kind: 'column', missing, cols }`. The rows
   then hold only those columns, in the order asked.
6. `partial`: true when `Number(grid.getAttribute('aria-rowcount'))` is a number greater than `rowCount` plus the number of header rows (rows with header cells).
7. `{ kind: 'ok', name, frame, cols, picked, rows, rowCount, partial }`: `name` as slice 139 B1.7 (`aria-label`, else the caption, cleaned, cut at 80); `frame`
   the 1-based index in `reg.frames` of the grid's `ownerDocument.defaultView.frameElement`, 0 when it has none or the registry does not hold it; `picked` the
   header line's names (`cols`, or the asked ones); `rows` a `string[][]`.

### B2. `read_table` (142a, `toolset/readTable.ts`, `formatTable` in `table.ts`)

`name: 'read_table'`, `kind: 'read'`, schema `{ grid: z.number(), columns: z.array(z.string()).optional() }`, description (P16's preview): `Read a grid from the
last read_page by its number: every column, also the ones scrolled out of view, one line per row with tabs between the cells. columns: only these column names.`
It takes its turn in the queue like `read_page` (no `queued: false`).

`grid` not an integer of at least 1: `fail('There is no grid <grid>. Read the page first.')`. `columns` counts when it is an array of strings with at least
one entry; anything else is "all". The evaluate failing or answering no object counts as `none`.

| kind | Result |
|---|---|
| `none` | `isError`, `There is no grid <n>. Read the page first.` |
| `gone` | `isError`, `Grid <n> is no longer on the page. Read the page again.` |
| `column` | `isError`, `Grid <n> has no column "<missing>". Columns: <the first 20 of cols joined by ", "><", ..." when there are more>` |
| `ok` | `formatTable(n, value)` |

`formatTable`, lines joined by `\n`:

```
Grid <n> "<name>": <rowCount> rows x <cols.length> columns[, only the drawn rows][ (frame <frame>)]
<picked joined by a tab>
<each row joined by a tab>
(200 of <rowCount> rows listed)          <- only when rowCount > 200
```

`, only the drawn rows` when `partial`; ` (frame <n>)` when `frame > 0`; numbers above 999 with `toLocaleString('en-US')`. When the whole text is longer than
20,000 characters it is cut there and `\n(cut at 20,000 characters)` is appended.

From this part on `BROWSER_TOOL_LIST` has one more tool, and the session manager allows `mcp__claunes-browser__read_table` without asking (138 B4.2,
decision 1277).

### B3. The snapshot (142b, `src/main/browser/settle.ts`)

`snapshotScript(element)` (`element` a checked integer or `null`) is an IIFE evaluated in the top context with `returnByValue: true`, returning `Snapshot`:

1. `dialogs`: in the top document and its same-site frames (`iframe, frame`, `contentDocument` in a `try`, depth 5), the first 5 visible
   `[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]` (visible: a rect with width and height, computed `visibility` not `hidden`), each
   `{ key, text, buttons }`: `text` its cleaned `innerText` cut at 500; `key` = `<its frame path, e.g. "0/1">|<role attribute or tag>|<text cut at 200>`;
   `buttons`: the first 10 visible `button, [role="button"], a[href], input[type="button"], input[type="submit"]` inside it, each
   `{ label, x, y }` with `label` = `<role attribute or tag> "<name>"` (`name`: the first non-empty of `aria-label`, `innerText`, `value`, `title`, cleaned, cut
   at 80) and `x, y` the rounded page coordinates (C3) of its centre.
2. `target`: `null` when `element` is `null`, the registry is missing, or `reg.elements[element - 1]` is missing or not connected. Else
   `{ checked, value }`: `checked` = `String(el.checked)` for a checkbox or radio `input`, else the `aria-checked` attribute, else `null`; `value` = `el.value`
   when it is a string and `checked` is `null`, else `null`.
3. `focus`: follow `document.activeElement` down through same-site frames to the deepest one; its `value` when that is a string; its `innerText` when it is
   `isContentEditable`; else `null`.

### B4. `withEffects` (142b, `toolset/effects.ts`)

`withEffects(page, input, action, deps = { sleep })`:

1. `element` = `input.element` when it is an integer of at least 1, else `null`. `urlBefore = page.view.url()`. `before` = the snapshot (below).
2. `result = await action()`. When `result.isError` or `before === null`: return `result` unchanged, at once. (An unscripted fake view lands here.)
3. Settle: `last = undefined`; at most 10 times: `await deps.sleep(100)`; `now` = the snapshot; when `now !== null` and `JSON.stringify(now) ===
   JSON.stringify(last)`: stop; `last = now`. `after = last ?? null`. So at least 200 ms and at most 1,000 ms.
4. Lines, in this order:
   - `page.view.url() !== urlBefore`: the one line `Address: <page.view.url()>`, and nothing else.
   - `after === null`: no line.
   - a `key` of `before.dialogs` that is not in `after.dialogs`: `Dialog closed.`, once however many closed.
   - for each dialog of `after.dialogs` whose `key` is not in `before.dialogs`: `Dialog opened: "<text>"`, then per button `  <label> at (<x>, <y>)` (two spaces).
   - `element !== null` and both targets are objects: `checked` differs: `Checked: <before> -> <after>`; else `value` differs:
     `Value: "<before cut at 80>" -> "<after cut at 80>"`.
   - `element === null` and both `focus` are strings that differ: the same `Value:` line.
5. Return `{ ...result, text: [result.text, ...lines].join('\n') }`. The notes of the page still come last (138's `run` appends them).

A snapshot is `page.view.send('Runtime.evaluate', { expression: snapshotScript(element), returnByValue: true })`; a rejection, `exceptionDetails`, or a value
that is not an object with an array `dialogs` gives `null`.

## Interfaces

```ts
// src/main/browser/table.ts (142a)
export type TableValue =
  | { kind: 'none' } | { kind: 'gone' } | { kind: 'column'; missing: string; cols: string[] }
  | { kind: 'ok'; name: string; frame: number; cols: string[]; picked: string[]; rows: string[][]; rowCount: number; partial: boolean }
export const TABLE_ROW_MAX = 200, TABLE_CELL_MAX = 80
export function tableScript(n: number, columns: string[] | null): string
export function formatTable(n: number, value: Extract<TableValue, { kind: 'ok' }>): string
// src/main/browser/settle.ts (142b)
export interface Snapshot { dialogs: Array<{ key: string; text: string; buttons: Array<{ label: string; x: number; y: number }> }>; target: { checked: string | null; value: string | null } | null; focus: string | null }
export const SETTLE_STEP_MS = 100, SETTLE_STEPS = 10
export function snapshotScript(element: number | null): string
export function effectLines(before: Snapshot, after: Snapshot | null, element: number | null, urlBefore: string, urlAfter: string): string[]
// src/main/browser/toolset/effects.ts (142b)
export function withEffects(page: Page, input: Record<string, unknown>, action: () => Promise<BrowserResult>, deps?: { sleep(ms: number): Promise<void> }): Promise<BrowserResult>
```

## Decisions

P14, P15, P16 and P17 in `138-browser-toolset-foundation.md`. P17's "only the drawn rows" is told from the grid's own `aria-rowcount` (B1.6): the one standard
sign a page gives that it holds more rows than it drew; a list that draws part of its rows without that attribute is not marked.

## Tests (Red first)

142a:

- `tests/browserReadTable.test.ts` T1: `tableScript(1, null)` and `tableScript(2, ['User ID', 'a"b'])` compile (`new Function('return ' + s)`); the second contains `JSON.stringify(['User ID', 'a"b'])` and `Symbol.for('claunes.read')`.
- T2: `formatTable(1, { name: 'User Setup', frame: 1, cols: 45 names, picked: ['User ID', 'Register Time'], rows: [['USER.A', 'false'], ['USER.J', 'true']], rowCount: 10, partial: false })` is `Grid 1 "User Setup": 10 rows x 45 columns (frame 1)\nUser ID\tRegister Time\nUSER.A\tfalse\nUSER.J\ttrue`.
- T3: `partial: true, frame: 0` gives the first line `Grid 1 "User Setup": 10 rows x 45 columns, only the drawn rows`; `rowCount: 1240` with 200 rows adds the last line `(200 of 1,240 rows listed)` and prints `1,240 rows` in the first.
- T4: rows whose text passes 20,000 characters: the result is 20,000 characters, then `\n(cut at 20,000 characters)`.
- T5: the tool with the evaluate answering `none`, `gone`, `{ kind: 'column', missing: 'X', cols: 25 names }` gives the three error texts of B2 (the last listing 20 names and `, ...`); `read_table { grid: 0 }` and `{ grid: 1.5 }` give the `none` text with the value and send nothing; a rejecting evaluate gives the `none` text.
- T6: `read_table { grid: 1, columns: [] }` and `columns: 'x'` send `tableScript(1, null)`; `columns: ['User ID']` sends `tableScript(1, ['User ID'])`.
- T7: `BROWSER_TOOL_LIST` holds `read_table` with `kind: 'read'`, no `queued`, and the description of B2; `registeredBrowserTools('read')` holds `read_table`.

**Mutation 142a (named `M-partial`):** in `formatTable`, never add `, only the drawn rows`. T3 must fail.

142b (`deps.sleep` is a stub that resolves at once and counts its calls):

- `tests/browserEffects.test.ts` T8: `snapshotScript(null)` and `snapshotScript(12)` compile; the second contains `12` and `Symbol.for('claunes.read')`.
- T9 `effectLines`: equal snapshots and equal addresses give `[]`; `urlAfter` different gives exactly `['Address: <urlAfter>']` even when dialogs changed too.
- T10: a dialog only in `after` with one button gives `['Dialog opened: "The field ..."', '  button "OK" at (411, 537)']`; one only in `before` gives `['Dialog closed.']`; two closed give one line; closed and opened give `Dialog closed.` first.
- T11: `element: 12`, targets `checked: 'true'` then `'false'`: `['Checked: true -> false']`; targets `value: '100'` then `'150'` with `checked: null`: `['Value: "100" -> "150"']`; a 100-character value is cut at 80; `element: null` with `focus` `'100'` then `'1007'`: `['Value: "100" -> "1007"']`; `element: 12` ignores `focus`; `after: null` gives `[]`.
- T12: `withEffects` with the snapshot evaluate unscripted (`{ result: {} }`) returns the action's result unchanged and calls `sleep` zero times.
- T13: scripted snapshots S0 (before), S1, S1: the action runs after the first evaluate, `sleep` is called twice with 100, three evaluates were sent, and the text is the action's text plus the lines of `effectLines(S0, S1, ...)`.
- T14: snapshots that keep changing: `sleep` is called exactly 10 times and the last snapshot is used; an action answering `isError` is returned unchanged with one evaluate sent.
- T15: through the toolset (`browserTools`, a scripted snapshot before and after): `click { x: 5, y: 5 }` answers `Clicked at (5, 5).\nDialog opened: "..."` + the button line, and a note of the page still comes after it as `\n\nNote: ...`; `scroll { dy: 1 }` sends no snapshot evaluate.

**Mutation 142b (named `M-address`):** in `effectLines`, do not return early on a changed address. T9 must fail.

## Smoke

The build, server and launch lines of slice 138's Smoke. Results are read with `node scripts/read-window.mjs 9333`; the page with
`node scripts/eval-window.mjs 9333 '<expression>' 8765`. First: `browser call navigate {"url":"http://127.0.0.1:8765/"}`, wait 3 s, and seed the registry with
`browser call run_javascript {"code":"<SEED of 138 contract C4>"}` (answers `13`).

142a:

1. `browser call read_table {"grid":1,"columns":["User ID","Register Time"]}`: the first line is `Grid 1 "User Setup": 10 rows x 45 columns (frame 1)`, the second holds `User ID` and `Register Time`, and a line matches `USER\.J\s+true`; `USER.A` is followed by `false`.
2. `browser call read_table {"grid":1}`: a line starts with `USER.A` and holds `v0.44`.
3. `browser call read_table {"grid":1,"columns":["Nope"]}`: starts with `Grid 1 has no column "Nope". Columns: User ID, Column 1,`. `{"grid":5}`: `There is no grid 5. Read the page first.`

142b (`P(id)` = the page expression
`(() => { const f = document.getElementById("app"), b = f.getBoundingClientRect(), r = f.contentDocument.getElementById("<id>").getBoundingClientRect(); return [Math.round(b.left + r.left + r.width / 2), Math.round(b.top + r.top + r.height / 2)] })()`):

4. `browser call click {"x":<P(err) x>,"y":<P(err) y>}`: `Clicked at (` on the first line, then `Dialog opened: "The field No. of table Sales Line`, then an indented `button "OK" at (` line.
5. Click at the coordinates of that `OK` line: the result ends with `Dialog closed.`
6. `browser call click {"x":<P(qty) x>,"y":<P(qty) y>}` then `browser call type {"text":"7"}`: the type result is `Typed 1 characters.` followed by a line starting `Value: "100" -> "`.
7. Only when slice 141 has landed: `browser call click {"element":13}` ends with `Checked: true -> false`.

### Manual steps for waldo

None.

## Files

Owned: the frontmatter (`toolset/readTable.ts` and `toolset/effects.ts` were created by 138 and pass to this slice). `README.md`: one line per part in the
browser paragraph.

## Done when

Per part: `npm test`, `npm run typecheck`, `npm run build` pass; its smoke passed; its named mutation made its named test fail and was reverted; README and its
STATUS row updated; `claunes-reviewer` returned LAND; landed with `Slice 142a:` (b) in the title, the PR body naming issue #20 without closing it.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; each mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision; the `aria-rowcount` rule under Decisions is how P17 is told, flagged for review.
- [x] Nothing in the spec needs Electron behaviour that `docs/SDK-FACTS.md` does not record after slice 138 (F-1).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
