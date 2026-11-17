---
slice: 74
title: Copilot sessions and plain chat
parts: 74a, 74b, 74c
depends: 70, 72
owns.74a: src/main/sessions/copilot/{runner,host,translate,approvals,modes}.ts, src/main/db/migrations/012_copilot_session.ts, tests/copilotRunner.test.ts, tests/copilotTranslate.test.ts, tests/copilotApprovals.test.ts, tests/copilotSessionGuards.test.ts, tests/fakes/fakeCopilotSessions.ts
edits.74a: src/shared/contracts.ts, src/shared/provider.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/sessions/validate.ts, src/main/ipc/sessions.ts, src/main/db/migrations/index.ts, src/main/db/repositories.ts, src/main/overview/titles.ts, src/main/sessionLinks/service.ts, src/main/copilot/connection.ts, src/main/copilot/devFakeCopilot.ts, src/main/index.ts, tests/copilotAccountGuards.test.ts, tests/accountsProviderCopilot.test.ts
owns.74b: src/main/sessions/copilot/{models,history,attachments,chat}.ts, tests/copilotModels.test.ts, tests/copilotHistory.test.ts, tests/copilotAttachments.test.ts, tests/copilotChat.test.ts, tests/copilotProfileDefaults.test.ts, tests/copilotTerminal.test.ts
edits.74b: src/main/sessions/manager.ts, src/main/sessions/copilot/runner.ts, src/main/profiles/store.ts, src/main/ipc/profiles.ts, src/main/terminal/{shellEnv,shellInit}.ts, src/main/copilot/env.ts, src/main/copilot/devFakeCopilot.ts, tests/copilotAccountGuards.test.ts
owns.74c: src/renderer/src/chat/copilot/{CopilotPermissionCard.tsx,copilotModes.ts,copilotCardView.ts,copilot.css}, tests/copilotModesView.test.ts, tests/copilotPermissionCard.test.ts, tests/copilotCostWord.test.ts
edits.74c: src/renderer/src/chat/MessageList.tsx, src/renderer/src/chat/pickers/{ModePicker.tsx,models.ts}, src/renderer/src/overview/{SessionView.tsx,NewSessionDialog.tsx}, src/renderer/src/accounts/provider.ts, src/renderer/src/chats/{model.ts,NewChatDialog.tsx}, src/renderer/src/profiles/ProfileForm.tsx, src/renderer/src/panel/overview/OverviewTab.tsx, src/renderer/src/sidebarActions/model.ts, tests/{accountsProviderCopilotView,chatsModel,sidebarActions}.test.ts
---

# Slice 74: Copilot sessions and plain chat

`now`, released by waldo 2026-11-16. Depends on: 70 (done), 72 (done, M1 done 2026-11-16). Decisions: 5, 13, 20, 21, 22, 62, 63, 65, 76, 79, 80, 90, 95, 133, 136,
337, 675-703 (the Codex sessions, the model), 704-724, 725-753, 758-765; 774-788 (P1-P15 below; P<n> is decision 773 + n). Owns: see the frontmatter.

Third spec of the Copilot series (`docs/COPILOT-ROADMAP.md`, row 3), the counterpart of slice 68. Facts: `docs/COPILOT-FACTS.md`,
sections "Probe results, live mode" and "Probe results, session mode (1.0.112, waldo's GitHub account, 2026-11-16)".

## Goal

waldo can start a Copilot session on a profile of a Copilot account in any space, and a plain chat on a Copilot account, and work in
them like in a Claude or Codex session: streamed answers, commands and file changes with live output, approval and question cards,
Plan and Autopilot, Stop, steering while Copilot works, model with a cost word and effort, reopen after a restart with the history, and
the Terminal tab.

Out of scope, by name: MCP servers, instructions and skills handed to Copilot and the `/` menu (row 4), usage meter, quota and the right
panel's Overview (row 5), the archive and Resume from the archive (row 6), links and nested sessions (row 7), handover (row 8),
generated pictures in the chat (a notice line), compaction controls, BYOK.

## Verified against the code (2026-11-16, commit 32e08dd)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The Codex runner: `createCodexRunner({ host, account, connect, version, now?, timers? })` returns `{ send(input), stop(), openHistory(), close() }`; `send` never throws | `src/main/sessions/codex/runner.ts:18-38`, `:84` | `src/main/sessions/copilot/runner.ts` has the same shape |
| `CodexHost`: `summary, append, turnResult, apply, notice, update(changes), requestPermission, authFailed, setTitle` | `src/main/sessions/codex/host.ts:8-26` | `CopilotHost` is the same with Copilot fields in `update` |
| The manager branches on `isCodexLive(live)` in start (`:357-386`), first message (`:462-467`), send (`:500-538`), answers (`:548-550`), stop (`:559-566`), setModel/setPermissionMode/setEffort/setCodexMode (`:619-648`), models (`:665-666`, `:683-684`), commands (`:717`), quitAll (`:850-859`), handover (`:904-955`), links (`:1637`), panel (`:1693-1747`), restore (`:2081-2085`); helpers at `:1842-1974` | `src/main/sessions/manager.ts` | 74a adds a parallel `isCopilotLive` branch at each of these |
| `LiveSession.codex: CodexRunner \| null`, `codexHistoryPending?` | `manager.ts:215-218` | 74a adds `copilot: CopilotRunner \| null`, `copilotHistoryPending?` |
| `accountFor`/`accountForChat` throw `COPILOT_SESSIONS_NOT_YET`/`COPILOT_CHATS_NOT_YET`; `launch` refuses Copilot; models answer `Copilot models come with Copilot sessions.`; the command probe returns false | `manager.ts:1246-1263`, `:1308-1310`, `:259-265`, `:665-666`, `:683-684`, `:756-758` | 74a removes the two refusals; launch guard stays; 74b replaces the models note |
| `connectCodex?` in the manager deps; `useCodexConnector(connect)` in `singleton.ts:38-49`, `:122-125`; `index.ts:168` calls it | `src/main/sessions/singleton.ts`; `src/main/index.ts:149-172` | 74a adds `openCopilot?` and `useCopilotOpener(open)`; `index.ts` passes its existing `openCopilot` |
| `CopilotAccountClient = Pick<CopilotClient, 'start' \| 'stop' \| 'forceStop' \| 'getAuthStatus' \| 'createSession' \| 'rpc'>`; `openCopilotClient` makes cwd, cache and the gh stand-in | `src/main/copilot/connection.ts:9`, `:32` | 74a widens the pick with `resumeSession` and `listModels` |
| `devFakeCopilot.open(account)` returns a client whose `createSession` only carries the login RPCs | `src/main/copilot/devFakeCopilot.ts:8-70` | 74a/74b add fake turns |
| Contracts: `CODEX_MODES`, `SessionSummary.codexThreadId/codexMode/effort/usageLimit`, `Profile.defaultCodexMode/defaultEffort`, `ModelChoice.efforts/defaultEffort`, `ModelList.note`, `NewSessionRequest.codexMode/effort`, `NewChatRequest.effort`, `PermissionAnswer` (`allow_once`, `allow_session`, `deny{note?,skipped?}`, `answer{updatedInput}`, `stop`), `ChatEvent tool_output_delta`, sessions api `setEffort`, `setCodexMode` | `src/shared/contracts.ts:112-113`, `:132-135`, `:216-226`, `:245-265`, `:303-331`, `:347-356`, `:373-374`, `:638-641` | B6 adds Copilot fields add-only; `effort`, `defaultEffort`, `tool_output_delta`, `stop` are reused |
| Migrations go to 011 (`011_codex_session.ts` adds three PRAGMA-guarded TEXT columns); repositories map them | `src/main/db/migrations/`; `011_codex_session.ts:7-15`; `repositories.ts:38-44`, `:91-94`, `:105-138` | B6: migration 012 |
| `parseCodexMode`, `parseEffort` (`/^[a-z]{1,20}$/`), `parseAnswer` keeps a deny note | `src/main/sessions/validate.ts:41-49`, `:106-141` | B6 adds `parseCopilotMode` |
| Terminal: `buildShellEnv` throws for `provider === 'copilot'`; Codex gets `buildCodexEnv`, `CLAUNES_CODEX_HOME`, a `CLAUDE_CONFIG_DIR` under `/dev/null`; `shellInit.ts` blocks `claude` and re-exports the Codex env each prompt | `src/main/terminal/shellEnv.ts:60-88`; `shellInit.ts:21-46`, `:63-140` | B11 (74b) |
| Titles return early for Copilot and Codex; links refuse Codex with `CODEX_LINK` | `src/main/overview/titles.ts:167-168`; `src/main/sessionLinks/service.ts:22-70` | B9 |
| Renderer: `CodexPermissionCard`, `EffortPicker`, `codexModes.ts`, `codexCardView.ts`; `ModePicker` takes `options` and `label`; `ModelPicker` takes `defaultHint`; `modelOptions(list, current, defaultHint)`; `SessionView` codex branches; `NewSessionDialog`/`chats/model.ts`/`NewChatDialog` disable Copilot; `sessionOption` disables Copilot; `hiddenProfileFields('copilot')`; `profileSaveBody` nulls Copilot defaults; `OverviewTab` Codex note; `MessageList` picks the Codex card; `profileRowActions` returns null for Copilot (decision 743) | `src/renderer/src/chat/codex/*`; `chat/pickers/{ModePicker,ModelPicker}.tsx`, `models.ts:26`; `overview/SessionView.tsx:64-294`; `overview/NewSessionDialog.tsx:31-115`; `chats/model.ts:52-78`; `chats/NewChatDialog.tsx:82`; `accounts/provider.ts:52-117`; `profiles/ProfileForm.tsx:116-356`; `panel/overview/OverviewTab.tsx:21-122`; `chat/MessageList.tsx:62-69`; `sidebarActions/model.ts:17` | B12 (74c) |
| Tests pin the "not yet" state and must change with this slice | `tests/accountsProviderCopilot.test.ts:37-38`; `tests/copilotAccountGuards.test.ts:23-39`, `:128-132`; `tests/accountsProviderCopilotView.test.ts:27-57`; `tests/chatsModel.test.ts:77`, `:100-103`; `tests/sidebarActions.test.ts:33-35` | each part updates the lines its behaviour changes (named in Files) |

## Verified about Copilot (SDK 1.0.34, runtime 1.0.112)

| Fact | Source | Consequence |
|---|---|---|
| `createSession({ workingDirectory, streaming: true, model?, reasoningEffort?, onPermissionRequest, onUserInputRequest, onExitPlanModeRequest })`; `session.sessionId`; `session.send({ prompt, attachments?, mode?: 'enqueue' \| 'immediate', agentMode?: 'interactive' \| 'plan' \| 'autopilot' })`; `session.on(handler)`; `session.abort()`; `session.setModel(model, { reasoningEffort })`; `session.getEvents()`; `session.disconnect()`; `client.resumeSession(id, config)`; `client.listModels()` | npm types; probes L-6..L-9, S-1..S-7 | B3, B4, B8 |
| `approve-for-session` with `approval { kind: 'write' }` covers later writes in the session; for shell `approval { kind: 'commands', commandIdentifiers }` from `request.commands[].identifier`; `reject` with `feedback` reaches the model | probe S-1, S-2; slice 72 coder P-3, reviewer check of `generated/rpc.d.ts:26152-26200` | B5 |
| Request fields: `read { path, resolvedPath?, intention }`, `write { fileName (absolute), diff, newFileContents?, canOfferSessionApproval, intention }`, `shell { fullCommandText, commands[].identifier, possiblePaths[], possibleUrls[], intention, canOfferSessionApproval }`, `url { url, intention }`, `mcp { serverName, toolName, toolTitle, args, readOnly }`; a `read` of a file inside the folder DOES reach the handler | `generated/session-events.d.ts:11551-11902`; probe S-1, S-11, S-15 | B5 |
| Autopilot (`agentMode: 'autopilot'`) still calls the handler for each write | probe S-9 | P1 |
| `abort()` resolves in ms; `session.idle` comes with `aborted: true`; running commands end | probe S-3 | B4.4 |
| `mode: 'immediate'` steers the running turn; `mode: 'enqueue'` waits | probe S-4, S-5 | P2 |
| A new runtime resumes by id with the history (`getEvents`) and the stored login | probe S-6 | B8 |
| `onUserInputRequest({ question, choices?, allowFreeform? })` answers `{ answer, wasFreeform }`; `onExitPlanModeRequest({ summary, planContent?, actions, recommendedAction })` answers `{ approved, selectedAction?, feedback? }`; actions seen `autopilot`, `interactive`, `exit_only` | npm types (`dist/types.d.ts:1281-1320`, `:1374-1412`); probe L-8, S-10 | B5.5, B5.6 |
| Events: `assistant.message_delta { messageId, deltaContent }`, `assistant.message { messageId, content }`, `assistant.reasoning_delta`/`assistant.reasoning`, `tool.execution_start { toolCallId, toolName, arguments, mcpServerName?, mcpToolName? }`, `tool.shell_output { toolCallId, text, stream, sequence }`, `tool.execution_partial_result { toolCallId, partialOutput }`, `tool.execution_complete { toolCallId, success, result, error }`, `session.title_changed { title }`, `session.error { errorType, errorCode, statusCode, message }`, `session.idle { aborted }`, `session.compaction_complete`, `session.binary_asset` | npm types; probes L-6, S-3, S-14, S-16 | B7 |
| After sign-out a send gives `session.error` `errorType 'query'`, message `Execution failed: InvalidArg, No GitHub OAuth token or Copilot HMAC key provided` | probe S-16 | B4.6 |
| `ModelInfo.billing.tokenPrices` (`ModelBillingTokenPrices`: `inputPrice`, `outputPrice`, `cachePrice`, `cacheReadPrice`, `cacheWritePrice`, `batchSize`); `supportedReasoningEfforts`, `defaultReasoningEffort`, `capabilities.supports.vision`; `session.model.list` also carries `model_picker_price_category` for some models; output prices seen 50 to 5000 | npm types (`generated/rpc.d.ts:24611-24636`, `dist/types.d.ts:3760-3779`); probe S-8 | B10 |
| Copilot's own categories on the probe's models: `claude-haiku-4.5` (output 500) low, `mai-code-1.1-flash` (120) low, `gemini-4-hydrogen` (750) medium, `gpt-5.3-codex` (1400) medium, `kimi-k3` (1500) medium, `claude-fable-5.2` (4000) very_high | probe S-8 | B10.2's bands agree with every one |
| In a session's shell: `gh` is Claunes' stand-in, no `GH_TOKEN`, git's helper `osxkeychain`, no sandbox enforcement, no credential proxy | probe S-12, S-13 | P3 of slice 72 holds without new code |

## Behaviour

### B1. Which runner (74a, `manager.ts`)

1. `accountFor` and `accountForChat` no longer throw for a Copilot account (the two `COPILOT_*_NOT_YET` constants stay in `provider.ts`).
   `start`, `startChat` and every later call branch on `isCopilotAccount(account)` once, at the top, as for Codex: `LiveSession.copilot` set,
   `run` and `codex` null for its whole life.
2. A Copilot session's id is a new `randomUUID()`; Copilot's own id is stored as `copilotSessionId` (B6).
3. The client starts on the first message, one per session (decision 5): `deps.openCopilot(account)` (the auth's `openCopilotClient`, or the
   dev fake), then `client.start()`. A start error ends the turn as `turn_failed` with the notice `Copilot could not start: <message, 300>.`
   and the client is stopped.
4. `resumeSessionId` (archive resume) on a Copilot account throws `Copilot sessions cannot be resumed from the archive yet.`
5. `launch`'s Copilot guard (`Copilot sessions do not run through Claude Code.`) stays.

### B2. The host (74a, `copilot/host.ts`)

`CopilotHost` = `CodexHost` with `update(changes: Partial<Pick<SessionSummary, 'copilotSessionId' | 'model' | 'effort' | 'copilotMode' | 'usageLimit'>>)`.
The runner never touches `LiveSession` or the repository.

### B3. Sessions and turns (74a, `copilot/runner.ts`, `copilot/modes.ts`)

1. `modes.ts`: `agentModeFor(mode: CopilotRunMode): 'interactive' | 'plan' | 'autopilot'` - `ask` and `acceptEdits` -> `interactive`,
   `plan` -> `plan`, `autopilot` -> `autopilot`, `chat` -> `interactive`. `CopilotRunMode = CopilotMode | 'chat'`.
2. The first message: `client.createSession({ workingDirectory: <project folder, or the chat folder>, streaming: true, model?: summary.model,
   reasoningEffort?: summary.effort, onPermissionRequest, onUserInputRequest, onExitPlanModeRequest })`, then
   `host.update({ copilotSessionId: session.sessionId })` and the row is stored before the first send.
3. Every message on an idle session: `session.send({ prompt, attachments, agentMode: agentModeFor(mode) })`. The mode, model and effort of
   the summary at send time apply. A model or effort changed since the last send is applied first with
   `session.setModel(model, { reasoningEffort })` (B6.4).
4. One `session.on` handler per session; events go through `translate.ts` (B7). `session.idle` ends the turn (B4.7).

### B4. While busy, Stop, failure (74a, `copilot/runner.ts`)

1. P2: a message while a turn runs is `session.send({ prompt, attachments, mode: 'immediate' })`; the manager appends the `user_message` as
   for any send; the status stays `working`.
2. When that send rejects, it is sent again with `mode: 'enqueue'` and the notice
   `Copilot could not take this message into the running turn; it runs when the turn ends.` (`info`).
3. A message while a card waits: as for Claude and Codex (`manager.send`: questions skipped, a pending approval throws `PERMISSION_FIRST`).
4. Stop: `session.abort()` (20 s cap); pending requests are answered `reject`; the manager applies `interrupt`. The `session.idle` with
   `aborted: true` appends nothing.
5. `session.error`: B4.6 for a login error; `errorType` naming a quota or rate limit (`quota`, `rate_limit`, case-insensitive substring of
   `errorType` or `errorCode`) sets `usageLimit` as Codex does (decision 695, `rateLimitType: 'copilot'`); anything else the notice
   `Copilot: <message, 300>` (`error`).
6. Login error (P15): a `session.error` whose message contains `No GitHub OAuth token` or whose `statusCode` is 401: the notice
   `The Copilot login of <account label> is no longer valid. Log in again on the account's screen.` (`error`), `host.authFailed()`, the turn
   ends as `turn_failed`.
7. `session.idle` without `aborted`: `turnResult({ success: true, numTurns: 1, costUsd: 0, durationMs, errors: [] })`; after a
   `session.error` in the same turn: `success: false, errors: [<message>]`. A successful turn clears `usageLimit` (decision 90).
8. The client's runtime ends during a turn: pending requests rejected, `apply('process_exited')`, the notice
   `The Copilot process ended before the turn finished.` (`error`); the next send starts a new client and resumes (B8.1).
9. `markDone` and `quitAll`: abort a running turn (3 s cap), `session.disconnect()`, `stopCopilotClient`.

### B5. Requests (74a, `copilot/approvals.ts`, pure `copilotPolicy`)

1. `copilotPolicy(mode: CopilotRunMode, request, folder): 'allow' | 'card' | { deny: string }` decides first; `folder` is the session's
   project folder or the chat folder; "inside" means the path, resolved (`resolvedPath` when given), equals or is below `folder`
   (whole segments, after `realpath` when the path exists):

   | kind | `ask` | `acceptEdits` | `plan` | `autopilot` (P1) | `chat` (P4) |
   |---|---|---|---|---|---|
   | `read` inside (P8) | allow | allow | allow | allow | allow |
   | `read` outside | card | card | card | card | deny `This is a read-only chat in its own folder.` |
   | `write` inside | card | allow (P5) | card | allow | deny `This is a read-only chat: it does not change files.` |
   | `write` outside | card | card | card | card | as above |
   | `shell`, every `possiblePaths` inside (or none) | card | card | card | allow | deny `This is a read-only chat: it does not run commands.` |
   | `shell`, a path outside | card | card | card | card | as above |
   | `url` | card | card | card | card | allow |
   | `mcp` | card | card | card | card | card |
   | `memory` | allow | allow | allow | allow | allow |
   | anything else | deny `Claunes does not handle <kind> requests yet.` (and the notice of the same text, `info`) |

2. `allow` answers `{ kind: 'approve-once' }`; `{ deny }` answers `{ kind: 'reject', feedback: <text> }`.
3. `card`: `host.requestPermission({ toolName: 'CopilotRequest', input: { kind, ...shown }, hasSuggestions: false, blockedPath: <outside path or null>, decisionReason: request.intention ?? null })`
   with `shown` = `read`: `{ path }`; `write`: `{ fileName, diff (20,000 characters, `\n… (cut)`) }`; `shell`: `{ command: fullCommandText }`;
   `url`: `{ url }`; `mcp`: `{ serverName, toolName, args (JSON, 2,000 characters) }`.
4. Answers (decisions 713, 21): `allow_once` -> `approve-once`; `allow_session` -> `approve-for-session` with `approval { kind: 'write' }` for
   `write`, `{ kind: 'commands', commandIdentifiers }` for `shell` (offered only when `canOfferSessionApproval`), not offered for other kinds;
   `deny` -> `reject` with `feedback` = the note when one was written; `stop` -> `reject`, then Stop (B4.4). Never `approve-for-location`,
   never `approve-permanently`.
5. Questions: `onUserInputRequest` -> `toolName: 'AskUserQuestion'` with one question (`question`, `header: 'Copilot asks'`, `options` from
   `choices`, `multiSelect: false`); an answer -> `{ answer: <chosen or written text>, wasFreeform: <not one of the choices> }`; skipped (or a
   message sent instead) -> `{ answer: 'The user skipped this question.', wasFreeform: true }`.
6. Plan: `onExitPlanModeRequest` -> the existing plan card (`toolName: 'ExitPlanMode'`, `input: { plan: planContent ?? summary }`).
   Approve -> `{ approved: true, selectedAction: 'interactive' }` and `copilotMode` becomes `ask`; deny with a note ->
   `{ approved: false, feedback: <note or 'Keep planning.'> }`.

### B6. Stored fields and modes (74a, contracts, migration 012)

1. `src/shared/contracts.ts` (add only): `COPILOT_MODES = ['ask', 'acceptEdits', 'plan', 'autopilot'] as const`, `CopilotMode`;
   `SessionSummary.copilotSessionId?: string | null`, `copilotMode?: CopilotMode | null`; `Profile.defaultCopilotMode?: CopilotMode`;
   `NewSessionRequest.copilotMode?: CopilotMode`; `ModelChoice.costWord?: 'low' | 'medium' | 'high' | 'very high' | 'varies'`;
   sessions api `setCopilotMode(id: SessionId, mode: CopilotMode): Promise<void>`. `effort`, `defaultEffort`, `PermissionAnswer`,
   `tool_output_delta` are reused.
2. `012_copilot_session.ts` (version 12, name `copilot_session`): `copilot_session_id TEXT`, `copilot_mode TEXT`, each PRAGMA-guarded as 011;
   `repositories.ts` maps them like the Codex columns.
3. A Copilot session starts with `copilotMode = request.copilotMode ?? profile.defaultCopilotMode ?? 'ask'` (chat: absent),
   `model = request.model ?? profile.defaultModel ?? null`, `effort = request.effort ?? profile.defaultEffort ?? null`.
4. `setModel` sets `effort` to `null` (the model's default); `setEffort`, `setCopilotMode` change the summary; the next send applies them.
   `setCopilotMode` on a chat throws `A Copilot chat always runs read-only.`; `setPermissionMode` and `setCodexMode` on a Copilot session
   throw `Use the Copilot mode for this session.`; `setEffort` accepts Codex and Copilot sessions.
5. `validate.ts`: `parseCopilotMode` (`Unknown Copilot mode.`).

### B7. Translation (74a, `copilot/translate.ts`, pure)

| Copilot event | ChatEvent |
|---|---|
| `assistant.message_delta` | `text_delta { messageId, blockIndex: 0, text: deltaContent }` |
| `assistant.message` | `assistant_message { messageId, blocks: [{ type: 'text', text: content }], model: summary.model ?? '', at }` (nothing when `content` is empty) |
| `assistant.reasoning_delta` / `assistant.reasoning` | `thinking_delta` / `assistant_message` with a `thinking` block |
| `tool.execution_start` | `assistant_message` with `tool_use { id: toolCallId, name, input }`: `name` = `Bash` (`input: { command }`) for the shell tool, `CopilotMcpCall` (`{ server: mcpServerName, tool: mcpToolName }`) for MCP, else the `toolName` with `arguments` |
| `tool.shell_output`, `tool.execution_partial_result` | `tool_output_delta { toolUseId: toolCallId, text }` (decision 702: last 200 lines, throttled as Codex) |
| `tool.execution_complete` | `tool_result { toolUseId, content: <result content as text, 20,000 characters>, isError: !success }` |
| `session.title_changed` | `host.setTitle(title)` unless the user renamed it (P15, decision 637 as Codex) |
| `session.compaction_complete` | notice `Copilot compacted the conversation.` |
| `session.binary_asset` | notice `Copilot made a picture. Pictures are shown with a later update.` |
| `session.error` | B4.5, B4.6 |
| every other type (`model.*`, `assistant.usage`, `session.usage_*`, `pending_messages.*`, `session.mcp_*`, ...) | nothing (logged at `debug`) |

### B8. Reopening and history (74b, `copilot/history.ts`)

1. A Copilot session rehydrated with a `copilotSessionId` gets its history when opened: a client, `resumeSession(id, <the B3.2 config>)`,
   `getEvents()`, translated by `historyEvents(events)` (user messages from `user.message.content`, the rest through B7 with `at` from the
   event `timestamp`); the client stays as the session's client. More than 300 events: the newest 300, after the notice
   `Older messages of this Copilot session are not shown.`
2. A resume error: the notice `Copilot could not load this session: <message, 300>.` (`warn`); a send tries again.
3. Never `deleteSession`.

### B9. Guards (74a)

1. Titles: no extra model call for Copilot (`titles.ts` keeps its early return; B7 sets the title).
2. `/` menu: `{ commands: [], note: 'The / menu for Copilot sessions comes with a later update.' }`; the command probe stays `false`.
3. Links: `linkSubject` undefined for a Copilot session; `sessionLinks/service.ts` refuses with `Links to Copilot sessions come with a later update.`
4. Panel: `panelContext`, `panelConnectors`, `panelReconnect`, `panelTasks`, `panelStopTask` return empty for a Copilot session.
5. Handover: `handoverPreview`/`continueOnAccount` throw `Copilot sessions cannot continue on another account yet.`; a Copilot account is
   never a handover target (unchanged, `targets.ts`).

### B10. Models with a cost word (74b, `copilot/models.ts`)

1. `copilotModels(account)`: the cached list per account, else a short client, `listModels()` (20 s), stop; cached until the app quits. Each
   `ModelChoice` = `{ value: id, displayName: name, description: '', efforts: supportedReasoningEfforts -> { value, description: '' },
   defaultEffort: defaultReasoningEffort, costWord }`; `auto` first, then by name. Disabled policies (`policy.state === 'disabled'`) left out.
   Failure: `{ models: [], source: 'fallback', note: 'Copilot default (the model list could not be read)' }`, not cached.
2. P3, `costWordOf(model)`: `auto` -> `varies`; a Copilot category when one is present (`model_picker_price_category` or
   `modelPickerPriceCategory`, `very_high` -> `very high`); else from `billing.tokenPrices.outputPrice`: up to 500 `low`, up to 1500
   `medium`, up to 3000 `high`, above `very high`; no price: no word. Decision 714 is met by this word (a price, not a multiplier).
3. A running session does not refresh the list.

### B11. Chat, attachments, terminal, profiles (74b)

1. Chat (`copilot/chat.ts`): a chat on a Copilot account runs in the shared chat folder (decision 337) with run mode `chat` (B5's chat column),
   model and effort as for a session, no mode picker.
2. P6, `buildCopilotSend(text, attachments, { chat, vision })` -> `{ prompt, attachments }`: every attachment with a path ->
   `{ type: 'file', path }`; a dropped file without a path -> `{ type: 'blob', data: base64, mimeType }` when it is an image or a text within
   the existing inline limit, else refused with `<name> has no path on disk; save it first and attach the file.`; an image to a model whose
   `capabilities.supports.vision` is false (from B10's list) refuses the send with `This model does not read pictures.`
3. P7, Terminal: `buildShellEnv` for `provider === 'copilot'` = `buildCopilotEnv({ base, copilotHome: account.configDir, cacheHome, loginShellPath, binDir })`
   (after `ensureCopilotGhStub`) plus `TERM`, `CLAUNES_COPILOT_HOME`, `CLAUNES_COPILOT_BIN` and `CLAUDE_CONFIG_DIR=/dev/null/claunes-copilot-terminal`
   (`COPILOT_TERMINAL_CLAUDE_DIR`, allowed by `assertCopilotScrubbed` as decision 697 for Codex). `shellInit.ts`: `claude` is a function printing
   `This terminal belongs to a Copilot session; claude does not run here.`; every prompt re-exports `COPILOT_HOME` and puts
   `CLAUNES_COPILOT_BIN` first on `PATH` again if a startup file moved it (so the gh stand-in always wins, decision 753); both readonly.
4. P14, profiles: `Profile.defaultCopilotMode`; a profile moved to a Copilot account gets `defaultModel` null, `defaultEffort` null,
   `defaultCopilotMode 'ask'`; moved away, `defaultCopilotMode` is deleted; `ipc/profiles.ts` parses it with `parseCopilotMode`.

### B12. The window (74c)

1. Dialogs: `sessionOption` no longer disables Copilot profiles; `dialogAccounts` lists Copilot accounts enabled (`<label> · Copilot`),
   `preselectAccount` may return one; the two "not available yet" lines are gone; `profileRowActions` gives Copilot profiles their quick
   actions again (decision 743 lapses).
2. `copilotModes.ts`: `COPILOT_MODE_OPTIONS` = `ask` `Ask before changes` / `Asks before every change and command. Reads in the folder are free.`;
   `acceptEdits` `Accept edits` / `Changes files in the folder without asking; asks for commands and anything outside.`;
   `plan` `Plan` / `Plans without changing anything; you approve the plan.`; `autopilot` `Autopilot` /
   `Works on its own in the folder; asks for anything outside it.` `ModePicker` shows them (label `Copilot mode`) for a Copilot session; a
   Copilot chat shows none. The Plan chip follows `copilotMode === 'plan'`.
3. Model picker: `modelOptions` appends ` · <costWord>` to a model's label when it has one; `defaultHint` `Copilot's own default model`. The
   `EffortPicker` shows for Copilot as for Codex.
4. `CopilotPermissionCard` for `toolName` `CopilotRequest`: titles `Copilot wants to read a file` / `change a file` / `run a command` /
   `open a web address` / `use a connector tool`; the path, command, address or server/tool in a `pre`; for a write `Show changes` discloses the
   diff; Copilot's intention below. Buttons `Allow once`, `Allow for this session` (write: `Allow file changes for the session`; shell:
   `Allow this command for the session`; only when offered), `Deny`, `Stop`. `Deny` opens a note box (`Tell Copilot why (optional)`) with
   `Send` (P15, decision 713). Resolved: `Allowed once`, `Allowed for the session`, `Denied`, `Stopped`. `MessageList` picks it before
   `PermissionCard`.
5. Overview tab of a Copilot session or chat: the line `Context and connectors for Copilot sessions come with a later update.` (muted).
6. Profile form on a Copilot account: Default model (Copilot list with cost words), Default effort, Default mode (the four); Export telemetry
   and Claude in Chrome stay hidden.
7. Composer placeholder `Message Copilot` / `What should Copilot do?`; no `/` menu; no handover button; no Tasks block.

### B13. Fakes (74a, 74b)

1. `tests/fakes/fakeCopilotSessions.ts`: a client whose `createSession`/`resumeSession` return a scripted session: `send` emits
   `assistant.message_delta`, `assistant.message`, `session.idle`; helpers `request(kind, fields)` (calls the permission handler and resolves
   with its answer), `ask(question, choices)`, `planExit()`, `error(fields)`, `shell(text)`; records every call.
2. `devFakeCopilot.ts` (`CLAUNES_FAKE_COPILOT=1`): sessions reply `Fake Copilot reply to: <first 60 characters>`; a message containing
   `approve-command` asks a `shell` request for `echo fake`; `write-file` asks a `write` for `<folder>/fake.txt`; `ask-question` asks one question
   with two choices; `plan-please` asks `exit_plan_mode`; `count-live` streams three `tool.shell_output` lines; turns kept per session in
   `<CLAUNES_HOME>/fake-copilot/<account id>.json` for resume; `listModels` answers `fake-copilot-small` (output 50) and
   `fake-copilot-large` (output 4000) with efforts `low`, `medium`, `high`. No network, no runtime.

## Interfaces

```ts
// src/shared/contracts.ts (add only)
export const COPILOT_MODES = ['ask', 'acceptEdits', 'plan', 'autopilot'] as const
export type CopilotMode = (typeof COPILOT_MODES)[number]
// SessionSummary: copilotSessionId?: string | null; copilotMode?: CopilotMode | null
// Profile: defaultCopilotMode?: CopilotMode      NewSessionRequest: copilotMode?: CopilotMode
// ModelChoice: costWord?: 'low' | 'medium' | 'high' | 'very high' | 'varies'
// sessions api: setCopilotMode(id: SessionId, mode: CopilotMode): Promise<void>

// src/main/sessions/copilot/modes.ts
export type CopilotRunMode = CopilotMode | 'chat'
export function agentModeFor(mode: CopilotRunMode): 'interactive' | 'plan' | 'autopilot'

// src/main/sessions/copilot/approvals.ts
export type CopilotPolicy = 'allow' | 'card' | { deny: string }
export function copilotPolicy(mode: CopilotRunMode, request: Record<string, unknown>, folder: string, realpath?: (p: string) => string): CopilotPolicy
export function copilotAnswer(answer: PermissionAnswer, request: Record<string, unknown>): Record<string, unknown>   // the SDK result
export function isInside(path: string, folder: string, realpath?: (p: string) => string): boolean

// src/main/sessions/copilot/runner.ts
export interface CopilotRunnerDeps { host: CopilotHost; account: Account; open: (account: Account) => CopilotAccountClient; folder: string; run: () => CopilotRunMode; now?: () => Date }
export interface CopilotRunner { send(prompt: string, attachments: unknown[]): Promise<void>; stop(): Promise<void>; openHistory(): Promise<ChatEvent[]>; close(): Promise<void> }
export function createCopilotRunner(deps: CopilotRunnerDeps): CopilotRunner

// src/main/sessions/copilot/translate.ts
export function translateCopilotEvent(event: { type: string; data?: unknown; timestamp?: string }, ctx: { model: string | null; now: () => Date }): ChatEvent[]

// src/main/sessions/copilot/models.ts
export function costWordOf(model: unknown): ModelChoice['costWord'] | undefined
export function createCopilotModels(deps: { open: (account: Account) => CopilotAccountClient }): { list(account: Account): Promise<ModelList> }

// src/main/sessions/copilot/history.ts
export function historyEvents(events: { type: string; data?: unknown; timestamp?: string }[], ctx: { model: string | null; now?: () => Date }): ChatEvent[]

// src/main/sessions/copilot/attachments.ts
export async function buildCopilotSend(text: string, attachments: SendAttachment[], options: { chat: boolean; vision: boolean }): Promise<{ prompt: string; attachments: unknown[] }>

// src/main/sessions/singleton.ts
export function useCopilotOpener(open: (account: Account) => CopilotAccountClient): void

// src/main/copilot/connection.ts
export type CopilotAccountClient = Pick<CopilotClient, 'start' | 'stop' | 'forceStop' | 'getAuthStatus' | 'createSession' | 'resumeSession' | 'listModels' | 'rpc'>
```

## Decisions

Already numbered and followed: 5, 13, 20, 21, 22, 62, 63, 65, 76, 79, 80, 90, 95, 133, 136, 337 (the chat folder), 637 (titles), 675-703 (Codex
sessions, the model; 695 usage limits, 697 terminal config dir, 702 live output), 704-724 (the series; 712 corrected by P1, 713, 714 met by
P3), 725-753 (accounts; 743 lapses with B12.1, 753 the gh stand-in), 758-765 (the probe; 760 gh and credentials all off).

Chosen by waldo on 2026-11-16 in this spec session:

| P | Topic | waldo's answer |
|---|---|---|
| P1 | Autopilot (corrects decision 712) | Claunes allows writes and shell commands inside the project folder by itself; anything else (writes outside, URLs, MCP tools) shows the normal card. |
| P2 | A message while Copilot works | Steer the running turn (`mode: 'immediate'`), as Claude and Codex. |
| P3 | Cost in the model picker | One word per model: Copilot's own category when given, else derived from the output price with fixed bands (500 / 1500 / 3000) that agree with every category Copilot gave; `auto` shows `varies`. |
| P4 | Plain chat | Handler rules: reads in the chat folder and web addresses allowed; writes and shell commands denied with a note to Copilot; MCP tools show a card. |
| P5 | Accept edits | Writes inside the project folder without a card; writes outside, shell, web addresses and MCP tools still show a card. |
| P6 | Attachments | Native file attachments by path; a dropped file without a path as data when image or small text, else refused; images refused for a model without vision. |
| P7 | Terminal | As Codex: the account's Copilot env, Claunes' gh stand-in first on PATH, `claude` blocked, no GitHub token. |
| P8 | Reads | Reading inside the folder never shows a card, in every mode; reading outside shows a card. |
| P9 | Profiles | A Copilot profile stores default model, effort and mode. |
| P10 | Parts | Three, in order: 74a runner, 74b chat/models/history/attachments/terminal/profiles, 74c window. |
| P11 | Scope | Sessions and plain chat (decision 761); pictures a notice line. |
| P12 | Title | Copilot's own title unless renamed. |
| P13 | History | Rebuilt on reopen from the runtime (resume + its events). |
| P14 | Profile moves | As decision 646 with the Copilot mode added. |
| P15 | Details proposed by the spec session, accepted | Every literal text of B1-B13; the login-error rule of B4.6; the deny note box (decision 713); `memory` requests allowed (decision 711 keeps memory on); unknown request kinds denied with a notice; plan approval continues in `Ask before changes`; `/` menu, Overview, handover, links and archive resume refused with "later update" texts; the dev fake triggers; the 300-event history cap; the B5 path rule (resolved, whole segments). |

## Tests (Red first)

All on temp folders and fakes (`tests/fakes/fakeCopilotSessions.ts`); no runtime, no login, no network.

74a:

- `tests/copilotApprovals.test.ts`: `copilotPolicy` for every row and column of B5.1 (a temp folder with `in/a.txt`; outside `/tmp/x`): the expected `allow` / `card` / deny text.
- `tests/copilotApprovals.test.ts`: `isInside` refuses `<folder>-other/x` and `<folder>/../x`, accepts `<folder>` and `<folder>/a/b`; a symlink inside pointing outside is outside.
- `tests/copilotApprovals.test.ts`: `copilotAnswer`: `allow_once` -> `{ kind: 'approve-once' }`; `allow_session` on a write -> `{ kind: 'approve-for-session', approval: { kind: 'write' } }`; on a shell with `commands: [{ identifier: 'ls' }]` -> `approval: { kind: 'commands', commandIdentifiers: ['ls'] }`; `deny` with note `n` -> `{ kind: 'reject', feedback: 'n' }`; no answer ever has a `kind` containing `location` or `permanently`.
- `tests/copilotTranslate.test.ts`: each row of B7 from a literal event to the expected `ChatEvent`s; an unknown type gives `[]`.
- `tests/copilotRunner.test.ts`: first send creates a session in the folder with `streaming: true` and the summary's model/effort, stores `copilotSessionId` before sending, and sends `agentMode` per B3.1 for each of the four modes.
- `tests/copilotRunner.test.ts`: a send while a turn runs uses `mode: 'immediate'`; when that rejects, it is resent with `mode: 'enqueue'` and the B4.2 notice.
- `tests/copilotRunner.test.ts`: `stop()` calls `abort()`, answers a pending request `reject`, and the following `session.idle { aborted: true }` appends no `turn_result`.
- `tests/copilotRunner.test.ts`: a `session.error` with the S-16 message appends the B4.6 notice and calls `host.authFailed` once; a `quota` error sets `usageLimit`; any other error gives `Copilot: <message>`.
- `tests/copilotRunner.test.ts`: autopilot with a write inside the folder answers `approve-once` without `host.requestPermission`; ask mode with the same write calls `host.requestPermission` once.
- `tests/copilotRunner.test.ts`: `onExitPlanModeRequest` approved gives `{ approved: true, selectedAction: 'interactive' }` and `copilotMode` `ask`; a question answered `Blue` gives `{ answer: 'Blue', wasFreeform: false }`.
- `tests/copilotSessionGuards.test.ts`: a manager with a Copilot account: `start` and `startChat` no longer reject; `resumeSessionId` rejects the B1.4 text; `commands` answers the B9.2 note; `handoverPreview` rejects the B9.5 text; `setPermissionMode` rejects `Use the Copilot mode for this session.`; `setCopilotMode` on a chat rejects `A Copilot chat always runs read-only.`
- `tests/copilotAccountGuards.test.ts` and `tests/accountsProviderCopilot.test.ts`: the "not yet" expectations for start/startChat are replaced by B1 (the constants themselves still exist).

74b:

- `tests/copilotModels.test.ts`: `costWordOf` for `auto` (`varies`), a category `very_high` (`very high`), output 50 / 500 / 501 / 1500 / 3000 / 3001 (`low`, `low`, `medium`, `medium`, `high`, `very high`), and no price (undefined); the six probe models give their Copilot category.
- `tests/copilotModels.test.ts`: `createCopilotModels` lists `auto` first, then by name, drops disabled ones, caches per account, and on failure returns the fallback note uncached.
- `tests/copilotHistory.test.ts`: `historyEvents` of a recorded event list (user message, assistant message, tool start/complete) gives the expected chat; 301 events give the older notice first.
- `tests/copilotAttachments.test.ts`: a path attachment becomes `{ type: 'file', path }`; a pathless image becomes a blob; a pathless large binary is refused with the B11.2 text; an image with `vision: false` is refused with `This model does not read pictures.`
- `tests/copilotChat.test.ts`: a chat on a Copilot account runs in the chat folder with run mode `chat`, and a write request is answered `reject` with the chat text.
- `tests/copilotProfileDefaults.test.ts`: moving a Claude profile to Copilot sets `defaultCopilotMode: 'ask'` and nulls model/effort; moving back deletes it; `parseCopilotMode('x')` throws `Unknown Copilot mode.`
- `tests/copilotTerminal.test.ts`: `buildShellEnv({ provider: 'copilot', ... })` has `COPILOT_HOME`, PATH starting with the stand-in folder, `CLAUDE_CONFIG_DIR=/dev/null/claunes-copilot-terminal`, no `GH_TOKEN`; the zsh init text holds the `claude` function message and the PATH re-assertion.
- `tests/copilotAccountGuards.test.ts`: the B7.8 terminal expectation of slice 70 is replaced by the test above.

74c:

- `tests/copilotModesView.test.ts`: `COPILOT_MODE_OPTIONS` labels and hints as B12.2, in that order.
- `tests/copilotCostWord.test.ts`: `modelOptions` labels a model with `costWord: 'low'` as `<name> · low` and leaves one without a word unchanged.
- `tests/copilotPermissionCard.test.ts`: the card view model for each request kind: title, shown text, which buttons (session button only for write and shell when offered), the deny note text sent as `deny.note`.
- `tests/accountsProviderCopilotView.test.ts`, `tests/chatsModel.test.ts`, `tests/sidebarActions.test.ts`: the disabled-Copilot expectations become enabled (named lines in the verification table).

**Mutation (74a):** in `copilotPolicy`, make `write` inside the folder `allow` in `ask` mode. The B5.1 row test for `ask` must fail.
**Mutation (74b):** in `costWordOf`, compare with `< 500` for `low`. The output-500 case must fail.
**Mutation (74c):** offer `Allow for this session` for a `url` request. The card view test must fail.

## Smoke

`scripts/smoke.sh` on the part's ports, scratch `CLAUNES_HOME`, `--user-data-dir` in scratch, `CLAUNES_TEST_COPY=1`,
`CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 CLAUNES_FAKE_CODEX=1 CLAUNES_FAKE_COPILOT=1 SMOKE_KEEP=1` on the launch command; a `Test-Copilot`
account logged in through the fake, a `Test-Copilot-Profile` on it and a scratch space. No runtime, browser, real home, keychain,
`/Applications` or running app.

- 74a (bridge, `scripts/eval-window.mjs`): start a session with the profile; send `hello`: `Fake Copilot reply to: hello`; send `write-file please`
  in mode `ask`: a pending `CopilotRequest` permission; answer `allow_once`: the reply ends; set mode `autopilot` and send `write-file again`: no
  permission, the reply ends; `stop` during `count-live`: status idle.
- 74b: a chat on `Test-Copilot`: `write-file` is denied without a card and the reply mentions it; quit and relaunch with `SMOKE_RESTART`:
  the session reopens with its history; `models` for the profile shows `fake-copilot-small · low` and `fake-copilot-large · very high`;
  the Terminal tab opens a shell where `command -v gh` is the stand-in and `claude` prints the block message.
- 74c (window): New session lists the Copilot profile enabled; the mode menu shows the four modes; the approval card shows its buttons and the
  Deny note; the model menu shows cost words; the Overview tab shows the Copilot note.

### Manual steps for waldo

- **M1 (after 74c landed, new copy):** a Copilot session in a small test space: ask Copilot to create a file in Ask mode (card), switch to
  Accept edits (no card), try Autopilot on a two-file task, Stop a long command, send a message while it works, change the model (cost word
  shown), quit and reopen (history back), and a plain chat that refuses to write. Report what you saw; it goes into `docs/COPILOT-FACTS.md`.

## Files

74a owns `src/main/sessions/copilot/{runner,host,translate,approvals,modes}.ts`, migration 012, the four test files and
`tests/fakes/fakeCopilotSessions.ts`; edits `contracts.ts` (add-only, B6.1), `provider.ts` (nothing removed), `manager.ts` (B1, B3, B4, B6.4,
B9 branches only), `singleton.ts` (`useCopilotOpener`), `validate.ts` (`parseCopilotMode`), `ipc/sessions.ts` (`setCopilotMode`),
`migrations/index.ts`, `repositories.ts` (two columns), `titles.ts` (comment only if needed), `sessionLinks/service.ts` (B9.3),
`copilot/connection.ts` (the widened pick), `copilot/devFakeCopilot.ts` (sessions), `index.ts` (`useCopilotOpener(openCopilot)`), and the two
existing test files' "not yet" lines.

74b owns `src/main/sessions/copilot/{models,history,attachments,chat}.ts` and six test files; edits `manager.ts` (models, history, chat,
attachments only), `copilot/runner.ts` (history and attachments), `profiles/store.ts` (B11.4), `ipc/profiles.ts`, `terminal/{shellEnv,shellInit}.ts`
(B11.3), `copilot/env.ts` (the one allowed `CLAUDE_CONFIG_DIR` value), `copilot/devFakeCopilot.ts` (models, history), `tests/copilotAccountGuards.test.ts`
(the terminal line).

74c owns `src/renderer/src/chat/copilot/{CopilotPermissionCard.tsx,copilotModes.ts,copilotCardView.ts,copilot.css}` and three test files;
edits the renderer files of the frontmatter, one concern each (B12), and the three existing test files' disabled-Copilot lines.

Shared one-line files: `docs/slices/STATUS.md` (own rows), `README.md` (one line in the Copilot section per part), `docs/slices/README.md`.

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass; the part's smoke passed; `README.md` and the `STATUS.md` row updated;
`claunes-reviewer` returned LAND; then land. 74c's report lists M1.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; each mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing needs Copilot behaviour that `docs/COPILOT-FACTS.md` or the SDK types do not record; the shell request's folder rule uses `possiblePaths`, which the type records (B5.1).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, `~/.codex`, `~/.copilot`, `~/.config/gh`, the keychain, a real account,
  `/Applications` or the running app.
