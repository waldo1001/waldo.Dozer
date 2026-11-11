---
slice: 59
title: Skip a question by writing
parts: 59
depends: 07, 32
owns.59: scripts/probe-skip-question.ts, tests/sessionsSkipQuestion.test.ts, tests/chatSkipQuestion.test.ts
edits.59: src/main/sessions/manager.ts, src/main/sessions/permissions.ts, src/renderer/src/chat/Composer.tsx, src/renderer/src/chat/QuestionCard.tsx, src/renderer/src/chat/answers.ts
---

# Slice 59: Skip a question by writing

`now`, released by waldo 2026-11-09. Depends on: 07 (question card), 32 (composer drafts, decision 130), both done. Decisions: 21, 80, 114, 130;
540-548 (P1-P9 below, in order).
Owns: `scripts/probe-skip-question.ts`, `tests/sessionsSkipQuestion.test.ts`, `tests/chatSkipQuestion.test.ts`.

## Goal

When Claude asks a question (an `AskUserQuestion` card) and you'd rather not answer, you type a message in the composer and send it. The
question is declined, its card reads **Skipped**, and your message reaches Claude in the same turn. Today main refuses it, and the composer
shows `Not sent: Session cannot handle "send" while waiting`.

Out of scope: tool permission cards and the plan card (ExitPlanMode). They keep blocking the composer, as decision 130 says. Also out of
scope: keeping text typed in a card (decision 126), a confirm step, and any change to the Stop button.

## Verified against the code (2026-11-09, 9aacbd7)

| Fact | Where | Consequence |
|---|---|---|
| `send` runs the state machine before doing anything else | `src/main/sessions/manager.ts:420` `transition(live.summary.status, 'send')` | That call has to become conditional when the session is `waiting` |
| `send` has no `waiting` source | `src/shared/sessionState.ts:26` | The error text in the screenshot is `InvalidTransition` (`sessionState.ts:20`). The table stays unchanged: main first leaves `waiting` through `permission_answered` |
| The renderer shows a refusal as `Not sent: <error message>` and restores the message | `src/renderer/src/chat/drafts.ts:118`; decision 130 | A new refusal text only has to be the `Error` message |
| The composer only blocks for `waitingKind === 'permission'` | `src/renderer/src/chat/Composer.tsx:43` | It is already enabled while a question waits; only the placeholder changes |
| Placeholder | `Composer.tsx:170` | B6 adds the question case |
| `waitingKind` is the kind of the OLDEST pending request | `manager.ts:1443-1446` `waitingKindOf` | A newer permission behind a question leaves the composer enabled, so main must refuse it (B3) |
| Pending requests of a session, oldest first | `src/main/sessions/permissions.ts:100` `broker.pending(sessionId)` | B2 checks every one of them |
| A `deny` answer is sent as `{ behavior: 'deny', message: note }`, without `interrupt` | `permissions.ts:26-27` `toResult` | The keep-turn path (B4) needs no SDK option that isn't recorded |
| `cancelAll` denies WITH `interrupt: true` | `permissions.ts:105-115` | Used only by the fallback (B9) |
| `answer()` = broker answer + `permission_resolved` event + `afterRequestsChanged` | `manager.ts:436-443` | B4 reuses the same three steps per question |
| `afterRequestsChanged` moves `waiting` to `working` once nothing is pending, and clears `needsMeSince` | `manager.ts:1431-1440` | Needs me and the Dock badge drop on their own |
| `send` while `working` is allowed and the message is queued | `sessionState.ts:25-26`, `manager.ts:1211-1224` `beginTurn` pushes to `live.queue` | After B4 the message goes in through the existing path |
| `stop()` = `denyPending` + `staleResults += 1` + `run.interrupt()` + `apply('interrupt')` | `manager.ts:445-459` | B9 follows this order |
| `PermissionAnswer` deny variant is `{ kind: 'deny'; note?: string }` | `src/shared/contracts.ts:315` | B1 adds an optional `skipped?: true` (add-only) |
| Resolved question card label: `answers?.[q] ?? (answer === null ? 'Not answered' : 'Dismissed')` | `src/renderer/src/chat/QuestionCard.tsx:98` | B7 moves this into a pure function in `answers.ts` |
| Dev fake SDK: a question turn, after a deny, yields `The user did not answer.` and ends successfully | `src/main/sessions/devFakeSdk.ts:475-500` | The smoke can run fully on the dev fake |
| Test fake SDK triggers `canUseTool` like the SDK does | `tests/fakes/fakeSdk.ts:54-60` | Manager tests use the real broker |
| What the real CLI does with a user message pushed after a deny without interrupt, while the turn runs | NOT in `docs/SDK-FACTS.md` | Probe P-A is step 1 (P5, P6) |
| Live probe pattern: `--live <configDir> <work>`, refuses with `CLAUNES_AGENTS_SESSION=1` or `CLAUDECODE`, scratch paths only | `scripts/probe-panel-context.ts:1-31`, `scripts/probe-panel-common.ts` | P-A follows it |

## Behaviour

**B1 The skip answer** (`src/main/sessions/manager.ts`, a module constant):

```ts
export const SKIP_NOTE = 'The user chose not to answer this question and sent a message instead; read it next.'
const SKIP_ANSWER: PermissionAnswer = { kind: 'deny', note: SKIP_NOTE, skipped: true }
```

`toResult` (`permissions.ts`) ignores `skipped`, so Claude gets `{ behavior: 'deny', message: SKIP_NOTE }`.

**B2 When sending skips.** In `SessionManager.send`, after `refusedCommand` and `assertNotHandingOver` and before anything is awaited:

- If `live.summary.status === 'waiting'`: `pending = this.broker.pending(id)`.
  - Any pending request whose `toolName !== 'AskUserQuestion'` → throw B3.
  - Otherwise (one or more, all questions) → `skip = true`. Do not call `transition` here.
  - `pending` is empty (should not happen) → fall through to `transition(...)`, which throws as before.
- Any other status → `transition(live.summary.status, 'send')` as today.

**B3 Refusal text** when a permission is pending: `throw new Error('Answer the permission request above first.')`. The composer shows
`Not sent: Answer the permission request above first.` and keeps the message (decision 130).

**B4 Skipping (keep-turn path)**, after `buildUserMessage` and `assertNoHandoverSince`, before `ensureRun`. The message is built first,
so a failing attachment never declines a question:

1. If `skip`: read `pending = this.broker.pending(id)` again.
   - Any non-question → throw B3.
   - For each pending question, oldest first: `this.broker.answer(r.id, SKIP_ANSWER)` and
     `this.append(live, { type: 'permission_resolved', requestId: r.id, answer: SKIP_ANSWER })`. Then `this.afterRequestsChanged(live)`
     once (status `waiting` → `working`, `needsMeSince` null).
   - If nothing is pending any more (the turn ended while the files were read), nothing is declined.
2. Then `transition(live.summary.status, 'send')` (throws as before for a status `send` cannot leave), and the rest of `send` runs as
   today (`ensureRun`, title rule, `beginTurn`).

**B5 Several questions in one card** (one `AskUserQuestion` with several `questions[]`): one request, one deny, and every question in it
reads Skipped (B7).

**B6 Composer placeholder** (`Composer.tsx:170`): `blocked` → `'Answer the permission card first'` (unchanged); else
`waitingKind === 'question'` → `'Answer above, or write to skip the question'`; else as today. A pure helper
`composerPlaceholder(waitingKind: WaitingKind | null, placeholder?: string): string` in `Composer.tsx` (exported) returns this.

**B7 Resolved card label** (`answers.ts`):
`export function questionOutcome(answer: PermissionAnswer | null, question: string): string`:
- `answer.kind === 'answer'` with a string in `answers[question]` → that string
- `answer === null` → `'Not answered'`
- `answer.kind === 'deny' && answer.skipped === true` → `'Skipped'`
- else → `'Dismissed'`

`QuestionCard.tsx:98` renders `questionOutcome(answer, q.question)`.

**B8 Persistence.** The `permission_resolved` event carries `skipped`, like every other field, wherever the event log is stored or
restored. Nothing else to do: a restored older log without the field reads `Dismissed`.

**B9 Fallback (only if probe P-A fails, P6).** The coder records the result in `docs/SDK-FACTS.md` and replaces B4.1 with:
`skip` → for each pending question, in this order: `this.broker.cancelAll(id, SKIP_NOTE)` (deny with interrupt), append
`permission_resolved` with `SKIP_ANSWER` for each request it returns, `live.staleResults += 1`, `await live.run?.interrupt()` (log a
failure as `stop()` does), `this.apply(live, 'interrupt')` (`waiting` → `idle`), `live.summary.needsMeSince = null`. Then step 2 as in B4
(idle → working, a new turn). Every other rule (B1-B8) stays. The test lines for B4 change to assert `interrupt: true` and one stale
result; note this in STATUS.

## Probe P-A (step 1, before Green)

`scripts/probe-skip-question.ts`, following the `probe-panel-context.ts` pattern (rolldown build to `out/probe/skip-question.mjs`,
refuses inside a session, scratch paths only, prints structure only):

`node out/probe/skip-question.mjs --live <configDir> <work> [model]` (model `haiku` by default). Prompt: "Use the AskUserQuestion tool
to ask me whether I prefer tea or coffee, then reply with one word." When the `AskUserQuestion` request arrives, `canUseTool` resolves
with `{ behavior: 'deny', message: SKIP_NOTE }` FIRST, and only then pushes the user message
`"Ignore that; reply with the single word PINEAPPLE."` onto the prompt queue. That is the manager's order in B4 (deny, then
`beginTurn`). Every other tool is denied.

PASS (exit 0), strict rule (waldo 2026-11-09, review of 59): no `result` with `is_error`, an assistant text containing `PINEAPPLE` arrives
BEFORE the first `result`, and the run has exactly ONE `result` (after the first the probe waits 20 s for a second one). Two or more results
is a FAIL and fallback B9 applies (P6). Reason: if the CLI ends the question turn with its own result and answers the pushed message as a
second turn, the first `turn_result` moves the session to idle, and the reply then runs with no Stop button, its tool permissions
auto-denied ("The session is not running") and its `turn_result` dropped. The deny and the push happen in the same synchronous tick
(deferred resolved, then pushed), the manager's order. It prints the message types in order and the number of `result` messages either way.
FAIL exits 1.
Without a login (no `--live`) it exits 2 with `needs --live on a logged-in Test-* account`.

The coder writes and builds the probe, codes B1-B8 against the fakes, then **parks the part as `blocked (probe P-A needs waldo)`**
with the build and run command. waldo runs it. PASS → record it in SDK-FACTS ("A user message pushed after a deny without interrupt is
answered in the same session, verified by slice 59 P-A") and land after review. FAIL → B9, record it, review, land; no new round with
waldo (P6).

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
| { kind: 'deny'; note?: string; /** Slice 59: declined because the user sent a message instead. */ skipped?: true }

// src/main/sessions/manager.ts
export const SKIP_NOTE: string

// src/renderer/src/chat/answers.ts
export function questionOutcome(answer: PermissionAnswer | null, question: string): string

// src/renderer/src/chat/Composer.tsx
export function composerPlaceholder(waitingKind: WaitingKind | null, placeholder?: string): string
```

## Decisions

Followed: 21 (deny), 80 (no secrets in argv; the probe passes no MCP config), 114 (probe stub or live discipline), 126, 130 (refusal
shown as `Not sent:` with the message restored; amended by P1 for questions only).

- **P1** Mechanism: sending while a question waits dismisses the card and keeps the turn. The question is denied without interrupt
  and the message goes into the running turn. (waldo, "Dismiss card, keep turn")
- **P2** Scope: AskUserQuestion cards only. Permission and plan cards keep blocking (decision 130). (waldo)
- **P3** The dismissed card reads `Skipped`, through `skipped: true` on the deny answer. Other denies keep `Dismissed`. (waldo)
- **P4** Placeholder while a question waits: `Answer above, or write to skip the question`. (waldo)
- **P5** A question plus a pending permission: refuse with `Answer the permission request above first.` and nothing gets declined. (waldo)
- **P6** Probe P-A fails → the coder builds the fallback B9 (deny with interrupt, then a new turn) without asking again. (waldo)
- **P7** Deny text: `The user chose not to answer this question and sent a message instead; read it next.` (waldo)
- **P8** The coder writes the probe; waldo runs it live on a `Test-*` account. The part parks as `blocked (probe P-A needs waldo)`
  before landing. (waldo)
- **P9** One part. (waldo)

## Tests (Red first)

`tests/sessionsSkipQuestion.test.ts` (temp `CLAUNES_HOME`, `tests/fakes/fakeSdk.ts`, the harness in `tests/fakes/sessionsHarness.ts`):

- T1 session waits on one AskUserQuestion; `send(id, 'other topic')` → the `canUseTool` promise resolves `{ behavior: 'deny', message: SKIP_NOTE }` without `interrupt`; status `working`; `needsMeSince` null.
- T2 same setup → the event log holds `permission_resolved` with `{ kind: 'deny', note: SKIP_NOTE, skipped: true }` BEFORE the `user_message` with `text: 'other topic'`; the run's prompt queue received the message.
- T3 two pending AskUserQuestion requests → both are resolved with the skip answer; one `user_message`.
- T4 an AskUserQuestion (oldest) plus a Bash permission pending → `send` rejects with `Answer the permission request above first.`; both requests still pending; status `waiting`; no `user_message`.
- T5 only a Bash permission pending → `send` rejects with `Answer the permission request above first.` (B2), not `InvalidTransition`.
- T6 waiting on a question, `send` with an attachment `buildUserMessage` rejects (a missing picked file) → rejects; the question is still pending (B4 ordering).
- T7 waiting on a question, `/clear` → rejects with the refused-command text, and the question is still pending.
- T8 status `idle`, `send` → unchanged behaviour (regression: one `user_message`, status `working`).

`tests/chatSkipQuestion.test.ts` (pure):

- T9 `questionOutcome({ kind: 'deny', note: SKIP_NOTE, skipped: true }, 'Q')` → `'Skipped'`.
- T10 `questionOutcome({ kind: 'deny', note: 'Interrupted by the user' }, 'Q')` → `'Dismissed'`; `questionOutcome(null, 'Q')` → `'Not answered'`.
- T11 `questionOutcome({ kind: 'answer', updatedInput: { answers: { Q: 'Tea' } } }, 'Q')` → `'Tea'`.
- T12 `composerPlaceholder('question')` → `'Answer above, or write to skip the question'`; `composerPlaceholder('permission')` → `'Answer the permission card first'`; `composerPlaceholder(null, 'What should Claude do?')` → that text; `composerPlaceholder(null)` → `'Reply to Claude, or drop files here'`.

**Mutation:** in `send`, move the skip block (B4.1) before `buildUserMessage`. T6 must fail.

## Smoke

`scripts/smoke.sh` with a scratch `CLAUNES_HOME` (set on the launch command), the dev fake SDK and a `Test-Skip` profile:

1. New session, send `please ask a question`. The fake shows the Flavour card, and the composer placeholder reads `Answer above, or write to skip the question`.
2. Type `never mind` and send. The card collapses to `Flavour  Which flavour should the fake pick?  Skipped`, the fake replies `No answer, so I will skip it.`, then `never mind` is handled as the next message. No `Not sent:` line appears.
3. Send `please ask a question` again and answer `Vanilla`. The card reads `Vanilla` (regression).
4. Send `please ask a question`, then Stop. The card reads `Dismissed` (regression).

Stop only the smoke's own pid.

### Manual steps for waldo

- M1 (blocking, P8): build and run probe P-A from a normal Terminal on a logged-in `Test-*` account in a scratch `CLAUNES_HOME`. Use the
  command the coder parks with, for example
  `node out/probe/skip-question.mjs --live <scratch>/accounts/<id>/claude <scratch-work>`. Report PASS or FAIL to the coder.

## Files

Owned: `scripts/probe-skip-question.ts`, `tests/sessionsSkipQuestion.test.ts`, `tests/chatSkipQuestion.test.ts`.

Edits, one concern each:
- `src/main/sessions/manager.ts`: `SKIP_NOTE`, `SKIP_ANSWER`, the skip branch in `send` (B2-B4; B9 only on probe FAIL).
- `src/main/sessions/permissions.ts`: none expected; `toResult` must keep ignoring `skipped` (touch it only if the type change requires it).
- `src/renderer/src/chat/Composer.tsx`: `composerPlaceholder` and its use at line 170.
- `src/renderer/src/chat/QuestionCard.tsx`: line 98 uses `questionOutcome`.
- `src/renderer/src/chat/answers.ts`: `questionOutcome`.
- `src/shared/contracts.ts` (shared, add-only): `skipped?: true` on the deny variant.
- `docs/SDK-FACTS.md` (shared): the P-A result.

## Done when

Tests T1-T12 are green, the mutation kills T6, typecheck and build are clean, the smoke steps pass, P-A has been run by waldo and
recorded, `claunes-reviewer` returns LAND, and the STATUS row is `done`.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
