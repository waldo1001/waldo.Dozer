---
slice: 68
title: Codex sessions and chat
parts: 68a, 68b, 68c
depends: 66, 67
owns.68a: src/main/sessions/codex/{runner,translate,approvals,threadParams,host}.ts, src/main/db/migrations/011_codex_session.ts, tests/codexRunner.test.ts, tests/codexTranslate.test.ts, tests/codexApprovals.test.ts, tests/codexSessionGuards.test.ts, tests/fakes/fakeCodexThreads.ts
edits.68a: src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/sessions/validate.ts, src/main/ipc/sessions.ts, src/main/db/migrations/index.ts, src/main/db/repositories.ts, src/main/overview/titles.ts, src/main/terminal/{service,shellEnv}.ts, src/main/sessionLinks/service.ts, src/main/codex/devFakeCodex.ts, src/main/index.ts, docs/CODEX-FACTS.md
owns.68b: src/main/sessions/codex/{models,history,attachments,chat}.ts, tests/codexModels.test.ts, tests/codexHistory.test.ts, tests/codexAttachments.test.ts, tests/codexChat.test.ts, tests/codexProfileDefaults.test.ts
edits.68b: src/main/sessions/manager.ts, src/main/sessions/codex/runner.ts, src/main/profiles/{store,migrateV1}.ts, src/main/ipc/profiles.ts, src/main/codex/devFakeCodex.ts
owns.68c: src/renderer/src/chat/codex/{CodexPermissionCard.tsx,codexModes.ts,EffortPicker.tsx,codex.css}, tests/codexModesView.test.ts, tests/codexPermissionCard.test.ts, tests/effortPicker.test.ts
edits.68c: src/renderer/src/chat/MessageList.tsx, src/renderer/src/chat/pickers/{ModePicker.tsx,useModels.ts,models.ts}, src/renderer/src/overview/SessionView.tsx, src/renderer/src/overview/NewSessionDialog.tsx, src/renderer/src/accounts/provider.ts, src/renderer/src/chats/{model.ts,NewChatDialog.tsx}, src/renderer/src/profiles/ProfileForm.tsx, src/renderer/src/panel/overview/OverviewTab.tsx, tests/{accountsProviderView,chatsModel,profilesProviderForm}.test.ts
---

# Slice 68: Codex sessions and chat

`now`, released by waldo 2026-11-14. Depends on: 66 (done, M1 done on 0.7.17), 67 (done, M1 done). Decisions: 5, 13, 20, 21, 22, 62, 63, 65, 76, 79,
80, 90, 95, 133, 136, 623-674; P1-P21 below. Owns: see the frontmatter.

Third spec of the Codex series (`docs/CODEX-ROADMAP.md`, row 3), with the plain-chat half of row 5 folded in (P1). Facts:
`docs/CODEX-FACTS.md`, sections "The app-server protocol", "Instructions, skills, modes", "Probe results, live mode", "Probe results,
session mode (Go, 2026-11-13)" and "Manual check, Codex accounts in the app".

## Goal

waldo can start a Codex session on a profile of a Codex account in any space, and a plain chat on a Codex account, and work in them like
in a Claude session: stream answers, see commands and file changes, answer approval and question cards, Stop, send while Codex works,
switch model, effort and mode, reopen after a restart with the conversation shown, and use the Terminal tab.

Out of scope, by name: pictures inline (spec 5; a picture shows as one notice line, P1), MCP servers, instructions and skills handed to
Codex, the `/` menu for Codex (spec 4), the usage meter and the right panel's Overview for Codex (spec 6), the archive of a Codex home and
Resume from the archive (spec 7), session links and nested sessions for Codex (spec 8, P20), handover (decision 639), compaction controls.

## Verified against the code (2026-11-14, commit cfe7a4b)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `accountFor` refuses a Codex account with `CODEX_SESSIONS_NOT_YET`; `accountForChat` with `CODEX_CHATS_NOT_YET`; both texts in `src/shared/provider.ts:15-16` | `src/main/sessions/manager.ts:1140-1156` | 68a removes both refusals and routes a Codex account to the Codex runner (B1) |
| `accountFor` is called by `start` (:331), the `/` command-list run (:676), handover (:872) and `launch` (:1202) | `src/main/sessions/manager.ts` | Lifting the refusal must not let the command run, the handover or `launch` (all Claude) reach a Codex account: B9 guards each |
| `launch` builds the Claude SDK `Options` inline and is the only process start; the session id is the Claude session id (`sessionId`/`resume: summary.id`) | `src/main/sessions/manager.ts:1186-1275`, `:1236-1258`; `src/main/db/migrations/001_initial.ts:11` | A Codex session keeps a Claunes UUID as its id and stores Codex's thread id in a new column (B6) |
| `LiveSession.run` is an `SdkQueryHandle`; `publish`, `append`, `apply`, `notice`, `onTurnResult`, `beginTurn` and the broker hooks are private methods of `SessionManager` | `src/main/sessions/manager.ts:156-203`, `:1404-1499`, `:1725-1765` | P7: a Codex runner beside the Claude path gets a narrow `CodexHost` built by the manager (B2); `LiveSession` gains `codex: CodexRunner \| null` |
| `send` queues a message mid-turn into the SDK prompt stream; the state table keeps `working` on `send` | `src/main/sessions/manager.ts:456-495`; `src/shared/sessionState.ts:25-26` | P5: Codex steers instead (B4); the state machine is reused unchanged |
| `stop` denies pending requests, interrupts the run, applies `interrupt`, publishes | `src/main/sessions/manager.ts:506-523` | Codex Stop does the same with `turn/interrupt` (B4.4) |
| The state machine is pure: `send`, `permission_requested`, `permission_answered`, `turn_finished`, `turn_failed`, `process_exited`, `interrupt`, `app_quit`, `mark_done` | `src/shared/sessionState.ts:4-36` | Reused as is |
| Permission request path: broker builds `PermissionRequest`, `onPermissionRequested` appends and publishes; `MessageList` shows `QuestionCard` for `toolName === 'AskUserQuestion'`, `PlanCard` for `ExitPlanMode`, else `PermissionCard` | `src/main/sessions/permissions.ts:55-83`; `src/main/sessions/manager.ts:1669-1720`; `src/renderer/src/chat/MessageList.tsx:60-65` | Codex questions reuse `AskUserQuestion` and `QuestionCard` (B5.3); approvals get their own `CodexPermissionCard` (68c) |
| `QuestionCard` reads `input.questions[{question, header, multiSelect, options[{label, description}]}]` and answers `answer{updatedInput: {...input, answers: {[question text]: string}}}` | `src/renderer/src/chat/answers.ts:8-76` | B5.3 shapes Codex questions into that input and maps the answers back by question text |
| `PermissionCard` buttons: Allow once, Allow for this session (only with `hasSuggestions`), Deny with a note box | `src/renderer/src/chat/PermissionCard.tsx:58-80` | P3, P18: a separate Codex card |
| Mode labels and hints for Claude | `src/renderer/src/chat/pickers/modes.ts:10-32` | P17: Codex labels in `codex/codexModes.ts` |
| `SessionSummary` has `model`, `permissionMode`, `usageLimit?`, no provider and no thread id; `contracts.ts` is add-only | `src/shared/contracts.ts:182-213` | B6 adds optional fields |
| `Profile.defaultModel`, `defaultPermissionMode`; `resetForCodex` forces `null`/`'default'` | `src/shared/contracts.ts:126-127`; `src/main/profiles/store.ts:289-301` | P12: 68b adds `defaultCodexMode`, `defaultEffort` and keeps a Codex model |
| Migrations: `ALL_MIGRATIONS` ends at `migration010`; each runs in a transaction | `src/main/db/migrations/index.ts:14-26`; `src/main/db/migrate.ts:14` | 68a adds `011_codex_session.ts` |
| `turn_result` carries `costUsd`; the window hides a cost `<= 0` | `src/shared/contracts.ts:344`; `src/renderer/src/chat/format.ts:10-13` | Codex turns report `costUsd: 0` |
| The title service runs `claude` on the session's account after the first turn, unguarded by provider | `src/main/overview/titles.ts:155-171`; wired `src/main/sessions/singleton.ts:114` | B9.1 skips Codex sessions (decision 637: no extra model call) |
| The Terminal tab builds the shell env with `buildShellEnv({ configDir: account.configDir, ... })` = `buildSessionEnv` + `CLAUDE_CONFIG_DIR` | `src/main/terminal/service.ts:150-153`; `src/main/terminal/shellEnv.ts:61-64` | P9: a Codex branch (B9.2) |
| `linkSubject(id)` loads any Claunes session for a reader | `src/main/sessions/manager.ts:1523-1530`; used by `src/main/sessionLinks/service.ts` | P20: refuse Codex subjects (B9.4) |
| Panel calls `panelContext`/`panelConnectors`/`panelReconnect`/`panelTasks`/`panelStopTask` go to `live.run` | `src/main/sessions/manager.ts:1577-1627` | P10: refuse for Codex (B9.5) |
| `openCodexConnection({ account, binary, baseEnv, loginShellPath?, env?, start? })` returns `{ transport, stop }` with cwd `paths.codexCwd(env)`; peer `createRpcPeer(transport, { defaultTimeoutMs })`, one `onRequest` handler; `codexHandshake(peer, { version, experimentalApi })` | `src/main/codex/connection.ts:10-46`; `src/main/codex/rpc.ts:39-61`, `:178-188` | The runner uses exactly these; the project folder goes into `thread/start.cwd` |
| `connectCodex` is built in `index.ts` (fake with `CLAUNES_FAKE_CODEX=1`) and only handed to `createCodexAuth` | `src/main/index.ts:146-157` | 68a hands it to the session manager too |
| `devFakeCodex` answers only handshake, account and login methods; `tests/fakes/fakeCodex.ts` scripts any method via `on()`, `notify()`, `ask()` | `src/main/codex/devFakeCodex.ts:31-57`; `tests/fakes/fakeCodex.ts:16-47` | 68a adds thread/turn scripts to both (B10) |
| `buildUserMessage(..., { inlineOnly })` builds Claude content blocks; a chat takes inline files only | `src/main/sessions/attachments.ts:85-177` | 68b builds Codex `UserInput[]` separately (B7) |

## Verified about Codex (0.169.0)

From `codex app-server generate-ts --experimental` of the pinned binary on a scratch home (2026-11-14), and the live probes.

| Fact | Where | Used in |
|---|---|---|
| `thread/start` params include `cwd`, `model`, `approvalPolicy`, `sandbox`, `config`; result `{ thread, model, reasoningEffort, ... }` | `v2/ThreadStartParams.ts`; CODEX-FACTS | B3.2 |
| `turn/start { threadId, input, cwd?, approvalPolicy?, sandboxPolicy?, model?, effort?, collaborationMode? }`; overrides stick for later turns | `v2/TurnStartParams.ts`; probe S-10 | B3.3 |
| `CollaborationMode = { mode: 'plan' \| 'default', settings: { model: string, reasoning_effort, developer_instructions } }` (needs `experimentalApi`) | `v2/CollaborationMode.ts`, `v2/Settings.ts`; probe D-9, S-11 | B3.1 |
| `SandboxPolicy` `{ type: 'readOnly', networkAccess }` / `{ type: 'workspaceWrite', writableRoots, networkAccess, excludeTmpdirEnvVar, excludeSlashTmp }`; `AskForApproval` `'on-request' \| 'never' \| ...` | `v2/SandboxPolicy.ts`, `v2/AskForApproval.ts` | B3.1 |
| `turn/steer { threadId, input, expectedTurnId }` answers `{ turnId }` = the running turn; `turn/interrupt { threadId, turnId }` answers `{}`, the turn ends `interrupted` in ~0.1 s | `v2/TurnSteerParams.ts`; probe S-7, S-8 | B4 |
| `thread/resume { threadId, cwd?, approvalPolicy?, sandbox?, initialTurnsPage?: { limit, sortDirection } }` answers `{ thread, model, reasoningEffort, collaborationMode, initialTurnsPage: { data: Turn[] } \| null, ... }` | `v2/ThreadResumeParams.ts`, `v2/ThreadResumeResponse.ts`; probe S-9 | B8 |
| Command approval params `[availableDecisions, command, commandActions, cwd, itemId, kind, reason, threadId, turnId, ...]`; `CommandExecutionApprovalDecision` `accept \| acceptForSession \| decline \| cancel \| {acceptWithExecpolicyAmendment} \| {applyNetworkPolicyAmendment}`; `acceptForSession` was taken though not in `availableDecisions`, and covers the identical command only | `v2/CommandExecutionApprovalDecision.ts`; probe S-5 | B5.1 |
| File approval params `{ threadId, turnId, itemId, startedAtMs, reason?, grantRoot? }` carry no patch; the `fileChange` item `{ id, changes: [{ path, kind: {type: add\|delete\|update, move_path}, diff }], status }` and `item/fileChange/patchUpdated { itemId, changes }` do | `v2/FileChangeRequestApprovalParams.ts`, `v2/FileUpdateChange.ts`, `v2/ThreadItem.ts` | B5.2 |
| `item/tool/requestUserInput { questions: [{ id, header, question, isOther, isSecret, options: [{label, description}] \| null }], isBlocking }` answered `{ answers: { [id]: { answers: string[] } } }` | `v2/ToolRequestUserInput*.ts`; probe S-11 | B5.3 |
| `item/permissions/requestApproval` answered `{ permissions: GrantedPermissionProfile, scope: 'turn' \| 'session' }` (empty `permissions` grants nothing); `mcpServer/elicitation/request` answered `{ action: 'accept' \| 'decline' \| 'cancel', content, _meta }` | `v2/PermissionsRequestApprovalResponse.ts`, `v2/McpServerElicitationRequestResponse.ts` | B5.4 |
| `error { error: { message, codexErrorInfo }, willRetry, threadId, turnId }`; infos include `unauthorized`, `usageLimitExceeded`, `{ httpConnectionFailed: { httpStatusCode } }`, `{ responseStreamDisconnected: { httpStatusCode } }`, `{ activeTurnNotSteerable }` | `v2/ErrorNotification.ts`, `v2/CodexErrorInfo.ts`; probe S-15 (a missing login gives 401 retries then a failed turn) | B4.5 |
| Commands in `workspace-write` get no network and no approval for it (silent DNS failure); web search needs no approval | probe S-3, S-4, S-13 | P2 |
| Codex does not name a thread by itself | probe S-1, L-5 | B9.1 |
| `model/list` answers `{ data: [{ id, model, displayName, description, hidden, supportedReasoningEfforts: [{ reasoningEffort, description }], defaultReasoningEffort, inputModalities, isDefault }], nextCursor }`; Go lists 3 models | `v2/ModelListResponse.ts`, `v2/Model.ts`; probe L-4 | B7.1 |
| `UserInput` `{ type: 'text', text, text_elements }`, `{ type: 'localImage', path }`; no document input | `v2/UserInput.ts`; probe S-14 | B7.3 |

## Behaviour

### B1. Which runner a session gets (68a, `manager.ts`)

1. `accountFor` and `accountForChat` no longer throw for a Codex account. The constants `CODEX_SESSIONS_NOT_YET` and `CODEX_CHATS_NOT_YET`
   stay in `src/shared/provider.ts` (68c stops showing them).
2. `start`, `startChat` and every later call branch on `isCodexAccount(account)` once, at the top, and hand a Codex session to the Codex
   runner: `LiveSession.codex` is set, `LiveSession.run` stays `null` for its whole life. Every Claude-only method that reads `live.run`
   returns early for a Codex session (B9).
3. A Codex session's id is a new `randomUUID()` (or the resumed Claunes id); it is never Codex's thread id.
4. The app-server starts on the first message (roadmap rule), one per session (decision 631), through `deps.connectCodex(account)`,
   `createRpcPeer(transport, { defaultTimeoutMs: 30_000 })` and `codexHandshake(peer, { version: app version, experimentalApi: true })`.
5. A start error (spawn failure, handshake error) ends the turn as `turn_failed` with the notice
   `Codex could not start: <message, 300 characters>.` and the process is stopped.

### B2. The host (68a, `codex/host.ts`)

The manager builds one `CodexHost` per Codex session and passes it to `createCodexRunner(host, ...)`. The runner never touches
`LiveSession` or the repository directly.

```ts
export interface CodexHost {
  summary(): SessionSummary                      // the live summary (read; the runner changes it only through the calls below)
  append(event: ChatEvent): void                 // manager.append
  turnResult(event: Extract<ChatEvent, { type: 'turn_result' }>): void   // manager.onTurnResult
  apply(event: SessionEvent): void               // manager.apply, then publish
  notice(level: 'info' | 'warn' | 'error', text: string): void
  update(changes: Partial<Pick<SessionSummary, 'codexThreadId' | 'model' | 'effort' | 'codexMode' | 'usageLimit'>>): void // + publish
  requestPermission(request: Omit<PermissionRequest, 'id' | 'sessionId' | 'createdAt'>): Promise<PermissionAnswer> // the broker's card path
  authFailed(): void                             // deps.onAuthFailure(profileId, sessionId); decision 654: triggers the account check
}
```

### B3. Threads and turns (68a, `codex/runner.ts`, `codex/threadParams.ts`)

1. Modes (P4, P17), in `threadParams.ts` `paramsForMode(mode, model, effort)`:

   | `CodexMode` | `sandboxPolicy` | `approvalPolicy` | `collaborationMode.mode` |
   |---|---|---|---|
   | `workspace` ("Edit in folder") | `{ type: 'workspaceWrite', writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false }` | `on-request` | `default` |
   | `readOnly` ("Ask before every change") | `{ type: 'readOnly', networkAccess: false }` | `on-request` | `default` |
   | `plan` ("Plan") | `{ type: 'readOnly', networkAccess: false }` | `on-request` | `plan` |
   | chat (no mode, P13) | `{ type: 'readOnly', networkAccess: false }` | `never` | `default` |

   `networkAccess` is always `false` (P2). `danger-full-access`, `never` outside a chat, and every amendment decision never appear.
   `collaborationMode.settings` is `{ model, reasoning_effort: effort ?? null, developer_instructions: null }`; `model` is the session's
   model or, when that is `null`, the `model` the last `thread/start`/`thread/resume` answered.
2. The first message: `thread/start { cwd: projectPath, model?: summary.model, sandbox: 'workspace-write' | 'read-only', approvalPolicy }`
   (sandbox and policy from the table), then `host.update({ codexThreadId: result.thread.id, model: summary.model ?? null })` and the row
   is stored before the first turn starts.
3. Every message on an idle thread: `turn/start { threadId, input, ...paramsForMode(...), model?, effort? }` with the session's current mode,
   model and effort (they stick for later turns, probe S-10). `beginTurn` (user_message, `send`) happens in the manager before the call.
4. Notifications are matched on `threadId`; a notification of another thread is logged at `debug` and dropped.
5. The runner keeps `activeTurnId` from `turn/started` until `turn/completed`.

### B4. Mid-turn, Stop, failure (68a, `codex/runner.ts`)

1. P5: a message sent while `activeTurnId` is set goes to `turn/steer { threadId, input, expectedTurnId: activeTurnId }`. The manager
   appends the `user_message` as for any send; the status stays `working`.
2. If `turn/steer` fails (any `RpcError`, including `activeTurnNotSteerable`), the input is queued in the runner and the notice
   `Codex could not take this message into the running turn; it is sent when the turn ends.` (`info`) appears. On `turn/completed` the
   queued inputs are sent, in order, as one `turn/start` (their texts joined with a blank line, attachments concatenated).
3. A message sent while a card waits behaves as for Claude (`manager.send`: questions are skipped, a pending approval throws
   `PERMISSION_FIRST`).
4. Stop (`manager.stop`): `turn/interrupt { threadId, turnId: activeTurnId }` (20 s timeout), pending Codex requests are answered `cancel`,
   then the manager applies `interrupt` as for Claude. A `turn/completed` with `status: 'interrupted'` afterwards appends nothing.
5. `error` notifications:
   - `willRetry: true` and an info that is not a 401 (below): logged at `info`, nothing shown.
   - `codexErrorInfo` `unauthorized`, or `httpStatusCode` 401 in `httpConnectionFailed`, `responseStreamConnectionFailed` or
     `responseStreamDisconnected` (P21): the first one interrupts the turn (`turn/interrupt`), appends the notice
     `The Codex login of <account label> is no longer valid. Log in again on the account's screen.` (`error`), calls `host.authFailed()`,
     and the turn ends as `turn_failed`.
   - `usageLimitExceeded` or `rateLimitExceeded` (P21): `host.update({ usageLimit: usageLimitFrom({ resetsAt, rateLimitType: 'codex' }, now) })`
     where `resetsAt` is the `primary.resetsAt` of the last `account/rateLimits/updated` (or none); the notice is `usageNoticeText` as for
     Claude; the session enters Needs me through `usageLimit` (decision 639).
   - any other with `willRetry: false`: the notice `Codex: <message, 300 characters>` (`error`).
6. `turn/completed`: `status` `completed` → `turnResult({ success: true, numTurns: 1, costUsd: 0, durationMs: turn.durationMs ?? 0, errors: [] })`;
   `failed` → `success: false, errors: [turn.error?.message ?? 'Codex ended the turn with an error.']`; `interrupted` → see B4.4.
   A successful turn clears `usageLimit` (decision 90).
7. The process ends while a turn runs (`peer.closed` resolves): pending requests are cancelled, `apply('process_exited')`, the notice
   `The Codex process ended before the turn finished.` (`error`). The next send starts a new process and resumes the thread (B8.1).
8. Done and quit: `markDone` and `quitAll` interrupt a running turn (3 s cap, as Claude) and call `connection.stop()` (slice 65: stdin
   close, 3 s, SIGTERM, 3 s, SIGKILL).

### B5. Server requests (68a, `codex/approvals.ts`)

One `peer.onRequest` handler per runner.

1. `item/commandExecution/requestApproval` → `host.requestPermission({ toolName: 'CodexCommand', input: { command, cwd, reason },
   hasSuggestions: false, blockedPath: null, decisionReason: reason ?? null })`. Answers (P3): `allow_once` → `{ decision: 'accept' }`,
   `allow_session` → `{ decision: 'acceptForSession' }`, `deny` → `{ decision: 'decline' }`, `stop` → `{ decision: 'cancel' }`.
2. `item/fileChange/requestApproval` → `toolName: 'CodexFileChange'`, `input: { reason, changes: [{ path, kind, diff }] }` where `changes`
   are the latest known for that `itemId` (from `item/started`/`item/fileChange/patchUpdated`; empty when none arrived), each `diff` cut to
   20,000 characters with `\n… (cut)` appended. Same four answers (`FileChangeApprovalDecision`).
3. `item/tool/requestUserInput` → `toolName: 'AskUserQuestion'`, `input: { questions: [{ question, header, multiSelect: false, options:
   options ?? [] }], codexQuestionIds: [ids in order] }`. An `answer{updatedInput}` maps `updatedInput.answers[question text]` back to
   `{ answers: { [id]: { answers: [text] } } }`; a `deny` (skipped, or a message sent instead) answers `{ answers: {} }`. A question with
   `isSecret: true` is not shown: the whole request is answered `{ answers: {} }` with the notice
   `Codex asked for a secret; Claunes does not pass secrets on.` (`warn`).
4. P15: `item/permissions/requestApproval` → `{ permissions: {}, scope: 'turn' }` and the notice
   `Codex asked for more access (<network and/or folders>); Claunes declines this in Codex sessions.` (`info`).
   `mcpServer/elicitation/request` → `{ action: 'decline', content: null, _meta: null }` and the notice
   `Codex asked for input for a connector; connectors come with a later update.` (`info`).
5. Any other server request (`item/tool/call`, `account/chatgptAuthTokens/refresh`, `attestation/generate`, ...): JSON-RPC error
   `-32601` `Claunes does not handle <method>.`, logged at `warn`.

### B6. Stored fields (68a, migration 011, contracts)

1. `011_codex_session.ts` (version 11, name `codex_session`): `ALTER TABLE sessions ADD COLUMN codex_thread_id TEXT`,
   `ADD COLUMN codex_mode TEXT`, `ADD COLUMN effort TEXT`, each PRAGMA-guarded as migration 010.
2. `repositories.ts` maps them to `SessionSummary.codexThreadId`, `codexMode`, `effort` (absent when NULL).
3. A Codex session starts with `codexMode = request.codexMode ?? profile.defaultCodexMode ?? 'workspace'` (chat: absent),
   `model = request.model ?? profile.defaultModel ?? null`, `effort = request.effort ?? profile.defaultEffort ?? null`.
   `permissionMode` is stored as `'default'` and never read for Codex.
4. `setModel(id, model)` and the new `setEffort(id, effort)` / `setCodexMode(id, mode)` only change the summary; the next `turn/start`
   carries them. Changing the model sets `effort` to `null` (the model's default). `setCodexMode` on a chat throws
   `A chat always runs read-only.`; `setPermissionMode` on a Codex session throws `Use the Codex mode for this session.`
5. `validate.ts`: `parseCodexMode` accepts `CODEX_MODES` only (`Unknown Codex mode.`); `parseEffort` accepts `null` or a string of
   1-20 characters `[a-z]` (`Unknown effort.`).

### B7. Models, attachments (68b, `codex/models.ts`, `codex/attachments.ts`)

1. P8: `codexModels(account)` returns the account's cached `ModelList`, or opens a short connection (`connectCodex`, handshake,
   `model/list {}` with 20 s timeout, stop) and caches the result per account until the app quits. Hidden models are left out. Each
   `ModelChoice` is `{ value: model.id, displayName, description, efforts: supportedReasoningEfforts.map(e => ({ value: e.reasoningEffort,
   description: e.description })), defaultEffort: defaultReasoningEffort }`, the `isDefault` model first; `source: 'sdk'`, `note: ''`.
   On failure: `{ models: [], source: 'fallback', note: 'Codex default (the model list could not be read)' }`, not cached.
2. `manager.chatModels(accountId)` and `modelsFor(profileId)` use `codexModels` for a Codex account. A running Codex session's
   `thread/start`/`thread/resume` does not refresh the list (no `model/list` in a session).
3. P11, `buildCodexInput(text, attachments, { chat })` returns `UserInput[]`: first `{ type: 'text', text: <message + inlined text files>,
   text_elements: [] }`, then one `{ type: 'localImage', path }` per image (`png`, `jpg`, `jpeg`, `gif`, `webp`). A text file (the same
   types and the same size limit as `buildUserMessage` inlines) is appended to the text as `\n\n--- <file name> ---\n<content>`. Any other
   file is appended as `\n\nAttached file: <absolute path>` in a session; in a chat it is refused with
   `A Codex chat takes images and text files only.` (the whole send fails before anything is sent).

### B8. Reopening and history (68b, `codex/history.ts`)

1. A Codex session rehydrated from the database with a `codexThreadId` gets its history when opened: one connection, handshake,
   `thread/resume { threadId, cwd, initialTurnsPage: { limit: 30, sortDirection: 'desc' } }`, and that process stays as the session's
   process (the next send uses it, no second start). P6.
2. The turns are reversed to oldest first and translated with `historyEvents(turns)`: `userMessage` → `user_message` (its text inputs
   joined; images as `[image]`), and every other item through the same `translateItem` as live (B3.4/B11), with `at` from the item's
   `completedAtMs` or `startedAtMs`. When `initialTurnsPage.nextCursor` is not null, a first notice
   `Older messages of this Codex session are not shown.` (`info`) comes before them.
3. A resume error leaves the chat empty with the notice `Codex could not load this session: <message, 300 characters>.` (`warn`); sending
   still tries `thread/resume` again first.
4. A session without `codexThreadId` (never sent) opens empty, as a Claude session that never started.

### B9. Guards: Claude-only features never run for a Codex session (68a)

1. Titles (`titles.ts` `onTurnFinished`): returns at once when the session's account is Codex (decision 637); the title stays the first
   message until a manual rename. `thread/name/updated` with a `threadName`, if Codex ever sends one, sets the title with `titleSource:
   'generated'` unless the user renamed it.
2. P9, Terminal (`service.ts`, `shellEnv.ts`): for a Codex account the shell env is `buildCodexEnv({ base, codexHome: account.configDir,
   loginShellPath })` plus `TERM`, with no `CLAUDE_CONFIG_DIR` and no `CLAUNES_CONFIG_DIR`; the Claude re-export in the shell init is not
   added. `assertCodexHome` runs first.
3. `/` menu (`manager.commands`): for a Codex session returns `{ commands: [], note: 'The / menu for Codex sessions comes with a later update.' }`
   and never starts a list-only process.
4. P20, links: `linkSubject` returns `undefined` for a Codex session and `sessionLinks/service.ts` answers a read or wait on one with
   `Links to Codex sessions come with a later update.`; a Codex session gets no link or nest tools.
5. P10, panel: `panelContext`, `panelConnectors`, `panelReconnect`, `panelTasks`, `panelStopTask` return empty results for a Codex session
   without touching any handle.
6. Handover: `handoverPreview` and `continueOnAccount` throw `Codex sessions cannot continue on another account.` (decision 639).
7. `startNested` from a Codex session is impossible (no nest tool); a Claude parent never gets a Codex child (roadmap).

### B10. Fakes (68a, 68b)

1. `tests/fakes/fakeCodexThreads.ts` `scriptThreads(fake: FakeCodex, script?: Partial<ThreadScript>)` scripts `thread/start` (thread id
   `thr-1`, model `fake-codex-model`), `thread/resume`, `turn/start` (emits `turn/started`, one `agentMessage` with deltas, `turn/completed`),
   `turn/steer`, `turn/interrupt`, `model/list` (two models, efforts `low`, `medium`, `high`), and helpers `approve(kind)`, `ask(questions)`,
   `fail(info)` that send the matching server request or `error` notification.
2. `devFakeCodex.ts` (with `CLAUNES_FAKE_CODEX=1`) answers the same methods: a turn replies `Fake Codex reply to: <first 60 characters>`;
   a message containing `approve-command` first asks a command approval for `echo fake`; `ask-question` asks one question with two options;
   `plan-please` streams a plan item. No network, no real Codex.

### B11. Translation (68a, `codex/translate.ts`, pure)

| Codex | ChatEvent |
|---|---|
| `item/agentMessage/delta` | `text_delta { messageId: itemId, blockIndex: 0, text: delta }` |
| `item/completed` `agentMessage` | `assistant_message { messageId: id, blocks: [{ type: 'text', text }], model: summary.model ?? '', at }` |
| `item/plan/delta`, `item/completed` `plan` | as `agentMessage` (text) |
| `item/reasoning/summaryTextDelta`, `item/completed` `reasoning` | `thinking_delta` / `assistant_message` with `[{ type: 'thinking', text: summary.join('\n') }]` (nothing when empty) |
| `item/started` `commandExecution` | `assistant_message` with `[{ type: 'tool_use', id, name: 'Bash', input: { command } }]` |
| `item/completed` `commandExecution` | `tool_result { toolUseId: id, content: aggregatedOutput cut to 20,000 characters, isError: status !== 'completed' \|\| (exitCode ?? 0) !== 0 }` |
| `item/started` `fileChange` | `tool_use` `name: 'CodexFileChange'`, `input: { changes: [{ path, kind }] }` |
| `item/completed` `fileChange` | `tool_result`, content `<kind> <path>` per line plus `(<status>)`, `isError: status === 'failed'` |
| `item/started`/`completed` `webSearch` | `tool_use` `name: 'WebSearch'`, `input: { query }`; `tool_result` content `query` |
| `item/started` `mcpToolCall` | `tool_use` `name: 'CodexMcpCall'`, `input: { server, tool }`; completed: `tool_result` `isError: status === 'failed'` |
| `item/completed` `imageGeneration` | `notice info` `Codex made a picture. Pictures are shown with a later update.` (P1) |
| `item/completed` `contextCompaction` | `notice info` `Codex compacted the conversation.` |
| `thread/name/updated` | B9.1 |
| `userMessage`, every other item type, `turn/plan/updated`, `turn/diff/updated`, `thread/tokenUsage/updated`, `account/rateLimits/updated` (stored for B4.5 only), `mcpServer/startupStatus/updated`, `turn/moderationMetadata`, `warning` | nothing appended (logged at `debug`) |

### B12. The window (68c)

1. New session dialog: `sessionOption` returns `disabled: false` for a Codex profile; `startableIds` keeps Codex profiles; the line
   `Codex sessions are not available yet.` is gone. New chat dialog: Codex accounts are selectable; `Codex chats are not available yet.`
   is gone; `preselectAccount` may return a Codex account.
2. P17, `codexModes.ts`: `CODEX_MODE_OPTIONS` = `workspace` `Edit in folder` / `Edits files in the project, asks for anything else. Commands have no network.`;
   `readOnly` `Ask before every change` / `Read only: asks before any change. Commands have no network.`; `plan` `Plan` /
   `Plans without changing anything; Codex may ask you questions.` `ModePicker` takes `options` and shows these for a Codex session
   (calls `setCodexMode`); a Codex chat shows no mode picker.
3. P19, `EffortPicker.tsx`: a compact menu labelled `Effort` next to `ModelPicker` for a Codex session or chat, listing the selected
   model's `efforts`, the `defaultEffort` entry suffixed ` (default)`; value `null` means the default. Hidden when the model has no
   `efforts`. Calls `setEffort`. After a model change it shows the new model's default.
4. P3, P16, P18, `CodexPermissionCard.tsx` for `toolName` `CodexCommand` / `CodexFileChange`: title `Codex wants to run a command` /
   `Codex wants to change files`; the command in a `pre` (or each file path with its kind, and `Show changes` disclosing the diff in a
   `pre`); Codex's reason below; buttons `Allow once`, `Allow this command for the session` (file changes: `Allow these files for the
   session`), `Deny`, `Stop`. No note box. A resolved card shows `Allowed once`, `Allowed for the session`, `Denied` or `Stopped`.
   `MessageList` picks it before `PermissionCard`.
5. P10, `OverviewTab.tsx` for a Codex session or chat: only the line `Context and connectors for Codex sessions come with a later update.`
   (muted); Files and Terminal tabs unchanged.
6. P12, profile form on a Codex account: `Default model` (Codex list of that account through `chatModels`), `Default effort`
   (`EffortPicker` style `default`) and `Default mode` (the three Codex modes) are shown; Export telemetry and Claude in Chrome stay hidden.

### B13. Profiles (68b)

1. `Profile` gains `defaultCodexMode?: CodexMode` and `defaultEffort?: string | null`; `migrateV1`/the stored shape keep them.
2. `resetForCodex` now resets `defaultModel` to `null`, `defaultEffort` to `null`, `defaultCodexMode` to `'workspace'` when a profile moves
   to a Codex account, and clears `defaultEffort`/`defaultCodexMode` when it moves back to Claude (decision 646 note unchanged).
3. `ipc/profiles.ts` parses both fields with `parseCodexMode`/`parseEffort` (B6.5).

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export const CODEX_MODES = ['workspace', 'readOnly', 'plan'] as const
export type CodexMode = (typeof CODEX_MODES)[number]
// SessionSummary
  codexThreadId?: string | null   // Codex sessions only: the thread id Codex made
  codexMode?: CodexMode | null    // Codex sessions only; absent for a chat and for Claude
  effort?: string | null          // Codex sessions and chats only; null = the model's default
// Profile
  defaultCodexMode?: CodexMode
  defaultEffort?: string | null
// ModelChoice
  efforts?: { value: string; description: string }[]
  defaultEffort?: string
// NewSessionRequest
  codexMode?: CodexMode
  effort?: string | null
// NewChatRequest
  effort?: string | null
// PermissionAnswer
  | { kind: 'stop' }              // Codex cards only: answer `cancel`, the turn ends
// ClaunesApi.sessions
  setEffort(id: SessionId, effort: string | null): Promise<void>
  setCodexMode(id: SessionId, mode: CodexMode): Promise<void>
```

```ts
// src/main/sessions/codex/runner.ts
export interface CodexRunnerDeps { host: CodexHost; account: Account; connect: (account: Account) => CodexConnection; version: string; now?: () => Date }
export interface CodexRunner {
  send(input: UserInput[]): Promise<void>      // start or resume the thread on demand, then turn/start or turn/steer (B3, B4)
  stop(): Promise<void>                        // B4.4
  openHistory(): Promise<ChatEvent[]>          // 68b, B8
  close(): Promise<void>                       // B4.8
}
export function createCodexRunner(deps: CodexRunnerDeps): CodexRunner
// src/main/sessions/codex/threadParams.ts
export function paramsForMode(mode: CodexMode | 'chat', model: string, effort: string | null): { sandboxPolicy: SandboxPolicy; approvalPolicy: 'on-request' | 'never'; collaborationMode: CollaborationMode }
// src/main/sessions/codex/translate.ts
export function translateNotification(method: string, params: unknown, ctx: { model: string | null; now: () => Date }): ChatEvent[]
export function translateItem(item: CodexItem, phase: 'started' | 'completed', ctx: { model: string | null; at: string }): ChatEvent[]
// src/main/sessions/codex/approvals.ts
export function codexDecision(answer: PermissionAnswer): 'accept' | 'acceptForSession' | 'decline' | 'cancel'
export function questionInput(params: ToolRequestUserInputParams): Record<string, unknown>
export function questionAnswers(input: Record<string, unknown>, answer: PermissionAnswer): { answers: Record<string, { answers: string[] }> }
// src/main/sessions/codex/models.ts, attachments.ts, history.ts (68b)
export function codexModelList(raw: ModelListResponse): ModelList
export async function buildCodexInput(text: string, attachments: SendAttachment[], options: { chat: boolean }): Promise<UserInput[]>
export function historyEvents(turns: Turn[], hasOlder: boolean, ctx: { model: string | null }): ChatEvent[]
```

The Codex wire types (`UserInput`, `SandboxPolicy`, `CollaborationMode`, `Turn`, `ToolRequestUserInputParams`, `ModelListResponse`,
`CodexItem`) are hand-written in `src/main/sessions/codex/translate.ts` as the narrow subset this slice reads, copied from the generated
types of 0.169.0 (P21); no generated file is committed.

## Decisions

Numbered decisions followed: 5, 13, 20, 21 (narrowed by P3), 22, 62, 63, 65, 76, 79, 80, 90, 95, 133, 136, 623-674 (629 and 641 corrected
by P2 and P13; 633 confirmed for Plan by probe S-11). P<n> is decision 674 + n (675-695).

| P | Choice | waldo's answer |
|---|---|---|
| P1 | Scope | Sessions plus plain text chat on a Codex account in this spec; pictures stay spec 5 and show as one notice line. |
| P2 | Network for commands | None: commands never reach the network (sandbox default); decision 629 is corrected to "no network for commands; web search works"; the mode hints say so. |
| P3 | Approval card buttons | Allow once (`accept`), "Allow this command for the session" (`acceptForSession`, worded to promise no more), Deny (`decline`), Stop (`cancel`). Never an amendment. |
| P4 | Plan mode | In this spec, with Codex's questions as a question card. |
| P5 | A message while Codex works | `turn/steer` into the running turn; on refusal queue it for the next turn with a notice. |
| P6 | History after a restart | Rebuilt from `thread/resume` turns through the pinned binary. |
| P7 | Code structure | A Codex runner beside the Claude path in `src/main/sessions/codex/`, a narrow host from `manager.ts`; Claude paths unchanged. |
| P8 | Model list before a session | A short `model/list` start per account, cached until the app quits. Effort is a second choice per model. |
| P9 | Terminal tab | A shell with `CODEX_HOME` of the account, no `CLAUDE_CONFIG_DIR`, credentials scrubbed. |
| P10 | Right panel | Files and Terminal work; the Overview shows one note until spec 6. |
| P11 | Attachments | Images as `localImage`, text files inline, other files as their path (refused in a chat). |
| P12 | Profile defaults | A Codex profile stores model, effort and Codex mode. |
| P13 | Codex chat | Read-only sandbox, approvals `never`, the shared chat folder; decision 641 corrected to "no edits; read-only commands in the chat folder only". |
| P14 | File-change card | The files and the patch (`Show changes`). |
| P15 | Extra access and connector asks | Declined automatically with a notice. |
| P16 | Parts | Three, in order: 68a main runner, 68b chat/models/history/attachments/profiles, 68c window. |
| P17 | Mode names | `Edit in folder`, `Ask before every change`, `Plan`, with the hints of B12.2. |
| P18 | Deny note | No note box on the Codex card. |
| P19 | Effort UI | A second small `Effort` menu next to the model menu. |
| P20 | Links | Links to and from Codex sessions are refused until spec 8, with a clear text. |
| P21 | Details proposed by the spec session | Accepted at release: every literal text of B1-B13; the 401 rule of B4.5 (interrupt on the first 401, do not wait for the retries); `usageLimitExceeded`/`rateLimitExceeded` as `usageLimit` with `rateLimitType: 'codex'`; tool names `Bash`, `CodexFileChange`, `WebSearch`, `CodexMcpCall`; the 20,000-character cuts; history limit 30 turns; `costUsd: 0`; hand-written wire types; secret questions not shown. |

## Tests (Red first)

68a:
- `tests/codexTranslate.test.ts`: `translateNotification('item/agentMessage/delta', { threadId, turnId, itemId: 'i1', delta: 'Hi' })` is `[text_delta i1 'Hi']`.
- `tests/codexTranslate.test.ts`: `translateItem({ type: 'commandExecution', id: 'c1', command: 'ls', status: 'completed', exitCode: 1, aggregatedOutput: 'x' }, 'completed')` is a `tool_result` with `isError: true`.
- `tests/codexTranslate.test.ts`: an `imageGeneration` item gives the notice `Codex made a picture. Pictures are shown with a later update.`; a `userMessage` item gives `[]`.
- `tests/codexTranslate.test.ts`: `paramsForMode('workspace', 'm', null).sandboxPolicy.networkAccess === false`; `paramsForMode('plan', 'm', 'low').collaborationMode` is `{ mode: 'plan', settings: { model: 'm', reasoning_effort: 'low', developer_instructions: null } }`; `paramsForMode('chat', 'm', null).approvalPolicy === 'never'`.
- `tests/codexApprovals.test.ts`: `codexDecision` maps `allow_once`, `allow_session`, `deny`, `stop` to `accept`, `acceptForSession`, `decline`, `cancel`.
- `tests/codexApprovals.test.ts`: `questionAnswers(questionInput({ questions: [{ id: 'q1', question: 'Which?', header: 'H', options: [{label:'A',description:''}], isOther: false, isSecret: false }] }), { kind: 'answer', updatedInput: { answers: { 'Which?': 'A' } } })` is `{ answers: { q1: { answers: ['A'] } } }`.
- `tests/codexRunner.test.ts` (fake Codex + `scriptThreads`): the first `send` calls `thread/start` with `cwd` = the project, then `turn/start`; `host.update` got `codexThreadId: 'thr-1'`.
- `tests/codexRunner.test.ts`: a `send` while a turn runs calls `turn/steer` with `expectedTurnId` of `turn/started`; when the fake refuses it, the input is sent as `turn/start` after `turn/completed` and the notice of B4.2 appears.
- `tests/codexRunner.test.ts`: a command approval from the fake becomes one `requestPermission` with `toolName: 'CodexCommand'`; answering `stop` sends `{ decision: 'cancel' }`.
- `tests/codexRunner.test.ts`: `item/permissions/requestApproval` is answered `{ permissions: {}, scope: 'turn' }` without a card and the B5.4 notice appears.
- `tests/codexRunner.test.ts`: an `error` with `{ responseStreamDisconnected: { httpStatusCode: 401 } }, willRetry: true` calls `turn/interrupt` and `host.authFailed()` once, and appends the B4.5 login notice.
- `tests/codexRunner.test.ts`: `stop()` sends `turn/interrupt { threadId: 'thr-1', turnId }`.
- `tests/codexSessionGuards.test.ts` (sessions harness, Codex account): `start` no longer throws; `commands(id, true)` returns the B9.3 note and the fake SDK got no run; `panelContext` touches no handle; `handoverPreview` throws `Codex sessions cannot continue on another account.`; `linkSubject` is `undefined`.
- `tests/codexSessionGuards.test.ts`: the title service's `onTurnFinished` for a Codex session starts no SDK run.
- `tests/codexSessionGuards.test.ts`: `buildShellEnv` for a Codex account has `CODEX_HOME` = its home and no `CLAUDE_CONFIG_DIR`.
- `tests/codexSessionGuards.test.ts`: migration 011 on a temp db adds `codex_thread_id`, `codex_mode`, `effort`; a summary with them round-trips through the repository.

68b:
- `tests/codexModels.test.ts`: `codexModelList` puts the `isDefault` model first, drops `hidden`, maps efforts and `defaultEffort`.
- `tests/codexModels.test.ts`: two `chatModels(codexAccountId)` calls open one connection; a failing `model/list` returns the fallback note and is not cached.
- `tests/codexAttachments.test.ts` (temp dir): a `.png` becomes `localImage`, a `.txt` is inlined with `--- name ---`, a `.pdf` becomes `Attached file: <path>` in a session and throws `A Codex chat takes images and text files only.` in a chat.
- `tests/codexHistory.test.ts`: `historyEvents` of two turns (user text, agent message, command) gives `user_message`, `assistant_message`, `tool_use`, `tool_result` oldest first; `hasOlder` adds the B8.2 notice first.
- `tests/codexChat.test.ts` (harness): `startChat` on a Codex account then `send` calls `thread/start` with `cwd` = the chat folder, `sandbox: 'read-only'`, `approvalPolicy: 'never'`; `setCodexMode` throws `A chat always runs read-only.`
- `tests/codexProfileDefaults.test.ts` (temp store): a profile created on a Codex account keeps `defaultModel`, `defaultEffort`, `defaultCodexMode`; moving it to a Claude account clears effort and Codex mode; a session started on it carries them.

68c:
- `tests/codexModesView.test.ts`: `CODEX_MODE_OPTIONS` has exactly the three labels and hints of B12.2.
- `tests/effortPicker.test.ts`: `effortOptions(choice)` marks the default with ` (default)` and is empty when `efforts` is absent.
- `tests/codexPermissionCard.test.ts`: `codexCardView(request)` for `CodexCommand` has the title `Codex wants to run a command` and buttons `Allow once`, `Allow this command for the session`, `Deny`, `Stop`; for `CodexFileChange` the session button reads `Allow these files for the session`.
- `tests/accountsProviderView.test.ts`: `sessionOption` returns `disabled: false` for a Codex profile.
- `tests/chatsModel.test.ts`: `dialogAccounts` has `disabled: false` for a Codex account; `preselectAccount` may return it.
- `tests/profilesProviderForm.test.ts`: `hiddenProfileFields('codex')` hides only `telemetryEnabled` and `chromeEnabled`.

**Mutation** (68a): in `approvals.ts` `codexDecision`, map `allow_session` to `'accept'`. The `codexApprovals.test.ts` mapping test must fail.

## Smoke

All on a test copy (`scripts/build-app-copy.sh --adhoc`, `scripts/smoke.sh` with a scratch `CLAUNES_HOME` on the launch command,
`CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 CLAUNES_FAKE_CODEX=1`, ports of the slot), `Test-*` profiles, the dev fake Codex. Restart with
`SMOKE_RESTART=<pid>`.

68a (through the bridge):
1. Create a Codex account `Test-Codex`, log in (fake), a profile `Test-Codex-Profile` on it, a space on a scratch folder.
2. `sessions:start` with a first message `hello`: the events show `Fake Codex reply to: hello`; the summary has `codexThreadId`.
3. Send `approve-command`: a `permission_request` with `toolName: 'CodexCommand'`; answer `allow_session`; the turn completes.
4. Send while a turn runs: one steer in the log. Stop during a turn: status `idle`.
5. Terminal for the session: `echo $CODEX_HOME` prints the account's Codex home; `echo $CLAUDE_CONFIG_DIR` prints an empty line.
6. The log has no `claude` start for the Codex session (title service, `/` menu).

68b:
1. `sessions:chatModels(<Test-Codex id>)` lists the fake's two models with efforts.
2. A Codex chat: `hello` answers; attaching a `.pdf` is refused with `A Codex chat takes images and text files only.`
3. Restart with `SMOKE_RESTART`, open the session of 68a: its earlier messages are shown.

68c (window, over DevTools):
1. New session lists `Test-Codex-Profile` enabled; start it; the header shows the model menu, `Effort` and the mode `Edit in folder`.
2. `approve-command` shows the Codex card with four buttons; `ask-question` shows the question card; `plan-please` in `Plan` streams a plan.
3. New chat lists `Test-Codex` enabled; the chat has no mode picker.
4. The Overview tab shows the B12.5 line; the profile form on the Codex account shows Default model, Default effort, Default mode.

### Manual steps for waldo

M1 after 68c lands, in a release: a real Codex session on the Go account in a scratch project: a reply streams; `create a.txt` in
`Edit in folder` writes without a card; in `Ask before every change` a write shows the Codex card; Stop works; a message while working
is taken in; Plan streams a plan; a chat answers; quit and reopen shows the history. Report what differs.

## Files

- 68a owns `src/main/sessions/codex/{runner,translate,approvals,threadParams,host}.ts`, `src/main/db/migrations/011_codex_session.ts`,
  the tests and `tests/fakes/fakeCodexThreads.ts`; edits the files in `edits.68a`, one concern each.
- 68b owns `src/main/sessions/codex/{models,history,attachments,chat}.ts` and its tests; edits `runner.ts` (history, models) and the
  files in `edits.68b`.
- 68c owns `src/renderer/src/chat/codex/**` and its tests; edits the files in `edits.68c`.
- Shared one-liners: `src/shared/contracts.ts` (add-only, Interfaces), `src/shared/ipc.ts`/`src/main/ipc/index.ts` if a channel list
  needs it, `docs/slices/STATUS.md`, `README.md` (one line under `## Codex`: `Codex sessions and chats run in Claunes; pictures, setup
  and usage follow.`), `docs/CODEX-FACTS.md` (68a: a line under the session-mode section that the runner follows these facts).

## Done when

Each part: Red, Green, the mutation (68a), smoke, `STATUS.md` row `review`, `claunes-reviewer` LAND, landed. After 68c: README line,
waldo's M1 on a release.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
