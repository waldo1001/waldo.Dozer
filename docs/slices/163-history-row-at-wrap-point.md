---
slice: 163
title: Message history: the right row at a wrap point
depends: 162
notWith:
owns.163: tests/chatCaretMarker.test.ts
edits.163: src/renderer/src/chat/caretRow.ts
---

# Slice 163: Message history: the right row at a wrap point

`queued`, released by waldo 2026-12-10 (P1-P4 = decisions 1857-1860). Depends on: 162 (done). Decisions: 1814, 1822 (slice 159), 1854-1856 (slice 162). Owns: `tests/chatCaretMarker.test.ts`.
One part, renderer only.

## Goal

In a long message that wraps, Arrow Up with the caret at the start of the second visual row, or in the middle of a word that wrapped as a
whole to the second row, moves the caret up instead of recalling an earlier message; Arrow Down at the same kind of spot on the row before
the last moves down instead of going forward. The first/last-row check then measures the caret where the textarea draws it.

Out of scope, by name: the history rules of slice 159 (decisions 1813-1830, including 1818); the scrollbar width of slice 162 (`mirrorStyle`
stays as it is); the composer's other mirrors (`.composer-mirror`, `.composer-ghost`); the guide and the changelog.

## Verified against the code (2026-12-10, 8793a4a)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `topAt(p)` sets the mirror's text to `value.slice(0, p)` and appends a span holding a zero-width space; its `offsetTop` is the row | `src/renderer/src/chat/caretRow.ts:59-65` | The mirror only ever holds the text up to the caret |
| `caretRows` measures `start = topAt(0)`, `caret = topAt(pos)`, `end = topAt(value.length)` and passes them to `rowFlags` | `caretRow.ts:66` | Only the `caret` and `start` measurements change meaning; `end` keeps the zero-width marker at the end of the full text |
| At the start of a soft-wrapped row, `value.slice(0, p)` ends in the space that hangs at the end of the row before; the marker stays on that row, while the textarea draws the caret at the start of the next row | slice 162 coder, in-page check: `'word '.repeat(300)`, a real Arrow Down from 0 gave caret 85, and `topAt(85)` reported row 1 at both widths; confirmed by the 162 reviewer (UAX #14 rule LB7: no break before a zero-width space) | Arrow Up there recalls today: the defect this slice fixes |
| With only the text up to the caret, a word that wrapped as a whole to the next row is cut at the caret; its first letters can still fit on the row before | reasoning from `caretRow.ts:60` (not yet observed in the app) | The smoke shows it before the change (step 4) |
| `rowFlags` only compares tops (`< 1` px) | `caretRow.ts:4-6` | No change to `rowFlags` |
| `mirrorStyle` (slice 162) sizes the mirror to `clientWidth` | `caretRow.ts:31-42, 48` | Kept as it is |
| The only caller is the Composer's Arrow Up/Down branch, `caretRows(el, el.selectionStart)` | `src/renderer/src/chat/Composer.tsx:319` | No caller changes |
| A textarea's `value` uses `\n` for line breaks | HTML standard, the textarea value normalises line breaks to LF | A newline at the caret is one character |
| Renderer tests run without a DOM | `tests/chatCaretRow.test.ts`, `tests/chatCaretMirror.test.ts` call pure functions only | The split of the text becomes a pure function the tests call |
| Slice 162's smoke used real keys through CDP `Input.dispatchKeyEvent` | 162 coder report; `docs/slices/162-history-rows-without-scrollbar.md`, Smoke | The same here |

## Behaviour

1. **`markerParts(value, pos)`** (new, exported, pure, `caretRow.ts`) splits the full text for one measurement:
   - `pos < value.length`: `marked` is the character at `pos`, a whole code point (two UTF-16 units when `value.charCodeAt(pos)` is a high
     surrogate, 0xD800-0xDBFF, followed by a low surrogate); `before = value.slice(0, pos)`; `after = value.slice(pos + marked.length)`.
   - `pos >= value.length` (also an empty value): `marked = '​'` (zero-width space), `before = value`, `after = ''`.
2. **`topAt(p)`** in `caretRows` (`caretRow.ts`) fills the mirror with three nodes in this order: a text node `before`, a `span` whose text is
   `marked`, a text node `after`; it returns the span's `offsetTop`. The mirror thus always holds the full text, so it wraps exactly as the
   textarea.
3. **A wrap point counts as the start of the next row (P1).** That follows from rule 2: the character at the caret is the first character of
   the next row. After End on row 1 (where the textarea draws the caret at the end of row 1) the same index also counts as the next row; Arrow
   Up then moves the caret first, the next Arrow Up recalls.
4. `caretRows`'s calls stay `start = topAt(0)`, `caret = topAt(pos)`, `end = topAt(value.length)`; `rowFlags`, `mirrorStyle`, the mirror's
   position, visibility, `white-space: pre-wrap`, `overflow-wrap: break-word` and the `finally` remove stay as they are.

## Interfaces

```ts
// src/renderer/src/chat/caretRow.ts
/** Slice 163: the full text split around the character at `pos` (a zero-width space past the end), for one row measurement. Pure. */
export function markerParts(value: string, pos: number): { before: string; marked: string; after: string }
// rowFlags, mirrorStyle and caretRows: signatures unchanged
```

No change to `src/shared/contracts.ts`, the IPC, the preload or the main process.

## Decisions

Follows: 1814 and 1822 (slice 159: visual rows, Up on the first row, Down on the last), 1854-1856 (slice 162).

- **P1** A caret exactly on a soft-wrap point counts as the start of the next row (as after a click, Home or Arrow Down); after End on the row
  before, the first Arrow Up moves the caret and the next one recalls. (waldo, 2026-12-10)
- **P2** Scope: also the caret in the middle of a word that wrapped as a whole; the mirror gets the full text with a marker around the
  character at the caret. (waldo, 2026-12-10)
- **P3** User texts: no changelog line and no guide change; slice 159 is not released yet. (waldo, 2026-12-10)
- **P4** Cut: one part, renderer only. (waldo, 2026-12-10)

## Tests (Red first)

In the new file `tests/chatCaretMarker.test.ts`:

- C1 `markerParts('abc def', 4)` is `{ before: 'abc ', marked: 'd', after: 'ef' }`.
- C2 `markerParts('abc', 3)` is `{ before: 'abc', marked: '​', after: '' }`.
- C3 `markerParts('', 0)` is `{ before: '', marked: '​', after: '' }`.
- C4 `markerParts('a\nb', 1)` is `{ before: 'a', marked: '\n', after: 'b' }`.
- C5 `markerParts('x😀y', 1)` is `{ before: 'x', marked: '😀', after: 'y' }` (the emoji is two UTF-16 units).
- C6 `markerParts('abc', 0)` is `{ before: '', marked: 'a', after: 'bc' }`.
- C7 for `value = 'word '.repeat(10)` and every `pos` from 0 to `value.length`: `before + marked + after` equals `value` when `pos < value.length`,
  and `before` equals `value` with `marked` `'​'` when `pos === value.length`.

`tests/chatCaretRow.test.ts` and `tests/chatCaretMirror.test.ts` stay unchanged and green.

**Mutation:** in `markerParts`, return `marked = '​'` and `after = ''` for every `pos` (today's behaviour). C1 must fail.

## Smoke

`scripts/build-app-copy.sh --adhoc`, then `scripts/smoke.sh <port>` with a scratch `CLAUNES_HOME` set on the command itself, the fake SDK, a
`Test-*` profile and account, and the session setup of slice 159's smoke (`docs/slices/159-message-history.md`: the block that sends `first`
and `second` and defines `E`, `T`, `K` and the value setter). Keys are **real** keys through CDP `Input.dispatchKeyEvent`, as in slice 162.

Run steps 1-4 twice: first on a test copy built from `origin/main` before the change (Red in the app, record the results), then on the copy
with the change.

1. Set the value to `'word '.repeat(60)` with the setter (several rows, no scrollbar).
2. `t.setSelectionRange(0, 0)`, a real Arrow Down: record `p = t.selectionStart` (`p > 0`, the start of row 2); value unchanged.
3. With the caret at `p`, a real Arrow Up. Before: the value becomes `second` (the defect). After: the value is unchanged and `t.selectionStart < p`.
4. Mid-word: for `k` = 1, 2, 3, put the caret at `p + k` and press a real Arrow Up; record per `k` whether `second` came back. After: no
   recall for any `k`, the value is unchanged and `t.selectionStart < p`. (Before: record what happens; a recall for some `k` confirms the
   mid-word case of P2.)
5. After only: with the caret at 0, a real Arrow Up recalls `second` (unchanged behaviour).

Stop the copy with the pid smoke printed (`kill <PID>`), never anything else.

**Manual steps (optional, waldo):** in a test copy, type a message long enough to wrap, click at the very start of the second line and press
Arrow Up: the caret moves up; nothing earlier comes back.

## User guide and changelog

Nothing visible to the user. (P3: no changelog line, no guide change.)

## Files

- Owned: `tests/chatCaretMarker.test.ts`.
- Edits: `src/renderer/src/chat/caretRow.ts` (rules 1 and 2), `docs/slices/STATUS.md` (own row, at landing).

## Done when

README rules, the `STATUS.md` row `done`, the review by `claunes-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
