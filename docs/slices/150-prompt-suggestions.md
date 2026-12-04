---
slice: 150
title: Prompt suggestions in the composer
parts: 150a, 150b
owns.150a: src/shared/promptSuggestion.ts, scripts/probe-prompt-suggestions.ts, tests/promptSuggestionClean.test.ts, tests/sessionsPromptSuggestion.test.ts
edits.150a: src/shared/contracts.ts, src/main/appSettings/store.ts, src/main/appSettings/validate.ts, src/main/setups/argv.ts, src/main/sessions/translate.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/sessions/fakeMessages.ts, src/main/sessions/devFakeSdk.ts, tests/appSettings.test.ts, docs/SDK-FACTS.md, docs/slices/STATUS.md
owns.150b: src/renderer/src/chat/suggestion.ts, src/renderer/src/chat/useSuggestionsOn.ts, src/renderer/src/chat/ComposerGhost.tsx, tests/chatSuggestionModel.test.ts, tests/chatSuggestionView.test.ts
edits.150b: src/renderer/src/chat/model.ts, src/renderer/src/chat/Composer.tsx, src/renderer/src/chat/ChatPane.tsx, src/renderer/src/chat/chat.css, src/renderer/src/shell/SettingsScreen.tsx, README.md, docs/slices/STATUS.md
---

# Slice 150: Prompt suggestions in the composer

`queued`, released by waldo 2026-12-04 (decisions 1655-1667). Depends on: nothing open (07, 27, 32, 42, 43 are done). Decisions followed: 80,
104, 120-132, 277, 282, 296, 543; P1-P13 below are decisions 1655-1667. 1655 amends decision 307 (Tab in the composer). Two parts, strictly in order: 150a main process, 150b renderer.

## Goal

After Claude ends a turn, the message box shows a likely next message in grey, as Claude Code does in VS Code. Tab puts it in the box as
normal text; the user reads or edits it and sends it with Enter. A checkbox in Settings turns it off.

Out of scope, by name: Codex and Copilot sessions (their SDKs offer no such message), scheduled runs, sending a suggestion with Enter on
an empty box, a per-profile switch, storing a suggestion on disk, in the database or in the archive, restarting running processes when
the switch changes, a new IPC method or event, any change to `src/preload`.

## Verified against the code (2026-12-04, 17575d4; the cited files are unchanged in b4ad734)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The SDK option `promptSuggestions?: boolean`: "the agent emits a `prompt_suggestion` message after each turn"; at most one per turn, after `result`; suppressed on the first turn, after API errors, in plan mode, near or at the plan usage limit, by `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false` and by `promptSuggestionEnabled: false` in settings.json | `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:2225-2241`, `:9840-9843` (SDK 0.3.327) | 150a sets the option; a missing suggestion is normal and shows nothing |
| The message: `{ type: 'prompt_suggestion'; suggestion: string; uuid: UUID; session_id: string }`, a member of `SDKMessage` | `sdk.d.ts:6171-6179`, `:5866` | `translate` reads `suggestion` and `uuid` |
| The option travels in the initialize request (`initConfig`), next to `forwardSubagentText`; it is not a command-line argument | `grep -o "promptSuggestions:this.initConfig?.promptSuggestions" node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs` (one hit) | Not argv: `promptSuggestions` joins `NON_ARGV_KEYS` |
| `argvExposure()` throws on an option key that is in neither list: `Option "<key>" has not been classified as argv or not argv` | `src/main/setups/argv.ts:65`; `forwardSubagentText` at `:54` | Without the new entry every session start fails in tests |
| A Claude session's options are built in `SessionManager.launch(live, resume)`; `includePartialMessages` and `forwardSubagentText` are set there; `scheduled = Boolean(summary.scheduleId)`, `chat = this.isChat(summary)` | `src/main/sessions/manager.ts:2176`, `:2178`, `:2220`, `:2243-2249` | The option is added in that object, from `scheduled` and a new dep |
| The message loop keeps reading after `result`: `for await (const message of run.messages)` ends only when the run ends | `manager.ts:2339-2348` | A suggestion that arrives after `result` reaches `handleMessage` |
| `handleMessage` hands every translated event to `append`, except `turn_result` (`onTurnResult`) | `manager.ts:2395-2398` | The new event is filtered in that loop |
| `append` pushes on `live.events` and emits `session:event`; `live.events` is memory only | `manager.ts:3237-3258` | P4: kept in memory, never on disk |
| The `status` chat event is appended in `publish()`; after a turn the order is `turn_result`, then `status` (idle) | `manager.ts:3234`, `:3333`, `onTurnResult` at `:2431` | A suggestion arrives after the idle `status`; the fold must not clear it on an idle status |
| `translate` returns `[]` for an unknown `type` | `src/main/sessions/translate.ts:119-120` | Today the message is dropped; 150a adds a `case` |
| `ChatEvent` is a union in `contracts.ts`, add-only; it travels in the existing event `session:event` | `src/shared/contracts.ts:505-526`, `:1027` | One new variant; no new event or method, so `tests/remoteClassesComplete.test.ts` is not touched |
| `AppSettings` has ten keys; `DEFAULT_APP_SETTINGS`, `loadAppSettings` and `saveAppSettings` each name every key; `parseSettingsChanges` has one branch per key | `contracts.ts:655-676`, `src/main/appSettings/store.ts:10`, `loadAppSettings`, `saveAppSettings`, `src/main/appSettings/validate.ts:25` | P2: one more key in those four places |
| `settings.update` saves, then emits `settings:changed` with the whole object to every window | `src/main/ipc/settings.ts` (`update`) | No edit there: the manager reads `appSettings()` at use, the renderer follows the event |
| The manager gets its deps in `singleton.ts`; it does not import `appSettings` | `src/main/sessions/singleton.ts:98`; `grep -n appSettings src/main/sessions/manager.ts src/main/sessions/singleton.ts` (no hit) | A new optional dep, wired in `singleton.ts` |
| Only `tests/appSettings.test.ts` holds full `AppSettings` literals; `tests/remoteSettings.test.ts` and `tests/remoteWatchHost.test.ts` hold partial objects and a mock (`{ remoteHost: false }`) | `grep -rl "remoteHost: \(false\|true\)" tests`, read in the three files | 150a adds `promptSuggestions: true` to the literals of `appSettings.test.ts` only; the other two are not edited |
| `read_session` renders events through a `switch` with `default` | `src/main/sessionLinks/view.ts:110` | Another session never reads a suggestion; a test pins it |
| The dev fake runs one scripted turn per user message: `yield* ... scriptTurn(promptText(user), ...)` inside `for await (const user of prompt)`; every script ends with `resultSuccess` | `src/main/sessions/devFakeSdk.ts:279-296`, `:393` | The fake's suggestion is yielded right after that `yield*` |
| `fakeMessages.ts` builds SDK messages for tests and the dev fake; `tests/fakes/fakeSdk.ts:152` re-exports it | `src/main/sessions/fakeMessages.ts:78` (`resultSuccess`) | New builder `promptSuggestion` |
| `reduceEvents` folds the log into `ChatView { items, status, waitingKind, pending }`; unknown event types fall to `default: break` | `src/renderer/src/chat/model.ts:30-36`, `:55`, `:179-183`, `:205` | 150b adds `suggestion` to the view |
| `Composer` is rendered only by `ChatPane`, which passes `status={view.status}` and `waitingKind={view.waitingKind}` | `src/renderer/src/chat/ChatPane.tsx:96-108` | One more prop |
| The textarea: `placeholder={composerPlaceholder(waitingKind, placeholder)}`, `aria-label="Message"`, text colour transparent with the mirror behind it | `Composer.tsx:194-200`, `chat.css:928-931` | The grey text is a second layer in `.composer-field`; the native placeholder is emptied while it shows |
| The box height follows `el.scrollHeight`, at most 220 px, in a layout effect on `[text]` | `Composer.tsx:97-102`, `chat.css:644` | The effect also takes the ghost's height |
| Tab is handled only while the slash menu is open (`menuOpen`), which needs text starting with `/` | `Composer.tsx:229-246`, `isMenuOpen` in `slashMenuLogic.ts` | No collision: a suggestion shows only when `text === ''` |
| Esc in the composer is handled only while the slash menu is open; no other Esc handler sits on the chat | `Composer.tsx:230-235`; `grep -rn "'Escape'" src/renderer/src/chat src/renderer/src/workspace src/renderer/src/shell` | Esc in an empty box is free |
| After a pick, `caretAtEnd.current = true` plus `draftStore.setText` puts the caret at the end and focuses the box | `Composer.tsx:105-112`, `:137-140` | Tab reuses it |
| The Settings cards are `UsageMeterCard`, `KeepAwakeCard`, ... in `SettingsScreen`; `KeepAwakeCard` is the pattern (get, `settings:changed`, `update`, error line) | `src/renderer/src/shell/SettingsScreen.tsx:63-104`, `:137-138` | P8: the new card copies it and goes right after `<KeepAwakeCard />` |
| Session rows in the sidebar are `.sp-session` buttons | `src/renderer/src/spaces/SpacesSection.tsx:181` | Smoke opens a session with a click on it |
| The only other open slice is 149 (Windows as a remote client); it owns and edits `src/main/remote/**`, `src/renderer/src/remote/**`, `src/shared/device.ts` and remote tests, none of this slice's files | `docs/slices/149-windows-remote-client.md` frontmatter; `node scripts/slice-queue.mjs next --parallel 4 --json` → `"start":["150a"]` beside 149a in progress | No `notWith` |
| `docs/SDK-FACTS.md` does not mention prompt suggestions | `grep -n -i "prompt_suggestion\|promptSuggestion" docs/SDK-FACTS.md` (no hit) | 150a step 1 records the read facts; the live run is M1 (P10) |

## Behaviour

### Part 150a: main process

1. **Record the read facts first.** Append to `docs/SDK-FACTS.md` a section
   `## Prompt suggestions (slice 150; read in SDK 0.3.327, not yet observed with a live call)` with the first three rows of the table above
   as `[read 0.3.327]` lines. Re-check each against the installed SDK before writing; if `sdk.d.ts` or `sdk.mjs` differs, stop and report.
2. **Clean.** `cleanSuggestion(raw)` in `src/shared/promptSuggestion.ts`: not a string → `null`; `raw.trim()` empty → `null`;
   trimmed length greater than `PROMPT_SUGGESTION_MAX` (500) → `null`; otherwise the trimmed string (P12).
3. **Setting.** `AppSettings.promptSuggestions: boolean`, default `true` (P2). `DEFAULT_APP_SETTINGS`, `loadAppSettings` (a non-boolean
   reads as the default) and `saveAppSettings` in `src/main/appSettings/store.ts` gain the key; `parseSettingsChanges` in
   `src/main/appSettings/validate.ts` gains the branch, error text `promptSuggestions must be true or false`. `src/main/ipc/settings.ts`
   is not edited.
4. **Dep.** `SessionManagerDeps.promptSuggestions?: () => boolean`. Absent means off. `singleton.ts` passes
   `promptSuggestions: () => appSettings().promptSuggestions`.
5. **Option.** In `SessionManager.launch`, in the `options` object right after the `forwardSubagentText` line:
   `...(this.deps.promptSuggestions?.() === true && !scheduled ? { promptSuggestions: true } : {})`. So: project sessions, nested
   sessions and plain chats ask for suggestions; a scheduled run never does (P3). The key is absent when off, never `false`. Start and
   resume both go through `launch`. No other `sdk.start` call (title, command list, usage) gets the option.
6. **Argv model.** `'promptSuggestions'` joins `NON_ARGV_KEYS` in `src/main/setups/argv.ts`, with the comment
   `// slice 150: sent in the initialize request (initConfig), never as an argument`.
7. **Translate.** New `case 'prompt_suggestion'` in `translate`: `const text = cleanSuggestion(m['suggestion'])`; `null` → `[]`;
   otherwise `[{ type: 'prompt_suggestion', id: asString(m['uuid'], at()), text, at: at() }]`.
8. **Filter.** In `handleMessage`, in the loop over `translate(...)`: a `prompt_suggestion` event is skipped (not appended, not emitted)
   when `this.deps.promptSuggestions?.() !== true` (P7: switched off while the process still produces them) or when
   `live.summary.status` is `'working'` or `'waiting'` (it belongs to a turn that is already over).
9. **One at a time.** In `append`, before the push: for a `prompt_suggestion` or a `user_message` event, earlier `prompt_suggestion` events
   are removed from `live.events`. The log never holds two, and holds none once the next turn has started (decision 1658).
10. **Never logged.** No `log(...)` call carries the suggestion text (README rule: never log content).
11. **Fakes.** `promptSuggestion(sessionId, suggestion, uuid = uuid())` in `fakeMessages.ts` returns
    `{ type: 'prompt_suggestion', suggestion, uuid, session_id: sessionId }`. In `devFakeSdk.ts`, right after the `yield*` of the turn:
    when it is not a title request, `options.promptSuggestions === true` and `promptText(user)` matches
    `/\bsuggest next: ([^\n]{1,600})/i`, yield `promptSuggestion(sessionId, match[1])`. The capture is passed as is, so the 500 limit is
    testable in smoke.
12. **Probe script.** `scripts/probe-prompt-suggestions.ts`, built and guarded like `scripts/probe-followup-turn.ts` (header, `refuseInSession`,
    `refuseReal`, `buildSessionEnv`, usage `node out/probe/prompt-suggestions.mjs <configDir> <work> [model]`, model default `haiku`).
    One `query()` with `promptSuggestions: true` and `includePartialMessages: true`, the input stream kept open; it sends
    `Reply with the single word: one`, waits for the first `result`, sends `Reply with the single word: two`, then reads until 20 s after
    the second `result` or 120 s in total. Output, stdout only, never any text content: one line per frame
    `#<index> <type> <subtype>`; for `prompt_suggestion` also `length=<n> lines=<n> uuid=<present|absent>`; then three answers, one line each:
    (a) `suggestion after turn 1: yes|no`, (b) `suggestion after turn 2: yes|no, <ms> ms after result, frames between: <n>`,
    (c) `status when it arrived: <last system/session_state_changed state seen, or none>`. The coder does not run it (M1).

### Part 150b: renderer

13. **Fold.** `ChatView.suggestion: { id: string; text: string } | null` in `src/renderer/src/chat/model.ts`. In `reduceEvents`: starts
    `null`; a `prompt_suggestion` event sets it to `{ id, text }`; a `user_message`, a `turn_result`, and a `status` event whose status is
    `'working'` or `'waiting'` set it to `null`. Any other event leaves it. (So it goes away when the next turn starts, P4.) `foldEvent`
    is not edited.
14. **Switch in the window.** `useSuggestionsOn()` in `src/renderer/src/chat/useSuggestionsOn.ts`: `false` until `api.settings.get()`
    answered, then `settings.promptSuggestions === true`, and it follows `settings:changed`. `ChatPane` calls it and passes
    `suggestion={suggestionsOn ? view.suggestion : null}` to `Composer` (P7: unticking hides at once in every open chat).
15. **Dropped.** `suggestionDismissals` in `src/renderer/src/chat/suggestion.ts`: a store in window memory, one dropped suggestion id per
    session key (P11). `drop(key, id)` replaces the entry and notifies; `dropped(key)` returns the id or `null`. Nothing on disk, in IPC
    or in browser storage. A window reload forgets it.
16. **Shown.** `shownSuggestion(o)` in `suggestion.ts` returns `o.suggestion` only when all hold: `o.suggestion !== null`,
    `o.text === ''`, `o.waitingKind === null`, `o.status !== 'working'`, `o.droppedId !== o.suggestion.id`; otherwise `null`. Attached
    files do not hide it (P6). Focus does not matter: it shows like a placeholder.
17. **Drawn.** While `shownSuggestion` is not `null`, `Composer` renders `<ComposerGhost text={ghost.text} ref={ghostRef} />` inside
    `.composer-field`, before the textarea, and the textarea's `placeholder` attribute is `''`. `ComposerGhost` renders
    `<div className="composer-ghost" aria-hidden="true"><span className="cg-text">{text}</span><kbd className="cg-key">Tab</kbd></div>`
    (P5). The whole text wraps. The normal placeholder of `composerPlaceholder` is back whenever the ghost is not shown.
18. **Height.** The layout effect at `Composer.tsx:97-102` becomes: `el.style.height = 'auto'`, then
    `` `${fieldHeight(el.scrollHeight, ghostRef.current?.offsetHeight ?? 0)}px` ``; its deps are `[text, ghost?.id]`.
    `fieldHeight(scroll, ghost)` in `suggestion.ts` is `Math.min(Math.max(scroll, ghost), FIELD_MAX)` with `FIELD_MAX = 220`.
19. **Tab.** In the textarea's `onKeyDown`, after the slash-menu block and before the Enter rule: when the ghost shows,
    `event.key === 'Tab'`, no Shift, Alt, Ctrl or Meta, and `!event.nativeEvent.isComposing`: `preventDefault()`,
    `caretAtEnd.current = true`, `draftStore.setText(draftKey, ghost.text)`. Nothing is sent; `armed` is not changed by Tab: before the
    user's first edit in this composer a suggestion that starts with `/` does not open the menu (decision 282), and after an earlier edit it may open the menu for that command. With no ghost, Tab and Shift+Tab move the focus
    as before (P1; decision 307 holds everywhere else).
20. **Esc.** Same place: when the ghost shows and `event.key === 'Escape'` (not composing): `preventDefault()`, `stopPropagation()`,
    `suggestionDismissals.drop(draftKey, ghost.id)`. The normal placeholder returns; a later suggestion has another id and shows (P6).
21. **Typing.** Typing or pasting makes `text` non-empty, which hides the ghost; emptying the box shows it again (P6). No extra code
    beyond rule 16.
22. **Enter.** Unchanged: Enter on an empty box sends nothing (`canSend` is false), ghost or not (P1).
23. **VoiceOver.** While the ghost shows the textarea has `aria-description={suggestionDescription(ghost.text)}`, which is
    `` `Suggestion: ${text}. Press Tab to use it.` ``; otherwise the attribute is absent (P9).
24. **CSS**, appended to `src/renderer/src/chat/chat.css` under a comment `/* Slice 150: prompt suggestion */`:
    ```css
    .chat .composer-ghost { position: absolute; top: 0; left: 0; right: 0; box-sizing: border-box; padding: 4px 8px; max-height: 220px; overflow: hidden; color: var(--c-muted); white-space: pre-wrap; overflow-wrap: break-word; pointer-events: none; user-select: none; }
    .chat .cg-key { margin-left: 8px; padding: 0 5px; border: 1px solid var(--c-line); border-radius: 4px; font: inherit; font-size: 0.8em; color: var(--c-muted); white-space: nowrap; }
    ```
25. **Settings card.** `MessageSuggestionsCard` in `SettingsScreen.tsx`, a copy of `KeepAwakeCard`'s structure on the key
    `promptSuggestions`, rendered right after `<KeepAwakeCard />` (P8). Literal strings, the same on Mac and Windows:
    - `aria-label` and `<h3>`: `Message suggestions`
    - line: `After Claude answers, shows a likely next message in grey in the message box. Tab puts it in the box. Claude sessions only; uses a little of your plan.`
    - checkbox label: `Suggest my next message`; `checked={settings?.promptSuggestions ?? true}`, disabled until main answered
    - error line: `` `Could not save the setting: ${message}` `` as in `KeepAwakeCard`.
26. **README.** A section `## Message suggestions (slice 150)` after `## Paste links from mail`, four to six lines: what shows and when,
    Tab, Esc, the Settings switch, Claude sessions only and not scheduled runs, kept in memory only, and that a profile's own
    `promptSuggestionEnabled: false` also turns it off.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export interface AppSettings {
  // ...
  /** Slice 150: ask Claude sessions for a likely next message and show it in the composer. Default true. */
  promptSuggestions: boolean
}
export type ChatEvent =
  // ...
  /** Slice 150 (add-only): Claude only. The SDK's predicted next user message, after a turn. Live only: memory, never a transcript, never the archive. */
  | { type: 'prompt_suggestion'; id: string; text: string; at: IsoDate }

// src/shared/promptSuggestion.ts (150a)
export const PROMPT_SUGGESTION_MAX = 500
export function cleanSuggestion(raw: unknown): string | null

// src/main/sessions/manager.ts (150a)
export interface SessionManagerDeps {
  // ...
  /** Slice 150: the app-wide switch, read at every launch and for every arriving suggestion. Absent: off. */
  promptSuggestions?: () => boolean
}

// src/main/sessions/fakeMessages.ts (150a)
export function promptSuggestion(sessionId: string, suggestion: string, id?: string): SDKMessage

// src/renderer/src/chat/model.ts (150b)
export interface ChatView {
  // ...
  /** Slice 150: the suggestion for the next message, until the next turn starts. */
  suggestion: { id: string; text: string } | null
}

// src/renderer/src/chat/suggestion.ts (150b; pure, no react, no api)
export const FIELD_MAX = 220
export interface Suggestion { id: string; text: string }
export interface DismissStore {
  dropped(key: string): string | null
  drop(key: string, id: string): void
  subscribe(key: string, listener: () => void): () => void
}
export function createDismissStore(): DismissStore
export const suggestionDismissals: DismissStore
export function shownSuggestion(o: { suggestion: Suggestion | null; text: string; waitingKind: WaitingKind | null; status: SessionStatus; droppedId: string | null }): Suggestion | null
export function suggestionDescription(text: string): string
export function fieldHeight(scroll: number, ghost: number): number

// src/renderer/src/chat/useSuggestionsOn.ts (150b)
export function useSuggestionsOn(): boolean

// src/renderer/src/chat/ComposerGhost.tsx (150b)
export const ComposerGhost: React.ForwardRefExoticComponent<{ text: string } & React.RefAttributes<HTMLDivElement>>

// src/renderer/src/chat/Composer.tsx (150b): one new optional prop
/** Slice 150: the suggestion to show in the empty field; null or absent shows none. */
suggestion?: Suggestion | null
```

In `Composer` (the third argument is required: the view tests render on the server, as `useDraft.ts:9` does):
`const droppedId = useSyncExternalStore(subscribe, snapshot, snapshot)` with `subscribe = (l) => suggestionDismissals.subscribe(draftKey, l)` and
`snapshot = () => suggestionDismissals.dropped(draftKey)`, both from `useCallback` on `[draftKey]`,
and `const ghost = shownSuggestion({ suggestion: suggestion ?? null, text, waitingKind, status, droppedId })`.

## Decisions

Follows 80 (nothing secret on argv; this option is not on argv at all), 104 (app-wide settings in `app-settings.json`), 120-132 (drafts:
window memory per session), 277 and 282 (slash menu), 296 (the textarea stays the only input), 543 (question placeholder). Choices waldo
made on 2026-12-04:

- **1655** (P1) Accept key: Tab fills the box only, caret at the end; Enter on an empty box sends nothing. Amends decision 307 for the moment a suggestion shows.
- **1656** (P2) Switch: one app-wide checkbox in Settings, default on, in `app-settings.json`.
- **1657** (P3) Sessions: every Claude session (project, nested, plain chat) except scheduled runs. Codex and Copilot get none.
- **1658** (P4) Lifetime: the main process keeps the latest suggestion of a live session in memory; it survives tab and space switches, a window reload and an attached Mac; gone when the next turn starts and after an app restart; never on disk or in the archive.
- **1659** (P5) Display: the whole suggestion in grey, wrapping up to the box's 220 px, followed by a small `Tab` keycap; it takes the place of the placeholder.
- **1660** (P6) Dismiss: typing or pasting hides it and emptying the box brings it back; Esc in the empty box drops it until the next suggestion; attached files do not hide it.
- **1661** (P7) Switching off: every open chat hides suggestions at once and arriving ones are discarded; a running process stops asking only at its next start or resume.
- **1662** (P8) Settings card after `Keep Mac awake`: title `Message suggestions`, the line of rule 25, checkbox `Suggest my next message`.
- **1663** (P9) VoiceOver: the box is described as `Suggestion: <text>. Press Tab to use it.` while a suggestion shows.
- **1664** (P10) Live probe: the coder writes `scripts/probe-prompt-suggestions.ts`; waldo runs it once on a `Test-*` account after landing (M1); the slice does not wait for it.
- **1665** (P11) Esc memory: in the window's memory per session; a window reload forgets it.
- **1666** (P12) Length: an empty or whitespace-only suggestion, and one longer than 500 characters after trimming, is discarded.
- **1667** (P13) Two parts in order: 150a main process, 150b renderer.

## Tests (Red first)

### 150a

`tests/promptSuggestionClean.test.ts` (pure):

- C1 `cleanSuggestion('  run the tests \n')` → `'run the tests'`.
- C2 `cleanSuggestion('')`, `('   ')`, `(undefined)`, `(42)`, `(null)` → `null`.
- C3 `cleanSuggestion('a'.repeat(500))` → the 500 characters; `('a'.repeat(501))` → `null`; `(' ' + 'a'.repeat(500) + ' ')` → the 500 characters.
- C4 `PROMPT_SUGGESTION_MAX` equals `500`.

`tests/sessionsPromptSuggestion.test.ts` (fake SDK, `createHarness` of `tests/fakes/sessionsHarness.ts`, temp `CLAUNES_HOME`; "on" means
`createHarness(undefined, undefined, { promptSuggestions: () => true })`):

- S1 translate: `translate(promptSuggestion('s', ' Run it ', 'u1'), ctx, () => new Date('2026-12-04T10:00:00Z'))` → `[{ type: 'prompt_suggestion', id: 'u1', text: 'Run it', at: '2026-12-04T10:00:00.000Z' }]`.
- S2 translate, discarded: a `prompt_suggestion` with `suggestion: ''` and one with 501 characters → `[]`.
- S3 option on: on, start a project session → the options of `runs[0]` have `promptSuggestions === true`.
- S4 option absent by default: a harness without the dep → `'promptSuggestions' in options` is `false`.
- S5 option off: `{ promptSuggestions: () => false }` → the key is absent.
- S6 scheduled run: on, a session whose summary has a `scheduleId` → the key is absent.
- S7 plain chat: on, a chat session (account target) → `promptSuggestions === true`.
- S8 resume: on, a stored session that is resumed → `promptSuggestions === true`.
- S9 not argv: as `tests/sessionsForwardText.test.ts:44` does for `forwardSubagentText`: `argvExposure` of the options of S3 does not throw and its output holds no element containing `uggestion`.
- S10 arrives after result: on, send a message, emit `assistantText`, `resultSuccess`, then `promptSuggestion(id, 'Run the tests', 'u1')` → `sessions.events(id)` ends with the `prompt_suggestion` event `{ id: 'u1', text: 'Run the tests' }`, and a `session:event` with it was emitted; the summary status is still `idle`.
- S11 only the latest: after S10, a second turn that ends with `promptSuggestion(id, 'Commit it', 'u2')` → the log holds exactly one `prompt_suggestion`, id `u2`.
- S12 switched off meanwhile: a dep that returns `true` at start and `false` afterwards; emit `resultSuccess` then a suggestion → no `prompt_suggestion` in the log and none emitted.
- S13 late: on; a turn ends, the next message is sent (status `working`), then a suggestion is emitted → not in the log.
- S14 not for other sessions: after S10, the `read_session` text of that session (`src/main/sessionLinks/view.ts`) does not contain `Run the tests`.

`tests/appSettings.test.ts` (edit): every full `AppSettings` literal gains `promptSuggestions: true`; plus

- A1 a file with `"promptSuggestions": false` loads as `false`; with `"promptSuggestions": "no"` loads as `true`.
- A2 `saveAppSettings` then `loadAppSettings` keeps `promptSuggestions: false`, and an unknown key in the file survives the save.
- A3 `parseSettingsChanges({ promptSuggestions: false })` → `{ promptSuggestions: false }`; `({ promptSuggestions: 1 })` throws `promptSuggestions must be true or false`.

`tests/remoteSettings.test.ts` and `tests/remoteWatchHost.test.ts` hold no full `AppSettings` literal (partial objects and a mock): not edited.

**Mutation 150a:** in `handleMessage`, remove the `live.summary.status` check of rule 8. Test S13 must fail.

### 150b

`tests/chatSuggestionModel.test.ts` (pure; `ev = { type: 'prompt_suggestion', id: 'u1', text: 'Run the tests', at }`):

- M1 `reduceEvents([userMessage, assistant, turnResult, statusIdle, ev]).suggestion` → `{ id: 'u1', text: 'Run the tests' }`.
- M2 no event → `reduceEvents([]).suggestion` is `null`.
- M3 cleared by a message: `[..., ev, userMessage2]` → `null`.
- M4 cleared by working: `[..., ev, { type: 'status', status: 'working', waitingKind: null, at }]` → `null`; the same with `status: 'waiting', waitingKind: 'question'` → `null`.
- M5 kept on idle and done: `[..., ev, statusIdle]` and `[..., ev, { type: 'status', status: 'done', waitingKind: null, at }]` → still `u1`.
- M6 cleared by a result: `[..., ev, turnResult]` → `null`.
- M7 latest wins: `[..., ev, ev2]` with id `u2` → id `u2`.
- M8 `shownSuggestion` returns the suggestion for `{ suggestion, text: '', waitingKind: null, status: 'idle', droppedId: null }`.
- M9 `shownSuggestion` returns `null` for each single change of M8: `suggestion: null`; `text: 'a'`; `text: ' '`; `waitingKind: 'question'`; `waitingKind: 'permission'`; `status: 'working'`; `droppedId: 'u1'`.
- M10 `shownSuggestion` with `droppedId: 'u0'` (an older one) returns the suggestion; with `status: 'done'`, `'error'`, `'interrupted'` it returns the suggestion.
- M11 dismiss store: `createDismissStore()`; `dropped('a')` → `null`; `drop('a', 'u1')` → `dropped('a')` is `'u1'`, `dropped('b')` is `null`, a listener subscribed on `'a'` ran once and one on `'b'` did not; `drop('a', 'u2')` → `'u2'`; after unsubscribe the listener no longer runs.
- M12 `suggestionDescription('Run the tests')` → `'Suggestion: Run the tests. Press Tab to use it.'`.
- M13 `fieldHeight(30, 0)` → `30`; `(30, 80)` → `80`; `(300, 80)` → `220`; `(30, 400)` → `220`; `FIELD_MAX` is `220`.

`tests/chatSuggestionView.test.ts` (`renderToStaticMarkup`, mocks as in `tests/chatComposerMirror.test.ts`; `suggestionDismissals` is reset per test by using fresh draft keys):

- V1 `ComposerGhost({ text: 'Run the tests' })` → contains `class="composer-ghost"`, `aria-hidden="true"`, `<span class="cg-text">Run the tests</span>`, `<kbd class="cg-key">Tab</kbd>`.
- V2 `Composer` with an empty draft, `status: 'idle'`, `waitingKind: null`, `suggestion: { id: 'u1', text: 'Run the tests' }` → contains `composer-ghost`, `placeholder=""`, `aria-description="Suggestion: Run the tests. Press Tab to use it."`, `aria-label="Message"`.
- V3 the same without `suggestion` → no `composer-ghost`, `placeholder="Reply to Claude, or drop files here"`, no `aria-description`.
- V4 the same as V2 with a draft text `hello` → no `composer-ghost`, no `aria-description`.
- V5 the same as V2 after `suggestionDismissals.drop(key, 'u1')` → no `composer-ghost`, the normal placeholder.
- V6 the same as V2 with `waitingKind: 'question'` → no `composer-ghost`, `placeholder="Answer above, or write to skip the question"`.
- V7 wiring, source text of `Composer.tsx` with comments stripped: contains `event.key === 'Tab' && !event.shiftKey`, `draftStore.setText(draftKey, ghost.text)`, `suggestionDismissals.drop(draftKey, ghost.id)`, `fieldHeight(`; and the index of `draftStore.setText(draftKey, ghost.text)` is greater than the index of `pickRow(menuRows[` and smaller than the index of `enterAction(`.
- V8 wiring, source text of `ChatPane.tsx`: contains `useSuggestionsOn()` and `suggestion={suggestionsOn ? view.suggestion : null}`.
- V9 `MessageSuggestionsCard` rendered: contains `aria-label="Message suggestions"`, `<h3>Message suggestions</h3>`, the line of rule 25 in full, `Suggest my next message`, a checkbox that is `disabled`; and the source of `SettingsScreen.tsx` has `<MessageSuggestionsCard />` directly after `<KeepAwakeCard />`.
- V10 CSS: the source of `chat.css` contains `.chat .composer-ghost` and `.chat .cg-key`.

**Mutation 150b:** in `shownSuggestion`, drop the `o.droppedId !== o.suggestion.id` condition. Tests M9 (the `droppedId: 'u1'` line) and V5 must fail.

## Smoke

Scratch only, fake SDK, `Test-*` profiles. Inside Claunes (`CLAUNES_AGENTS_SESSION=1`) build a copy first with
`scripts/build-app-copy.sh --adhoc` and `export SMOKE_APP=<bundle it prints>`; never touch the running app. Expected output after `#`.

```sh
CLAUNES_HOME=$(mktemp -d); export CLAUNES_HOME
mkdir -p "$CLAUNES_HOME/Alpha"
CLAUNES_HOME="$CLAUNES_HOME" CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_STEP_MS=20 SMOKE_KEEP=1 scripts/smoke.sh 9449     # TEST COPY banner; "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9449 "$1"; }
W='new Promise(r => setTimeout(r, 1500))'
ACC=$(E "window.claunes.accounts.create({label:'Test-Acc'}).then(a => a.id)" | tr -d '"')
P=$(E "window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', accountId: '$ACC'}).then(p => p.id)" | tr -d '"')
S=$(E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/Alpha'}).then(s => s.id)" | tr -d '"')
```

`CLAUNES_FAKE_STEP_MS=20` is on the launch line because the dev fake's default step of 250 ms makes a scripted turn outlast the 1500 ms waits below.

150a (API only):

```sh
E "window.claunes.settings.get().then(s => s.promptSuggestions)"                                   # true
E "window.claunes.sessions.send('$S', 'hello').then(() => $W).then(() => window.claunes.sessions.events('$S')).then(l => l.filter(e => e.type === 'prompt_suggestion').length)"   # 0
E "window.claunes.sessions.send('$S', 'suggest next: Run the tests').then(() => $W).then(() => window.claunes.sessions.events('$S')).then(l => l.filter(e => e.type === 'prompt_suggestion').map(e => e.text))"   # ["Run the tests"]
E "window.claunes.sessions.send('$S', 'suggest next: Commit it').then(() => $W).then(() => window.claunes.sessions.events('$S')).then(l => l.filter(e => e.type === 'prompt_suggestion').map(e => e.text))"       # ["Commit it"]
E "window.claunes.settings.update({promptSuggestions: false}).then(() => window.claunes.sessions.send('$S', 'suggest next: Never shown')).then(() => $W).then(() => window.claunes.sessions.events('$S')).then(l => l.filter(e => e.type === 'prompt_suggestion').length)"   # 0
grep -c promptSuggestions "$CLAUNES_HOME/app-settings.json"                                         # 1
```

150b (the window; continue on the same copy, or start again with the block above):

```sh
G='[document.querySelector(".composer-ghost .cg-text")?.textContent ?? null, document.querySelector(".composer-ghost .cg-key")?.textContent ?? null, document.querySelector("textarea[aria-label=Message]")?.placeholder]'
E "window.claunes.settings.update({promptSuggestions: true}).then(() => $W).then(() => { document.querySelector('.sp-session').click(); return $W })"
E "window.claunes.sessions.send('$S', 'suggest next: Run the tests').then(() => $W).then(() => $G)"
#   ["Run the tests","Tab",""]
E "(() => { const t = document.querySelector('textarea[aria-label=Message]'); t.focus(); t.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); return $W.then(() => $G) })()"
#   [null,null,"Reply to Claude, or drop files here"]
E "window.claunes.sessions.send('$S', 'suggest next: Commit it').then(() => $W).then(() => $G)"
#   ["Commit it","Tab",""]
E "window.claunes.sessions.send('$S', 'suggest next: ' + 'x'.repeat(501)).then(() => $W).then(() => $G)"
#   [null,null,"Reply to Claude, or drop files here"]   (longer than 500: discarded)
E "window.claunes.sessions.send('$S', 'suggest next: Ship it').then(() => $W).then(() => $G)"
#   ["Ship it","Tab",""]
N=$(E "window.claunes.sessions.events('$S').then(l => l.filter(e => e.type === 'user_message').length)")
E "(() => { const t = document.querySelector('textarea[aria-label=Message]'); t.focus(); t.dispatchEvent(new KeyboardEvent('keydown', {key: 'Tab', bubbles: true})); return $W.then(() => [t.value, document.querySelector('.composer-ghost') === null, document.activeElement === t]) })()"
#   ["Ship it",true,true]   (in the box, not sent)
E "window.claunes.sessions.events('$S').then(l => l.filter(e => e.type === 'user_message').length === $N)"
#   true   (nothing was sent)
E "[...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Settings').click(); $W.then(() => [document.querySelector('section[aria-label=\"Message suggestions\"] h3').textContent, document.querySelector('section[aria-label=\"Message suggestions\"] input').checked])"
#   ["Message suggestions",true]
```

The prompts above match no other keyword of the dev fake's `scriptTurn` (`devFakeSdk.ts:393-760`); if a later keyword does, change the
smoke text, not the fake. Stop only the printed test copy: `kill <PID>`.

Manual steps for waldo (after landing, on his real Mac):

- **M1** Probe: from a normal Terminal window (not a Claunes tab), with a logged-in `Test-*` account in a scratch Claunes home, build and
  run `scripts/probe-prompt-suggestions.ts` as its header says. Paste the output to a session; it records the three answers in
  `docs/SDK-FACTS.md`. If (b) is `no`, the feature shows nothing in the real app: report it, a follow-up slice decides.
- **M2** In the released app: in a project session, after the second answer of Claude, grey text with a `Tab` keycap shows in the empty
  box. Tab puts it in the box; Enter sends it. Esc on the next one drops it. Type a letter and delete it: it is back.
- **M3** Settings, untick `Suggest my next message`: the grey text is gone in the open chat at once. Tick it again.
- **M4** A plain chat shows suggestions too; a Codex or Copilot session shows none.

## Files

150a owns `src/shared/promptSuggestion.ts`, `scripts/probe-prompt-suggestions.ts`, `tests/promptSuggestionClean.test.ts`,
`tests/sessionsPromptSuggestion.test.ts`. Edits, one concern each:

- `src/shared/contracts.ts`: the `AppSettings` key and the `ChatEvent` variant (add-only).
- `src/main/appSettings/store.ts`: default, load, save. `src/main/appSettings/validate.ts`: one branch.
- `src/main/setups/argv.ts`: one entry in `NON_ARGV_KEYS`.
- `src/main/sessions/translate.ts`: one `case`.
- `src/main/sessions/manager.ts`: the dep in `SessionManagerDeps`, one line in `launch`, the filter in `handleMessage`, the replace in `append`.
- `src/main/sessions/singleton.ts`: one dep line and the `appSettings` import.
- `src/main/sessions/fakeMessages.ts`: `promptSuggestion`. `src/main/sessions/devFakeSdk.ts`: the yield after the turn.
- `tests/appSettings.test.ts`: the new key in the full literals; A1-A3. `tests/remoteSettings.test.ts` and `tests/remoteWatchHost.test.ts` are not edited.
- `docs/SDK-FACTS.md`: the section of rule 1 (append only). `docs/slices/STATUS.md`: own row.

If `npm run typecheck` names another file that must handle the new `ChatEvent` variant or the new `AppSettings` key, the fix there is a
`default`/ignore branch or the default value only; name the file in the hand-over report.

150b owns `src/renderer/src/chat/suggestion.ts`, `src/renderer/src/chat/useSuggestionsOn.ts`, `src/renderer/src/chat/ComposerGhost.tsx`,
`tests/chatSuggestionModel.test.ts`, `tests/chatSuggestionView.test.ts`. Edits:

- `src/renderer/src/chat/model.ts`: `ChatView.suggestion` and the four cases of rule 13 in `reduceEvents`.
- `src/renderer/src/chat/Composer.tsx`: the prop, `ghost`, the ghost layer, the placeholder, `aria-description`, the height effect, Tab and Esc.
- `src/renderer/src/chat/ChatPane.tsx`: the hook call and the prop.
- `src/renderer/src/chat/chat.css`: the two appended rules.
- `src/renderer/src/shell/SettingsScreen.tsx`: `MessageSuggestionsCard` and its element after `<KeepAwakeCard />`.
- `README.md`: the section of rule 26. `docs/slices/STATUS.md`: own row.

An existing test that builds a `ChatView` literal or compares the whole result of `reduceEvents` gains `suggestion: null`; nothing else
in it changes.

## Done when

Per part: `npm test`, `npm run typecheck` and `npm run build` pass; the part's mutation was shown failing and reverted; its smoke output
matches; its `STATUS.md` row is `done`; `claunes-reviewer` returned LAND; then the coder lands on main. 150b starts when 150a is done.
M1 to M4 are waldo's and do not block either landing.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (Step 1 of 150a records the facts read in the SDK; the live run is M1 after landing, by waldo's choice P10. An SDK that sends no suggestion leaves the placeholder as it is today.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
