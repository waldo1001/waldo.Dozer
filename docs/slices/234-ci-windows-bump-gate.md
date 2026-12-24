---
slice: 234
title: Proposal: CI Windows red on main is seen before it blocks a bump
owns.234: tests/githubWatchWindowsMain.test.ts
edits.234: .claude/skills/github-watch/SKILL.md, .claude/skills/bump-autopilot/SKILL.md
---

# Slice 234: CI Windows red on main is seen before it blocks a bump (proposal)

**Proposal: waldo decides P1 before anything is built.** The STATUS row is `proposal`, which `/dev-loop` never starts (`parseStatus` in
`scripts/lib/sliceQueue.mjs:135-151` reads it as `other`, not `todo`). After waldo's answer the spec session rewrites the Behaviour, Tests and
Files of the chosen option and sets the row to `todo`.

Queued. Depends on: 228 (done). Decisions: 1402, 1501, 2602, 2614, 2628. Written by Neo's spec session on 2026-12-24, lessons from the bump PRs of
that day (#220).

## Goal

A bump PR merges without waldo only when `CI Windows` (`windows`) is green on its head (decision 2628). The head holds main's code, so a test that
fails on Windows on main makes every bump PR red at that gate. Today nobody is told: `CI Windows` only reports (decision 1402, 1501), the only
required check of ruleset 29719454 is `ci-mac`, and the GitHub watch reads main's failures only to judge a PR. After this slice a red `windows`
on main reaches waldo the same morning, or no PR can land on top of it. Out of scope: the Windows tests themselves, `CI x64`.

## Verified against the code (2026-12-24, origin/main 8756782)

| Fact | Where | Consequence |
|---|---|---|
| The only required check on main is `ci-mac` | `gh api repos/waldo1001/waldo.Dozer/rulesets/29719454` (required_status_checks: `[{"context":"ci-mac"}]`, strict policy `false`) | A PR can land while `windows` is red; main can turn red on Windows unseen. |
| `CI Windows` runs on push to main (code paths), on every PR and by hand; header says "report only" | `.github/workflows/ci-windows.yml:1-30` | Its result exists for every main commit that changes code. |
| Decision 1402: Mac builds and releases never wait on Windows; 1501: Windows not a merge condition | `DECISIONS.md` rows 1402, 1501 | Option A amends both for PRs. |
| The bump merge needs `windows` green on the PR head | decision 2628; `scripts/lib/bumpMerge.mjs:17` (`CI_JOBS`) | A red main blocks every bump at this gate. |
| The watch can already list main's failing tests per workflow | `node scripts/github-watch.mjs main-failures --workflow <file.yml>` (`scripts/github-watch.mjs:16`, `626`) | Option B needs no new script, only a skill step. |
| The GitHub watch runs every morning; its report goes to waldo | decision 2635 (07:00 and 17:00), `.claude/skills/github-watch/SKILL.md` report section (line ~178) | A line there is seen the same morning. |
| Recent `CI Windows` runs on main are green (5 of 8 success, 3 cancelled by a newer push) | `gh run list --workflow ci-windows.yml --branch main --limit 8` | Nothing is red today; the risk is the next red one. |

## P1 (open, waldo decides)

**How does a red `windows` on main get seen before it blocks a bump?**

| Option | What happens | Cost |
|---|---|---|
| **B. Morning report (Recommended)** | The GitHub watch, in each run, reads the newest finished push run of `ci-windows.yml` on main. When it failed, the report starts with `main: CI Windows red since <sha7> (<run url>): <n> failing tests` plus the list of `main-failures --workflow ci-windows.yml`, and the line stays in every run until a newer push run is green. The bump autopilot's `left` reason for a bump stopped at `windows` adds `(main is red on Windows too)` when that holds. | One skill step and one test that pins its text. Main can still turn red; waldo sees it the same morning, before the 09:30 autopilot (decision 2643). Decisions 1402 and 1501 stay. |
| A. Required check | waldo adds `windows` (integration GitHub Actions) to the required checks of ruleset 29719454. No PR lands while `windows` is red or pending on its head. | No code. Every PR, docs-only ones too, waits for the hosted Windows job before it can land (`pull_request` in `ci-windows.yml` has no `paths` filter, so every PR runs it and none stays pending forever). Amends 1402 and 1501. A Windows-only flake blocks every PR. |
| C. Both | A and B. | The costs of both. |

Recommendation B: it fixes the "unseen" part, which was the lesson of 24 Dec, without making every collaborator PR wait on Windows. If waldo
wants the hard stop, A is a settings change he applies himself (decision 2613) and needs no slice at all.

## Behaviour (option B, to be confirmed)

1. `.claude/skills/github-watch/SKILL.md`, step "Start" of a run: `gh run list --workflow ci-windows.yml --branch main --event push --status completed --limit 1 --json conclusion,headSha,url`.
   `failure`: run `node scripts/github-watch.mjs main-failures --workflow ci-windows.yml --limit 20` and put at the top of the report:
   `main: CI Windows red since <sha7> (<url>): <n> failing tests` and one line per failure `  <file> > <name>`.
2. `.claude/skills/bump-autopilot/SKILL.md` step 5: a `left` line whose reason names `windows` adds ` (main is red on Windows too)` when step 1's run is `failure`.
3. No new GitHub write: both reads are already allowed (decision 2634, `main-failures`; 2635, read-only `gh`).

## Decisions

Follows 1402, 1501, 2602, 2628, 2634, 2635. P1 above is open.

## Tests (option B)

- `tests/githubWatchWindowsMain.test.ts`: reads `.claude/skills/github-watch/SKILL.md`, asserts it holds `--workflow ci-windows.yml --branch main --event push` and the literal `main: CI Windows red since`.
- same file: reads `.claude/skills/bump-autopilot/SKILL.md`, asserts it holds `(main is red on Windows too)`.
- Mutation: drop `--branch main` from the skill line; the first test fails.

## Smoke

None: skill text only. Manual step for waldo: read the next morning report after a red `windows` push run.

## User guide and changelog

Nothing visible to the user.

## Files

Option B: owns `tests/githubWatchWindowsMain.test.ts`; edits `.claude/skills/github-watch/SKILL.md` (one step), `.claude/skills/bump-autopilot/SKILL.md` (one sentence).
Option A: no files; waldo changes ruleset 29719454.

## Done when

waldo has answered P1; for B: the README rules, the STATUS row, `dozer-reviewer` LAND, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path.
- [x] Every behaviour has the literal strings it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command.
- [x] Every test is one line; the mutation names the test it breaks.
- [ ] Every choice is a `P<n>` with waldo's answer. **P1 is open: this is a proposal.**
- [x] Nothing needs SDK or CLI behaviour.
- [x] The smoke section touches nothing real.
