---
slice: 235
title: Who may merge main into a Claude bump after its re-read
depends: 208, 226, 228, 239c
owns.235: tests/bumpMainMergeRule.test.ts
edits.235: .claude/skills/github-watch/SKILL.md, .claude/skills/bump-autopilot/SKILL.md, tests/bumpAutopilotSkill.test.ts
---

# Slice 235: who may merge main into a Claude bump after its re-read (extends slice 208)

Queued. Depends on: 208, 226, 228 (done), 239c (`bump-reread.mjs remark`). Decisions: 2252, 2320-2333, 2602, 2606, 2607, 2625, 2640, 2652, 2653.
Written by Neo's spec session on 2026-12-24; answered by waldo on 2026-12-25.

## Goal

The re-read of a Claude bump ends with the commit status `dozer/claude-reread` on one exact commit (decision 2625), and `bump-merge.yml` trusts it only
on the PR's current head (2602). Any merge of main into the bump branch after that makes a new head without the status, so the bump stops at the
gate as `dozer/claude-reread not set by waldo1001`, and nothing says what happens next. After this slice only the watch's `conflicts` makes that
merge, and the autopilot renews the mark after it. Out of scope: Codex and Copilot bumps (no re-read status), fixing a bump (2252 stays), the script
side of `remark` (239c).

## Verified against the code (2026-12-24, origin/main 8756782)

| Fact | Where | Consequence |
|---|---|---|
| The watch's `conflicts` merges main into every conflicting PR of a trusted author, the bump bot included | `scripts/github-watch.mjs:24`, `:1541` (`login === BUMP_BOT \|\| trustedAuthor`); decision 2329 | It can move the head of a re-read Claude bump. |
| `conflicts` carries a verdict and waldo's approval over its merge, not the `dozer/claude-reread` status | `scripts/github-watch.mjs:24` (help text), slice 208b | After its merge the bump has no re-read status on its head. |
| `conflicts` resolves `package-lock.json` by regenerating main's lock (`npm install --package-lock-only`) | decision 2322 | The PR's own lock diff can change in that merge. |
| The bump merge reads the status only on the exact head, only from `waldo1001` | `scripts/lib/bumpMerge.mjs:5`, decisions 2602, 2625 | A carried-over status is needed, or a new one. |
| Ruleset 29719454 does not require branches to be up to date | `strict_required_status_checks_policy: false` (`gh api repos/waldo1001/waldo.Dozer/rulesets/29719454`) | Only a conflict (`mergeable` `CONFLICTING`) forces a merge of main; a branch that is merely behind can land as is. |
| The autopilot waits on a conflicting PR and leaves the merge to the watch | `.claude/skills/bump-autopilot/SKILL.md` step 3b.1 | Today the watch is the one that merges main. |
| `bump-reread.mjs mark` posts only on the PR's current head (exit 5 otherwise) | `scripts/bump-reread.mjs:263-280`, `scripts/lib/bumpReread.mjs:72-82` | A new status needs a new reviewer run on the new head (slice 239c adds `remark`). |
| The watch reads GitHub without `gh api`, and after the merge `gh pr view` shows only the new head | `.claude/skills/github-watch/SKILL.md` (Hard rules, "No `gh api` to read") | Which bumps carry a mark is read before `conflicts` runs. |
| A test holds the autopilot to a list of helper commands without `remark` | `tests/bumpAutopilotSkill.test.ts` ("runs only these helper commands") | That test gets `remark` in the same change. |

## Behaviour

1. `.claude/skills/github-watch/SKILL.md`, "Turn 1: the run", step 1, right before `conflicts`: list the Claude bumps that carry the mark:
   `gh pr list --state open --json number,headRefName,statusCheckRollup --jq '[.[] | select(.headRefName|startswith("agents/claude-")) | select(any(.statusCheckRollup[]; .context=="dozer/claude-reread" and .state=="SUCCESS")) | .number]'`.
   For each `merged` PR of `conflicts` that is in this list, the line under `## Done without you` gets a second one:
   `- main merged into pr-<n>: the re-read mark must be renewed (bump-autopilot)`.
2. `.claude/skills/bump-autopilot/SKILL.md` step 3a, between its step 1 (the content gate) and its step 2 (the wait): `node scripts/bump-reread.mjs remark <pr>`.
   - exit 0: start `dozer-reviewer` (Agent tool, Opus) on its output and `git diff <from>..<head>`, as step 7 of the bump-reread skill says. `LAND`: post it with
     `node scripts/bump-reread.mjs remark <pr> --verdict LAND` and go to 3b. Any other verdict: `left`.
   - exit 6 (no older mark, or the PR's own diff changed): go on with step 2 of 3a, the full re-read.
   - any other exit: `left`.
   The sentence that 239c put before "Follow .claude/skills/bump-reread/SKILL.md from step 1" goes: this step replaces it.
3. The same skill, "Hard rules": `Never merge main into an agents/ branch: only the GitHub watch's conflicts does, and only on a conflict (decision 2652).`,
   and in the list of its writes "the status that `mark` posts" becomes "the status that `mark` or `remark` posts". A bump that is only behind main is
   never updated: the ruleset does not need it.
4. `tests/bumpAutopilotSkill.test.ts`: the pattern of "runs only these helper commands" also allows `bump-reread.mjs remark <pr>`.

## Decisions

Follows 2252, 2320-2333, 2602, 2606, 2625, 2640. Answered by waldo, 2026-12-25 ("all recommended"):

- **P1** (decision 2652) Only the watch's `conflicts` merges main into a Claude bump whose re-read is finished, and only on a conflict. Rejected: also the
  autopilot when the branch is behind (a new write, and behind is no blocker); nobody (each conflict would cost waldo a manual step).
- **P2** (decision 2653) The merged head is safe again only after `remark` passes and a fresh `dozer-reviewer` returns LAND on it (slice 239c). Rejected:
  `remark` without a reviewer (against 2606); a full re-read every time (slow, for a merge that changed nothing of the bump).

## Tests (Red first)

- `tests/bumpMainMergeRule.test.ts`: reads the github-watch skill, asserts it holds `the re-read mark must be renewed (bump-autopilot)` and that `dozer/claude-reread` stands before `node scripts/github-watch.mjs conflicts --run <doneAt>` in "Turn 1".
- same file: reads the bump-autopilot skill, asserts step 3a names `node scripts/bump-reread.mjs remark <pr>` before `node scripts/bump-reread.mjs prepare <pr>`.
- same file: asserts the hard rules of the bump-autopilot skill hold `Never merge main into an agents/ branch`.
- Mutation: remove the `remark` step from the autopilot skill; the second test fails.

## Smoke

None: skill text. The mechanics are tested in slice 239c.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/bumpMainMergeRule.test.ts`; edits `.claude/skills/github-watch/SKILL.md` (one read, one report line), `.claude/skills/bump-autopilot/SKILL.md` (step 3a, hard rules), `tests/bumpAutopilotSkill.test.ts` (one pattern).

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
