---
slice: 245
title: Leftovers of the bump loop, the landing check, watch texts and tests under load
depends: 235, 236, 242
owns.245: tests/bumpLoopLeftovers.test.ts
edits.245: .claude/agents/dozer-coder.md, .claude/skills/dev-loop/SKILL.md, .claude/skills/github-watch/SKILL.md, .claude/skills/github-watch/pr-flow.md, .github/workflows/agents-bump.yml, docs/ci-runner.md, tests/copilotHandover.test.ts, tests/githubWatchConflicts.test.ts, tests/smokeRestart.test.ts
---

# Slice 245: leftovers of the bump loop

Queued. Depends on: 235 (it edits the same watch skill and conflict test), 236, 242 (done). Runs beside 244. Decisions: 2038, 2112, 2600-2604, 2655, 2670-2672, 2691-2693.
Written with waldo on 2026-12-27, from the reviews of slices 236, 242 and 234 and from CI on main during the dev loop of 2026-12-26.

## Goal

Four small things the dev loop of 2026-12-26 left behind: the last check before a merge also looks at the Codex protocol check, no text sends waldo to
live probes that no longer exist, and two causes of a random red CI go. Out of scope: any app code, making the tests themselves faster, and the
rules of the merge gate.

## Verified against the code (2026-12-27, origin/main e070948e)

| Fact | Where (file:line, command) | Consequence |
|---|---|---|
| dozer-slice step 7.4 waits for `codex-protocol` on a PR that changes one of five paths | `.claude/skills/dozer-slice/SKILL.md:103-107` | The rule exists; the two other texts must point to it. |
| The coder's own landing step names only `CI` and calls it the only CI gate | `.claude/agents/dozer-coder.md:27-30` | Rule 1. |
| The session's check right before `gh pr merge --admin` reads only the `CI` entry | `.claude/skills/dev-loop/SKILL.md:79` | `--admin` skips a red check, so this is the last place to see it. Rule 2. |
| The bump PR body has no list of live probes any more | slice 242, `tests/agentsPrBodyLanding.test.ts` | Three texts of the watch and two others are wrong. |
| Those texts | `.claude/skills/github-watch/SKILL.md:89`, `pr-flow.md:50`, `:82`; `.github/workflows/agents-bump.yml:6`; `docs/ci-runner.md:100-101` and the line `Per bump PR: do the checklist in its body` | Rules 3 to 7. |
| The watch judges a bump only when the autopilot left it, or when there is no fresh `autopilot.md` | `.claude/skills/github-watch/SKILL.md:71` | The reason to show is the `pr-<n> left <reason>` line of `.dozer-watch/autopilot.md`. |
| `tests/githubWatchSkillCommands.test.ts:145` wants `gh pr merge` in the `READY` row, and three places in all that name it | same file, `:122-145` | The command stays in the row. |
| `afterEach` of `tests/copilotHandover.test.ts` failed on Windows with `ENOTEMPTY` | `tests/copilotHandover.test.ts:29`; CI Windows run 51964364223 | Rule 8. `tests/archiveCopy.helpers.ts:19` already deletes with retries. |
| Two tests of `conflicts (rules 4 to 9)` hit the 30 s limit, and T15c took 51.1 s against 50 s | CI run 51938105425 on main; `vitest.config.mts` (`testTimeout: 30_000`); `tests/smokeRestart.test.ts:57`, `:64`, `:160` | Rules 9 and 10. |
| `tests/githubWatchFix.test.ts` gives tests of the same kind 120 s | `:412` and seven more | The same value here. |
| The app of T15c sleeps 120 s, so a script that holds the reader open would last that long | `tests/smokeRestart.test.ts`, T15c | Every new limit there stays under 120 s, so T15c still finds that. |

## Behaviour

1. **`.claude/agents/dozer-coder.md`, step 6.** After `` `bucket` `pass`) `` comes `and, on a PR that changes Codex code or the pin, for the check `codex-protocol` too (dozer-slice, step 7.4)`,
   and `the `CI` wait before it is the only CI gate` becomes `these waits are the only gate`.
2. **`.claude/skills/dev-loop/SKILL.md`, row ``coder `ready to merge <url>` ``.** After the check of the `CI` entry:
   `; when `gh pr diff <n> --name-only` names one of the paths of dozer-slice step 7.4, the entry named `codex-protocol` of `gh pr checks <n> --json name,bucket` must be `pass` too`. Not `pass`: the coder gets "land" again.
3. **`.claude/skills/github-watch/SKILL.md`, the need of a verdict.** `the text naming the live probes of the PR body` becomes
   `the text naming why the autopilot left it (pr-flow.md, "Bump PRs")`.
4. **`.claude/skills/github-watch/pr-flow.md`, the row `READY`.** Its text becomes
   `read why the autopilot left it: <reason>; then reply merge <k>: node scripts/github-watch.mjs merge check pr-<n> and the card gh pr merge <n> --rebase --admin --match-head-commit <head>`.
   Under the table: `` `<reason>` is what follows `pr-<n> left` in `.dozer-watch/autopilot.md`; without such a line it is `the autopilot has not judged it`. ``
5. **`pr-flow.md`, point 4 of V2 (bump only).** The part `, and waldo's live check on a test copy stays as it is` goes; the sentence ends after `below`.
6. **`.github/workflows/agents-bump.yml`, the header.** `waldo runs the live checks on a test copy and merges: nothing reaches the app without his merge and a release.` becomes
   `bump-merge.yml merges a PR when every gate holds (decisions 2600-2604), any other waits for waldo: nothing reaches the app without a release.` Comment only.
7. **`docs/ci-runner.md`, "Agent bumps".** `Nothing reaches the app until waldo merges and releases (decision 6).` becomes
   `Nothing reaches the app before a merge (by bump-merge.yml when every gate holds, else by waldo) and a release (decisions 6, 2600-2604).`
   `Per bump PR: do the checklist in its body, merge, release with ...` becomes `Per bump PR: nothing by hand. The bump autopilot starts the merge; a PR it leaves waits for waldo, with the reason.`
8. **`tests/copilotHandover.test.ts:29`.** `rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })`.
9. **`tests/githubWatchConflicts.test.ts`.** The group `conflicts (rules 4 to 9)` gets `{ timeout: 120_000 }`.
10. **`tests/smokeRestart.test.ts`.** The limit of one script run goes from 60 to 100 s, the group from 90 to 115 s, and T15c expects less than 90 s instead of 50 s. Its two comments say the new numbers.
11. **`tests/smokeRestart.test.ts`, `target()`** (review round 1). The process sleeps 120 s, not 60 s. It must outlive the 100 s limit of one script run, else T14
    can pass although the script stopped nothing.

## Interfaces

None.

## Decisions

Follows 2038, 2112, 2600-2604, 2655, 2670-2672. Answered by waldo, 2026-12-27:

- **P1** (decision 2691) The cleanup holds four things: the Codex check at landing, the outdated texts, the random Windows failure and the time limits.
- **P2** (decision 2692) The next step of a bump the watch judges `READY` names why the autopilot left it, then the merge reply. Rejected: only the merge reply.
- **P3** (decision 2693) The limits: 120 s per test for the conflict tests; 100 s, 115 s and 90 s in `tests/smokeRestart.test.ts`. A test that really hangs fails that much later.

## Tests (Red first)

`tests/bumpLoopLeftovers.test.ts` (new; reads the files as text, runs on every platform):

- `.claude/agents/dozer-coder.md`, step 6, holds `codex-protocol`; it no longer holds `is the only CI gate`.
- the row of dev-loop that starts with ``| coder `ready to merge`` holds `gh pr diff <n> --name-only` and `codex-protocol`, both before `gh pr merge <n>`.
- no file under `.claude/skills/github-watch/`, not `agents-bump.yml` and not `docs/ci-runner.md` matches `/live probes? |live checks?|do the checklist in its body/`, except `never runs a live probe` in `agents-bump.yml`.
- the `READY` row of `pr-flow.md` holds `read why the autopilot left it: <reason>` and `gh pr merge <n>`; the file holds `the autopilot has not judged it`.
- `tests/githubWatchSkillCommands.test.ts` and `tests/codexProtocolPrGate.test.ts` pass unchanged.

Rules 8 to 11 change limits only: the changed test files pass, and no other assertion in them changes.
(review round 1) Proof of rule 11: with the `kill "$RPID"` line of `scripts/smoke.sh` replaced by `sleep 65`, T14 fails; the script is restored afterwards.

Mutation: put `the text naming the live probes of the PR body` back in the watch skill; the third test fails.

## Smoke

None: texts and tests.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/bumpLoopLeftovers.test.ts`; edits the files of `edits.245`, each only for the rules above.

## Done when

README rules, the STATUS row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing needs SDK, CLI or Electron behaviour that is not recorded.
- [x] The smoke section touches nothing real.
