---
slice: 121
title: Messages between sessions
parts: 121a, 121b, 121c
depends: 62, 78, 83, 100
notWith:
owns.121a: src/main/sessionLinks/messages.ts, tests/sessionMessages.test.ts, tests/sessionMessagesManager.test.ts, tests/sessionMessagesServer.test.ts, tests/sessionMessagesHeader.test.ts
edits.121a: src/shared/nestedSessions.ts, src/main/sessionLinks/server.ts, src/main/sessionLinks/service.ts, src/main/sessionLinks/instance.ts, src/main/sessionLinks/view.ts, src/main/nested/notice.ts, src/main/sessions/manager.ts, src/main/sessions/devFakeSdk.ts, docs/slices/STATUS.md, README.md
owns.121b: tests/sessionMessagesCodex.test.ts, tests/sessionMessagesCopilot.test.ts
edits.121b: src/main/sessions/codex/linkTools.ts, src/main/sessions/copilot/translate.ts, src/main/sessions/manager.ts, src/main/codex/devFakeCodex.ts, src/main/copilot/devFakeCopilot.ts, docs/slices/STATUS.md
owns.121c: tests/sessionMessagesCards.test.ts, tests/sessionMessagesView.test.ts
edits.121c: src/renderer/src/nested/NestedMessage.tsx, src/renderer/src/nested/nested.css, src/renderer/src/chat/PermissionCard.tsx, src/renderer/src/chat/codex/codexCardView.ts, src/renderer/src/chat/copilot/copilotCardView.ts, src/renderer/src/accounts/NestedSessionsCard.tsx, tests/nestedSessionsCard.test.ts, docs/slices/STATUS.md, README.md
---

# Slice 121: Messages between sessions

Released by waldo 2026-11-27 (decisions 1381-1398). Depends on: 62 (nested sessions), 78 (Codex links), 83 (Copilot links), 100 (start without asking); all done. Decisions: 34, 90,
366-371, 581-604, 640, 818-827, 1162-1171 stand, except that P1 revises 369 ("read only") and 582 ("everything else between sessions stays
read-only"), P5 extends 368 and 589 (a new way to get a read grant), and P14 renames the switch of 1163 and 1169. Owns: see the frontmatter.
Three parts in order: 121a main and the Claude tools, 121b the same tools for Codex and Copilot senders, 121c the renderer.

## Goal

Today a session can read another session and start a nested one, but it cannot say anything to a session that already runs: on 2026-11-27
a parent wrote "I cannot send her anything, paste this text there" (session b93d0e5d). Afterwards every project session (Claude, Codex,
Copilot, nested ones included) has two more tools: `list_sessions` finds the open sessions on this Mac, and `send_to_session` sends a
message into one of them. The message arrives like a typed message, marked with its sender; waldo approves it on a card unless the account
switch or a session grant covers it; the sender is told when the turn it started ends.

Out of scope, by name: answering another session's question or permission card (a waiting receiver queues the message, P3); plain chats
as senders or receivers (P7, P9); scheduled runs as senders (P7); sending to a Done session (P8); keeping queued messages across a restart
(P10); attachments in a message; the Agents panel (slice 97, 105) showing sends; any change to `read_session`, `wait_for_session` or
`start_session` behaviour.

## Verified against the code (2026-11-27, 1cb6cf9)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The Claude link server is built per launch with the reader id fixed; tools are added by flag (`nest`, schedule flags) | `src/main/sessionLinks/server.ts:57-106` | A new flag `message` adds the two tools the same way |
| `LinkService.start` only forwards to `deps.startNested`; the manager does the checks, the card and the start | `src/main/sessionLinks/service.ts:83-87`, `instance.ts:53` | `send` and `list` forward the same way to `manager.sendToSession` and `manager.listSessions` |
| A typed message is accepted from `idle`, `error`, `interrupted`, `done` and `working`; in `working` it joins the running turn | `src/shared/sessionState.ts:30` (`send: { idle, error, interrupted, done, working }`), `manager.ts:684` | "Like typing" (P2) needs no SDK fact beyond what `send` already relies on; Done is refused by this slice before the transition (P8) |
| A typed message while `waiting` declines open questions (slice 59) and throws `PERMISSION_FIRST` on a permission | `manager.ts:677-705` | A session message never takes that path: a `waiting` receiver queues (P3) |
| `sendNotice` starts a turn in an idle session for Claude, Codex and Copilot without the slash-command check or attachments | `manager.ts:1742-1773` | `deliverMessage` (B6) is the same three branches, allowed from more statuses |
| `beginTurn` sets `live.notifyParent = true` for any message whose `from.direction` is `parent` | `manager.ts:2232` | A session message or notice with that direction would arm the task notice by accident: B6 and B9 save and restore the flag around `beginTurn` |
| The end of a turn is seen in `publish`, where `notifyParent` fires `deliverToParent` once the status is not busy | `manager.ts:3014-3018`; `isBusy` = working or waiting, `manager.ts:346` | The sender notice (B8) and the queue flush (B7) hook in at the same place |
| `deliverToParent` follows continuations (at most 20 steps), then queues, sends or logs by the parent's status | `manager.ts:1714-1740` | `deliverToSender` (B8) is the same rule (decision 588) with another text |
| `statusForNesting` reads a stopped idle session as `interrupted` | `manager.ts:1704-1706`, `docs/SDK-FACTS.md:647` | "Stopped" in B5, B7 means that value |
| The start card is `broker.ask(parentId, toolName, input, { signal, decisionReason, offersSession })`; a skipped card appends `permission_request` with `autoAllowed` plus `permission_resolved`; the raw answer is read from `codexAnswers` for `NEST_TOOL` and hosted sessions | `manager.ts:1633-1669`, `:759` | The send card reuses all three; `:759` must also keep the raw answer for the Claude send tool |
| The account switch is `Account.nestWithoutAsking` | `src/shared/contracts.ts:55`, `manager.ts:1636` | P4, P14: the same field covers sends on the same account; no new field |
| The header is one regex with the words `parent` and `nested`; `NestedFrom.direction` is `'parent' \| 'child'` | `src/shared/nestedSessions.ts:7-33` | A third direction `peer` with the header word `session` (P13) |
| `read_session` prints `From parent session` or `From nested session` from `event.from.direction` | `src/main/sessionLinks/view.ts:71-76` | One more word for `peer` (B11) |
| `splitNotice` recognises only `From nested session ... The task you gave it` | `src/main/nested/notice.ts:45-48` | The message notice gets its own renderer and splitter (B8) |
| `linkSubject(id)` gives summary, account label, pending requests and provider for a session of any engine, without starting a process | `manager.ts:2262-2280` | `list_sessions` and the "Queued" text use it |
| `statusLine` and `waitingOn` render the status and what a session waits on, masked | `view.ts:118-142` | Reused by B5 and B10; `statusLine` becomes exported |
| Recency of a session is `activityOf`: `endedAt` when newer than `startedAt`, else `startedAt` | `src/main/spaces/buildSpaces.ts:37-39` | The sort key of `list_sessions` (P11); the function is copied into `messages.ts`, `buildSpaces.ts` is not edited |
| Allowed tools and the `canUseTool` pass for link tools are built in one place per launch | `manager.ts:1919`, `:1938`, `:1955` | The two tool names join both, under the `message` flag |
| Codex and Copilot get the link tools from `linkToolSpecs` and `answerToolCall`; the manager answers through `codexLinks(live).call` | `src/main/sessions/codex/linkTools.ts:9-124`, `copilot/linkTools.ts:36-48`, `manager.ts:2674-2695` | 121b adds two specs, two cases and two `call` cases; Copilot follows with no edit to `copilot/linkTools.ts` |
| A dynamic tool call from a real Codex or Copilot process was never seen live | `codex/linkTools.ts:7`, `copilot/linkTools.ts:7` | 121b is proven on the fakes only; the same open point as slices 78 and 83, listed under "Manual steps for waldo" |
| `redact()` masks known secret patterns | `src/main/archive/index/redact.ts`, used at `view.ts:74` | P12: applied to every message before the card and the delivery |
| The dev fake SDK calls link tools from trigger words (`read link`, `wait link`, `nest <title>\|<prompt>`) through `linkHandlersOf` | `src/main/sessions/devFakeSdk.ts:408-450` | Two more triggers (B12) for tests and the smoke |
| A moved parent hands its children over at one call site | `manager.ts:1497` (`reparentChildren`) | B7.4 moves queued messages there |

## Behaviour

### B1. Shared header (`src/shared/nestedSessions.ts`, 121a)

1. `NestedDirection` becomes `'parent' | 'child' | 'peer'`.
2. `nestedHeader`: `parent` gives `From parent session`, `child` gives `From nested session`, `peer` gives `From session`. Example:
   `[Claunes] From session "Spec 0010" claunes://session/016ffc91-c669-4945-bf57-c9bf355c1428`.
3. `HEADER` becomes `/^\[Claunes\] From (parent session|nested session|session) "(.*)" claunes:\/\/session\/([0-9a-f-]{36})$/`;
   `parseNestedHeader` maps the three words to the three directions. Existing headers parse as before.
4. New constants in the same file: `MESSAGE_MAX = 20_000`, `MESSAGE_CARDLESS_MAX = 5`, `LIST_MAX = 50`.

### B2. Who gets the tools (`manager.ts` launch, 121a; `codexLinks`, 121b)

`message = links !== undefined && !chat && !scheduled`, where `scheduled = Boolean(summary.scheduleId)`. Nested sessions get it.
Claude: the names in `MESSAGE_TOOLS` join `allowedTools` (`manager.ts:1938`) and the `canUseTool` pass (`:1955`) when `message` is true,
and `serverFor(readerId, { ..., message })` is passed the flag. Codex and Copilot: `CodexLinks.message` is the same rule in `codexLinks(live)`.

### B3. The tools (`src/main/sessionLinks/server.ts`, 121a)

1. `export const MESSAGE_TOOLS = ['mcp__claunes-links__send_to_session', 'mcp__claunes-links__list_sessions'] as const`.
2. `send_to_session`, input `{ link: z.string(), message: z.string() }`, search hint `claunes send message to another session`, description:
   `Send a message into another Claunes session, given by its claunes://session/ link: a nested session you started, or one found with list_sessions. It arrives like a message typed there. The user may have to approve it first. You get a message when the turn it starts ends.`
3. `list_sessions`, input `{}`, annotation `readOnlyHint: true`, search hint `claunes list find open sessions`, description:
   `List the open Claunes sessions on this Mac: title, link, status, account, provider and folder. Use it to find a session to send to. It gives no access to read them.`
4. `linkInstructions`: when `opts.message` is true, this sentence is appended right after the schedule sentence and before the Chrome note:
   ` Use list_sessions to find open sessions and send_to_session to send one a message.`
5. `LinkHandlers` gains `send?(input, signal?)` and `list?()`, set only with `message: true`; `linkServer` opts gain `message?: boolean`.
6. `LinkService.send(readerId, input, signal)` returns `refuse('Messages between sessions are not available.')` when `deps.sendMessage` is
   absent, else `deps.sendMessage(readerId, input, signal)`. `LinkService.list(readerId)` the same with `deps.listSessions`.

### B4. `SessionManager.sendToSession(senderId, input, signal)` (121a): checks, in this order

Every refusal is `{ text, isError: true }`, never a throw. `link(id)` below is `sessionLinkOf(id)`.

| # | Check | Refusal text |
|---|---|---|
| 1 | The sender is unknown (`this.sessions.get(senderId) ?? this.rehydrate(senderId)` is undefined) | `Could not send the message: Unknown session <senderId>` |
| 2 | `parseSessionLink(input.link)` is null | `That is not a session link. A link looks like claunes://session/<id>.` |
| 3 | The receiver is resolved: start at the parsed id and follow `continuationOf` while it gives an id, at most 20 steps (P8). The resolved id is the sender | `That link is this session itself.` |
| 4 | No summary for the resolved id (`linkSubject` undefined), or its `origin` is not `claunes` | `That session no longer exists in Claunes.` |
| 5 | The receiver is a plain chat (`this.isChat(summary)`) | `That session is a plain chat. Messages go only to sessions in a folder.` |
| 6 | The receiver's status is `done` | `That session is marked done. Ask the user to reopen it.` |
| 7 | `input.message` is not a string, or its trimmed length is 0 or above `MESSAGE_MAX` | `Give a message of 1 to 20000 characters.` |

Then `masked = redact(input.message.trim())` (P12). Everything after this uses `masked`.

### B5. The card, the grants and the loop brake (`manager.ts`, `messages.ts`, 121a)

1. `crossAccount = receiver.accountId !== sender.accountId`.
2. Tool name of the card: Claude sender `mcp__claunes-links__send_to_session`, Codex sender `CodexSendToSession`, Copilot sender
   `CopilotSendToSession`. Card input: `{ link: link(receiverId), title: receiver.title, message: masked }`.
3. `decisionReason`: `Sends this message to "<title>" on <account label> (<Provider>), in <projectPath>. It runs on that subscription, and this session may read that session afterwards.`
   Account label and provider come from `linkSubject(receiverId)`; `<title>` is `redact`ed and one line.
4. The card is skipped (`by` is set) only when all three hold: not `crossAccount`; `sendGrants.has(pairKey)` (then `by = 'session'`) or the
   sender's account has `nestWithoutAsking === true` (then `by = 'account'`); and `brake.count(pairKey) < MESSAGE_CARDLESS_MAX`.
   `pairKey = \`${senderId}>${receiverId}\``. The session grant wins over the account switch, as in slice 100.
5. Skipped: append `permission_request` (with `autoAllowed: by`, `hasSuggestions: false`, `blockedPath: null`) and `permission_resolved`
   (`allow_once`) to the sender and publish, exactly as `startNested` does (`manager.ts:1639-1653`); then `brake.add(pairKey)`.
6. Shown: `broker.ask(senderId, toolName, cardInput, { signal, decisionReason, offersSession: !crossAccount })`. The raw answer is read as
   in `startNested`; `manager.ts:759` keeps it for the Claude send tool too. `allow_session` adds `pairKey` to `sendGrants` (only when not
   `crossAccount`). Any allow calls `brake.reset(pairKey)`. Not allowed: refuse `The user did not allow this message.`
7. `sendGrants` is a `Set<string>` on the manager, memory only, until Claunes quits. It is separate from `nestGrants` (P6).
8. The brake (`CardlessBrake` in `messages.ts`): `add(pairKey)` adds 1, `count(pairKey)` reads, `reset(pairKey)` sets 0, and
   `resetSession(id)` sets 0 for every pair that has `id` as sender or receiver. `beginTurn` calls `resetSession(live.summary.id)` when
   `from` is undefined (a message the user typed). So the sixth message in a row to one receiver, with no card allowed and nothing typed
   by the user in either session, shows the card again (P5).
9. After the card (shown or skipped) checks 3 to 6 of B4 run again on the receiver, since it may have changed while the card waited.
10. A new read grant: `links.grantRead(senderId, receiverId)` (P5). When it returns true and `crossAccount`, the sender gets the info
    notice slice 48 uses: `This session can now read "<title>" on <label> (<Provider>). What it reads goes to this session's subscription.`

### B6. Delivery (`manager.ts`, 121a)

1. `from = { direction, sessionId: senderId, title: sender.title }` with `direction` = `parent` when `receiver.parentSessionId === senderId`,
   `child` when `sender.parentSessionId === receiverId`, else `peer`. `text = \`${nestedHeader(from)}\n${masked}\``.
2. The receiver is loaded like a parent is (`this.sessions.get(id) ?? this.rehydrate(id)`); undefined refuses with check 4's text.
3. By `statusForNesting(receiver)`:

| Receiver | What happens | Tool result (not an error) |
|---|---|---|
| `waiting`, or `handingOver` | `receiver.pendingMessages.push({ senderId, text })` | `Queued for "<title>": it is waiting for the user (<what>). It is delivered when the user has answered. Tell the user.` |
| `working` | `deliverMessage` | `Sent to "<title>": <link>. It was working and got the message in its running turn. You get a message when that turn ends. You can read it with read_session.` |
| `idle`, `error`, `interrupted`, or `started === false` | `deliverMessage` | `Sent to "<title>": <link>. It was idle and started a turn. You get a message when that turn ends. You can read it with read_session.` |

   `<what>` is `this.broker.pending(receiverId).map(waitingOn).join(' | ')`; when that is empty (a handover) it is `a handover`.
4. `private async deliverMessage(receiver, senderId, text)`: the three branches of `sendNotice` (`manager.ts:1748-1768`) without the
   `stillIdle` checks: Codex `codexHistory`, `buildCodexInputWithNotes(text, [], { chat: false })`, `beginTurn`, `sendToCodex`; Copilot
   `copilotHistory`, `buildCopilotSend(receiver, text, [], false)`, `beginTurn`, `sendToCopilot`; Claude `await receiver.history`,
   `buildUserMessage(id, text, [])`, `ensureRun` when `receiver.launching || !receiver.run`, `beginTurn(receiver, text, built, from)`.
   For an unstarted Codex or Copilot receiver, `delete receiver.summary.started` first, as `send` does (`manager.ts:714`, `:720`).
5. Around `beginTurn`, in `deliverMessage` and in `sendNotice`: `const had = live.notifyParent`, then after `beginTurn`
   `live.notifyParent = had`. Only `startNested`'s first message arms the task notice.
6. After `beginTurn`: `receiver.notifySenders.add(senderId)`, unless `had` is true and the sender is the receiver's parent (the task
   notice of decision 584 already covers that turn; one notice, not two).
7. A throw inside `deliverMessage` refuses with `Could not send the message: <error message>`; nothing is queued.

### B7. The queue (`manager.ts`, 121a)

`LiveSession.pendingMessages: Array<{ senderId: SessionId; text: string }>`, memory only (P10). `private settleMessages(live)` is called
from `publish` right after the `notifyParent` block (`manager.ts:3018`) and does nothing when the list is empty.

1. Status `waiting`, or `handingOver`: keep.
2. Status `working` or `idle` (not stopped): take all entries in order and `deliverMessage` them one after the other (await each).
3. Status `done`, `interrupted` (stopped) or `error`: drop all entries; each sender gets an info notice in its own log:
   `Message to "<title>" not delivered: that session <word>.` with `<word>` = `is done`, `was stopped`, `failed` (P10, P15). A sender that is
   not in memory and cannot be rehydrated: one `log('warn', 'sessions', 'the sender of a session message is gone', ...)`.
4. Handover: where `reparentChildren(source.id, continuation.summary.id)` is called (`manager.ts:1497`), the entries of
   `source.pendingMessages` and the ids of `source.notifySenders` move to the continuation's live session, then `settleMessages` runs on it.
5. Nothing is written to the database; a quit loses the queue without a notice (decision 599 for notices, P10).

### B8. The sender's notice (`manager.ts`, `messages.ts`, 121a)

`LiveSession.notifySenders: Set<SessionId>`. In `publish`, next to the `notifyParent` block: when the set is not empty and
`!isBusy(live.summary.status)`, copy and clear it, then `deliverToSender(live, senderId)` for each id, in insertion order.

1. `deliverToSender` is `deliverToParent` with the sender id as the start of the continuation walk and this text:
   `renderMessageNotice(receiver.summary, direction, outcome, events)` =
   `${nestedHeader({ direction, sessionId: receiver.id, title: receiver.title })}\nThe turn after your message ${outcome}.\nLast reply:\n${lastReply(events)}`.
   `outcome` is `outcomeOf(...)` as today (`finished`, `was stopped`, `failed: ...`, `ran out of usage`, `was marked done`,
   `was continued as <link>`); `lastReply` is exported from `nested/notice.ts` (2,000 characters, masked, decision 592).
   `direction` is seen from the sender: `child` when the receiver is the sender's nested session, `parent` when the receiver is the sender's
   parent, else `peer`.
2. Delivery follows decision 588: sender `working`, `waiting` or `handingOver`: `pendingNotices.push(text)`; `idle` and started:
   `sendNotice`; anything else: the info notice
   `Session "<title>": the turn after your message <outcome>. Not sent to <Provider>: this session is <word>.`
   (`renderMessageNotSent`, `<word>` as `renderNotSent`: `done`, `stopped`, `failed`).
3. `noticeNotSent` (`manager.ts:1782`) tries `splitNotice` first, then `splitMessageNotice` (regex
   `/^\[Claunes\] From (?:parent session|nested session|session) "(.*)" claunes:\/\/session\/[0-9a-f-]{36}\nThe turn after your message (.*)\.\n/`).
4. A notice is a marked message (`from` set): it grants no link access (decision 590) and does not reset the brake (B5.8).

### B9. `SessionManager.listSessions(readerId)` (121a)

1. Rows: every summary of `repository.list()`, overridden by the live summary of the same id, with `origin === 'claunes'`,
   `status !== 'done'`, not a plain chat, and `id !== readerId`. All accounts, nested sessions and scheduled runs included (P9).
2. Sort: `activityOf` newest first, then `id` ascending. The first `LIST_MAX` rows are shown.
3. Text (pure, `renderSessionList` in `messages.ts`), first line `Open Claunes sessions (<total>). Listing them gives no access to read them.`,
   then one line per row:
   `- "<title>" <link> | <status> | <account label> (<Provider>) | <projectPath><relation>`
   `<title>` is `redact`ed and one line; `<status>` is `statusLine(summary, pending)` followed by ` (<waitingOn joined by ' | '>)` when the
   session has pending requests; `<relation>` is ` | nested under this session`, ` | parent of this session` or empty.
   When `total > LIST_MAX` a last line: `<total - LIST_MAX> more not shown.` With no rows the whole text is `No other open Claunes sessions.`
4. Account label, provider and pending come from `linkSubject(id)`; a row whose `linkSubject` is undefined is left out. Never an error result.
5. Listing adds no grant (P5).

### B10. `read_session` (`src/main/sessionLinks/view.ts`, 121a)

At `view.ts:73`: `direction` `parent` prints `From parent session "<title>": ...`, `child` prints `From nested session "<title>": ...`,
`peer` prints `From session "<title>": ...`. `statusLine` gets `export`.

### B11. Codex and Copilot senders (121b)

1. `codex/linkTools.ts`: `LINK_TOOL_NAMES` gains `'send_to_session'` and `'list_sessions'`; `linkToolSpecs(opts: { nest: boolean; message?: boolean })`
   pushes two specs when `message` is true, with the descriptions of B3 and schemas
   `{ type: 'object', properties: { link: { type: 'string' }, message: { type: 'string' } }, required: ['link', 'message'], additionalProperties: false }`
   and `{ type: 'object', properties: {}, additionalProperties: false }`; `linkInstruction(opts)` appends B3.4's sentence when `message`.
2. `LinkToolDeps` gains `send(link, message)` and `list()`; `answerToolCall` gains the two cases, with the argument refusal
   `send_to_session needs a link and a message as text.`; `answerLinkCall` answers `Claunes has no tool <tool>.` for either tool when
   `links.message` is false. `CodexLinks` gains `message: boolean`.
3. `manager.ts` `codexLinks(live)`: `message` per B2, and `call` cases `send_to_session` (`service.send`) and `list_sessions`
   (`service.list`). `SessionLinksPort.service` becomes `Pick<LinkService, 'read' | 'wait' | 'start' | 'send' | 'list'>`.
4. `copilot/translate.ts:59`: the tool-use input shown for `send_to_session` is `{ tool, link: <first 300 characters> }`, for
   `list_sessions` `{ tool }`.
5. Fakes: `devFakeCodex.ts` and `devFakeCopilot.ts` gain `call-send <link> <text to end of line>` and `call-list`, which call the tool and
   say the answer the way `call-read` does.

### B12. The dev fake SDK (`src/main/sessions/devFakeSdk.ts`, 121a)

Next to the `nest` trigger: `tell <link>|<message>` calls `handlers.send({ link, message })` and `list sessions` calls `handlers.list()`,
each as a tool use of the matching `MESSAGE_TOOLS` name plus its tool result, then the streamed text `Done with the message (fake).` or
`Done with the list (fake).`. Without the handlers: `This run cannot message sessions (fake).`

### B13. The renderer (121c)

1. `NestedMessage.tsx`: the label is `From parent session`, `From nested session` or, for `peer`, `From session`; the class list gets the
   direction as today (`peer` is a new class; `nested.css` gives `.nested-message.peer` the rules of `.nested-message.parent`).
2. `PermissionCard.tsx`: for `toolName === 'mcp__claunes-links__send_to_session'` the title reads
   `Claude wants to send a message to "<input.title>"`, the `permission-command` block shows `input.message`, and the resolved line's
   summary shows `"<input.title>"`. Buttons are unchanged: Allow once, Allow for this session only with `offersSession`, Deny.
3. `codexCardView.ts`: `CODEX_APPROVAL_TOOLS` gains `'CodexSendToSession'`; its view has title
   `Codex wants to send a message to "<title>"`, `prompt` = the message, `reason` = `decisionReason`, buttons Allow once,
   Allow for this session (only when `request.offersSession === true`; the function's `Pick` gains `offersSession`), Deny.
4. `copilotCardView.ts`: the same for `'CopilotSendToSession'` in `COPILOT_APPROVAL_TOOLS`, title
   `Copilot wants to send a message to "<title>"`.
5. `NestedSessionsCard.tsx`: the checkbox label becomes `Start and message sessions without asking`; the card heading stays
   `Nested sessions`; `NEST_SWITCH_HINT` becomes
   `Sessions on this account can start up to 5 nested sessions each, and send messages to other sessions on this account, without a card. Off, a card asks first, which stops a prompt injection from starting or steering sessions on this subscription. A message to another account always asks.`
   (the 5 stays `NESTED_MAX_OPEN`).

## Interfaces

```ts
// src/shared/nestedSessions.ts
export type NestedDirection = 'parent' | 'child' | 'peer'
export const MESSAGE_MAX = 20_000
export const MESSAGE_CARDLESS_MAX = 5
export const LIST_MAX = 50

// src/main/sessionLinks/messages.ts (new, pure)
export class CardlessBrake {
  add(pairKey: string): void
  count(pairKey: string): number
  reset(pairKey: string): void
  resetSession(sessionId: string): void // pairKey is `${senderId}>${receiverId}`
}
export function activityOf(s: Pick<SessionSummary, 'startedAt' | 'endedAt'>): string
export interface ListRow { subject: LinkSubject; relation: 'child' | 'parent' | null }
export function renderSessionList(rows: readonly ListRow[], total: number): string
export function renderMessageNotice(receiver: Pick<SessionSummary, 'id' | 'title'>, direction: NestedDirection, outcome: string, events: readonly ChatEvent[]): string
export function splitMessageNotice(text: string): { title: string; outcome: string } | null
export function renderMessageNotSent(title: string, outcome: string, status: SessionStatus, started: boolean, provider: 'Claude' | 'Codex' | 'Copilot'): string
export function renderNotDelivered(title: string, status: 'done' | 'interrupted' | 'error'): string

// src/main/sessionLinks/service.ts
interface LinkServiceDeps {
  sendMessage?(senderId: string, input: { link: string; message: string }, signal?: AbortSignal): Promise<LinkResult>
  listSessions?(readerId: string): Promise<LinkResult>
}
class LinkService {
  send(readerId: string, input: { link: string; message: string }, signal?: AbortSignal): Promise<LinkResult>
  list(readerId: string): Promise<LinkResult>
}

// src/main/sessions/manager.ts
interface SessionLinksPort {
  serverFor(readerId: string, opts?: { nest: boolean; message?: boolean; chrome?: ChromeNote; schedule?: ScheduleFlags; signIn?: SignInNote }): McpSdkServerConfigWithInstance
  /** True when the grant is new. */
  grantRead(readerId: string, targetId: string): boolean
}
class SessionManager {
  sendToSession(senderId: SessionId, input: { link: string; message: string }, signal?: AbortSignal): Promise<{ text: string; isError: boolean }>
  listSessions(readerId: SessionId): Promise<{ text: string; isError: boolean }>
}
```

`instance.ts`: `SessionLinksDeps.manager()` picks `sendToSession` and `listSessions` too and wires them as `sendMessage` and `listSessions`;
`grantRead` is `deps.grants.add(...)` plus `brainChanged`, returning the boolean. `src/shared/contracts.ts` is not edited.

## Decisions

Follows: 34, 90 (crossing accounts is the user's act), 368 (typed links grant reading), 370 (masking), 371 (linkable sessions), 581-604
(nested sessions), 588 (notice delivery by status), 590 (marked messages grant nothing), 592 (notice content), 599 (memory only),
640, 818-827 (Codex and Copilot links), 1162-1171 (start without asking).

| # | Choice | waldo's answer (2026-11-27) |
|---|---|---|
| P1 (1381) | Who may send to whom (revises 369, 582) | Any project session to any project session; a tool lets agents find the open sessions. |
| P2 (1382) | Receiver is working | At once, like typing: the message joins the running turn. |
| P3 (1383) | Receiver waits on a question or permission | The message waits; the tool tells the sender what the receiver waits on. No session answers another's question. |
| P4 (1384) | Approval | Like `start_session`: a card with Allow once, Allow for this session and Deny; the account switch and the session grant skip it, leaving a resolved line. |
| P5 (1385) | Accounts, reading and the loop brake | All accounts; a message to another account always shows the card (no switch, no session grant). An allowed send gives the sender a read grant on the receiver; finding gives none. After 5 messages without a card to one receiver the card returns; the count restarts when waldo types in either session or allows a card. |
| P6 (1386) | Reach of "Allow for this session" | One sender and one receiver, until Claunes quits; separate from the start grant. |
| P7 (1387) | Which sessions get the tools | Project sessions of all three providers, nested ones included; not plain chats, not scheduled runs. |
| P8 (1388) | Receiver not running | Done refuses; stopped and failed take the message like typing; a continued session forwards to its newest continuation. |
| P9 (1389) | Receivers and the list | Receivers are project sessions only (no chats). The list shows the open (not Done) sessions of every account, without chats. |
| P10 (1390) | A queued message that is never delivered | Memory only; receiver Done: the sender gets an info line; a quit loses it. |
| P11 (1391) | List order and size | Newest activity first, at most 50, then "N more not shown". |
| P12 (1392) | Message text | Masked with `redact()` always; 1 to 20,000 characters. |
| P13 (1393) | Marking | Three words: From parent session, From nested session, From session. |
| P14 (1394) | The account switch (revises 1163, 1169) | One switch, renamed "Start and message sessions without asking"; accounts that have it on cover messages from the update on. |
| P15 (1395) | Stop on a waiting receiver | The queued message is dropped; the sender gets the info line. A failed receiver the same. |
| P16 (1396) | End notice | Always: the end of the turn a message started or joined tells the sender, and wakes an idle sender. |
| P17 (1397) | Parts | Three in order: 121a main and Claude, 121b Codex and Copilot senders, 121c renderer. |
| P18 (1398) | Wording | The strings of B3 to B9 and B13 as drafted. |

## Tests (Red first)

121a, `tests/sessionMessagesHeader.test.ts`:
- T1: `nestedHeader` with direction `peer` gives `[Claunes] From session "A" claunes://session/<id>`; `parseNestedHeader` of it returns direction `peer`, and of the two old headers `parent` and `child`.

121a, `tests/sessionMessages.test.ts` (pure, `messages.ts`):
- T2: `CardlessBrake`: five `add('a>b')` give `count` 5; `reset('a>b')` gives 0; `resetSession('b')` zeroes `a>b` and `b>c` and leaves `c>d`.
- T3: `renderSessionList` with 3 rows (one waiting on a question, one `relation: 'child'`) gives the first line `Open Claunes sessions (3). Listing them gives no access to read them.` and the row format of B9.3; with `total` 52 and 50 rows the last line is `2 more not shown.`; with no rows `No other open Claunes sessions.`
- T4: `renderMessageNotice` gives the header, `The turn after your message finished.` and the last reply; `splitMessageNotice` of it returns title and outcome, and null for a `renderNotice` text.
- T5: `renderNotDelivered('T', 'interrupted')` is `Message to "T" not delivered: that session was stopped.`; `done` gives `is done`, `error` gives `failed`.

121a, `tests/sessionMessagesServer.test.ts`:
- T6: `linkServer(service, 'r', { nest: false, message: true })` has handlers `send` and `list`, and `linkInstructions({ nest: false, message: true })` ends with B3.4's sentence; with `message: false` neither handler exists and the sentence is absent.
- T7: `LinkService.send` without `deps.sendMessage` refuses `Messages between sessions are not available.`

121a, `tests/sessionMessagesManager.test.ts` (the harness of `tests/nestedManager.test.ts`: temp dir, fake SDK, accounts `a1` Test-Alpha and `b1` Test-Beta):
- T8: a folder session and a nested child have both `MESSAGE_TOOLS` in `allowedTools`; a chat and a session with `scheduleId` have none.
- T9: each row of B4 gives its text: a non-link, the own link, an unknown id, a chat, a Done session, an empty message and one of 20,001 characters.
- T10: sender and idle receiver on `a1`, switch off: one pending request on the sender with tool `mcp__claunes-links__send_to_session`, input `{ link, title, message }`, the B5.3 reason and `offersSession: true`; `allow_once` gives the `It was idle and started a turn` result, and the receiver's last `user_message` has `from.direction` `peer` and the header as its first line.
- T11: after T10 `grants.has(sender, receiver)` is true and `read_session` of the receiver works for the sender; `list_sessions` alone adds no grant.
- T12: deny gives `The user did not allow this message.` and the receiver has no new event.
- T13: receiver working: the result says `It was working and got the message in its running turn`, and the fake run's queue received the message while the status stayed `working`.
- T14: receiver waiting on an `AskUserQuestion`: the result starts `Queued for "` and names `Question:`; the receiver has no new `user_message` and its question is still pending; after the question is answered the message is delivered.
- T15: T14's queue, then Stop on the receiver: no delivery, and the sender's log has `Message to "<title>" not delivered: that session was stopped.`; with Done instead: `... that session is done.`
- T16: `allow_session` on the card: the next send to the same receiver shows no card and appends a request with `autoAllowed: 'session'`; a send to a second receiver shows the card.
- T17: account `a1` with `nestWithoutAsking: true`: five sends to one receiver show no card (`autoAllowed: 'account'`), the sixth shows the card; after a user `send` in the receiver the next one shows no card again.
- T18: receiver on `b1`: with the switch on and after an `allow_session` answer the card still shows, has `offersSession` false, and the sender gets the `This session can now read` notice once.
- T19: the receiver's turn ends: the idle sender gets a new turn whose `user_message` starts with the header and `The turn after your message finished.`; a working sender gets it after its own turn; a Done sender gets the `Not sent to Claude: this session is done.` info notice and no turn.
- T20: a parent sends to its child while the child's task turn still runs: the child's message has direction `parent`, and at the end the parent gets exactly one notice, the task notice.
- T21: a child sends to its parent; the parent's turn ends; the child's notice has direction `parent` and `child.notifyParent` is false afterwards, so the child's next turn end sends the parent nothing.
- T22: the message `token sk-ant-api03-AAAA...` reaches the card and the receiver masked as `redact` masks it.
- T23: the receiver was continued on another account: a send to the old link is delivered to the continuation.
- T24: `listSessions` leaves out the reader, Done sessions and chats, orders by `activityOf` newest first and marks a child `nested under this session`.

121b, `tests/sessionMessagesCodex.test.ts`: T25: `linkToolSpecs({ nest: false, message: true })` has the names `read_session`, `wait_for_session`, `send_to_session`, `list_sessions`; with `message: false` only the first two. T26: `answerToolCall` for `send_to_session` without a message answers `send_to_session needs a link and a message as text.` with `success: false`; with both it returns `deps.send`'s text. T27: a Codex folder session on the fake Codex given `call-send <link> hello`: the card on it is `CodexSendToSession` and, allowed, the Claude receiver gets the message with direction `peer`.
121b, `tests/sessionMessagesCopilot.test.ts`: T28: the same as T27 on the fake Copilot with `CopilotSendToSession`. T29: `call-list` on the fake Copilot returns the B9 text.

121c, `tests/sessionMessagesView.test.ts`: T30: `NestedMessageView` with direction `peer` renders `From session` and the class `peer`.
121c, `tests/sessionMessagesCards.test.ts`: T31: the pending Claude card of the send tool shows `Claude wants to send a message to "T"` and the message; with `offersSession` false there is no `Allow for this session` button. T32: `codexCardView` of `CodexSendToSession` has the title `Codex wants to send a message to "T"` and three buttons with `offersSession` true, two without; T33: the same for `copilotCardView`. T34 (`tests/nestedSessionsCard.test.ts`, edited): the label is `Start and message sessions without asking` and the hint is B13.5's text.

**Mutation `no-notifyParent-restore` (121a):** remove the restore of `live.notifyParent` in `sendNotice` (B6.5). T21 must fail. 121b:
**`message-flag-ignored`**: `answerLinkCall` answers the send tool with `links.message` false; a test in T25's file (a session without
the flag gets `Claunes has no tool send_to_session.`) must fail. 121c: **`session-button-always`**: `codexCardView` shows Allow for this
session without `offersSession`; T32 must fail.

## Smoke

Fake SDK only, scratch dirs, `Test-*` profiles. The launch line is the one of `scripts/smoke.sh` (it sets `CLAUNES_HOME`,
`--user-data-dir` and `CLAUNES_TEST_COPY=1`):

1. `scripts/smoke.sh` with a scratch home holding two `Test-*` profiles on one account; the window shows the yellow TEST COPY banner.
2. Start sessions `Test-A` and `Test-B` in a scratch folder. In `Test-A` type `list sessions`: the tool result lists `Test-B` with its link.
3. In `Test-A` type `tell <link of Test-B>|please say hello`: a card `Claude wants to send a message to "Test-B"` shows; Allow once.
   `Test-B` shows a block `From session Test-A` with the text, and runs a turn; when it ends `Test-A` gets a block `From session Test-B`
   starting `The turn after your message finished.`
4. Repeat 3 with Allow for this session, then once more: no card, a resolved line `Allowed for this session`.
5. 121c only: Settings, the account: the switch reads `Start and message sessions without asking`.
6. Stop the copy with the pid `smoke.sh` printed, never another one.

### Manual steps for waldo (M1, after 121c lands, not blocking)

On the installed app, his own accounts: (1) a Claude parent sends a follow-up to its nested session while it works; (2) a Claude session
sends to a session on another account and the card names that account; (3) a Codex and a Copilot session each call `list_sessions` and
`send_to_session` once: the first live proof that those engines call a Claunes tool at all (open since slices 78 and 83).

## Files

- 121a owns `src/main/sessionLinks/messages.ts` and the four test files of its frontmatter line; edits `src/shared/nestedSessions.ts` (B1),
  `sessionLinks/{server,service,instance,view}.ts` (B3, B9, B10), `nested/notice.ts` (export `lastReply`), `sessions/manager.ts` (B2, B4-B9),
  `sessions/devFakeSdk.ts` (B12), `docs/slices/STATUS.md`, `README.md` (one paragraph under the nested sessions text).
- 121b owns its two test files; edits `sessions/codex/linkTools.ts`, `sessions/copilot/translate.ts`, `sessions/manager.ts` (`codexLinks`,
  the port type), the two dev fakes, `docs/slices/STATUS.md`.
- 121c owns its two test files; edits the five renderer files of B13, `nested.css`, `tests/nestedSessionsCard.test.ts`,
  `docs/slices/STATUS.md`, `README.md` (the switch's new name).
- Existing tests that assert `NestedDirection` exhaustively or the old switch label are updated by the part that breaks them, in place.

## Done when

Per part: the README rules hold, `npm test`, `npm run typecheck` and `npm run build` pass, the named mutation fails its test, the smoke
ran on a test copy, the `STATUS.md` row is `done`, and `claunes-reviewer` returned LAND. The slice is done when 121c landed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
