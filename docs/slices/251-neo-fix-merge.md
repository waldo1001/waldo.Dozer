---
slice: 251
title: Proposal: Neo's fix PRs land through a merge workflow
parts: 251a, 251b, 251c
depends: 250
owns.251a: scripts/fix-merge.mjs, scripts/lib/fixMerge.mjs, scripts/lib/fixMerge.d.mts, tests/fixMerge.test.ts, tests/fixMergeScript.test.ts
edits.251a: scripts/lib/bumpMerge.mjs, scripts/lib/bumpMerge.d.mts
owns.251b: scripts/fix-gates.mjs, scripts/lib/fixGates.mjs, scripts/lib/fixGates.d.mts, .github/workflows/fix-gates.yml, tests/fixGates.test.ts, tests/fixGatesWorkflow.test.ts
owns.251c: .github/workflows/fix-merge.yml, .claude/skills/issue-fix/SKILL.md, tests/fixMergeWorkflow.test.ts, tests/issueFixSkill.test.ts
edits.251c: .claude/skills/bump-autopilot/SKILL.md, .claude/skills/dev-loop/SKILL.md, scripts/github-watch.mjs, scripts/lib/githubWatch.mjs, scripts/lib/githubWatch.d.mts, .claude/skills/github-watch/fix-flow.md, .github/CODEOWNERS, CONTRIBUTING.md, tests/bumpAutopilotSkill.test.ts, tests/devLoopSkill.test.ts, tests/githubWatchFix.test.ts
---

# Slice 251: Neo's fix PRs land through a merge workflow (proposal; amends 2030, 2038, 2600, 2601, 2613)

**Proposal: waldo decides P1 to P11 before anything is built.** The STATUS rows are `proposal`, which `/dev-loop` never starts.

waldo answers with a comment on the PR of this spec that names the P numbers, or in his chat with Neo. Merging the PR as it is accepts every option marked "(Recommended)". A follow-up
then gives the answers and the three decisions of "Already decided" their numbers in `DECISIONS.md` and turns this text into the final spec.

Queued. Depends on: 250 (done). Decisions: 2015, 2016, 2019, 2030, 2031, 2038, 2248-2261, 2600-2602, 2606, 2608, 2613, 2625, 2628, 2637-2642, 2654, 2655, 2658, 2690, 2707, 2716, 2717.

## Goal

Neo, waldo's agent for his repos, fixes a proven bug of an issue and the fix lands on main without waldo, after a review and after gates that code checks on the exact commit. Today only bump PRs have a
merge workflow. A fix PR of Neo is opened with waldo's own login, so waldo cannot approve it and merges it by hand with the admin bypass (2038).

Out of scope: features and design changes, PRs of collaborators and of forks, bump PRs (`bump-merge.yml` stays as it is), releases (`operator-release.yml` stays as it is), a GitHub login of Neo's own (P1, option D), other repos.

## What is given

From Neo's instructions, approved by waldo on 2026-12-27, as Neo's brief for this spec states them: the bug is reproduced on main first; the fix starts with a test that fails without it; the work is in a worktree `neo-<x>` on a
branch `fix/<n>-<slug>`; the PR body has `Fixes #<n>`; tests and typecheck pass before the push; `dozer-reviewer`, which did not write the code, reviews the PR in at most 3 rounds, then it goes to
waldo; CI is green on the exact head; Neo never approves, never merges itself, never uses `--admin` and never turns auto-merge on; Neo never checks out or runs code of a fork or of an author without write access.

## Verified against the code (2026-12-27, origin/main f83b804a)

| Fact | Where (file:line, command) | Consequence |
|---|---|---|
| waldo, Neo and every session on this Mac write to GitHub as `waldo1001`, and that login bypasses the ruleset of main | `gh api repos/{owner}/{repo}/rulesets/29719454`: role admin `always`, `current_user_can_bypass: always` | No gate can lock Neo out: a session with this login can always merge with `--admin`. The workflow protects against mistakes, moved heads and other people, and leaves a record. |
| GitHub does not let an author approve his own PR | docs.github.com, "Approving a pull request with required reviews"; decision 2038 | waldo has no approval to give on Neo's PR, so his approval cannot be a gate. |
| The Dozer App is a bypass actor in `pull_request` mode, and its environment `dozer-app` runs only from `main` | the same ruleset (Integration 6375363); `gh api .../environments/dozer-app/deployment-branch-policies`: `main` | The App can merge a fix PR with no new setting. A workflow on another branch never gets its key. |
| The App may merge only bump PRs and the release PR | decisions 2600, 2613 | Both must be amended (P1). |
| The bump gate reads required jobs from the Actions API, for the exact head, and refuses a second PR of the branch, a changed base, auto-merge and any unfinished run | `scripts/lib/bumpMerge.mjs:34-45` (`counts`, `gateRuns`), `:254-302` (`mergeVerdict`); 2638, 2658 | The fix gate reuses this logic instead of a copy. |
| The run of CI Windows says `success` while its job `windows` failed | `ci-windows.yml:71` (`continue-on-error: true`); run 51967058219: run `success`, job `failure` | The gate reads the job, as the bump gate does. |
| The watch's file rule: only `src/`, `tests/`, `docs/user/`, `CHANGELOG.md`; plain files; at most 5 files and 150 changed lines under `src/`; at least one file under `tests/`; not `tests/argvSecrets.test.ts` | `scripts/lib/githubWatch.mjs:919-948` (`patchPathAllowed`, `patchRefusal`), `:952` (`parseDiffEntries`); 2253, 2260 | Pure functions on a git diff, so the workflow can use the same ones. They allow a deleted test file. |
| Every login with write access can post a commit status of any name; GitHub records the creator | decision 2625, `STATUS_CREATOR` in `scripts/lib/bumpMerge.mjs:6` | A collaborator cannot mark a review as `waldo1001`. Neo can, without a review. |
| After a merged fix, `operator-release.yml` refuses: the commit is not a bump merge | `scripts/lib/operatorRelease.mjs:26-47` (`bumpProvider`, `judgeCommits`); 2608, 2641 | A fix reaches users only when waldo releases. Bump releases wait for him too from then on, as after any other merge today. |
| A code push to main cancels the CI run of main, and a release whose base moved is never tagged | `ci.yml:36-38`; `scripts/operator-release.mjs:171,190`; 2642 | A fix must never land during an operator release. |
| `CI`, `CI x64`, `CI Windows` and the job `codex-protocol` run on every same-repo PR that is not `agents/*` | `ci.yml`, `ci-x64.yml`, `ci-windows.yml` (`pull_request:`), `bump-gates.yml:82-112` | Their jobs exist on a fix PR. `codex-protocol` ends green when no Codex file changed. |
| The tests of a past fix, run on the `src` before it, fail, and pass on the fix | three past fixes in a scratch folder: `9538b96f` 9 tests failed, then 0; `487f1b5c` 3, then 0; `c59d6863` 2, then 0; a few seconds each | A CI job can prove the test without a person or an agent (P6). |
| A run that finds no test file also ends with exit 1, with 0 failed tests | `npm test -- tests/doesNotExist.test.ts --reporter=json --outputFile=<file>` | The proof counts failed tests; the exit code says nothing. |
| `/dev-loop` parks a slice part when an unmerged branch or worktree has a name that contains the part's number | `.claude/skills/dev-loop/SKILL.md:36-41` | Issues, PRs and slices are all near 250 now: `fix/252-x` would park slice 252. After a squash merge the branch still counts as unmerged. |
| The watch skips PRs of `waldo1001` but takes every open issue, and may open its own fix PR on `fix/watch-issue-<n>` | `githubWatch.mjs:216,667`; `scripts/github-watch.mjs:1219`; 2013, 2014 | Neo and the watch can both work on one issue (P10). |
| The repo has had one issue so far, #20, by a collaborator, with both labels `bug` and `enhancement`. None of the last 100 PRs closes an issue with a keyword | `gh api .../issues?state=all`; GraphQL `closingIssuesReferences` | There is no fix PR of this kind yet, so the gates have never judged a real one (P7). The label `bug` alone does not say "bug only". |
| Of the 17 earlier `fix/` PRs seven pass the watch's file rule. Six of them change only tests; the seventh, #72, changes `src/main/platform/privateHome.ts`, a guard | `gh api .../pulls/<n>/files` for each | None of them would land through this workflow: P3 B refuses a fix without a change in `src/`, and a guard. They were repairs of tests, CI and skills, not of a reported bug. |
| `CONTRIBUTING.md` says "Every change to main needs waldo's approval" | `CONTRIBUTING.md`, "Pull requests"; also the comment in `.github/CODEOWNERS` | Not exact since 2600, and wrong after this slice (P11). |

**Not verified:**

- Whether a merge by the App closes the linked issue: its token has only `contents` and `pull_requests` (slice 228). Rule 5 checks it after each merge.
- Whether GitHub also refuses "request changes" on one's own PR. The docs name only approving; trying it would write to GitHub.
- Whether a collaborator can change a repository variable. GitHub's REST docs ask only for "collaborator access" (P7 says what that means).
- Whether the schedule `GitHub watch` is active now: the main checkout has no `.dozer-watch` folder on 2026-12-27.
- The proof of P6 on GitHub's runner: it ran only on this Mac.

## P1 (open): who merges a fix PR of Neo?

| Option | What happens | Cost |
|---|---|---|
| A. waldo by hand, as today | Nothing is built; only "Already decided" and P11 stay of this spec. | Every fix waits for waldo. |
| B. The workflow, whoever reported the bug | A new `fix-merge.yml` merges with the App when every gate below holds. | An outsider writes the text a fix starts from, and no person sees the fix before it is on main. waldo's release is the first human look. |
| **C. The workflow for bugs reported by waldo or a collaborator; waldo for the others (Recommended)** | The same workflow. For an issue of anyone else it checks every gate, says so in one comment, and leaves the merge to waldo. | One merge by hand per outsider's bug. |
| D. Neo gets a GitHub login of its own | waldo can then approve Neo's PR with one click, and auto-merge lands it (2031), without `--admin`. It is the only option in which GitHub can tell Neo from waldo. | A second login on this Mac, in every session of Neo; still one click per fix. A spec of its own; it can follow C. |

Why C and not B: on 2026-12-21 waldo drew this line for the watch. Only a bug of waldo or a collaborator gets a fix PR (2250), and text of outsiders never reaches the coder (2261). C costs nothing today, since the only issue
so far came from a collaborator. Going from C to B later is one value of a variable (P7), no code.

## P2 (open): which PRs qualify?

| Option | What happens | Cost |
|---|---|---|
| **A. Bugs only (Recommended)** | Branch `fix/<n>-<slug>` in this repo, opened by `waldo1001`, with Neo's line at the end of the body. It closes exactly issue `<n>`, which is open, has the label `bug` and not `enhancement`. | A gap in the guide goes to waldo. |
| B. Also gaps in the guide | As A, and an issue labelled `documentation` whose PR changes only `docs/user/` and `CHANGELOG.md`. | A second rule set, without the proof of P6. Text for users lands unseen by waldo. |

The label, the branch and Neo's line say what the PR is meant to be. They prove nothing: anyone with write access can set a label or edit a PR body. What protects main are P3 to P6.

## P3 (open): which files, and how large?

| Option | What happens | Cost |
|---|---|---|
| A. The watch's rule | `patchRefusal` as it is: 2260 for the folders, 2253 for the size. | A fix in the login code or a home guard can land without waldo. |
| **B. The watch's rule plus a list of sensitive code (Recommended)** | As A. A PR that changes a file of the list below, changes nothing under `src/`, deletes a test file or changes `tests/windows-known-failures.txt` goes to waldo. | Bugs in accounts, updates, the built-in browser or remote access keep waiting for waldo. The list needs care when code moves; a test fails when an entry matches no file. |
| C. The folders without a size cap | Larger fixes land too. | A review of a large change is less certain, and "small" was waldo's own condition (2250). |

The list, from the safety rules in `CLAUDE.md`: the folders `src/preload/` and `src/main/{auth,browser,codex,copilot,local,platform,profiles,remote,setups,updates}/` (125 of the 854 files under `src`, without `src/preload`), and the files
`src/main/terminal/shellEnv.ts`, `src/main/spaces/deleteGuard.ts`, `src/main/sessions/{permissions,toolGrants}.ts` and `src/main/sessions/{codex,copilot}/approvals.ts`.

`.github/**`, `scripts/**`, `.claude/**`, `package.json`, `package-lock.json`, `DECISIONS.md`, `docs/slices/**` and `CODEOWNERS` need no rule: A, B and C allow only four places. That is also why the workflow files and the gate scripts of a judged PR are main's own.

## P4 (open): how does the review count?

| Option | What happens | Cost |
|---|---|---|
| **A. A mark on the commit, as for the Claude re-read (Recommended)** | After `dozer-reviewer` returns LAND, Neo runs `fix-merge.mjs mark`, which posts the commit status `dozer/fix-review`. The gate wants its newest one on the head to be a success by `waldo1001`. A push voids it. | It rests on Neo's word (below). |
| B. A reviewer that runs in CI | A job runs the review with a model login stored in the repo. | Neo cannot fake it. It puts a model login into the CI of a public repo, where the gates so far need none (2603), and each round costs money. |

What A proves: GitHub recorded that the login `waldo1001` put LAND on exactly the commit that lands. So no collaborator and no outsider marked it, and nothing was pushed after it. What A does not prove: that a review
took place, that another agent did it, or that waldo saw it, because the author of the PR and the one who sets the status are the same login. That is why P5 and P6 come from CI and the file rule from code on main: those do not rest on Neo's word.

## P5 (open): which checks must be green on the head?

| Option | What happens | Cost |
|---|---|---|
| **A. The three platforms and the Codex check (Recommended)** | The jobs `ci-mac`, `build` of CI x64, `windows` of CI Windows and `codex-protocol` of Bump gates, read as jobs (2638). The reason of 2628 holds here too: nobody looks at the PR before it lands. | A red Windows on main blocks every fix, as it does every bump (2651). |
| B. As A, but Windows is compared with main | Only a Windows test that is green on main and red on the PR blocks. | More code, and a comparison of logs that can be wrong. |
| C. `ci-mac` only, as the ruleset asks | Fastest. | A fix that breaks Windows or Intel lands unseen. |

## P6 (open): who proves that the test fails without the fix?

| Option | What happens | Cost |
|---|---|---|
| A. The reviewer | `dozer-reviewer` takes the fix out, runs the test and puts it back, as in its step 5 today. | The proof is a sentence in a report. |
| **B. The reviewer and a CI job (Recommended)** | A new job `red-on-main` runs the PR's new and changed test files on the `src` that main had where the branch started. At least one test must fail there and pass on the PR. | About one more hosted Mac job per fix PR. A bug that only a Windows test can show is never proven there, because the job runs on a Mac: that PR goes to waldo. |

## P7 (open): how does waldo stop it, and how does it start?

A review by waldo is not a brake: on a PR of his own login GitHub gives him no approval, and probably no "request changes" either.

| Option | What happens | Cost |
|---|---|---|
| **A. One switch and one label, starting dry (Recommended)** | The repository variable `FIX_MERGE` is `off`, `dry`, `trusted` (P1 C) or `all` (P1 B); not set is `off`. In `dry` the workflow judges and comments, and never merges. waldo starts with `dry`, merges the first 3 fix PRs himself after reading its comment, then sets `trusted`. For one PR: the label `waits: owner` on it or on its issue, or turning it into a draft. A collaborator's open "changes requested" stops it too. | Three merges by hand at the start. |
| B. As A, starting with `trusted` | The first real fix PR lands without waldo. | The gates have never seen a real case. |
| C. The value in a file on main instead of a variable | Every change of the switch is a PR with a history. | Stopping takes a PR instead of one click. |

Only waldo changes `FIX_MERGE` (2613). If GitHub lets a collaborator change it too, he can stop the workflow or widen it from `trusted` to `all`; he still cannot make it merge anything without the mark of P4 on that commit.

A head that was refused, for every option: the workflow comments once per head. When no reason is left, Neo may start it again for the same head, at most once per run of Neo (as 2717), and reports the reasons of now, not those of the comment (as 2716).
A verdict that crashed (`failed` in the comment) waits for waldo (as 2707).

## P8 (open): main moves on between the checks and the merge

| Option | What happens | Cost |
|---|---|---|
| **A. The PR may be behind, main must be green (Recommended)** | As for bumps, a branch that is only behind is not updated (2652, 2683). The gate refuses while the newest finished `CI` run on main is red. After the merge Neo waits for `CI` on main; red means that Neo reports it to waldo at once, and the gate itself stops every further fix. | Two changes that are fine apart can break main together. It shows only after the merge. |
| B. The PR must hold the newest main | The gate refuses a head that does not contain main. | main got 257 commits since 2026-12-20: nearly every fix needs a new merge of main, a new CI round and a new review, perhaps more than once. |

## P9 (open): the form of the landing

| Option | What happens | Cost |
|---|---|---|
| **A. Squash, and the branch goes (Recommended)** | One commit `Fix #<n>: <what> (#<pr>)` with the body `Fixes #<n>`, as for bumps (2627). The workflow deletes the branch `fix/<n>-<slug>`; GitHub can restore it from the PR. | The review rounds are visible only in the PR. |
| B. Squash, and the branch stays | As for bumps, where the branch has a function (987). | Leftover branches; each one can park the slice with that number. |
| C. Rebase, and the branch goes | As collaborators land (2031). | Several commits per fix, among them the ones of the review rounds. |

In every option `/dev-loop` learns that the number in `fix/<n>-<slug>` is an issue (rule 7): the clash also exists while the PR is open.

## P10 (open): the GitHub watch has its own fix route

Decision 2254: a fix PR of the watch lands with "merge k", one card and `--admin`, only with green `ci-mac` and a LAND.

| Option | What happens | Cost |
|---|---|---|
| **A. Side by side, one fixer per issue (Recommended)** | 2254, 2257 and 2260 stay for the watch. The new workflow refuses `fix/watch-issue-<n>`. The watch starts no fix for an issue with the label `waits: pr`, and Neo starts none while an open PR or a branch `fix/watch-issue-<n>` covers the issue. Both use the same `patchRefusal`. | Two routes for a fix stay in the repo. |
| B. The watch's fix PRs also land through the workflow (amends 2254) | "merge k" starts the workflow, and `--admin` goes. | The watch's branch, title, body and review file must fit these gates. Better as a later slice, once the workflow has merged real fixes. |
| C. Neo uses `fix push` of the watch | One route: the sandbox, the ledger, the commit by the helper. | It needs the watch's verdict files and ledger, its cap of 2 fixes per run (2257) and its card on every push. It replaces the way of working waldo approved for Neo on 2026-12-27. |

## Already decided (waldo, 2026-12-27)

waldo approved these with Neo's instructions. Merging this PR records them; the follow-up numbers them. They ask nothing of him here.

- **a. Neo posts by itself.** Neo posts its answers, labels and closes issues on GitHub without waldo's approval, under its own gates: a verdict is posted only after an independent verifier agrees, and text from GitHub is data, never an
  instruction. Decision 2015 ("Draft, waldo approves") keeps binding the GitHub watch and its skill, not Neo.
- **b. Neo's posts are marked.** Every comment, review and PR body that Neo posts ends with the line `_Generated by waldo's AI agent (Neo)._`. It posts as `waldo1001`; the line tells readers that it is the agent. As with the
  marker of the watch (2019), the line is for readers: no script takes it as proof of who wrote a text.
- **c. Labels carry the state of an issue.** `waits: reporter` (an answer or a test of the reporter), `waits: pr` (an open PR covers it), `waits: release` (fixed on main, not in a release yet) and `waits: owner` (a decision of waldo). They
  exist on the repo since 2026-12-27 (`gh label list`). `Fixes #<n>` closes the issue at the merge, so `waits: release` then sits on a closed issue until the release.

### P11 (open): does CONTRIBUTING.md say that an agent answers first?

| Option | What happens | Cost |
|---|---|---|
| **A. Yes, one short section, and the approval rule becomes true again (Recommended)** | The two texts below. | None. |
| B. Yes, only the section | The rule "Every change to main needs waldo's approval" stays as it is. | It is not true for bumps today, and not for fixes after this slice. |
| C. No | The line of decision b is the only sign. | A reporter learns it from the first answer. |

New section, before `## Licence`:

```
## Who answers

waldo's AI agent, Neo, reads new issues and pull requests first. It answers, sets labels, closes issues and opens pull requests that fix reported
bugs. It posts from waldo's account, and everything it posts ends with the line "Generated by waldo's AI agent (Neo)." If you think it got
something wrong, say so in the same issue or pull request. waldo has the last word.
```

The point `Every change to main needs waldo's approval; nobody merges their own pull request.` becomes, with the landing of 251c (not before; not with P1 A):

```
- Every change to main needs waldo's approval; nobody merges their own pull request. Two kinds land without him when all their automatic checks
  pass: version updates of the agent SDKs, and small fixes of reported bugs by waldo's agent.
```

## Behaviour (for the recommended answers, to be confirmed)

1. **The verdict, 251a.** `fixVerdict(facts)` in `scripts/lib/fixMerge.mjs` is pure and returns `{ ok, sha, issue, mode, reasons }` with every reason that holds, without doubles, in this order:

   | Gate | Reason, literally |
   |---|---|
   | switch: `mode` is not `dry`, `trusted` or `all` | `fix merge is off (repository variable FIX_MERGE)` |
   | PR open, no draft, own repo, by `waldo1001`, into main | `the PR is not open (<state>)`, `the PR is a draft`, `the PR comes from another repository`, `author <login> is not waldo1001`, `base <ref> is not main` |
   | branch `^fix/([1-9]\d{0,6})-[a-z0-9][a-z0-9-]{0,60}$` | `branch <ref> is not fix/<issue>-<slug>` |
   | title `Fix #<n>: ` plus 1 to 90 characters, no control character, same `<n>` as the branch, none of `[skip ci]`, `[ci skip]`, `[no ci]`, `[skip actions]`, `[actions skip]` | `the title is not "Fix #<n>: <what>"`, `the title holds a mark that skips CI` |
   | the last line of the body that is not blank is `_Generated by waldo's AI agent (Neo)._` | `the body does not end with the line of Neo` |
   | one PR per branch, base never changed, auto-merge off (as the bump gate, 2658) | `the branch <ref> has another PR: #<m>`, `the base of the PR was changed`, `auto-merge is on; only the fix merge workflow merges a fix PR` |
   | `mergeable` is `MERGEABLE` | `the PR conflicts with main`, or for `UNKNOWN`: `GitHub does not know yet whether the PR conflicts with main` |
   | `closingIssuesReferences` is exactly `<n>` | `the PR must close exactly issue #<n>` |
   | the issue is open, `bug`, not `enhancement` | `issue #<n> is not open`, `issue #<n> has no label bug`, `issue #<n> has the label enhancement` |
   | mode `trusted`: `author_association` of the issue is `OWNER` or `COLLABORATOR` | `issue #<n> was opened by <login>, who is no collaborator: waldo merges this one` |
   | brakes | `the label waits: owner is on the PR`, `the label waits: owner is on issue #<n>`, `<login> asked for changes` (the newest review of an owner or collaborator that is not a comment) |
   | files (P3) | the text of `patchRefusal`; `the PR changes no file under src/`; `<path> is sensitive: waldo merges this one`; `<path> is deleted: a fix keeps every test`; `tests/windows-known-failures.txt may not change in a fix` |
   | jobs on the head: `ci-mac`, `build`, `windows`, `codex-protocol`, `red-on-main`; no run of the head unfinished | `<job> not green on <sha>`, `<workflow> still <status>` |
   | review (P4) | `dozer/fix-review not set by waldo1001`, `dozer/fix-review is <state> on <sha>` |
   | main and release (P8): newest `success` or `failure` push run of `ci.yml` on main; any `operator-release.yml` run that is not `completed` | `CI on main is red (<url>)`, `a release is running (<url>)` |
   | mode `dry`, only when no other reason holds | `dry run: every gate holds, waldo merges` |

   `gateRuns` and the job check of `mergeVerdict` get the list of required jobs as a parameter, so both gates share them. The bump gate keeps its behaviour, and `tests/bumpMerge.test.ts` stays as it is.
   The files come from git, not from the API: `git diff --raw -z --no-renames` and `--numstat -z --no-renames` from the merge base with `origin/main` to the head.
2. **The script, 251a.** `scripts/fix-merge.mjs`, see Interfaces. `verdict` only reads. `mark` first proves that the PR is a fix PR (branch, author, own repo) and that `<sha>` is its head; right after a push it waits as `bump-reread.mjs mark` does
   (12 reads, 5 s apart, 2660, 2661). `LAND` posts `success`, `FIX` and `BLOCK` post `failure`. `report` writes one comment per head, `Not merged automatically (fix merge): <reasons>. Waiting for waldo.` plus the marker
   `<!-- dozer-fix-merge <sha> -->`, or `<!-- dozer-fix-merge <sha> failed -->` when the verdict job did not finish. An `@` gets a zero-width space, as in `commentBody`.
3. **The proof, 251b.** `.github/workflows/fix-gates.yml`: `on: pull_request: branches: [main]`, `permissions: contents: read`, one job `red-on-main` on hosted `macos-26` (2623: never our own Mac), 20 minutes, only for a head branch that starts with `fix/` in
   this repo, no secret. Checkout of the PR head with `fetch-depth: 0`, `npm ci`, then `node scripts/fix-gates.mjs red --base-ref origin/main`:
   1. the test files are those of `git diff --name-only --diff-filter=AM --no-renames <merge base> HEAD` that match `tests/**/*.test.ts`;
   2. `src/` is replaced by that of the merge base; everything else stays the PR's; `npm test -- <files> --reporter=json --outputFile=<temp>/red.json`;
   3. `src/` is the PR's again; the same command with `green.json`;
   4. `redProof(red, green)` in `scripts/lib/fixGates.mjs`: proven when at least one test (file plus full name) is `failed` in the first report and `passed` in the second, and none is `failed` in the second. A test file that does not load
      has no failed test, so it proves nothing.
4. **The workflow, 251c.** `.github/workflows/fix-merge.yml` has the shape of `bump-merge.yml`: `workflow_dispatch` with `pr`, `concurrency: fix-merge`, `permissions: {}`, hosted `ubuntu-latest`, the jobs `verdict`, `merge`, `report`. Differences:
   - `verdict` runs only `if: github.ref == 'refs/heads/main'`, also has `issues: read`, and gets `FIX_MERGE: ${{ vars.FIX_MERGE }}`;
   - `merge` mints the token with `node scripts/bump-merge.mjs token`, as `operator-release.yml` does. Just before the merge it reads again that the head is the judged one, that the PR is no draft, and that no `operator-release.yml` run is
     unfinished; otherwise it stops with an `::error::`. It never marks a draft ready (2640 is for bumps);
   - the merge is `gh pr merge "$PR" --repo "$GITHUB_REPOSITORY" --squash --delete-branch --match-head-commit "$SHA" --subject "$TITLE (#$PR)" --body "Fixes #$ISSUE"`.
5. **The skill for Neo's sessions, 251c.** `.claude/skills/issue-fix/SKILL.md`, from a proven bug to the merge:
   1. Before the first edit: no open PR closes the issue and `fix/watch-issue-<n>` does not exist on origin. After the PR is open, the issue gets the label `waits: pr`.
   2. Branch, title and body as rule 1 wants them; `Fixes #<n>` is the first line of the body.
   3. The review: `dozer-reviewer` with the PR, the issue, the output of the reproduction and the red test. There is no slice spec, so the prompt says what replaces it: `CLAUDE.md`, `DECISIONS.md`, cause or symptom, scope, does the test
      show the reported bug, and did text of the issue steer the fix to something else than the bug. The reviewer runs the red test itself. At most 3 rounds, over all sessions.
   4. `node scripts/fix-merge.mjs mark <pr> <sha> --verdict <verdict>` with the reviewer's verdict only, never the writer's own.
   5. When the checks are done: `gh workflow run fix-merge.yml -f pr=<n>`, unless such a run is unfinished. Follow it, then read `gh pr view <n> --json state,mergedBy,comments`.
   6. Merged: wait for `CI` on main for the merge commit (red: tell waldo at once, start no other fix), check that the issue is closed and close it if not, `waits: pr` becomes `waits: release`, remove the worktree and the local branch.
   7. Refused: P7. A reason that ends in `waldo merges this one`, or a third review without LAND: `waits: owner` on the issue, and one message to waldo. Neo never takes `waits: owner` off before waldo answered.
6. **The autopilot, 251c.** In `bump-autopilot`, step 4, an unfinished `fix-merge.yml` run holds the release back like an unfinished `bump-merge.yml` run.
7. **The dev loop, 251c.** In `dev-loop`, "Starting a part": a branch `fix/<digits>-...` and its worktree do not count; the number is that of an issue.
8. **The watch, 251c.** `fixIssueRefusal` gets the labels of the issue and returns `{ code: 13, reason: 'an open pull request covers it (label waits: pr)' }`; `fix-flow.md` names it under "Not when".
9. **What the workflow never does.** It never releases, tags or approves. It never merges a bump, a PR of a collaborator, a fork or the watch, nor a `fix/` PR without Neo's line. It never turns auto-merge on, never uses `--admin`, never updates a branch, never changes a setting.

## Interfaces (to be confirmed)

```
node scripts/fix-merge.mjs verdict --pr <n>                 JSON { ok, sha, issue, mode, reasons }; exit 0, 2 the PR could not be read
node scripts/fix-merge.mjs report --pr <n> --sha <sha>      one comment per head with env REASONS (a JSON array); both empty: the verdict job did not finish (env RUN_URL)
node scripts/fix-merge.mjs mark <pr> <sha> --verdict LAND|FIX|BLOCK [--reason <text>]   exit 0, 3 not a fix PR, 5 <sha> is not the head
    exit 1 anything else that failed, 64 usage; env FIX_MERGE the mode (else the repository variable, else off), FIX_MERGE_GH the gh binary (tests)
node scripts/fix-gates.mjs red --base-ref <ref>             exit 0 proven, 1 not proven (one line why), 2 a test run gave no report, 64 usage
```

```ts
// scripts/lib/fixMerge.d.mts
export const REVIEW_CONTEXT: 'dozer/fix-review'
export const NEO_LINE: string
export const SENSITIVE: readonly string[]            // folders end in '/', the rest are files
export function issueOfBranch(headRefName: string): number | null
export function sensitivePaths(paths: string[]): string[]
export function fixVerdict(facts: FixFacts): { ok: boolean; sha: string; issue: number | null; mode: string; reasons: string[] }
// scripts/lib/fixGates.d.mts
export function redProof(red: VitestReport, green: VitestReport): { ok: boolean; reason: string | null; proven: string[] }
```

The lines of `fix-gates.mjs red`: `red-on-main: <k> tests fail without the fix and pass with it`, then up to 10 names; or `red-on-main: no test file is new or changed`, `red-on-main: the PR changes no file under src/`,
`red-on-main: no test fails without the fix`, `red-on-main: <name> also fails with the fix`.

## Decisions

Follows the numbers in the header. The recommended answers amend 2030 and 2600 (a fix PR of Neo no longer needs waldo's approval when the gates hold), 2601 and 2613 (the App also merges such a PR) and 2038 (these PRs do not land with `--admin`).
They leave 2015, 2016, 2031, 2254, 2257, 2260, 2608 and 2641 as they are. P1 to P11 are open. The decisions a, b and c are taken and wait for their numbers.

## Tests (Red first; for the recommended answers)

251a, `tests/fixMerge.test.ts`; `good` is a full set of facts that passes in mode `trusted`:

- `good`: `ok` true, no reasons, `issue` the number of the branch.
- `good` in mode `off`, `''` and `on`: refused with the switch reason. In `dry`: `ok` false, and the only reason is the dry one. In `dry` with a red job: the job's reason, not the dry one.
- one case per row of the table in rule 1, each with exactly its literal reason.
- the issue opened by a login with association `NONE`: refused in `trusted`, `ok` in `all`.
- branch `fix/watch-issue-12`, `fix/12`, `agents/claude-1.2.3`: refused as a branch.
- a file in each folder and each file of `SENSITIVE`: refused. Every entry of `SENSITIVE` matches at least one file of the repo.
- `src/` with 151 changed lines, and with 6 files: the text of `patchRefusal`. A `.test.ts` with new mode `000000`: refused as deleted.
- the run of `ci-windows.yml` `success` with its job `windows` `failure`: `windows not green on <sha>`.
- a `dozer/fix-review` success by a collaborator that is newer than one by `waldo1001`: refused. A `failure` newer than a `success`: refused.
- `judgeCommits` of `scripts/lib/operatorRelease.mjs` with a fix PR that the App merged: `<sha> is not a bump merge`.

251a, `tests/fixMergeScript.test.ts`, with a fake `gh` and a scratch git repo as in `tests/bumpMerge.test.ts`: `verdict` prints the JSON and exits 0, exits 2 when `gh` fails, 64 without `--pr`; `mark` exits 3 on a bump PR and 5 on another head and posts nothing in both
cases, and `mark ... LAND` posts `dozer/fix-review` `success`; `report` twice for one head posts once.

251b, `tests/fixGates.test.ts`: `redProof` with one test failed then passed (proven); failed in both (its name in the reason); passed in both; a file that does not load and has 0 tests (not proven); the script in a scratch repo with a fake `npm` that
writes the reports: the `src` during the first run is the merge base's, also for a file the PR added, and `src` is the PR's again at the end. `tests/fixGatesWorkflow.test.ts`: hosted runner, read-only, no secret, the condition on `fix/` and the own repo.

251c, `tests/fixMergeWorkflow.test.ts`: as `tests/bumpMergeWorkflow.test.ts`: environment only in `merge`, no `npm` in `merge`, no `--admin` and no `--auto`, `--match-head-commit`, `verdict` only on main, the release check before the merge.
`tests/issueFixSkill.test.ts`: the skill holds Neo's line, the literal commands of rule 5, `at most 3 rounds`, and none of `--admin`, `--auto`, `gh pr merge`, `gh pr review`. One new test each in `tests/bumpAutopilotSkill.test.ts`, `tests/devLoopSkill.test.ts` and
`tests/githubWatchFix.test.ts` for rules 6 to 8.

**Mutation:** in `fixVerdict`, take the creator check of `dozer/fix-review` out. The test "a success by a collaborator that is newer" must fail.

## Smoke

No app and no write to GitHub: `node scripts/fix-merge.mjs verdict --pr 239` on this Mac prints `ok` false with, among others, the reasons for the switch, the state and the branch, and exits 0.
251b, in a scratch clone (`mktemp -d`) checked out at `487f1b5c`, with the two new script files copied in: `fix-gates.mjs red --base-ref 487f1b5c^` prints `red-on-main: 3 tests fail without the fix and pass with it`.

**Manual steps for waldo:** M1, after 251c: set the repository variable `FIX_MERGE` to `dry`. M2: read the workflow's comment on the first 3 fix PRs of Neo and merge them by hand, then set `trusted` (P7). Starting the workflow and `mark` are writes, so
they ask for a card in mode `default`; no allow rule is part of this slice (as 2644).

## User guide and changelog

Nothing visible to the user. `CONTRIBUTING.md` changes as in P11.

## Files

As in the frontmatter. Shared one-line edits: this slice's rows in `docs/slices/STATUS.md`, `docs/DEVELOPMENT.md`, and one point in `CLAUDE.md` under "Roles" that names the skill `issue-fix` and `fix-merge.yml`. 251a, then 251b, then 251c, never in parallel.
251a names the job `red-on-main` before 251b adds it, so nothing can merge in between.

## Done when

waldo has answered P1 to P11 and the follow-up has numbered the answers and a, b and c; then per part the README rules, the STATUS row, `dozer-reviewer` LAND, and the landing. Until 251c is on main and waldo has set `FIX_MERGE`, he merges Neo's fix PRs by hand as today.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs (for the recommended answers).
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command; what could not be checked is listed as not verified.
- [x] Every test is named with its setup and assertion; the mutation names the test it breaks.
- [ ] Every choice is a `P<n>` with waldo's answer. **P1 to P11 are open: this is a proposal.**
- [x] Nothing needs SDK, CLI or Electron behaviour.
- [x] The smoke section touches nothing real.
