---
slice: 83
title: Copilot links and nested sessions
parts: 83a, 83b
depends: 74, 80
owns.83a: src/main/sessions/copilot/linkTools.ts, tests/copilotLinkTools.test.ts, tests/copilotLinksManager.test.ts
edits.83a: src/main/sessionLinks/{service,view,instance}.ts, src/main/sessions/copilot/{runner,approvals,translate}.ts, src/main/sessions/manager.ts, src/main/nested/notice.ts, src/main/copilot/devFakeCopilot.ts, tests/fakes/fakeCopilotSessions.ts, tests/copilotSessionGuards.test.ts, tests/copilotApprovals.test.ts, tests/copilotTranslate.test.ts, tests/copilotRunner.test.ts, docs/COPILOT-FACTS.md
owns.83b: tests/copilotNestCard.test.ts
edits.83b: src/renderer/src/chat/copilot/{copilotCardView.ts,CopilotPermissionCard.tsx}, src/renderer/src/chat/MessageList.tsx, tests/copilotPermissionCard.test.ts
---

# Slice 83: Copilot links and nested sessions

`now`, released 2026-11-17 under waldo's standing instruction (decisions 887-902; P<n> is decision 886 + n), not approved yet. Written 2026-11-17 under waldo's standing instruction ("Go autonomous until all is done. Spec and code all, at your
best effort and take your recommended options"): every P below is the spec session's recommendation. Depends on: 74 (the Copilot runner, its
history and the window) and 80 (80b's read-only `copilotArchiveReplay`, P7; 80b also edits `manager.ts`). Decisions: 366-389, 581-604,
640, 818-827 (slice 78, the Codex counterpart), 704-724, 774-788, 833-844, 848, 851. Owns: see the frontmatter.

Seventh spec of the Copilot series (`docs/COPILOT-ROADMAP.md`, row 7), the counterpart of slice 78.

## Goal

Session links work in both directions between Copilot and every other session (decision 640): a Claude or Codex session reads and waits for a
Copilot session, a Copilot session (or chat) reads and waits for any session it was given a link to, and a Copilot session can start a nested
Copilot session through the start card (decision 585). Out of scope, by name: a Claude or Codex parent's Copilot child and a Copilot parent's
Claude or Codex child (decision 581: the child stays on the parent's account), handover (row 8), Copilot setup and the `/` menu (row 4).

## Verified against the code (2026-11-17, origin/main 00aff7d)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `read` and `wait` refuse a Copilot target with `COPILOT_LINK` (`Links to Copilot sessions come with a later update.`) through the optional dep `isCopilotSession` | `src/main/sessionLinks/service.ts:22-23`, `:36`, `:58`, `:70`; `src/main/sessionLinks/instance.ts:15`, `:38` | B1.1 removes the refusal, the dep and the constant |
| `manager.linkSubject` returns undefined for a Copilot session; it rehydrates other non-Codex targets; a stored Codex target is read from its row (`storedCodex`) | `src/main/sessions/manager.ts:1828-1849`, `:1834`, `:1852-1856` | B1.1, B1.4 |
| `manager.linkEvents` reads a stored Codex target through `codexArchiveReplay`, every other one through `loadEvents` | `manager.ts:1860-1870` | B1.4 adds the Copilot route |
| `manager.isCopilotSession` exists only for the link refusal; its test is `tests/copilotSessionGuards.test.ts:268-294` | `manager.ts:2091-2095`; `grep -rn isCopilotSession src tests` | B1.1 removes it and those two tests |
| `LinkSubject.provider?: 'claude' \| 'codex'`; `agentOf` gives `Claude`/`Codex`; the header line `Provider: <agent>`; `Last from <agent>:` | `src/main/sessionLinks/view.ts:26-31`, `:152`, `:167`, `:173`, `:215` | B1.2 adds `copilot` |
| The cross-account notice names `Codex` or `Claude` from `isCodexSummary(target)` | `manager.ts:1817` | B1.3 |
| The grants: `recordLinks` runs from `beginTurn` for every typed message, whatever the provider (`if (!from) this.recordLinks(live, text)`) | `manager.ts:1799`, `:1809-1823`; Copilot first message `:526-531` and send `:610` go through `beginTurn` | nothing to add for grants |
| Claude gets the link tools from the in-process SDK MCP server `claunes-links` (`createSdkMcpServer` of the Claude Agent SDK), built per launch; no stdio or HTTP MCP server of Claunes exists | `src/main/sessionLinks/server.ts:1`, `:45-79`; `grep -rn "createServer\|createSdkMcpServer" src/main` (only `server.ts:55`) | P1: the Copilot route cannot reuse an MCP server without a new process or port |
| Codex 78a: pure `linkToolSpecs({ nest })`, `linkInstruction({ nest })`, `answerToolCall(params, deps)` (validates arguments, never throws), `CodexLinks { nest, call(tool, args, signal?) }` | `src/main/sessions/codex/linkTools.ts:9-124` | B2 reuses them unchanged (imports only) |
| `manager.codexLinks(live)` builds `{ nest, call }` with the reader fixed to the session; `nest` is false for a chat and a nested session | `manager.ts:2150-2175` | B2.1: the Copilot runner gets the same object |
| The Copilot runner: `CopilotRunnerDeps { host, account, open, folder, run, now? }`; `sessionConfig()` has no `tools` and no `systemMessage`; `ensureSession` creates or resumes with that one config and drops the client on any error | `src/main/sessions/copilot/runner.ts:17-27`, `:302-313`, `:325-350` | B2.2-B2.5 |
| `copilotRunner(live)` builds the runner without links | `manager.ts:2245-2261` | B2.1 adds `links` |
| `basePolicy` denies every request kind it does not know (`custom-tool` included) with `Claunes does not handle <kind> requests yet.` and a notice; a `managedApprovalRequired` allow becomes a card | `src/main/sessions/copilot/approvals.ts:21`, `:88-114` | B2.6 |
| `translateCopilotEvent` shows a tool start that is neither shell nor MCP under its raw `toolName` with its raw arguments; results are cut to `RESULT_CUT` (20,000) | `src/main/sessions/copilot/translate.ts:15`, `:21`, `:40-57`, `:62-67` | B2.7 |
| `startNested`: Codex parent gets `CodexStartSession` and the Codex reason; `requestId` (for `codexAnswers` cleanup) only for a Codex parent; the child request carries `codexMode`/`effort` only for Codex | `manager.ts:1257-1320`, `:1270-1289`, `:1293-1305` | B3.1, B3.2 |
| `answer()` keeps the raw answer in `codexAnswers` for a Codex AND a Copilot card (`hosted`) | `manager.ts:616-626` | B3.1: the Copilot start card must delete it too |
| `startSession` takes `request.copilotMode` and `request.effort` for a Copilot account; `permissionMode` is `default` for Copilot | `manager.ts:400-402`, `:430` | B3.2 needs no new request field |
| `sendNotice` routes a Codex parent through `sendToCodex`; every other parent through the Claude `ensureRun` (which refuses Copilot: `launch` guard) | `manager.ts:1361-1384` | B3.3 |
| `renderNotSent(..., provider: 'Claude' \| 'Codex' = 'Claude')` writes `Not sent to <provider>: ...`; the manager passes `'Codex'` or `'Claude'` | `src/main/nested/notice.ts:51-54`; `manager.ts:1355`, `:1395` | B3.4 |
| `sendToCopilot(live, prompt, attachments)` begins nothing itself; `beginTurn` then `sendToCopilot` is the send path | `manager.ts:2263-2273`, `:526-531` | B3.3 |
| Renderer: the Codex card list `CODEX_APPROVAL_TOOLS` includes `CodexStartSession` (slice 78b); the Copilot card (`CopilotPermissionCard`, `copilotCardView.ts`) does not exist on main yet (74c) | `src/renderer/src/chat/codex/codexCardView.ts:4`, `:80`; `ls src/renderer/src/chat` (no `copilot/`) | 83b edits 74c's files after 74c lands |
| The fakes: `FakeSession.request/ask/planExit` call the config's handlers; nothing calls a tool handler; the dev fake answers prompts by trigger words (`write-file`, `approve-command`, `count-live`, ...) | `tests/fakes/fakeCopilotSessions.ts:55-110`; `src/main/copilot/devFakeCopilot.ts:131-160` | B5 |
| 80b (not on main yet) gives `SessionManager.copilotArchiveReplay(summary, limits?)`: read only, the account's `events.jsonl` else the archive copy, through 74b's `historyEvents` | `docs/slices/80-copilot-archive.md` B3.2-B3.4 and Interfaces | P7, B1.4 |

## Verified about Copilot (SDK 1.0.34, packed with `npm pack @github/copilot-sdk@1.0.34` and `@github/copilot-sdk-darwin-arm64@1.0.34`, never run)

| Fact | Source | Consequence |
|---|---|---|
| `SessionConfigBase.tools?: Tool[]`; "Tools without a handler are declaration-only"; `ResumeSessionConfig extends SessionConfigBase`, so `resumeSession` takes `tools` too | `dist/types.d.ts:2494-2498`, `:3167` | B2.2: tools on create AND resume (unlike Codex, decision 822: nothing is lost after a resume) |
| `Tool { name, title?, description?, parameters?: ZodSchema \| Record<string, unknown> (raw JSON schema), handler?, overridesBuiltInTool?, skipPermission?, defer?: 'auto' \| 'never', ... }`; `defineTool(name, config)` is a typed helper for the same object | `dist/types.d.ts:677-760` | B2.2 builds plain `Tool` objects with JSON schema (no zod needed) |
| `ToolHandler(args, invocation)`; `ToolInvocation { sessionId, toolCallId, toolName, arguments, signal?: AbortSignal ("Aborted when the runtime completes this request or the session disconnects"), ... }` | `dist/types.d.ts:613-651` | B2.3, B2.4 |
| The handler's result: `string` or `ToolResultObject { textResultForLlm, resultType: 'success' \| 'failure' \| 'rejected' \| 'denied' \| 'timeout', error?, ... }`; a thrown handler is answered as an error | `dist/types.d.ts:544-564`; `dist/session.js:1192-1285` | B2.3 |
| The SDK registers the handlers per session (`registerTools`, on create `client.js:1688` and resume `client.js:2063`) and runs the matching one on the broadcast event `external_tool.requested { requestId, toolCallId, toolName, arguments }`, answering with `session.rpc.tools.handlePendingToolCall` | `dist/session.js:1065-1086`, `:1432-1456`; `dist/generated/session-events.d.ts:14524-14560` | Claunes never handles `external_tool.requested` itself: the SDK calls the handler in the main process |
| A runtime `custom-tool` permission request `{ kind: 'custom-tool', toolName, toolDescription, args?, skipPermission?, toolCallId? }` exists; `skipPermission` "When true, the tool can execute without a permission prompt" | `dist/generated/session-events.d.ts:12101-12126`; `dist/types.d.ts:689-692` | B2.6 |
| A name that clashes with a built-in tool makes the runtime return an error unless `overridesBuiltInTool` | `dist/types.d.ts:684-688` | the three names appear nowhere in the runtime package (`grep -rlaw read_session\|wait_for_session\|start_session` over the unpacked `@github/copilot-sdk-darwin-arm64@1.0.34`: no file); B2.5 covers a clash anyway |
| `systemMessage: { mode?: 'append', content?: string }` appends after the SDK's own sections | `dist/types.d.ts:1110-1116`, `:1155` | B2.2 (P3) |
| `ResponseError` (a JSON-RPC error answer, numeric `code`) is imported from vscode-jsonrpc but not exported by the SDK's index | `dist/session.js:2-6`; `grep ResponseError dist/index.d.ts` (no hit) | B2.5 recognises it by `typeof error.code === 'number'` [inferred from vscode-jsonrpc] |
| Not verified live: whether a call of a custom tool shows as `tool.execution_start`/`tool.execution_complete` with the bare `toolName`; whether the runtime caps how long a custom tool may take (a wait is up to 10 minutes); whether a `defer: 'auto'` tool is found by the model; whether `skipPermission` keeps every `custom-tool` request away | none | M1; the code is safe either way (B2.6, B2.7) |

## Behaviour

### B1. Reading Copilot sessions (83a)

1. `sessionLinks/service.ts`: `COPILOT_LINK`, `LinkServiceDeps.isCopilotSession` and both refusals are removed. `sessionLinks/instance.ts`: the
   `isCopilotSession` line and the `Partial<Pick<SessionManager, 'isCopilotSession'>>` in `manager()` are removed. `SessionManager.isCopilotSession`
   is removed (P15).
2. `view.ts`: `LinkSubject.provider?: 'claude' | 'codex' | 'copilot'`; `agentOf` gives `Copilot` for `copilot` (P5). So a Copilot target reads
   `Copilot:`, `Copilot (still writing):`, `Last from Copilot:` and the header line `Provider: Copilot`. Claude and Codex text unchanged.
3. `manager.recordLinks`: the notice names `Copilot` for a Copilot target (P6):
   `This session can now read "<title>" on <label> (Copilot). What it reads goes to this session's subscription.` A private
   `providerWord(summary): 'Claude' | 'Codex' | 'Copilot'` (Copilot first, then Codex, else Claude) replaces the inline conditional.
4. `manager.linkSubject` (P7): a Copilot session that is not open is built from its stored row like `storedCodex` (new private
   `storedCopilot(id)`: the row when it is not in `this.sessions`, `origin === 'claunes'` and `isCopilotSummary`); it is never rehydrated.
   An open Copilot session uses its live summary and pending cards. `runningSubagents` is 0 for Copilot. `provider: 'copilot'`.
5. `manager.linkEvents` (P7): for a stored Copilot target, and for an open one whose `copilotHistoryPending` is true (its earlier conversation is
   not in memory yet), the events come from 80b's `this.copilotArchiveReplay(summary)` (read only, no runtime, decision 848); a row without
   `copilotSessionId` gives `[]`; a throw becomes one event `{ type: 'notice', level: 'warning', text: 'Copilot could not load this session: <message, 300, trailing dots removed>.' }`.
   An open Copilot session with its history loaded gives `loadEvents(id)` as today. For the open-but-pending case the replay events come first,
   then the session's in-memory events.

### B2. Link tools inside a Copilot session (83a, `copilot/linkTools.ts`, `copilot/runner.ts`, `copilot/approvals.ts`, `copilot/translate.ts`)

1. `copilotRunner(live)` passes `links: this.codexLinks(live)` (the existing builder; nothing in it is Codex-specific). A chat and a nested
   session get `nest: false` (decisions 583, 587).
2. `sessionConfig(withLinks)`: when `deps.links` is set and `withLinks` is true, the config gets
   `tools: copilotLinkTools(deps.links, () => callAbort.signal)` and `systemMessage: { mode: 'append', content: linkInstruction({ nest: links.nest }) }`
   (P1, P3). `copilotLinkTools` maps `linkToolSpecs({ nest })` (Codex 78a) to `{ name, description, parameters: <inputSchema>, skipPermission: true, handler }`
   (no `defer`, so the SDK default `auto`, as decision 387). So a session gets `read_session`, `wait_for_session` and, with `nest`, `start_session`.
   The same config is used for `createSession` and `resumeSession`.
3. A handler: `(args, invocation) => answerToolCall({ tool: <name>, arguments: args }, deps)` with `deps` calling `links.call(name, <args>, signal)`;
   the result is `toToolResult(answer)`: `{ textResultForLlm: <text>, resultType: 'success' }` when `success`, else
   `{ textResultForLlm: <text>, resultType: 'failure', error: <text> }`. It never throws. A call of `start_session` when `nest` is false (Copilot
   cannot see it, but a stale call could come) answers `Claunes has no tool start_session.` (`answerLinkCall` of 78a already does this).
4. The signal of a call (P13): `AbortSignal.any([invocation.signal, callAbort.signal])` (only the signals that exist). `callAbort` is an
   `AbortController` of the runner, aborted and replaced by `stop()`, `close()` and the runtime end of B4.8 of slice 74; so Stop ends a running
   `wait_for_session` (`Wait cancelled.`) and denies a waiting start card.
5. Fallback (P4): when `createSession` or `resumeSession` with the tools rejects with an error whose `code` is a number (a JSON-RPC error
   answer), the runner repeats the same call once with `sessionConfig(false)` (no `tools`, no `systemMessage`) on the same client, and the session
   gets the notice `Copilot could not load Claunes' session tools; links from this session are off.` (`warning`) at most once per runner. Any
   other error (a connection error, a timeout) is thrown as today. The next client of the session (after a runtime end) tries with the tools
   again.
6. `approvals.ts` (P2): `basePolicy` gets `case 'custom-tool'`: `'allow'` when `request.toolName` is one of `LINK_TOOL_NAMES`, in every mode
   including `chat`; any other `custom-tool` stays `{ deny: unhandledText('custom-tool') }`. The `managedApprovalRequired` rule is unchanged.
7. `translate.ts` (P8): a `tool.execution_start` without `shellToolInfo` and without `mcpServerName` whose `toolName` is one of `LINK_TOOL_NAMES`
   becomes `tool_use` name `ClaunesLink`, input `{ tool: <toolName>, link: <arguments.link, cut to 300> }` for read and wait,
   `{ tool: 'start_session', title: <arguments.title, cut to 300> }` for start (no prompt; the start card shows it). Its result: the existing
   `tool.execution_complete` rule, cut to 2,000 characters for these calls (the runner remembers the `toolCallId`s of `ClaunesLink` starts;
   the cut is `text.slice(0, 2000)`). Every other tool unchanged.

### B3. Nested sessions from a Copilot parent (83a, 83b)

1. `startNested` (P9): `copilotParent = this.isCopilotLive(parent)`. The card: `this.broker.ask(parentId, 'CopilotStartSession', { title, prompt },
   { signal, decisionReason: 'Starts a nested Copilot session on this profile, in this folder, in <words> mode. It runs on this subscription.' })`
   with `<words> = copilotModeWords(parent.summary.copilotMode)`: `ask` or null `Ask before changes`, `acceptEdits` `Accept edits`, `plan`
   `Plan`, `autopilot` `Autopilot` (the labels of 74c's `COPILOT_MODE_OPTIONS`, repeated in main as 78a P-f did). `requestId` is taken for a
   Codex OR a Copilot parent and `codexAnswers` is cleaned for both. Allow once starts the child; Deny, Stop and a cancelled signal answer
   `The user did not allow this nested session.` (decision 604 for the 660 s cap is not used: Copilot has no server timeout; the signal of
   B2.4 ends it).
2. The child (P10): `startSession({ profileId, projectPath, accountId, permissionMode: p.permissionMode, copilotMode: p.copilotMode ?? 'ask',
   effort: p.effort ?? null, firstMessage: <header + prompt> }, { title, parentSessionId, model: p.model, from })` for a Copilot parent: same
   profile, account and folder (decision 581), the parent's mode, model and effort (decision 586). Limits as decision 583. Grant as decision 589.
3. The done notice (P11): `sendNotice` gets a Copilot branch before the Claude one: await the history load that `send` awaits for a Copilot
   session (74b, B8), `stillIdle()` check (else `unshift` to `pendingNotices`), `this.beginTurn(parent, text, null, from)`, then
   `await this.sendToCopilot(parent, text, [])`.
4. `renderNotSent`'s `provider` becomes `'Claude' | 'Codex' | 'Copilot'`; both manager calls pass `this.providerWord(parent.summary)` (B1.3), so a
   Copilot parent reads `Not sent to Copilot: this session is <word>.`
5. Never across providers (P12): a Claude or Codex parent starts a child on its own account only, so never a Copilot child; a Copilot parent's
   child is a Copilot session. Nothing to code: decision 581 already holds; a test pins it (B6).
6. The window (83b, P9): `CopilotStartSession` is drawn by 74c's `CopilotPermissionCard` (added wherever 74c lists `CopilotRequest` for
   `MessageList`): title `Copilot wants to start a nested session "<title>"` (without a title: `Copilot wants to start a nested session`), the
   reason line (`decisionReason`), the prompt in a `pre` cut to 4,000 characters including the `…`, buttons `Allow once` and `Deny` only (no
   `Allow for this session`, no note box, no Stop). Resolved: `Allowed once` or `Denied`, the title and the first 120 characters of the prompt,
   whitespace collapsed.

### B4. What stays as it is

Claude and Codex sessions: their tools, cards, texts and tests are unchanged except the three Codex-or-Claude conditionals that become
`providerWord` (same output for them). Decision 370 masking, 380 read size, 374 wait limit, 389 input cut: unchanged, they live in the service.

### B5. Fakes (83a)

1. `tests/fakes/fakeCopilotSessions.ts`: `FakeSession.callTool(name: string, args: unknown, signal?: AbortSignal): Promise<unknown>` calls the
   handler of the `config.tools` entry with that name with `(args, { sessionId, toolCallId: 'tc-tool-<n>', toolName: name, arguments: args, signal })`
   and rejects `No tool <name>` when there is none; `FakeCopilotSessions.rejectTools(error)` makes the next `createSession`/`resumeSession` whose
   config has `tools` reject with `error` (once).
2. `src/main/copilot/devFakeCopilot.ts`: a prompt containing `call-read <link>` calls the `read_session` handler with that link and replies
   `Fake Copilot reply to: <prompt> (tool: <text, first 200 characters>)`; `call-start` calls `start_session` with title `Fake nested` and
   prompt `Say hello` and replies with its text the same way; `list-tools` replies with the tool names, comma separated (`none` without).
   Each emits `tool.execution_start`/`tool.execution_complete` for the call with `toolName` set, as the runtime is expected to.

## Interfaces

```ts
// src/main/sessions/copilot/linkTools.ts (83a, new)
import type { CodexLinks, DynamicToolAnswer } from '../codex/linkTools'
export type CopilotLinks = CodexLinks
export interface CopilotTool { name: string; description: string; parameters: Record<string, unknown>; skipPermission: true; handler: (args: unknown, invocation: { signal?: AbortSignal }) => Promise<CopilotToolResult> }
export type CopilotToolResult = { textResultForLlm: string; resultType: 'success' } | { textResultForLlm: string; resultType: 'failure'; error: string }
export function copilotLinkTools(links: CopilotLinks, runnerSignal: () => AbortSignal): CopilotTool[]
export function toToolResult(answer: DynamicToolAnswer): CopilotToolResult
export function copilotModeWords(mode: CopilotMode | null | undefined): string
export const LINK_TOOLS_OFF_NOTICE = "Copilot could not load Claunes' session tools; links from this session are off."
// src/main/sessions/copilot/runner.ts: CopilotRunnerDeps gains `links?: CopilotLinks` (add-only)
// src/main/sessionLinks/view.ts: LinkSubject.provider?: 'claude' | 'codex' | 'copilot'
// src/main/nested/notice.ts: renderNotSent(childTitle, outcome, parentStatus, started, provider: 'Claude' | 'Codex' | 'Copilot' = 'Claude')
// tests/fakes/fakeCopilotSessions.ts: FakeSession.callTool(name, args, signal?): Promise<unknown>; FakeCopilotSessions.rejectTools(error: Error): void
```

`src/shared/contracts.ts` is not changed.

## Decisions

Followed: 366-389 (370 masking, 374 wait, 377 chats read, 380 size, 383 notice, 387 tool loading, 389 numbers), 581, 583, 585, 586, 587, 589, 592,
600, 604, 640 (reads across providers with the notice naming the provider), 818-827 (Codex counterpart), 835 (lifted), 788 (its links "later
update" text lifted), 848 (read Copilot from files, never the runtime).

| P | Choice | Answer |
|---|---|---|
| P1 | The route for Claunes' tools into Copilot | SDK `tools` on `createSession` and `resumeSession`, handlers in the main process; not an MCP server (Claunes runs none outside the Claude SDK). |
| P2 | Permission for the link tools | `skipPermission: true`, and a `custom-tool` request for a Claunes link tool is allowed in every mode; other custom tools stay denied. |
| P3 | The instruction sentence and loading | `linkInstruction` appended through `systemMessage` append mode; tools left to the SDK default `defer: 'auto'`, as decision 387. |
| P4 | When the tools are refused | Repeat once without tools on a JSON-RPC error answer, one warning notice per session; a new client tries again. |
| P5 | Agent label in a read | `Copilot:`, `Copilot (still writing):`, `Last from Copilot:` and `Provider: Copilot`. |
| P6 | The cross-account notice | Names `(Copilot)` for a Copilot target. |
| P7 | Reading a Copilot session that is not open | From its stored row and 80b's read-only `copilotArchiveReplay` (files, never the runtime); the slice depends on 80. |
| P8 | A link tool call in the Copilot chat | A `ClaunesLink` tool card with the tool and its link or title (300 characters), the result cut to 2,000. |
| P9 | The start card | `CopilotStartSession`, the reason names the Copilot mode; Allow once and Deny only. |
| P10 | The child's settings | The parent's Copilot mode, model and effort, on the same profile, account and folder. |
| P11 | The done notice | Delivered through the Copilot send path; texts say Copilot. |
| P12 | Parents and children across providers | Never: a Claude or Codex parent never starts a Copilot child, a Copilot parent only a Copilot one. |
| P13 | Stop during a link call | Stop, close and the runtime end abort the call: a wait ends with `Wait cancelled.`, a waiting start card is denied. |
| P14 | Parts | Two, in order: 83a main process, 83b the start card. |
| P15 | The old refusal | `COPILOT_LINK`, the `isCopilotSession` dep and `SessionManager.isCopilotSession` are removed. |
| P16 | Every literal text and limit of B1-B5 | As written. |

## Tests (Red first)

83a:
- `tests/copilotLinkTools.test.ts`: `copilotLinkTools({ nest: true, call }, sig)` gives three tools named `read_session`, `wait_for_session`, `start_session`, each with `skipPermission: true` and an object `parameters`; `nest: false` gives two.
- `tests/copilotLinkTools.test.ts`: the `read_session` handler with `{ link: 'claunes://session/x' }` calls `call('read_session', { link }, <signal>)` and returns `{ textResultForLlm: 'T', resultType: 'success' }` for `{ text: 'T', isError: false }`.
- `tests/copilotLinkTools.test.ts`: an `isError: true` result returns `{ resultType: 'failure', error: 'E', textResultForLlm: 'E' }`; a `read_session` without a link returns failure `read_session needs a link as text.` without calling `call`.
- `tests/copilotLinkTools.test.ts`: aborting the runner signal aborts the signal the `call` got; aborting `invocation.signal` does too.
- `tests/copilotLinkTools.test.ts`: `copilotModeWords` for `ask`, `acceptEdits`, `plan`, `autopilot`, `null` gives `Ask before changes`, `Accept edits`, `Plan`, `Autopilot`, `Ask before changes`.
- `tests/copilotApprovals.test.ts`: `copilotPolicy(<each of the five run modes>, { kind: 'custom-tool', toolName: 'read_session' }, folder)` is `allow`; `{ kind: 'custom-tool', toolName: 'other' }` is the deny `Claunes does not handle custom-tool requests yet.`; with `managedApprovalRequired: true` the link tool is `card`.
- `tests/copilotTranslate.test.ts`: a `tool.execution_start` `{ toolCallId: 't1', toolName: 'read_session', arguments: { link: 'claunes://session/a' } }` gives `tool_use` `ClaunesLink` with `{ tool: 'read_session', link: 'claunes://session/a' }`; `start_session` with a prompt gives `{ tool: 'start_session', title }` without the prompt.
- `tests/copilotRunner.test.ts`: with `links` set, `createSession`'s config has the three tools and `systemMessage.content` equal to `linkInstruction({ nest: true })`; without `links` neither key; a resume carries the same tools.
- `tests/copilotRunner.test.ts`: `rejectTools(Object.assign(new Error('bad tools'), { code: -32602 }))`: the session is created a second time without `tools`, the turn goes on, the notice `LINK_TOOLS_OFF_NOTICE` (`warning`) appears once; an error without a numeric `code` is not repeated and fails the turn as today.
- `tests/copilotRunner.test.ts`: a `ClaunesLink` result longer than 2,000 characters is cut to 2,000; a shell result is not.
- `tests/copilotLinksManager.test.ts` (manager harness, fake Copilot, fake SDK): a Claude session with a pasted link reads a Copilot session that sent one reply and gets `Copilot:` lines and `Provider: Copilot`; the cross-account notice names `(Copilot)`.
- `tests/copilotLinksManager.test.ts`: a Copilot session that is not open (only its stored row, `copilotSessionId` set) is read through a stubbed `copilotArchiveReplay` (called once, `sessions` map still without it, no client opened); without `copilotSessionId` the read has no entries; a stub that throws gives the warning `Copilot could not load this session: <message>.`
- `tests/copilotLinksManager.test.ts`: a Copilot session with a pasted Claude link: `callTool('read_session', { link })` answers the Claude session's text; an ungranted link answers the access refusal; `wait_for_session` of a Codex session that is idle answers at once.
- `tests/copilotLinksManager.test.ts`: `callTool('start_session', { title: 'fix tests', prompt: 'run them' })` from a Copilot parent in `acceptEdits` raises a `CopilotStartSession` card whose `decisionReason` names `Accept edits`; Allow once starts a Copilot child on the same account with the parent's `copilotMode`, `model` and `effort` and `parentSessionId`; the tool answers `Started nested session "fix tests": claunes://session/<id>. ...`; `codexAnswers` holds nothing afterwards.
- `tests/copilotLinksManager.test.ts`: Deny answers `The user did not allow this nested session.` and starts nothing; Stop of the parent while the card waits does the same.
- `tests/copilotLinksManager.test.ts`: the child's turn ends while the parent is idle: the parent's fake session gets a `send` whose prompt starts with the `[Claunes]` nested header, and no Claude run is launched; a stopped parent gets the info `Not sent to Copilot: this session is stopped.`
- `tests/copilotLinksManager.test.ts`: a Copilot chat's tools are `read_session` and `wait_for_session` only; a nested Copilot session's too.
- `tests/copilotLinksManager.test.ts`: Stop during `wait_for_session` (the target keeps working) ends the call with `Wait cancelled.`.
- `tests/copilotLinksManager.test.ts`: a Claude parent's `start_session` starts a Claude child on its own account even when a Copilot account exists (P12 pinned).
- `tests/copilotSessionGuards.test.ts`: the two tests at `:268-294` are replaced by one: `linkSubject` of a started Copilot session is defined with `provider: 'copilot'`.
- Existing link and nested tests (`tests/sessionLinks*.test.ts`, `tests/nested*.test.ts`, `tests/codexLinks*.test.ts`) pass unchanged.

83b:
- `tests/copilotNestCard.test.ts`: the card view of a `CopilotStartSession` request `{ title: 'fix tests', prompt: 'run them' }` has the title `Copilot wants to start a nested session "fix tests"`, the prompt, buttons `Allow once` and `Deny` and no Stop, no session button, no note box; a 5,000-character prompt shows 4,000 characters ending in `…`.
- `tests/copilotPermissionCard.test.ts`: `MessageList` picks `CopilotPermissionCard` for `CopilotStartSession` as for `CopilotRequest` (the existing list test gains the name).

**Mutation (83a):** in `toToolResult` return `resultType: 'success'` for `success: false`. The test "an `isError: true` result returns `{ resultType: 'failure', ... }`" must fail.
**Mutation (83b):** remove `CopilotStartSession` from the names `MessageList` sends to `CopilotPermissionCard`. The `MessageList` test of `tests/copilotPermissionCard.test.ts` must fail.

## Smoke

`scripts/smoke.sh` with `CLAUNES_HOME=$(mktemp -d)`, `--user-data-dir` in scratch, `CLAUNES_TEST_COPY=1`,
`CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 CLAUNES_FAKE_COPILOT=1 SMOKE_KEEP=1` on the launch command; a `Test-Claude` account with a
`Test-Claude-Profile`, a `Test-Copilot` account logged in through the fake with a `Test-Copilot-Profile`, and a scratch space. No runtime, browser,
real home, keychain, `/Applications` or running app. Restart with `SMOKE_RESTART=<pid>`.

- 83a (bridge, `scripts/eval-window.mjs`): start a Copilot session `A` and send `hello`; start a Claude session `B` and send its message with
  `claunes://session/<A>` pasted: the cross-account notice ends `(Copilot). What it reads goes to this session's subscription.`; the fake SDK's
  `read_session` of `A` returns text with `Provider: Copilot` and `Copilot: Fake Copilot reply to: hello`. In `A` send `list-tools`: the reply
  lists `read_session, wait_for_session, start_session`. In `A` send a message with `claunes://session/<B>` and `call-read claunes://session/<B>`:
  the reply holds `B`'s content and a `ClaunesLink` card. Send `call-start`: a pending `CopilotStartSession` request; answer `allow_once`: a nested
  Copilot session `Fake nested` appears under `A`; when it replies, `A` gets a new turn starting with the nested header. Restart with
  `SMOKE_RESTART`: `B`'s `read_session` of `A` (not open) still returns its conversation.
- 83b (window): the start card shows `Copilot wants to start a nested session "Fake nested"`, the prompt `Say hello`, and only `Allow once` and `Deny`.

### Manual steps for waldo (M1, after 83b lands, in the next release)

On his real Copilot account, in a small test space: (1) paste a Claude session's link into a Copilot session and ask it to read it; (2) paste the
Copilot session's link into a Claude session and ask the same; (3) ask the Copilot session to wait for a Claude session that runs a long command,
then press Stop in the Copilot session; (4) ask the Copilot session to start a nested session, allow it, and let it finish. Report for
`docs/COPILOT-FACTS.md`: whether the model found the tools without being told their names (P3, `defer: 'auto'`), whether the call showed as a
`ClaunesLink` card (the `toolName` of a custom tool), whether a card `Claunes does not handle custom-tool requests yet.` ever appeared (P2), and
how long the wait could run before Copilot ended it (a runtime cap is unknown). This is the first live call of Claunes' tools from Copilot.

## Files

- 83a owns `src/main/sessions/copilot/linkTools.ts`, `tests/copilotLinkTools.test.ts`, `tests/copilotLinksManager.test.ts`; edits:
  `sessionLinks/service.ts` (B1.1), `sessionLinks/view.ts` (B1.2), `sessionLinks/instance.ts` (B1.1), `copilot/runner.ts` (B2.2-B2.5, B2.7 cut),
  `copilot/approvals.ts` (B2.6), `copilot/translate.ts` (B2.7), `manager.ts` (B1.1, B1.3-B1.5, B2.1, B3.1-B3.4), `nested/notice.ts` (B3.4),
  `copilot/devFakeCopilot.ts` and `tests/fakes/fakeCopilotSessions.ts` (B5), `tests/copilotSessionGuards.test.ts` (the two replaced tests),
  `tests/copilotApprovals.test.ts`, `tests/copilotTranslate.test.ts`, `tests/copilotRunner.test.ts` (new lines only), `docs/COPILOT-FACTS.md`
  (a `## Custom tools (SDK 1.0.34, npm types)` section with the rows of "Verified about Copilot", marked [npm, not verified live]).
- 83b owns `tests/copilotNestCard.test.ts`; edits 74c's `chat/copilot/{copilotCardView.ts,CopilotPermissionCard.tsx}`, `chat/MessageList.tsx`
  (the name list), `tests/copilotPermissionCard.test.ts`.
- Shared one-liners: `docs/slices/STATUS.md` (own rows), `README.md` (one line under the Copilot heading: links and nested sessions).
- `codex/linkTools.ts`, `sessionLinks/server.ts` and every Codex runner file are imported, never edited.

## Done when

Each part: Red, Green, its mutation, smoke, `STATUS.md` `review`, `claunes-reviewer` LAND, landed. Then waldo's M1 in the next release.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions. (Answers are the spec session's recommendations under waldo's standing instruction of 2026-11-17.)
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (Copilot facts from the packed SDK 1.0.34 types and code; the live call path is [not verified live] and M1 checks it, as slice 78 did for Codex. The code is safe if the facts differ: B2.5, B2.6, B2.7.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
