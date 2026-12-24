---
slice: 235
title: Proposal: who may merge main into a Claude bump after its re-read
owns.235: tests/bumpMainMergeRule.test.ts
edits.235: .claude/skills/github-watch/SKILL.md, .claude/skills/bump-autopilot/SKILL.md
---

# Slice 235: who may merge main into a Claude bump after its re-read (proposal; extends slice 208)

**Proposal: waldo decides P1 and P2 before anything is built.** The STATUS row is `proposal`, which `/dev-loop` never starts. After waldo's answers
the spec session rewrites Behaviour, Tests and Files for the chosen options and sets the row to `todo`.

Queued. Depends on: 208, 226, 228 (done); works with slice 239c (`bump-reread.mjs remark`). Decisions: 2252, 2320-2333, 2602, 2606, 2607, 2625, 2640.

## Goal

The re-read of a Claude bump ends with the commit status `dozer/claude-reread` on one exact commit (decision 2625), and `bump-merge.yml` trusts it only
on the PR's current head (2602). Any merge of main into the bump branch after that makes a new head without the status, so the bump stops at the
gate as `dozer/claude-reread not set by waldo1001`, and nothing says what happens next. This proposal sets who may make that merge and what must
follow it. Out of scope: Codex and Copilot bumps (no re-read status), fixing a bump (2252 stays).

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

## P1 (open, waldo decides): who may merge main into a Claude bump whose re-read is finished?

| Option | What happens | Cost |
|---|---|---|
| **A. Only the watch's `conflicts`, only on a conflict (Recommended)** | As today, and nobody else: not the autopilot, not "Update branch". A branch that is only behind is never updated (the ruleset does not need it). After the watch's merge the bump is not safe until P2 holds. | No new actor. The watch's merge stays the one way, already capped (2328) and leased (216). |
| B. Also the autopilot, when behind | The autopilot merges main into a behind bump before it starts `bump-merge.yml`. | A new GitHub write for the autopilot (2613, 2634 do not allow it today); every behind bump needs a new review. No gain: behind is not a blocker. |
| C. Nobody | A conflicting re-read Claude bump is left to waldo; the next morning's bump run opens a fresh PR for the next version anyway. | Bumps conflict mostly in `package-lock.json` (2322); each conflict costs waldo a manual step. |

## P2 (open, waldo decides): what makes the merged head safe again?

| Option | What happens | Cost |
|---|---|---|
| **A. A new reviewer LAND and a new mark, through `remark` (Recommended)** | The autopilot runs `node scripts/bump-reread.mjs remark <pr>` (slice 239c). It refuses unless every commit after the marked one is a merge of a commit of main and the PR's own diff (merge-base to head) is byte-equal to the diff that was reviewed. When it passes, `dozer-reviewer` (Opus) is started on its evidence and only its LAND is posted, by `remark <pr> --verdict LAND`, as a new `dozer/claude-reread` on the new head. When it refuses (for example the lock diff changed), the re-read runs again from step 1. | One reviewer run per merge of main; this is what Neo's lessons ask for. |
| B. `remark` without a reviewer | Same mechanical check; the status is carried by the script alone. | Cheaper; but a status that says `LAND by dozer-reviewer` would then be posted without one, against 2606 ("an independent reviewer must return LAND"). |
| C. A full re-read again | The whole of `bump-reread` from `prepare`, on the new head. | Slow (two installs, probes, changelogs) for a merge that changed nothing of the bump. `prepare` also refuses a head that already holds the re-read files (`cleanHeadRefusal`), so this needs a change there too. |

## Behaviour (P1 A, P2 A, to be confirmed)

1. `.claude/skills/github-watch/SKILL.md`: the `conflicts` paragraph adds: after a merge into a Claude bump whose old head had `dozer/claude-reread` SUCCESS, the report line says `main merged into pr-<n>: the re-read mark must be renewed (bump-autopilot)`.
2. `.claude/skills/bump-autopilot/SKILL.md` step 3a: when `statusCheckRollup` has no `dozer/claude-reread` on the head, first `node scripts/bump-reread.mjs remark <pr>`: exit 0 starts `dozer-reviewer` on its output and `git diff <from>..<head>`, and a LAND is posted with `remark <pr> --verdict LAND`; exit 6 runs the re-read as today.
3. Nobody but the watch's `conflicts` merges main into an `agents/claude-*` branch: the autopilot skill says it in its hard rules; `dozer-release` and the dev loop never touch `agents/*`.

## Decisions

Follows 2252, 2320-2333, 2602, 2606, 2625, 2640. P1 and P2 above are open.

## Tests (P1 A, P2 A)

- `tests/bumpMainMergeRule.test.ts`: reads the github-watch skill, asserts it holds `the re-read mark must be renewed (bump-autopilot)`.
- same file: reads the bump-autopilot skill, asserts step 3a names `bump-reread.mjs remark` before `prepare` and the hard rules hold `Never merge main into an agents/ branch`.
- Mutation: remove the `remark` line from the autopilot skill; the second test fails.

## Smoke

None: skill text. The mechanics are tested in slice 239c.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/bumpMainMergeRule.test.ts`; edits `.claude/skills/github-watch/SKILL.md` (one sentence), `.claude/skills/bump-autopilot/SKILL.md` (step 3a, hard rules).
The script side (`remark`) is slice 239c.

## Done when

waldo has answered P1 and P2; the README rules, the STATUS row, `dozer-reviewer` LAND, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path.
- [x] Every behaviour has the literal strings it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command.
- [x] Every test is one line; the mutation names the test it breaks.
- [ ] Every choice is a `P<n>` with waldo's answer. **P1 and P2 are open: this is a proposal.**
- [x] Nothing needs SDK or CLI behaviour.
- [x] The smoke section touches nothing real.
