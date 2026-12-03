---
slice: 147
title: Browser reads the page in use
parts: 147a, 147b
depends: 143
owns.147a: src/main/browser/label.ts, tests/fakes/fakeDom.ts, tests/browserLabel.test.ts, tests/browserReadInUse.test.ts, scripts/fixtures/browser-frames/layers.html
edits.147a: src/main/browser/readPage.ts, src/main/browser/toolset/readPage.ts, tests/browserReadPage.test.ts, tests/browserToolReadPage.test.ts, docs/slices/STATUS.md, README.md
owns.147b: tests/browserFocusEffects.test.ts
edits.147b: src/main/browser/settle.ts, src/main/browser/toolset/effects.ts, tests/browserEffects.test.ts, docs/slices/STATUS.md, README.md
---

# Slice 147: Browser reads the page in use

`queued`, released by waldo 2026-12-03. Depends on: 143 (done; the browser toolset of slices 138 to 143). Follows decisions 1591, 1595, 1602, 1604, 1606 and 1607. Decisions of this slice: 1622 to 1630 (P1 to P9 below).
Owns: `src/main/browser/label.ts`, `tests/fakes/fakeDom.ts`, `tests/browserLabel.test.ts`, `tests/browserReadInUse.test.ts`, `tests/browserFocusEffects.test.ts`,
`scripts/fixtures/browser-frames/layers.html`. Two parts in a row: 147a (`read_page`), then 147b (action results). Runs in parallel with slice 148 (no shared file).

## Goal

After this slice the model can work in an app that keeps an earlier page in the DOM behind the page in use (Business Central does): `read_page` numbers only what can be used, names
a cell by its column, shows a field's value and lists the fields the page marks invalid; `click`, `type` and `press_key` say which field has the focus and which field became invalid,
and a click by x/y says what it changed. Found in a functional test against Business Central on 2026-12-03 (GitHub issue #20 stays closed; these are its follow-ups).

Out of scope, by name: a page that asks to stay on `navigate` (slice 148); scrolling Business Central's grid with the wheel (it has `overflow-x: hidden` and a scrollbar of its own);
marking hidden columns in `read_table` (Business Central gives a column scrolled out of view a width of 0, so it cannot be told from a hidden one); pointing at an element by text or
role (decision 1591); frames of another site (slice 144, decision 1603); `role="alert"` and `aria-live` regions; sign-in detection (it stays exactly as it is, P9 rule 3).

## Verified against the code (2026-12-03, commit 968d5cb, and the live page of a Business Central sandbox)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `read_page` takes every element that matches `ELEMENT_SELECTOR` and has a size and `visibility` other than `hidden`; it stops numbering at 300 in page order | `src/main/browser/readPage.ts:102-105`, `:146-149` | A1, A2, A6 change this loop |
| Business Central keeps the page behind a card or an Edit List view in the DOM as `div.spa-view.spa-not-top-most` with the `inert` attribute; the page in use is a sibling without it | live `run_javascript`: `[...document.querySelectorAll('.spa-view')].map(v => v.inert)` gave `[true, false]` on a Purchase Order card and on User Setup in Edit List (486 elements in the inert view, 523 in the other) | A1: an inert part is left out |
| With such a page `read_page` printed `(300 of 896 elements listed)` and `(300 of 1,311 elements listed)`, all 300 from the inert view | the read_page results of the functional test | the bug this slice fixes |
| A Business Central checkbox is `<div role="checkbox" aria-checked="false" aria-label="(Blank)" aria-labelledby="column_header_b8y b8y-r8-ee"><input type="checkbox" tabindex="-1" aria-hidden="true"></div>`; the second id is the div itself | live `run_javascript` on the Register Time cell of User Setup | A2 (the input is left out), A3 (the name is `Register Time (Blank)`) |
| Every column header holds `<button type="button" tabindex="-1" aria-hidden="true">` (the resize handle) | same probe, `hdr.html` | A2 removes 34 unnamed buttons on User Setup |
| A Business Central field is `<input role="textbox" aria-invalid="false" aria-labelledby="column_header_big">`; after an entry the server rejects it has `aria-invalid="true"` and `aria-labelledby="column_header_big validation_tooltip_13"`, and the second id holds `Your entry of 'abc' is not an acceptable value for 'Quantity'. 'abc' is not a part of a valid decimal expression.` in an element of width 0 | live `run_javascript` before and after typing `abc` in Quantity and pressing Tab | A3 (name through `aria-labelledby`), A5 (the invalid block) |
| The name of an element is the first of `aria-label`, `innerText`, `value`, `placeholder`, `title`, `name`; `aria-labelledby` is not read | `readPage.ts:153-157` | A3 replaces it; `value` made a checkbox read `checkbox "on"` |
| The row label is the first non-empty `innerText` of the cells of the closest `tr` or `[role="row"]`; `CELL_SELECTOR` holds `th` | `readPage.ts:85`, `:158-166` | A4: header buttons read `in row "User ID"`; the row being edited is labelled by a later cell (`20001430B` instead of `Item`, live probe) |
| `registry.labels[n-1]` is `role "name"` plus ` in row "..."`; `click` and `type` print it | `readPage.ts:190`, `src/main/browser/elements.ts:71` | A7: the registry label keeps that form, without the value |
| Without an element number `effectLines` compares `before.focus` with `after.focus`, two strings: the value of whatever has the focus at each moment | `src/main/browser/settle.ts:80-93`, `:117-119` | B2: a Tab printed `Value: "Item" -> "102012"`; a first click by x/y on a checkbox printed `Value: "" -> "on"` and the second nothing |
| `withEffects` hands only `input.element` to the snapshot | `src/main/browser/toolset/effects.ts:24-27` | B3: it also hands the point of a click by x/y |
| A password is never read by the snapshot (`secret`) | `settle.ts:33`, `:77`, `:92`; `tests/browserEffects.test.ts:65-86` | B1 keeps it: no value in a `Focus:` or `Invalid:` line of a password field |
| The repo has no jsdom; `tests/browserReadPage.test.ts` runs `READ_PAGE_SCRIPT` on a hand-made `FakeNode` tree through `new Function` | `tests/browserReadPage.test.ts:166-239`; `grep -n jsdom package.json` is empty | 147a moves `FakeNode` to `tests/fakes/fakeDom.ts` and extends it; the real DOM is proven in the smoke |
| The fixture server of slice 138's smoke serves the whole folder `scripts/fixtures/browser-frames` | `docs/slices/138-browser-toolset-foundation.md`, Smoke: `python3 -m http.server 8765 --bind 127.0.0.1 --directory scripts/fixtures/browser-frames` | the new page `layers.html` needs no server change |
| Only `tests/browserReadPage.test.ts` asserts the note `elements listed)` | `grep -ln 'elements listed)' tests/*.ts` | T4 of that file is updated to the new note (A6) |

## Behaviour

### 147a: `read_page`

**A1. A part that is switched off (P1).** An element is *inert* when `el.closest('[inert]')` is not null (the attribute, on the element or an ancestor in its own document). In
`READ_PAGE_SCRIPT` (`src/main/browser/readPage.ts`):

1. An inert element of `ELEMENT_SELECTOR` gets no number and is not in `total`; it adds 1 to the new `ReadValue.inert`.
2. An inert grid and an inert dialog are not listed.
3. An `iframe` or `frame` element that is inert is not listed under `Frames:` and its document is not read.
4. The text of a document leaves the inert parts out: `textOf(doc.body)` of `label.ts` (below) replaces `doc.body.innerText`.
5. The password scan (`out.password`) is not changed.

`formatRead` prints, after the note of A6 and before `Grids:`, when `value.inert > 0`: `(<n> elements of a part of the page that is switched off were left out)`, with `n` grouped
(`1,204`); for exactly 1: `(1 element of a part of the page that is switched off was left out)`.

**A2. `aria-hidden` (P9 rule 2).** An element with `el.closest('[aria-hidden="true"]')` not null gets no number and is not in `total` or `inert`. No note. Text, grids and dialogs
are not affected.

**A3. Names and values (P3).** `nameOf(el, max)` of `label.ts`, the first that is not empty after `clean` (whitespace collapsed, trimmed, cut at `max`; `max` is 80, and 300 for an
invalid element):

1. `aria-labelledby`: its ids in order; an id without an element is skipped; the element itself gives its own `aria-label`; another element gives its `innerText`, else its
   `aria-label`; the parts that are not empty are joined with one space.
2. `aria-label`.
3. The `innerText` of `el.labels[0]` when `el.labels` has one.
4. `innerText`, unless the element is a field (below).
5. `value`, only for an `input` of type `button`, `submit` or `reset`.
6. `placeholder`, 7. the `title` attribute, 8. the `name` attribute.

A *field* is an `input` whose type is not `checkbox`, `radio`, `button`, `submit`, `reset`, `image`, `file` or `hidden`, a `textarea` or a `select`. `valueOf(el)` is `null` for anything
else and for an `input` of type `password` (never read); for a `select` the text of its selected option (`''` when none); else `el.value`; cut at 80. The role stays as it is today.

**A4. Row label (P9 rule 6).** `rowOf(el, name)` of `label.ts`: `''` when the element has no `el.closest('tr, [role="row"]')` or sits in a header cell
(`el.closest('th, [role="columnheader"]')` not null). Else the first cell of that row (`td, [role="gridcell"], [role="cell"], [role="rowheader"]`; `th` is no longer a cell here) whose
text is not empty, cut at 40. The text of a cell is the `value` of its first `input:not([type="checkbox"]):not([type="radio"]):not([type="password"]), textarea` when it has one, else
its `innerText`. The label is `''` when it equals the name or the name ends with a space and the label.

**A5. Invalid fields (P4).** `ELEMENT_SELECTOR` gets `[aria-invalid="true"]` as its last entry. An element that is not inert, not aria-hidden, visible, has `aria-invalid="true"` and
is not inside a listed dialog is *invalid*; only the first `INVALID_MAX = 20` in page order are (the rest are ordinary elements). An invalid element has its name cut at 300 and a
`message`: the texts (`innerText`, cleaned) of the ids of `aria-errormessage`, else of `aria-describedby`, joined with one space, cut at 300; `''` when neither gives text.
`formatRead` prints them after the dialogs and before `Frames:`, and not under `Elements:`:

```
Invalid fields:
  57. textbox "Quantity Your entry of 'abc' is not an acceptable value for 'Quantity'. 'abc' is not a part of a valid decimal expression." value "abc" in row "Item" at (363, 826) (frame 1)
  58. input "Email" value "x" at (300, 200): Enter a valid email address.
<empty line>
```

One line per field: two spaces, the element line of A7, then `: <message>` when the message is not empty. No block when there is none.

**A6. More than 300 (P2).** The script first collects every candidate (visible, not inert, not aria-hidden) in page order, frames in the order they are walked today, with its `off`
flag. `total` is their count. When `total <= ELEMENT_MAX` all get a number in page order. Else the 300 are picked in this order, page order inside each group: the invalid ones, the
ones in view (`off` false), the others; the picked ones are then numbered in page order. `formatRead` prints, when `total > ELEMENT_MAX`:
`(<listed> of <total> elements listed, the ones in view first)` (replaces `(<listed> of <total> elements listed)`).

**A7. The element line.** `<n>. <role> "<name>"` + ` value "<value>"` when `value` is not null (also when it is `''`) + ` in row "<row>"` when the row is not empty + ` [<state>]` when
there is a state + ` at (<x>, <y>)` + ` (frame <n>)` + ` (off screen)`, as today for the last three. The same form under a dialog. `registry.labels` keeps today's form without the
value: `<role> "<name>"` + ` in row "<row>"`.

**A8. Tool description** of `read_page` (`src/main/browser/toolset/readPage.ts`): `Read the page and its frames: address, title, whether it asks for a sign-in, open dialogs, the
fields the page marks invalid, visible text, numbered links, buttons and fields with their state, value and coordinates, and numbered grids.`

### 147b: action results

**B1. The snapshot** (`snapshotScript` in `src/main/browser/settle.ts`) uses `LABEL_HELPERS` of `label.ts` and answers:

- `focus`: the element that has the focus, followed through same-site frames as today; `null` when there is none, when it is a `body` or `html` element, or a frame that cannot be
  read. Else `{ id, label, checked, value }`: `id` is a number the page keeps for that element (a `WeakMap` and a counter under `window[Symbol.for('claunes.ids')]` of the top window,
  first id 1); `label` is `<role> "<name>"` + ` value "<value>"` (A3, never for a password) + ` in row "<row>"` + ` [checked]` / ` [unchecked]` / ` [mixed]`; `checked` and `value` as
  `target` has them today.
- `invalid`: at most 20 entries `{ id, label }` for the visible, not inert elements with `aria-invalid="true"` of the page and its same-site frames; `label` is the label above with the
  name cut at 300, then `: <message>` when A5's message is not empty.
- `target`: as today for an element number. With a point (B3) and `mark` true, the script finds the element under the point, down through same-site frames (the frame box plus
  `clientLeft`/`clientTop`, as `chainScript` of `elements.ts` does), takes `hit.closest('[role="checkbox"], [role="switch"], [role="radio"], [role="menuitemcheckbox"], [role="menuitemradio"]')`,
  else `hit.closest('input, textarea, select')`, and stores it (or `null`) under `window[Symbol.for('claunes.point')]`; with `mark` false it reads that store. The target is that
  element when it is connected.

**B2. The lines** (`effectLines`), in this order; a new address still stands alone (decision 1604):

1. `Dialog closed.` and `Dialog opened: ...` as today.
2. `Checked: <a> -> <b>`, else `Value: "<a>" -> "<b>"`, from `target` when the call had an element number or a point (as today for a number).
3. Only for a call without an element number, when `after.focus` is not null:
   - the same `id` before and after, and step 2 printed nothing: `Checked:` or `Value:` from the two `focus` snapshots, by the same rule;
   - another `id`, or `before.focus` null: `Focus: <after.focus.label>`.
4. `Invalid: <label>` for every entry of `after.invalid` whose `id` is not in `before.invalid`, at most 5.

Examples, exactly:

```
Pressed Tab.
Focus: textbox "Quantity" value "3" in row "Item"

Typed 3 characters.
Value: "3" -> "abc"

Pressed Enter.
Focus: combobox "Unit of Measure Code" value "STUKS" in row "Item"
Invalid: textbox "Quantity Your entry of 'abc' is not an acceptable value for 'Quantity'. 'abc' is not a part of a valid decimal expression." value "abc" in row "Item"

Clicked at (1061, 276).
Checked: false -> true
Focus: checkbox "Register Time (Blank)" in row "D365BC.ERIC.WAUTERS" [checked]
```

**B3. `withEffects`** (`src/main/browser/toolset/effects.ts`): `point` is `{ x, y }` when the input has no valid `element` and `x` and `y` are finite numbers, else `null`. The snapshot
before the action is `snapshotScript(element, point, true)`, every later one `snapshotScript(element, point, false)`. `effectLines` gets `point !== null` as its sixth argument.

## Interfaces

```ts
// src/main/browser/label.ts (new, 147a). Source text for scripts that run in the page; nothing here runs in Node.
/**
 * Defines, in the page: clean(value, max), isInert(el), isAriaHidden(el), isField(el), nameOf(el, max), valueOf(el), rowOf(el, name),
 * messageOf(el), stateOf(el) ('' | 'checked' | 'unchecked' | 'mixed', the rule of readPage.ts:167-174) and textOf(root).
 * Insert as `${LABEL_HELPERS}` at the top of an IIFE. It declares no name outside that list.
 */
export const LABEL_HELPERS: string
export const NAME_MAX = 80
export const INVALID_NAME_MAX = 300
export const INVALID_MAX = 20

// textOf(root): root.innerText when root.querySelector('[inert]') is null. Else, for each child node in order: a text node gives clean(textContent);
// an element that is inert, is a SCRIPT, STYLE, NOSCRIPT or TEMPLATE, or has computed display 'none' gives nothing; an element with an inert
// descendant gives textOf(it); any other element gives its innerText. The parts that are not empty are joined with '\n'.

// src/main/browser/readPage.ts (147a)
export interface ReadElement { /* today's fields, plus: */ value: string | null; invalid: boolean; message: string }
export interface ReadValue { /* today's fields, plus: */ inert: number }

// src/main/browser/settle.ts (147b)
export interface Snapshot {
  dialogs: Array<{ key: string; text: string; buttons: Array<{ label: string; x: number; y: number }> }>
  target: { checked: string | null; value: string | null } | null
  focus: { id: number; label: string; checked: string | null; value: string | null } | null
  invalid: Array<{ id: number; label: string }>
}
export function snapshotScript(element: number | null, point?: { x: number; y: number } | null, mark?: boolean): string
export function effectLines(before: Snapshot, after: Snapshot | null, element: number | null, urlBefore: string, urlAfter: string, pointed?: boolean): string[]
```

`snapshotOf` in `effects.ts` keeps accepting only an answer whose `dialogs` is an array; a snapshot without `invalid` counts as `invalid: []`.

### The fixture `scripts/fixtures/browser-frames/layers.html` (147a)

```html
<!doctype html>
<html><head><meta charset="utf-8"><title>Layers fixture</title>
<style>body{margin:0;font:14px sans-serif}iframe{border:0;width:100%;height:400px;display:block}</style></head>
<body>
<iframe id="app" srcdoc='
<!doctype html><html><head><title>Layers app</title><style>
body{margin:0;font:14px sans-serif}.view{position:absolute;inset:0;background:#fff}
td,th{border:1px solid #eee;padding:4px 8px}.tip{position:absolute;width:0;height:0;overflow:hidden}
</style></head><body>
<div class="view" inert>BEHIND TEXT <button>Behind 1</button><button>Behind 2</button>
<table role="grid" aria-label="Behind grid"><tbody><tr><td>B.ROW</td><td><input type="checkbox" aria-label="Behind box"></td></tr></tbody></table></div>
<div class="view">
<table role="grid" aria-label="Front grid"><thead><tr>
<th><a role="button" id="h1">User ID</a></th><th><a role="button" id="h2">Register Time</a><button aria-hidden="true">Ghost</button></th><th><a role="button" id="h3">Quantity</a></th>
</tr></thead><tbody><tr>
<td><span>USER.A</span></td>
<td><div id="c1" role="checkbox" tabindex="0" aria-checked="false" aria-label="(Blank)" aria-labelledby="h2 c1"><input type="checkbox" tabindex="-1" aria-hidden="true"></div></td>
<td><input id="q" aria-labelledby="h3" aria-invalid="false" value="3"></td>
</tr></tbody></table>
<button id="after">After</button>
<div class="tip" id="tip"></div>
<div style="height:600px"></div><div id="fill"></div>
</div>
<script>
c1.onclick=()=>{const on=c1.getAttribute("aria-checked")!=="true";c1.setAttribute("aria-checked",String(on));c1.firstElementChild.checked=on};
q.onblur=()=>{const bad=isNaN(Number(q.value));q.setAttribute("aria-invalid",String(bad));q.setAttribute("aria-labelledby",bad?"h3 tip":"h3");
tip.textContent=bad?"Your entry of '"+q.value+"' is not an acceptable value for 'Quantity'.":""};
fill.innerHTML=[...Array(320)].map((_,i)=>"<button>Filler "+(i+1)+"</button>").join(" ");
</script></body></html>'></iframe>
</body></html>
```

It has 326 elements in use (3 header buttons, the checkbox, the field, `After`, 320 fillers), 3 inert ones and 2 aria-hidden ones.

## Decisions

Followed as they are: 1591 (numbers from the last `read_page`), 1595 (the `read_page` answer; this slice adds to it and changes its 300-element note), 1602 (a dialog's elements are
listed under it only), 1604 and 1607 (action results; this slice refines "the focused field's value otherwise"), 1606 (no element numbers in an action result).

Asked of waldo on 2026-12-03; released as decisions 1622 (P1) to 1630 (P9), in order:

- **P1** An inert part of the page: elements, grids, dialogs and text are all left out, with one line saying how many elements were left out.
- **P2** More than 300 elements: the ones in view first, then the ones out of view, the list in page order; the cap stays 300.
- **P3** Names come from `aria-labelledby` first; a field shows its value on its line.
- **P4** A field with `aria-invalid="true"` shows in `read_page` (a block after the dialogs) and in the answer of the `click`, `type` or `press_key` that made it invalid.
- **P5** Without an element number: `Value` or `Checked` only when the same field changed; a moved focus prints one `Focus:` line; a click by x/y watches the element under the point.
- **P6** The cut: this slice (147a then 147b) and slice 148, the two slices in parallel.
- **P7** The `read_page` strings of A1, A5, A6, A7 and A8 as approved in the question preview (the one-element form of A1's note follows from it).
- **P8** The action-result strings and their order of B2 as approved in the question preview.
- **P9** The small rules, approved as a set: (1) inert is the attribute on the element or an ancestor in its own document, and an inert frame is neither listed nor read; (2)
  `aria-hidden="true"` removes only the number, without a note; (3) sign-in detection is not changed; (4) the name order of A3, a field never takes its value as name; (5) a field's
  value: A3, cut at 80, shown when empty, a password never; (6) the row label reads field values and is left out in a header row and when the name already ends with it (waldo approved
  "contains it"; the spec narrows it to "equals it or ends with it" so `Line Amount 3` in row `3` keeps its row label); (7) invalid fields only in their block, numbered before the
  cap, at most 20, name and message cut at 300, the message from `aria-errormessage`, else `aria-describedby`; (8) in view first only above 300; (9) `Focus:` only without an element
  number, at most one, never for nothing or the body; (10) the point target of B1; (11) `Invalid:` lines only for fields that became invalid, at most 5.

## Tests (Red first)

147a. `tests/fakes/fakeDom.ts` holds the `FakeNode` class moved out of `tests/browserReadPage.test.ts:166-218`, extended with `id` lookup (`getElementById` on the fake document),
`labels`, `value`, `checked`, `nodeType` and `childNodes` (elements and `FakeText` nodes), a `[inert]` and `[attr]` presence selector, and `runRead(body: FakeNode[]): ReadValue` (the
`gridsOf` helper of line 220, returning the whole value). `tests/browserReadPage.test.ts` imports it.

- `tests/browserLabel.test.ts` L1: `LABEL_HELPERS` compiles inside `(() => { ${LABEL_HELPERS}; return { nameOf, valueOf, rowOf, messageOf, textOf, isInert, isAriaHidden } })()`.
- L2 `nameOf`: a `div role=checkbox aria-label="(Blank)" aria-labelledby="h2 c1"` with `h2` reading `Register Time` gives `Register Time (Blank)`; an id that does not exist is skipped; without `aria-labelledby` the `aria-label` wins; an `input type=checkbox` with `value="on"` and no label gives `''`; an `input type=submit value="Save"` gives `Save`; a text `input value="3"` with `placeholder="Qty"` gives `Qty`; an `input` with `labels[0].innerText = 'Email'` gives `Email`; a 400-character label is cut at 80 with `max` 80 and at 300 with 300.
- L3 `valueOf`: a text input `3` gives `'3'`; an empty one `''`; `type=password` gives `null`; `type=checkbox` gives `null`; a `select` with the second option selected gives that option's text; a `button` gives `null`; a 100-character value is cut at 80.
- L4 `rowOf`: a button in a `th` of a row gives `''`; an element in a row whose first cell holds `<input value="Item">` and whose second holds the text `20001430B` gives `Item`; a row label equal to the name gives `''`; name `User ID USER.A` with row `USER.A` gives `''`; name `Line Amount 3` with row `3` gives `3`.
- L5 `messageOf`: `aria-errormessage="e1"` with `e1` reading `Enter a valid email address.` gives that text; `aria-describedby` is used when there is no `aria-errormessage`; neither gives `''`.
- L6 `textOf`: a body without an inert descendant gives its `innerText`; a body with children `A`, an inert `B`, a `script`, a `display: none` element and `C` (holding `C1` and an inert `C2`) gives `A\nC1`.
- `tests/browserReadInUse.test.ts` R1 (`runRead`): a tree with an inert `div` holding 2 buttons and a grid, and a button outside it: `elements` has 1 entry, `total` 1, `inert` 2, `grids` is empty, and the text lacks the inert div's text.
- R2: a `div role=checkbox aria-checked=false` around an `input type=checkbox aria-hidden=true`: one element, role `checkbox`, state `unchecked`; `inert` is 0.
- R3: an inert `iframe` element: `frames` is empty.
- R4: 310 buttons of which the last 20 are in view (the fake's `getBoundingClientRect` and clip put the first 290 outside): 300 elements, `total` 310, all 20 in view are among them, numbers 1 to 300 follow page order.
- R5: an `input aria-invalid="true" aria-labelledby="h tip"` in 310 elements, itself out of view and last in page order: it is listed, `invalid` true, its name holds the text of `tip`; a 21st invalid element has `invalid` false.
- R6: `registry.labels` (`window[Symbol.for('claunes.read')].labels`) of a field with value `3` is `input "Quantity" in row "USER.A"` (no value).
- `tests/browserReadPage.test.ts` T2 (updated): the `el()` helper gets `value: null, invalid: false, message: ''` and `value()` gets `inert: 0`; an element with `value: '3'` prints `41. textbox "Quantity" value "3" in row "Item" at (363, 826) (frame 1)`; with `value: ''` prints `value ""`.
- T4 (updated): `total: 337` with 300 elements prints `(300 of 337 elements listed, the ones in view first)`; `inert: 486` prints `(486 elements of a part of the page that is switched off were left out)` on the next line; `inert: 1` prints the one-element form; `inert: 1204` prints `1,204`.
- T7 (new): two invalid elements, one with a message: the block `Invalid fields:` stands after the dialog block and before `Frames:`, its two lines are exactly the two of A5, an empty line follows, and neither element is under `Elements:`.
- `tests/browserToolReadPage.test.ts`: the description of `read_page` is the text of A8.

**Mutation 147a (named `M-inert`):** in `READ_PAGE_SCRIPT`, never treat an element as inert. R1 must fail.

147b:

- `tests/browserFocusEffects.test.ts` F1: `snapshotScript(null, { x: 5, y: 6 }, true)` and `snapshotScript(null, { x: 5, y: 6 }, false)` compile; the first contains `Symbol.for('claunes.point')` and `elementFromPoint`; both contain `Symbol.for('claunes.ids')`.
- F2 `effectLines`, no element, no point: focus `{ id: 1, value: '3' }` then `{ id: 1, value: 'abc' }` gives `['Value: "3" -> "abc"']`; focus id 1 then id 2 with label `textbox "Quantity" value "3" in row "Item"` gives `['Focus: textbox "Quantity" value "3" in row "Item"']` and no `Value` line; `before.focus` null then id 2 gives the `Focus` line; `after.focus` null gives no line; the same id and nothing changed gives `[]`.
- F3, with `pointed` true: targets `checked: 'false'` then `'true'` and focus id 1 then id 2 give `['Checked: false -> true', 'Focus: <label>']`; targets changed and the same focus id whose `checked` changed too give only one `Checked` line.
- F4: with `element: 12` a changed focus id gives no `Focus` line.
- F5: `after.invalid` `[{ id: 7, label: 'L7' }, { id: 8, label: 'L8' }]` with `before.invalid` `[{ id: 7, label: 'L7' }]` gives `['Invalid: L8']`; 7 new ones give 5 lines; the order with a dialog, a value and a focus line is dialog, value, focus, invalid.
- F6: a changed address still gives exactly `['Address: <urlAfter>']`.
- F7 `withEffects`: `click { x: 5, y: 6 }` sends `snapshotScript(null, { x: 5, y: 6 }, true)` first and `snapshotScript(null, { x: 5, y: 6 }, false)` after the action; `press_key` sends `snapshotScript(null, null, true)`; `click { element: 3 }` sends `snapshotScript(3, null, true)`; a snapshot answer without `invalid` is accepted.
- `tests/browserEffects.test.ts` (updated): T11's case `element: null` with `focus` `'100'` then `'1007'` becomes focus `{ id: 1, label: '', checked: null, value: '100' }` then the same id with `'1007'`, still `['Value: "100" -> "1007"']`; the password tests of lines 65 to 86 keep their meaning with the new `focus` shape (`focus` is an object without a value, or null).

**Mutation 147b (named `M-same-field`):** in `effectLines`, print the `Value` line of step 3 without comparing the ids. F2 must fail.

## Smoke

The build, server and launch lines of slice 138's Smoke (fixture folder `scripts/fixtures/browser-frames`, port 8765, test copy on 9333, profile `Test-Browser`, a session in a scratch
folder, `CLAUNES_HOME` set on the launch command itself, read with `node scripts/read-window.mjs 9333`). Stop only the smoke's own pid and the http server it started.

147a:

1. `browser call navigate {"url":"http://127.0.0.1:8765/layers.html","waitFor":"USER.A"}`: ends with a line starting `Found "USER.A" after`.
2. `browser call read_page {}`: holds the lines `(300 of 326 elements listed, the ones in view first)` and `(3 elements of a part of the page that is switched off were left out)`; exactly
   one line with `checkbox "Register Time (Blank)" in row "USER.A" [unchecked] at (`; a line starting `<Q>. input "Quantity" value "3" in row "USER.A" at (`; the line
   `grid 1 "Front grid": 1 rows x 3 columns (frame 1)` and no `Behind grid`; nowhere `Behind 1`, `BEHIND TEXT`, `Ghost`, `checkbox "on"` or `in row "User ID"`; a line with `button "After"`.
3. `browser call click {"element":<N>}` with the number of the checkbox line: starts with `Clicked checkbox "Register Time (Blank)" in row "USER.A" at (` and holds `Checked: false -> true`.

147b, after the steps above:

4. `browser call click {"x":<x>,"y":<y>}` with the coordinates of the Quantity line: `Clicked at (<x>, <y>).` then `Focus: input "Quantity" value "3" in row "USER.A"`.
5. `browser call type {"text":"abc"}`: `Typed 3 characters.` then a line starting `Value: "3" -> "` whose new value holds `abc` (where the caret stood decides whether it is `3abc` or `abc3`).
6. `browser call press_key {"key":"Tab"}`: `Pressed Tab.`, a line `Focus: button "After"`, and a line starting `Invalid: input "Quantity Your entry of '` and ending `in row "USER.A"`.
7. `browser call read_page {}`: the block `Invalid fields:` stands before `Frames:` and holds one line with `input "Quantity Your entry of '`.
8. `browser call click {"x":<cx>,"y":<cy>}` with the coordinates of the checkbox line of step 7: holds `Checked: true -> false` and `Focus: checkbox "Register Time (Blank)" in row "USER.A" [unchecked]`.

### Manual steps for waldo

Not blocking. In the real app, on a Business Central sandbox with a card open: `read_page` lists the card's fields with numbers and no line of the list behind it; a quantity of
`abc` followed by Enter answers an `Invalid:` line.

## Files

147a owns `src/main/browser/label.ts`, `tests/fakes/fakeDom.ts`, `tests/browserLabel.test.ts`, `tests/browserReadInUse.test.ts`, `scripts/fixtures/browser-frames/layers.html`; edits
`src/main/browser/readPage.ts` (the script, the two interfaces, `formatRead`), `src/main/browser/toolset/readPage.ts` (the description), `tests/browserReadPage.test.ts`,
`tests/browserToolReadPage.test.ts`. 147b owns `tests/browserFocusEffects.test.ts`; edits `src/main/browser/settle.ts`, `src/main/browser/toolset/effects.ts`,
`tests/browserEffects.test.ts`. Both: their row in `docs/slices/STATUS.md` and one paragraph in `README.md`. No other file; `elements.ts`, `table.ts`, `signIn.ts`, `server.ts`, the tool
files and `src/shared/**` are not touched. Slice 146 (not released) edits `readPage.ts` and `toolset/readPage.ts` too: the queue keeps the two apart.

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass; the named mutation of the part made its test fail and was undone; the smoke steps of the part passed on a test copy; a
`README.md` paragraph per part (`Built-in browser, the page in use (slice 147a)` and `Built-in browser, focus and invalid fields in action results (slice 147b)`) with the try-it line of
the smoke; the part's `STATUS.md` row is `done`; reviewed by `claunes-reviewer`; then landed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (The DOM rules used, `closest`, `inert`, `aria-*` attributes, `labels`, `innerText`, `elementFromPoint`, are web platform; the smoke proves them in the real view.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
