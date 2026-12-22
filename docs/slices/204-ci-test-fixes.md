---
slice: 204
title: CI test fixes - slow watch tests and the midnight usage test
parts: 204
depends:
notWith:
owns.204: tests/githubWatchFix.test.ts, tests/settingsAccountsUsageView.test.ts
---

# Slice 204: CI test fixes - slow watch tests and the midnight usage test

`queued`. Depends on: nothing open. Decisions: 2293-2298 (P1-P6 below). Owns: `tests/githubWatchFix.test.ts`,
`tests/settingsAccountsUsageView.test.ts`.

## Goal

Two tests that fail on CI while the code under test is fine stop failing:

- the GitHub watch tests that run a real install (`fix start`, `fix diff`, `fix push`) in `tests/githubWatchFix.test.ts`, which time out
  at vitest's 30 s limit on GitHub's hosted macOS Intel runner (`CI x64`);
- test 12 of `tests/settingsAccountsUsageView.test.ts`, which fails in the first minute after local midnight on any OS (seen on `CI Windows`).

Test files only: no change to `scripts/github-watch.mjs`, `vitest.config.mts` or any source file.

Out of scope, by name: a test-only switch that skips `npm ci` in `fix start` (P1), splitting test 16 (P1), the other usage tests
(`tests/usageCard.test.ts`, `tests/settingsAccountsUsage.test.ts`: they already use fixed times), and the `continue-on-error` of `CI Windows`.

## Verified against the code (2026-12-22, origin/main 0b525ab)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| vitest's default limit is 30 s per test and per hook | `vitest.config.mts:23-24` (`testTimeout: 30_000`, `hookTimeout: 30_000`) | Unchanged; the slow tests get their own limit (P1) |
| Test 16 "counts attempts: ..." runs five successful `fix start` calls; each makes a checkout and runs `npm ci --no-audit --no-fund` in the sandbox | `tests/githubWatchFix.test.ts:381-411`; `scripts/github-watch.mjs:476-515` (`makeCheckout`, install at line 512) | Its time is clone plus install, five times over |
| Test 16 took 11.8 s on CI (Apple Silicon, run [50930063449](https://github.com/waldo1001/waldo.Dozer/actions/runs/50930063449)); 16.5, 26.5 and 28.0 s when it passed on hosted CI x64 (runs [50925017430](https://github.com/waldo1001/waldo.Dozer/actions/runs/50925017430), [50926693753](https://github.com/waldo1001/waldo.Dozer/actions/runs/50926693753), [50929659922](https://github.com/waldo1001/waldo.Dozer/actions/runs/50929659922)); `Test timed out in 30000ms` (44.9 s) on main 0b525ab (run [50930063403](https://github.com/waldo1001/waldo.Dozer/actions/runs/50930063403)), on `feat/199a-spawn` fc7bfa0 (run [50980763631](https://github.com/waldo1001/waldo.Dozer/actions/runs/50980763631)) and on `feat/loop-202b` (run [50843460739](https://github.com/waldo1001/waldo.Dozer/actions/runs/50843460739)) | the job logs (`gh run view <id> --log`) | A limit of 30 s is too tight on hosted Intel; 120 s leaves room |
| "fix diff prints the patch ..." took up to 22.5 s and "fix push puts one commit ..." up to 18.0 s on hosted CI x64; both start through `started()`, which runs a real `fix start` | run 50930063403; `tests/githubWatchFix.test.ts:516-528` (`started`), `:538`, `:555` | Next in line for the same timeout (P2) |
| The block "fix diff and fix push of a PR (tests 18 and 19)" holds 4 tests (lines 538, 555, 583, 595); "fix push of an issue (test 20)" holds 2 (lines 639, 677) | `grep -n "^  it" tests/githubWatchFix.test.ts` | The 7 tests of P2 |
| vitest 5.1.0: `it(name, fn, timeout)` takes a per-test limit in ms as its third argument | `node -p "require('./node_modules/vitest/package.json').version"`; `tests/terminalPowershellInit.real.test.ts:89` (`}, 120_000)`) | The form this slice uses |
| Test 12 uses `const NOW = Date.now()` and `fetchedAt: iso(-1)` (one minute before NOW), renders `AccountRowUsage` with `nowMs: NOW` in the local time zone, and expects `/title="[^"]*(&#10;\|\n)Updated \d/` | `tests/settingsAccountsUsageView.test.ts:12-23, 35-40` | In the first minute after local midnight, fetchedAt falls on the previous day |
| `updatedText` gives `Updated <time>` on the same local day and `Updated <date> <time>` on another | `src/renderer/src/usage/usageCardRules.ts:5-12` | The other-day form starts with a month name, not a digit, so the regex fails |
| On CI Windows run [50930063408](https://github.com/waldo1001/waldo.Dozer/actions/runs/50930063408) (0b525ab, just after 00:00 UTC) the title read `Updated Dec 21 11:59 PM`; the job reported success because of `continue-on-error` | the job log | Not a Windows bug: the clock of the run |
| `NOW` is also used by test 14 (`UsageRing`, `ringTitle`) and by `iso()` for the reset times | `tests/settingsAccountsUsageView.test.ts:13, 50` | A fixed NOW keeps those tests deterministic too; their assertions do not depend on the date |

## Behaviour

1. **Test 16 (P1).** In `tests/githubWatchFix.test.ts`, the test
   `counts attempts: two starts per run, the third is 10; the fourth attempt of an item is 11; each refusal makes no checkout` (line 381)
   gets the third argument `120_000`: `}, 120_000)` at its end (line 411).
2. **The other install tests (P2).** Every test in the blocks `fix diff and fix push of a PR (tests 18 and 19)` (4 tests, lines 538, 555, 583,
   595) and `fix push of an issue (test 20)` (2 tests, lines 639, 677) gets the same third argument `120_000`. No other test of the file changes.
3. Add one comment line above the `describe` of `fix start (test 16)` (line 325): `// A real fix start runs a clone and npm ci in the sandbox: 12 s on Apple Silicon, up to 45 s on hosted Intel (slice 204), so those tests get 120 s.`
4. **Test 12 (P3).** In `tests/settingsAccountsUsageView.test.ts`, line 12 becomes
   `const NOW = new Date(2026, 10, 25, 12, 0, 0).getTime() // local noon: "one minute ago" is the same local day in every time zone (slice 204)`.
   Nothing else in the file changes: every assertion stays as it is.

## Interfaces

None: test files only.

## Decisions

Followed: 1471 (a slow real test gets its own limit instead of raising the global one, as slice 123 did), 2274 (test 16 was left out of slice 203;
it is this slice), 2278 (nothing in the changelog for a test-only fix).

- P1 (decision 2293): Test 16 gets a limit of its own, 120 s; no split, no switch that skips the install (waldo: "Longer limit").
- P2 (decision 2294): Every test in the file that runs a real install gets the 120 s limit: test 16 "counts attempts" and the blocks "fix diff and fix push of a
  PR (tests 18 and 19)" and "fix push of an issue (test 20)" (waldo: "All install tests").
- P3 (decision 2295): Test 12's clock: NOW becomes a fixed local noon, `new Date(2026, 10, 25, 12, 0, 0).getTime()`; the assertions stay (waldo: "Fixed local noon").
- P4 (decision 2296): One part, one coder, one PR (waldo: "One part").
- P5 (decision 2297): Proof: the PR's `CI`, `CI x64` (hosted) and `CI Windows` runs plus 1 manual hosted `CI x64` run, all with these two files green (for
  `CI Windows`: its log shows `tests/settingsAccountsUsageView.test.ts` passing, since the job hides failures), plus both mutations (waldo: "PR runs + 1 hosted").
- P6 (decision 2298): Nothing in `CHANGELOG.md` or `docs/user` (waldo: "Nothing").

## Tests (Red first)

- Red for test 12: on the unchanged file, add two temporary module-level lines before line 12: `vi.useFakeTimers({ toFake: ['Date'] })` and
  `vi.setSystemTime(new Date(2026, 10, 25, 0, 0, 30))` (30 s after local midnight). `npx vitest run tests/settingsAccountsUsageView.test.ts`: test 12
  must fail with a title `Updated Nov 24 ...` (or the locale's month form). Remove both lines.
- Red for test 16: the recorded hosted failures (runs 50930063403, 50980763631, 50843460739). Locally the file passes in about 12 s per test.
- `tests/githubWatchFix.test.ts`: every test unchanged in setup, call and assertions; the 7 tests of P1 and P2 end with `}, 120_000)`.
  `npm test -- tests/githubWatchFix.test.ts` passes locally.
- `tests/settingsAccountsUsageView.test.ts`: test 12 passes with the fixed NOW, also with the same two temporary lines (system time local
  00:00:30) in place, which proves the test no longer reads the real clock. Remove them.
- Mutation M1: in `tests/settingsAccountsUsageView.test.ts`, change the fixed NOW to `new Date(2026, 10, 25, 0, 0, 30).getTime()` (30 s after local
  midnight). "12. figures: one ring per window, in order, with the Updated line in the title" must fail. Undo it.
- Mutation M2: in `tests/githubWatchFix.test.ts`, change test 16's `120_000` to `1_000`. "counts attempts: two starts per run, the third is 10;
  the fourth attempt of an item is 11; each refusal makes no checkout" must fail with `Test timed out in 1000ms`, which proves the limit applies
  to that test. Undo it.

## Smoke

No app launch: the slice changes only tests. The smoke is the full `npm test` once locally, plus the runs of P5: the PR's `CI`, `CI x64` and
`CI Windows`, and once `gh workflow run ci-x64.yml --ref feat/<branch> -f runner=hosted` (one at a time: two dispatches on one ref cancel each
other). List the run URLs and, for `CI x64` and `CI Windows`, the lines of the two files from the logs. A failure in another file is listed by name
and is not the coder's to fix.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: `tests/githubWatchFix.test.ts`, `tests/settingsAccountsUsageView.test.ts`. Shared one-line edits: `docs/slices/STATUS.md` (row 204),
`docs/DEVELOPMENT.md` (dev log line).

## Done when

The runs of P5 are green for both files, the STATUS row 204 is `done`, the review by `dozer-reviewer` said LAND, and the part has landed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
