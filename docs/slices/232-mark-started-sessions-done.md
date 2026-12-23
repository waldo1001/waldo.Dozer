---
slice: 232
title: A session marks the sessions it started Done
parts: 232a, 232b
depends: 175
owns.232a: tests/markStartedDoneManager.test.ts, tests/markStartedDoneServer.test.ts
edits.232a: src/main/sessions/manager.ts, src/main/sessionLinks/server.ts, src/main/sessionLinks/service.ts, src/main/sessionLinks/instance.ts, src/main/sessions/devFakeSdk.ts, tests/linkedSessionsServer.test.ts, tests/nestedServer.test.ts, docs/user/linking-sessions.md, CHANGELOG.md
owns.232b: tests/markStartedDoneProviders.test.ts
edits.232b: src/main/sessions/manager.ts, src/main/sessions/codex/linkTools.ts, src/main/sessions/copilot/translate.ts, src/main/codex/devFakeCodex.ts, src/main/copilot/devFakeCopilot.ts, tests/linkedSessionsProviders.test.ts
---

# Slice 232: A session marks the sessions it started Done

`queued`. Depends on: 175 (linked sessions, `linkedFromSessionId`; done). Decisions: 581-604 (nested), 1923 (a run closes its children),
1968-1985 (linked sessions), 2402 (operators have one way in); P1-P8 (decisions 2545-2552). Owns: see frontmatter.

## Goal

A session that started a nested session or a linked session can mark that session **Done** itself with a new tool `mark_session_done`,
once its work is finished, so the user does not have to click every finished child away. Only sessions it started (directly, across
handovers on both sides); a working or waiting one is refused; no card.

Out of scope: operators (`dozer-operator` server, slices 212/214) and the Dozer Assistant chat (it has no `dozer-links` `start_session`,
`nest` is false for a chat); marking a session Done that this session did not start; marking itself Done; stopping a busy session; a
sidebar or UI change; sessions on another Mac.

## Verified against the code (2026-12-23, commit 0e8a3ae)

| Fact | Where | Consequence for this slice |
|---|---|---|
| "Done" is `manager.markDone(id)`: `apply(live, 'mark_done')` throws while working or waiting, then closes the run, the browser page, clears unread, publishes, settles notices | `src/main/sessions/manager.ts:974-987` | The tool calls `markDone`; busy is checked before, so the throw is not the normal refusal path. |
| `mark_done` is allowed from `idle`, `error`, `interrupted` only | `src/shared/sessionState.ts:39` | Every other status is refused (B3). |
| `SessionStatus = 'working' \| 'waiting' \| 'idle' \| 'error' \| 'interrupted' \| 'done'` | `src/shared/contracts.ts:228` | The status table in B3 is complete. |
| A nested child stores `parentSessionId`; a linked one `linkedFromSessionId` (migration 020) | `manager.ts:298`, `:373`, `:602-605` | "Started by" = either field (B2). |
| A starter's handover moves its nested children to the continuation (`reparentChildren`), not its linked ones | `manager.ts:2597-2615` | The starter check uses the starter's whole chain (P2). |
| The continuation of a nested session keeps `parentSessionId`; a linked session's continuation does not copy `linkedFromSessionId` | `manager.ts:1677-1679` | The target check walks the target's chain too (P2). |
| A handover marks the source Done when it can (`canTransition(..., 'mark_done')`) | `manager.ts:1731-1732` | A link to a handed-over target resolves to its newest continuation first (B2.2). |
| `chainOf(id, getSummary)` returns the id and what it continues, at most 21 ids | `src/main/sessionLinks/instance.ts:31-39` | Reused for both chains. |
| `continuationOf(id)` finds the session that continues `id` | `manager.ts:2494-2496` | Followed (at most 21 steps) to the newest continuation of the target. |
| `require(id)` loads a session that is not in memory (`rehydrate`) | `manager.ts:4108-4112` | A target after a restart can be marked Done. |
| `start_session`, `list_spaces`, `list_profiles` are on the Claude server only when `nest`; `nest = links !== undefined && !chat` | `src/main/sessionLinks/server.ts:113-127`; `manager.ts:2726` | `mark_session_done` rides the same `nest` flag. |
| Link tools are in `allowedTools` and allowed in `canUseTool` without a card | `manager.ts:2761`, `:2797` | The new tool name is added in both places: no card (P3). |
| A session's info line is `this.notice(live, 'info', text)` | `manager.ts:4065-4067` | B4 trace line. |
| `notifyParent` is only true while the child's turn the parent started runs, and is delivered on a non-busy publish | `manager.ts:4087-4090` | Marking an idle child Done sends no done notice to the starter (only idle/error/interrupted targets are marked). |
| Codex and Copilot sessions get their link tools from `codexLinks(live, provider)`; `nest = !this.isChat(...)`; the `call` switch maps a tool name to the service | `manager.ts:3685-3735` | Part b adds a case there. |
| Codex and Copilot share `LINK_TOOL_NAMES`, the specs, the instruction and the gate in `codex/linkTools.ts` | `src/main/sessions/codex/linkTools.ts:12`, `:75-100`, `:185-200` | Part b adds the tool to the list, the specs (when `nest`), the gate and `answerToolCall`. |
| Copilot's display of a link tool call: a tool not named there shows `{ tool, link }` | `src/main/sessions/copilot/translate.ts:67-77` | The default branch already fits; part b adds a test only, unless the list moves. |
| The dev fake SDK calls link tools from prompt lines (`nest ...`, `link ...`) through `linkHandlersOf` | `src/main/sessions/devFakeSdk.ts:5-8`, `:559-660` | Part a adds `done <link>`. |
| The Codex and Copilot fakes have `call-start`, `call-send <link> <text>` | `src/main/codex/devFakeCodex.ts:32`, `:326`; `src/main/copilot/devFakeCopilot.ts:123`, `:245` | Part b adds `call-done <link>`. |
| The open cap counts `openChildren` + `openLinked` (not Done) | `manager.ts:1823-1836`; decision 1982 | Marking one Done frees a slot; no code change. |

## Behaviour

### B1. The tool (part a: `src/main/sessionLinks/server.ts`)

1. New constant `DONE_TOOL = 'mcp__dozer-links__mark_session_done'`. The tool `mark_session_done` with input `{ link: z.string() }` is on the
   server only when `opts.nest` is true, after `list_profiles`. `searchHint: 'dozer mark session done close nested linked'`. No
   `readOnlyHint`.
2. Description, literal:
   `Mark a Dozer session Done, given by its dozer://session/ link: only a nested or linked session this session started. Use it when that session's work is finished and you no longer need it. A working or waiting session is refused. Done only hides it; it stays in the archive.`
3. `linkInstructions`: when `opts.nest` is true, append after the `message` sentence and before the Chrome note:
   ` Use mark_session_done on a nested or linked session you started once its work is finished.`
4. `LinkHandlers.markDone?(input, signal?)`, set in `handlersByConfig` when `nest`, for the dev fake and tests.
5. `manager.ts`: `DONE_TOOL` joins `allowedTools` when `nest` (`:2761`) and the `canUseTool` allow line (`:2797`). No card in any
   permission mode (P3).

### B2. Who may mark whom (part a: `manager.markStartedDone`)

1. `LinkService.markDone(readerId, { link })` (`service.ts`): `parseSessionLink(link)`; `null` → `NOT_A_LINK`; `id === readerId` → `OWN_LINK`
   (existing strings). Then `deps.markStartedDone(readerId, id)`; absent dep → `Marking sessions done is not available.`
   No read grant is needed (a starter always has one anyway, decision B3.8 of 175).
2. `manager.markStartedDone(starterId, targetId): Promise<{ text: string; isError: boolean }>`, never throws:
   1. Resolve the target: follow `continuationOf` from `targetId` to the newest continuation, at most 21 steps. Unknown, or `origin !==
      'dozer'` → `That session no longer exists in Dozer.`
   2. If the resolved target is the starter or is in the starter's chain → `That link is this session itself.`
   3. `starters = chainOf(starterId)`; `targets = chainOf(resolvedId)`. The target was started by this session when some id `t` in
      `targets` has `summary(t).parentSessionId` or `summary(t).linkedFromSessionId` in `starters` (P2). Otherwise:
      `This session did not start that session. It can mark done only the nested and linked sessions it started.`
3. Order of checks: B2.2.1, B2.2.2, B2.2.3, then B3.

### B3. Status of the target (part a)

| Resolved target status | Result | isError |
|---|---|---|
| `done` | `That session was already marked done.` | false (P5) |
| `working` | `That session is working. Wait for it with wait_for_session, then mark it done.` | true (P4) |
| `waiting` | `That session waits for the user. Ask the user to answer it or to mark it done.` | true (P4) |
| `idle`, `error`, `interrupted` | `markDone(resolvedId)`, then B4; result `Marked done: "<title>".` | false |

`markDone` throwing anyway (a race) → `Could not mark the session done: <error message>`, isError true, logged
`log('warn', 'sessions', 'mark started session done failed', { sessionId, error })` (no titles or text in the log).

### B4. Trace in the marked session (part a, P6)

Before `markDone`, `this.notice(target, 'info', 'Marked done by "<starter title>" (dozer://session/<starterId>).')`. The title is the
starter's current `summary.title`; an empty title is written `Untitled session`. Nothing is sent to the target's model; no turn starts.

### B5. Dev fake (part a)

`devFakeSdk.ts`: a line starting with `done <link>` calls the `mark_session_done` handler of this run and shows its result as the other
link lines do. Add it to the header comment.

### B6. Codex and Copilot starters (part b)

1. `codex/linkTools.ts`: `'mark_session_done'` joins `LINK_TOOL_NAMES` after `'list_profiles'`; its spec (description of B1.2, input
   `{ link: string }`, required `link`, `additionalProperties: false`) is pushed when `nest`; the gate refuses it like `start_session` when
   `!links.nest` (`Dozer has no tool mark_session_done.`); `LinkToolDeps.markDone?(link)` and its `answerToolCall` case
   (`link` not text → `mark_session_done needs a link as text.`, isError false like the other argument errors there); the start
   instruction (`:80`) gets the sentence of B1.3 appended.
2. `manager.codexLinks`: `case 'mark_session_done': return service.markDone(readerId, { link: String(a['link']) })`.
3. `copilot/translate.ts`: the call shows `{ tool: 'mark_session_done', link }` (the existing default branch); a test pins it.
4. Fakes: `call-done <link>` in `devFakeCodex.ts` and `devFakeCopilot.ts` asks `mark_session_done` and says the answer as `call-send`
   does; header comments updated.
5. Cross-provider targets are fine: a Claude starter's linked Codex session (or the reverse, where 175b allows it) is marked by the same
   `manager.markStartedDone`.

## Interfaces

```ts
// src/main/sessionLinks/server.ts
export const DONE_TOOL = 'mcp__dozer-links__mark_session_done'
export interface LinkHandlers { /* ... */ markDone?(input: unknown, signal?: AbortSignal): Promise<LinkResult> }

// src/main/sessionLinks/service.ts
export interface LinkServiceDeps { /* ... */ markStartedDone?(starterId: string, targetId: string): Promise<LinkResult> }
class LinkService { markDone(readerId: string, input: { link: string }): Promise<LinkResult> }

// src/main/sessionLinks/instance.ts
markStartedDone: (starterId, targetId) => deps.manager().markStartedDone(starterId as SessionId, targetId as SessionId),

// src/main/sessions/manager.ts
async markStartedDone(starterId: SessionId, targetId: SessionId): Promise<{ text: string; isError: boolean }>

// src/main/sessions/codex/linkTools.ts
export interface LinkToolDeps { /* ... */ markDone?(link: string): Promise<LinkToolResult> }
```

No change to `src/shared/contracts.ts`, the database or the renderer.

## Decisions

Followed: 581 (nested on the parent's profile), 599 (handovers move nested children), 1923 (a run closes its idle children), 1968-1985
(linked sessions), 1982 (the shared cap of 5), 2402 (operators: one way in).

- **P1** (decision 2545) Tool shape: a new `dozer-links` tool `mark_session_done(link)`, offered wherever `start_session` is (waldo, 2026-12-23). "Close" means
  Done (waldo).
- **P2** (decision 2546) Handovers: follow the chains on both sides: the starter and every session it continues count as the starter, and a link to a
  target that was continued counts for its newest continuation (waldo).
- **P3** (decision 2547) No card: only sessions this session started; Done only hides (waldo).
- **P4** (decision 2548) A working or waiting target is refused with a reason; nothing is stopped (waldo).
- **P5** (decision 2549) An already Done target: success, `That session was already marked done.` (waldo).
- **P6** (decision 2550) The marked session gets an info line `Marked done by "<title>" (dozer://session/<id>).` (waldo).
- **P7** (decision 2551) Engines: Claude in 232a, Codex and Copilot starters in 232b (waldo).
- **P8** (decision 2552) Operators are not in this slice (waldo).

## Tests (Red first)

Part a, `tests/markStartedDoneManager.test.ts` (manager harness with the fake SDK, temp `DOZER_HOME`):
- Parent P starts nested C (idle) → `markStartedDone(P, C)` returns `Marked done: "<C title>".`, isError false; C's status is `done`.
- Starter S starts linked L in another space (idle) → `markStartedDone(S, L)` marks L done.
- C is `error` / `interrupted` → marked done (one test each).
- C `working` → the working text, isError true, C still working; C `waiting` → the waiting text, C still waiting.
- C already done → `That session was already marked done.`, isError false, no new notice in C.
- An unrelated session U (no parent/linked field to S) → the "did not start" text; U unchanged.
- A sibling: P starts C1 and C2; C1 calls on C2 → refused "did not start".
- A child cannot mark its parent: `markStartedDone(C, P)` → refused "did not start".
- Starter handed over: P starts linked L, P is continued as P2 → `markStartedDone(P2, L)` marks L done.
- Target handed over: S starts linked L, L is continued as L2 (no `linkedFromSessionId` on L2) → `markStartedDone(S, L)` marks L2 done.
- Unknown id → `That session no longer exists in Dozer.`
- Trace: after marking, C's events end with an info notice `Marked done by "<P title>" (dozer://session/<P id>).` before the `done` status.
- A target not in memory (repository only, after a fresh manager) is marked done.
- Cap: P with 5 open nested children marks one done → a new `startNested` is no longer refused by the cap.

Part a, `tests/markStartedDoneServer.test.ts`:
- `linkServer(service, id, { nest: true })` lists `mark_session_done` with the B1.2 description; `{ nest: false }` does not.
- `linkInstructions({ nest: true })` contains the B1.3 sentence; `{ nest: false }` does not.
- `service.markDone(r, { link: 'nope' })` → `NOT_A_LINK`; own link → `OWN_LINK`; without the dep → `Marking sessions done is not available.`
- Launch options of a project session contain `DONE_TOOL` in `allowedTools`; of a plain chat, not; `canUseTool` for `DONE_TOOL` allows
  without raising a card.

Part b, `tests/markStartedDoneProviders.test.ts`:
- Codex link tool specs with `nest` hold `mark_session_done`; without `nest` the call answers `Dozer has no tool mark_session_done.`
- A Codex parent marks its idle nested Codex child done through `codexLinks(...).call('mark_session_done', { link })`.
- A Copilot starter marks its linked session done the same way.
- Copilot translate shows `{ tool: 'mark_session_done', link }` for the call.
- `answerToolCall` with a non-text `link` → `mark_session_done needs a link as text.`

**Mutation (part a):** in `markStartedDone`, check only `parentSessionId` (drop `linkedFromSessionId`) → "Starter S starts linked L ...
marks L done" fails. **Mutation (part b):** drop the `case 'mark_session_done'` in `codexLinks` → "A Codex parent marks its idle nested
Codex child done" fails.

## Smoke

`scripts/smoke.sh` with a scratch `DOZER_HOME` and `--user-data-dir`, `DOZER_TEST_COPY=1`, the fake SDK, profiles `Test-A` and `Test-B`
and two scratch spaces. Set `DOZER_HOME` on the launch command itself. Part a:
1. In session S (space 1, Test-A): `nest Child|hello` → child C opens under S. When C is idle, in S: `done dozer://session/<C id>` → the
   reply says `Marked done: "Child".`; C leaves the open rows; opening C shows the info line `Marked done by ...`.
2. In S: `link <space 2>|Linked|hello`, wait idle, `done <its link>` → marked done, the space 2 row goes to Done.
3. In S: `done <link of an unrelated session>` → the "did not start" text; that session stays open.
Part b: a Codex test account `Test-Codex` and a Copilot test account `Test-Copilot` with scratch homes; `call-start` then `call-done <link>`
in each → the child is marked done. Stop only the smoke's own pid; `SMOKE_RESTART=<pid>` to restart.

## User guide and changelog

`docs/user/linking-sessions.md`, part a:
- "How to use it": a new step after step 4 (renumber the rest): `**Mark a started session Done.** When a nested or linked session it started has finished, a session can mark it Done itself, without a card. A session that is still working or waits for you is left alone. The marked session shows a line saying which session marked it Done.`
- "Limits": `- A session can mark Done only the nested and linked sessions it started, also after either of them was continued on another account. It cannot mark itself, its parent or another session Done.`

`CHANGELOG.md` under `## Unreleased`, part a:
- `A session can mark the nested and linked sessions it started Done when their work is finished, so finished helpers no longer pile up.`

Part b adds nothing visible beyond part a (the guide already says links work across Claude, Codex and Copilot).

## Files

- 232a owns `tests/markStartedDoneManager.test.ts`, `tests/markStartedDoneServer.test.ts`; edits `src/main/sessions/manager.ts`
  (`markStartedDone`, `allowedTools`, `canUseTool`), `src/main/sessionLinks/{server,service,instance}.ts`, `src/main/sessions/devFakeSdk.ts`,
  `tests/linkedSessionsServer.test.ts` and `tests/nestedServer.test.ts` (only where they pin the tool list or the instruction text),
  `docs/user/linking-sessions.md`, `CHANGELOG.md`.
- 232b (after 232a) owns `tests/markStartedDoneProviders.test.ts`; edits `src/main/sessions/manager.ts` (`codexLinks` case),
  `src/main/sessions/codex/linkTools.ts`, `src/main/sessions/copilot/translate.ts` (only if needed), the two fakes,
  `tests/linkedSessionsProviders.test.ts` (only where it pins `LINK_TOOL_NAMES` or the instruction).
- Shared: `docs/slices/STATUS.md` rows, `docs/slices/README.md` row.

## Done when

README rules, `STATUS.md` rows `done`, the review by `dozer-reviewer` (LAND), then land, 232a before 232b.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
