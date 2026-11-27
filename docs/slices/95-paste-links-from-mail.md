---
slice: 95
title: Paste links from mail
depends: 38, 43
owns.95: src/renderer/src/chat/pasteLinks.ts, src/renderer/src/chat/pasteLinksDom.ts, tests/chatPasteLinks.test.ts, scripts/probe-paste-links.mjs
edits.95: src/renderer/src/chat/Composer.tsx
---

# Slice 95: Paste links from mail

Queued, released (decisions 1100-1111). Depends on: 38 (clean copy, `CopyNode`, `toCopyNodes`), 43 (backticks, `caretInCodeBlock`). Decisions: 1100-1111. Owns:
`src/renderer/src/chat/{pasteLinks,pasteLinksDom}.ts`, `tests/chatPasteLinks.test.ts`, `scripts/probe-paste-links.mjs`. Edits:
`src/renderer/src/chat/Composer.tsx` (the `onPaste` and `onKeyDown` handlers). Renderer only.

## Goal

Copying a mail (Outlook, Mail) and pasting it in the message field keeps the link targets: each web link gets its URL as a Markdown
link `[text](url)`, the rest of the text stays exactly what a paste gives today. Cmd+Shift+V pastes the plain text without the URLs.

Out of scope: bold, lists, tables or any other HTML formatting (P1); other text fields than the chat composer (P8); a notice after
the paste (P10); undoing back to the plain version (P9); files through Cmd+Shift+V (P12); the menu's Paste and Match Style
(Cmd+Option+Shift+V), which keeps whatever Chromium does today.

## Verified against the code (2026-11-20, 550a915)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The composer's paste handler only handles files; any other paste is the browser's default plain-text insert | `src/renderer/src/chat/Composer.tsx:229-234` | The link step goes in this handler, after the file branch |
| The message field is a `<textarea>` with `value={text}`, changes go through `onChange` to `draftStore.setText` and `setSelection` | `Composer.tsx:187-200` | Insert via `document.execCommand('insertText')` so `onChange` and the native undo run; fallback writes the draft store |
| Every chat kind (Claude, Codex, Copilot, plain chat) renders this one `Composer` | `grep -rn "<Composer\b" src/renderer` gives only `chat/ChatPane.tsx:91` | One change covers all chat kinds |
| `caretInCodeBlock(text, caret)` tells whether the caret is in a fenced code block | `src/renderer/src/chat/backticks.ts:162` | P7: no conversion inside a code block |
| `CopyNode` (text or element with tag, attrs, children) and `toCopyNodes(node)` (DOM to `CopyNode[]`) are exported | `src/renderer/src/copy/cleanCopy.ts:7-9`, `src/renderer/src/copy/installCleanCopy.ts:19-25` | The DOM adapter reuses them; the pure code works on plain objects |
| Tests run with `environment: 'node'`; no jsdom, happy-dom or parse5 in `package.json` | `vitest.config.mts:12`, `grep jsdom package.json` (no hit) | `DOMParser` is only in `pasteLinksDom.ts`; tests feed `CopyNode` trees |
| Clean copy writes `text/plain` = `selection.toString()` (no URLs) and a `text/html` with the links | `installCleanCopy.ts:68-69` | A copy from Claunes' own transcript pasted in the composer also gets its links (same rule, no special case) |
| The default menu takes Cmd+Option+Shift+V (Paste and Match Style); Cmd+Shift+V is not taken; the app sets no menu | `docs/SDK-FACTS.md:497` (slice 21b P-1) | Cmd+Shift+V reaches the textarea's `keydown` |
| CDP key events reach the renderer's `keydown` but bypass the native menu | `docs/SDK-FACTS.md:500` (slice 21b P-2) | A real Cmd+V and Cmd+Shift+V are manual steps for waldo (M1) |
| The app sets no permission handler (`setPermissionRequestHandler` / `setPermissionCheckHandler`) | `grep -rn setPermission src/main` (no hit) | Whether `navigator.clipboard.readText()` works without a prompt in Electron 45 is NOT recorded: probe P-1 |
| `document.execCommand('insertText')` firing React `onChange` and leaving one native undo step in Electron 45 is NOT recorded | `docs/SDK-FACTS.md` (no entry) | Probe P-2 |
| The composer already has a window `keydown` listener for Cmd+Shift+A | `Composer.tsx:121-131` | Cmd+Shift+V goes on the textarea's own `onKeyDown`, not the window: only a focused composer reacts |

## Probes (step 1, before Red)

`scripts/probe-paste-links.mjs`, run with `npx electron scripts/probe-paste-links.mjs --user-data-dir=<scratch>`: opens a hidden
window with one focused `<textarea>` (holding focus with `Emulation.setFocusEmulationEnabled` as in SDK-FACTS slice 21b), writes a
known text to the clipboard with Electron's main-process `clipboard.write({ text, html })`, then in the page:

- P-1: `await navigator.clipboard.readText()` returns the written text, without a prompt and without a rejection.
- P-2: `textarea.focus(); document.execCommand('insertText', false, 'abc')` returns `true`, fires an `input` event, the value holds `abc`;
  then `document.execCommand('undo')` empties the value in one call.

It prints one line per probe, `P-1 ok` / `P-1 FAIL <reason>`, exits 0 when both are ok, 1 otherwise. Record both results under
"Observed in slice 95" in `docs/SDK-FACTS.md`. P-1 FAIL: stop and report to waldo (Cmd+Shift+V needs another route). P-2 FAIL: use the
fallback of rule B5 only and report it; the undo then differs from P9, which waldo decides.

## Behaviour

**B1 When the conversion runs** (`Composer.tsx`, `onPaste`). In this order:
1. `event.clipboardData.files.length > 0`: unchanged (attach files, decision 79).
2. `caretInCodeBlock(text, event.currentTarget.selectionStart)` is true: return, default paste (P7).
3. `const html = event.clipboardData.getData('text/html')`; `const plain = event.clipboardData.getData('text/plain')`.
4. `const out = pasteWithLinks(plain, html, linksFromHtml)`; `out === null`: return, default paste.
5. Otherwise `event.preventDefault()` and insert `out` with `insertAtCaret(el, out)` (B5).

**B2 `pasteWithLinks(plain, html, extract)`** (`pasteLinks.ts`) returns `null` (default paste) when `html === ''`, when
`html.length > 1_000_000` (P11), when `plain === ''`, or when the result equals `plain`. Otherwise the converted string. `extract`
is called only after the length check.

**B3 Collecting links** (`collectLinks(nodes: CopyNode[]): PastedLink[]`, `pasteLinks.ts`): depth first, document order. An
element with tag `a` and an `href` attribute gives one `PastedLink { text, href }`: `text` is the concatenated text of its
descendants with every run of whitespace (including U+00A0) collapsed to one space, then trimmed. Subtrees of `style`, `script`,
`head`, `title` and `template` are skipped. A link with empty `text` (an image link) is dropped.

**B4 Writing the links into the plain text** (`insertLinks(plain: string, links: PastedLink[]): string`, `pasteLinks.ts`). A cursor
starts at 0. For each link in order:
1. `url = webUrl(link.href)` (B6); `null`: skip, cursor unchanged.
2. Find `link.text` in `plain` at or after the cursor, where each whitespace run in the text matches `\s+` in `plain` and the rest
   matches literally (case-sensitive). Not found: skip, cursor unchanged. Whole words only (P13, decision 1112): a link text that starts with a letter or digit is not matched right after a letter or digit, and one that ends with a letter or digit not right before one (Unicode letters and digits); a rejected match keeps searching further on, cursor unchanged.
3. Found at `[start, end)`: if `urlVisible(plain.slice(start, end), url)` (B7) or the URL already follows (after `end`, skip at most
   3 characters from ` `, `\t`, `<`, `(`, `[`, `:`, then `plain.slice(...)` starts with `url` or with `link.href`): cursor = `end`, no change.
4. Otherwise replace `[start, end)` with `[` + escaped matched slice + `](` + encoded url + `)`; the cursor moves past the inserted link.

Escaping the text: `\` `[` `]` get a backslash. Encoding the URL: space to `%20`, `(` to `%28`, `)` to `%29`, `<` to `%3C`, `>` to `%3E`.
The matched slice is used as it stands in `plain` (a line break inside it stays).

**B5 Inserting** (`insertAtCaret(el: HTMLTextAreaElement, value: string): void`, `pasteLinksDom.ts`): `el.focus()`, then
`document.execCommand('insertText', false, value)`. If that returns `false`: build the new text from `el.value` with the selection
replaced, `draftStore.setText(draftKey, next)` and put the caret after the inserted text with `setSelectionRange` and
`draftStore.setSelection` (no native undo in this branch). The fallback needs the draft key, so `insertAtCaret` takes a third
parameter `fallback: (next: string, caret: number) => void` that `Composer` supplies.

**B6 Which URLs** (`webUrl(href: string): string | null`, `pasteLinks.ts`):
1. Trim `href`. Parse with `new URL(href)`; a throw gives `null`.
2. Safe Links (P3): when the hostname matches `/(^|\.)safelinks\.protection\.outlook\.com$/i` and `searchParams.get('url')` is
   non-empty, parse that value again with `new URL` (it comes decoded) and continue with it; a throw gives `null`.
3. Protocol of the parsed (unwrapped) URL is `http:` or `https:` (P6): return the string as written, that is the trimmed `href`
   or the decoded `url` parameter, never `url.href` (so `https://x.be` does not become `https://x.be/`). Any other protocol
   (`mailto:`, `tel:`, `javascript:`, `file:`, `cid:`) or a relative or `#anchor` href (which `new URL` rejects): `null`.

**B7 Visible already** (`urlVisible(text: string, url: string): boolean`, `pasteLinks.ts`, P5): normalise both by lowercasing,
removing a leading `mailto:`, a leading `http://` or `https://`, a leading `www.`, and one trailing `/`. Equal: `true`.

**B8 Cmd+Shift+V** (`Composer.tsx`, textarea `onKeyDown`, before the slash-menu branch): `event.metaKey && event.shiftKey &&
!event.altKey && !event.ctrlKey && event.code === 'KeyV'`: `event.preventDefault()`, then
`navigator.clipboard.readText()`; a non-empty result is inserted with `insertAtCaret` (B5). An empty result or a rejection: nothing
happens, no message (P12). Files are never attached by this key (P12). It runs in a code block too (it is already plain).

**B9 Feedback**: none (P10). No new UI strings in this slice.

**B10 Privacy**: the clipboard HTML is parsed with `new DOMParser().parseFromString(html, 'text/html')` (an inert document: no
scripts run, nothing loads). Nothing is logged, stored or sent beyond the inserted text.

### Examples (each one is a test)

| plain | html links (text, href) | result |
|---|---|---|
| `Read the release notes today.` | (`release notes`, `https://x.be/n`) | `Read the [release notes](https://x.be/n) today.` |
| `See https://x.be` | (`https://x.be`, `https://x.be/`) | unchanged, so `null` |
| `Mail waldo@x.be` | (`waldo@x.be`, `mailto:waldo@x.be`) | `null` (mailto skipped) |
| `Click here and here.` | (`here`, `https://a.be`), (`here`, `https://b.be`) | `Click [here](https://a.be) and [here](https://b.be).` |
| `Open the\nreport` | (`the report`, `https://r.be`) | `Open [the\nreport](https://r.be)` |
| `Doc` | (`Doc`, `https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fx.be%2Fa%20b&data=1`) | `[Doc](https://x.be/a%20b)` |
| `Site <https://x.be>` | (`Site`, `https://x.be`) | `null` (URL already follows) |
| `[v2] notes` | (`[v2] notes`, `https://x.be/(a)`) | `[\[v2\] notes](https://x.be/%28a%29)` |

## Interfaces

```ts
// src/renderer/src/chat/pasteLinks.ts (pure, no DOM)
import type { CopyNode } from '../copy/cleanCopy'
export interface PastedLink { text: string; href: string }
export const PASTE_HTML_LIMIT = 1_000_000
export function collectLinks(nodes: CopyNode[]): PastedLink[]
export function webUrl(href: string): string | null
export function urlVisible(text: string, url: string): boolean
export function insertLinks(plain: string, links: PastedLink[]): string
export function pasteWithLinks(plain: string, html: string, extract: (html: string) => PastedLink[]): string | null

// src/renderer/src/chat/pasteLinksDom.ts (DOM adapter, covered by the smoke)
export function linksFromHtml(html: string): PastedLink[]   // DOMParser, then collectLinks(toCopyNodes(doc.body))
export function insertAtCaret(el: HTMLTextAreaElement, value: string, fallback: (next: string, caret: number) => void): void
```

No change to `src/shared/contracts.ts`, IPC, preload or main.

## Decisions

Follows: 79 (pasted files are attachments), 127 (attachments stay with the draft), 296 (the textarea stays; paste and undo keep
working), 310 (the mirror goes plain above 100,000 characters; unrelated to P11's limit), 239-248 (clean copy writes the HTML this
slice also reads).

Asked of waldo, 2026-11-20, released as decisions 1100-1112:

- P1 (decision 1100) Approach: keep the clipboard's plain text exactly and add each link's URL after finding its text, in order; a link whose text
  is not found is skipped. Not rebuilding from HTML, not full HTML to Markdown.
- P2 (decision 1400) Format: Markdown `[text](url)`.
- P3 (decision 1102) Outlook Safe Links: unwrapped to the `url=` parameter.
- P4 (decision 1103) Plain paste: Cmd+Shift+V in the composer pastes the plain text.
- P5 (decision 1104) A link whose text already shows the address, or whose URL already follows within 3 characters: left as it is.
- P6 (decision 1105) Only `http` and `https` links; `mailto:`, `tel:` and every other scheme stay plain text.
- P7 (decision 1106) Inside a fenced code block the paste stays plain.
- P8 (decision 1107) Only the chat composer; other text fields keep the browser's paste.
- P9 (decision 1108) Cmd+Z after a converted paste removes the whole paste in one step (native undo through `insertText`).
- P10 (decision 1109) No notice after a converted paste.
- P11 (decision 1110) Above 1,000,000 characters of `text/html` the paste stays plain.
- P12 (decision 1111) Cmd+Shift+V inserts text only: no files, nothing when the clipboard has no text.
- P13 (decision 1112, waldo 2026-11-20) Whole words only: a link text that starts or ends with a letter or digit does not match inside a longer word (`here` does not link the end of `There`); a rejected match keeps searching further on.

## Tests (Red first)

All in `tests/chatPasteLinks.test.ts`, `environment: 'node'`, `CopyNode` trees built as plain objects:

1. `collectLinks`: `p > [text "Read the ", a(href=https://x.be/n) > text "release  notes", text " today"]` gives `[{ text: 'release notes', href: 'https://x.be/n' }]`.
2. `collectLinks`: an `a` inside `style` and inside `head` is skipped; an `a` with only an `img` child is dropped; an `a` without `href` gives nothing.
3. `collectLinks`: two links keep document order across nested elements.
4. `webUrl('https://x.be')` is `'https://x.be'` (no slash added); `webUrl(' http://x.be/a ')` is `'http://x.be/a'`.
5. `webUrl` gives `null` for `mailto:a@b.be`, `tel:+32`, `javascript:alert(1)`, `#top`, `/rel`, `file:///x`, `not a url`.
6. `webUrl` on the Safe Links example of the table gives `'https://x.be/a b'`; on a Safe Links URL without `url=` it returns the Safe Links URL itself.
7. `webUrl` on a Safe Links URL whose `url=` is `javascript:x` gives `null`.
8. `urlVisible('https://x.be', 'https://x.be/')`, `urlVisible('www.x.be', 'https://x.be')`, `urlVisible('X.be', 'http://x.be')` are `true`; `urlVisible('release notes', 'https://x.be')` is `false`.
9. Each row of the Examples table through `pasteWithLinks(plain, 'x', () => links)` gives the result in its last column (one `it` per row, 8 tests).
10. `pasteWithLinks('a', '', () => [...])` is `null` and `extract` is not called.
11. `pasteWithLinks('a', 'x'.repeat(1_000_001), spy)` is `null` and `spy` is not called; at exactly `1_000_000` it is called.
12. `pasteWithLinks('', '<a>', () => [{ text: 'a', href: 'https://a.be' }])` is `null`.
13. `insertLinks`: a link whose text is not in `plain` is skipped and the next link is still found after the previous cursor.
14. `insertLinks`: a link text that occurs before the cursor is not matched there (the second `here` row of the table proves it).
15. `insertLinks('Click there or here', [here])` gives `Click there or [here](https://h.be)` (no match inside `there`, the search goes on).
16. `insertLinks('There is a new version, download it here.', [here])` gives `There is a new version, download it [here](https://h.be).`
17. `insertLinks('Use heresy or here', [here])` gives `Use heresy or [here](https://h.be)`; `insertLinks('heresy', [here])` stays `heresy`.
18. `insertLinks('caf\u00e9here and 2here and here', [here])` links only the last `here` (accented letters and digits count as word characters).
19. `insertLinks('see(v2)x', [(v2)])` gives `see[(v2)](https://v.be)x`; `insertLinks('abc[v2] notes', ['[v2] notes'])` still matches (text starting or ending with punctuation, no boundary check on that side).

Mutation: in `insertLinks`, start every search at 0 instead of at the cursor. Test 9 (row `Click here and here.`) must fail.

## Smoke

1. Probe: `npx electron scripts/probe-paste-links.mjs --user-data-dir=$(mktemp -d)` prints `P-1 ok` and `P-2 ok` (see Probes).
2. `npm test`, `npm run typecheck`, `npm run build`.
3. `CLAUNES_HOME=$(mktemp -d) SMOKE_KEEP=1 scripts/smoke.sh` (test copy, fake SDK); create a `Test-Paste` profile and a fake session.
4. With `scripts/eval-window.mjs`, focus the composer textarea, then dispatch
   `new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })` where `dt` is a `DataTransfer` with
   `text/plain` `Read the release notes today.` and `text/html`
   `<p>Read the <a href="https://x.be/n">release notes</a> today.</p>`. The textarea value is
   `Read the [release notes](https://x.be/n) today.`
5. Same event with no `<a>` in the HTML: `defaultPrevented` is false (default paste).
6. Type ```` ``` ```` + Enter so the caret is in a code block, dispatch step 4 again: `defaultPrevented` is false.
7. Stop only the test copy's own pid.

### Manual steps for waldo (M1, in a test copy)

- Copy a mail with links in Outlook, Cmd+V in the composer: links come as `[text](url)`, Safe Links unwrapped; Cmd+Z removes the paste.
- Same copy, Cmd+Shift+V: plain text, no URLs.
- Copy from Mail.app: same result as Outlook.

## Files

Owned: `src/renderer/src/chat/pasteLinks.ts`, `src/renderer/src/chat/pasteLinksDom.ts`, `tests/chatPasteLinks.test.ts`,
`scripts/probe-paste-links.mjs`.

Edits: `src/renderer/src/chat/Composer.tsx`: the `onPaste` handler (B1) and the first lines of the textarea `onKeyDown` (B8), plus
two imports. `docs/SDK-FACTS.md`: append "Observed in slice 95" (P-1, P-2). `docs/slices/STATUS.md`: row 95.
`docs/slices/README.md`: row 95.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; probe and smoke as above; README and `STATUS.md` rows updated; review by
`claunes-reviewer` returns LAND; landed on main with `Slice 95` in the commit title. M1 by waldo afterwards.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
