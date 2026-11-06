---
slice: 38
title: Clean copy
parts: 38
depends: 07
owns.38: src/renderer/src/copy/cleanCopy.ts, src/renderer/src/copy/installCleanCopy.ts, tests/copyClean.test.ts, tests/copyListener.test.ts
edits.38: src/renderer/src/main.tsx, README.md, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 38: Clean copy

**Released by waldo 2026-11-06 (decisions 239-248, P1-P10 in order).** Before starting, re-run the "Verified against the code" list if the code moved.

`now`. Depends on: 07 (done). Decisions: 5, 43, 86 and 239-248 (P1-P10 below). Owns: `src/renderer/src/copy/cleanCopy.ts`,
`src/renderer/src/copy/installCleanCopy.ts`, `tests/copyClean.test.ts`, `tests/copyListener.test.ts`. Renderer only; no IPC, no
new dependency, the preload stays frozen.

## Goal

When waldo selects text anywhere in the app and presses Cmd+C (or Edit > Copy), the HTML on the clipboard has the structure only:
paragraphs, bold, italics, lists, headings, code, links and tables. Fonts, colours, backgrounds and classes are gone. Pasting into
Outlook then looks like a paste from Claude Desktop instead of grey bands in the app's theme font (waldo's screenshots, 2026-11-06).
Tables keep thin borders. The plain-text part of the clipboard stays what Chromium puts there today.

Out of scope: a "Copy message" button (P4), Markdown on the clipboard (P3), copy inside text fields and the terminal (they keep their
own copy), and the code-block Copy button of slice 36 (it writes plain text through `navigator.clipboard.writeText`, unchanged).

## Verified against the code (2026-11-06, c634806)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| No copy handler exists in the renderer or main; the only clipboard uses are a paste handler and a `writeText` | `grep -rnE "clipboard\|onCopy\|text/html" src` → `chat/Composer.tsx:130`, `accounts/LoginSheet.tsx:110` | Today Chromium's default copy runs, which serialises computed styles inline: the grey backgrounds and theme font in waldo's paste. This slice adds the first copy listener. |
| The renderer entry is three statements: imports, `createRoot(...).render(...)` | `src/renderer/src/main.tsx:1-10` | The listener is installed there with one import and one call. 37a also edits this file (its frontmatter), so the queue serialises 38 and 37a; no `notWith` needed. |
| Markdown is rendered without raw HTML, highlight adds only `hljs-*` classes on spans | `chat/Markdown.tsx:10-19`, `:73` | Span unwrapping removes all highlight markup; no inline styles come from the Markdown itself. |
| A Run button sits inside `.md-code` next to `<pre>`; slice 36 adds `.md-copy` in the same group | `chat/Markdown.tsx:32-46`; `36-copy-code-block.md:54` | A selection across a code block picks up button labels; buttons are dropped with their content (rule 3). |
| Links: only absolute http(s) are external | `src/shared/externalUrl.ts:17-21` `isExternalHref` | Rule 4 reuses `isExternalHref`; no own URL check. |
| Elements that show newlines through CSS, not tags: `.chat pre` (pre-wrap), `.chat .user-text`, `.chat .thinking-text`, `.cli-output` | `chat/chat.css:44-46`, `:85-87`, `:240-245`; `styles.css:584-590` | Rule 6: newlines inside `user-text`, `thinking-text` and `cli-output` become `<br>`; inside `pre` they stay as text in a kept `<pre>`. |
| The terminal (xterm) lets Cmd-combinations bubble to the app for Edit-menu copy | `terminal/TerminalView.tsx:64-65` | Rule 1 skips any copy whose active element is inside `.xterm`, and any copy already `defaultPrevented`. |
| Tests run in the `node` environment; no DOM library is installed (`jsdom`, `happy-dom`, `linkedom`, `parse5`, `rehype-parse` all absent) | `vitest.config.mts:12`; `ls node_modules \| grep -E ...` → nothing | The cleaner works on a small `CopyNode` interface that tests build by hand (Interfaces). No new dependency. |
| The chat fixture holds bold, a numbered list, a `ts` code block and a two-column table | `chat/fixtures.ts:41-44`; reached by `?fixture=chat` | The smoke uses it. |
| `scripts/eval-window.mjs` evaluates an expression in a test copy over the debugging port | `scripts/eval-window.mjs:1-3` | The smoke dispatches a synthetic copy event, so waldo's real clipboard is never touched. |
| `docs/SDK-FACTS.md` records nothing about the clipboard or copy events | `grep -n clipboard docs/SDK-FACTS.md` → nothing | Probe P-1 is step 1 of the coder. |

## Behaviour

1. **When the listener acts** (`installCleanCopy.ts`, `handleCopy`). A `copy` event on `document` (bubble phase). It does nothing,
   so Chromium's default copy runs, when any of these holds, checked in this order:
   1. `event.defaultPrevented` is true;
   2. `event.clipboardData` is null;
   3. `document.activeElement` is an `INPUT`, `TEXTAREA` or `SELECT`, is `isContentEditable`, or has an ancestor with class `xterm`;
   4. `document.getSelection()` is null, `isCollapsed`, or has `rangeCount === 0`.
   Otherwise it builds the HTML (rules 2-7) for every range in order, joined with no separator, then calls
   `clipboardData.setData('text/plain', selection.toString())`, `clipboardData.setData('text/html', html)` and `event.preventDefault()`,
   in that order. Everywhere in the app (P1): chat, Archive, plan cards, tool cards, Settings.
2. **Ancestors** (`cleanCopyHtml`, P8). For each range, the shells of the kept elements (rule 3) between
   `range.commonAncestorContainer` (itself if it is an element, else its parent) and `document.body` (exclusive) wrap the cloned
   contents (`range.cloneContents()`), outermost first, with the attributes rule 3 allows. So two table cells paste as
   `<table><tbody><tr><td>..</td><td>..</td></tr></tbody></table>`, a few lines of a code block as `<pre><code>..</code></pre>`, a word
   in bold as `<strong>..</strong>`. A `div` is not wrapped as an ancestor.
3. **Elements** (`cleanCopyHtml`). Tag names are matched case-insensitively and written in lowercase.
   - Kept, with no attributes: `p br hr strong b em i del s code pre blockquote ul li h1 h2 h3 h4 h5 h6 thead tbody tfoot tr div`.
   - Kept with one attribute: `ol` keeps `start` when it is a whole number of 1-6 digits; `a` keeps `href` only when
     `isExternalHref(href)` (P6), otherwise the `a` is unwrapped.
   - Kept with a fixed inline style (P2, the only styling written): `table` →
     `style="border-collapse:collapse"`; `th` and `td` → `style="border:1px solid #d0d0d0;padding:4px 8px;text-align:left;vertical-align:top"`.
     Any `colspan`/`rowspan` of 1-3 digits is kept. Header cells stay `th`, so Outlook bolds them.
   - Dropped with all content: `button svg script style input textarea select img template noscript`.
   - Every other element (`span`, `section`, `label`, `article`, `header`, ...) is unwrapped: its children are kept, the tag is not.
   - Every attribute not named above is dropped (`class`, `style`, `id`, `title`, `target`, `rel`, `data-*`, `aria-*`, `align`).
4. **Code** (P5). `pre` and `code` are kept bare: Outlook uses its default monospace. Highlight spans are unwrapped by rule 3.
5. **Text**. Text nodes are written with `&`, `<`, `>` and `"` escaped as `&amp;`, `&lt;`, `&gt;`, `&quot;`. Comments and other
   node kinds are dropped.
6. **Newlines shown by CSS**. A text node that has an ancestor (in the fragment or among the rule 2 ancestors) with class
   `user-text`, `thinking-text` or `cli-output`, and no `pre` ancestor, has each `\r\n` or `\n` written as `<br>`.
7. **Document**. The result is `<meta charset="utf-8">` followed by the cleaned ranges. Nothing else: no `<html>`, `<body>` or
   `<style>`.
8. **Failure** (P9). Any exception while building the HTML or calling `setData` is caught; `console.warn('clean copy failed; default
   copy used')` (no selection text, no error text) and the handler returns without `preventDefault`, so Chromium's default copy runs.
9. **Size** (P10). No limit and no cut; the walk is linear in the selected nodes.
10. **Headings** (P7) are kept as `h1`-`h6` (rule 3).

## Interfaces

```ts
// src/renderer/src/copy/cleanCopy.ts  (pure; no DOM globals, so tests run in node)
export type CopyNode =
  | { kind: 'text'; text: string }
  | { kind: 'element'; tag: string; attrs: Record<string, string>; classes: string[]; children: CopyNode[] }

/** One range: its cloned contents and its ancestor shells, outermost first (children of the shells are ignored). */
export interface CopyRange { ancestors: CopyNode[]; contents: CopyNode[] }

/** Rules 2-7. Returns `<meta charset="utf-8">` + the cleaned ranges. */
export function cleanCopyHtml(ranges: CopyRange[]): string

// src/renderer/src/copy/installCleanCopy.ts  (DOM adapter)
/** Converts a DOM node (Element, Text, DocumentFragment) to CopyNode[]; comments and other kinds give []. */
export function toCopyNodes(node: Node): CopyNode[]
/** Rule 2: the element ancestors of `start` up to `body` (exclusive), outermost first, as childless CopyNodes. */
export function ancestorsOf(start: Node, body: Node): CopyNode[]
/** Rule 1 and 8. Exported for tests. */
export function handleCopy(event: ClipboardEvent, doc: Document): void
/** Adds the listener; returns a function that removes it. Called once in main.tsx. */
export function installCleanCopy(doc: Document): () => void
```

`main.tsx` gets `import { installCleanCopy } from './copy/installCleanCopy'` and `installCleanCopy(document)` before `createRoot`.

## Decisions

Follows 5 (renderer stays sandboxed, no new IPC), 43 (land on main), 86 (roles). waldo's choices, 2026-11-06:

- **P1 Scope.** Whole app: one document-level listener; text fields and the terminal keep their own copy.
- **P2 Tables.** Thin borders: the only styling written is the table/cell inline style of rule 3. No colours, backgrounds or fonts.
- **P3 Plain text.** Unchanged: `selection.toString()`; only the HTML part changes.
- **P4 Copy button.** None in this slice; selection copy only. A button can be a later slice.
- **P5 Code.** Bare `<pre>`/`<code>`; highlight spans unwrapped.
- **P6 Links.** http(s) links stay clickable with `href` only; every other link becomes its text.
- **P7 Headings.** Kept as `h1`-`h6`.
- **P8 Partial selection.** Wrapped in its structure (rule 2).
- **P9 Failure.** Silent fallback to Chromium's default copy, one console line without content.
- **P10 Size.** No limit.

## Probe before coding (step 1)

P-1, in a test copy only (Smoke setup), recorded in `docs/SDK-FACTS.md` as one fact each:
(a) in the Electron of `package.json`, a `copy` listener on `document` that calls `setData('text/html', ...)` and `preventDefault()`
receives Edit > Copy and Cmd+C from the chat (verify with a synthetic `new ClipboardEvent('copy', { clipboardData: new DataTransfer(),
bubbles: true, cancelable: true })` dispatched on the selection's anchor element, then `clipboardData.getData('text/html')`);
(b) whether `getSelection().toString()` equals Chromium's default `text/plain` cannot be read from a synthetic event; it is
checked by waldo in M1 and recorded then. If (a) fails, stop and report to waldo.

## Tests (Red first)

`tests/copyClean.test.ts` (pure, hand-built `CopyNode` trees via a local `el(tag, attrs, classes, ...children)` and `txt(s)` helper):

- T1 `p` with text `a` → exactly `<meta charset="utf-8"><p>a</p>`.
- T2 `p` with `attrs {style:'background:#333', class:'x', id:'y'}` → `<p>` has no attribute; output contains no `style=`, `class=`, `id=`.
- T3 `span.hljs-keyword` inside `code` inside `pre` → `<pre><code>const</code></pre>` (span unwrapped).
- T4 `button` with text `Run` next to `pre` inside `div.md-code` → output contains no `Run` and no `<button`; contains `<div><pre>`.
- T5 `svg`, `img`, `script`, `style` children → none of their text or tags in the output.
- T6 `a` `href="https://x.test/a?b=1&c=2"` `target="_blank"` → `<a href="https://x.test/a?b=1&amp;c=2">`, no `target`, `rel`, `title`.
- T7 `a` `href="file:///etc/passwd"` with text `f` → `f` without `<a`.
- T8 `table > thead > tr > th`, `tbody > tr > td` → `table` has `style="border-collapse:collapse"`; each `th`/`td` has exactly the rule 3 cell style.
- T9 `td` with `colspan="2"` and `data-x="1"` → keeps `colspan="2"`, drops `data-x`; `colspan="9999"` is dropped.
- T10 `ol start="3"` keeps `start="3"`; `start="3x"` is dropped.
- T11 text `a<b & "c"` → `a&lt;b &amp; &quot;c&quot;`.
- T12 range with ancestors `[table, tbody, tr]` and contents two `td` → `<table style=...><tbody><tr><td ...>..</td><td ...>..</td></tr></tbody></table>`.
- T13 range with ancestors `[div.md-code, pre, code]` and contents one text `x\ny` → `<pre><code>x\ny</code></pre>` (no `<div>`, no `<br>`).
- T14 range with ancestors `[div.user-text]` and contents text `a\nb\r\nc` → `a<br>b<br>c`, no `<div>`.
- T15 `pre` inside `div.thinking-text` with text `a\nb` → newline kept, no `<br>`.
- T16 two ranges `[p a]`, `[p b]` → `<meta charset="utf-8"><p>a</p><p>b</p>`.
- T17 tags `H2`, `STRONG` → `<h2>`, `<strong>` in lowercase.

`tests/copyListener.test.ts` (fake `Document`, `Selection`, `Range` and `ClipboardEvent` objects as plain objects with only the
members `handleCopy` reads; `cloneContents` returns a fake fragment whose `nodeType` is 11):

- T18 a selection over a fake `p` → `setData` called with `text/plain` = `selection.toString()`, then `text/html` starting with `<meta charset="utf-8"><p>`; `preventDefault` called once.
- T19 `defaultPrevented: true` → no `setData`, no `preventDefault`.
- T20 `clipboardData: null` → no `preventDefault`.
- T21 active element `TEXTAREA`, and separately one with `isContentEditable: true`, and one whose parent has class `xterm` → no `setData`.
- T22 `isCollapsed: true` → no `setData`.
- T23 `cloneContents` throws → no `preventDefault`, `console.warn` called once with exactly `clean copy failed; default copy used`.
- T24 `installCleanCopy(doc)` calls `doc.addEventListener('copy', fn)`; the returned function calls `removeEventListener('copy', fn)` with the same `fn`.

**Mutation:** in `cleanCopy.ts`, keep the `class` attribute on kept elements. T2 must fail.

## Smoke

Only a test copy: scratch `CLAUNES_HOME`, its own `--user-data-dir` and `CLAUNES_TEST_COPY=1`, all set by `scripts/smoke.sh`. No login,
the fixture runs no session. The synthetic event writes to its own `DataTransfer`, never to waldo's clipboard; never use Edit > Copy
or `webContents.copy()` in a test copy on waldo's Mac.

```sh
export CLAUNES_HOME=$(mktemp -d)
scripts/build-app-copy.sh --adhoc     # prints the bundle path
SMOKE_APP="<printed bundle path>" SMOKE_KEEP=1 scripts/smoke.sh 9342
node scripts/eval-window.mjs 9342 "location.search='?fixture=chat'; 1"
sleep 2
node scripts/eval-window.mjs 9342 "(()=>{const t=document.querySelector('.chat table');const s=getSelection();s.removeAllRanges();const r=document.createRange();r.selectNode(t);s.addRange(r);const d=new DataTransfer();const e=new ClipboardEvent('copy',{clipboardData:d,bubbles:true,cancelable:true});t.dispatchEvent(e);const h=d.getData('text/html');return {prevented:e.defaultPrevented,meta:h.startsWith('<meta charset=\"utf-8\">'),table:h.includes('<table style=\"border-collapse:collapse\">'),noClass:!h.includes('class='),noBg:!h.includes('background'),plain:d.getData('text/plain').length>0}})()"
node scripts/eval-window.mjs 9342 "(()=>{const p=document.querySelector('.chat pre');const s=getSelection();s.removeAllRanges();const r=document.createRange();r.selectNodeContents(p);s.addRange(r);const d=new DataTransfer();const e=new ClipboardEvent('copy',{clipboardData:d,bubbles:true,cancelable:true});p.dispatchEvent(e);const h=d.getData('text/html');return {pre:h.includes('<pre><code>'),noRun:!h.includes('Run'),noSpan:!h.includes('<span')}})()"
kill <the pid smoke.sh printed>
```

Expect every value `true`.

## Manual steps for waldo

- **M1 (not blocking).** In the new build, select the fixture reply (or a real one with a table) and Cmd+C, paste into a new Outlook
  mail: no grey background, mail font, table with thin borders, bold header, code in monospace, `–` and `é` correct. Paste the
  same into TextEdit (Format > Make Plain Text) and compare with today's plain-text paste (P-1 b).

## Files

Owned: `src/renderer/src/copy/cleanCopy.ts`, `src/renderer/src/copy/installCleanCopy.ts`, `tests/copyClean.test.ts`,
`tests/copyListener.test.ts`. One-concern edits: `src/renderer/src/main.tsx` (one import, one call), `docs/SDK-FACTS.md` (P-1 facts,
append), `README.md` (one line under the chat features: "Copy from the app pastes clean into mail: structure kept, no fonts or
colours"), `docs/slices/STATUS.md` (row 38), `docs/slices/README.md` (row 38).

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; P-1 recorded; the smoke values are all `true`; README line and `STATUS.md` row
updated; `claunes-reviewer` returns LAND; landed on main with `Slice 38` in the commit title.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
