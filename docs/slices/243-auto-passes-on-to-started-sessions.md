---
slice: 243
title: Auto passes on to linked and operator-started sessions
depends: 175, 212
owns.243: tests/startedSessionsAuto.test.ts
edits.243: src/main/sessions/manager.ts, src/main/sessionLinks/server.ts, tests/linkedSessionsServer.test.ts, tests/nestedServer.test.ts, tests/linkedSessionsProviders.test.ts, docs/user/linking-sessions.md, docs/user/operators.md, CHANGELOG.md
---

# Slice 243: Auto passes on to linked and operator-started sessions

Queued. Depends on: 175 (linked sessions, done), 212 (operator reach, done). Decisions: 586 (nested takes the parent's mode), 1975 (when a
linked start skips its card), 2403-2404 (always allow for a space); 2674-2682 (P1-P9 below). Replaces the mode part of 1976 and of 2420; their model part
stays. Owns: see frontmatter.

## Goal

A session in **Auto** that starts a session in another space (`start_session` with a `space`), or an operator in **Auto** that starts one in one of
its spaces (`start_in_space`), opens it in Auto too. Today both always open in default mode, so work handed on by an Auto session stops at the
first permission card.

Out of scope: nested sessions (they already take the parent's mode, decision 586); the built-in Dozer chat and the sessions it starts (it can never
be in Auto, decision 1708 stands); schedules and their modes; the model of the new session (the profile's); passing on **Allow everything for this
session** or any other grant; sessions that are already open; the renderer.

## Verified against the code (2026-12-26, commit 2b875f75)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A nested session already gets `permissionMode: p.permissionMode` | `src/main/sessions/manager.ts:1983`; test `tests/nestedManager.test.ts:151` | `startNested` is not touched. |
| `startLinked` passes the literal `permissionMode: 'default'`, and its card says `in default mode` | `manager.ts:2085`, `:2035` | Both change (B2). |
| `startFromOperator` does the same | `manager.ts:2213`, `:2160` | Both change (B3). |
| `startFromAssistant` does the same, for the built-in Dozer chat; a chat starts in `default` and `setPermissionMode` refuses a chat | `manager.ts:3555`, `:3540`; `:717`, `:1066` | Not touched: that starter is never in Auto. |
| In `startLinked` and `startFromOperator` one `decisionReason` serves both the card and the auto-allowed line | `manager.ts:2035-2060`, `:2160-2177` | Changing that one string covers starts with and without a card. |
| `starter.summary` is the live object; `setPermissionMode` and a mode reported by the CLI both write `live.summary.permissionMode` | `manager.ts:1061-1071`, `:2952-2957` | Reading it again after the card gives the mode of that moment (B1.3). |
| A Codex or Copilot session stores `permissionMode: 'default'`; its own mode is `codexMode` or `copilotMode` | `manager.ts:562-571` | Reading `permissionMode` alone keeps every Codex and Copilot starter in default (P5); no provider check is needed. |
| `resolveTarget` accepts only profiles on a Claude or Local model account | `src/main/assistant/targets.ts:16-21` | The new session always has a Claude permission mode. |
| `startSession` uses `request.permissionMode` before the profile's default mode | `manager.ts:571` | The explicit value wins, as today. |
| `NewSessionRequest.permissionMode` is already offered in Auto: the profile's default mode, the mode menu and a schedule can all start a session in Auto on any model | `manager.ts:571-572`, `:634`; `src/shared/contracts.ts:174`, `:568` | No new SDK behaviour, so no probe. |
| What Auto cannot check becomes a card (`askWhenAutoModeCannotCheck`, set for every session); on a Local model profile with **Run without asking in Auto** it runs unchecked | `manager.ts:2813`, `:2839-2840`, `:937-944`; `docs/SDK-FACTS.md` "Auto mode without its safety check" | Nothing to add; P7 accepts it for a target profile with that switch. |
| **Allow everything for this session** is kept per session id | `manager.ts:2840` (`uncheckedGrants.has(summary.id)`) | It does not pass on to the new session. |
| The tool description says `in default mode`; two tests pin it | `src/main/sessionLinks/server.ts:46`; `tests/linkedSessionsServer.test.ts:59`, `tests/nestedServer.test.ts:47` | Changes with both tests (B4). |
| Codex and Copilot have their own copy of that description | `src/main/sessions/codex/linkTools.ts:76-77` | Stays as it is: for those starters `in default mode` remains true (P5). |
| The description of `start_in_space` names no mode | `src/main/operators/reach/server.ts:22-23` | Stays as it is. |
| The guide says `in default mode` for both starts | `docs/user/linking-sessions.md:20`, `docs/user/operators.md:30` | Both sentences change. |
| A guide page has at most 12000 characters; `operators.md` has 11901 | `tests/userGuide.test.ts` (size test); `wc -m docs/user/operators.md` | The literal sentence below fits (11952); add nothing else to that page. |
| The dev fake SDK starts a linked session with `link <space>\|<title>\|<prompt>` and an operator session with `operator start <space>\|<title>\|<prompt>` | `src/main/sessions/devFakeSdk.ts:596`, `:461` | The smoke needs no new fake command. |

## Behaviour

### B1 The rule (`src/main/sessions/manager.ts`)

1. New module function `startedMode`, right after `assertOffered` (`:473`), not exported:
   starter in `auto` gives `auto`; every other mode (`default`, `acceptEdits`, `plan`, `dontAsk`) gives `default`.
2. It reads only `permissionMode`, never `codexMode` or `copilotMode`: a Copilot starter in Autopilot gives `default`, and so does every Codex
   starter.
3. The mode is read twice: once for the card text (`shown`, before the card or the auto-allowed line is made) and once at the start. The new session
   runs in Auto only when both are `auto`; otherwise in `default`. So it is never looser than the card said, nor than its starter at that moment.
4. The rule is the same for every starter (an ordinary session, a nested session, a scheduled run, an operator's conversation or run) and for every
   target profile: another account, or a Local model profile, also one with **Run without asking in Auto**.
5. A session started in Auto this way is itself a starter in Auto: what it starts follows the same rule.

### B2 Linked sessions (`startLinked`)

1. `const shown = startedMode(starter.summary)` just before `decisionReason` (`:2035`).
2. `decisionReason` becomes, with `<mode>` = `shown`:
   `Starts the linked session "<title>" on the profile <profile> (<account label>), in <space path>, in <mode> mode. It runs on that subscription, and this session may read it afterwards.`
   So the words are exactly `in auto mode` or `in default mode`.
3. The start (`:2085`) passes `permissionMode: shown === 'auto' ? startedMode(starter.summary) : 'default'`.
4. When the card shows does not change: the session grant and the account switch skip it inside one account, also for a start in Auto; another
   account always asks (decision 1975).
5. The result text to the starter does not change.

### B3 Sessions an operator starts (`startFromOperator`)

1. The same two edits at `:2160` and `:2213`. `decisionReason` becomes:
   `Starts the session "<title>" for <operator> on the profile <profile> (<account label>), in <space path>, in <mode> mode. It runs on that subscription, and <operator> may read it afterwards.`
2. A space with **Always allow** starts without a card, also in Auto, and also when its profile is on another account (decision 2404).

### B4 The tool description (`src/main/sessionLinks/server.ts`)

In `START_DESCRIPTION`, `its own session in that space, in default mode; no message when it ends` becomes
`its own session in that space, in Auto mode when this session is in Auto, else in default mode; no message when it ends`. Nothing else in it changes.

## Interfaces

```ts
// src/main/sessions/manager.ts, module scope, after assertOffered
/** Slice 243 (B1): a linked or operator-started session takes Auto over from its starter, and no other mode. A Codex or Copilot starter stores `default` here. */
function startedMode(starter: Pick<SessionSummary, 'permissionMode'>): 'auto' | 'default' {
  return starter.permissionMode === 'auto' ? 'auto' : 'default'
}
```

No change to `src/shared/contracts.ts`, the database, the IPC or the renderer.

## Decisions

Followed: 586, 1708 (the built-in Dozer chat), 1975, 2127 and 2235-2245 (Auto without its check), 2403-2404. Amended: 1976 and 2420, mode part only.

- **P1** (decision 2674) Which starts: linked sessions and sessions an operator starts; one rule for both (waldo).
- **P2** (decision 2675) Which modes: only Auto. A starter in any other mode opens a session in default mode, as before (waldo).
- **P3** (decision 2676) Another account: the same rule; the card says the mode (waldo).
- **P4** (decision 2677) Starts without a card: the account switch, **Allow for this session** and an operator's **Always allow for this space** also cover a start in
  Auto (waldo). Accepted cost: a misled Auto session can open another Auto session in another space unseen.
- **P5** (decision 2678) Copilot's Autopilot is not Auto, and Codex has no such mode: those starters keep opening sessions in default mode (waldo).
- **P6** (decision 2679) The starter's mode changes while the card is open: Auto only when the card said `in auto mode` and the starter is still in Auto at the
  start (waldo).
- **P7** (decision 2680) A Local model target: the same rule, also with **Run without asking in Auto** on its profile (waldo). Accepted cost: a checked Auto session
  can open one whose actions run unchecked.
- **P8** (decision 2681) The texts of B2, B3, B4 and of "User guide and changelog" (waldo).
- **P9** (decision 2682) One part (waldo, with the release).

## Tests (Red first)

`tests/startedSessionsAuto.test.ts` (new; fake SDK, temp folders, `Test-*` names). Copy the local helpers it needs from
`tests/linkedSessionsManager.test.ts` (`setup`, `settle`, `runOf`, `linkedOf`, `link`) and `tests/reachStart.test.ts` (`setup`, `start`). The starter is
started with `permissionMode` in `h.manager.start(...)`; its mode is changed with `h.manager.setPermissionMode(id, mode)`.

Linked:
- T1: account switch on, starter in `auto`, `startLinked` in space B → no waiting card (`autoAllowed: 'account'`), its `decisionReason` contains `, in auto mode. `, the child's `permissionMode` is `auto` and `runOf(h, child.id).options.permissionMode` is `auto`.
- T2: starter in `auto`, space C on another account → a card with the exact B2.2 text in auto mode for `Test-On-Beta (Test-Beta)`; `allow_once` → the child runs on `b1` in `auto`.
- T3 (`it.each` over `default`, `acceptEdits`, `plan`, `dontAsk`): starter in that mode → `decisionReason` contains `, in default mode. ` and the child is in `default`.
- T4: account switch off, starter in `auto`, card open; `setPermissionMode(starter, 'default')`, then `allow_once` → the child is in `default`.
- T5: account switch off, starter in `default`, card open; `setPermissionMode(starter, 'auto')`, then `allow_once` → the child is in `default`.
- T6: target profile with `defaultPermissionMode: 'acceptEdits'`: starter in `auto` → child `auto`; starter in `default` → child `default`.
- T7: `startScheduledRun` of a schedule with `permissionMode: 'auto'`, then `startLinked` from the run → child `auto`.
- T8: starter in `auto` starts a nested session, and that nested session calls `startLinked` → the linked child is in `auto`.
- T9: target profile on a Local model account (`provider: 'local'`, as in `tests/sessionsLocal.test.ts`) with `autoWithoutAsking: true`, starter on Claude in `auto` → child `auto`.

Operator:
- T10: starter in the operator's folder in `auto`, `startFromOperator` → a card with the exact B3.1 text in auto mode for `Tank`; `allow_once` → child `auto`.
- T11: the same with **Always allow** set on the space → no waiting card, `autoAllowed: 'space'`, its `decisionReason` contains `, in auto mode. `, child `auto`.
- T12: the starter goes from `auto` to `default` while the card is open, then `allow_once` → child `default`.

Edited:
- `tests/linkedSessionsProviders.test.ts`, new test: a Copilot starter started with `copilotMode: 'autopilot'` calls `start_session` with a space → the card's `decisionReason` contains `, in default mode. ` and the child is in `default`.
- `tests/linkedSessionsServer.test.ts` and `tests/nestedServer.test.ts`: the pinned description gets the text of B4.
- Stay green without an edit: `tests/linkedSessionsManager.test.ts`, `tests/reachStart.test.ts`, `tests/sessionsAssistantActions.test.ts`, `tests/nestedManager.test.ts`, `tests/userGuide.test.ts`.

**Mutation:** in `startLinked`, pass `permissionMode: shown` instead of reading the mode again → T4 fails.

## Smoke

```
S=$(mktemp -d)
DOZER_HOME=$S/home DOZER_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333   # scratch --user-data-dir, DOZER_TEST_COPY=1, hidden window
```

Set `DOZER_HOME` on the launch command itself; restart with `SMOKE_RESTART=<pid>`; stop only the smoke's own pid. Profile `Test-A`, two scratch
folders as spaces.

1. A session in space 1, mode menu on **Auto**. Send `link <space 2>|Linked|hello`: the card says `in auto mode`. **Allow once**: the session `Linked`
   opens in space 2 and its mode menu shows **Auto**.
2. Set the first session to **Ask**, send `link <space 2>|Second|hello`: the card says `in default mode`, and `Second` shows **Ask**.
3. Back to **Auto**, send `link <space 2>|Third|hello`; while the card is open set the session to **Ask**, then **Allow once**: `Third` shows **Ask**.
4. An operator `Test-Op` with space 2 on its list, a conversation in **Auto**, `operator start <space 2>|Check|hello`: the card says `in auto mode`.
   **Always allow for this space**: `Check` shows **Auto**. Send it again with the title `Check 2`: no card, and `Check 2` shows **Auto**.

No manual steps for waldo.

## User guide and changelog

`docs/user/linking-sessions.md`, step 4: `It shows up as its own session in that space, in default mode, with a block saying which session started it.`
becomes
`It shows up as its own session in that space, with a block saying which session started it. It runs in Auto when the starting session is in Auto, and else in default mode; the card says which.`

`docs/user/operators.md`, section Spaces and schedules: `on that space's own profile and in default mode, and it may read that session afterwards.` becomes
`on that space's own profile, in Auto when the operator's conversation is in Auto and else in default mode, and it may read that session afterwards.`

`CHANGELOG.md`, under `## Unreleased`:

```
- A session that a session or an operator in Auto starts in one of your spaces now runs in Auto too, instead of asking for each step.
```

## Files

- Owns `tests/startedSessionsAuto.test.ts`.
- Edits `src/main/sessions/manager.ts` (`startedMode`, two lines each in `startLinked` and `startFromOperator`), `src/main/sessionLinks/server.ts`
  (`START_DESCRIPTION`), `tests/linkedSessionsServer.test.ts`, `tests/nestedServer.test.ts`, `tests/linkedSessionsProviders.test.ts`,
  `docs/user/linking-sessions.md`, `docs/user/operators.md`, `CHANGELOG.md`.
- Shared: the `docs/slices/STATUS.md` row; in `docs/DEVELOPMENT.md` the two paragraphs `Linked sessions (slice 175a, ...)` and
  `Operator reach, main process (slice 212a, ...)` each get the sentence `A starter in Auto opens it in Auto (slice 243).`

## Done when

README rules, the `STATUS.md` row, the review by `dozer-reviewer` (LAND), then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
