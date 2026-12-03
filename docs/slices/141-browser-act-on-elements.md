---
slice: 141
title: Browser acts on element numbers
parts: 141
depends: 138
owns.141: src/main/browser/elements.ts, src/main/browser/toolset/click.ts, src/main/browser/toolset/type.ts, src/main/browser/toolset/scroll.ts, tests/browserElements.test.ts, tests/browserToolClick.test.ts, tests/browserToolType.test.ts, tests/browserToolScroll.test.ts
edits.141: docs/slices/STATUS.md, README.md
---

# Slice 141: Browser acts on element numbers

`queued`, released by waldo 2026-12-03. Depends on: 138 (the toolset, the fixture, probe checks F-3, F-4, F-5, F-8). Decisions: P1, P2, P6, P7, P9, P11, P12 of
`138-browser-toolset-foundation.md` (decisions 1591-1611). One part. Runs in parallel with 139, 140 and 142: it touches none of their files. Issue #20, root
causes RC3 and RC4.

## Goal

`click`, `type` and `scroll` take the number of an element from the last `read_page`: the element is brought into view first, also inside a frame of the same
site or a scrolling grid, and the click lands on its centre. `scroll` turns the wheel where the model points and says what scrolled, where it is now and
whether it is at an end. Clicking and scrolling by x/y stay.

Out of scope, by name: how the numbers are made (139 writes the registry; this slice only reads it); elements in a frame of another site (P13); what a click
caused (142); the server instructions (143); `press_key`.

## Verified against the code (2026-12-03, dd2ae2c, and slice 138's spec)

| Fact | Where | Consequence |
|---|---|---|
| `click` takes `x` and `y` only; outside the page: `Coordinates must be inside the 1280x<h> page.`; then two frames, the pointer, three mouse events, 100 ms | `src/main/browser/tools.ts:132-145`; after 138 `toolset/click.ts` with `clickAt` in `toolset/shared.ts` | The x/y path stays word for word; the element path ends in the same `clickAt`. |
| `type` inserts text into whatever has the focus | `tools.ts:146-151`; `toolset/type.ts` | B3 adds the element. |
| `scroll` wheels at the fixed point (640, 400), waits two frames and reports the top window's `scrollX`, `scrollY` | `tools.ts:161-169`; `toolset/scroll.ts` | On the fixture the point is below the grid: nothing scrolled and it still said `Scrolled.` (reproduced 2026-12-03 in 0.20.1). B4, B5. |
| `click`, `type` and `press_key` carry `effects: true`; the registry C1 (`elements`, `labels`, `frames`), the label C2, page coordinates C3 | `docs/slices/138-browser-toolset-foundation.md` B1, Contracts | Keep `effects: true` on `click` and `type`. This slice reads C1 and never writes it. |
| A click at frame box plus inner centre lands; a wheel at a point scrolls the container under it; `scrollIntoView` across a frame works; `elementFromPoint` sees a lid | SDK-FACTS "Built-in browser (slice 138)", F-3, F-4, F-5, F-8 | Step 0: read those bullets. One of them failed: this slice is blocked. |
| The per-tool tests moved by 138 | `tests/browserToolClick.test.ts`, `tests/browserToolType.test.ts`, `tests/browserToolScroll.test.ts` | Edited here; the x/y tests stay, the scroll report assertions change (T10). |

## Behaviour

### B1. Finding an element (`src/main/browser/elements.ts`)

`locateScript(n, check)` is an async IIFE evaluated in the top context with `awaitPromise: true, returnByValue: true`. `n` is a number checked by the caller.

1. `reg = window[Symbol.for('claunes.read')]`, `el = reg && reg.elements[n - 1]`; none: `{ kind: 'none' }`. `!el.isConnected`: `{ kind: 'gone' }`.
2. `el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })`, then two animation frames.
3. `x, y`: the page coordinates (C3) of its rect's centre, rounded. Outside `0 <= x < innerWidth`, `0 <= y < innerHeight` of the top window: `{ kind: 'outside' }`.
4. Only when `check`: in the element's own document, `hit = elementFromPoint(local centre)`. It passes when `hit === el`, `el.contains(hit)`,
   `hit.contains(el)`, or `hit` is, or is inside, one of `el.labels`. Then, for every frame element `f` up the chain, in `f`'s document: `elementFromPoint` at
   the point's coordinates in that document must be `f`. The first level that does not pass gives `{ kind: 'covered', by }` with `by` describing its `hit`:
   when `hit.closest('[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]')` exists, that element as
   `<role attribute or tag> "<aria-label, else its cleaned text cut at 40>"`; else `hit` as `<role attribute or tag> "<name>"` with `name` the first non-empty
   of `aria-label`, `innerText`, `value`, `placeholder`, `title`, cleaned, cut at 80; without a name just `<role attribute or tag>`. No `hit` at all: `nothing`.
5. `{ kind: 'ok', x, y, label: reg.labels[n - 1] || 'element ' + n }`.

`locate(page, element, check)`: `element` not an integer of at least 1: the `none` text with the value as given. Else it evaluates the script (an exception or
no value counts as `none`) and maps:

| kind | Text (all `isError`) |
|---|---|
| `none` | `There is no element <n>. Read the page first.` |
| `gone` | `Element <n> is no longer on the page. Read the page again.` |
| `outside` | `Element <n> could not be brought into view.` |
| `covered` | `Element <n> is covered by <by>. Close it or click by coordinates.` |

### B2. `click` (`toolset/click.ts`)

Schema `{ x: z.number().optional(), y: z.number().optional(), element: z.number().optional() }`, description (P11): `Click an element by its number from the last
read_page (it is brought into view first), or a point of the page in CSS pixels from its top left (x 0 to 1279, y 0 to the page height minus 1).`

`hasElement = input.element !== undefined`, `hasPoint = input.x !== undefined || input.y !== undefined`. Both: `fail('Give an element or x and y, not both.')`.
Neither: `fail('Give an element or x and y.')`. Point: today's path, word for word. Element: `locate(page, element, true)`; an error is the result; else
`clickAt(page, ctx.pages, x, y)` and `Clicked <label> at (<x>, <y>).`

### B3. `type` (`toolset/type.ts`)

Schema `{ text: z.string(), element: z.number().optional() }`, description (P11): `Type text into the field that has the focus, or into the element with this number
from the last read_page (it is clicked first).` The length check comes first, as today. With `element`: `locate(page, element, true)`, an error is the result;
`clickAt`; `Input.insertText`; `Typed <n> characters into <label>.` Without: as today.

### B4. `scroll` (`toolset/scroll.ts`)

Schema `{ dy: z.number(), dx: z.number().optional(), element: z.number().optional(), x: z.number().optional(), y: z.number().optional() }`, description (P11): `Turn
the mouse wheel by dy pixels (down is positive), and dx sideways, over an element by its number, over a point (x, y), or over the middle of the page. The answer
names what scrolled and where it is now.`

1. Today's check first: `Scroll by at most 5,000 pixels.`
2. The point. `element` together with `x` or `y`: `fail('Give an element or x and y, not both.')`. `element`: `locate(page, element, false)` (no covered check), an
   error is the result. `x` or `y` given: both must be numbers with `0 <= x < 1280`, `0 <= y < page.pageHeight`, else
   `fail('Coordinates must be inside the 1280x<h> page.')`. Neither: `(640, Math.round(page.pageHeight / 2))`.
3. `before` = evaluate `chainScript(x, y)` (`returnByValue`); `press(page, 'mouseWheel', { x, y, deltaX: dx, deltaY: dy })`; `frames(page)`; `after` = evaluate
   `CHAIN_AFTER_SCRIPT`. An evaluate that fails or answers no object counts as `{ closed: false, entries: [] }` and `[]`.
4. `{ text: scrollReport(before.entries, after, dx, dy, x, y, before.closed) }`.

### B5. The scroll chain and its report (`elements.ts`)

`chainScript(x, y)`: start in the top document with `doc.elementFromPoint`; while the element is an `iframe`/`frame` with a readable `contentDocument`,
continue in that document with the point moved by the frame's content box; a frame that is not readable sets `closed: true` and stops there. From the element
found, walk `parentElement` to the document, then on through `frameElement` to the top. Collect, innermost first: every element whose computed `overflowX` is
`auto` or `scroll` with `scrollWidth > clientWidth`, or the same for `Y` and height; and, at the end of each document, that document's `scrollingElement`. The
collected elements are stored at `window[Symbol.for('claunes.scroll')]`; returned is `{ closed, entries }`, each entry
`{ what, left, top, maxLeft, maxTop }` with `left`/`top` the rounded `scrollLeft`/`scrollTop` and `maxLeft = scrollWidth - clientWidth`,
`maxTop = scrollHeight - clientHeight` (for a `scrollingElement`: against the window's `innerWidth`/`innerHeight`), never under 0.

`what`: for an element `<role attribute or tag> "<aria-label>"`, without an `aria-label` just `<role attribute or tag>`; for the top document `the page`; for
a frame's document `the page of frame <n>`. An element in a frame gets ` (frame <n>)` appended. `<n>` is the 1-based index of the innermost frame element in
`window[Symbol.for('claunes.read')].frames`; when the registry does not hold it, the suffix is left out and the frame's document reads `the page of a frame`.

`CHAIN_AFTER_SCRIPT`: for each stored element, in order, `{ left, top, maxLeft, maxTop }` measured again, or `null` when it is no longer connected.

`scrollReport(before, after, dx, dy, x, y, closed)`:

1. `i` = the first index whose `after[i]` is not null and differs from `before[i]` in `left` or `top`. Found: `Scrolled <what> to (<left>, <top>) of (<maxLeft>,
   <maxTop>).` with the values of `after[i]`, plus the end notes.
2. Else `i` = the first index with (`dx !== 0` and `maxLeft > 0`) or (`dy !== 0` and `maxTop > 0`): the same sentence with `before[i]`'s values, plus the end
   notes (it was already at its end).
3. Else, when `closed`: `The wheel turned over a frame that is not readable.`
4. Else: `Nothing scrolled at (<x>, <y>).`

End notes, appended in this order, each with a leading space: `dx > 0 && left >= maxLeft`: `At the right end.`; `dx < 0 && left <= 0`: `At the left end.`;
`dy > 0 && top >= maxTop`: `At the bottom.`; `dy < 0 && top <= 0`: `At the top.`

## Interfaces

```ts
// src/main/browser/elements.ts
export type Located = { ok: true; x: number; y: number; label: string } | { ok: false; text: string }
export function locateScript(n: number, check: boolean): string
export function locate(page: Page, element: unknown, check: boolean): Promise<Located>
export interface ScrollEntry { what: string; left: number; top: number; maxLeft: number; maxTop: number }
export type ScrollSpot = { left: number; top: number; maxLeft: number; maxTop: number } | null
export function chainScript(x: number, y: number): string
export const CHAIN_AFTER_SCRIPT: string
export function scrollReport(before: ScrollEntry[], after: ScrollSpot[], dx: number, dy: number, x: number, y: number, closed: boolean): string
```

## Decisions

P1, P2 (type on an element), P6, P7, P9, P11 and rules 7, 8, 9 and 10 of P12 in `138-browser-toolset-foundation.md`. Two wordings follow P7's pattern for a case
the previews did not show and are worth waldo's eye at review: `the page of frame <n>` / `the page of a frame` for a frame's own document, and `nothing` for a
point with no element under it.

## Tests (Red first)

- `tests/browserElements.test.ts` T1: `locateScript(12, true)`, `locateScript(12, false)`, `chainScript(400, 250)` and `CHAIN_AFTER_SCRIPT` each compile (`new Function('return ' + s)`); the first holds `Symbol.for('claunes.read')`, `scrollIntoView` and `12`, the chain script `Symbol.for('claunes.scroll')`, `400` and `250`.
- T2: `locate(page, 12, true)` with the evaluate answering `{ kind: 'ok', x: 436, y: 342, label: 'checkbox "Register Time" in row "USER.J"' }` gives `{ ok: true, x: 436, y: 342, label }` and sent one evaluate with `awaitPromise: true`.
- T3: answers `none`, `gone`, `outside`, `{ kind: 'covered', by: 'dialog "Confirm"' }` give the four texts of B1's table with `12`; an exception gives the `none` text; `locate(page, 0, true)`, `1.5`, `'3'` give `There is no element <value>. Read the page first.` and send nothing.
- T4 `scrollReport`: before `[{ what: 'region "grid scroller" (frame 1)', left: 0, top: 0, maxLeft: 5281, maxTop: 21 }, { what: 'the page', left: 0, top: 0, maxLeft: 0, maxTop: 1600 }]`, after first `left: 3000`, `dx: 3000`: `Scrolled region "grid scroller" (frame 1) to (3000, 0) of (5281, 21).`
- T5: after `left: 5281`: the same with `(5281, 0)` and ` At the right end.`; nothing changed with before `left: 5281`: the same sentence (rule 2).
- T6: `dy: 600`, only the second entry changed to `top: 600`: `Scrolled the page to (0, 600) of (0, 1600).`; `dy: -600` ending at `top: 0`: ` At the top.`; `dx: -1, dy: 5000` ending at `left: 0, top: 1600`: ` At the left end. At the bottom.`
- T7: no entry scrollable on the wheel's axis: `Nothing scrolled at (640, 400).`; the same with `closed: true`: `The wheel turned over a frame that is not readable.`; an `after` entry of `null` is skipped.
- `tests/browserToolClick.test.ts` (edit) T8: `click { element: 12 }` on a shown page, locate answering ok at (436, 342): the sent commands are, in order, the re-zoom frame wait, the evaluate of `locateScript(12, true)`, the two-frame evaluate, the pointer evaluate, `mouseMoved`, `mousePressed`, `mouseReleased` at (436, 342); the text is `Clicked checkbox "Register Time" in row "USER.J" at (436, 342).`
- T9: `click { element: 12 }` with locate answering `covered` gives the covered text and sends no `Input.dispatchMouseEvent`; `click {}` gives `Give an element or x and y.`; `click { element: 1, x: 5 }` gives `Give an element or x and y, not both.`; the description equals B2's text; `effects` is still true.
- `tests/browserToolScroll.test.ts` (edit) T10: page height 1000, `scroll { dy: 600 }`: the wheel is sent at `{ x: 640, y: 500, deltaX: 0, deltaY: 600 }`, between an evaluate of `chainScript(640, 500)` and one of `CHAIN_AFTER_SCRIPT`, and the text is `scrollReport` of the two scripted answers.
- T11: `scroll { dy: 0, dx: 3000, element: 12 }` evaluates `locateScript(12, false)` and wheels at its point; `{ dy: 1, element: 1, y: 5 }` gives the `not both` text; `{ dy: 1, x: 5 }` and `{ dy: 1, x: 1280, y: 5 }` give `Coordinates must be inside the 1280x800 page.`; `{ dy: 5001 }` still gives `Scroll by at most 5,000 pixels.`; chain evaluates that reject give `Nothing scrolled at (640, 400).`
- `tests/browserToolType.test.ts` (edit) T12: `type { text: 'abc', element: 3 }` with locate ok and label `textbox "Quantity"` sends the three mouse events, then `Input.insertText { text: 'abc' }`, and answers `Typed 3 characters into textbox "Quantity".`; a locate error is the result and nothing is inserted; over 10,000 characters is refused before any evaluate; the description equals B3's text.

**Mutation (named `M-covered`):** in `locate`, treat `covered` as `ok` (use the point the script would have clicked: return `{ ok: true, x: 0, y: 0, label: '' }`). T9 must fail.

## Smoke

The build, server and launch lines of slice 138's Smoke. Results are read with `node scripts/read-window.mjs 9333`; the page with
`node scripts/eval-window.mjs 9333 '<expression>' 8765`.

1. `browser call navigate {"url":"http://127.0.0.1:8765/"}`, wait 3 s, then seed the registry: `browser call run_javascript {"code":"<SEED of 138 contract C4>"}` answers `13`.
2. `browser call click {"element":13}`: `Clicked element 13 at (<x>, <y>).` with both inside 1280 x the page height; the page expression `document.getElementById("app").contentDocument.querySelectorAll("tbody input")[9].checked` is `false`.
3. `browser call click {"element":2}`: `Element 2 is covered by note "Lid". Close it or click by coordinates.`; `document.getElementById("app").contentWindow.clicks` holds no `cov`.
4. `browser call type {"element":3,"text":"7"}`: `Typed 1 characters into element 3.`; `document.getElementById("app").contentDocument.getElementById("qty").value` holds a `7`.
5. `browser call scroll {"dy":0,"dx":5000,"element":13}`: matches `Scrolled region "grid scroller" \(frame 1\) to \(\d+, \d+\) of \(\d+, \d+\)\. At the right end\.` (the suffix `(frame 1)` shows because the seed holds the frames).
6. `browser call scroll {"dy":600}`: starts with `Scrolled the page to (0, 600) of (0, `.
7. `browser call click {}`: `Give an element or x and y.`; `browser call click {"element":99}`: `There is no element 99. Read the page first.`

### Manual steps for waldo

- M1 (after 139 has landed too): in the installed app, on Business Central page 119 a session reads the page, clicks a checkbox by its number and the box flips.

## Files

Owned: the frontmatter (the three `toolset` files and the three per-tool tests were created by 138 and pass to this slice). `README.md`: one line in the
browser paragraph.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the smoke passed; `M-covered` made T9 fail and was reverted; README and the STATUS row updated;
`claunes-reviewer` returned LAND; landed with `Slice 141:` in the title, the PR body naming issue #20 without closing it.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision; the two wordings named under Decisions follow P7 and are flagged for review.
- [x] Nothing in the spec needs Electron behaviour that `docs/SDK-FACTS.md` does not record after slice 138 (F-3, F-4, F-5, F-8).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
