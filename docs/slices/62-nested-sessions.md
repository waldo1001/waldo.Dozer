---
slice: 62
title: Nested sessions
parts: 62a, 62b
depends: 48
owns.62a: src/shared/nestedSessions.ts, src/main/nested/**, src/main/db/migrations/010_session_parent.ts, scripts/probe-nested-sessions.ts, tests/nested{Header,Notice,Manager,Server,Spaces,Replay}.test.ts
edits.62a: src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/sessions/devFakeSdk.ts, src/main/sessionLinks/server.ts, src/main/sessionLinks/instance.ts, src/main/sessionLinks/service.ts, src/main/sessionLinks/view.ts, src/main/db/migrations/index.ts, src/main/db/repositories.ts, src/main/spaces/buildSpaces.ts, src/main/archive/replay.ts, tests/argvSecrets.test.ts
owns.62b: src/renderer/src/nested/**, tests/nested{Tree,TreeView,Message}.test.ts
edits.62b: src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/chat/model.ts, src/renderer/src/chat/MessageList.tsx
---

# Slice 62: Nested sessions

`now`, released by waldo 2026-11-11. Depends on: 48 (session links, done). Decisions: 34, 62, 76, 80, 90, 102, 366-389 (367 amended, 368 extended, 369 kept); 581-604 (P1-P23 and the release row below). Owns: see the frontmatter.

## Goal

Ask a session "do this in a nested session", and it starts a real Claunes session for that task: on the same profile and in the same folder, shown indented under it in the sidebar. You approve each start with a card. You can open and chat in the child like any session. The parent may read and wait on its own children, and when the task it gave ends, the parent gets a message and reacts on its own when it is idle.

Out of scope: the parent sending further messages to a child, a child messaging its parent other than the one done notice, a child reading its parent, grandchildren, plain chats as parents, children on another profile, account or folder, worktrees, notices kept across an app restart, nesting in the tab strip.

## Verified against the code (2026-11-11, commit 08563ad)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Every launch gets one new `claunes-links` in-process server for its own reader id; `canUseTool` allows the link tools before the broker | `src/main/sessions/manager.ts:1015-1018`, `src/main/sessionLinks/server.ts:30-58` | `start_session` is a third tool on that server, allowed the same way, so the SDK never shows its own card |
| The reader id is fixed when the server is built, never taken from tool input | `server.ts:30` | The parent id of `start_session` comes from there |
| Server `timeout` is 660,000 ms and is the cap of one tool call | `server.ts:11`, `docs/SDK-FACTS.md` (decision 389) | A start card not answered in 11 minutes ends as `Cancelled` (B6) |
| The tool handler gets `extra.signal` | `server.ts:47` | Passed to the broker, so Stop on the parent cancels the card |
| `PermissionBroker.ask(sessionId, toolName, input, { signal, decisionReason })` works for any tool name and drives the parent to `waiting` | `src/main/sessions/permissions.ts:52-80`, `manager.ts:1419-1439` | The card comes from the handler, in every permission mode (P5) |
| The card shows `Allow for this session` only with suggestions; `decisionReason` shows as a note | `src/renderer/src/chat/PermissionCard.tsx:49`, `:61-65` | With `hasSuggestions` false the card has Allow once and Deny only; no renderer change for the card |
| `start(request)` builds the summary, `openLive` launches and calls `beginTurn` | `manager.ts:286-332`, `:386-417` | The child goes through the same path with an internal option |
| `request.accountId` is honoured without a resume | `manager.ts:297` | The child gets the parent's account explicitly |
| `beginTurn` appends `user_message` and calls `recordLinks(text)` | `manager.ts:1235-1253` | A nested message skips `recordLinks` (P10, decision 368) |
| The title generator runs only when `titleSource === 'first_message'` | `manager.ts:1204` | The child's title is the parent's with `titleSource: 'manual'` (P13) |
| `onTurnResult` moves the status after every turn; `stop` moves to `interrupted`; `markDone` to `done` | `manager.ts:1179-1205`, `:469-484`, `:486-495` | B12 hooks into `publish`, which every one of them calls |
| `publish` upserts and emits each summary change | `manager.ts:1500-1510` | One place to see that a child's parent-started turn ended |
| `isBusy` is `working` or `waiting` | `manager.ts:217` | Used for the notice rules |
| `send` refuses while `working` (`transition` throws) | `manager.ts:432` | Notices for a busy parent wait in a queue (B15) |
| A handover creates the continuation with `continuedFromId`, then copies grants | `manager.ts:870-904` | Parent handover: re-point children (B19); child handover: continuation keeps the parent (B20) |
| `LinkGrants.add` exists and is `INSERT OR IGNORE` | `src/main/sessionLinks/grants.ts:15-17` | The parent's read access to its child is one grant row (P9) |
| `linkSubject`, `read`, `wait` exist | `manager.ts:1273-1286`, `src/main/sessionLinks/service.ts` | Watching needs nothing new |
| `view.ts` renders a user message as `You: ...` | `src/main/sessionLinks/view.ts:65` | Nested messages render as `From ... session` (B23) |
| Migrations end at 009 | `src/main/db/migrations/index.ts` | This slice adds 010 |
| Session columns are listed in one place | `src/main/db/repositories.ts:34-39`, `:82`, `:94`, `:101`, `:120` | `parent_session_id` added there |
| `buildSpaces` puts non-Done Claunes sessions in `active`, the rest in `done` | `src/main/spaces/buildSpaces.ts:121-122` | A Done parent with an open child moves to `active` (P15) |
| A transcript's user text becomes `user_message` in `linesToEvents` | `src/main/archive/replay.ts:122`; used by `src/main/sessions/history.ts:86` | The rebuild sets `from` by parsing the fixed first line (P20) |
| Renderer user items come from `user_message` | `src/renderer/src/chat/model.ts:4`, `:140-141`; rendered at `MessageList.tsx:28`, `:129` | 62b marks items with `from` |
| Sidebar session rows of a space | `src/renderer/src/spaces/SpacesSection.tsx:107-111` | 62b replaces the flat map with the tree |
| `OpenSessionLinkContext` opens a session by id | `src/renderer/src/sessionLinks/openSessionLink.tsx:9` | The title in a nested block is a link |
| The fake SDK calls link handlers from prompt triggers | `src/main/sessions/devFakeSdk.ts:6`, `:395-412` | A `nest` trigger for the smoke |
| A chat is recognised by its folder | `manager.ts:972` `isChat` | Chats get no `start_session` (P7) |

## Behaviour

### The header (`src/shared/nestedSessions.ts`)

1. A nested message starts with exactly one fixed line, then `\n`, then the body:
   - parent prompt in the child: `[Claunes] From parent session "<parent title>" claunes://session/<parent id>`
   - notice in the parent: `[Claunes] From nested session "<child title>" claunes://session/<child id>`
   `parseNestedHeader(text)` matches the first line with `^\[Claunes\] From (parent|nested) session "(.*)" claunes://session/([0-9a-f-]{36})$` and returns `{ from, body }` (body = the text after the first `\n`, `''` when none), else `null`. `parent` gives `direction: 'parent'`, `nested` gives `direction: 'child'`.

### The tool (`src/main/sessionLinks/server.ts`)

2. `serverFor(readerId, { nest })`: with `nest: true` the server has a third tool `start_session` with shape `{ title: z.string(), prompt: z.string() }`, `searchHint: 'claunes nested session start child session'`, no `readOnlyHint`. `nest` is true only when the reader is not a chat (`isChat`) and has no `parentSessionId` (P3, P7). `NEST_TOOL = 'mcp__claunes-links__start_session'`; `allowedTools` gets it only then.
3. Description, exactly: `Start a nested Claunes session for a task: a real session on this profile, in this folder, shown under this one. The user approves it first. Returns its link at once; you get a message when that task ends.`
4. The server instruction becomes exactly: `A link like claunes://session/<id> in the user's message names another Claunes session. Use read_session to see it and wait_for_session to wait for it. Read-only. Use start_session when the user asks to do something in a nested session.` The same text for every launch, so the deferral of decision 387 stays.
5. `canUseTool` returns `allow` for `NEST_TOOL` before the broker, as for the link tools (B16 of slice 48).

### Starting a child (`SessionManager.startNested`)

6. In this order; each refusal is an `isError: true` result with exactly this text:
   | Check | Text |
   |---|---|
   | Reader is a chat or has a parent | `Nested sessions cannot start nested sessions.` |
   | `title.trim()` empty or longer than `NESTED_TITLE_MAX = 80` | `Give a title of 1 to 80 characters.` |
   | `prompt.trim()` empty | `Give the task as a non-empty prompt.` |
   | Open children (`parentSessionId === reader` and `status !== 'done'`, in memory and repository) at least `NESTED_MAX_OPEN = 5` | `This session already has 5 open nested sessions. Ask the user to mark one Done first.` |
   | The card (B7) is denied or cancelled (Stop, 660 s timeout) | `The user did not allow this nested session.` |
   | The open-children check again after the card | the cap text above |
   | `start` throws | `Could not start the nested session: <error message>` |
7. The card: `broker.ask(parentId, NEST_TOOL, { title, prompt }, { signal, decisionReason })` with `decisionReason` exactly `Starts a nested session on this profile, in this folder, in <permission mode> mode. It runs on this subscription.` (`<permission mode>` the parent's `permissionMode` value as is). Every permission mode gets the card (P5).
8. The child: `start` with `profileId`, `projectPath`, `accountId` and `model` of the parent, `permissionMode` the parent's current one (P6), and `firstMessage` = `nestedHeader({ direction: 'parent', sessionId: parent.id, title: parent.title }) + '\n' + prompt.trim()`. Internally: `title: title.trim()`, `titleSource: 'manual'`, `parentSessionId: parent.id`, the first `user_message` gets `from` and `recordLinks` is skipped.
9. Then `sessionLinks.grantChild(parent.id, child.id)` (a grant row, P9), and `live.notifyParent = true` on the child.
10. Success text, exactly: `Started nested session "<title>": claunes://session/<id>. You get a message when this task ends. Watch it with read_session or wait_for_session.` The call returns right after the child's first turn began (P11).

### The done notice (`src/main/nested/notice.ts`, `manager.ts`)

11. Only the turn the parent started notifies (P4). Turns you send in the child never do.
12. In `publish(live)`: when `live.notifyParent` and the child's status is not `working` or `waiting`, set `notifyParent = false` and call `deliverToParent`. This covers turn end, failure, Stop, Done and a handover.
13. `outcomeOf(child, continuationId)`, first match:
    | Child | Outcome |
    |---|---|
    | a continuation exists | `was continued as claunes://session/<id>` |
    | `done` | `was marked done` |
    | `usageLimit` set | `ran out of usage` |
    | `error` | `failed: <errors of the last failed turn_result joined with "; ", cut to 300 characters>`; with no errors just `failed` |
    | `interrupted` | `was stopped` |
    | `idle` | `finished` |
14. Notice text, exactly (P12, P22):
    ```
    [Claunes] From nested session "<child title>" claunes://session/<child id>
    The task you gave it <outcome>.
    Last reply:
    <last top-level assistant text of the child, redact() first, then cut to its last 2,000 characters>
    ```
    No reply: the line after `Last reply:` is `none`.
15. Delivery to the parent: the target is the parent, or its newest continuation (follow `continuedFromId` forward, at most 20 steps). Load it with `sessions.get ?? rehydrate`; gone: log `warn` only.
    | Parent status | What happens |
    |---|---|
    | `idle` and not handing over | Sent now as a new turn (B16) |
    | `working` or `waiting` | Appended to `live.pendingNotices` |
    | `done`, `error`, `interrupted`, `started === false` | One `info` notice, never sent to Claude: `Nested session "<child title>" <outcome>. Not sent to Claude: this session is <done | stopped | failed>.` (`interrupted` reads `stopped`, `error` reads `failed`, unstarted reads `done`) |
16. Sending a notice: the `send` path without attachments or slash-command check: `ensureRun`, then `beginTurn` with `from: { direction: 'child', sessionId, title }` and no `recordLinks`.
17. In `onTurnResult`, after `publish`: when the parent is now `idle` and `pendingNotices` is not empty, send the first one (B16); the others stay until that turn ends. When it is now `error` or `interrupted`, every pending notice becomes the `info` notice of B15. `stop` and `markDone` do the same after their transition.
18. Pending notices are memory only (P19): an app quit drops them; nothing is written.

### Handovers (P19)

19. A parent handed over: after `copyGrants`, `repository.reparent(oldId, newId)` (`UPDATE sessions SET parent_session_id = ? WHERE parent_session_id = ?`) and the same change on live summaries in memory, each published. Its `pendingNotices` become the B15 `info` notice in the old parent.
20. A child handed over: the continuation summary gets `parentSessionId` of the source. If the parent-started turn was still open, B12 fires with outcome `was continued as <link>`; the continuation does not notify (its turns are yours).

### Sidebar data (`buildSpaces.ts`, 62a)

21. A Done Claunes session that has at least one non-Done child in the same space is in `active`, not in `done`, and is not counted in `historyCount` (P15). When its last child is Done, it returns to `done`.

### History and `read_session` (62a)

22. `linesToEvents` (`replay.ts:122`): a user text that `parseNestedHeader` matches gets `from` on its `user_message`; `text` stays the whole text. Live events carry the same `text` and `from`.
23. `view.ts`: a `user_message` with `from` renders `[i] From parent session "<title>": <body>` or `[i] From nested session "<title>": <body>` instead of `You:`; redaction and cuts as for `You:`.

### The renderer (62b)

24. `nestRows(active)` in `src/renderer/src/nested/tree.ts`: top-level rows keep the order of `active`; a session whose `parentSessionId` is in `active` is placed right after its parent, children in start order (`startedAt` ascending, then `id`) (P16), with `depth: 1`. A child whose parent is not in `active` is a top-level row.
25. `SpacesSection.tsx` maps `nestRows(space.active)`. A `depth: 1` row has class `sp-session child` (16 px extra left padding in `nested.css`) and `<span className="sp-child-mark" aria-hidden>↳</span>` before the badge (P17). A row with `status === 'done'` (the parent of B21) gets class `done-parent` (opacity 0.6) and opens with `select({ kind: 'history', sessionId })`, as a Done row does.
26. `chat/model.ts`: the `user` item carries `from` when the event has it. `MessageList.tsx`: a `user` item with `from` renders `NestedMessage` instead of the plain user block: a header `From parent session` or `From nested session`, then the title as a link that calls `OpenSessionLinkContext` with `from.sessionId` (inert without a context), then the body (`parseNestedHeader(text)?.body ?? text`) in `UserText`. Class `nested-message` with a left border in the accent colour, so it never looks like your own message (P10).
27. Tabs are unchanged (P18).

## Interfaces

```ts
// src/shared/nestedSessions.ts
export const NESTED_MAX_OPEN = 5
export const NESTED_TITLE_MAX = 80
export type NestedDirection = 'parent' | 'child'   // 'parent': came from the parent (shown in the child); 'child': came from a nested session (shown in the parent)
export interface NestedFrom { direction: NestedDirection; sessionId: string; title: string }
export function nestedHeader(from: NestedFrom): string
export function parseNestedHeader(text: string): { from: NestedFrom; body: string } | null

// src/shared/contracts.ts (add-only)
// SessionSummary: parentSessionId?: SessionId | null   // slice 62: the session that started this one
// ChatEvent user_message: from?: NestedFrom              // slice 62: set on nested messages

// src/main/nested/notice.ts
export const NOTICE_REPLY_MAX = 2_000
export const NOTICE_ERRORS_MAX = 300
export function outcomeOf(child: SessionSummary, events: readonly ChatEvent[], continuationId: string | null): string
export function renderNotice(child: Pick<SessionSummary, 'id' | 'title'>, outcome: string, events: readonly ChatEvent[]): string
export function renderNotSent(childTitle: string, outcome: string, parentStatus: SessionStatus, started: boolean): string

// src/main/sessionLinks/server.ts
export const NEST_TOOL = 'mcp__claunes-links__start_session'
export function linkServer(service: LinkService, readerId: string, opts?: { nest: boolean }): McpSdkServerConfigWithInstance
// linkHandlersOf(...) gains: start?(input: unknown, signal?: AbortSignal): Promise<LinkResult>

// src/main/sessionLinks/service.ts: LinkServiceDeps gains
startNested?(parentId: string, input: { title: string; prompt: string }, signal?: AbortSignal): Promise<LinkResult>
// LinkService gains
start(readerId: string, input: { title: string; prompt: string }, signal?: AbortSignal): Promise<LinkResult>

// src/main/sessions/manager.ts
export interface SessionLinksPort {
  // existing members, plus:
  serverFor(readerId: string, opts?: { nest: boolean }): McpSdkServerConfigWithInstance
  grantChild(parentId: string, childId: string): void
}
// SessionManager, public:
startNested(parentId: SessionId, input: { title: string; prompt: string }, signal?: AbortSignal): Promise<{ text: string; isError: boolean }>
// LiveSession gains: notifyParent: boolean; pendingNotices: string[]

// src/main/db/repositories.ts: SessionRepository gains
reparent(fromParentId: string, toParentId: string): void

// src/renderer/src/nested/tree.ts
export function nestRows(active: readonly SessionSummary[]): Array<{ session: SessionSummary; depth: 0 | 1 }>
// src/renderer/src/nested/NestedMessage.tsx
export function NestedMessage(props: { from: NestedFrom; text: string }): React.JSX.Element
```

```sql
-- src/main/db/migrations/010_session_parent.ts, version 10, name 'session_parent'
ALTER TABLE sessions ADD COLUMN parent_session_id TEXT   -- only when the column is missing, as 008 does
```

## Step 1 of 62a: the fixture probe

`scripts/probe-nested-sessions.ts`, in the form of `scripts/probe-session-links.ts` (scratch `HOME` and `CLAUDE_CONFIG_DIR`, stub `security`, no login, no model call), with the real `linkServer` and a fake service. Results go to `docs/SDK-FACTS.md`:

- **A.** `linkServer(service, 'r', { nest: true })`: after one prompt `system/init.tools` lists `mcp__claunes-links__start_session` beside the two link tools, deferred as they are.
- **B.** `{ nest: false }`: it is not listed.
- **C.** `getContextUsage({ detail: 'summary' }).mcpInstructions` for `claunes-links`: record the token count of the new instruction.
- **D.** argv of the probe's child holds no `claunes-links` JSON (decision 80).

**A failing A, B or D stops the slice:** report to waldo, no workaround.

## Decisions

Already numbered and followed: 34 and 90 (crossing accounts stays your act: the child is on the parent's account), 62, 63, 69 (nothing written in a config dir), 76 (empty sessions; not used), 80 (no secret in argv), 102 (space order), 366-389. Amends 367: a child's done notice wakes an idle parent (P2). Extends 368: a parent may read the children it started (P9). Keeps 369: no other writing between sessions.

Asked of waldo on 2026-11-10 and 2026-11-11, numbered 581-603 in the order below at release:

- **P1** A child runs on the parent's profile and account. As recommended.
- **P2** The child's done notice starts a turn in an idle parent (amends 367); everything else between sessions stays read-only. From the discussion: "when the nested session is done, it should inform the parent it's done".
- **P3** At most 5 open (not Done) children per parent; a child cannot start children. waldo chose 5 over the recommended 3.
- **P4** Only the end of the turn the parent started notifies, whatever its outcome; turns you start in the child never do. As recommended.
- **P5** Each start shows a card in the parent (Allow once, Deny), in every permission mode. As recommended.
- **P6** The child starts in the parent's current permission mode. As recommended.
- **P7** Plain chats cannot be parents. As recommended.
- **P8** Notice for a busy parent waits and is sent when its turn ends; a Done, failed or stopped parent gets it in its log only, nothing is spent. As recommended.
- **P9** The parent gets a read grant on its child; the child gets none on the parent. As recommended.
- **P10** Nested messages (notice in the parent, prompt in the child) show as their own marked block and grant no link access. As recommended.
- **P11** `start_session` returns right after the child started, with its link. As recommended.
- **P12** The notice holds title, link, how the task ended and the last reply cut to 2,000 characters, masked. As recommended.
- **P13** The parent gives a required title of at most 80 characters; the child uses the parent's model. As recommended.
- **P14** Children run in the parent's folder. As recommended.
- **P15** A Done parent with an open child keeps a dimmed row in the open list, its children under it. waldo chose this over "child moves up".
- **P16** Children show in start order, oldest first. As recommended.
- **P17** Child rows: 16 px indent and a `↳`. As recommended.
- **P18** Tabs stay flat. As recommended.
- **P19** Handovers are followed (parent: children move to the continuation; child: the continuation stays a child); pending notices are memory only. As recommended.
- **P20** Nested messages start with a fixed `[Claunes] From ... session` line, so the rebuild after a restart and `read_session` still mark them. As recommended.
- **P21** `start_session` is deferred like the link tools, with one more sentence in the server instruction. As recommended.
- **P22** The strings of B3, B4, B6, B7, B10, B14 and B15 as drafted. As recommended.
- **P23** Two parts, 62a main then 62b renderer. As recommended.

Proposed by the spec session inside those answers, accepted with the release (decision 604): the refusal texts `Nested sessions cannot start nested sessions.`, `Give a title of 1 to 80 characters.`, `Give the task as a non-empty prompt.`, `Could not start the nested session: <message>`, the reply line `none`, the 300-character cut of errors, and that a card not answered within the 660 s tool timeout (decision 389) ends as denied.

## Tests (Red first)

62a, all temp dirs and the fake SDK:

- `tests/nestedHeader.test.ts`: `parseNestedHeader(nestedHeader(from) + '\nbody')` returns `from` and `body` for both directions; a title holding `"` round-trips.
- same file: a header that is not the first line, an uppercase id, `[claunes]`, and a header with no link return null.
- `tests/nestedNotice.test.ts`: each row of B13 gives its outcome, in order (a child `done` with a continuation reads `was continued as ...`).
- same file: `renderNotice` gives the B14 text; a reply of 5,000 characters keeps its last 2,000; `ghp_` plus 30 characters at character 4,000 is masked before the cut; no reply gives `none`.
- same file: `renderNotSent` for `done`, `interrupted`, `error` and `started: false` gives `done`, `stopped`, `failed`, `done`.
- `tests/nestedServer.test.ts`: `linkServer(service, 'p', { nest: true })` has a `start` handler that calls `service.start` with reader `p` even when input holds another id; with `{ nest: false }` and with no opts there is no `start` handler.
- `tests/nestedManager.test.ts` (fake SDK, temp `CLAUNES_HOME`): a launch of a folder session has `NEST_TOOL` in `allowedTools`; a chat's launch and a child's launch do not.
- same file: `startNested` puts one pending request on the parent with `toolName` `NEST_TOOL` and the B7 `decisionReason`; the parent is `waiting`; answering `allow_once` creates a child with the parent's profile, account, folder, model and permission mode, `parentSessionId` set, `title` as given, `titleSource: 'manual'`.
- same file: the child's first `user_message` has `from.direction === 'parent'` and its text starts with the header; a link in the prompt adds no grant for the child.
- same file: the parent has a grant on the child (`read_session` from the parent succeeds); the child has none on the parent.
- same file: answering `deny` gives the B6 deny text and no child; an aborted signal gives the same.
- same file: with 5 open children the sixth gives the cap text and no card; with one of them Done a new start shows the card.
- same file: each other row of B6 gives its exact text.
- same file: the child's first turn ends (fake `turn_result` success) while the parent is idle: the parent gets one `user_message` with `from.direction === 'child'` holding `The task you gave it finished.` and the child's reply, and the parent's status is `working`.
- same file: a second turn you send in the child ends: the parent gets nothing more.
- same file: parent `working` when the child ends: no new turn; after the parent's turn ends, the notice is sent; two notices: the second only after the first one's turn ends.
- same file: parent `working`, then stopped: the pending notice becomes the B15 `info` notice with `stopped`, no `user_message`.
- same file: parent Done when the child ends: one B15 `info` notice with `done`, no process start for the parent.
- same file: child stopped during its first turn: the notice says `was stopped`; child marked Done after its first turn ended: no second notice.
- same file: parent handed over: the children's `parentSessionId` is the continuation (repository and memory), and a later child notice reaches the continuation.
- same file: child handed over during its first turn: the notice says `was continued as claunes://session/<continuation id>`; the continuation has `parentSessionId` of the parent and notifies nothing for its own turns.
- `tests/nestedSpaces.test.ts`: `buildSpaces` with a Done parent and an open child in one folder: both in `active`, the parent not in `done`, `historyCount` without it; with the child Done too: the parent back in `done`.
- `tests/nestedReplay.test.ts`: a transcript line whose user text starts with a valid header gives a `user_message` with `from`; other text gives none. `renderRead` shows `From nested session "<title>": <body>` instead of `You:`.
- migration: `tests/nestedManager.test.ts` opens a database migrated to 9 with one session, migrates to 10: the session reads back with `parentSessionId` absent; migration 10 run twice does not throw.
- `tests/argvSecrets.test.ts`: options with the nesting server report no fake secret and no unclassified option.

62b:

- `tests/nestedTree.test.ts`: `nestRows` of [P, A, C2, C1] with C1 and C2 children of P (C1 started first) gives P, C1, C2, A with depths 0, 1, 1, 0; a child whose parent is absent is depth 0 in its place.
- `tests/nestedTreeView.test.ts`: a space with a parent and child renders the child row with class `child` and `↳`; a Done parent in `active` has class `done-parent` and its click selects the history route.
- `tests/nestedMessage.test.ts`: a `user` item with `from.direction 'child'` renders `From nested session` and the title as a link; a click calls the context with the child id; without a context it is inert; the header line is not shown in the body; a `user` item without `from` renders as before.

**Mutation (62a):** in B12 drop the `live.notifyParent` check, so every turn end of a child notifies. "a second turn you send in the child ends: the parent gets nothing more" must fail. **Mutation (62b):** make `nestRows` ignore `parentSessionId` (all depth 0, order of `active`). The first `nestedTree` test must fail.

## Smoke

Build with `scripts/build-app-copy.sh --adhoc`. Fake SDK, scratch home, `Test-*` only. Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.

`devFakeSdk.ts` (62a) gets one trigger: a prompt holding `nest <title>|<prompt>` calls the `start` handler of this run's `claunes-links` server and streams its `tool_use` and `tool_result`.

```sh
SCRATCH=$(mktemp -d); mkdir -p "$SCRATCH/a"
CLAUNES_HOME="$SCRATCH" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_APP="<bundle>" scripts/smoke.sh 9362   # prints "app left running, pid N"
E() { node scripts/eval-window.mjs 9362 "$1"; }
E "window.claunes.accounts.create({label:'Test-Nest'}).then(a => (window.__a = a.id))"
E "window.claunes.profiles.create({name:'Test-Nest-P', color:'#336699', icon:'N', accountId: window.__a}).then(p => (window.__p = p.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$SCRATCH/a', firstMessage: 'hello'}).then(s => (window.__parent = s.id))"
```

- **S1 (62a).** `sessions.send(window.__parent, 'nest Fix tests|run the tests')`: the parent is `waiting` and its events hold a `permission_request` with `toolName` `mcp__claunes-links__start_session`. Answer it with `sessions.answer(window.__parent, <request id>, {kind:'allow_once'})`: `sessions.list()` holds a session titled `Fix tests` with `parentSessionId` of the parent; the parent's events hold a `tool_result` starting `Started nested session "Fix tests"`.
- **S2 (62a).** After the child's fake turn ends: the parent's events hold a `user_message` whose `from.direction` is `child` and whose text holds `The task you gave it finished.`
- **S3 (62b).** The sidebar shows the child row right under the parent with `↳`; clicking it opens the child, which shows the `From parent session` block.
- **S4 (62b).** Mark the parent Done while the child is open: its row stays, dimmed, with the child under it. Mark the child Done: both leave the open list.
- **S5 (62a).** Restart with `SMOKE_RESTART=<pid>` on the same home and open the parent: the notice still shows as the `From nested session` block.

Stop only the pid `smoke.sh` printed.

### Manual steps for waldo (M1, after 62b lands, not blocking)

A built copy with a logged-in `Test-*` account, model `haiku`, a throwaway folder:

1. Ask "do this in a nested session: list the files here": Claude finds `start_session` through `ToolSearch`, the card shows; allow it, the child appears under the parent.
2. Chat in the child after its first turn: the parent gets no notice for that.
3. Parent in `plan` mode: the card still shows and the child starts in `plan`. If the CLI refuses the tool in `plan` before Claunes sees it, report it; no workaround.
4. Ask the parent to wait for the child: `wait_for_session` works without pasting the link.

## Files

Created, 62a: `src/shared/nestedSessions.ts`, `src/main/nested/notice.ts`, `src/main/db/migrations/010_session_parent.ts`, `scripts/probe-nested-sessions.ts`, `tests/nested{Header,Notice,Manager,Server,Spaces,Replay}.test.ts`.

Created, 62b: `src/renderer/src/nested/{tree.ts,NestedMessage.tsx,nested.css}`, `tests/nested{Tree,TreeView,Message}.test.ts`.

Edited, one concern each:

- 62a `src/main/sessions/manager.ts`: `startNested`, the internal start options, `beginTurn` with `from`, `notifyParent` and `pendingNotices`, the hook in `publish`, the flush in `onTurnResult`, `stop` and `markDone`, `nest` and `NEST_TOOL` in `launch`, reparenting in `handOver`.
- 62a `src/main/sessionLinks/{server,service,instance}.ts`: the third tool, `start`, `grantChild`, `serverFor` options, the instruction text. `view.ts`: B23.
- 62a `src/main/sessions/singleton.ts`: `startNested` reaches the manager lazily, as the link service does.
- 62a `src/main/sessions/devFakeSdk.ts`: the `nest` trigger.
- 62a `src/main/db/migrations/index.ts`: one import, one entry. `src/main/db/repositories.ts`: the column and `reparent`.
- 62a `src/main/spaces/buildSpaces.ts`: B21.
- 62a `src/main/archive/replay.ts`: B22 at line 122.
- 62a `tests/argvSecrets.test.ts`: the added case.
- 62b `src/renderer/src/spaces/SpacesSection.tsx`: the active rows through `nestRows`. `src/renderer/src/chat/model.ts`: `from` on the user item. `src/renderer/src/chat/MessageList.tsx`: the `NestedMessage` branch at both `case 'user'`.
- Shared: `src/shared/contracts.ts` (two add-only fields), `docs/SDK-FACTS.md` (probe results), `STATUS.md` and `README.md` rows.

## Done when

The README rules hold: `npm test`, `npm run typecheck` and `npm run build` pass, the mutation of each part is recorded, its smoke passes, the probe's results are in `docs/SDK-FACTS.md`, the `STATUS.md` row is done, `claunes-reviewer` returns LAND, then land on main. 62b also adds one line on nested sessions to `README.md`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
