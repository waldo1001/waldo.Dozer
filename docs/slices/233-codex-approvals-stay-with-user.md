---
slice: 233
title: Codex approvals stay with the user
parts: 233
owns.233: tests/codexApprovalsReviewer.test.ts
edits.233: src/main/sessions/codex/threadParams.ts, src/main/sessions/codex/runner.ts, scripts/probe-codex.ts, tests/codexRunner.test.ts, tests/codexSetup.test.ts, docs/CODEX-FACTS.md, docs/codex-protocol/**, DECISIONS.md
---

# Slice 233: Codex approvals stay with the user

`now`: it lands before PR #179 (Codex 0.178.0 -> 0.180.0) is merged. Depends on: nothing. Decisions: 80, 629, 676, 677, 689, 973, 2013, 2600-2614, and
P1-P5 below (decisions 2645-2649: P1 = 2645, P5 = 2649). Owns: see the frontmatter.

## Goal

A Codex session keeps sending every approval request to Dozer's card, also on Codex 0.180.0 and later, where upstream change
[#68884](https://github.com/openai/codex/pull/68884) makes Codex's own auto reviewer decide approvals of a `workspace-write` thread that names
no reviewer. Dozer names the reviewer `user` on every `thread/start` and `thread/resume`. The no-login probe checks this on every bump, and a
session warns once if Codex ever reviews an approval by itself anyway.

Out of scope: the Codex 0.180.0 bump itself (PR #179); any UI for Codex's auto review (`thread/approveGuardianDeniedAction`,
`thread/guardianReview`); a live probe of an escalation (P3); the stray `@openai/codex-darwin-x64` line in the lock root `dependencies` that
`scripts/bump-agents.mjs` writes.

## Verified against the code (2026-12-24, main 0e8a3ae)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Dozer's Workspace mode is `workspace-write` + `on-request`; Read only, Plan are `read-only` + `on-request`; a chat is `read-only` + `never` | `src/main/sessions/codex/threadParams.ts:21-33`, `sandboxModeFor` :38-40 | Only Workspace is eligible for auto review upstream, but the reviewer is pinned in every mode (P1) |
| `thread/start` sends `{ cwd, sandbox, approvalPolicy }` plus setup params, model and dynamic tools; no reviewer | `runner.ts:387` (`common`), `startThread` :400-417 (three `thread/start` calls) | `common` gets `approvalsReviewer` once; all three calls spread it |
| `thread/resume` sends `{ threadId, cwd, sandbox, approvalPolicy, ...setupParams(), initialTurnsPage? }`; no reviewer | `runner.ts:420-436` (`resumeThread`) | Add `approvalsReviewer` here too |
| No `approvalsReviewer`, `guardian` or `autoApprovalReview` anywhere in `src/` or `tests/` | `grep -rnE 'approvalsReviewer\|guardian\|autoApprovalReview' src tests` (no hit) | New field, new notification |
| Notifications go through `onNotification`; an unknown method falls to `default: break` and on to `translateNotification` | `runner.ts:653-728` | The new case goes in this switch |
| Session notices: `host.notice(level, text)` with exported `*_NOTICE` constants | `runner.ts:85-101`, `:412`; test rig collects `log.notices` (`tests/codexRunner.test.ts:86, :103`) | New exported constant `AUTO_REVIEW_NOTICE` |
| The fake records thread requests as `threads.threadStarts` / `threads.threadResumes` and can `notify(method, params)` | `tests/fakes/fakeCodex.ts:20, :106`; `tests/codexRunner.test.ts:151, :198` | Unit tests need no fake change |
| `tests/codexRunner.test.ts:151` compares the first `thread/start` with `toEqual({ cwd, sandbox, approvalPolicy })` | file:line | That line gains `approvalsReviewer: 'user'` (exact match, so it fails Red first) |
| 0.180.0: when no reviewer is configured, the default is `AutoReview` if provider `openai` on the default or an OpenAI endpoint, `Feature::GuardianApproval` on, the approval policy routes to Guardian, and the effective permissions are `workspace-write`; otherwise `User` | `gh pr diff 68884 --repo openai/codex`, `codex-rs/core/src/config/mod.rs` (+`use_guardian`); upstream tests: empty config -> `AutoReview`, `approvals_reviewer = 'user'` -> `User` | Dozer's Workspace mode with a ChatGPT login is exactly the eligible case |
| `guardian_approval` is `Stage::Stable`, `default_enabled: true` in both 0.178.0 and 0.180.0 | `codex-rs/features/src/lib.rs` at tags `rust-v0.178.0` (:2442-2445) and `rust-v0.180.0` (:2661-2665) | The flip in 0.180.0 is only the reviewer default |
| Wire values: `ApprovalsReviewer` = `"user"` \| `"auto_review"` (alias `"guardian_subagent"`) | `codex-rs/app-server-protocol/src/protocol/v2/shared.rs:302-307` at `rust-v0.180.0` | Dozer sends the literal `'user'` |
| `ThreadStartParams.approvals_reviewer` and `ThreadResumeParams.approvals_reviewer` exist (optional), and both responses carry `approvals_reviewer` (required), in 0.178.0 and in 0.180.0 | `v2/thread.rs` at `rust-v0.178.0` :104, :228, :459, :518; at `rust-v0.180.0` :105, :236, :467, :526 | The change works on main's 0.178.0 and on 0.180.0; the probe can read the effective reviewer from the `thread/start` answer without a login |
| Auto review announces itself as `item/autoApprovalReview/started` and `item/autoApprovalReview/completed` | `v2` `common.rs:2209-2210` at `rust-v0.180.0` | The two methods of P2 |
| The no-login probe runs in the bump workflow for every Codex bump; a failing fatal check makes the bump PR a draft | `.github/workflows/agents-bump.yml:131-133`; `scripts/agents-pr.mjs:157`; `check(name, ok, detail, fatal = true)` in `scripts/probe-panel-common.ts:259` | D-16 fatal guards every future bump |
| Default mode starts thread/starts on scratch `work` without a login (D-6, D-8); D-11 counts threads; D-14 stops the servers | `scripts/probe-codex.ts:283-337, 404-412, 414-421` | D-16 and D-17 go after D-11 and before D-14 |
| The bump autopilot's Codex protocol diff (2605) does not see #68884: the `ApprovalsReviewer` doc text and the thread params are identical in 0.178.0 and 0.180.0; only the default in `codex-rs/core` changed | `v2/shared.rs:296-301` and `v2/thread.rs` at both tags (same text); decision 2614: `probe-codex.ts` default mode is a merge gate of a Codex bump | Without D-16 a bump like #179 could pass every gate of 2602 and merge without waldo; D-16 makes it fail |
| A bump PR is a draft only when a check, the probe or the claude tripwire fails, since slice 86 | `scripts/agents-pr.mjs:157` (blame: 064c7e9 / e78d81d, 2026-11-18), decision 973 | Decision 2013's "always drafts" is wrong; corrected by P5 |

## Behaviour

B1. `src/main/sessions/codex/threadParams.ts` exports `CODEX_APPROVALS_REVIEWER = 'user' as const` and
`threadModeParams(mode: CodexRunMode): ThreadModeParams`, which returns `{ sandbox: sandboxModeFor(mode), approvalPolicy:
paramsForMode(mode, '', null).approvalPolicy, approvalsReviewer: CODEX_APPROVALS_REVIEWER }` for every mode (`workspace`, `readOnly`,
`plan`, `chat`).

B2. `runner.ts` `ensureThread` builds `common` as `{ cwd: summary.projectPath, ...threadModeParams(mode) }`, so all three `thread/start`
calls of `startThread` carry `approvalsReviewer: 'user'`. `resumeThread` sends `{ threadId, cwd, ...threadModeParams(mode),
...setupParams(), ...(page ? { initialTurnsPage: page } : {}) }`. No other field changes; nothing goes on the command line or into a file
(decision 80).

B3. `runner.ts` exports `AUTO_REVIEW_NOTICE = 'Codex decided an approval by itself instead of asking you. Tell the Dozer developers.'`.
In `onNotification`, after the thread filter, the methods `item/autoApprovalReview/started` and `item/autoApprovalReview/completed`, on
their first arrival in the runner's lifetime (a `let autoReviewWarned = false` in the runner's closure), call `log('warn', 'codex', 'auto
approval review seen', { method })` and `host.notice('warn', AUTO_REVIEW_NOTICE)`; later ones of either method do nothing more. Then the
switch returns (they produce no event). A notification of another thread is dropped before this, as today.

B4. `scripts/probe-codex.ts`, default mode, after D-11 and before D-14, on the `main` server:
- **D-16** (fatal): `thread/start` with `{ cwd: work, ...threadModeParams('workspace') }`. PASS when the answer's `approvalsReviewer` is
  `'user'`. Label `D-16 thread/start with Dozer's Workspace params keeps approvals with the user`, detail `approvalsReviewer <value>`. An
  RPC error is a FAIL with `errText(e)`.
- **D-17** (not fatal): `thread/start` with `{ cwd: work, sandbox: 'workspace-write', approvalPolicy: 'on-request' }` (no reviewer). Always
  PASS when answered; label `D-17 Codex's own reviewer default for workspace-write (info)`, detail `approvalsReviewer <value>`. An RPC
  error is a non-fatal FAIL with `errText(e)`.

B5. `docs/CODEX-FACTS.md` gets one fact under the slice 68a paragraph: "**Approvals reviewer (slice 233).** Since 0.180.0 (#68884) a
`workspace-write` thread on the OpenAI endpoint without `approvalsReviewer` defaults to `auto_review` (Codex's own reviewer decides
approvals, announced as `item/autoApprovalReview/started|completed`); `guardian_approval` is on by default (Stable) in 0.178.0 and 0.180.0.
Dozer sends `approvalsReviewer: 'user'` on every `thread/start` and `thread/resume`; both versions accept it and answer it back. Probe D-16
checks it, D-17 prints Codex's own default."

## Interfaces

```ts
// src/main/sessions/codex/threadParams.ts (additions)
export const CODEX_APPROVALS_REVIEWER = 'user' as const
export interface ThreadModeParams {
  sandbox: 'workspace-write' | 'read-only'
  approvalPolicy: 'on-request' | 'never'
  approvalsReviewer: typeof CODEX_APPROVALS_REVIEWER
}
export function threadModeParams(mode: CodexRunMode): ThreadModeParams

// src/main/sessions/codex/runner.ts (addition)
export const AUTO_REVIEW_NOTICE = 'Codex decided an approval by itself instead of asking you. Tell the Dozer developers.'
```

## Decisions

Followed: 80 (nothing secret on argv; the field rides on stdin), 629 as corrected by 676 (edit in the folder, ask for the rest; no network
for commands), 677 (the card's buttons), 689 (extra access declined with a notice; nothing leaves the folder unasked), 973 (a bump PR is a
draft only on a failed check).

Asked of waldo, 2026-12-24:

- P1 Pin the reviewer: Dozer sends `approvalsReviewer: 'user'` on every `thread/start` and `thread/resume`, in every Codex mode; the
  Codex 0.180.0 bump (PR #179) is merged only after this lands. (waldo: "Fix first, then merge")
- P2 Auto review seen anyway: a warn notice once per runner, `Codex decided an approval by itself instead of asking you. Tell the Dozer
  developers.`, plus a warn log line. (waldo: "Warn notice once")
- P3 No live probe of an escalation; D-16 plus the existing S-5 cover it. (waldo: "No live check")
- P4 Probe: D-16 fatal (Dozer's params answer `user`; it is part of the Codex merge gate of 2614), D-17 informational (Codex's own default). (waldo: "D-16 fatal + D-17 info")
- P5 Decision 2013 is corrected: the bump bot's PRs are drafts only when a check, the probe or the tripwire failed (decision 973); a green
  one is judged like any other PR. At release its text "the bump bot's (`app/github-actions`) PRs are always drafts and are taken as they
  are" becomes "the bump bot's (`app/github-actions`) PRs are drafts only when a check failed (decision 973); a green one is judged", with
  "corrected by Claude, 2026-12-24 (P5 of slice 233)" in its Who column. (waldo: "Correct 2013 wording")

Nothing visible to the user (waldo, 2026-12-24).

## Tests (Red first)

New file `tests/codexApprovalsReviewer.test.ts` (uses the `rig()` pattern of `tests/codexRunner.test.ts` via `tests/fakes/codexHarness.ts`):

1. `threadModeParams` for each of `workspace`, `readOnly`, `plan`, `chat` -> `approvalsReviewer` is `'user'`; `sandbox`/`approvalPolicy` equal
   `sandboxModeFor(mode)` / `paramsForMode(mode, '', null).approvalPolicy`.
2. Rig in Workspace mode, `send(text('hi'))` -> `threads.threadStarts[0].approvalsReviewer === 'user'`.
3. Rig in Read only mode, `send` -> `threads.threadStarts[0]` matches `{ sandbox: 'read-only', approvalsReviewer: 'user' }`.
4. With the link tools on (the harness of `tests/codexLinksManager.test.ts`), the first turn -> the `thread/start` with `dynamicTools`
   carries `approvalsReviewer: 'user'`.
5. Same harness, the fake's `thread/start` handler throwing `RpcError(-32600, ...)` when `dynamicTools` is present (as in
   `tests/codexLinksManager.test.ts:141-155`) -> the second `thread/start` (no `dynamicTools`) carries `approvalsReviewer: 'user'`.
6. Rig with `summary.codexThreadId: 'thr-9'`, `send` -> `threads.threadResumes[0]` matches `{ threadId: 'thr-9', approvalsReviewer: 'user' }`.
7. Running turn, fake `notify('item/autoApprovalReview/started', { threadId: 'thr-1', turnId, ... })` then `.../completed` then `.../started`
   again -> `log.notices` holds exactly one `{ level: 'warn', text: AUTO_REVIEW_NOTICE }`, and no event was emitted for them.
8. Fake `notify('item/autoApprovalReview/started', { threadId: 'other' })` -> no notice.

Edited: `tests/codexRunner.test.ts:151` expects `{ cwd: '/tmp/project', sandbox: 'workspace-write', approvalPolicy: 'on-request',
approvalsReviewer: 'user' }` (fails before B2).

**Mutation:** in `threadModeParams`, return `approvalsReviewer` only when `mode === 'workspace'` -> test 3 fails (and test 1 for
`readOnly`, `plan`, `chat`).

## Smoke

1. `npm run typecheck && npm test && npm run build`.
2. The no-login probe on main's Codex with a scratch home, from the worktree:
   `S=$(mktemp -d /tmp/codex-probe-XXXX) && node_modules/.bin/rolldown scripts/probe-codex.ts --platform node --format cjs --file out/probe/codex.cjs && node out/probe/codex.cjs "$S"`.
   Look for `PASS  D-16 ...  (approvalsReviewer user)` and a `D-17` line (on 0.178.0 it should print `approvalsReviewer user`); exit 0.
3. `DOZER_HOME=$(mktemp -d) scripts/smoke.sh` passes (test copy, fake SDK).

Never the real `~/.codex`: the probe refuses a home outside the temp dir (`checkCodexScratch`).

Manual steps for waldo: none for this slice. For PR #179 afterwards: update the branch from main, CI reruns (the bump CI's probe now runs
D-16 on 0.180.0 and must PASS, D-17 should print `auto_review`), then the three live probes of the PR checklist.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: `tests/codexApprovalsReviewer.test.ts`.
Edits (one concern each): `src/main/sessions/codex/threadParams.ts` (B1), `src/main/sessions/codex/runner.ts` (B2, B3),
`scripts/probe-codex.ts` (B4), `tests/codexRunner.test.ts` (line 151), `tests/codexSetup.test.ts` (its four exact `thread/start`
expectations gain `approvalsReviewer: 'user'`; added at landing), `docs/CODEX-FACTS.md` (B5),
`docs/codex-protocol/**` (re-pinned at 0.178.0: B3 handles `item/autoApprovalReview/*`, so decision 2636's scope now reaches nine Guardian types). Shared: `DECISIONS.md` (P1-P5 numbers
and the 2013 correction, done at release by the spec session), `docs/slices/STATUS.md` (the row).

## Done when

README rules, the `STATUS.md` row `done`, a LAND from `dozer-reviewer`, then land on main; then PR #179 is updated from main and its CI is
green with D-16 passing on 0.180.0.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (Codex facts come from the 0.178.0/0.180.0 sources cited above and go into CODEX-FACTS by B5; D-16 proves them live in the probe.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
