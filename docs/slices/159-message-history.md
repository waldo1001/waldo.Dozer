---
slice: 159
title: Message history in the composer
parts: 159
depends:
notWith:
owns.159: src/renderer/src/chat/promptHistory.ts, src/renderer/src/chat/caretRow.ts, tests/chatPromptHistory.test.ts, tests/chatCaretRow.test.ts
edits.159: src/renderer/src/chat/Composer.tsx, src/renderer/src/chat/ChatPane.tsx, docs/user/shortcuts.md, docs/user/sessions.md, CHANGELOG.md, docs/slices/STATUS.md
---

# Slice 159: Message history in the composer

`queued`, released (decisions 1813-1830). Depends on: nothing open (builds on 32 drafts, 42 slash menu, 43b mirror, 150 suggestion, all done). Decisions: 120, 282, 1655, 1813-1830 (P1-P18). Owns: `src/renderer/src/chat/promptHistory.ts`, `src/renderer/src/chat/caretRow.ts` and their tests.

## Goal

In the message box of any chat, Arrow Up on the first (visual) line brings back a message you sent earlier in this chat, Arrow Down
on the last line goes forward again, and Down past the newest brings back what you were typing. Like Claude Code, but per chat.

Out of scope: history across chats, folders or the whole app (P1); reading `history.jsonl` (decision 811); re-attaching the files
of an old message (P4); Ctrl+P / Ctrl+N (P14); any disk, database or IPC change. Renderer only.

## Verified against the code (2026-12-10, commit 35dd6ae)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The composer has no input history and no recall key | `grep -n -i "history" src/renderer/src/chat/Composer.tsx` (no hit); slice 32 table `docs/slices/32-composer-drafts.md:36` | Everything here is new |
| The chat view holds every user message of the session as top-level `{ kind: 'user'; id; text; attachments; files?; from?; at }` items in order | `src/renderer/src/chat/model.ts:6-7,31-32,153` | `historyEntries(view.items)` is the source (P1); no IPC |
| `from` is set on a nested message (the parent's prompt in a child, the done notice in a parent) | `src/shared/contracts.ts:518` | Items with `from` are skipped (rule 1) |
| `ChatPane` computes `view = reduceEvents(events)` and renders the only `<Composer>` | `src/renderer/src/chat/ChatPane.tsx:66,98-111`; `grep -rln "from './Composer'" src/renderer/src` → only `ChatPane.tsx` | One new prop `history` from ChatPane covers every chat (P13) |
| `ChatPane` is used by SessionView, BrainChat (Assistant), the fixture route and one more | `grep -rn "<ChatPane" src/renderer/src \| wc -l` → 4 | No per-kind wiring |
| Composer `onKeyDown` order: Cmd+Shift+V, slash menu (Esc, Arrow Up/Down when rows, Tab/Enter), ghost (Tab, Esc), Enter | `src/renderer/src/chat/Composer.tsx:228-283` | History handling goes after the ghost block and before the Enter check, so an open menu with rows keeps the arrows |
| The menu opens only when `armed`; `armed` is set by `onChange` and `insertThroughDraft`, never by `draftStore.setText` alone | `Composer.tsx:74,79,156,215`; `slashMenuLogic.ts:23-25` | A recall calls `setArmed(false)` so recalled `/x` text does not open the menu (P8, decision 282) |
| `caretAtEnd` ref + layout effect puts the caret at the end after a store `setText` | `Composer.tsx:78,113-122` | Reused for caret-at-end; caret-at-start needs a sibling ref (rule 7) |
| The draft store is per key, memory only; `setText` clears `sendError`; `take` removes the entry | `src/renderer/src/chat/drafts.ts:21-45,102-106` | Recall writes through `draftStore.setText`; nothing persists (decision 120) |
| `submitDraft` takes the draft synchronously, then on failure `restoreFailed` merges: current non-empty text → `sent + "\n\n" + now`, with `sendError` | `drafts.ts:107-120,140-145` | Restoring the parked draft right after `submitDraft` is safe; a failed send then shows both texts (rule 9) |
| `send()` calls `submitDraft` then `attachments.clear()` | `Composer.tsx:161-165` | The parked-draft restore goes after these two calls |
| Textarea is `disabled={blocked}` while a permission is waiting | `Composer.tsx:209` | A disabled textarea gets no keydown; no extra rule |
| `ComposerMirror` renders code-block styling with its own padding classes, so it is not a plain copy for caret measurement | `ComposerMirror.tsx:13-16,64-75`; `chat.css:937-941` | Visual rows are measured with a separate hidden div (`caretRow.ts`), not the mirror |
| The textarea's CSS: `.chat .composer textarea`, wrapping `pre-wrap` via the field | `chat.css:641,935-937` | The measurement copies computed style from the live textarea, not from CSS constants |
| Composer view tests render with `renderToStaticMarkup` (no DOM, no key events) | `tests/chatComposerDraft.test.ts:1-25`; `grep -E '"(jsdom\|happy-dom)"' package.json` (no hit) | Logic lives in pure functions with unit tests; the key wiring is proven in smoke |
| A synthetic `KeyboardEvent('keydown', {bubbles:true})` on the textarea reaches React's `onKeyDown` in a test copy | slice 150 smoke, `docs/slices/150-prompt-suggestions.md:336` | Smoke drives Up/Down the same way |
| 157a edits `docs/user/shortcuts.md` and `CHANGELOG.md` too | `docs/slices/157-spaces-quick-pick.md:8` | The queue serialises on those files; rebase keeps both rows |

## Behaviour

### History entries (`historyEntries` in `promptHistory.ts`)

1. From `items` (the top-level `ChatView.items`), take every `kind === 'user'` item without `from`, in order. Drop those whose
   `text.trim()` is `''` (attachment-only sends). Collapse runs of consecutive items with exactly equal `text` to one (P7).
   Return the texts **newest first**, unchanged (not trimmed). Non-consecutive repeats stay.

### Which key press is a history step (`historyKey` in `promptHistory.ts`)

2. Returns `'older'` for `ArrowUp`, `'newer'` for `ArrowDown`, else `null`. Also `null` when any of: Shift, Alt, Meta or Ctrl is
   held (P14); `isComposing`; the selection is not collapsed (`selectionStart !== selectionEnd`); the slash menu is open with rows
   (the caller passes `menuOpen && menuRows.length > 0`). `'older'` additionally needs `onFirstRow`, `'newer'` needs `onLastRow`.

### Visual rows (`caretRow.ts`)

3. `caretRows(area: HTMLTextAreaElement, pos: number): { onFirstRow: boolean; onLastRow: boolean }` (P10). Builds one hidden
   `div` (`position:absolute; visibility:hidden; top:0; left:-9999px`), appended to `document.body` and removed before returning,
   that copies from `getComputedStyle(area)`: `boxSizing`, `width`, `paddingTop/Right/Bottom/Left`, `borderTopWidth/RightWidth/BottomWidth/LeftWidth`,
   `fontFamily`, `fontSize`, `fontWeight`, `fontStyle`, `letterSpacing`, `lineHeight`, `tabSize`, `textTransform`, `wordSpacing`,
   `textIndent`, and sets `whiteSpace:'pre-wrap'`, `overflowWrap:'break-word'`. It measures the `offsetTop` of a marker `span`
   (content `'​'`) placed after `value.slice(0, p)` for `p = 0`, `p = pos` and `p = value.length`, and passes them to
   `rowFlags`.
4. `rowFlags(tops: { start: number; caret: number; end: number }): { onFirstRow: boolean; onLastRow: boolean }`, pure:
   `onFirstRow = Math.abs(caret - start) < 1`, `onLastRow = Math.abs(caret - end) < 1`. An empty box is both.

### Stepping (`stepHistory` in `promptHistory.ts`)

5. State: `HistoryBrowse = { index: number; parked: string } | null` (`null` = not browsing; `index` 0 = newest entry).
   `stepHistory(browse, key, entries, text)` returns `null` (nothing happens: the key does its native thing) or
   `{ browse, text, caret }`:
   - `'older'`, `browse === null`: `entries.length === 0` → `null`; else `{ browse: { index: 0, parked: text }, text: entries[0], caret: 'start' }` (P3, P5).
   - `'older'`, browsing at `i`: `i + 1 < entries.length` → `{ index: i + 1, same parked }`, `entries[i + 1]`, `'start'`; at the oldest → `null`.
   - `'newer'`, `browse === null` → `null`.
   - `'newer'`, browsing at `i > 0` → `{ index: i - 1, same parked }`, `entries[i - 1]`, `'end'`.
   - `'newer'`, browsing at `0` → `{ browse: null, text: parked, caret: 'end' }` (P3).
   The current `text` is ignored while browsing: an edit to a recalled entry is dropped on the next step (P6).

### Wiring (`Composer.tsx`, `ChatPane.tsx`)

6. `ChatPane` passes `history={historyEntries(view.items)}` (memoised on `view.items`) to `Composer`; the new prop is optional,
   default `[]`. Every chat that renders `ChatPane` gets the feature (P13).
7. `Composer` keeps `const [browse, setBrowse] = useState<HistoryBrowse>(null)` and a ref `caretAtStart` beside `caretAtEnd`.
   In `onKeyDown`, after the ghost block and before the Enter check: compute `historyKey(...)` with `caretRows(el, el.selectionStart)`
   (measure only when the key is `ArrowUp`/`ArrowDown` without modifiers, to keep typing cheap); when it is not `null`, call
   `stepHistory(browse, key, history, text)`; on a non-`null` result: `event.preventDefault()`, `setArmed(false)` (P8),
   `setBrowse(result.browse)`, set `caretAtStart.current` or `caretAtEnd.current` from `result.caret`, then
   `draftStore.setText(draftKey, result.text)`. A layout effect on `[text, draftKey]` handles `caretAtStart` like the existing
   `caretAtEnd` one (focus, `setSelectionRange(0, 0)`, `draftStore.setSelection(draftKey, 0, 0)`, `setCaret(0)`).
   Attachment chips are not touched (P15): they stay and go with whatever text is sent.
8. Browsing ends (`setBrowse(null)`, text left as it is) when: `draftKey` changes (P11); the newest entry or the entry count of
   `history` changes while browsing (P16, compare `history[0]` and `history.length` in an effect).
9. `send()` while browsing (P12): after `submitDraft(...)` and `attachments.clear()`, `setBrowse(null)`; when `browse.parked !== ''`,
   `caretAtEnd.current = true` and `draftStore.setText(draftKey, browse.parked)`. A failed send then shows
   `"<sent>\n\n<parked>"` with `Not sent: ...` through the existing `restoreFailed` (B5 of slice 32); that is accepted.
10. Esc gets no new meaning (P9). A switch to another chat and back shows the recalled text as that chat's draft; the parked
    draft is gone (P11).
11. Nothing new is shown on screen: no indicator, no string. The only user-visible strings are in the guide and changelog.

## Interfaces

```ts
// src/renderer/src/chat/promptHistory.ts (pure: no react, no DOM, no api)
import type { ChatItem } from './model'
export type HistoryBrowse = { index: number; parked: string } | null
export type HistoryKey = 'older' | 'newer'
export function historyEntries(items: readonly ChatItem[]): string[]
export function historyKey(input: {
  key: string; shift: boolean; alt: boolean; meta: boolean; ctrl: boolean; composing: boolean
  collapsed: boolean; menuWithRows: boolean; onFirstRow: boolean; onLastRow: boolean
}): HistoryKey | null
export function stepHistory(browse: HistoryBrowse, key: HistoryKey, entries: readonly string[], text: string):
  { browse: HistoryBrowse; text: string; caret: 'start' | 'end' } | null

// src/renderer/src/chat/caretRow.ts
export function rowFlags(tops: { start: number; caret: number; end: number }): { onFirstRow: boolean; onLastRow: boolean }
export function caretRows(area: HTMLTextAreaElement, pos: number): { onFirstRow: boolean; onLastRow: boolean }

// Composer Props (add): history?: readonly string[]
```

## Decisions

Follows 120 (drafts in memory only), 282 (menu opens only on typing), 1655 (Tab/Esc of the suggestion keep precedence), 811
(no `history.jsonl`). Asked of waldo on 2026-12-10:

| P | Choice | waldo's answer |
|---|---|---|
| P1 (1813) | Source of the history | This chat only: its own sent messages from the chat view, nested-session messages skipped. |
| P2 (1814) | When Up/Down step | Caret on the first line (Up) / last line (Down); elsewhere the arrows move the caret. |
| P3 (1815) | Unsent draft when browsing starts | Parked; Down past the newest puts it back. Memory only. |
| P4 (1816) | Attachments of a recalled message | Text only. |
| P5 (1817) | Caret after a step | Up: at the start; Down: at the end. |
| P6 (1818) | Edit to a recalled entry, then step | The edit is dropped. |
| P7 (1819) | Repeated messages | Consecutive identical messages count once; empty texts are skipped. |
| P8 (1820) | Recalled text starting with `/` | The slash menu stays closed until you type; an open menu keeps the arrows. |
| P9 (1821) | Esc while browsing | No new meaning. |
| P10 (1822) | First/last line | Visual (wrapped) rows, measured in the DOM. |
| P11 (1823) | Switching chats while browsing | Browsing ends; the shown text stays as the draft, the parked draft is gone. |
| P12 (1824) | Sending a recalled message | The parked draft comes back in the box after the send. |
| P13 (1825) | Which chats | Every chat (wired in ChatPane). |
| P14 (1826) | Keys | Plain Up/Down only; no modifiers, no selection, not during IME composition. |
| P15 (1827) | Attachment chips while browsing | Stay and are sent with the recalled text. |
| P16 (1828) | History changes while browsing | Browsing ends, the text stays, the next Up starts at the newest. |
| P17 (1829) | Guide and changelog text | As in the section below. |
| P18 (1830) | Cut | One part. |

## Tests (Red first)

`tests/chatPromptHistory.test.ts` (pure, no DOM):

- `historyEntries` on items [user 'a', assistant, user 'b'] → `['b', 'a']`.
- `historyEntries` skips a user item with `from` set and one with text `'  '` → only the others remain.
- `historyEntries` on users 'go','go','x','go' → `['go', 'x', 'go']` (consecutive collapse only).
- `historyEntries` keeps text unchanged: user `'  hi\n'` → `['  hi\n']`.
- `historyKey` ArrowUp, no modifiers, collapsed, onFirstRow → `'older'`; same with onFirstRow false → `null`.
- `historyKey` ArrowDown, onLastRow → `'newer'`; onLastRow false → `null`.
- `historyKey` returns `null` for each of: shift, alt, meta, ctrl, composing, not collapsed, menuWithRows (one assertion each).
- `historyKey` key `'Enter'` → `null`.
- `stepHistory(null, 'older', [], 'x')` → `null`.
- `stepHistory(null, 'older', ['b','a'], 'draft')` → `{ browse: {index:0, parked:'draft'}, text:'b', caret:'start' }`.
- `stepHistory({0,'draft'}, 'older', ['b','a'], 'b edited')` → index 1, text `'a'`, caret `'start'`, parked `'draft'`.
- `stepHistory({1,'draft'}, 'older', ['b','a'], 'a')` → `null` (oldest).
- `stepHistory({1,'draft'}, 'newer', ['b','a'], 'a edited')` → index 0, text `'b'`, caret `'end'`.
- `stepHistory({0,'draft'}, 'newer', ['b','a'], 'b')` → `{ browse:null, text:'draft', caret:'end' }`.
- `stepHistory(null, 'newer', ['b'], 'x')` → `null`.

`tests/chatCaretRow.test.ts` (pure part only):

- `rowFlags({start:4, caret:4, end:4})` → both true (single row / empty box).
- `rowFlags({start:4, caret:4, end:40})` → first true, last false.
- `rowFlags({start:4, caret:22, end:40})` → both false.
- `rowFlags({start:4, caret:40, end:40})` → first false, last true.
- `rowFlags({start:4, caret:4.5, end:40})` → first true (sub-pixel tolerance).

**Mutation:** in `stepHistory`, change the `'newer'` at index 0 branch to return `text: ''` instead of `parked`. The test
"`stepHistory({0,'draft'}, 'newer', ...)` → text 'draft'" must fail.

## Smoke

Scratch only, fake SDK, `Test-*` profiles. Inside Claunes (`CLAUNES_AGENTS_SESSION=1`) build a copy first with
`scripts/build-app-copy.sh --adhoc` and `export SMOKE_APP=<bundle it prints>`; never touch the running app. Expected output after `#`.

```sh
CLAUNES_HOME=$(mktemp -d); export CLAUNES_HOME
mkdir -p "$CLAUNES_HOME/Alpha"
CLAUNES_HOME="$CLAUNES_HOME" CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_STEP_MS=20 SMOKE_KEEP=1 scripts/smoke.sh 9459     # TEST COPY banner; "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9459 "$1"; }
W='new Promise(r => setTimeout(r, 1500))'
ACC=$(E "window.claunes.accounts.create({label:'Test-Acc'}).then(a => a.id)" | tr -d '"')
P=$(E "window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', accountId: '$ACC'}).then(p => p.id)" | tr -d '"')
S=$(E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/Alpha'}).then(s => s.id)" | tr -d '"')
E "window.claunes.sessions.send('$S', 'first').then(() => $W).then(() => window.claunes.sessions.send('$S', 'second')).then(() => $W).then(() => { document.querySelector('.sp-session').click(); return $W })"
T='document.querySelector("textarea[aria-label=Message]")'
K() { E "(() => { const t = $T; t.focus(); t.dispatchEvent(new KeyboardEvent('keydown', {key: '$1', bubbles: true})); return $W.then(() => [t.value, t.selectionStart]) })()"; }
E "(() => { const t = $T; const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, 'my draft'); t.dispatchEvent(new Event('input', {bubbles: true})); return $W.then(() => t.value) })()"   # "my draft"
K ArrowUp      # ["second",0]
K ArrowUp      # ["first",0]
K ArrowUp      # ["first",0]   (oldest: nothing more)
K ArrowDown    # ["second",6]
K ArrowDown    # ["my draft",8]
K ArrowDown    # ["my draft",8]   (not browsing: native)
K ArrowUp      # ["second",0]
E "(() => { $T; document.querySelector('.send-button').click(); return $W.then(() => [$T.value, document.querySelectorAll('.slash-menu').length]) })()"   # ["my draft",0]   (P12: parked draft back)
E "window.claunes.sessions.events('$S').then(l => l.filter(e => e.type === 'user_message').map(e => e.text))"   # ["first","second","second"]
```

Then a wrapped paragraph (P10): set the value to `'word '.repeat(200)` with the setter above, put the caret in the middle
(`t.setSelectionRange(500, 500)`), `K ArrowUp` → `["word word ... ",500]` (value unchanged, no recall; a synthetic event does
not move the caret); `t.setSelectionRange(0,0)`, `K ArrowUp` → `["second",0]`.

A `/` entry (P8): send `/help` with `window.claunes.sessions.send`, open the session again, `K ArrowUp` → `["/help",0]` and
`document.querySelectorAll('.slash-menu').length` → `0`.

Stop the copy with the pid smoke printed (`kill <PID>`), never anything else.

Manual steps for waldo: none required; optionally try it in a real chat after the next release.

## User guide and changelog

- `docs/user/shortcuts.md`, table "In the message box", a new row after `Shift+Enter`:
  `` | `↑` / `↓` on the first or last line | Step through the messages you sent in this chat; `↓` past the newest brings back what you were typing | ``
- `docs/user/sessions.md`, step 1, append after "Enter sends, Shift+Enter starts a new line.":
  `↑ in an empty box (or on its first line) brings back a message you sent earlier in this chat.`
- `CHANGELOG.md` under `## Unreleased`:
  `- New: press ↑ in the message box to bring back a message you sent earlier in this chat, ↓ to go forward again. What you were typing comes back after the newest.`

## Files

Owned: `src/renderer/src/chat/promptHistory.ts`, `src/renderer/src/chat/caretRow.ts`, `tests/chatPromptHistory.test.ts`,
`tests/chatCaretRow.test.ts`.

Edits, one concern each:
- `src/renderer/src/chat/Composer.tsx`: `history` prop, `browse` state, `caretAtStart` ref and its layout effect, the key branch, the end-of-browse effect, the parked restore in `send()`.
- `src/renderer/src/chat/ChatPane.tsx`: `history={historyEntries(view.items)}` memoised.
- `docs/user/shortcuts.md`, `docs/user/sessions.md`, `CHANGELOG.md`: the lines above.
- `docs/slices/STATUS.md`: this slice's row.

## Done when

README rules, the `STATUS.md` row set to done, `npm test`, `npm run typecheck`, `npm run build` green, the smoke output as above,
the review by `claunes-reviewer` (LAND), then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
