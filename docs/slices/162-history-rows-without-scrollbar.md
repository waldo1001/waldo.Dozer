---
slice: 162
title: Message history: measure without the scrollbar
depends: 159
notWith:
owns.162: tests/chatCaretMirror.test.ts
edits.162: src/renderer/src/chat/caretRow.ts
---

# Slice 162: Message history: measure without the scrollbar

`queued`, released by waldo 2026-12-10 (P1-P3 = decisions 1854-1856). Depends on: 159 (done). Decisions: 1814 (P2), 1822 (P10). Owns: `tests/chatCaretMirror.test.ts`. One part, renderer only.

## Goal

In a full message box that shows a scrollbar taking space (Windows, or macOS with "Show scroll bars: Always"), Arrow Up on the second visual
line moves the caret up instead of recalling an earlier message, and Arrow Down on the line before the last moves down instead of going
forward. The first/last-line check then measures the text at the width the text really has.

Out of scope, by name: decision 1818 (an edit to a recalled entry is still dropped, waldo 2026-12-10: leave as is); the history rules of
slice 159; the composer's other mirrors (`.composer-mirror`, `.composer-ghost`); the guide and the changelog.

## Verified against the code (2026-12-10, e5c1143)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `caretRows(area, pos)` copies `COPIED` from `getComputedStyle(area)` onto a hidden `div`, including `boxSizing`, `width`, the paddings and the four border widths | `src/renderer/src/chat/caretRow.ts:8-37` | The mirror's width includes the textarea's scrollbar |
| The textarea is `width: 100%`, `box-sizing: border-box`, `border: 0`, `padding: 4px 8px`, `max-height: 220px`, overflow default (`auto`) | `src/renderer/src/chat/chat.css:641-651` | Above 220px a scrollbar appears; where it takes space, the text is narrower than the copied `width` |
| `clientWidth` of an element is its padding box width without border and without a scrollbar | CSSOM View, `Element.clientWidth` | Width `clientWidth` with `box-sizing: border-box` and zero borders gives the mirror exactly the textarea's text width |
| `rowFlags` compares marker tops; only their differences matter | `caretRow.ts:4-6` | Zero borders on the mirror do not change the result |
| The only caller is the Composer's Arrow Up/Down branch: `caretRows(el, el.selectionStart)` | `src/renderer/src/chat/Composer.tsx:319` | No caller changes |
| Renderer tests run without a DOM (node environment) | `tests/chatCaretRow.test.ts` imports only the pure `rowFlags` | The style mapping becomes a pure function the test calls |
| Slice 158a's smoke sent real keys through CDP `Input.dispatchKeyEvent`; a synthetic `KeyboardEvent` does not move the caret | 158a coder report (landed bb6f3a3); `docs/slices/159-message-history.md:212-214` | The smoke uses a real Arrow Down to reach the start of the second row |

## Behaviour

1. **`mirrorStyle(source, clientWidth)`** (new, exported, pure, `caretRow.ts`): returns a `Record<string, string>` with every name of `COPIED`
   taken from `source` (missing → `''`), then overrides: `width` = `` `${clientWidth}px` ``, `boxSizing` = `'border-box'`, `borderTopWidth`,
   `borderRightWidth`, `borderBottomWidth`, `borderLeftWidth` = `'0px'`. The paddings and the font properties stay as copied.
2. **`caretRows`** (`caretRow.ts`) builds the mirror from `mirrorStyle(getComputedStyle(area) as unknown as Record<string, string>, area.clientWidth)`
   instead of the loop over `COPIED`. Everything else in `caretRows` (position, visibility, `white-space: pre-wrap`, `overflow-wrap: break-word`,
   the zero-width-space marker, `finally` remove) stays as it is.
3. A box without a scrollbar, or with an overlay scrollbar (the macOS default), measures as before: there `clientWidth` equals the copied width.

## Interfaces

```ts
// src/renderer/src/chat/caretRow.ts
/** Slice 162: the mirror's style, sized to the textarea's text width (`clientWidth`, so a scrollbar is left out). Pure. */
export function mirrorStyle(source: Readonly<Record<string, string>>, clientWidth: number): Record<string, string>
// rowFlags and caretRows: signatures unchanged
```

No change to `src/shared/contracts.ts`, the IPC, the preload or the main process.

## Decisions

Follows: 1814 (P2 of 159: when Up/Down step), 1822 (P10 of 159: visual rows, measured in the DOM), 1818 (unchanged, see below).

- **P1** Changelog: no line; slice 159 is not released yet, so no user had the bug. The guide does not change. (waldo, 2026-12-10)
- **P2** Decision 1818 stays as it is; no slice for it. (waldo, 2026-12-10)
- **P3** Cut: its own slice, one part. (waldo, 2026-12-10)

## Tests (Red first)

In the new file `tests/chatCaretMirror.test.ts`, with `src = { boxSizing: 'border-box', width: '500px', paddingLeft: '8px', paddingRight: '8px',
paddingTop: '4px', paddingBottom: '4px', borderLeftWidth: '1px', borderRightWidth: '1px', borderTopWidth: '1px', borderBottomWidth: '1px',
fontSize: '13px', lineHeight: '18px', fontFamily: 'system-ui' }`:

- M1 `mirrorStyle(src, 483).width` is `'483px'` (not `'500px'`).
- M2 `mirrorStyle(src, 483).boxSizing` is `'border-box'`, also when `src.boxSizing` is `'content-box'`.
- M3 the four border widths of `mirrorStyle(src, 483)` are `'0px'`.
- M4 `paddingLeft`, `paddingRight`, `fontSize`, `lineHeight` and `fontFamily` equal the source values.
- M5 a name of `COPIED` missing from the source (`letterSpacing`) is `''`.
- M6 the result has exactly the keys of `COPIED` (no extra key): compare `Object.keys(mirrorStyle(src, 483)).sort()` with the expected list of the 20 names.

`tests/chatCaretRow.test.ts` (the five `rowFlags` cases) stays unchanged and green.

**Mutation:** in `mirrorStyle`, take `width` from the source instead of `clientWidth`. M1 must fail.

## Smoke

`scripts/build-app-copy.sh --adhoc`, then `scripts/smoke.sh <port>` with a scratch `CLAUNES_HOME` set on the command itself, the fake SDK,
`Test-*` profile and account, the session setup of slice 159's smoke (`docs/slices/159-message-history.md`, the block that sends `first` and
`second` and defines `T`, `K` and the value setter).

1. Force a scrollbar that takes space in the test copy:
   `E "(() => { const s = document.createElement('style'); s.textContent = '.chat .composer textarea::-webkit-scrollbar { width: 16px }'; document.head.appendChild(s); return true })()"`.
2. Set the value to `'word '.repeat(300)` with the setter (the box reaches 220px and shows the 16px scrollbar); check
   `$T.scrollHeight > $T.clientHeight` and `$T.offsetWidth - $T.clientWidth >= 15` → both `true`.
3. `t.setSelectionRange(0, 0)`, then one **real** Arrow Down through CDP `Input.dispatchKeyEvent` (as slice 158a's smoke): the caret moves to
   the start of the second visual row; record `p = t.selectionStart` (`p > 0`), the value is unchanged. Then `t.setSelectionRange(p + 4, p + 4)`,
   a position inside the second row. (Corrected after landing: the row start itself measures as row 1 because of the marker, a slice 159
   defect found in the review of 162 and left for a follow-up; with the caret there Arrow Up recalls at either width, so it cannot show this fix.)
4. One **real** Arrow Up through CDP: the value is still `'word '.repeat(300)` (no recall of `second`) and `t.selectionStart < p`.
5. With the caret at 0, a real Arrow Up recalls `second` (unchanged behaviour).

Stop the copy with the pid smoke printed (`kill <PID>`), never anything else.

**Manual steps (optional, waldo):** on the Mac with System Settings > Appearance > Show scroll bars = Always, in a test copy, fill the message
box past its height and press Arrow Up on the second line: the caret moves up, no earlier message comes back.

## User guide and changelog

Nothing visible to the user. (P1: no changelog line, no guide change.)

## Files

- Owned: `tests/chatCaretMirror.test.ts`.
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
