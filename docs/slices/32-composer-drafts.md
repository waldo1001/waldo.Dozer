---
slice: 32
title: Composer drafts survive navigation
parts: 32
depends: 07, 08, 21b
owns.32: src/renderer/src/chat/drafts.ts, src/renderer/src/chat/useDraft.ts, tests/chatDrafts.test.ts, tests/chatComposerDraft.test.ts
edits.32: src/renderer/src/chat/Composer.tsx, src/renderer/src/chat/ChatPane.tsx, src/renderer/src/chat/useAttachments.ts, src/renderer/src/chat/ChatFixtureRoute.tsx, src/renderer/src/archive/ArchiveBrowser.tsx, src/renderer/src/overview/SessionView.tsx, README.md, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 32: Composer drafts survive navigation

`now`, released by waldo 2026-11-06. One slice, one Sonnet session, renderer only. Depends on: 07, 08, 21b (all on `main`).
Decisions: 22, 76, 79, 90, 99, 120-132. Owns: see "Files".

waldo's request (verbatim): "When I click away from a chat, while I was typing a message, I lose the already types message. Make it so that I don't lose that message."

## Goal

Text and attachments typed into a chat's composer stay with that chat while the app stays open: moving to another session, tab, space or screen and coming back shows them again, and they
clear on send. A send that main refuses puts the message back instead of losing it.

Out of scope, by name: surviving an app quit (W1), any write to disk, the database or a config dir; a "has a draft" marker in the sidebar or tabs (P8); a warning at quit, window close, reload or Done about an unsent draft (P5, P9);
the typed text of `PermissionCard`, `PlanCard` and `QuestionCard` (P6); changing when the composer is blocked (P10, see "Finding" below); any change in `src/main`, `src/preload` or `src/shared`.

## Verified against the code (2026-11-06, commit a6d5a63)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| **Root cause, text:** the typed text is local component state of `Composer` | `src/renderer/src/chat/Composer.tsx:29` (`useState('')`) | It dies when `Composer` unmounts; move it out of the component |
| **Root cause, attachments:** the attachment list is local state of a hook called by `ChatPane` | `src/renderer/src/chat/useAttachments.ts:35,38`, `src/renderer/src/chat/ChatPane.tsx:47` | Same; move it to the same store |
| **Root cause, the unmount:** switching session unmounts the whole chat, on purpose, at every level | `ChatPane key={id}` `src/renderer/src/overview/SessionView.tsx:187`; `SessionView key={summary.id}` `src/renderer/src/workspace/Pane.tsx:23`; `SessionView key={id}` `src/renderer/src/workspace/WorkspaceRoute.tsx:32`; `SpaceWorkspace key={target.path}` `WorkspaceRoute.tsx:43`; `Detail` swaps routes `src/renderer/src/App.tsx:19-24` | The keys stay. A store outside the React tree, keyed by session id, is the fix; the key isolation also gives per-chat separation |
| Slice 21 recorded this loss as an implementation choice, not a numbered decision ("its composer draft is lost on switch, exactly as switching sessions loses it today") | `docs/slices/21-session-tabs.md:372`; `grep -n -i "draft\|composer" DECISIONS.md` finds only decisions 76, 79, 104, none on keeping or losing a draft | No decision is contradicted; this slice replaces that note |
| Only visible panes are mounted: a split going below 720 px unmounts one pane | `src/renderer/src/workspace/SpaceWorkspace.tsx:59,181-194` | Resizing and unsplitting also lost a draft; the store covers them |
| The same session is never in both panes | `reconcileLayout` R3 `src/renderer/src/workspace/layout.ts:71-72`; `showInPane` `layout.ts:91-98` | One mounted composer per key; `useSyncExternalStore` would keep two in sync anyway |
| `ChatPane` has exactly three call sites | `grep -rnE "<ChatPane" src/renderer/src`: `SessionView.tsx:186`, `ChatFixtureRoute.tsx:20`, `ArchiveBrowser.tsx:180` (read-only, no composer, `ChatPane.tsx:71`) | A required `draftKey` prop lets `npm run typecheck` catch a missed site |
| Composer holds: text, attachment list, local `problems` and `error`. No input history, no pending edit, no queued-message UI, no recall key | `Composer.tsx:29-30,101-106`; `useAttachments.ts:35-37`; `grep -n -i "history\|arrow\|queue" src/renderer/src/chat/Composer.tsx` finds none | The inventory in B2 is complete |
| A message sent while working goes to the SDK queue at once; it is not held by the composer | `src/shared/sessionState.ts:25-26`; `manager.ts:857-859` | Nothing to keep after a successful send |
| Send clears at once, before the outcome; a rejection only reaches `.sv-error`, and the text is gone | `Composer.tsx:58-63`; `SessionView.tsx:193` | Must change; see B5 |
| If the view has unmounted when the send fails, the error line is lost too (`setError` of an unmounted component) | `SessionView.tsx:37,74,193` | The failure is stored with the draft (B5) |
| Every rejection of `send` happens before the message enters the log | `manager.ts:295-309`: `require`, `assertNotHandingOver`, `transition`, `buildUserMessage`, `ensureRun`, `assertNoHandoverSince` all precede `beginTurn`, which appends `user_message` (`manager.ts:857`) | A restored message is never also in the chat log. A turn that fails later (after `beginTurn`) IS in the log and is not restored |
| Done sessions can still be sent to (`done: 'working'`) and "Open session" opens one with a composer | `sessionState.ts:26`; `layout.ts:262-265` (`single`); `WorkspaceRoute.tsx:32` | A draft on a Done session is reachable, see P5 |
| A picked file is valid only for this app run; main keeps the grant list | Decision 79; `src/main/ipc/sessions.ts:33,79` | Consistent with W1: nothing outlives the run |
| Closing the last window does not quit; reopening creates a new window, so a new renderer | `src/main/index.ts:178-180,190,33`; decision 22 | A renderer store does not survive it, see P1 |
| The default menu holds Cmd+W (Close Window) and Cmd+R (Reload); the app sets no menu | `docs/SDK-FACTS.md:493-494` | Same, see P1. Smoke step S11 observes the reload |
| Tests run in Node with no DOM; `renderToStaticMarkup` of renderer components is the precedent. jsdom and testing-library are not dependencies | `vitest.config.mts:12`; `tests/chatRunButton.test.ts:1-2`; `grep -n "jsdom\|testing-library" package.json` finds none | Logic goes in a pure module; wiring is proven by types, static render and smoke. No new dependency (every dependency is a pinned choice) |
| `Composer.tsx` imports `useAttachments` only as a type; `lib/api.ts` needs `window` at import | `Composer.tsx:7`; `src/renderer/src/lib/api.ts:14-15` | `Composer` can be rendered in a test; `ChatPane` and `useAttachments` cannot, and `drafts.ts` must not import `api` |
| The fake SDK has a question script; `send` while waiting rejects with `Session cannot handle "send" while waiting`; the composer blocks only `permission` | `src/main/sessions/devFakeSdk.ts:282`; `sessionState.ts:21,26`; `Composer.tsx:31` | A natural send failure for the smoke, no new fake code. See "Finding" |
| Empty text with attachments is accepted by main | `src/main/sessions/validate.ts:30-33` | The existing `canSend` rule stays |
| `addDrafts` renumbers what it adds and dedupes paths, max 10 | `src/renderer/src/chat/attachmentState.ts:25-38` | Reuse it for adding and for the merge in B5 |
| Slice number | `node scripts/slice-queue.mjs reserve` printed 32 (decision 118); 31 was never reserved and stays a gap | 32 |

**Finding (waldo chose to keep this, P10):** while a question card waits the composer stays enabled (`Composer.tsx:31` only blocks `permission`), and main refuses the send (`sessionState.ts:26`). Today that message is lost.
This slice makes it come back with an error (B5); it does not change the blocking.

## Probes

None. Nothing here uses the SDK or the CLI; `useSyncExternalStore` is public API of the pinned React 19.3.1 (`package.json:24`). The one Electron behaviour this relies on, that a reload clears renderer memory, is observed in smoke step S11.

## Behaviour

**B1 The store.** `src/renderer/src/chat/drafts.ts` holds a module-level `draftStore = createDraftStore()`: a `Map` from key to `Draft`, in renderer memory only (W1). The key is the session id; the fixture route uses `FIXTURE_DRAFT_KEY = 'fixture'` (session ids are UUIDs).
An entry whose `text === ''` and `attachments.length === 0` and `sendError === null` is removed from the map (so `size()` counts real drafts); `get` of an unknown key returns the frozen constant `EMPTY_DRAFT`. No code in this slice touches `localStorage`, `sessionStorage`, `indexedDB` or IPC for drafts. No cap on the number of drafts: entries exist only where the user left something, they end with the app, and one draft is bounded by decision 79 (10 files, 5 MB per dropped file).

**B2 What the composer holds, and what survives navigation** (implemented by the store, `Composer` and `useAttachments`):

| Item | Survives navigation? | Where it lives | Survives quit/reopen? |
|---|---|---|---|
| Typed text, exactly as typed (including whitespace and newlines) | **Yes** | `Draft.text` | No (W1) |
| Picked files (by path) | **Yes** | `Draft.attachments` | No (W1) |
| Dropped and pasted files (data URLs, including pasted images) | **Yes** | `Draft.attachments` | No (W1) |
| A pick or drop still in flight when the user leaves | **Yes**, it lands on the chat it was started from: the callbacks in `useAttachments` close over `draftKey` | `Draft.attachments` | No (W1) |
| Caret and selection | **Yes** (P3): `Draft.selection`, set by the textarea's `onSelect`, restored on mount with `setSelectionRange` | `Draft.selection` | No |
| Keyboard focus | Returns to the composer when the chat opens with a draft (P3) | none; `Composer` mount effect | No |
| A failed send's error line | **Yes**, until the draft is next edited or sent (B5) | `Draft.sendError` | No |
| Attachment notes and errors ("At most 10 files per message.", "x could not be read.") | No: transient feedback about one action | `useAttachments` local state, as today (`useAttachments.ts:36-37`) | No |
| Textarea height | Recomputed on mount by the existing effect (`Composer.tsx:38-43`) | none | n/a |
| Textarea scroll offset, native undo stack, an uncommitted IME composition | No: owned by the DOM element | none | No |
| Input history, pending edit, queued message | Do not exist in this app (see the table above) | none | n/a |
| Usage band, drag hint, Stop button | Not draft: derived from session state | none | n/a |

**B3 Every way of clicking away** (the draft stays with the session id in all of them; the composer shown is always that of the session on screen):

| Action | Draft |
|---|---|
| Another tab or sidebar session in the same space | Survives |
| Another space (`SpaceWorkspace` remounts) | Survives |
| Cmd+1..9, Cmd+K, a notification click, Needs me, "Continued from" links | Survives |
| Settings, Archive, a profile or account screen, Home, a Done session's history view | Survives |
| Clicking an account or a profile (sidebar filter and its screen): a session keeps its account, nothing is keyed by account | Survives; each session's draft stays on that session |
| Moving a session between panes, split on and off, window below 720 px unmounting a pane, panel toggles | Survives |
| Right panel, terminal or the other pane taking focus | Survives (no unmount) |
| Closing a chat = marking it Done (tab × or the Done button) | Survives, kept on the Done session, reachable through "Open session" (P5) |
| Continue on another account | Stays on the source; the new session starts empty (P2) |
| Opening the same session read-only (archive replay, history view) | No composer shown, the draft is untouched and is there when the live chat opens |
| Closing the window and reopening it (Cmd+W, red button), or Cmd+R | **Lost**: a new renderer (P1) |
| Quitting and reopening the app, or a crash | **Lost**, all composers start empty (W1, waldo). No warning at quit |

**B4 Send clears.** `submitDraft` (`drafts.ts`) removes the entry with `take(key)` before it calls `onSend`, so the composer is empty at once, as today (`Composer.tsx:61-62`), and stays empty when the user comes back. `Composer.send()` calls `submitDraft`, then `attachments.clear()` (which resets the hook's local notes and error). `Composer` keeps its `canSend` guard unchanged. `onSend` gets `text.trim()` and `toSendAttachments(attachments)`, as today.

**B5 A send that fails** (P4). A rejected `onSend` promise, or a synchronous throw from it, means nothing reached the chat log (table above). `submitDraft` then calls `restoreFailed(key, sent, reason)`, keyed to the chat it was sent from, whichever chat is on screen by then:

- Empty composer: text (as typed, untrimmed) and attachments come back.
- User has typed or attached something since: `text` = sent text + `\n\n` + current text; `attachments` = `addDrafts(sent.attachments, current.attachments)` (sent first; dedupes paths; a problem string such as `At most 10 files per message.` joins the error, the overflow is dropped). Nothing typed is ever discarded.
- `sendError` = `Not sent: <reason>` plus any problem, one space between. `reason` comes from `sendFailureText(e)`: `e.message` with `/^Error invoking remote method '[^']+': (Error: )?/` removed (the same pattern as `SessionView.tsx:74`), or `String(e)`.
- `Composer` shows `sendError` in the existing `<div className="composer-error" role="alert">`, above the attachment error. It is cleared by `setText`, `addAttachments`, `removeAttachment` and `take`.
- `SessionView.tsx:193` becomes `onSend={(text, attachments) => api.sessions.send(id, text, attachments)}`, with no `.catch(report)`: the failure shows once, in the composer, also after navigating away and back.
- A turn that fails after main accepted it (an error result, a crash) is not a failed send: the message is in the log, an error notice follows as today, nothing is restored.
- A fulfilled send does nothing further; `onSend` returning `undefined` (fixture, archive) counts as fulfilled.

**B6 One chat's draft never appears in another.** Every read and write goes through the key the component was mounted with. `SessionView` passes `draftKey={id}`; `draftKey` is a required prop of `ChatPane` and `Composer` so a missed call site does not compile. `useAttachments(draftKey)` and `useDraft(draftKey)` close over it. Async callbacks never read "the current session".

**B7 Blocked composer.** While a permission card waits (`Composer.tsx:31`) the draft shows in the disabled textarea and Send stays disabled, as today.

**B8 Return to a chat** (P3). In `Composer`, a mount effect: when the draft is not empty and `shortcutsActive`, focus the textarea, and if `Draft.selection` is set apply `setSelectionRange(start, end)` first. It runs on mount only (`[]` dependencies), so clicking into a split pane later never steals focus. The existing `autoFocus` effect (`Composer.tsx:34-36`) is untouched. `onSelect` and `onChange` write the textarea's `selectionStart` and `selectionEnd` with `setSelection`, which does not notify subscribers (no re-render) and is ignored when there is no entry.

## Interfaces

`src/renderer/src/chat/drafts.ts` (new; pure; imports only `attachmentState`; no `react`, no `api`):

```ts
import { addDrafts, removeDraft, toSendAttachments, type DraftAttachment, type NewDraft } from './attachmentState'
import type { SendAttachment } from '../../../shared/contracts'

export interface Draft {
  text: string
  attachments: DraftAttachment[]
  selection: { start: number; end: number } | null
  sendError: string | null
}
export const EMPTY_DRAFT: Draft // Object.freeze({ text: '', attachments: [], selection: null, sendError: null }), attachments frozen too
export const FIXTURE_DRAFT_KEY = 'fixture'

export interface DraftStore {
  /** Referentially stable until that key changes (required by useSyncExternalStore). */
  get(key: string): Draft
  subscribe(key: string, listener: () => void): () => void
  /** Clears sendError. */
  setText(key: string, text: string): void
  /** No notification; ignored when the key has no entry. */
  setSelection(key: string, start: number, end: number): void
  /** Through addDrafts; clears sendError; returns its problems. */
  addAttachments(key: string, incoming: NewDraft[]): string[]
  /** Clears sendError. */
  removeAttachment(key: string, id: number): void
  /** Empties the attachments only, keeping the text. */
  clearAttachments(key: string): void
  /** Returns the draft and removes the entry (B4). */
  take(key: string): Draft
  /** B5. */
  restoreFailed(key: string, sent: Draft, reason: string): void
  /** Entries in the map (tests). */
  size(): number
}
export function createDraftStore(): DraftStore
export const draftStore: DraftStore

/** B5: the text of a failure. */
export function sendFailureText(error: unknown): string

export type SendFn = (text: string, attachments: SendAttachment[]) => void | Promise<void>
/**
 * B4 and B5: take, send, restore on failure. Synchronous up to and including the onSend call; the restore runs later,
 * in a promise reaction, also for a synchronous throw:
 *   const sent = store.take(key)
 *   new Promise<void>((resolve) => resolve(onSend(sent.text.trim(), toSendAttachments(sent.attachments))))
 *     .catch((e) => store.restoreFailed(key, sent, sendFailureText(e)))
 * Returns a promise that settles after that reaction, and never rejects (tests await it; Composer ignores it with void).
 */
export function submitDraft(store: DraftStore, key: string, onSend: SendFn): Promise<void>
```

`src/renderer/src/chat/useDraft.ts` (new):

```ts
export function useDraft(key: string): Draft {
  // Third argument: the same snapshot for renderToStaticMarkup, which throws without it.
  const subscribe = useCallback((listener: () => void) => draftStore.subscribe(key, listener), [key])
  const snapshot = useCallback(() => draftStore.get(key), [key])
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}
```

Edits:

- `Composer.tsx`: `Props` gains `draftKey: string`; `onSend: SendFn`. Line 29 becomes `const draft = useDraft(draftKey); const text = draft.text`. `setText(x)` calls become `draftStore.setText(draftKey, x)`. `send()` per B4. B8's effect and handlers. The `composer-error` line of B5.
- `ChatPane.tsx`: `ChatPaneProps` gains required `draftKey: string`; `onSend: SendFn`; line 47 becomes `useAttachments(draftKey)`; passes `draftKey` to `Composer`.
- `useAttachments.ts`: signature `useAttachments(draftKey: string): AttachmentsApi`. `items` comes from `useDraft(draftKey).attachments`; `current` (line 38) and `setItems` go. `commit` does `setProblems([...extraProblems, ...draftStore.addAttachments(draftKey, incoming)])`. `remove` calls `draftStore.removeAttachment`, `clear` calls `draftStore.clearAttachments`; both keep resetting `problems` and `error`. `AttachmentsApi` is unchanged.
- `SessionView.tsx:186-193`: `draftKey={id}` and B5's `onSend`.
- `ChatFixtureRoute.tsx:20`: `draftKey={FIXTURE_DRAFT_KEY}`. `ArchiveBrowser.tsx:180`: `draftKey={hit.sessionId}` (read-only: nothing writes to it).

`src/shared/contracts.ts`, `src/shared/ipc.ts`, `src/preload/**`, `src/main/**`: no change.

## Decisions

Followed: 22 (closing the window does not quit), 76 (empty-session placeholder and focus unchanged), 79 (attachment rules, limits and kinds unchanged, drop limits stay), 90 (handover creates a new session id), 99 (tabs and panes unchanged).

From waldo's brief for this spec (requirements): the draft clears on send; a draft of one chat never shows up in another.

All chosen by waldo, 2026-11-06:

| Id | Decision | Choice |
|---|---|---|
| 120 (W1) | Drafts in memory only | Drafts do not survive quitting the app; they only survive navigating while it stays open. No writes to disk, the database or a config dir; a quit and reopen starts with empty composers. |
| 121 (P1) | Window close and Cmd+R | Renderer memory: closing the window (Cmd+W, the red button) or Cmd+R loses drafts while the app stays open. |
| 122 (P2) | Continue on another account | The draft stays on the source; the continuation starts empty. |
| 123 (P3) | Coming back to a chat with a draft | Focus the composer and restore the caret (B8). |
| 124 (P4) | Send failure | Clear at once, restore on rejection, merge with anything typed since (B5). Past 10 files the newest are dropped and the error says so. |
| 125 (P5) | A draft on a session marked Done | Keep it, no warning; it shows through "Open session". |
| 126 (P6) | Typed text in `PermissionCard.tsx:28`, `pickers/PlanCard.tsx:24`, `QuestionCard.tsx:88` | Not in this slice. |
| 127 (P7) | Attachments | Picked, dropped and pasted files stay with the draft, as the text does (B2). No cap on the number of drafts (B1). |
| 128 (P8) | A draft marker in the sidebar or on a tab | None. |
| 129 (P9) | A warning before drafts are lost | None, at quit, window close or reload. |
| 130 (P10) | Composer while a question card waits | Stays enabled; main's refusal comes back as `Not sent: <reason>` with the message restored. The smoke uses this as its failing send. |
| 131 (P11) | Merge order after a failed send | Failed message first, a blank line (`\n\n`), then what was typed since (B5). |
| 132 (P12) | When `Not sent: <reason>` clears | On the next edit of text or attachments, or the next send; it survives navigating away and back (B5). |

## Tests (Red first)

`tests/chatDrafts.test.ts`, each on a fresh `createDraftStore()`:

- T1: `setText('a','hi')`, then `get('a').text` is `hi`, `size()` is 1.
- T2: `setText('a','one')`, `addAttachments('a',[picked])`; `get('b')` is `EMPTY_DRAFT` and `get('a').attachments` has 1 item; a listener on `b` is not called by a write to `a`.
- T3: `setText('a','x')`, then `setText('a','')`: `size()` is 0 and `get('a')` is `EMPTY_DRAFT`.
- T4: `setText('a','  keep \n')`: `get('a').text` is exactly `  keep \n`.
- T5: `get` returns the same object twice with no write in between, and a different one after `setText` on that key.
- T6: `addAttachments` 11 files: 10 items, returned problems contain `At most 10 files per message.`; `removeAttachment` removes the one by id.
- T7: `setSelection('a',1,2)` with no entry leaves `size()` 0; with an entry stores it and does not call a subscribed listener.
- T8: `submitDraft` with `setText('a',' hi ')` and a resolving `onSend` spy: spy got `('hi', [])`; synchronously after the call `size()` is 0; after awaiting, still 0.
- T9: `submitDraft`, attachment-only draft with picked file: spy got `('', [{ path, name, kind }])`.
- T10: `onSend` rejecting with `new Error("Error invoking remote method 'sessions:send': Error: nope")`: after await, `get('a').text` is the untrimmed original, attachments are back, `sendError` is `Not sent: nope`.
- T11: `onSend` throwing synchronously: as T10; `submitDraft` itself does not throw and its promise does not reject.
- T12: failure after later typing: `onSend` a deferred promise, `setText('a','later')`, reject: text is `<sent>\n\nlater`.
- T13: failure after later attaching: sent has `x.txt`, then add `y.txt`, reject: names are `['x.txt','y.txt']`, same path sent twice appears once.
- T14: overflow on merge: sent 6 files, 6 more added meanwhile, reject: 10 items, `sendError` contains `Not sent: nope` and `At most 10 files per message.`.
- T15: failure lands on its own key: `submitDraft('a')` deferred, `setText('b','other')`, reject: `get('b').text` is `other`, `sendError` of `b` is null, `a` has the message.
- T16: after T10, `setText` clears `sendError` and keeps the text; a new `addAttachments` clears it too.
- T17: `onSend` returning `undefined`: nothing restored, `size()` 0.
- T18: `sendFailureText('str')` is `str`; `new Error('plain')` gives `plain`.
- T19: source text of `chat/drafts.ts`, `chat/useDraft.ts`, `chat/useAttachments.ts`, `chat/Composer.tsx` read with `readFileSync`: none matches `/localStorage|sessionStorage|indexedDB|document\.cookie/` (W1).

`tests/chatComposerDraft.test.ts`, `renderToStaticMarkup(createElement(Composer, …))` with the singleton `draftStore`, a unique key per test, and a fake `AttachmentsApi` (`items: draftStore.get(key).attachments`, `delivery: []`, `notes: []`, `error: null`, no-op functions):

- T20: `draftStore.setText(key,'draft a')`: output contains `>draft a</textarea>`.
- T21: a draft on key A, render key B: output has no `draft a` and contains `aria-label="Message"`.
- T22: draft with `sendError` via `restoreFailed(key, sent, 'nope')`: output contains `Not sent: nope` in `class="composer-error"`.
- T23: `waitingKind: 'permission'` with a draft: `disabled` textarea, text present, placeholder `Answer the permission card first`.

**Mutation M1:** in `createDraftStore().get`, replace the lookup by key with the first value of the map (`entries.values().next().value ?? EMPTY_DRAFT`). T2 must fail ("draft from one chat shows up in another"); T21 must fail too. Report both.

The wiring (`SessionView` passing its id, navigation really unmounting and restoring) is proven by the required prop at typecheck and by the smoke, because there is no DOM in the test runner.

## Smoke

Fake SDK, scratch home, `Test-*` only. Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app (`CLAUNES_AGENTS_APP`). Build a copy first: `scripts/build-app-copy.sh --adhoc`, then `export SMOKE_APP=<the bundle it prints>`.

```sh
export CLAUNES_HOME=$(mktemp -d); mkdir -p "$CLAUNES_HOME/alpha" "$CLAUNES_HOME/beta"; echo hello > "$CLAUNES_HOME/note.txt"
CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_STEP_MS=50 CLAUNES_FAKE_PICK="$CLAUNES_HOME/note.txt" SMOKE_KEEP=1 scripts/smoke.sh 9333   # note the pid it prints
E() { node scripts/eval-window.mjs 9333 "$1"; }
BOX="document.querySelector('.ws-pane.focused textarea[aria-label=Message]')"
TYPE() { E "(() => { const a = $BOX; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(a,'$1'); a.dispatchEvent(new Event('input',{bubbles:true})); return a.value })()"; }
WAIT="new Promise(r => setTimeout(r, 250))"
TAB() { E "document.querySelectorAll('.ws-tab-main')[$1].click(); $WAIT.then(() => $BOX.value)"; }
SPACE() { E "[...document.querySelectorAll('.sp-title')].find(e => e.textContent === '$1').click(); $WAIT.then(() => $BOX.value)"; }
E "window.claunes.accounts.create({label:'Test-Drafts-Acc'}).then(a => (window.__acc = a.id))"
E "window.claunes.profiles.create({name:'Test-Drafts', color:'#336699', icon:'T', accountId: window.__acc}).then(p => (window.__p = p.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/alpha'}).then(s => (window.__s1 = s.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/alpha'}).then(s => (window.__s2 = s.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/beta'}).then(s => (window.__s3 = s.id))"
SPACE alpha
```

| Step | Commands | Expect |
|---|---|---|
| S1 switch tab | `TYPE ZQXDRAFTONE`; `TAB 1`; `TAB 0` | `""`, then `"ZQXDRAFTONE"` |
| S2 no leak | `TAB 1`; `TYPE ZQXDRAFTTWO`; `TAB 0`; `TAB 1` | `"ZQXDRAFTONE"`, then `"ZQXDRAFTTWO"` |
| S3 another space | `SPACE beta`; `SPACE alpha` | `""`, then the alpha tab's draft |
| S4 another screen | `E "[...document.querySelectorAll('.footer-row')].find(e => e.textContent.trim() === 'Settings').click()"`; `SPACE alpha` | the same draft |
| S5 split | `E "document.querySelector('[aria-label=\"Split panes\"]').click(); $WAIT.then(() => [...document.querySelectorAll('.ws-pane textarea')].map(a => a.value))"` | both drafts, one per pane; click Split again and both come back with `TAB` |
| S6 attachment | `TAB 0`; `E "$BOX.closest('.composer').querySelector('.attach-button').click(); $WAIT.then(() => document.querySelectorAll('.ws-pane.focused .chip').length)"`; `TAB 1`; `TAB 0`; `E "document.querySelector('.ws-pane.focused .chip-name').textContent"` | `1`, then `"note.txt"` |
| S7 send clears | `E "document.querySelector('.ws-pane.focused .send-button').click(); $WAIT.then(() => [$BOX.value, document.querySelectorAll('.ws-pane.focused .chip').length])"`; `TAB 1`; `TAB 0` | `["",0]`, and `""` after coming back; the message shows in the log (`.ws-pane.focused` text contains `ZQXDRAFTONE`) |
| S8 failed send | `E "window.claunes.sessions.send(window.__s2, 'question please').then(() => $WAIT)"`; `TAB 1`; wait until the question card shows; `TYPE ZQXFAILED`; `E "document.querySelector('.ws-pane.focused .send-button').click(); $WAIT.then(() => [$BOX.value, document.querySelector('.ws-pane.focused .composer-error').textContent])"` | `["ZQXFAILED", "Not sent: Session cannot handle \"send\" while waiting"]` (tabs sort by `startedAt`, so tab 1 is `__s2`) |
| S9 failure survives leaving | `TAB 0`; `TAB 1`; read `.composer-error` again | value and error still there |
| S10 nothing on disk | Type an unsent marker first: `TYPE ZQXNEVERSENT`, wait 3 s, then `grep -rl ZQXNEVERSENT "$CLAUNES_HOME"; echo "exit $?"` | no file listed, `exit 1` (W1) |
| S11 reload (P1) | `E "setTimeout(() => location.reload(), 100); 1"`, wait 2 s, `SPACE alpha` | `""` (renderer memory is gone; record the result in `docs/SDK-FACTS.md`) |
| S12 quit and reopen (W1) | `TYPE ZQXQUIT`; `kill <pid>` (only the printed pid); `CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333` with the same `CLAUNES_HOME`; `SPACE alpha` | `""`; afterwards `kill` the new printed pid |

No step needs a login. No manual steps for waldo.

## Files

Owned: `src/renderer/src/chat/drafts.ts`, `src/renderer/src/chat/useDraft.ts`, `tests/chatDrafts.test.ts`, `tests/chatComposerDraft.test.ts`.

Edited (one concern each, as listed under Interfaces): `src/renderer/src/chat/Composer.tsx`, `src/renderer/src/chat/ChatPane.tsx`, `src/renderer/src/chat/useAttachments.ts`, `src/renderer/src/chat/ChatFixtureRoute.tsx` (one line), `src/renderer/src/archive/ArchiveBrowser.tsx` (one line), `src/renderer/src/overview/SessionView.tsx` (two lines).

Docs: `README.md`, after the "Attaching files" paragraph (`README.md:117`), one sentence: "What you type in a chat's composer, and the files you attached, stay with that chat while the app runs, also when you move to another session or screen; they clear on send, come back when a send is refused, and are gone after quitting or closing the window."; `docs/slices/STATUS.md`, this slice's row; `docs/slices/README.md`, this slice's row.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; M1 reported; S1-S12 passed on a test copy; README sentence and `STATUS.md` row updated; `claunes-reviewer` says `LAND`; landed on `main` with "Slice 32" in the commit title.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1 (reload is observed in S11).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
