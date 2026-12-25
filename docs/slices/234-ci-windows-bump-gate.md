---
slice: 234
title: CI Windows red on main is seen before it blocks a bump
depends: 228
owns.234: tests/githubWatchWindowsMain.test.ts
edits.234: .claude/skills/github-watch/SKILL.md, .claude/skills/bump-autopilot/SKILL.md
---

# Slice 234: CI Windows red on main is seen before it blocks a bump

Queued. Depends on: 228 (done). Decisions: 1402, 1501, 2602, 2614, 2628, 2651. Written by Neo's spec session on 2026-12-24, lessons from the bump
PRs of that day (#220); answered by waldo on 2026-12-25.

## Goal

A bump PR merges without waldo only when `CI Windows` (`windows`) is green on its head (decision 2628). The head holds main's code, so a test that
fails on Windows on main makes every bump PR red at that gate. Today nobody is told: `CI Windows` only reports (decision 1402, 1501), the only
required check of ruleset 29719454 is `ci-mac`, and the GitHub watch reads main's failures only to judge a PR. After this slice a red `windows`
on main is the first line of the watch's report the same morning. Out of scope: the Windows tests themselves, `CI x64`, a required Windows check.

## Verified against the code (2026-12-24, origin/main 8756782)

| Fact | Where | Consequence |
|---|---|---|
| The only required check on main is `ci-mac` | `gh api repos/waldo1001/waldo.Dozer/rulesets/29719454` (required_status_checks: `[{"context":"ci-mac"}]`, strict policy `false`) | A PR can land while `windows` is red; main can turn red on Windows unseen. |
| `CI Windows` runs on push to main (code paths), on every PR and by hand; header says "report only" | `.github/workflows/ci-windows.yml:1-30` | Its result exists for every main commit that changes code. |
| Decision 1402: Mac builds and releases never wait on Windows; 1501: Windows not a merge condition | `DECISIONS.md` rows 1402, 1501 | They stay: this slice only reports. |
| The bump merge needs `windows` green on the PR head | decision 2628; `scripts/lib/bumpMerge.mjs:17` (`CI_JOBS`) | A red main blocks every bump at this gate. |
| The watch can already list main's failing tests per workflow | `node scripts/github-watch.mjs main-failures --workflow <file.yml>` (`scripts/github-watch.mjs:16`, `626`) | No new script, only a skill step. |
| The GitHub watch runs every morning; its report goes to waldo | decision 2635 (07:00 and 17:00), `.claude/skills/github-watch/SKILL.md` report section (line ~178) | A line there is seen the same morning. |
| Recent `CI Windows` runs on main are green (5 of 8 success, 3 cancelled by a newer push) | `gh run list --workflow ci-windows.yml --branch main --limit 8` | Nothing is red today; the risk is the next red one. |
| The job `windows` has `continue-on-error: true`, so a run whose tests failed ends `success`: run 51547722707 (main 15dce4f) is `success` with the job `windows` `failure` | `.github/workflows/ci-windows.yml` (job `windows`); `gh run view 51547722707 --json conclusion,jobs` (2026-12-25) | The run's own conclusion never shows red. Only the conclusion of the job `windows` counts. |
| `main-failures --limit <n>` merges the failing tests of the newest `<n>` runs that ended `success` or `failure`; the default is 20 | `scripts/github-watch.mjs:626` (`mainFailures`), `scripts/lib/githubWatch.mjs:584` (`finishedRuns`) | `--limit 1` gives the failures of the newest finished run only. |
| `gh run list *`, `gh run view *` and `main-failures *` have an allow rule | `.claude/settings.json` | The reads raise no card in a scheduled run. |

## Behaviour

1. `.claude/skills/github-watch/SKILL.md`, "Turn 1: the run", step 1, after `merge auto`, a paragraph **Main on Windows**:
   a. `gh run list --workflow ci-windows.yml --branch main --event push --status completed --limit 20 --json databaseId,headSha,url,conclusion`.
      Only runs with `conclusion` `success` or `failure` count (a cancelled run says nothing), newest first.
   b. For the newest of them: `gh run view <databaseId> --json jobs --jq '.jobs[] | select(.name=="windows") | .conclusion'`. `failure` means main is
      red on Windows; anything else means no line. The skill says why the run's own conclusion is not read (`continue-on-error`).
   c. Red: ask b. for the older runs too, one by one, until one is not `failure`, at most 5 runs in all. `<sha7>` and `<run url>` are those of the
      oldest run of that unbroken row.
   d. `node scripts/github-watch.mjs main-failures --workflow ci-windows.yml --limit 1`: `<n>` is the length of `failures`.
2. The report then starts, above the output of `needs-you`, with `main: CI Windows red since <sha7> (<run url>): <n> failing tests` and one line per
   failure `  <file> > <name>`. The line comes back in every run until b. is no longer `failure`. A red main is news: such a run does not end in
   step 1 with `Nothing new on GitHub`, it goes on to step 5.
3. `.claude/skills/bump-autopilot/SKILL.md` step 5: when the reason of a `left` line names `windows`, ask 1a and 1b (the same two commands); when it is
   `failure`, the reason ends in ` (main is red on Windows too)`.
4. No new GitHub write, no new script, no change of a ruleset or of `ci-windows.yml`.

## Decisions

Follows 1402, 1501, 2602, 2628. Answered by waldo, 2026-12-25 ("all recommended"):

- **P1** (decision 2651) How a red `windows` on main is seen before it blocks a bump: the morning report of the GitHub watch, plus the autopilot's
  note `(main is red on Windows too)`. Rejected: `windows` as a required check of ruleset 29719454 (every PR waits for the hosted Windows job, a
  Windows-only flake blocks them all, amends 1402 and 1501); both together.

## Tests (Red first)

- `tests/githubWatchWindowsMain.test.ts`: reads `.claude/skills/github-watch/SKILL.md`, asserts it holds `--workflow ci-windows.yml --branch main --event push`, `select(.name=="windows")`, `main-failures --workflow ci-windows.yml --limit 1` and the literal `main: CI Windows red since`.
- same file: reads `.claude/skills/bump-autopilot/SKILL.md`, asserts it holds `(main is red on Windows too)` and `select(.name=="windows")`.
- `tests/githubWatchSkillCommands.test.ts` and `tests/bumpAutopilotSkill.test.ts` pass unchanged.
- Mutation: replace the job query of 1b in the watch skill by the run's `conclusion`; the first test fails.

## Smoke

No app launch. Run 1a and 1b by hand on main: 1b prints `success` or `failure` for the newest run. `gh run view 51547722707 --json jobs --jq '.jobs[] | select(.name=="windows") | .conclusion'`
prints `failure`. Manual step for waldo: read the next morning report after a red `windows` push run.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/githubWatchWindowsMain.test.ts`; edits `.claude/skills/github-watch/SKILL.md` (one paragraph, one sentence in the report section), `.claude/skills/bump-autopilot/SKILL.md` (one sentence).

## Done when

README rules, the STATUS row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path.
- [x] Every behaviour has the literal strings it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command.
- [x] Every test is one line; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer.
- [x] Nothing needs SDK or CLI behaviour.
- [x] The smoke section touches nothing real.
