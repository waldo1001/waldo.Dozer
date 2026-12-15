---
slice: 175
title: Linked sessions in any space, and messages from runs
parts: 175a, 175b
depends: 167, 152
owns.175a: src/main/db/migrations/020_session_linked_from.ts, tests/linkedSessionsManager.test.ts, tests/linkedSessionsServer.test.ts, tests/runsMessages.test.ts
edits.175a: src/main/sessions/manager.ts, src/main/sessionLinks/server.ts, src/main/sessionLinks/instance.ts, src/main/sessionLinks/service.ts, src/main/db/migrations/index.ts, src/main/db/repositories.ts, src/main/sessions/devFakeSdk.ts, tests/nestedManager.test.ts, tests/nestedServer.test.ts, tests/runsNestManager.test.ts, tests/schedulesGate.test.ts, tests/sessionMessagesManager.test.ts, docs/user/linking-sessions.md, docs/user/schedules.md, CHANGELOG.md
owns.175b: tests/linkedSessionsProviders.test.ts
edits.175b: src/main/sessions/manager.ts, src/main/sessions/codex/linkTools.ts, src/main/sessions/copilot/runner.ts, src/main/sessions/copilot/translate.ts, src/main/codex/devFakeCodex.ts, src/main/copilot/devFakeCopilot.ts, tests/codexLinksManager.test.ts, tests/copilotLinkTools.test.ts
---

# Slice 175: Linked sessions in any space, and messages from runs

`now`. Depends on: 167 (runs start nested sessions), 152 (Assistant targets, `resolveTarget`). Decisions: 581-604 (nested), 1381-1398 (messages),
1699-1700 (Assistant targets), 1913 (runs start sessions), 1968-1985 (this slice, P1-P18); 1971 replaces 1917 and amends 1387. Owns: see frontmatter.

## Goal

A session (interactive, nested or a scheduled run) can start a **fresh top-level session in any of your spaces** with a title and a prompt:
a *linked* session, not a nested one. It is fire and forget: the starter gets the link and read access and may wait for it or message it
when it has a reason, but gets no automatic notice. Scheduled runs also get `send_to_session` and `list_sessions`, so "continue in
claunes://session/<id>" works from a run. The link server's instructions steer the model away from Claude Code's own `SendMessage` and
`ListAgents` for `claunes://` links.

Trigger (waldo, 2026-12-15): the PowerPilot daily run (claunes://session/1f43e759-ca80-432d-987f-287d962312dd) was told to continue in an
existing session and could not: as a run it had no `send_to_session` (decision 1917), so it started a nested session instead and then
asked waldo which Claude Code `ListAgents` peer the link was.

Out of scope: a space picker on the card (P7), a sidebar marker for linked sessions (P11), an automatic end notice for linked sessions
(P13), Codex or Copilot as the *target* profile of a linked session (follows `resolveTarget`, decision 1702).

## Verified against the code (2026-12-15, commit 50e0857)

| Fact | Where | Consequence for this slice |
|---|---|---|
| `start_session` is offered only to a non-chat session without a parent: `nest = links !== undefined && !chat && !summary.parentSessionId` | `src/main/sessions/manager.ts:2310` | B1 changes the flag to every project session. |
| Runs get no message tools: `message = links !== undefined && (!chat \|\| assistant) && !scheduled` | `manager.ts:2314`; decisions 1387, 1917 | B6 drops `!scheduled`. |
| Codex/Copilot decide the same flags separately, and runs get no start there: `nest = ... && !live.summary.parentSessionId && !live.summary.scheduleId` | `manager.ts:3227-3228` | Part b aligns them. |
| A nested session refuses to nest: `'Nested sessions cannot start nested sessions.'` | `manager.ts:1710` (`startNested`) | B2.3 changes that text. |
| The nested cap counts `openChildren` (open) or, for a run, `busyChildren`; `NESTED_MAX_OPEN = 5` | `manager.ts:1662-1672`, `:1709`; `src/shared/nestedSessions.ts:3` | B4: interactive cap counts linked too; a run's does not. |
| `closeRunChildren` and the quiet-run check use `openChildren`/`busyChildren` (parent id only) | `manager.ts:1687-1694`, `:2565` | Unchanged: they keep seeing nested sessions only (P10, P14). |
| The Assistant starts a top-level session in a space: `startFromAssistant` uses `resolveTarget`, a card, `permissionMode: 'default'`, a `peer` header, `grantRead`, column `started_by_assistant_id` | `manager.ts:3026-3075`; `src/main/assistant/targets.ts:39,64,70`; migration `018_session_assistant.ts` | `startLinked` (B3) follows the same steps; its own column (P12). |
| `resolveTarget` only accepts Claude profiles (`usableAccount` rejects Codex and Copilot accounts) | `src/main/assistant/targets.ts:16-20` | A linked session is always a Claude session (decision 1702 applies). |
| `TargetDeps` reach the manager as `this.deps.assistant?.targets()` | `manager.ts:236,244`, `:3034` | `startLinked` uses the same port. |
| A nested start's card is skipped by `nestGrants` or the account's `nestWithoutAsking`; `allow_session` adds to `nestGrants` | `manager.ts:1700-1765` | B3.5 reuses both. |
| `messageReceiver` does not refuse an unstarted receiver; it refuses self, gone, plain chat and Done | `manager.ts` `messageReceiver` (just above `sendToSession`, `:1829`) | T9 pins that a run's message reaches an unstarted session. |
| A `parent`-direction first message arms `notifyParent`; a `peer` one does not | `manager.ts:2653` | Linked start uses `peer`: no end notice (P13). |
| Link server instructions and search hints | `src/main/sessionLinks/server.ts:21-29`, `:97-117` | B5 rewrites them. |
| The highest migration is 019 | `ls src/main/db/migrations` | The new one is 020. |
| Codex `start_session` schema has only `title` and `prompt` | `src/main/sessions/codex/linkTools.ts:68` | Part b adds `space` and `profile`. |

## Behaviour

### B1 Which sessions get which tools (`manager.ts` launch, near `:2310`)

1. `start_session`: every project session, nested sessions and scheduled runs included; not plain chats, not the Assistant chat (it has its own).
   `nest = links !== undefined && !chat`.
2. `list_spaces` and `list_profiles` (new, on the `claunes-links` server): exactly where `start_session` is offered. Names
   `mcp__claunes-links__list_spaces`, `mcp__claunes-links__list_profiles`, exported as `SPACE_TOOLS` from `server.ts` and added to the allowed
   tools wherever `NEST_TOOL` is added today.
3. `send_to_session` and `list_sessions`: every project session including runs, and the Assistant (B6).

### B2 `start_session` input

1. Schema: `{ title: string; prompt: string; space?: string; profile?: string }`.
2. No `space` (empty or absent) and no `profile`: the nested path, `startNested`, unchanged except B2.3 and B4.
3. A nested session without `space`: refuse `Nested sessions cannot start nested sessions. Give a space from list_spaces to start a linked session.`
4. `profile` without `space`: refuse `Give a space with the profile, or leave both out for a nested session.`
5. `space` given: `startLinked` (B3).

### B3 `startLinked(starterId, input, signal)` in `manager.ts`, beside `startFromAssistant`

Every refusal is a result, never a throw.
1. Starter missing, or a plain chat: refuse `Only a session in a folder can start a linked session.`
2. Title and prompt: the same checks and strings as `startNested` (`NESTED_TITLE_MAX`, `MESSAGE_MAX`).
3. `this.deps.assistant?.targets()` undefined: refuse `Linked sessions are not available.`
4. `resolveTarget(targets, { space, profile? })`; `!ok`: refuse with its `error` as is (the Assistant's strings).
5. Cap (B4), checked before and again after the card.
6. Card: tool name `NEST_TOOL`, input `{ title, space: target.space.path, profile: target.profile.name, prompt }`, decision reason
   `Starts the linked session "<title>" on the profile <profile> (<account label>), in <space path>, in default mode. It runs on that subscription, and this session may read it afterwards.`
   - Same account as the starter: skipped by a session grant (`nestGrants`) or the account's `nestWithoutAsking`, exactly as `startNested`
     (auto-allowed resolved lines); the card offers **Allow for this session**, which adds the starter to `nestGrants`.
   - Another account: always the card, no session grant offered (`hasSuggestions: false`).
   - Not allowed: refuse `The user did not allow this linked session.`
7. After the card, resolve again as `startFromAssistant` does (`:3053-3055`, same strings).
8. Start: `startSession({ profileId, projectPath: space.path, permissionMode: 'default', firstMessage: nestedHeader({ direction: 'peer', sessionId: starterId, title: starter.title }) + '\n' + prompt }, undefined, undefined, { title, linkedFromSessionId: starterId })`. The model is the profile's. No `parentSessionId`; `notifyParent` stays false.
9. `this.deps.sessionLinks?.grantRead(starterId, child.id)`; a throw is logged as `granting the starter access to its linked session failed`.
10. Result: `Started linked session "<title>": claunes://session/<id>, in <space name>. It runs on its own; read it with read_session, or wait for it with wait_for_session if you need its result.`
11. Start failure: refuse `Could not start the linked session: <message>`.

### B4 The cap (`manager.ts`)

1. New `private openLinked(starterId)`: repository and live summaries with `linkedFromSessionId === starterId`, `origin === 'claunes'`, not `done`.
2. Interactive starter (no `scheduleId`): `openChildren(id).length + openLinked(id).length >= NESTED_MAX_OPEN` refuses, for both nested and
   linked starts, with `This session already has 5 open nested or linked sessions. Ask the user to mark one Done first.` (replaces the nested text).
3. A run: only `busyChildren` counts, unchanged text; a run's linked sessions count nowhere (P14).

### B5 Instructions and descriptions (`server.ts`)

1. `INSTRUCTIONS` becomes: `A link like claunes://session/<id> in the user's message names another Claunes session; use these claunes-links tools for it, never SendMessage or ListAgents. Use read_session to see it and wait_for_session to wait for it. Read-only. Use start_session when the user asks to do something in a nested session, or with a space from list_spaces to start a fresh linked session there; when more than one space could fit, ask the user with AskUserQuestion first.`
2. `START_DESCRIPTION`: `Start a Claunes session for a task. Without space: a nested session on this profile, in this folder, shown under this one; you get a message when its task ends. With space (a path from list_spaces) and optionally profile (from list_profiles): a linked session, its own session in that space, in default mode; no message when it ends, wait for it only if you need its result. When more than one space could fit, ask the user with AskUserQuestion first. The user may have to approve it first. Returns its link at once.`
3. `list_spaces` description: `List the user's spaces (folders with sessions): name, path and the profile a session there would use. Take the space for start_session from here.` Handler: `listSpacesText(targets)`.
4. `list_profiles` description: `List the Claude profiles a linked session can use, with their account.` Handler: `listProfilesText(targets)`.
5. `searchHint`s: start `claunes nested linked session start space`; send `claunes message link session send claunes://`; list sessions
   `claunes list find open sessions link`; list spaces `claunes list spaces folders linked session`; list profiles `claunes list profiles linked session`.
6. Run sentence (`linkInstructions`, `schedule.report` with `nest`): unchanged (`wait for your nested sessions`).
7. Message sentence: now also for runs; unchanged text.

### B6 Messages from runs

1. `message` drops `!scheduled` (Claude here, Codex/Copilot in 175b). Every rule of slice 121 holds: within one account the session grant or
   the account switch skips the card (until the brake says five); otherwise the card waits in Needs me; across accounts always the card.
2. The run's `list_sessions` and `send_to_session` work like any project session's; nothing else of a run changes.

### B7 Storage

Migration 020 `session_linked_from`: `ALTER TABLE sessions ADD COLUMN linked_from_session_id TEXT`, idempotent like 018. `SessionSummary` gets
`linkedFromSessionId?: SessionId` (add-only, `src/shared/contracts.ts`), mapped in `repositories.ts` like `startedByAssistantId`.

### B7b Fake SDK (175a, `src/main/sessions/devFakeSdk.ts`)

Beside `nest <title>|<prompt>` (slice 62): `link <space>|<title>|<prompt>` calls `start_session` with that `space`, and `list spaces` calls `list_spaces`. Add both lines to the file's header comment.

### B8 Part b: Codex and Copilot starters

The same rules for Codex and Copilot sessions: their `start_session` gets `space` and `profile`, they get `list_spaces` and `list_profiles`,
runs and nested sessions get `start_session` (`manager.ts:3227` becomes `nest = !this.isChat(live.summary)`), runs get the message tools
(`:3228` drops `!live.summary.scheduleId`). The target is always a Claude profile (B3.4). The fakes: Codex `call-start-linked <space>` asks `start_session` with `{ title: 'Fake linked', prompt: 'Fake linked task', space }` and `call-list-spaces` asks `list_spaces` (`devFakeCodex.ts`, beside `call-start`); Copilot the same in `devFakeCopilot.ts`.

## Interfaces

```ts
// src/shared/contracts.ts (add-only), in SessionSummary
linkedFromSessionId?: SessionId

// src/main/sessionLinks/server.ts
export const SPACE_TOOLS = ['mcp__claunes-links__list_spaces', 'mcp__claunes-links__list_profiles'] as const
// LinkHandlers gains:
listSpaces?(): Promise<LinkResult>
listProfiles?(): Promise<LinkResult>
// start(input) now carries { title, prompt, space?, profile? }

// src/main/sessionLinks/service.ts (LinkDeps)
startLinked?(starterId: string, input: { title: string; prompt: string; space: string; profile?: string }, signal?: AbortSignal): Promise<LinkResult>
listSpaces?(): Promise<LinkResult>
listProfiles?(): Promise<LinkResult>

// src/main/sessions/manager.ts
async startLinked(starterId: SessionId, input: { title: string; prompt: string; space: string; profile?: string }, signal?: AbortSignal): Promise<{ text: string; isError: boolean }>
private openLinked(starterId: SessionId): SessionSummary[]
```

## Decisions

Follows 581-604, 1381-1398, 1699-1700, 1702, 1913. P1-P18 are decisions 1968-1985; P4 (1971) replaces 1917 and amends 1387. Answers by waldo, 2026-12-15:

| P | Question | Answer |
|---|---|---|
| P1 | Who can start a linked session | Every project session, nested ones and scheduled runs included. |
| P2 | Where | Any known space; when unsure, the model asks the user with AskUserQuestion first. |
| P3 | Tool shape | An optional `space` on the existing `start_session`; plus `list_spaces` (and `list_profiles`, P5). |
| P4 | Runs and messages | Runs get `send_to_session` and `list_sessions`; replaces 1917. |
| P5 | Profile | The Assistant's rules (152 P10): space default, else last used, or a profile the model names. |
| P6 | Unsure space | Instructions only; the card shows the space and can be denied. |
| P7 | Hints | Instructions name the claunes-links tools and forbid `SendMessage`/`ListAgents`; search hints for every link tool. |
| P8 | Card | As nested within one account (switch or session grant skips it); across accounts always a card. |
| P9 | Mode and model | Default mode, the profile's model. |
| P10 | Run closes | Linked sessions stay open; only nested ones close with the run. |
| P11 | UI | No new UI: top-level in its space, the existing `From session` block on its first message. |
| P12 | Storage | New column `linked_from_session_id` (migration 020). |
| P13 | End notice | None. Fire and forget: link and read access only; wait or read only with a reason. (Replaces the earlier "like nested" answer.) |
| P14 | Runs | A run never waits for or counts its linked sessions: no cap, no effect on the quiet close. |
| P15 | Interactive cap | Shared cap of 5 open nested plus linked sessions per starter. |
| P16 | Providers | Claude in 175a; Codex and Copilot starters in 175b. |
| P17 | Nested session without space | Refused with the hint to give a space (B2.3). |
| P18 | Docs | `linking-sessions.md` section and `schedules.md` limit line; the changelog line below. |

## Tests (Red first)

175a:
- T1 `tests/linkedSessionsManager.test.ts`: fake SDK, a space with a Claude profile, starter in another folder; `startLinked` with that space, account switch on; result text starts `Started linked session "`, child has `projectPath` = space, no `parentSessionId`, `linkedFromSessionId` = starter, `permissionMode: 'default'`.
- T2 same file: after the child's turn ends, the starter has no new `user_message` and `notifyParent` was never set (P13).
- T3 same file: target profile on another account, account switch on: a card is raised with `hasSuggestions: false`; Deny returns `The user did not allow this linked session.`
- T4 same file: interactive starter with 3 open nested and 2 open linked: a sixth start (either kind) returns `This session already has 5 open nested or linked sessions. Ask the user to mark one Done first.`
- T5 same file: a run with 5 working linked sessions can still start a nested one; its quiet close is not held by a busy linked session; marking the run Done leaves the idle linked session open.
- T6 same file: nested starter, `start_session` without space returns the B2.3 text; with a space it starts a linked session.
- T7 same file: `profile` without `space` returns the B2.4 text; an unknown space returns `resolveTarget`'s error.
- T8 `tests/runsMessages.test.ts`: a run's launch options include `mcp__claunes-links__send_to_session` and `list_sessions`; a send within one account with the switch on is delivered and the receiver starts a turn.
- T9 same file: a run sends to an unstarted (`started: false`) session: it is delivered and that session starts its first turn. If this fails, stop and report to waldo; do not change `messageReceiver` on your own.
- T10 `tests/linkedSessionsServer.test.ts`: `linkInstructions({ nest: true, message: true })` contains `never SendMessage or ListAgents` and `AskUserQuestion`; the start tool's schema has optional `space` and `profile`; `list_spaces`/`list_profiles` exist only when `nest` is true.
- T11 same file: the search hints of all five tools equal B5.5.
- T12 `tests/schedulesGate.test.ts` (edit): the run expectations of 1917 flip to message tools present.
- T13 migration: a database at version 19 migrates to 20 with `linked_from_session_id`, twice without error; a summary round-trips `linkedFromSessionId`.

175b:
- T14 `tests/linkedSessionsProviders.test.ts`: a Codex session's `start_session` with `space` starts a Claude linked session in that space; a Copilot run gets `send_to_session`.
- T15 same file: the Codex schema has `space` and `profile` optional; a Copilot nested session gets `start_session`.

Mutation (175a): in `startLinked`, pass `{ title, parentSessionId: starterId }` instead of `linkedFromSessionId`. T1 and T2 must fail.
Mutation (175b): keep `!live.summary.scheduleId` in the Codex/Copilot `message` flag. T14 must fail.

## Smoke

`scripts/smoke.sh` with a scratch `CLAUNES_HOME` and `--user-data-dir`, `CLAUNES_TEST_COPY=1`, the fake SDK, two `Test-*` profiles and two
scratch spaces. In space A, a session with the prompt `link <space B path>|Smoke linked|hello`: the card shows space B and default mode; after Allow,
a new top-level session appears in space B (not indented under A) with a `From session` block; A gets no notice when it ends. A fake
scheduled run whose prompt holds `tell <that link>|ping`: the message arrives. Stop only the smoke's own pid.

Manual steps for waldo: in the real app, ask a session "start a fresh session in <other repo> with this prompt: ...", and check the
card, the space and that nothing comes back automatically.

## User guide and changelog

- `docs/user/linking-sessions.md`, under `## How to use it`, a new step after step 3:
  `4. **Start a linked session in another space.** Ask a session to start a fresh session in one of your spaces with a prompt. It shows up as its own session in that space, in default mode, with a block saying which session started it. The card shows the space, profile and account. The starting session gets no message when it ends; it can read it or wait for it when you ask.` (renumber the steps after it). Under `## Limits` the first line becomes `- A session can have at most 5 open nested or linked sessions together, a scheduled run at most 5 nested sessions working at once; a run's linked sessions do not count.`
- `docs/user/schedules.md:34` becomes: `- A scheduled run can start nested sessions, at most 5 working at once, start linked sessions in other spaces, and message other sessions. Turn on **Start and message sessions without asking** on the account, or each start and message waits for your card.`
- `CHANGELOG.md` under `## Unreleased`: `- A session can now start a fresh linked session in any of your spaces, and scheduled runs can message other sessions.`

## Files

175a owns `src/main/db/migrations/020_session_linked_from.ts` and its three test files; edits the files in `edits.175a` and one add-only line
in `src/shared/contracts.ts`. 175b owns `tests/linkedSessionsProviders.test.ts` and edits the files in `edits.175b`. 175b runs after 175a
(both edit `manager.ts`); never in parallel with another slice editing `manager.ts` or `sessionLinks/server.ts`.

## Done when

The README rules hold, the `STATUS.md` rows are done, `claunes-reviewer` returned LAND for each part, and each part landed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
