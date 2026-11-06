---
slice: 43
title: Backtick formatting in the composer and sent messages
parts: 43a, 43b
depends: 07, 32, 36, 42b
owns.43a: src/renderer/src/chat/backticks.ts, src/renderer/src/chat/UserText.tsx, tests/chatBackticks.test.ts, tests/chatUserText.test.ts
edits.43a: src/renderer/src/chat/MessageList.tsx, src/renderer/src/chat/chat.css, README.md, docs/slices/STATUS.md, docs/slices/README.md
owns.43b: src/renderer/src/chat/ComposerMirror.tsx, tests/chatComposerMirror.test.ts
edits.43b: src/renderer/src/chat/Composer.tsx, src/renderer/src/chat/chat.css, README.md, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 43: Backtick formatting in the composer and sent messages

`now`, released by waldo 2026-11-06 (decisions 295-312, P1-P18 in order). Depends on: 07, 32, 36, 42b (all done). Decisions: 76, 124, 197, 198, 241, 256, 282, 295-312. Owns: see the frontmatter. Renderer only.

waldo's request (verbatim): "Ik zou beter met de backtick \"`\" willen kunnen werken. In claude krijg je een mooie markup. ook als je er drie zet, gaat hij in het chat ook reeds een aparte section maken waar je de tekst in kan zeten."

## Goal

While typing in a chat's composer, `` `code` `` shows as inline code and three backticks open a visible code section at once, in which Enter adds a line. After sending, the user's own message shows the same inline code and code blocks instead of raw backticks, also in restored sessions and the Archive.

Out of scope, by name: hiding the backticks in the composer and a monospace font in the composer (P2, P3: both need a real editor); bold, lists, headings, tables and links in the user's message (P5); syntax colours in the composer (P7); a Run button on the user's blocks (P6); clickable paths in the user's inline code (P11); inserting the closing fence (P9); `~~~` fences, backslash escapes and multi-line inline code (P10); a Tab key in blocks (P13); any change to the text that is sent or stored; any change in `src/main`, `src/preload` or `src/shared`; `Markdown.tsx`.

## Verified against the code (2026-11-06, origin/main f3221dd)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The composer is a plain `<textarea>`, controlled by the draft | `Composer.tsx:154-157`, `:37` | It cannot style part of its text. A mirror layer sits behind it (43b), the textarea stays the input |
| Enter sends unless Shift is held or an IME composes; the slash menu handles keys first | `Composer.tsx:169-193` | 43b adds one check after line 191; the menu keeps priority |
| The textarea grows to its `scrollHeight`, 220 px at most, then scrolls | `Composer.tsx:68-73`; `chat.css:603-613` | The mirror follows height, width and scroll position |
| The textarea's font is inherited, its padding `4px 0`; `.chat` sets 15 px, line-height 1.6 | `chat.css:603-613`, `:23-24` | Mirror and textarea share font, line height and padding; any difference moves the caret away from the text |
| The composer has padding `10px 12px 10px 16px` and `position: relative` | `chat.css:590-599`, `:827-829` | Room for an 8 px wider field |
| One hint line exists above the field, used by the slash menu's argument hint | `Composer.tsx:52,153`; `chat.css:890-893` | The code block hint reuses it (P12) |
| `draftStore.setSelection` does not notify listeners | `drafts.ts:79-83` | `useDraft` does not re-render on a caret move; the hint needs local caret state in `Composer` |
| The composer draft restores the caret on mount, `setSelectionRange` is called programmatically | `Composer.tsx:59-66,76-83` | The local caret state is also set there and on focus |
| A user message is one text node in a `pre-wrap` div | `MessageList.tsx:48`; `chat.css:86-89` | 43a replaces that line with `<UserText>`, keeping the class |
| `MessageList` is shared by live chats and the Archive (`ChatPane ... readOnly`) | `MessageList.tsx:25-27`; `ArchiveBrowser.tsx:180` | Rendering applies everywhere (P14) without a switch |
| The inline and block styles are scoped to `.chat .assistant` | `chat.css:157-175` | 43a adds the same values for `.chat .user-text` |
| `.md-code`, `.md-actions`, `.md-copy` and `.hljs-*` are scoped to `.chat`, not `.assistant` | `chat.css:760-802`; `highlight.css:4-13` | Copy and colours work inside `.user-text` with no new rules |
| `Markdown` renders a fenced block with `rehype-highlight` and `CodeCopyButton`; HTML is not parsed; an empty block is a bare `<pre>` | `Markdown.tsx:15-37,145-146`; `tests/chatMarkdown.test.ts:18-24` | 43a passes a block's raw text to `Markdown`: colours, Copy, safety and clean copy with no new code |
| Run needs `RunScriptContext`; paths need `OpenPathContext`; both come from `ChatPane` | `Markdown.tsx:28,65`; `ChatPane.tsx:60-61` | `UserText` provides `null` for both around a block (P6, P11) |
| `StreamingContext` is provided only by `AssistantMessage`, default `false` | `grep -rn "StreamingContext.Provider" src/renderer/src` finds only `AssistantMessage.tsx:19` | Copy is enabled on the user's blocks |
| Full `Markdown` would merge single newlines and read `#` and `*` | CommonMark; `Markdown.tsx:145` uses `remarkGfm` with no breaks plugin | P5 keeps the rest literal with `pre-wrap`, so `UserText` handles text itself and uses `Markdown` only for blocks |
| Clean copy treats `user-text` as newline-by-CSS, keeps `code`, `pre`, drops `button` | `cleanCopy.ts:22-25,27,34` | No edit; a test pins it. One blank line from `.md-actions` is accepted by decision 256 |
| Clean copy leaves text fields to their own copy | `installCleanCopy.ts:1-4` | The mirror has `user-select: none`, so it never enters a selection |
| Tests run in Node without a DOM; `renderToStaticMarkup` is the precedent; `Composer` renders in a test | `tests/chatComposerDraft.test.ts:1-25`; slice 32 table | Pure logic in `backticks.ts`; layout effects and pixel alignment are proved in smoke |
| The chat fixture has a working composer and its send appends a `user_message` | `ChatFixtureRoute.tsx:20-36`; `App.tsx:25-29` | Smoke needs no session or login. Opened through Settings as in slice 36; `CLAUNES_FIXTURE` is gone (`README.md:135`) |
| `scripts/eval-window.mjs` evaluates JavaScript in a test copy | `scripts/eval-window.mjs:1-3` | Smoke checks |
| No new dependency is needed; `highlight.js` and `rehype-highlight` are pinned | `package.json:22,27` | None added |
| Slice number | `node scripts/slice-queue.mjs reserve` printed 43 (decision 118) | 43 |

## Probes

None. Nothing here uses the SDK or the CLI. Pixel alignment of the mirror is observed in smoke step S8 and by waldo in M1.

## Behaviour

### 43a: the parser and the sent message

**Parser rules** (`backticks.ts`; P10). Line breaks are `\n`; `userSegments` first replaces `\r\n` and `\r` by `\n`.

- B1 A line opens a block when it matches `/^ {0,3}(`{3,})([^`]*)$/` and no block is open. A line such as ` ```x``` ` does not match and is read as inline text.
- B2 While a block is open, a line closes it when it matches `/^ {0,3}(`+)[ \t]*$/` and its run is at least as long as the opening run. Every other line is body, unparsed.
- B3 A block that never closes runs to the end of the text.
- B4 Outside a block, inline code is a run of N backticks, followed on the same line by the next run of exactly N backticks. A run with no match stays literal text, and the scan continues after it.
- B5 `inlineCodeText(raw)`: when `raw` starts and ends with a space and is not all spaces, one space is removed from each end (so ``` `` `x` `` ``` shows `` `x` ``). Otherwise `raw`.
- B6 `~~~`, backslash escapes and inline code across lines have no meaning.

**The sent message** (`UserText.tsx`, used at `MessageList.tsx:48`; P1, P5, P14).

- B7 `<UserText text={item.text} />` renders `<div className="user-text">`, then for each of `userSegments(text)`, memoised on `text`:
  - a text segment: its spans in order, `text` as a text node and `code` as `<code>{inlineCodeText(raw)}</code>`. Nothing is parsed further: `#`, `*`, links and HTML stay literal.
  - a block segment: `<div className="user-code">` with `RunScriptContext` and `OpenPathContext` both `null`, around `<Markdown text={raw} />`.
- B8 `userSegments` groups consecutive non-block lines into one text segment joined by `\n`. The line break between a text line and a block is not kept (the block starts its own line); blank lines are kept.
- B9 A block shows the Copy button and, with a language, syntax colours; never Run (P6, P7). Inline code is not clickable (P11).
- B10 Stored and sent text do not change; old messages show the formatting too (P14).
- B11 CSS in `chat.css`, under a `/* Slice 43 */` comment (P17, same values as `.chat .assistant`):

```css
.chat .user-text code { font: 0.88em var(--c-mono); background: var(--c-surface-2); border-radius: 5px; padding: 0.1em 0.35em; }
.chat .user-text .user-code { white-space: normal; margin: 6px 0; max-width: 100%; }
.chat .user-text pre { margin: 0; background: var(--c-surface); border: 1px solid var(--c-line); border-radius: 10px; padding: 12px 14px; overflow-x: auto; white-space: pre; }
.chat .user-text pre code { background: none; padding: 0; font-size: 12.5px; }
```

### 43b: the composer

**Enter** (`enterAction` in `backticks.ts`, written in 43a, wired in 43b; P4, P8, P18).

- B12 A caret is in a block when its line has a role: the opening fence, a body line or the closing fence. The line directly under a closing fence is outside the block.
- B13 `Composer.tsx`, after the existing `if (event.shiftKey) return` at line 191, and before `event.preventDefault()`: `if (enterAction(text, event.currentTarget.selectionStart, { meta: event.metaKey, ctrl: event.ctrlKey }) === 'newline') return`. The browser then inserts the line.
- B14 | Caret (selection start) | Enter | Cmd or Ctrl+Enter | Shift+Enter |
  |---|---|---|---|
  | In a block, closing fence included | new line | sends | new line |
  | Elsewhere | sends | sends | new line |
- B15 The send button, an IME composition and an open slash menu behave as today. Nothing inserts a closing fence (P9). Tab is unchanged (P13).

**The hint** (P12).

- B16 `CODE_BLOCK_HINT` is exactly `Code block: Enter adds a line, ⌘Enter sends`. Replace `Composer.tsx:52` by: `const hint = menuOpen ? null : (argHintLine(text, commands.commands) ?? (focused && caretInCodeBlock(text, caret) ? CODE_BLOCK_HINT : null))`.
- B17 `const [caret, setCaret] = useState(0)` in `Composer`, set to `selectionStart` in `onChange`, `onSelect` and `onFocus`, and to the restored `kept.selection.start` in the mount effect at `Composer.tsx:59-66`.

**The mirror** (`ComposerMirror.tsx`; P2, P3, P16, P17).

- B18 `Composer.tsx` wraps the textarea: `<div className="composer-field"><ComposerMirror text={text} areaRef={area} /><textarea ... /></div>`. The textarea stays the only input: drafts, caret, undo, paste, the slash menu and `aria-label="Message"` do not change.
- B19 The mirror is `<div className="composer-mirror" aria-hidden="true" ref=...>` with one `<div className="cm-line ...">` per `parseLines(text)` entry. Classes: `cm-open`, `cm-body`, `cm-close` by role and `cm-last` on the last line of a block, closed or not. An empty line holds `​`, so it keeps its height.
- B20 Line content: outside a block, text spans as text nodes, code spans as `<span className="cm-code"><span className="cm-mark">{marker}</span>{raw}<span className="cm-mark">{marker}</span></span>`. Inside a block, the whole line; on a fence line in `<span className="cm-mark">`.
- B21 Every character in the mirror is exactly the character in the textarea (raw, never `inlineCodeText`), in the same font, size and line height. No padding, margin, border or font change on any inline element.
- B22 Above `COMPOSER_PLAIN_ABOVE` (100000, `text.length > 100000`) the mirror holds one `<div className="cm-line">` with the plain text and `​` at the end. Enter and the hint keep B12-B17.
- B23 In a `useLayoutEffect` on `text`, a `ResizeObserver` on the textarea and a `scroll` listener on the textarea, all cleaned up on unmount: `mirror.style.width = area.clientWidth + 'px'` and `mirror.scrollTop = area.scrollTop`.
- B24 CSS in `chat.css` under `/* Slice 43 */`; the edit to the existing `.chat .composer textarea` rule changes `padding: 4px 0` to `padding: 4px 8px`:

```css
.chat .composer-field { position: relative; margin: 0 -8px; }
.chat .composer-field textarea { position: relative; z-index: 1; display: block; color: transparent; caret-color: var(--c-fg); }
.chat .composer-field textarea::selection { color: transparent; background: color-mix(in srgb, var(--c-accent) 35%, transparent); }
.chat .composer-mirror { position: absolute; top: 0; left: 0; bottom: 0; box-sizing: border-box; padding: 4px 8px; overflow: hidden; isolation: isolate; white-space: pre-wrap; overflow-wrap: break-word; pointer-events: none; user-select: none; }
.chat .composer.blocked .composer-mirror { color: var(--c-muted); }
.chat .cm-code { background: var(--c-surface-2); border-radius: 5px; }
.chat .cm-mark { color: var(--c-muted); }
.chat .cm-line { position: relative; }
.chat .cm-open::before, .chat .cm-body::before, .chat .cm-close::before { content: ''; position: absolute; inset: 0 -6px; z-index: -1; background: var(--c-surface); border-left: 1px solid var(--c-line); border-right: 1px solid var(--c-line); }
.chat .cm-open::before { border-top: 1px solid var(--c-line); border-top-left-radius: 10px; border-top-right-radius: 10px; }
.chat .cm-last::before { border-bottom: 1px solid var(--c-line); border-bottom-left-radius: 10px; border-bottom-right-radius: 10px; }
```

The placeholder keeps its colour: `::placeholder` has its own in the browser's styles and is not set by this slice; S4 checks it stays visible.

## Interfaces

`src/renderer/src/chat/backticks.ts`, pure, no DOM, no React, no imports:

```ts
export type InlineSpan = { kind: 'text'; text: string } | { kind: 'code'; marker: string; raw: string }
export type LineRole = 'open' | 'body' | 'close'
export interface BacktickLine {
  /** The line without its line break. */
  text: string
  /** null outside a block. */
  role: LineRole | null
  /** True on the closing fence, or on the last line of a block that never closes. */
  lastOfBlock: boolean
  /** Inline spans; a block line is one text span, an empty line none. */
  spans: InlineSpan[]
}
export type UserSegment = { kind: 'text'; spans: InlineSpan[] } | { kind: 'block'; raw: string }

export const CODE_BLOCK_HINT = 'Code block: Enter adds a line, ⌘Enter sends'
export const COMPOSER_PLAIN_ABOVE = 100_000

export function parseLines(text: string): BacktickLine[]
export function inlineCodeText(raw: string): string
export function userSegments(text: string): UserSegment[]
/** A caret past the end counts as the last line. */
export function caretInCodeBlock(text: string, caret: number): boolean
export function enterAction(text: string, selectionStart: number, mods: { meta: boolean; ctrl: boolean }): 'send' | 'newline'
```

```tsx
// src/renderer/src/chat/UserText.tsx
export function UserText({ text }: { text: string }): React.JSX.Element
// src/renderer/src/chat/ComposerMirror.tsx
export function ComposerMirror({ text, areaRef }: { text: string; areaRef: React.RefObject<HTMLTextAreaElement | null> }): React.JSX.Element
```

## Decisions

Followed: 76 (placeholder), 124 (a refused send restores the text), 197 and 198 (Copy on fenced blocks, extended here by P6), 241 and 256 (the blank line from `.md-actions`), 282 (a restored draft does not open the slash menu; unchanged).

Waldo's choices (2026-11-06), decisions 295-312 in this order:

- P1 Formatting shows in the composer and also in the sent message.
- P2 In the composer the backticks stay visible, dimmed, through a mirror layer behind the textarea; no editor.
- P3 Code in the composer keeps the normal font (a different font would move the caret). The sent message uses monospace.
- P4 In an open block Enter adds a line and Cmd+Enter sends.
- P5 The sent message formats only backticks; everything else stays literal, with its line breaks.
- P6 The user's blocks get Copy, not Run.
- P7 Syntax colours only in the sent message, none in the composer.
- P8 Enter on the closing fence adds a line; Enter sends again from the line under it.
- P9 Nothing inserts the closing fence; an open block runs to the end of the text, also when sent.
- P10 The limited rule set of B1-B6, not full CommonMark.
- P11 Paths in the user's inline code are not clickable.
- P12 A hint shows while the caret is in a block: `Code block: Enter adds a line, ⌘Enter sends`.
- P13 Tab is unchanged, also in a block.
- P14 The formatting applies everywhere, also to old messages and the Archive; only the display changes.
- P15 Two parts: 43a (parser, sent message), then 43b (composer).
- P16 Above 100,000 characters the composer mirror shows plain text; sending and the Enter rules stay the same.
- P17 The same look as Claude's answers (`--c-surface-2`, `--c-surface`, `--c-line`, the same corners), backticks in `--c-muted`.
- P18 With a selection, Enter decides from the selection's start.

## Tests (Red first)

### 43a, `tests/chatBackticks.test.ts` (pure calls)

- T1 `parseLines('a `b` c')[0].spans` is text `a `, code marker `` ` `` raw `b`, text ` c`.
- T2 ``parseLines('``a`b``')[0].spans`` is one code span with marker ``` `` ``` and raw ``a`b``.
- T3 `` parseLines('a `b')[0].spans `` is one text span `` a `b `` (no closing run).
- T4 `` parseLines('`a\nb`') `` gives two lines with text spans only (no inline across lines).
- T5 `parseLines('```ts\nx\n```\ny')` has roles `open, body, close, null`, and `lastOfBlock` only on the third.
- T6 `parseLines('```\nx')` has roles `open, body`, and `lastOfBlock` on the second (open block runs to the end).
- T7 `parseLines('````\n```\n````')` has roles `open, body, close` (a shorter run does not close).
- T8 `parseLines('   ```\nx\n```')[0].role` is `open`; `parseLines('    ```')[0].role` is `null` (four spaces).
- T9 `` parseLines('```x```')[0] `` has role `null` and one code span (a backtick in the info string is no fence).
- T10 `` parseLines('~~~\n`a`') `` has no roles; `` parseLines('\\`a`')[0].spans `` holds a code span (no escapes).
- T11 Inside a block, `` parseLines('```\n`a`')[1].spans `` is one text span.
- T12 `inlineCodeText(' `x` ')` is `` `x` ``; `inlineCodeText('  ')` is `  `; `inlineCodeText(' x')` is ` x`.
- T13 `userSegments('a\n```\nb\n```\nc')` is text `a`, block ```` ```\nb\n``` ````, text `c` (B8).
- T14 `userSegments('a\n\n```\nb')` is text with `a\n`, then block ```` ```\nb ````.
- T15 `userSegments('a\r\n```\r\nb\r\n```')` equals `userSegments('a\n```\nb\n```')`.
- T16 `caretInCodeBlock('```\nx\n```\ny', c)` is true for `c` on the fences and body, false on `y`, and `caretInCodeBlock('```', 999)` is true.
- T17 `enterAction` on the closing fence of `` '```\nx\n```' `` with no modifiers is `newline`.
- T18 `enterAction` on `` 'a `b` c' `` and with the caret under a closed block is `send`.
- T19 `enterAction` in a block with `meta: true` is `send`; with `ctrl: true` is `send`.
- T20 `enterAction` with `selectionStart` in a block is `newline`, also when the selection would end outside it (the function takes only the start).

### 43a, `tests/chatUserText.test.ts` (`renderToStaticMarkup`)

- T21 `` UserText 'run `npm test` now' `` holds `class="user-text"` and `<code>npm test</code>`, with no backtick in the output.
- T22 `UserText '# a\n*b*'` is the literal text with its newline: no `<h1>`, no `<em>`.
- T23 `UserText '<b>x</b>'` escapes the tag: no `<b>`.
- T24 ` UserText '```ts\nconst a = 1\n```' ` holds `class="user-code"`, `hljs-keyword` and `md-copy`, no `md-run`.
- T25 The same render inside `RunScriptContext.Provider` with a function holds no `md-run` (the null provider wins).
- T26 `` UserText '`src/a.ts`' `` inside `OpenPathContext.Provider` with a function holds no `md-path`.
- T27 Clean copy: `cleanCopyHtml` on a hand-built `user-text` tree with a `code` and a `.user-code` `pre` with a `button` keeps `<code>` and `<pre>`, and drops the button.
- T28 `tests/chatMarkdown.test.ts` and `tests/copyClean.test.ts` run unchanged and pass.

**Mutation 43a:** in `parseLines` make the closing fence check accept a run of any length. T7 must fail.

### 43b, `tests/chatComposerMirror.test.ts` (`renderToStaticMarkup` of `ComposerMirror` with a `createRef`, and of `Composer` as in `tests/chatComposerDraft.test.ts`)

- T29 The mirror's text content, lines joined by `\n` with `​` removed, equals the input for `` 'a `b` c\n\n```ts\nx\n```\ny' `` (B21).
- T30 `` 'a `b`' `` renders `class="cm-code"` and two `class="cm-mark"`.
- T31 `` '```\nx\n```' `` has line classes with `cm-open`, `cm-body`, `cm-close`, and `cm-last` on the third.
- T32 `` '```\nx' `` has `cm-last` on the second line.
- T33 An empty line in `'a\n\nb'` holds `​`, and `'a\n'` has two lines.
- T34 A text of 100001 characters with a backtick pair has no `cm-code` and one `cm-line`; at exactly 100000 it has `cm-code`.
- T35 The mirror has `aria-hidden="true"`.
- T36 `Composer` with a draft of `` '`a`' `` renders `class="composer-field"`, the mirror and `aria-label="Message"` with the text as textarea content.
- T37 `tests/chatComposerDraft.test.ts` and `tests/chatSlashMenuView.test.ts` run unchanged and pass.

**Mutation 43b:** in `ComposerMirror` remove the `COMPOSER_PLAIN_ABOVE` check. T34 must fail.

`Composer`'s key handling and the mirror's effects cannot run without a DOM (slice 32's table); S5-S9 prove them.

## Smoke

Only a test copy; no session or login, because the fixture route runs none (the fixture's send appends the `user_message`).

```sh
SCRATCH=$(mktemp -d)
scripts/build-app-copy.sh --adhoc     # prints the bundle path
CLAUNES_HOME="$SCRATCH" SMOKE_APP="<printed bundle path>" SMOKE_KEEP=1 scripts/smoke.sh 9343
node scripts/eval-window.mjs 9343 "[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Settings').click(); 1"
sleep 1
node scripts/eval-window.mjs 9343 "document.querySelector('section[aria-label=\"Chat fixture\"] button').click(); 1"
```

To type, set the value through React's setter in `eval-window.mjs` (`Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el, v); el.dispatchEvent(new Event('input',{bubbles:true}))`) and set the caret with `setSelectionRange`. To press a key, dispatch a cancelable `keydown` `Enter` on the field and read `defaultPrevented`.

43a:

- S1 Send `` run `npm test` now ``: the last `.user-text` holds `<code>npm test</code>`, in the mono font (`getComputedStyle`).
- S2 Send a text with ```` ```ts ```` and a very long line: the `.user-code pre` scrolls (`scrollWidth > clientWidth`), the bubble is not wider than the chat, `.md-copy` exists, `.md-run` does not.
- S3 Send `# a` and two lines: no `h1`, and the second line sits on its own line (`innerText` holds the newline).

43b:

- S4 The empty composer shows the placeholder (a screenshot, or the placeholder colour's alpha is not 0); the textarea's computed `color` is transparent.
- S5 Type `` a `b` c ``: the mirror holds one `.cm-code`, and the textarea's value is unchanged.
- S6 Type ```` ``` ````, keep the caret on it, focus the field: `.composer-arg-hint` reads `Code block: Enter adds a line, ⌘Enter sends`, and a `keydown` Enter has `defaultPrevented` false. With `metaKey: true`, `defaultPrevented` is true and the message is sent.
- S7 With the caret on a closing fence, `defaultPrevented` is false; with the caret on the line under it, `defaultPrevented` is true and the message is sent.
- S8 Alignment: type 40 long lines with a block, and compare `textarea.scrollHeight` with `.composer-mirror` `scrollHeight`, and `textarea.clientWidth` with the mirror's `offsetWidth`: equal. Set `textarea.scrollTop = 120`, wait 100 ms: the mirror's `scrollTop` is 120.
- S9 The draft and slash menu still work: type a draft, open Settings and return: text and caret are back, as in slice 32. Type `/`: the menu opens; Enter picks a row, it does not send.

Stop only this copy (`SMOKE_KEEP=1` prints its pid). Nothing touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.

### Manual steps for waldo (not blocking)

- M1 In a real chat, type `` `x` `` and a code block in one light and one dark theme, with a long wrapping line: the caret stays exactly on the text, a selection is visible, and the block reads as a section. Report anything that drifts.

## Files

- 43a creates `src/renderer/src/chat/backticks.ts`, `src/renderer/src/chat/UserText.tsx`, `tests/chatBackticks.test.ts`, `tests/chatUserText.test.ts`. It edits `src/renderer/src/chat/MessageList.tsx` (one import; line 48 becomes `{item.text && <UserText text={item.text} />}`) and `chat.css` (B11).
- 43b creates `src/renderer/src/chat/ComposerMirror.tsx`, `tests/chatComposerMirror.test.ts`. It edits `src/renderer/src/chat/Composer.tsx` (B13, B16-B18, the comment above the component) and `chat.css` (B24).
- Both: one line each in `README.md` (the chat section, near line 132), and their own rows in `docs/slices/STATUS.md`.

Never in parallel: 43b follows 43a. No other open slice edits these files.

## Done when

`npm test` and `npm run typecheck` pass, each part's mutation fails its named test, the smoke steps of that part pass, the README line and `STATUS.md` row are in, `claunes-reviewer` returned LAND, then the coder lands on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
