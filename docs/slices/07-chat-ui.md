# Slice 07: Chat pane

Wave 1. Depends on: foundations (`ChatEvent` types). Decisions: 21, 23 (no notification for the viewed session is
slice 08). Owns `src/renderer/src/chat/**`, `tests/chat*.test.ts`.

## Goal

A React chat pane that renders a `ChatEvent[]` log as a Claude Desktop-like conversation: streamed markdown with code
highlighting, collapsible tool cards, collapsed thinking, permission and question cards, a composer with attachments,
a stop button. It works against any `ChatEvent` source, so it can be developed with a fixture log before slice 06 lands.

## Libraries (add with exact versions; check `npm view <pkg> version` first)

`react-markdown`, `remark-gfm`, `rehype-highlight` (with `highlight.js` styles copied into `styles.css` scope
`.chat`), `shiki` is NOT used (size). No other UI framework; plain CSS with the variables in `styles.css`.

## Files

- `src/renderer/src/chat/model.ts` (pure, tested): `reduceEvents(events: ChatEvent[]): ChatView`, where
  ```ts
  export type ChatItem =
    | { kind: 'user'; id: string; text: string; attachments: string[]; at: string }
    | { kind: 'assistant'; messageId: string; blocks: ViewBlock[]; streaming: boolean; at: string | null }
    | { kind: 'permission'; request: PermissionRequest; answer: PermissionAnswer | null }
    | { kind: 'notice'; level: 'info'|'warning'|'error'; text: string; at: string }
    | { kind: 'turn'; success: boolean; costUsd: number; durationMs: number; errors: string[]; at: string }
  export type ViewBlock =
    | { type: 'text'; text: string }
    | { type: 'thinking'; text: string }
    | { type: 'tool'; id: string; name: string; input: Record<string, unknown>; result: { content: string; isError: boolean } | null; children: ChatItem[] }
  export interface ChatView { items: ChatItem[]; status: SessionStatus; waitingKind: WaitingKind | null; pending: PermissionRequest | null }
  ```
  Rules: `text_delta`/`thinking_delta` build a streaming assistant item per `messageId`; `assistant_message` replaces it
  with final blocks; `tool_result` attaches to the tool block with that id; events carrying `parentToolUseId` (slice 06
  may add it) nest under that tool's `children`; `permission_resolved` fills `answer`; the last `status` event wins.
- `src/renderer/src/chat/ChatPane.tsx`: props `{ events: ChatEvent[]; onSend(text, attachments): void; onAnswer(requestId, answer): void; onStop(): void; readOnly?: boolean }`.
  Composition: `MessageList`, `AssistantMessage` (markdown), `ToolCard` (collapsed by default: name + one-line summary,
  expands to input JSON and result; `Edit`/`Write`/`MultiEdit` show `old_string`/`new_string` as a two-column
  before/after block, real diffs are phase 6), `ThinkingBlock` (collapsed), `PermissionCard` (Allow once / Allow for
  this session when `hasSuggestions` / Deny with a note field), `QuestionCard` (renders `input.questions`, single or
  multi select, "Other" free text, Submit → `{kind:'answer', updatedInput}` per `docs/SDK-FACTS.md`), `Composer`
  (textarea: Enter sends, Shift+Enter newline, paperclip adds file paths through `window.showOpenFilePicker` is not
  available in Electron sandbox, so use a hidden `<input type=file>` and `File.path` is gone in Electron 32+:
  use `webUtils.getPathForFile` through a tiny addition to preload? No: the preload is frozen for slices. Instead
  attachments are typed as paths pasted or dropped; drag-and-drop gives `e.dataTransfer.files` whose paths need
  `webUtils`. Decision: attachments in this slice are drop-only and sent as data URLs read with `FileReader`,
  limited to 5 MB each; the session manager (slice 06) accepts `attachments: string[]` as data URLs. Record this as
  decision 47 in `DECISIONS.md`.), `StopButton` (visible while `status === 'working' || 'waiting'`).
- `src/renderer/src/chat/summary.ts` (pure, tested): `toolSummary(name, input): string`, e.g. Bash → the command's
  first 60 chars, Read → the path, Edit → the path, Agent → description, MCP tools → server and tool name.
- `src/renderer/src/chat/fixtures.ts`: a 30-event sample log used by `npm run dev` when `?fixture=chat` is in the URL
  (slice 05 removes that hook when the real sidebar exists; until then `App.tsx` gets one line rendering `ChatPane`
  with the fixture when that query is present).

## Behaviour

1. Streaming text renders as it arrives; markdown is re-rendered per delta (acceptable at Claude's pace; memoize
   finished items with `React.memo` keyed by `messageId`).
2. The composer is disabled, with the reason as placeholder, while `waitingKind === 'permission'` ("Answer the
   permission card first") and enabled otherwise; `readOnly` hides it (archive replay, slice 11).
3. Tool cards from subagents appear nested inside the parent tool card, collapsed.
4. Keyboard: Cmd+Enter also sends; Escape in the note field clears it.

## Tests (pure modules only; components are checked in the smoke step)

- reduceEvents: deltas then final message; tool result attachment; nested subagent item; permission resolved; status last wins; unknown event types ignored.
- toolSummary for Bash, Read, Edit, Agent and an `mcp__server__tool` name.
- question answers: building `updatedInput` from selections, multiSelect joins labels with ", ", "Other" uses the typed text.

## Smoke

`CLAUNES_HOME=$(mktemp -d) npm run dev` then open `http://localhost:<port>/?fixture=chat` is not possible in Electron,
so add the query to `loadURL`/`loadFile` through `process.env['CLAUNES_FIXTURE']` read in `src/main/index.ts` (one
line, allowed). Read the window text with `scripts/read-window.mjs` and confirm the fixture's user message, a tool card
summary, and a permission card's three buttons appear. Click a tool card through the debugging protocol or by hand and
confirm it expands.

## Done when

README rules; the fixture route exists; no SDK import anywhere under `src/renderer`.
