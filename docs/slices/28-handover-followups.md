---
slice: 28
title: Account handover follow-ups (send race, failed first fork)
parts: 28a, 28b
depends: 22
notWith: 27, 29
owns.28a: tests/handoverSendRace.test.ts
edits.28a: src/main/sessions/manager.ts, README.md, docs/slices/STATUS.md, docs/slices/README.md
owns.28b: scripts/probe-failed-fork.ts, tests/handoverRetry.test.ts
edits.28b: src/main/sessions/manager.ts, src/main/sessions/singleton.ts, tests/handoverManager.test.ts, tests/handoverSendRace.test.ts, docs/SDK-FACTS.md, README.md, DECISIONS.md, docs/slices/STATUS.md, docs/slices/README.md
---
# Slice 28: Account handover follow-ups (send race, failed first fork)

`queued`: P1-P7 decided as recommended (decision 105); 28a released, 28b blocked on M1 (probe P-C). Never in parallel with 29 or 27. Depends on: 22 (22a `a1bb9e0`/`707f5be`, 22b `2feca80`, both on main). Decisions: 43, 65,
76, 80, 86, 90, 91. Two slices, in order, both main process only: **28a** the send race (no probe, can start once released),
then **28b** the failed first fork (blocked on probe P-C, run by waldo as M1). Owns: see "Files".

## Goal

Closes the two open main-process follow-ups of slice 22 (`docs/slices/STATUS.md`, row 22). Afterwards (28a) a message whose
attachments are still being read while a whole handover of its session completes is refused instead of re-opening the Done source
on the account that ran out; and (28b) a continuation whose first turn on the new account fails (login expired after the check,
process died) can be retried by sending again: the retry forks the copied conversation again when the new account has no
transcript of the continuation yet, and the user is told so. Today that retry resumes a transcript that does not exist.

**Out of scope, by name:** any renderer change (no retry button; P5); re-copying the source transcript on retry (P2); marking a
failed continuation Done when the source is handed over again (P7); the probe of slice 22's M2/M3; the preview-versus-notice bytes
(already handled by 22b, `model.ts` comment); slice 29's history loading for continuations; any change to `copy.ts`, `source.ts`,
`targets.ts`, the archive or the database schema.

## Verified against the code (2026-11-05, commit `17053bb`; no file under `src/`, `tests/` or `scripts/` changed up to `823087b`)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `send` checks `assertNotHandingOver` (251), the transition (252), awaits `buildUserMessage` (253), checks again (254), `ensureRun` when no run (256), checks again (257), then `beginTurn` | `src/main/sessions/manager.ts:249-261` | 28a reads an epoch before 253 and compares it at 254 and 257 |
| `continueOnAccount` sets `handingOver = true` (459) and resets it in `finally` (463); a second check in `send` therefore passes once a handover has completed | `manager.ts:454-465`, `assertNotHandingOver` at `403-405` | The flag alone cannot catch a handover that started and ended inside `send`'s await: the race of follow-up 2 |
| `send` is a valid transition from `done` (`done: 'working'`), so a resumed Done source runs again | `src/shared/sessionState.ts:26` | Without 28a the raced send resumes the source on its exhausted account; comparing status before/after misses a handover of an already `done` source (the source stays `done`, `handOver` only marks it when `canTransition`, `manager.ts:543`) |
| The source is marked Done and gets its notice in `handOver` step 6 | `manager.ts:542-550` | 28a raises the epoch there (success only, P1) |
| A handover that fails leaves the source sendable again (existing test) | `tests/handoverManager.test.ts` "is possible again after a handover that failed" (`it` at line 327) | P1: a failed handover must not raise the epoch |
| `LiveSession` is built at three places: `start` (199-229), `handOver` (501-533), `rehydrate` (920-932) | `manager.ts` | New fields `handoverEpoch` (28a) and `forking` (28b) are initialised at all three |
| `launch` deletes `started` as soon as `sdk.start` returns (617), before any message; it is kept only when `accountFor`, `getProfile` or `sdk.start` throws (584, 579-583, 611-616) | `manager.ts:573-625` | STATUS row 22 says the continuation "keeps `started: false` … so a retry forks again": true only for a throw before the process exists. Once the process started, `started` is gone and persisted by `beginTurn`'s `publish` |
| Proof of the bug: temp test (created and deleted again) — continuation, `send`, run emits `systemInit`, `resultError(['Failed to authenticate'])`, `end()`, then `send` again | `npm test -- tests/zzTmpSpec27.test.ts` (2026-11-05): received `{ status: 'error', started: 'absent', resume: <newId>, fork: null }`, notices: the copy notice and `The login of this profile has expired…` | The retry resumes `<newId>`, which has no transcript if the fork never wrote one: the continuation is unrecoverable from the UI |
| Launch options: `...(resume ? { resume: summary.id } : summary.continuedFromId ? { resume: summary.continuedFromId, forkSession: true, sessionId: summary.id } : { sessionId: summary.id })`; `resume` comes from `ensureRun` as `started !== false` | `manager.ts:608`, `556-562` | 28b replaces the condition by a fork decision that also covers `resume === true` for a continuation |
| `onTurnResult`: stale results return early (726-729); success clears `usageLimit` (730-733); auth failure text reports (734); `turn_failed` applied (735-737) | `manager.ts:723-747` | 28b hooks the failed-fork handling after the state update, never for a stale result |
| `pump` after the stream ends: returns if the run was replaced (663), else `process_exited` and the notice `The Claude Code process ended before the turn finished.` | `manager.ts:650-675` | A fork whose process dies without a result is handled there; a `closeRun` from 28b makes `pump` return at 653/663 without a second notice |
| `closeRun` tolerates `run === null` (queue close, run files removed, `close()` only when a run exists) | `manager.ts:790-802` | 28b calls it only when `live.run` is set anyway |
| `reportAuthFailure` writes `The login of this profile has expired. Log in again from Needs me, then send your message again.` | `manager.ts:763-773` | The 28b notice comes in addition and says what "send again" will do for a continuation |
| `handoverCheck` blocks with `The transcript of this session is gone from its account and the archive has no copy, so it cannot be continued elsewhere.` when `locate` finds nothing | `manager.ts:419-428` | For a continuation that never got its transcript that text is misleading; 28b gives it its own reason |
| `HandoverDeps { listProfiles, listAccounts, locate, copy }`; built in `singleton.ts:90-101` and in tests only at `tests/handoverManager.test.ts:39` and `:155` | `manager.ts:60-67`; `grep -rln "HandoverDeps\|handover: {" tests src` | 28b adds a required `transcriptExists`; those two test sites gain `transcriptExists: async () => true` |
| `findTranscript(configDir, projectPath, sessionId)` finds `<configDir>/projects/<slug>/<id>.jsonl` (slug candidates, then every folder), `undefined` when absent; read-only | `src/main/archive/sessionEnd.ts:73-95` | The singleton wires `transcriptExists` on it |
| A successful fork writes the whole conversation into `<newId>.jsonl` with the new `sessionId` | `docs/slices/29-session-history.md:45` (read-only check on waldo's Mac); SDK-FACTS P-A (`docs/SDK-FACTS.md:330-332`): `<fixedId>.jsonl` exists only in the target | A continuation whose own transcript exists can be resumed |
| NOT recorded anywhere: what a fork leaves on disk when its first turn fails (no file, the full conversation, or a partial file without the history) | `docs/SDK-FACTS.md` (sections at 174-186, 313-337) | Probe P-C is step 1 of 28b |
| Fake SDK: `FakeRun.emit`, `end()`, `close()` sets `closed = true` and ends the stream; `runs[n].options` | `tests/fakes/fakeSdk.ts:16, 48-49, 86-88` | Tests drive the fork run and check `closed` |
| Harness `createHarness(profiles, accounts, extra)` passes `extra.handover`; `flush()` | `tests/fakes/sessionsHarness.ts:94-136` | New test files build their own small setup with it |
| `buildUserMessage` is a direct import of `./attachments` in the manager (no seam) | `manager.ts:32`, `src/main/sessions/attachments.ts:123` | 28a's race test holds it with `vi.mock(…, importOriginal)` in its own test file |
| The renderer already offers a new handover from a Done source (`handoverButtonState` enabled for `done`) and a `Continued from` link on a continuation | `src/renderer/src/handover/model.ts:5-9`, `tests/handoverModel.test.ts:21`; `src/renderer/src/overview/SessionView.tsx:92-93` | No renderer change is needed for "a new handover" (P5) |
| Slice 27 (usage meter, released, decision 104) adds one line each in `launch` (after 618-625), at the end of `pump` (664), in `closeRun`, `onRateLimitEvent` and `onTurnResult` (after `denyPending`), and one dep line in `singleton.ts` | `docs/slices/27-usage-meter.md:40-44, 137` | The same functions as 28b (and `send`'s neighbourhood): 28 never runs in parallel with 27; the second to land re-reads `manager.ts` |
| Slice 29 (released, decision 101) edits `send`, `start`, `rehydrate` in `manager.ts` and says it must not run in parallel with the 22 follow-ups; slice 24a adds one word (`export`) to `assertNotSourceDir` | `docs/slices/29-session-history.md:3, 32, 323`; `docs/slices/24-terminal.md:46, 482` | 27 never in parallel with 26; 24a's one-word edit merges trivially |

## Probes (28b, step 1, before any 28b production code)

**P-C, a fork whose first turn fails.** New script `scripts/probe-failed-fork.ts` (28b owns it), modelled on
`scripts/probe-account-handover.ts` (same bundling lines in its header, same `run()` helper shape, `buildSessionEnv` for each
account, never prints tokens, account or organisation ids). Needs two logged-in `Test-*` accounts in a scratch Claunes home, so
**waldo runs it** (M1); the coder writes it, bundles it once to check it compiles, and stops 28b there.

Usage line: `node out/probe/failed-fork.mjs <configDirA> <configDirB> <work> [model]` (model default `haiku`).

1. A: a new session in `<work>/cwd`, prompt `Remember the codeword <8 random hex chars>. Reply only OK.`; `PASS  A: turn succeeds`.
2. Copy `<id>.jsonl` and the `<id>/` folder (when present) from A's `projects/<slug>/` to B's same slug; refuse when anything exists there.
3. B, failing: `resume: <id>`, `forkSession: true`, `sessionId: <fixedId = randomUUID()>`, env = B's `buildSessionEnv(...)` plus
   `ANTHROPIC_API_KEY: 'sk-ant-api03-claunes-probe-invalid'` (an API key outranks the login, `docs/SDK-FACTS.md:30-35`; it is not a
   real key), prompt `What is the codeword?`. Checks: `PASS  B1: the failing fork ends with an error result` (a `result` with
   `is_error: true`, or the stream ends without a success). Prints `note  B1 first error: <first 120 chars of errors[0] or the thrown message>`.
   Then prints exactly one of `note  B1 <fixedId>.jsonl absent` or `note  B1 <fixedId>.jsonl present: <n> lines, <k> of <m> source uuids`
   (the `uuid`s of A's `user`/`assistant` lines that also occur in the file).
4. B, retry exactly as 28b does it: when the file is absent, the same fork options (without the bad key); when present,
   `resume: <fixedId>` without `forkSession`. Checks: `PASS  B2: retry succeeds`, `PASS  B2: retry answers the codeword`,
   `PASS  B2: <fixedId>.jsonl exists only in B`, `PASS  A: transcript byte-identical`.
5. Exit 1 on any FAIL. Record the lines under "P-A and P-B" in `docs/SDK-FACTS.md` as "P-C (slice 28b)".

If B2 fails (in particular: present but the retry does not know the codeword), **stop 28b** and report to waldo; do not design
around it (same rule as decision 91, P9). The note `B1 … present` without the source uuids is that case.

## Behaviour

### 28a: a send that races a completed handover

1. **A1 Epoch field.** `LiveSession.handoverEpoch: number` (`manager.ts`), `0` at all three construction sites (`start`,
   `handOver`'s continuation, `rehydrate`). In memory only (a restart ends every in-flight send anyway).
2. **A2 Raise.** In `handOver`, immediately before `sourceLive.summary.usageLimit = null` (step 6, today line 542):
   `sourceLive.handoverEpoch += 1`. Only on success (P1); a handover that throws leaves it unchanged.
3. **A3 Check.** `send` (`manager.ts`):
   ```ts
   const live = this.require(id)
   this.assertNotHandingOver(live)
   transition(live.summary.status, 'send')
   const epoch = live.handoverEpoch
   const built = await buildUserMessage(id, text, attachments)
   this.assertNoHandoverSince(live, epoch) // replaces the check at today's 254
   const wasEmpty = live.summary.started === false
   if (!live.run) await this.ensureRun(live)
   this.assertNoHandoverSince(live, epoch) // replaces the check at today's 257
   ```
   `private assertNoHandoverSince(live: LiveSession, epoch: number): void` first calls `assertNotHandingOver(live)` (unchanged
   text), then throws `new Error('This session was continued on another account while your message was being prepared. Send it in the new session.')`
   when `live.handoverEpoch !== epoch`. Nothing else in `send` changes; the refusal happens before `ensureRun` (no process) or
   before `beginTurn` (no `user_message`, status unchanged).

### 28b: a continuation whose first turn fails

4. **B1 New dep.** `HandoverDeps.transcriptExists(account: Account, projectPath: string, sessionId: SessionId): Promise<boolean>`
   (required). Singleton (`src/main/sessions/singleton.ts`, inside `handover: { … }`):
   `transcriptExists: async (account, projectPath, sessionId) => (await findTranscript(account.configDir, projectPath, sessionId)) !== undefined`,
   import `findTranscript` from `'../archive/sessionEnd'`. Read-only; writes nothing (decisions 62, 63, 69).
5. **B2 Fork decision.** New `private async forkPlan(live: LiveSession, account: Account, resume: boolean): Promise<boolean>` in
   `manager.ts`, called in `launch` right after `live.summary.accountId = account.id` (before `loginShellPath`, so a throw leaves
   no run files). Rules, first match wins:
   1. `!summary.continuedFromId` → `false`.
   2. `!resume` (first launch, `started === false`) → `true` (as today).
   3. `this.deps.handover` absent → `false` (today's behaviour: resume own id).
   4. `await transcriptExists(account, summary.projectPath, summary.id)` → `false` (resume own id; the fork already wrote it).
   5. `await transcriptExists(account, summary.projectPath, summary.continuedFromId)` is false → throw
      `new Error(\`The copy of “${sourceTitle}” is gone from ${account.label}, so this session cannot take over its conversation. Open “${sourceTitle}” and continue it on another account again.\`)`.
   6. Otherwise → notice `info` `This account has no transcript of this session yet, so the conversation is forked again from “${sourceTitle}”.` and `true`.

   `sourceTitle` = `this.deps.repository.get(summary.continuedFromId)?.title ?? 'the earlier session'`. The options spread at today's
   line 608 becomes `...(fork ? { resume: summary.continuedFromId, forkSession: true, sessionId: summary.id } : resume ? { resume: summary.id } : { sessionId: summary.id })`.
   After `sdk.start` returns: `live.forking = fork`.
6. **B3 Forking flag.** `LiveSession.forking: boolean`, `false` at the three construction sites. Cleared (`false`) in `onTurnResult`
   when `event.success` (next to `staleResults = 0`).
7. **B4 A failed fork turn.** `onTurnResult`: right after the `staleResults` block (so a stale result never counts), compute
   `const forkFailed = !event.success && live.forking`. Call `if (forkFailed) this.onForkFailed(live)` at both exits that follow:
   before the `return` of the `canTransition` check, and after the final `this.publish(live)` (before `notifyFirstTurn`, which only
   runs on success anyway).
   `pump`: in the end-of-stream branch, after `this.apply(live, 'process_exited')` and its notice, when `live.forking` →
   `this.onForkFailed(live)`.
8. **B5 `private onForkFailed(live: LiveSession): void`.** `live.forking = false`; `if (live.run) this.closeRun(live)` (P4: the next
   send starts a new process, so B2 decides again from the disk); notice `warning`:
   `The first turn on ${accountLabel} failed. Send your message again to retry: if this account has no transcript of this session yet, the conversation is forked again from “${sourceTitle}”. Or open “${sourceTitle}” and continue it on another account.`
   with `accountLabel` = `getAccount(summary.accountId)?.label ?? 'this account'` and `sourceTitle` as in B2; then `publish`.
   Status is whatever `onTurnResult`/`pump` set (`error`); `usageLimit` untouched.
9. **B6 Preview of an unfinished continuation.** `handoverCheck`: when `locate` returns `undefined` and `summary.continuedFromId`
   is set, the blocked reason is
   `This session has not taken over its conversation yet. Send a message here to retry, or open “${sourceTitle}” and continue that one on another account.`
   instead of the transcript-gone text. Other sessions keep the old text.
10. **B7 What does not change.** `continueOnAccount`/`handOver` steps 1-5, `copy`, `locate`, the first launch of a continuation
    (still `started: false` → fork), the `started` semantics of decision 76, the database. A stop (`stop()`) during the forking
    first turn makes its error result stale, so B4 does not fire; the process stays and the next send uses it.

## Interfaces

```ts
// src/main/sessions/manager.ts
export interface HandoverDeps {
  // ...listProfiles, listAccounts, locate, copy unchanged...
  /** Slice 28b: whether `<account.configDir>/projects/<slug>/<sessionId>.jsonl` exists. Read-only. */
  transcriptExists(account: Account, projectPath: string, sessionId: SessionId): Promise<boolean>
}

interface LiveSession {
  // ...existing fields...
  /** Slice 28a: raised when a handover of this session completed; `send` refuses when it changed during its awaits. */
  handoverEpoch: number
  /** Slice 28b: the current run forks a continuation and has not finished a turn successfully yet. */
  forking: boolean
}

private assertNoHandoverSince(live: LiveSession, epoch: number): void          // 28a
private async forkPlan(live: LiveSession, account: Account, resume: boolean): Promise<boolean>  // 28b
private onForkFailed(live: LiveSession): void                                    // 28b
```

No change to `src/shared/contracts.ts`, the IPC, the preload or the renderer.

## Decisions

Follows 90 and 91 (handover mechanism, P4 source Done, P8 reuse), 76 (`started` keeps its meaning: never had a process), 65
(`accountFor` still guards every launch), 62/63/69 (the new dep only reads), 80 (no new argv; `--fork-session` is already
classified), 43/86 (workflow). Decided (decision 105), each as its (a) option: P2, P5, P6, P7 by waldo; P1, P3, P4 by Claude as recommended:

- **P1 When the epoch rises.** (a, recommended) Only when a handover succeeds (A2). A send racing a handover that failed then goes
  through, as the existing test "is possible again after a handover that failed" expects, and the refusal text can say what
  happened. (b) In `continueOnAccount`'s `finally` (the reviewer's alternative): also refuses after a failed handover, with a text
  that would be wrong then.
- **P2 What "retry" does.** (a, recommended) Send again; the launch forks again from the copy already in the target account when
  the continuation has no transcript of its own there (B2), and resumes its own transcript when the fork did write one. No new copy:
  the copy from the handover stays (decision 90 never deletes). (b) Re-run `locate` + `copy` before forking again (handles a copy
  someone deleted by hand; P8 makes it safe, costs a second source lookup and code in the launch path). (c) No retry: tell the user
  to hand the source over again.
- **P3 How the manager knows the fork did not happen.** (a, recommended) The disk: the continuation's own `<id>.jsonl` in its
  account (B1, B2.4), no schema change. Residual risk: if that file disappears later (deleted by hand) while the copied source
  stays, the next send forks the old conversation again; the B2.6 notice says so, so it is never silent. (b) Persist a `forkPending`
  flag (contracts field, migration 9, three repository places), cleared on the first successful turn, and fork again only while it
  is set; still needs the disk check of (a) to choose fork versus resume.
- **P4 The process after a failed fork turn.** (a, recommended) Close it (B5), so the retry launches afresh and B2 decides from what
  is on disk. (b) Keep it: the next message goes to the same forked process, whose on-disk behaviour after the failure P-C does not cover.
- **P5 The retry affordance.** (a, recommended) Text only: the B5 notice says to send again or to hand the source over again; the
  composer and the existing `Continued from` link and Done-source button do the rest. No renderer change. (b) A Retry button in the
  notice: needs a new `ChatEvent` action (contract) and a 28c renderer slice.
- **P6 Cut.** (a, recommended) 28a now, 28b after M1 (P-C), sequential (both edit `manager.ts`). (b) One slice that waits for M1.
- **P7 The failed continuation after a new handover of the source.** (a, recommended) Left as it is (idle or error, with its
  notice); the source's `Continued on … →` link points at the newest continuation (`successorOf`). (b) Mark it Done automatically
  during the new handover (touches `handOver`, more to test).

## Tests (Red first)

Every test uses the fake SDK, `createHarness` (in-memory repository, temp run dir) or a temp SQLite file, never `~/.claude`.

**28a**, new file `tests/handoverSendRace.test.ts`. It holds `buildUserMessage` with
`const gate = vi.hoisted(() => ({ hold: undefined as Promise<void> | undefined }))` and
`vi.mock('../src/main/sessions/attachments', async (importOriginal) => { const real = await importOriginal<typeof import('../src/main/sessions/attachments')>(); return { ...real, buildUserMessage: async (...a: Parameters<typeof real.buildUserMessage>) => { if (gate.hold) await gate.hold; return real.buildUserMessage(...a) } } })`;
its own `setup()` like `handoverManager.test.ts:33-62` (accounts Alpha `a1`, Beta `b1`; profiles `p1` on a1, `pb` on b1; `locate`
returns a fixed source, `copy` a fixed result, `transcriptExists: async () => true`).

- R1: limited session S (start, `systemInit`, rejected `rateLimitEvent`, `resultError`); set `gate.hold`; `send(S, 'late')` (not
  awaited); `await continueOnAccount(S, 'pb')`; release → the send rejects with `This session was continued on another account while your message was being prepared. Send it in the new session.`; `runs` length 1; S status `done`; no `user_message` with text `late` in `events(S)`.
- R2: S ran one successful turn, then `markDone(S)`; hold; `send(S, 'late')` (done → send is valid); `continueOnAccount(S, 'pb')`
  completes (S stays `done`); release → same rejection; `runs` length 1 (no resume of S).
- R3: hold; `send(S, 'late')`; a `continueOnAccount(S, 'pb')` whose `copy` throws `copy failed` (rejects); release → the send
  resolves; S status `working`; `runs[1].options.resume === S`.
- R4: two sessions S and T on Alpha; hold; `send(S, 'late')`; `continueOnAccount(T, 'pb')` completes; release → S's send resolves,
  S `working`.
- R5: no hold; `send` on an idle session with no handover → resolves (epoch check is no-op).

**Mutation 28a:** in `send`, delete the `assertNoHandoverSince` call after `buildUserMessage` (keep a plain `assertNotHandingOver`
there) → **R2** fails (and R1). Comparing `status` before and after instead of the epoch also fails R2.

**28b**, new file `tests/handoverRetry.test.ts`, same setup but `transcriptExists: async (_a, _p, id) => onDisk.has(id)` with a
`Set` the test controls, initially `{ S }` (the copied source).

- F1: S started on `p1` with first message `build the thing`, `resultSuccess(S)`; C = `continueOnAccount(S, 'pb')`; `send(C, 'go')`; `runs[1]` emits `systemInit(C)`, `resultError(C, ['Failed to authenticate: OAuth session expired and could not be refreshed'])`
  → `runs[1].closed === true`; C status `error`; `events(C)` has a `warning` notice equal to
  `The first turn on Beta failed. Send your message again to retry: if this account has no transcript of this session yet, the conversation is forked again from “build the thing”. Or open “build the thing” and continue it on another account.`
- F2: after F1, `onDisk` without C; `send(C, 'again')` → `runs[2].options` matches `{ resume: S, forkSession: true, sessionId: C }`;
  an `info` notice `This account has no transcript of this session yet, so the conversation is forked again from “build the thing”.`
- F3: after F1, `onDisk.add(C)`; `send(C, 'again')` → `runs[2].options.resume === C`, `forkSession` and `sessionId` undefined; no
  "forked again" notice.
- F4: after F1, `onDisk` empty; `send(C, 'again')` rejects with
  `The copy of “build the thing” is gone from Beta, so this session cannot take over its conversation. Open “build the thing” and continue it on another account again.`;
  `runs` length 2; C status `error`; no `user_message` `again`.
- F5: continuation C; `send(C, 'go')`; `runs[1]` emits `systemInit(C)` then `end()` (no result) → C `error`; exactly one B5 notice;
  then `send(C, 'again')` with C not on disk → `runs[2].options.forkSession === true`.
- F6: continuation C; first turn `resultSuccess(C)`; then `send(C, 'more')` in the same run and `resultError(C, ['boom'])` → no B5
  notice; `runs[1].closed === false`.
- F7: restart. Temp SQLite (pattern of `handoverManager.test.ts:148-176`); manager 1: S, continuation C, `send(C)`, `resultError`
  → persisted C has no `started`. Manager 2 on the same repository, fresh fake SDK, C not on disk: `send(C, 'again')` →
  `runs[0].options` matches `{ resume: S, forkSession: true, sessionId: C }`.
- F8: `transcriptExists: vi.fn(async () => true)`; a plain session (no `continuedFromId`) that finished a turn, `runs[0].end()`, then `send` → the spy was called 0 times;
  `options.resume === id`.
- F9: after F1, `handoverPreview(C)` with `locate` returning `undefined` → `blockedReason` equals
  `This session has not taken over its conversation yet. Send a message here to retry, or open “build the thing” and continue that one on another account.`
- F10: continuation C; `send(C, 'go')`; `stop(C)`; `runs[1]` emits `resultError(C, ['interrupted'])` → no B5 notice; `runs[1].closed === false`.
- Existing `tests/handoverManager.test.ts` stays green with `transcriptExists: async () => true` added at its two `HandoverDeps`
  (lines 39 and 155); no other change to it.

**Mutation 28b:** in `forkPlan`, return `false` at rule 4 regardless of the result (always resume the own id once started) →
**F2** fails (and F5, F7).

## Smoke

Fake SDK, scratch home, test copy. The race and a real failed fork cannot be produced by the dev fake (it writes no transcript and
has one account); they are covered by the tests above and by M2. The smoke shows nothing regressed in sending and in the handover
dialog path:

```sh
H=/tmp/claunes-28-smoke; mkdir -p "$H"     # Each Bash call is a new shell: export does not carry over.
CLAUNES_HOME="$H" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9351
```

Set `CLAUNES_HOME` on the launch command itself: export does not carry over between Bash calls, and a direct launch without a safe home is refused. Restart with `SMOKE_RESTART=<pid>`.

With `scripts/eval-window.mjs 9351 '<expr>'`: create account `Test-A` and profile `Test-One` on it (as in spec 22's smoke), start a
session in a scratch folder (`mktemp -d`), send `hello`, wait 2 s, `window.claunes.sessions.list()` shows it `idle` with `turns: 1` (28a's check passed); send `please hit the usage limit`,
wait 3 s: the text holds `Out of usage on Test-A`; then `window.claunes.sessions.handoverPreview(<id>)` still returns `targets: []`
and the transcript-gone blocked reason (the source is not a continuation). Stop the app by the pid `smoke.sh` printed; never another pid.

### Manual steps for waldo

- **M1 (before 28b codes, blocks 28b only):** run `scripts/probe-failed-fork.ts` (P-C) on two logged-in `Test-*` accounts in a
  scratch home (commands in the script header, same accounts as slice 22's M1 if that home still exists); paste the PASS/FAIL and
  `note` lines for `SDK-FACTS.md`. The probe adds a fake API key to B's process env only; nothing is written to any account except
  what `claude` itself writes in B (the fork transcript).
- **M2 (after 28b):** in a test copy with two logged-in `Test-*` accounts: hand a session over from Test-A to Test-B, log Test-B out
  in the test copy, send `What did we do so far?` → the B5 notice; log Test-B in again, send again → the answer knows the earlier
  turn (and either the "forked again" notice or none, matching P-C's result).

## Files

**28a owns:** `tests/handoverSendRace.test.ts`. **28a edits:** `src/main/sessions/manager.ts` (`LiveSession.handoverEpoch`, its
three initialisers, `assertNoHandoverSince`, `send`, one line in `handOver`).

**28b owns:** `scripts/probe-failed-fork.ts`, `tests/handoverRetry.test.ts`. **28b edits:** `src/main/sessions/manager.ts`
(`HandoverDeps.transcriptExists`, `LiveSession.forking` and its three initialisers, `forkPlan`, `onForkFailed`, `launch`,
`onTurnResult`, `pump`, `handoverCheck`), `src/main/sessions/singleton.ts` (one import, one `transcriptExists` line),
`tests/handoverManager.test.ts` (`transcriptExists: async () => true` at its two `HandoverDeps`), `docs/SDK-FACTS.md` (append
P-C's result under "P-A and P-B").

Shared files, one line each: `docs/slices/STATUS.md` row 28 only; `docs/slices/README.md` row 28 only; `README.md` one line under
the handover text per slice if it describes behaviour (28b: "a failed first turn on the new account can be retried by sending
again"); `DECISIONS.md` the P-numbers waldo releases, appended.

**Never in parallel with** slice 27 (usage meter: one-line hooks in `launch`, `pump`, `closeRun`, `onTurnResult`, `onRateLimitEvent` and a dep in `singleton.ts`, the same functions 28b edits), nor with slice 26 (edits `send`, `start`, `rehydrate`, `launch` neighbourhood in `manager.ts`, and states the
same; whichever lands second re-reads `manager.ts` and re-cites its lines; 29's B7 loads the copied source for an unstarted
continuation, while after 28b a continuation with a failed fork has no `started` flag and no own transcript: 29's loader then
falls to its "not found" path, which is acceptable but must be re-checked by the second to land). May run beside 24a (one-word
`export` on `assertNotSourceDir`), 21b, 24b, 25 (no shared files).

## Done when

Per slice: `npm test`, `npm run typecheck`, `npm run build` pass; the named mutation shown failing its test, then reverted; the
smoke above passed on a test copy; README and the `STATUS.md` row 28 updated; `claunes-reviewer` returns `LAND`; landed on main
with "Slice 28a" / "Slice 28b" in the commit title (decisions 43, 86). 28b additionally needs M1's P-C results in `SDK-FACTS.md`
before its production code starts, and stops (re-spec) if P-C's B2 fails.

## Sonnet-codeable checklist (the spec agent ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every open choice is a `P<n>` with a recommendation, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
