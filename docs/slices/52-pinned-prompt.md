---
slice: 52
title: Pinned prompt
parts: 52
depends: 07, 17c, 43
owns.52: src/renderer/src/chat/pinnedPrompt.ts, src/renderer/src/chat/PinnedPrompt.tsx, tests/{chatPinnedPrompt,chatPinnedPromptView}.test.ts
edits.52: src/renderer/src/chat/MessageList.tsx, src/renderer/src/chat/chat.css
---

# Slice 52: Pinned prompt

`now`, released by waldo 2026-11-08. Depends on: 07 (chat UI), 17c (tool jump), 43 (backtick formatting in the user's bubble), all done. Decisions: 433-443 (P1-P11 below).
Owns: `src/renderer/src/chat/{pinnedPrompt.ts,PinnedPrompt.tsx}`, `tests/{chatPinnedPrompt,chatPinnedPromptView}.test.ts`. Renderer only.

## Goal

While you scroll through a long reply, the message you sent for it stays visible at the top of the transcript, as in Claude Desktop: a
2-line copy of your prompt sticks to the top once the original bubble has scrolled off, and a click on it scrolls back to the full
message. Each turn pins its own prompt, so at the bottom of the chat it is always your last message.

Out of scope: a setting to turn it off, keyboard focus on the pin, a tooltip, expanding the pin in place, formatting (code, fences) inside
the pin, any change to the full bubble (`UserText`, attachment chips), subagent conversations inside tool cards, the main process.

## Verified against the code (2026-11-08, 57401dc)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The transcript is one flat list: `view.items.map(... <ItemView/>)` inside `.chat-column` inside the scroller `.chat-scroll` | `src/renderer/src/chat/MessageList.tsx:103-109` | Items are grouped per turn here; nothing else renders the transcript |
| `MessageList` is used by every chat view: live sessions, plain chats, Archive replay, fixture route, all through `ChatPane` | `ChatPane.tsx:85`; `grep -rln ChatPane src/renderer/src` → `ArchiveBrowser.tsx`, `ChatFixtureRoute.tsx`, `SessionView.tsx` | One change covers all (P4); no new prop |
| A user item is `{ kind: 'user'; id; text; attachments: string[]; files?: AttachmentNote[]; at }` | `src/renderer/src/chat/model.ts:4` | `pinnedText` reads `text`, `files[].name`, `attachments` |
| A user bubble renders as `<div className="user-message">` with chips and `<UserText>` | `MessageList.tsx:27-50` | The observer finds the bubble as the group's `:scope > .user-message`; the bubble itself is unchanged |
| Attachment data URLs get a label from `describeAttachment(url).label` (`Image`, `Text file`, `File`, or a `LABELS` entry) | `src/renderer/src/chat/attachments.ts:30-40` | Used for the files-only pin text (P7) |
| Stick-to-bottom: `stuck` is set in `onScroll` (within 96 px of the bottom) and the layout effect scrolls to the bottom when stuck | `MessageList.tsx:21, 89-101` | A click on the pin scrolls up, so `onScroll` clears `stuck` with no new code |
| The Tasks section's tool jump calls `cardRef.current?.scrollIntoView({ block: 'start', inline: 'nearest' })` | `src/renderer/src/chat/ToolCard.tsx:56` | Without `scroll-padding-top` the pin would cover the card it jumped to (rule B9) |
| `.chat .chat-scroll { flex: 1; min-height: 0; overflow-y: auto; }` and `.chat .chat-scroll .chat-column { display: flex; flex-direction: column; gap: 18px; padding-top: 28px; ... }` | `src/renderer/src/chat/chat.css:52-68` | A group needs its own flex column with `gap: 18px`; the zero-height pin needs `margin-bottom: -18px` to add no gap |
| `.chat-scroll > :not(.theme-backdrop)` gets `position: relative` with no z-index, so `.chat-column` is positioned but not a stacking context; the drop hint (`.chat .drop-hint`, absolute, no z-index) and the slash menu (`z-index: 20`, in `.chat-footer`) come after the scroller | `src/renderer/src/theme/motion.css:28-31`, `chat.css:30-36, 858-865` | The pin's `z-index: 2` must be trapped: `isolation: isolate` on `.chat .chat-scroll .chat-column`, so the drop hint and the slash menu stay above it |
| `tests/themeBackdrop.test.ts` test 16 forbids `z-index` only in `motion.css` rules that reach `.chat-scroll`; test 14 pins the one `<ThemeBackdrop place="empty" />` line in `MessageList.tsx` | `tests/themeBackdrop.test.ts:90-110` | No z-index in a `.chat-scroll` selector; keep line `{view.items.length === 0 && <ThemeBackdrop place="empty" />}` exactly |
| Tests run with `environment: 'node'`, React output through `renderToStaticMarkup`; effects do not run | `vitest.config.mts`; `tests/panelInfoCompacted.test.ts:28-30` | Grouping and text are pure functions; the observer and click are proved in the smoke |
| `prefers-reduced-motion` is already respected elsewhere | `chat.css:734`, `src/renderer/src/theme/motion.ts:86` | Click scroll uses `behavior: 'auto'` under reduced motion |
| The chat fixture (Settings → Chat fixture) has one `user_message` with a reply; its send appends a `user_message` and a `status` | `src/renderer/src/chat/fixtures.ts:48`; `ChatFixtureRoute.tsx:20-36`; smoke of slice 43 | The smoke needs no session or login |
| No SDK or CLI behaviour is involved | this spec | No probe |

## Behaviour

B1. **Grouping** (`groupTurns` in `pinnedPrompt.ts`). Items are cut into turn groups: a group starts at each `user` item and holds every
item after it up to the next `user` item. Items before the first `user` item form one leading group with `user: null`. Keys: `lead` for the
leading group, `turn:<user.id>` otherwise. Order is the order of `view.items`.

B2. **Markup** (`MessageList`). The leading group renders its items directly in `.chat-column`, no wrapper. Every other group renders as

```html
<section class="turn-group">
  <PinnedPrompt .../>            <!-- only when pinnedText(user).text !== '' -->
  <div class="user-message">…</div>   <!-- the unchanged ItemView of the user item -->
  …the group's other items, each its unchanged ItemView…
</section>
```

`itemKey` stays as it is for the items; the section's key is the group key. The empty-state lines (`chat-empty`, `ThemeBackdrop`) are unchanged.

B3. **Pin text** (`pinnedText` in `pinnedPrompt.ts`, P5, P7). `text` with every run of whitespace (`/\s+/g`, newlines included) replaced by
one space, then trimmed. Backticks and fences stay as typed. If that is empty: the names of `files` (in order), then
`describeAttachment(url).label` of each `attachments` entry (in order), joined with `', '`, and `filesOnly: true`. If that is empty too:
`{ text: '', filesOnly: false }` and the group gets no pin.

B4. **When the pin shows** (`usePinned` in `PinnedPrompt.tsx`, P8). An `IntersectionObserver` with `root` = the scroller and `threshold: 0`
watches the group's bubble (`groupEl.querySelector(':scope > .user-message')`). The pin is shown when the entry is not intersecting and
`entry.boundingClientRect.bottom <= entry.rootBounds.top` (bubble entirely above the visible top); hidden otherwise (visible, or below).
Initial state hidden. The observer is created in a `useEffect` keyed on the bubble and scroller elements and disconnected on cleanup. No
scroll listener.

B5. **Where it sits** (`chat.css`, P1, P10). `.chat .pinned-prompt` is `position: sticky; top: 0; height: 0; z-index: 2; margin-bottom: -18px;`
(zero height and the cancelled gap mean showing or hiding it never moves the layout). Its strip overflows downward. Because it is sticky
inside its `section`, it is pushed up and out as the end of its turn passes the top; for at most its own height it overlaps the next
bubble while it leaves (P10, accepted).

B6. **Look** (`chat.css`, P3, P6). `.chat .pinned-prompt-strip`: `background: var(--c-bg); border-bottom: 1px solid var(--c-line);
margin: 0 -24px; padding: 8px 24px;` and `visibility: hidden; pointer-events: none;` unless `.chat .pinned-prompt[data-shown='true']
.pinned-prompt-strip` sets `visibility: visible; pointer-events: auto; cursor: pointer;`. `.chat .pinned-prompt-bubble`: `display:
-webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; width: fit-content; max-width: 100%; box-sizing:
border-box; background: var(--c-user-bubble); border-radius: 14px; padding: 6px 14px; overflow-wrap: anywhere; user-select: none;`.
`.chat .pinned-prompt-bubble.files { color: var(--c-muted); }`. No attachment chips in the pin.

B7. **Click** (`PinnedPrompt.tsx`, P3). A click on the strip calls `bubble.scrollIntoView({ block: 'start', behavior })`
with `behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'`. The bubble is then visible, so the pin
hides by B4. Leaving the bottom clears stick-to-bottom through the existing `onScroll`.

B8. **Not focusable, not read twice, not copied** (P9). The pin element carries `aria-hidden="true"`, no `tabIndex`, no `title` (P11), and the
bubble `user-select: none`, so Tab, screen readers and Cmd+C (slice 38's clean copy) see only the original bubble.

B9. **Tool jump stays visible** (`chat.css`). Add `scroll-padding-top: 80px;` to the existing `.chat .chat-scroll` rule, so a
`scrollIntoView({ block: 'start' })` (tool jump, B7) lands below the pin strip. Setting `scrollTop` (stick-to-bottom) ignores it.

B10. **Stacking** (`chat.css`). Add `isolation: isolate;` to the existing `.chat .chat-scroll .chat-column` rule so the pin's `z-index: 2` stays
inside the column; the drop hint and the slash menu stay above the pin. No `z-index` in any rule whose selector contains `.chat-scroll`.

B11. `.chat .turn-group { display: flex; flex-direction: column; gap: 18px; }` keeps today's spacing; the bubble keeps `align-self:
flex-start` from its own rule.

## Interfaces

```ts
// src/renderer/src/chat/pinnedPrompt.ts (new, pure, no React)
import type { ChatItem } from './model'
export type UserItem = Extract<ChatItem, { kind: 'user' }>
export interface TurnGroup {
  key: string            // 'lead' | `turn:${user.id}`
  user: UserItem | null  // null only for the leading group
  items: ChatItem[]      // the items after the user item (all items for the leading group)
}
export function groupTurns(items: ChatItem[]): TurnGroup[]
export function pinnedText(item: UserItem): { text: string; filesOnly: boolean }
```

```tsx
// src/renderer/src/chat/PinnedPrompt.tsx (new)
import type { RefObject } from 'react'
/** True while the group's `.user-message` lies entirely above the scroller's visible top (B4). */
export function usePinned(group: RefObject<HTMLElement | null>, scroller: RefObject<HTMLElement | null>): boolean
/** Presentational; `onClick` scrolls the bubble into view (B7). */
export function PinnedPrompt(props: { text: string; filesOnly: boolean; shown: boolean; onClick: () => void }): React.JSX.Element
// renders: <div class="pinned-prompt" aria-hidden="true" data-shown="true|false"><div class="pinned-prompt-strip" onClick>
//            <div class="pinned-prompt-bubble[ files]">{text}</div></div></div>
/** One turn: the section, its pin and its items (B2). `renderItem` is MessageList's ItemView call. */
export function TurnGroupView(props: {
  group: TurnGroup & { user: UserItem }
  scroller: RefObject<HTMLDivElement | null>
  renderItem: (item: ChatItem) => React.ReactNode
}): React.JSX.Element
```

`MessageList.tsx`: `groupTurns(view.items)`; the leading group's items through the existing `ItemView` map; every other group through
`<TurnGroupView key={group.key} group={group} scroller={scroller} renderItem={...} />`, where `renderItem` renders the same
`<ItemView key={itemKey(item, index)} .../>` as today (the index is the item's index in `view.items`, so keys do not change). Nothing in
`contracts.ts`, `ipc.ts` or the main process.

## Decisions

Follows 76 (empty session), slice 17c's tool jump, slice 38 (clean copy), slice 43 (UserText stays the full bubble). Choices by waldo,
2026-11-08, released 2026-11-08 as decisions 433-443 (P1 = 433 ... P11 = 443):

- **P1** Which message: per turn, as Claude Desktop. Each prompt sticks while you scroll through its own reply; scroll up into an older turn and its prompt takes over; at the bottom it is your last message.
- **P2** Height: clamped to 2 lines with an ellipsis; attachment chips not shown in the pin.
- **P3** Click: scrolls the transcript to the full original message (smooth, `auto` under reduced motion).
- **P4** Where: everywhere `MessageList` renders (live sessions, plain chats, Archive replay, fixtures); no prop.
- **P5** When shown: only once the original bubble has scrolled entirely off the top (IntersectionObserver), as Desktop.
- **P6** Look: the user-bubble colour and radius, on an opaque strip in the chat background colour with a thin bottom line.
- **P7** No text, only attachments: the file names joined by `', '`, muted.
- **P8** Rendering: plain text, whitespace and newlines collapsed to single spaces, backticks as typed; no code styling, no Copy button.
- **P9** Mouse-only: `aria-hidden`, not focusable, `user-select: none`.
- **P10** Hand-off between turns: the strip is pushed off by the end of its turn (plain sticky), a brief overlap with the next bubble accepted.
- **P11** No tooltip.

## Tests (Red first)

`tests/chatPinnedPrompt.test.ts` (pure, items built by hand or with `reduceEvents`):

- T1 `groupTurns([])` → `[]`.
- T2 items `notice, user u1, assistant a1, turn, user u2, assistant a2` → 3 groups: `{ key: 'lead', user: null, items: [notice] }`, `{ key: 'turn:u1', user: u1, items: [a1, turn] }`, `{ key: 'turn:u2', user: u2, items: [a2] }`.
- T3 items starting with `user u1` → no `lead` group; first key `turn:u1`.
- T4 two `user` items in a row (u1, u2) → two groups, the first with `items: []`.
- T5 `pinnedText` of text `'a\n\n  b\tc '` → `{ text: 'a b c', filesOnly: false }`.
- T6 `pinnedText` of text ``'```ts\nconst a = 1\n```'`` → `{ text: '```ts const a = 1 ```', filesOnly: false }`.
- T7 `pinnedText` of text `''`, files `[{ name: 'spec.pdf', kind: 'pdf', size: 1, delivery: 'path' }]`, attachments `['data:image/png;base64,AAAA']` → `{ text: 'spec.pdf, ' + describeAttachment('data:image/png;base64,AAAA').label, filesOnly: true }`.
- T8 `pinnedText` of text `'  \n '`, no files, no attachments → `{ text: '', filesOnly: false }`.
- T9 `pinnedText` of text `'hi'` with files → `{ text: 'hi', filesOnly: false }` (text wins).

`tests/chatPinnedPromptView.test.ts` (`renderToStaticMarkup`):

- T10 `MessageList` on `reduceEvents` of two `user_message` events each followed by an `assistant_message` → exactly two `<section class="turn-group">`; in each, `class="pinned-prompt"` appears before `class="user-message"`.
- T11 the pin markup carries `aria-hidden="true"` and `data-shown="false"`, no `tabindex`, no `title`, and the flattened text (`'first line second'` for `'first line\nsecond'`).
- T12 a `user_message` with text `''` and no attachments → its section has no `pinned-prompt`.
- T13 a `notice` before the first `user_message` → the notice's markup comes before the first `turn-group` and is not inside a `section`.
- T14 `PinnedPrompt` with `filesOnly: true, shown: true` → `class="pinned-prompt-bubble files"` and `data-shown="true"`.
- T15 `chat.css` (comment-stripped, parsed as in `tests/chatTranscriptEmphasis.test.ts`): `.chat .pinned-prompt` has `position: sticky`, `top: 0`, `height: 0`, `margin-bottom: -18px`; `.chat .pinned-prompt-bubble` has `-webkit-line-clamp: 2` and `user-select: none`; `.chat .chat-scroll` has `scroll-padding-top: 80px`; `.chat .chat-scroll .chat-column` has `isolation: isolate`; no rule in `chat.css` whose selector contains `.chat-scroll` has `z-index`.
- T16 the unchanged tests still pass: `tests/panelInfoCompacted.test.ts`, `tests/themeBackdrop.test.ts` (14, 16), `tests/chatTranscriptEmphasis.test.ts`.

**Mutation:** in `pinnedText`, drop the `.replace(/\s+/g, ' ')`. T5 must fail (and T6, T11).

## Smoke

Only a test copy; no session or login, because the fixture route runs none.

```sh
SCRATCH=$(mktemp -d)
scripts/build-app-copy.sh --adhoc     # prints the bundle path
CLAUNES_HOME="$SCRATCH" SMOKE_APP="<printed bundle path>" SMOKE_KEEP=1 scripts/smoke.sh 9352
node scripts/eval-window.mjs 9352 "[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Settings').click(); 1"
sleep 1
node scripts/eval-window.mjs 9352 "document.querySelector('section[aria-label=\"Chat fixture\"] button').click(); 1"
node scripts/eval-window.mjs 9352 "const s=document.querySelector('.chat-scroll'); s.style.flex='none'; s.style.height='220px'; 1"
```

- S1 `scrollTop = 0`: every `.pinned-prompt` has `data-shown="false"`, its strip's computed `visibility` is `hidden`.
- S2 Set `scrollTop` so the first `.turn-group > .user-message` is entirely above the scroller (its `getBoundingClientRect().bottom` < the scroller's `top`) while the group is still in view; wait 200 ms: the first pin has `data-shown="true"`, computed `visibility` `visible`, its strip's rect `top` equals the scroller's rect `top` (±1 px), its bubble's `offsetHeight` is at most 2 lines plus padding (≤ 2 × computed `line-height` + 14).
- S3 Click the strip (`.dispatchEvent(new MouseEvent('click',{bubbles:true}))`); wait 800 ms: the bubble's rect `top` ≥ the scroller's rect `top`, and `data-shown="false"`.
- S4 Send `` second `x` `` + newline + `line` through the composer (slice 43's setter recipe, then Cmd+Enter or the Send button): a second `section.turn-group` exists, its `.pinned-prompt-bubble` `textContent` is `` second `x` line ``.
- S5 `getSelection().selectAllChildren(document.querySelector('.chat-scroll .chat-column'))`: `getSelection().toString()` contains the second message's text `second` exactly once.
- S6 Stacking: with the first pin shown (as in S2), `document.elementFromPoint` at the strip's centre returns the strip or its bubble, and the `.chat-column`'s computed `isolation` is `isolate`.

Stop only this copy (`SMOKE_KEEP=1` prints its pid). Nothing touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.

### Manual steps for waldo (after landing, not blocking)

- M1 In a real session with a long reply: scroll down through it; the prompt pins; scroll into an older turn and its prompt takes over; click jumps back. Check one light and one dark theme.
- M2 A tool jump from the Tasks section lands with the card head visible below the pin strip.

## Files

Owned: `src/renderer/src/chat/pinnedPrompt.ts`, `src/renderer/src/chat/PinnedPrompt.tsx`, `tests/chatPinnedPrompt.test.ts`,
`tests/chatPinnedPromptView.test.ts`.

Edits to other slices' files, one concern each:

- `src/renderer/src/chat/MessageList.tsx` (slice 07): render groups (B2); `ItemView`, `itemKey`, the scroll logic and the `ThemeBackdrop` line unchanged.
- `src/renderer/src/chat/chat.css` (slice 07): `scroll-padding-top: 80px` in `.chat .chat-scroll`, `isolation: isolate` in `.chat .chat-scroll .chat-column`, and one appended block `/* Slice 52: pinned prompt */` with the B5, B6, B11 rules.
- `docs/slices/STATUS.md`: row 52. `docs/slices/README.md`: row 52. `README.md`: one sentence in the chat description.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the smoke above passed; README (one sentence: your prompt stays pinned at the top
while you read its reply) and the `STATUS.md` row updated; `claunes-reviewer` returns LAND; committed on main as `Slice 52: Pinned prompt`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
