---
slice: 251
title: Neo's fix PRs land through a merge workflow
parts: 251a, 251b, 251c
depends: 250
owns.251a: scripts/fix-merge.mjs, scripts/lib/fixMerge.mjs, scripts/lib/fixMerge.d.mts, scripts/lib/prHead.mjs, scripts/lib/prHead.d.mts, tests/fixMerge.test.ts, tests/fixMergeScript.test.ts
edits.251a: scripts/lib/bumpMerge.mjs, scripts/lib/bumpMerge.d.mts, scripts/bump-reread.mjs, tests/bumpRereadMarkWait.test.ts, tests/bumpRereadParser.test.ts, tests/bumpRereadRemark.test.ts
owns.251b: scripts/fix-gates.mjs, scripts/lib/fixGates.mjs, scripts/lib/fixGates.d.mts, .github/workflows/fix-gates.yml, tests/fixGates.test.ts, tests/fixGatesWorkflow.test.ts
owns.251c: .github/workflows/fix-merge.yml, .claude/skills/issue-fix/SKILL.md, tests/fixMergeWorkflow.test.ts, tests/issueFixSkill.test.ts
edits.251c: .claude/skills/bump-autopilot/SKILL.md, .claude/skills/dev-loop/SKILL.md, .claude/skills/dozer-release/SKILL.md, .claude/skills/github-watch/SKILL.md, .claude/skills/github-watch/fix-flow.md, scripts/github-watch.mjs, scripts/lib/githubWatch.mjs, scripts/lib/githubWatch.d.mts, .github/CODEOWNERS, CONTRIBUTING.md, tests/bumpAutopilotSkill.test.ts, tests/devLoopSkill.test.ts, tests/githubWatchFix.test.ts
---

# Slice 251: Neo's fix PRs land through a merge workflow (amends 1402, 1501, 2014, 2030, 2038, 2125, 2600, 2613, 2655; extends 2601)

Queued. Depends on: 250 (done). 251a, then 251b, then 251c, never in parallel. Decisions: 119, 1402, 1501, 2013-2016, 2019, 2030, 2031, 2038, 2125, 2183, 2247, 2248-2261, 2484, 2600-2602, 2606, 2608, 2613, 2623, 2625, 2627,
2628, 2637-2642, 2651, 2654, 2655, 2658, 2660, 2661, 2683, 2704, 2707, 2716, 2717, 2722-2744. Written by Neo's spec session; answered by waldo on 2026-12-28 (P1 to P20) and 2026-12-27 (a, b, c).

> **This slice merges nothing by itself.** `HIGHEST_MODE` in `scripts/lib/fixMerge.mjs` lands as `'dry'` and stays `'dry'` through 251a, 251b and 251c: the workflow judges and comments, and waldo merges by hand (P12, decision 2733). A
> wider mode is a PR of its own after 3 good fix PRs, and **only waldo merges that PR, himself** (P11, decision 2732). It is no part of this slice: no coder, reviewer, dev loop or session of Neo merges it, with or without `--admin`.
> A test holds the value at `'dry'`, so nothing else can change it on the side.

## Goal

Neo, waldo's agent for his repos, fixes a proven bug of an issue and the fix lands on main without waldo, after a review and after gates that code checks on the exact commit. Today only bump PRs have a
merge workflow. A fix PR of Neo is opened with waldo's own login, so waldo cannot approve it and merges it by hand with the admin bypass (2038).

Out of scope: features and design changes, PRs of collaborators and of forks, bump PRs (`bump-merge.yml` stays as it is), releases (`operator-release.yml` stays as it is), a GitHub login of Neo's own, other repos, the PR that
widens `HIGHEST_MODE`, and the path holes of rule 2 in the watch's own `fix push`, which uses the same `patchRefusal` (a small slice of its own).

## What is given

From Neo's instructions, approved by waldo on 2026-12-27: the bug is reproduced on main first; the fix starts with a test that fails without it; the work is in a worktree `neo-<x>` on a branch `fix/<n>-<slug>`; the PR body has
`Fixes #<n>`; tests and typecheck pass before the push; `dozer-reviewer`, which did not write the code, reviews the PR in at most 3 rounds, then it goes to waldo; CI is green on the exact head; Neo never approves, never merges
itself, never uses `--admin` and never turns auto-merge on; Neo never checks out or runs code of a fork or of an author without write access.

## What the gates prove, and what they do not

A gate of "code on main" runs from main, on the exact commit, whatever the PR holds.

| Proven | By |
|---|---|
| Which files change, that they are plain files in allowed places, and how much changes | code on main (P4, P5, rule 2) |
| The PR's tests pass on a Mac and on Windows, and the app builds and starts there and on Intel. The PR may add and change tests | CI (P8) |
| The tests that main had still pass with the fix, and none of them is gone | a CI job in which the PR's own code runs: it catches a mistake, not intent (P6) |
| Only waldo's login pushed to the branch, and it put LAND on exactly the commit that lands | GitHub's own records (P7, rule 3) |
| No draft, no `waits: owner`, no release under way, the last finished `CI` of main not red | code on main, a second time seconds before the merge (rule 6) |

| Not proven | Why |
|---|---|
| That a review took place, or that another agent did it | Neo sets the mark with the same login that opened the PR |
| That the fix fixes the reported bug | The test shows what its writer thought the bug was. Only the reviewer compares it with the issue |
| That the code is harmless | The gates read where a change is, not what it does. Only the reviewer reads that |
| That the new test really failed on main | The test runs in the job that judges it, so it can make itself red and then green (P9) |
| Who wrote the commits, and who wrote an issue of `waldo1001` | waldo, Neo and every session on this Mac use one login (P2) |

No gate holds Neo itself back: a session with waldo's login can merge anything with `--admin`. The workflow protects against mistakes, moved heads and other people, and it leaves a record of each merge.

## Verified against the code (2026-12-27 and 2026-12-28, origin/main f83b804a)

"Ran" is a command or a scratch test, "read" is the code or the docs only.

| Fact | Where (file:line, command) | Consequence |
|---|---|---|
| waldo, Neo and every session on this Mac write to GitHub as `waldo1001`, and that login bypasses the ruleset of main | ran: `gh api repos/{owner}/{repo}/rulesets/29719454`: role admin `always`, `current_user_can_bypass: always` | No gate can lock Neo out. |
| GitHub does not let an author approve his own PR | docs.github.com, "Approving a pull request with required reviews"; 2038 | waldo has no approval to give on Neo's PR, so his approval cannot be a gate. |
| The Dozer App is a bypass actor in `pull_request` mode, and its environment `dozer-app` runs only from `main` | ran: the same ruleset (the Dozer App); `gh api .../environments/dozer-app/deployment-branch-policies`: `main` | The App can merge a fix PR with no new setting. A workflow on another branch never gets its key. |
| The App may merge only bump PRs and the release PR | 2600, 2613. 2601 names the App, its key and how it merges, and says nothing about which PRs | 2600 and 2613 are amended; 2601 holds as it is and now also covers a fix PR (P1). |
| `CONTRIBUTING.md` got its rule "every merge needs waldo's approval" from a decision of its own | 2125 | Amended too (P20). |
| The bump gate reads required jobs from the Actions API, for the exact head, and refuses a second PR of the branch, a changed base, auto-merge and any unfinished run | read: `scripts/lib/bumpMerge.mjs:34-44` (`counts`, `gateRuns`), `:254-302` (`mergeVerdict`); 2638, 2658 | The fix gate shares this logic. |
| That gate also counts `push` and `workflow_dispatch` runs, and takes the newest run per workflow file. `ci.yml`, `ci-x64.yml` and `ci-windows.yml` can be started by hand on any branch | read: `bumpMerge.mjs:35`, `:41-44`; `workflow_dispatch` in the three files | A manual run tests the branch alone, with the branch's own older workflow files, and its green would replace a red PR run. The fix gate counts only `pull_request` runs. |
| The run of CI Windows says `success` while its job `windows` failed | `ci-windows.yml:71` (`continue-on-error: true`); ran: run 51967058219: run `success`, job `failure` | The gate reads the job, as the bump gate does. |
| The watch's file rule: only `src/`, `tests/`, `docs/user/`, `CHANGELOG.md`; plain files; at most 5 files and 150 changed lines under `src/`, no binary there; at least one file under `tests/`; not `tests/watch-*` and not `tests/argvSecrets.test.ts` | read: `scripts/lib/githubWatch.mjs:919-948` (`patchPathAllowed`, `patchRefusal`), `:952` (`parseDiffEntries`); 2253, 2260 | Pure functions on a git diff, so the workflow can use them. |
| That rule lets through: 300 deleted guide pages, a rewrite of 5000 changelog lines, a binary in `docs/user/` or `tests/`, a deleted or emptied test, `src/main/index.ts`, `src/renderer/index.html`, `src/.gitattributes` | ran: `patchRefusal` returns `null` for each, with one line in `src` and one test file | P4, P5 and P6. |
| A new path that differs only in case from a file replaces that file on a Mac and on Windows; the diff shows only an added file | ran: a commit that adds `src/toolgrants.ts` beside `src/toolGrants.ts`; a fresh clone on a Mac holds one file, with the new content; `patchRefusal` returns `null`. 2704 closed this for the Codex pin | Rule 2. |
| A new `toolGrants.js`, `.mjs` or `.mts` beside `toolGrants.ts` replaces it in the build, because the imports name no extension. The same for `src/main/index.js` beside `index.ts`, and a committed `src/node_modules/zod/` replaces the dependency `zod` | ran: scratch builds with the repo's `vite` and `electron-vite`; `.gitignore` does not stop `git add -f` | Rule 2. |
| No file of main breaks the path rules of rule 2 | ran over the 1802 files under `src`, `tests` and `docs/user`, and the whole tree for case | They cost nothing today. |
| A tag named `origin/main` wins over the branch of that name: with the short name, a gate found no changed file in a PR that changes `src/main/index.ts`. Everyone with write access can push such a tag, and a full checkout fetches it | ran in a scratch repo: `git merge-base origin/main <head>` against `refs/remotes/origin/main`; read: `scripts/bump-reread.mjs:325-326`, which avoids it for this reason, and the test for it in `tests/bumpRereadRemark.test.ts` | Every git command of `fix-merge.mjs` and `fix-gates.mjs` uses the full name (rules 4 and 5). |
| `git fetch origin main` brings no new tag; `git fetch origin +refs/heads/main:refs/remotes/origin/main` does | ran in a scratch repo, with a tag pushed after the clone | The second form. With the first, a Mac that lacks the newest tag would see a release under way that is long done (rule 4). |
| GitHub answers `UNKNOWN` for `mergeable` until it has worked it out again, and for a closed PR | ran: 9 closed PRs all `UNKNOWN`, #250 (open) `MERGEABLE`; the autopilot asks again after a minute for this reason (`.claude/skills/bump-autopilot/SKILL.md:69`); 2714 | Rule 4 asks again, only for an open PR. |
| Three tests copy `bump-reread.mjs` with a fixed list of its files into a scratch checkout | ran: with one new import of `./lib/prHead.mjs`, 23 tests in `tests/bumpRereadMarkWait.test.ts:40`, `tests/bumpRereadParser.test.ts:157` and `tests/bumpRereadRemark.test.ts:87` fail with `ERR_MODULE_NOT_FOUND` | Moving `waitForHead` adds `'lib/prHead.mjs'` to these three lists, and changes nothing else in them (rule 4). |
| The code behind the safety rules of `CLAUDE.md` is spread wide: the start guard `src/main/index.ts:313-341` (exit 78), the MCP servers and settings of a session (decision 80) `src/main/sessions/manager.ts:2814-2830,2887-2918`, `src/main/archive/`, `src/main/mcp/secrets.ts`, `src/main/spaces/deleteSpace.ts`, `src/main/terminal/`, the Content-Security-Policy in `src/renderer/index.html` | read | A list of sensitive files is long and ages (P5). |
| The window runs in Electron's sandbox, without Node | read: `src/main/index.ts:99-101` | Code under `src/renderer/src/` cannot open a file, start a process or go around the main process. |
| Of 854 files under `src/`, 447 go to waldo and 407 are free; of 887 test files, 220 are free, all of them tests of the window | ran on f83b804a with the pattern below, with a real parser, and once more from the text of this spec alone | P5 and P6. |
| 168 of the 1235 commits since 2026-11-15 change `src` and `tests` and pass the watch's file rule, when a slice's own paperwork is left out: `docs/` outside `docs/user/`, and the `.md` files in the root except `CHANGELOG.md` (with only `docs/` left out it is 122). 98 of them take lines out of an existing file under `tests/`, 8 change a fake or helper, 5 are over a cap of P4 | ran: `patchRefusal` over `git rev-list --no-merges` | The numbers in P4, P5 and P6. These are mostly parts of slices, not fixes of reported bugs: only 7 have a title that starts with "Fix". |
| Only `main`, `slice-claims` and the tags `v*` have a ruleset; 6 collaborators have write access | ran: `gh api .../rulesets`, `.../collaborators` | Each of them can push to `fix/<n>-<slug>`, and the PR's author stays `waldo1001`. As 2637 says for bumps: the PR author proves nothing. |
| GitHub keeps who pushed what to a branch, also after the branch is gone | ran: `gh api "repos/{owner}/{repo}/activity?ref=refs/heads/spec/fix-merge"` gives actor, before and after per push, and on the 6 `fix/` branches of collaborators the actor is the collaborator; four deleted branches still have their list; a branch that never was gives an empty one; docs: a token with `contents: read` may call it | A gate can want that every push is by `waldo1001` (rule 3). |
| Every login with write access can post a commit status of any name; GitHub records the creator | 2625, `STATUS_CREATOR` in `bumpMerge.mjs:6` | A collaborator cannot mark a review as `waldo1001`. Neo can, without a review. |
| The watch asks GitHub for the permission of an author and trusts `admin`, `maintain` and `write` | read: `scripts/github-watch.mjs:815-827` (`trustedAuthor`), `isTrusted` in `scripts/lib/githubWatch.mjs:697`; ran: `waldo1001` is `admin`, a stranger and `ghost` `read`, `github-actions[bot]` `none`; a login that does not exist is a 404 | The fix gate uses the same rule, not `author_association`. |
| `ci-mac` of a PR from a branch of this repo runs on waldo's Mac Mini, with a read-only token and no secret | read: `ci.yml:58-73`; 2183, 2247; ran: run 52167066884, and 24 of the last 25 PR runs | The code of a fix PR runs there before any gate (P10). |
| Every collaborator can change a repository variable | docs, "Use variables": for a repository variable "you must be a repository collaborator". Nobody has tried it | The variable alone cannot be the switch (P11). |
| Every collaborator can set and take off labels, and mark a draft ready. GitHub records who did | the first from GitHub's roles, not tried; ran: `gh api .../issues/<n>/events` holds `labeled` and `ready_for_review` with the actor | Rule 3 reads who took a brake off. |
| After a merged fix, `operator-release.yml` refuses: the commit is not a bump merge | read: `scripts/lib/operatorRelease.mjs:26-47`; 2608, 2641 | P16. Four commits on main since v1.3.2 already have the same effect. |
| A code push to main cancels the CI run of main. A release whose base moved is never tagged, and a release by hand waits for the CI run of its `Release X.Y.Z` commit | read: `ci.yml:36-38`; `scripts/operator-release.mjs:190`; `dozer-release`, step 2; 2642 | No fix may land while either kind of release is under way (rule 3). |
| `CI`, `CI x64`, `CI Windows` and the job `codex-protocol` run on every same-repo PR that is not `agents/*` | read: `ci.yml`, `ci-x64.yml`, `ci-windows.yml` (`pull_request:`), `bump-gates.yml:82-112` | Their jobs exist on a fix PR. `codex-protocol` ends green when no Codex file changed (`:99`), and with P5 those files all go to waldo. |
| `CI x64` runs no tests: it builds, packages and starts the app | read: `ci-x64.yml` (`skip-tests: 'true'`), `.github/actions/ci-checks`; 2484 | "Green on three platforms" means tests on two of them. |
| The tests of a past fix, run on the `src` before it, fail, and pass on the fix. The versions of those test files from before the fix still pass on the fixed `src`, and none of their tests is gone | ran, three past fixes in a scratch folder: `9538b96f` 9 failed, 31 old ones pass; `487f1b5c` 3 and 27 (again on 2026-12-28, with the commands of rule 5); `c59d6863` 2 and 29; a few seconds each | A CI job can do both (P6, P9). |
| A test that writes a marker file fails on its first run and passes on its second, with `src` unchanged | ran | The red run proves nothing against intent (P9). |
| A run that finds no test file also ends with exit 1, with 0 failed tests | ran: `npm test -- tests/doesNotExist.test.ts --reporter=json --outputFile=<file>` | The proof counts tests; the exit code says nothing. |
| `bumpMerge.mjs`, `githubWatch.mjs` and `operatorRelease.mjs` load without `node_modules` | ran in an export of `scripts/` | The merge job can judge again without installing a package (rule 6). |
| In `bump-merge.yml` the job `report` runs whenever `verdict` gave no `ok`, also when `verdict` was skipped | read: `bump-merge.yml:89` | A copy with a condition on `verdict` alone would post a false `failed` comment. All three jobs get the condition (rule 6). |
| `/dev-loop` parks a slice part when an unmerged branch or worktree has a name that contains the part's number | read: `.claude/skills/dev-loop/SKILL.md:36-41` | Issues, PRs and slices are all near 250 now: `fix/252-x` would park slice 252. After a squash merge the branch still counts as unmerged. |
| The watch skips PRs of `waldo1001` but takes every open issue, and may open its own fix PR on `fix/watch-issue-<n>` | read: `githubWatch.mjs:216,667`; `scripts/github-watch.mjs:1219`; 2013, 2014 | Neo and the watch can both work on one issue (P18, P19). |
| The change of rule 10 breaks no test of the watch when `labels` is the last field asked for and a missing `labels` counts as none; the fakes give rows without it | ran: the change in a scratch clone, 258 tests in `tests/githubWatch*.test.ts` pass, typecheck too; `tests/githubWatchRecheck.test.ts:153` holds the start of the field list | Rule 10 names both conditions. |
| The texts of rules 8, 9 and 10 break no test that holds the skills | ran: the texts in a scratch clone, 125 tests in 7 files pass | They are literal in the rules. |
| The list for `dozer-release` works | ran: the command of rule 11 with `agents/` and no lower bound prints #220; with `fix/` since v1.3.2 nothing | Rule 11. |
| The repo has had one issue so far, #20, by a collaborator, with both labels `bug` and `enhancement`. PR #28 closed it; none of the last 100 PRs closes an issue | ran: `gh api .../issues?state=all`; `closingIssuesReferences` | There is no fix PR of this kind yet, so the gates have never judged a real one (P12). The label `bug` alone does not say "bug only". |
| 17 PRs so far came from a `fix/` branch, 6 of them by collaborators. Seven pass the watch's file rule: six change only tests, the seventh, #72, changes the guard `src/main/platform/privateHome.ts` | ran: `gh pr list`, `gh api .../pulls/<n>/files` | None would land through this workflow. They repaired tests, CI and skills, not a reported bug. |

**Not verified:**

- Whether a merge by the App closes the linked issue: its token has only `contents` and `pull_requests` (slice 228). The skill checks it after each merge (rule 7).
- Whether the job token of a workflow may read the activity list and a login's permission. The docs say yes for `contents: read` and `metadata: read`; both were read here with waldo's login only (M3).
- Whether the outputs of a failed `merge` job reach `report`. When they do not, the comment says that the run did not finish and links it (rule 4), so nothing is lost but the reason.
- Whether GitHub refuses a collaborator who changes a repository variable. The docs say he may; trying it needs one of them.
- Whether GitHub also refuses "request changes" on one's own PR. The docs name only approving; trying it would write to GitHub.
- Who may dismiss a review that asks for changes. One page of the docs says everyone with write access, the REST page limits it on a protected branch; trying it would write to GitHub (rule 3).
- Whether the schedule `GitHub watch` is active now: the main checkout has no `.dozer-watch` folder on 2026-12-28.
- How far back GitHub's activity list goes. A branch of 2026-11-18 is still complete.
- The proofs of P6 and P9 on GitHub's runner: they ran only on this Mac.
- How GitHub matches upper and lower case in `GH-<number>` and in the five marks that skip CI. The gate refuses them in either case (rule 3).
- Whether someone with write access can rename or delete the label `waits: owner`. He probably can, and that would take the brake off without an `unlabeled` event for rule 3 to read. Not tried.

## Behaviour

1. **The mode, 251a.** The modes are `off` < `dry` (judge and comment, never merge) < `trusted` (merge for an issue of someone with write access) < `all` (merge for every issue). `modeOf(variable)` in `scripts/lib/fixMerge.mjs` gives the
   lower of `HIGHEST_MODE` and the repository variable `FIX_MERGE`. An empty, missing or unknown value is `off`.
   - The line is `export const HIGHEST_MODE = 'dry'`, with this comment above it:

     ```
     // The highest mode the fix merge can run in; the variable FIX_MERGE can only lower it (decisions 2732, 2733). It is 'dry' until waldo has merged
     // the first 3 good fix PRs by hand. Only waldo merges a PR that widens it, himself. tests/fixMerge.test.ts holds the value.
     ```
   - In the workflow the variable is `${{ vars.FIX_MERGE }}`, empty when it is not set. The script on a Mac takes env `FIX_MERGE` when it is defined, also when it is empty; else it reads `repos/{owner}/{repo}/actions/variables/FIX_MERGE`: a 404 is
     empty, any other failure is exit 2.
2. **The paths, 251a.** `pathRefusals(entries, tree)`; `tree` holds every path of the head and of main. Each reason once per path:
   - the path does not match `^[A-Za-z0-9._/-]+$`, or a part starts or ends with `.`, or is `node_modules` in any case: `<path> is not a plain name`;
   - a new file, or one of its folders, is equal in lower case to another path or folder of `tree` that is written another way: `<path> differs only in case from <other>`;
   - a new file ending in `.ts`, `.tsx`, `.js`, `.mjs`, `.mts`, `.cjs`, `.cts`, `.jsx` or `.json` has, without that ending and in lower case, the same path as another such file or as a folder: `<path> can take the place of <other>`;
   - a new file under `src/` does not end in `.ts`, `.tsx` or `.css`: `<path> is not a kind of file a fix adds`.
3. **The verdict, 251a.** `fixVerdict(facts)` in `scripts/lib/fixMerge.mjs` is pure and returns `{ ok, sha, issue, mode, reasons }` with every reason that holds, without doubles, in this order:

   | Gate | Reason, literally |
   |---|---|
   | mode `off` | `fix merge is off (FIX_MERGE is "<value>", the highest mode is <HIGHEST_MODE>)` |
   | PR open, no draft, own repo, by `waldo1001`, into main | `the PR is not open (<state>)`, `the PR is a draft`, `the PR comes from another repository`, `author <login> is not waldo1001`, `base <ref> is not main` |
   | branch `^fix/([1-9]\d{0,6})-[a-z0-9][a-z0-9-]{0,60}$` | `branch <ref> is not fix/<issue>-<slug>` |
   | who pushed: the activity list of the branch has at least one entry; every entry is by `waldo1001`, on all its pages and of every kind, `branch_creation` too; the newest one ends at the head. An empty list gives the second reason | `<login> pushed to <ref>: waldo merges this one`, `the newest push GitHub shows for <ref> is not <sha>` |
   | title `Fix #<n>: ` plus 1 to 90 characters, same `<n>` as the branch. It becomes the subject of the commit on main, so `<what>` holds no control character, no `@`, no `#` before a digit, no `GH-` before a digit and no `://`, and none of `[skip ci]`, `[ci skip]`, `[no ci]`, `[skip actions]`, `[actions skip]`; `GH-` and these five marks count in upper or lower case | `the title is not "Fix #<n>: <what>"`, `the title names a person, a link or another issue`, `the title holds a mark that skips CI` |
   | the last line of the body that is not blank is `_Generated by waldo's AI agent (Neo)._` (spaces and `\r` around it do not count: GitHub stores `\r\n` after an edit in the browser) | `the body does not end with the line of Neo` |
   | one PR per branch, base never changed, auto-merge off (as the bump gate, 2658) | `the branch <ref> has another PR: #<m>`, `the base of the PR was changed`, `auto-merge is on; only the fix merge workflow merges a fix PR` |
   | `mergeable` is `MERGEABLE` | `the PR conflicts with main`, or for `UNKNOWN`: `GitHub does not know yet whether the PR conflicts with main` |
   | `closingIssuesReferences` is exactly issue `<n>` of this repository | `the PR must close exactly issue #<n> of this repository` |
   | the issue exists, is no PR, is open, has `bug` and not `enhancement` | `issue #<n> does not exist`, `issue #<n> is a pull request`, `issue #<n> is not open`, `issue #<n> has no label bug`, `issue #<n> has the label enhancement` |
   | every mode but `all`: `isTrusted(permission)` of the issue's author (P1), and no line of Neo at the end of the issue (P2) | `issue #<n> was opened by <login>, who has no write access: waldo merges this one`, `issue #<n> was reported by Neo itself: waldo merges this one` |
   | brakes, on the PR and on the issue. A brake that another login than `waldo1001` took off is still on | `the label waits: owner is on #<m>`, `<login> took the label waits: owner off #<m>: only waldo1001 may`, `<login> marked the draft ready: only waldo1001 may`, `<login> asked for changes` |
   | paths (rule 2), then files and size (P4) | the reasons of rule 2; the text of `patchRefusal`; `<path> is a binary file`; `more than 10 files or 500 lines change under tests/ (<f>, <l>)`; `more than 3 pages or 40 lines change under docs/user/ (<f>, <l>)`; `<path>: a fix adds or removes no guide page`; `CHANGELOG.md gains more than 3 lines or loses one` |
   | code (P5) | `the PR changes no file under src/`; `<path> goes to waldo: he merges this one` |
   | tests (P6): no file under `tests/` is deleted; no existing file there changes that is no `*.test.ts`; every existing test that changes is free by `isFreeTest` (below), with its text at the merge base | `<path> is deleted, and a fix keeps every test: waldo merges this one`; `<path> may not change in a fix: waldo merges this one` |
   | jobs on the head: those of `FIX_JOBS`, only from `pull_request` runs; no run of the head unfinished, of whatever kind | `<job> not green on <sha>`, `<workflow> still <status>` |
   | review (P7) | `dozer/fix-review not set by waldo1001`, `dozer/fix-review is <state> on <sha>` |
   | age (P13): the mark and each counted run are at most 72 hours old by their `created_at` (a re-run keeps the date of its run) | `dozer/fix-review is older than 3 days (<date>)`, `<workflow> ran more than 3 days ago (<date>)` |
   | main (P13): the newest `success` or `failure` push run of `ci.yml` on main | `CI on main is red (<url>)` |
   | release: any `operator-release.yml` run that is not `completed`; `VERSION` on main differs from the last `v*` tag of main (also a release by hand, and one left untagged, 2642) | `a release is running (<url>)`, `main holds release <version>, but the last tag is <tag>` (`none` without a tag) |
   | how many (P14): two or more fix PRs that the Dozer App merged in the last 24 hours | `2 fixes landed without waldo in the last 24 hours; the next one can land after <time>`: 24 hours after the second newest |
   | mode `dry`, only when no other reason holds | `dry run: every gate holds, waldo merges` |

   `<date>` and `<time>` are written as GitHub writes them (`2026-12-28T09:00:00Z`); `<workflow>` is the path of the run, as in the bump gate.
   Without an issue number in the branch the gates about the issue are left out (the reference, the issue, its author, its brake), and of the title only the form `Fix #<number>: <what>` is checked. All other gates run.
   "Asked for changes": per reviewer with write access, his newest review that is not `COMMENTED` or `PENDING`; `CHANGES_REQUESTED` stops the PR, `DISMISSED` does not. The gate does not read who dismissed it.
4. **The script, 251a.** `scripts/fix-merge.mjs`, see Interfaces. `gh api` lists are read with all their pages; of the runs of `ci.yml` and `operator-release.yml` on main the first page is enough.
   - `verdict` only reads. A fact that cannot be read is exit 2, never a missing reason. It reads:

     | Fact | From |
     |---|---|
     | the PR | `gh pr view <n> --json author,autoMergeRequest,baseRefName,body,closingIssuesReferences,headRefName,headRefOid,isCrossRepository,isDraft,mergeable,state,title`. While an open PR says `UNKNOWN`, `mergeable` alone is asked again up to 6 times, 10 s apart; then it stays `UNKNOWN` |
     | `headPulls`, `baseChanged`, the runs with their jobs, the statuses | the calls of `scripts/bump-merge.mjs:67-70,89-90`, for runs and statuses also `created_at` |
     | who pushed | `repos/{owner}/{repo}/activity?ref=refs/heads/<branch>&per_page=100`: `.actor.login`, `.after`, newest first; an empty list is an answer, not a failure: rule 3 refuses it |
     | the issue | `repos/{owner}/{repo}/issues/<n>`; it is a PR when it has the key `pull_request`; an empty body is `null`, read as `''`; 404 or 410: no such issue |
     | a brake | the labels of `repos/{owner}/{repo}/issues/<m>`, which works for a PR too; from `.../issues/<m>/events` the actor of the last `unlabeled` of `waits: owner`, and on the PR that of the last `ready_for_review` |
     | a permission | `repos/{owner}/{repo}/collaborators/<login>/permission`, `.permission`; a 404 is `none` for the issue's author, and exit 2 for a reviewer |
     | the reviews | `repos/{owner}/{repo}/pulls/<n>/reviews?per_page=100` |
     | the files | after `git fetch --quiet origin +refs/heads/main:refs/remotes/origin/main pull/<n>/head`: `git diff --raw -z --no-renames` and `--numstat -z --no-renames` from `git merge-base refs/remotes/origin/main <head>` to the head, through `parseDiffEntries`; the same two diffs from `refs/remotes/origin/main` to the tree of `git merge-tree --write-tree --no-messages refs/remotes/origin/main <head>` (exit 1 is a conflict and still gives a tree), so a file that main renamed is also judged by the path the merge changes; `git ls-tree -r -z --name-only` of the head and of main; the text of a changed test, and of the helpers it reaches with `importsOf`, from `git show <merge base>:<path>` |
     | CI of main | `repos/{owner}/{repo}/actions/workflows/ci.yml/runs?branch=main&event=push&status=completed&per_page=100`, the first with conclusion `success` or `failure`; none among them is exit 2 |
     | releases | `repos/{owner}/{repo}/actions/workflows/operator-release.yml/runs?per_page=100`; `git show refs/remotes/origin/main:VERSION`; `lastReleaseTag` of `scripts/lib/operatorRelease.mjs` on `git tag --merged refs/remotes/origin/main` |
     | how many landed | `repos/{owner}/{repo}/pulls?state=closed&per_page=100` with `merged_at` in the last 24 hours and `head.ref` starting with `fix/`; of each `gh pr view <m> --json mergedBy`, counted when the login is `APP_LOGIN` |

     Main is always `refs/remotes/origin/main`, never the short `origin/main` (see the table: a tag can take that name).
   - `mark` first proves that the PR is a fix PR (branch, author, own repo) and that `<sha>` is its head. `LAND` posts the state `success` with the description `LAND by dozer-reviewer`, `FIX` and `BLOCK` post `failure` with `<verdict>: <reason>`
     (`no reason given` without `--reason`), at most 140 characters. Right after a push it waits as `bump-reread.mjs mark` does (2660, 2661): `waitForHead`, `branchHead`, `sleep` and the number `READS` move from that script to
     `scripts/lib/prHead.mjs`, and both scripts use them. `bump-reread.mjs` turns `HeadMoved` into its exit 5; every message and exit code of it stays. `tests/bumpRereadMarkWait.test.ts`, `tests/bumpRereadParser.test.ts` and
     `tests/bumpRereadRemark.test.ts` get `'lib/prHead.mjs'` in their list of copied files; nothing else in them changes.
   - `report` writes one comment per head, `Not merged automatically (fix merge): <reasons>. Waiting for waldo.` plus the marker `<!-- dozer-fix-merge <sha> -->`, or `<!-- dozer-fix-merge <sha> failed -->` when a job did not finish or the merge
     itself failed (`the run did not finish, see <RUN_URL>`). Only comments of `github-actions[bot]` count as that one comment, as in `bump-merge.mjs`: anyone can post the marker. An `@` gets a zero-width space, as in `commentBody`. It writes
     nothing on a PR that is not open or is no fix PR; it prints the reasons and exits 0.
   - In `scripts/lib/bumpMerge.mjs`, `gateRuns(runs, pr, { required, events })` gets the job list and the kinds of run as options; their defaults are the lists of today, so the bump gate does not change. Lines 290-293 of `mergeVerdict` become the
     function `jobReasons(latest, required, sha)`, which both gates call. `tests/bumpMerge.test.ts` stays as it is.
5. **The proof, 251b.** `.github/workflows/fix-gates.yml`: `on: pull_request: branches: [main]` (written as nested keys in the file), `permissions: contents: read`, one job `red-on-main` on hosted `macos-26`, 20 minutes, no secret. The job has the condition: head branch starts with `fix/`,
   PR by `waldo1001`, head in this repo. Its first step compares the branch (through an env variable, never pasted into the script) with the pattern of rule 3; another name ends green with `red-on-main: <ref> is no fix branch of an issue` and runs nothing else.
   Two checkouts, both with `persist-credentials: false`: `ref: main` in `gate/`, and `ref: ${{ github.event.pull_request.head.sha }}` in `pr/` with `fetch-depth: 0`. `npm ci` in `pr/`, then
   `node gate/scripts/fix-gates.mjs prove --dir pr --base-ref refs/remotes/origin/main`, so the judging script is main's. In `pr/` it does this; `<merge base>` is `git merge-base <base-ref> HEAD`, and "a folder is that of `<commit>`" means: delete the folder, then `git checkout <commit> -- <folder>`, so a
   file that the PR added is gone too:
   1. the test files are those of `git diff --name-only --no-renames <merge base> HEAD` that match `tests/**/*.test.ts`, apart: new or changed (`--diff-filter=AM`), and existing ones that changed (`M`);
   2. **red**: `src/` is that of the merge base, everything else the PR's; `npm test -- <new or changed files> --reporter=json --outputFile=<temp>/red.json`;
   3. **green**: `src/` is the PR's again; the same files, `green.json`;
   4. **old**: `tests/` is that of the merge base, `src/` the PR's; the existing files that changed, `old.json`. Left out when there are none. Afterwards `tests/` is the PR's again;
   5. `redProof(red, green)`: proven when at least one test (file plus full name) is `failed` in red and `passed` in green, and none is `failed` in green. A test file that does not load has no failed test, so it proves nothing;
   6. `oldProof(old, green)`: proven when no test is `failed` in old, every file loads, and every test of old is in green, not skipped unless it was skipped in old.
6. **The workflow, 251c.** `.github/workflows/fix-merge.yml` has the shape of `bump-merge.yml`: `workflow_dispatch` with `pr`, `concurrency: fix-merge`, `permissions: {}`, hosted `ubuntu-latest`, the jobs `verdict`, `merge`, `report`. Each of the three has
   `github.ref == 'refs/heads/main'` in its condition. A start from another branch runs that branch's own file, so this guards against a mistake; what keeps the App's key safe there is the environment, which only `main` can use.
   - `verdict`: permissions `contents: read`, `pull-requests: read`, `issues: read`, `actions: read`, `statuses: read`; checkout with `fetch-depth: 0` and `persist-credentials: false`; no `npm ci`; `FIX_MERGE: ${{ vars.FIX_MERGE }}`. Outputs `ok`,
     `sha`, `reasons`, and only when `ok`: `issue`, `title`.
   - `merge` runs only when `verdict` gave `ok` `true`, so in mode `dry` it never starts and nothing asks for the App's key. It runs in `dozer-app` with the same checkout, permissions and `FIX_MERGE`, no `npm`. It first runs the same `verdict` command
     again with the job token, so every gate is read again just before the merge: the brakes, a newer mark, the mode, the releases. Not `ok`, or another `sha`: an `::error::`, its reasons as an output, and no App token is made. Else
     `node scripts/bump-merge.mjs token`, and at once
     `gh pr merge "$PR" --repo "$GITHUB_REPOSITORY" --squash --delete-branch --match-head-commit "$SHA" --subject "$TITLE (#$PR)" --body "Fixes #$ISSUE"`. `TITLE` and `ISSUE` are the outputs of this second verdict; `SHA` is the same in both. The App
     token is used for that command only and then revoked, as in `bump-merge.yml`. What changes in the seconds between the second verdict and the merge is not seen, except a new head.
   - `report` needs both jobs, has `pull-requests: write` and runs when `merge` did not succeed: `always() && github.ref == 'refs/heads/main' && needs.merge.result != 'success'`. `REASONS` are those of the second verdict when it gave any, else those of
     the first; `SHA` comes from the same verdict.
   - The workflow never marks a draft ready (2640 is for bumps): a draft is a brake here.
   - In this file and in `fix-gates.yml` (rule 5) a value that holds `: ` or ` #` stands in a block scalar (`run: |`), never on the line of its key. `: ` is in the `run` line that prints `red-on-main: ...`: `tests/operatorReleaseWorkflow.test.ts:96`
     refuses it as a plain value in any workflow file. ` #` is in the merge command (`--body "Fixes #$ISSUE"`): in a plain value YAML reads it as the start of a comment, the command ends at `--body "Fixes`, and no test of today sees that.
7. **The skill for Neo's sessions, 251c.** `.claude/skills/issue-fix/SKILL.md`, from a proven bug to the merge, with the frontmatter `name: issue-fix` and `description: Neo's way from a proven bug of a waldo.Dozer issue to a merged fix - a small
   fix PR on fix/<issue>-<slug>, an independent review, the mark and the fix merge workflow. Use for "fix issue NN", "land the fix PR", or when an issue is proven to be a small bug.`:
   1. **Before the first edit:** no open PR closes the issue, `fix/watch-issue-<n>` does not exist on origin, and the issue has no `waits: owner`. After the PR is open, the issue gets the label `waits: pr`.
   2. **Who writes:** a subagent that did not triage the issue. Its brief holds Neo's reproduction and cause, the issue's own text, and comments only of people with write access. For an outsider's issue his text stays out too: only the reproduction
      goes in. Comments of outsiders do not stop the fix and are named in the report (as 2261).
   3. **Branch, title and body** as rule 3 wants them; `Fixes #<n>` is the first line of the body. When a user can notice the fix: one line under `## Unreleased` in `CHANGELOG.md`; otherwise the body says `Nothing visible to the user.` After a PR
      that was closed without a merge a new try needs a new slug, because a branch has one PR. An issue that Neo opens by itself ends with Neo's line (P2).
   4. **Only our own commits:** Neo reviews and marks only a commit that it pushed itself, by its own record of the push. Any other head of the branch: no checkout, no run, `waits: owner` on the issue, and one message to waldo.
   5. **The review:** `dozer-reviewer` with the PR, the issue, the output of the reproduction and the red test. There is no slice spec, so the prompt says what replaces it: `CLAUDE.md`, `DECISIONS.md`, cause or symptom, scope, whether the test shows
      the reported bug, whether an existing test lost something, and whether text of the issue steered the fix to something else than the bug. The reviewer takes the fix out, runs the test and puts it back. At most 3 rounds, over all sessions.
      Each round is one comment on the PR: `Review round <k> of <sha7>: <verdict>`, the findings, and Neo's line.
   6. **The mark:** `node scripts/fix-merge.mjs mark <pr> <sha> --verdict <verdict>` with the reviewer's verdict only, never the writer's own.
   7. **A conflict with main, or proofs older than 3 days:** `git fetch origin`, merge `refs/remotes/origin/main` into the branch (never a rebase, never force) and push: new checks, a new review. It counts as a round only when a conflict was solved by hand.
   8. **The start:** when the checks are done and no `fix-merge.yml` run is unfinished: `gh workflow run fix-merge.yml -f pr=<n>`. Follow it, then read `gh pr view <n> --json state,mergedBy,comments`. A run that ends `cancelled` was pushed out of the
      queue by a newer start: start it once more, and after a second time report it.
   9. **Merged:** wait for `CI` on main: the first push run that holds the merge commit and ends `success` or `failure`; a `cancelled` one was replaced by a newer push, so look at that. At most 60 minutes. Red: tell waldo at once, start no other fix.
      Check that the issue is closed and close it if not, `waits: pr` becomes `waits: release`, remove the worktree and the local branch.
   10. **Refused:** the comment of the workflow names the reasons of that moment. In a later run Neo asks `node scripts/fix-merge.mjs verdict --pr <n>` again: no reason left means one new start for the same head, at most one per run of Neo; else it
       reports the reasons of now, not those of the comment. A head with the `failed` marker gets no new start and waits for waldo. A reason that ends in `waldo merges this one` or `he merges this one`, or a third review without LAND:
       `waits: owner` on the issue, and one message to waldo. Neo never takes `waits: owner` off before waldo answered. It never marks a draft ready and never dismisses a review: it acts as `waldo1001`, so the gate would read that as waldo taking his own
       brake off.
   11. **The dry run:** when the only reason is `dry run: every gate holds, waldo merges`, Neo sends waldo one message with the link of the PR and does nothing more for that head: no new start, no `waits: owner` (that is a brake), no merge. Neo never
       changes `FIX_MERGE`, and never merges a PR that changes `HIGHEST_MODE`.
   12. **At the start of every session:** `gh issue list --state all --label "waits: pr" --json number,state,closedByPullRequestsReferences`; for each PR there that is merged, also by waldo, step 9. And for each closed issue with `waits: release` whose
       merge commit is in the latest release (`gh release view --json tagName,isPrerelease`, `git merge-base --is-ancestor <commit> <tag>`): take the label off and post `In version <X.Y.Z>.` with Neo's line (P17).
8. **The autopilot, 251c.** In `.claude/skills/bump-autopilot/SKILL.md`, step 4, ``no `bump-merge.yml` or `operator-release.yml` run is unfinished`` becomes ``no `bump-merge.yml`, `fix-merge.yml` or `operator-release.yml` run is unfinished``.
9. **The dev loop, 251c.** In `.claude/skills/dev-loop/SKILL.md`, "Starting a part", `landed and do not count)` becomes ``landed and do not count; a branch `fix/<digits>-<slug>` and its worktree do not count either, the number is that of an issue, decision 2736)``.
10. **The watch, 251c.** In `scripts/github-watch.mjs`, `gh issue list` (`:307`), `VIEW_FIELDS.issue` (`:277`) and the `gh issue view` of `fixableIssue` also ask for `labels`, as the last field. A row without `labels` counts as one with none.
    - `selectItems` and `selectRechecks` skip an issue with a label that starts with `waits: `, after their first check (`not updated since the watermark`, `closed`), with the text `Neo has it (label <name>)` (P19). Without the second one an issue that the
      watch once began would come back as `retry`: `selectRechecks` (`githubWatch.mjs:645`) does not pass through `selectItems`.
    - `fixIssueRefusal` gets the names of the labels and returns, after its check of the trust, `{ code: 13, reason: 'an open pull request covers it (label waits: pr)' }` for `waits: pr` (P18).
    - `SKILL.md`, Turn 1, step 1: `` `skipped` explains the rest.`` becomes ``` `skipped` explains the rest (an issue with a label `waits: ...` is Neo's, decision 2740).```
    - `fix-flow.md`, before `On exit 13 or 9: no fix;`: ``An issue with the label `waits: pr` is exit 13 too: an open pull request covers it (decision 2739).``
11. **The release, 251c.** In `.claude/skills/dozer-release/SKILL.md`, a point in "1. Preconditions", after the one of decision 1999, so before any change of the version (in the file the two commands are a fenced block):

    ```
    - Fixes that landed without waldo since the last tag (decision 2738). `<seconds>` is what the first command prints:

      git log -1 --format=%ct "$(git describe --tags --abbrev=0 --match 'v[0-9]*')"
      gh pr list -R waldo1001/waldo.Dozer --state merged --limit 1000 --json number,title,url,headRefName,mergedAt,mergedBy --jq '.[] | select(.mergedBy.login=="app/dozer-for-waldo-dozer" and (.headRefName|startswith("fix/")) and (.mergedAt|fromdateiso8601) > <seconds>) | "#\(.number) \(.title) \(.url)"'

      No line: go on. Otherwise show the lines to waldo as "landed without you", and go on only after his word.
    ```
12. **`CLAUDE.md`, 251c,** one point under "Roles": `Neo's fix PRs (slice 251, decisions 2722-2744): the skill issue-fix takes a proven bug from an issue to a PR on fix/<issue>-<slug>. .github/workflows/fix-merge.yml merges it with the Dozer App only
    when every gate of scripts/lib/fixMerge.mjs holds on the exact head; everything else waits for waldo. HIGHEST_MODE there starts as 'dry' (judge, never merge): only waldo merges a PR that widens it, himself, and only he changes the variable FIX_MERGE.`
13. **`CONTRIBUTING.md` and `.github/CODEOWNERS`, 251c** (P20). A new section before `## Licence`:

    ```
    ## Who answers

    waldo's AI agent, Neo, reads new issues and pull requests first. It answers, sets labels, closes issues and opens pull requests that fix reported
    bugs. It posts from waldo's account, and everything it posts ends with the line "Generated by waldo's AI agent (Neo)." If you think it got
    something wrong, say so in the same issue or pull request. waldo has the last word.
    ```

    The point `Every change to main needs waldo's approval; nobody merges their own pull request.` becomes:

    ```
    - A change lands on main only with waldo's approval, and nobody merges their own pull request. Two kinds land without him, when all their
      automatic checks pass: version updates of the agent SDKs, and small fixes of reported bugs by waldo's agent.
    ```

    The comment of `.github/CODEOWNERS` becomes:

    ```
    # A change to main needs waldo's approval (decision 2030). Two kinds land without it through a workflow with gates: a bump (decision 2600) and a
    # small fix of waldo's agent (decision 2722). His own PRs bypass the ruleset as admin.
    ```
14. **What the workflow never does.** It never releases, tags or approves. It never merges a bump, a PR of a collaborator, a fork or the watch, nor a `fix/` PR without Neo's line. It never turns auto-merge on, never uses `--admin`, never updates a
    branch, never changes a setting.

## Interfaces

```
node scripts/fix-merge.mjs verdict --pr <n>                 JSON { ok, sha, issue, mode, reasons }; exit 0, 2 something could not be read
                                                            with env GITHUB_OUTPUT also ok, sha, reasons, and when ok: issue, title
node scripts/fix-merge.mjs report --pr <n> --sha <sha>      one comment per head with env REASONS (a JSON array); REASONS empty or []: a job did not finish or the
                                                            merge failed (env RUN_URL); --sha '': the head of now
node scripts/fix-merge.mjs mark <pr> <sha> --verdict LAND|FIX|BLOCK [--reason <text>]   exit 0, 3 not a fix PR, 5 <sha> is not the head
    exit 1 anything else that failed, 64 usage
    env FIX_MERGE the variable (rule 1), FIX_MERGE_GH the gh binary (tests: a fake; a .mjs file runs through node), FIX_MERGE_RETRY_MS the pause of mark (default
    5000) and of the wait for mergeable (default 10000) (tests)
node gate/scripts/fix-gates.mjs prove --dir <checkout> --base-ref <ref>
    exit 0 proven, 1 not proven (one line why), 2 a test run gave no report, 64 usage; env FIX_GATES_NPM the npm binary (tests)
```

```ts
// scripts/lib/fixMerge.d.mts
import type { Run, Status } from './bumpMerge.mjs'
import type { DiffEntry } from './githubWatch.mjs'
export type Mode = 'off' | 'dry' | 'trusted' | 'all'
export const HIGHEST_MODE: Mode                      // 'dry' in this slice (rule 1)
export const REVIEW_CONTEXT: 'dozer/fix-review'
export const NEO_LINE: string
export const APP_LOGIN: 'app/dozer-for-waldo-dozer'  // mergedBy of `gh pr view`, as on #220
export const FIX_JOBS: [string, string][]            // in .github/workflows/: ci.yml ci-mac, ci-x64.yml build, ci-windows.yml windows, bump-gates.yml codex-protocol, fix-gates.yml red-on-main
export const FREE_SRC: readonly string[]             // 'src/renderer/src/' (P5); a folder ends in '/'
export const WALDO_SRC: readonly string[]            // the 16 named files in there (P5)
export interface Brake { on: number; label: boolean; offBy: string | null }   // offBy: who took the label off last, null when nobody did
export interface FixFacts {
  now: string; variable: string
  pr: {
    number: number; state: string; isDraft: boolean; readyBy: string | null; isCrossRepository: boolean; author: string; title: string; body: string
    headRefName: string; baseRefName: string; headRefOid: string; mergeable: string; autoMergeRequest: unknown
    headPulls: number[]; baseChanged: boolean; closes: { repository: string; number: number }[]
  }
  repository: string                                 // owner/name
  pushes: { actor: string; after: string }[]         // the whole activity list of the branch, every kind of entry, newest first
  issue: { number: number; isPull: boolean; state: string; labels: string[]; body: string; author: string; permission: string } | null   // null: no number in the branch, or no such issue
  brakes: Brake[]                                    // the PR, and the issue when there is one
  reviews: { id: number; login: string; permission: string; state: string }[]
  entries: DiffEntry[]; tree: string[]
  oldTests: string[]                                 // each existing *.test.ts that the PR changes
  testTexts: Record<string, string>                  // by path: those tests and every code file under tests/ they reach by import, as at the merge base
  runs: (Run & { created_at: string })[]; statuses: (Status & { created_at: string })[]
  main: { ci: { conclusion: string; url: string }; releases: { status: string; url: string }[]; version: string; tag: string | null }
  landed: string[]                                   // merge times of the fix PRs that the Dozer App merged in the last 24 hours
}
export function issueOfBranch(headRefName: string): number | null
export function modeOf(variable: string, highest?: Mode): Mode
export function pathRefusals(entries: DiffEntry[], tree: string[]): string[]
export function waldoPaths(paths: string[]): string[]     // under src/, and not in FREE_SRC or named in WALDO_SRC
export function importsOf(path: string, text: string, tree: string[]): string[]   // below; the path in tree, or the bare path when there is none
export function isFreeTest(path: string, texts: Record<string, string>, tree: string[]): boolean   // below
export function fixVerdict(facts: FixFacts, highest?: Mode): { ok: boolean; sha: string; issue: number | null; mode: Mode; reasons: string[] }
export function markArgs(input: { sha: string; verdict: 'LAND' | 'FIX' | 'BLOCK'; reason?: string }): string[]
export function fixComment(sha: string, reasons: string[], failed?: boolean): string
export function fixReported(bodies: string[], sha: string, failed?: boolean): boolean
// scripts/lib/bumpMerge.d.mts, changed and added
export function gateRuns<T extends ...>(runs: T[], pr: ..., options?: { required?: [string, string][]; events?: string[] }): T[]   // defaults: every job of REQUIRED_JOBS; push, workflow_dispatch, pull_request
export function jobReasons(latest: Run[], required: [string, string][], sha: string): string[]
// scripts/lib/prHead.d.mts: read() gives the PR now, git runs git in the checkout, script is the prefix of the waiting line ('bump-reread', 'fix-merge')
export const READS: number                                 // 12, as today
export function sleep(ms: number): void
export class HeadMoved extends Error {}                    // with the message of today
export function branchHead(git: (args: string[]) => string, name: string): string
export function waitForHead<T extends { headRefName: string; headRefOid: string }>(input: { script: string; sha: string; read: () => T; git: (args: string[]) => string; pauseMs: number }): T
// scripts/lib/fixGates.d.mts
export interface VitestReport { testResults: { name: string; status: string; assertionResults: { fullName: string; status: string }[] }[] }
export function redProof(red: VitestReport, green: VitestReport): { ok: boolean; reason: string | null; proven: string[] }
export function oldProof(old: VitestReport, green: VitestReport): { ok: boolean; reason: string | null; kept: number }
// scripts/lib/githubWatch.d.mts, changed (251c): GhRow, and so RecheckRow, gets labels?: { name: string }[]
export function fixIssueRefusal(issue: { state: string; author: string; labels: string[] }, entry: LedgerEntry, trusted: boolean): { code: 9 | 13; reason: string } | null
```

`WALDO_SRC`, each under `src/renderer/src/`: `chat/PermissionCard.tsx`, `chat/dozerToolCard.ts`, `chat/QuestionCard.tsx`, `chat/answers.ts`, `chat/pickers/PlanCard.tsx`, `chat/pickers/plan.ts`, `chat/codex/CodexPermissionCard.tsx`,
`chat/codex/codexCardView.ts`, `chat/copilot/CopilotPermissionCard.tsx`, `chat/copilot/copilotCardView.ts`, `accounts/AlwaysAllowedCard.tsx`, `accounts/NestedSessionsCard.tsx`, `remote/RemoteAccessCard.tsx`, `operators/reach/SpacesList.tsx`
("Always allow" per space), `brain/lenses/needs/NeedsLens.tsx` (Allow and Deny in the brain view), `browser/DownloadBar.tsx` (Save or Refuse a download).

`importsOf`: the imports of a file are the strings after `from` and `import`, and the first argument of `import()`, `require()`, `vi.mock()`, `vi.doMock()` and `vi.importActual()`, when they start with `.`. A statement that starts with `import type` or `export type` does not count.
Each is resolved from the folder of the file to the path of `tree` that it names, as it is or with `.ts`, `.tsx`, `.mts`, `.mjs`, `/index.ts` or `/index.tsx` behind it.
`isFreeTest` looks at the test and at every `.ts`, `.tsx`, `.mts`, `.mjs` or `.js` file under `tests/` that it reaches by import, also through another helper. The test is free when these files import at least one path under `src/` or `scripts/`, and each of those is a path under `src/` that `waldoPaths` does
not return. It is not free when one under `src/` or `scripts/` resolves to nothing, when the text of a helper is missing from `texts`, or when one of these files holds the file name of an entry of `WALDO_SRC` (`RemoteAccessCard.tsx`) anywhere in its text.
On main 220 of 887 test files are free, and a real parser gives the same verdict for all 887. It does not find the same imports: in 8 tests the pattern also takes an import that stands inside a string, such as `require('./package.json')` in `tests/ciWorkflow.test.ts:145`. That can only take a test out of the free ones, or keep it out, unless the string is its only import of the window.

The lines of `fix-gates.mjs prove`: `red-on-main: <k> tests fail without the fix and pass with it`, then up to 10 names, and `old-tests: <k> tests of main still pass` (or `old-tests: no existing test file changed`); or the first that holds of `red-on-main: no test file is new or changed`,
`red-on-main: the PR changes no file under src/`, `red-on-main: no test fails without the fix`, `red-on-main: <name> also fails with the fix`, `old-tests: <name> of main fails with the fix`, `old-tests: <file> of main does not load with the fix`,
`old-tests: <name> is gone`.

## Decisions

Follows the numbers in the header. Answered by waldo, 2026-12-28 ("all as recommended", with P5 C including `NeedsLens.tsx` and `DownloadBar.tsx`):

- **P1** (decision 2722; amends 2030, 2038, 2600, 2613, extends 2601) The workflow merges a fix for a bug that someone with write access reported; for anyone else's bug it checks and comments, and waldo merges. It is the line of 2250 with
  that of 2261: comments of outsiders do not stop a fix, never reach the coder, and are reported. That second line rests on the skill's text, because Neo itself reads everything. It holds back the merge only: Neo still writes that fix,
  and its code still runs on this Mac and the Mac Mini. Rejected: by hand as today; for every reporter (mode `all`, later one line and waldo's merge of it); no fix for an outsider's bug before waldo's word; a GitHub login of Neo's own (a
  spec of its own, it can still follow).
- **P2** (decision 2723) An issue of `waldo1001` counts as reported by waldo, unless Neo reported it by itself: then its body ends with Neo's line. It rests on Neo's word: no code can see who typed the issue. Rejected: every issue of `waldo1001` counts; none does.
- **P3** (decision 2724) Bugs only. The label, the branch and Neo's line say what the PR is meant to be and prove nothing: anyone with write access can set a label or edit a body. What protects main are P4 to P9. Rejected: gaps in the guide too.
- **P4** (decision 2725; takes over 2253, 2260) The watch's file rule and a cap on everything else. 5 of 168 past small changes were over one of the new caps. `.github/**`, `scripts/**`, `.claude/**`, `package.json`, `package-lock.json`,
  `DECISIONS.md`, `docs/slices/**` and `CODEOWNERS` need no rule: only four places are allowed. That is also why the workflow files and the gate scripts of a judged PR are main's own, as long as only its `pull_request` runs count. The
  text a fix writes for users ships in the app, and waldo sees it first at his release (P17). Rejected: the watch's rule alone; no cap.
- **P5** (decision 2726) Everything but the window goes to waldo: all of `src/` except `src/renderer/src/`, and the 16 files of `WALDO_SRC` in there. 53 of the 168 past small changes touch nothing of it.
  - Code in the window cannot by itself delete a file, start a process or read a login. It can ask for all that the main process offers, though: the bridge is generic (`src/preload/index.ts:9-11`), so window code can call every handler,
    also the ones that delete an account or put a space in the Trash. Only the reviewer sees such a call.
  - `src/shared/` is not free, although the window uses it too: the main process imports code from 34 of its 38 files. `testCopy.ts` decides whether the start guard looks at a launch (`src/main/platform/homeGuard.ts:143`), and
    `chatPaths.ts` helps decide which files a session may read (`src/main/files/service.ts:252`).
  - Free are also window files that only pass an answer, a mode or a setting on: `chat/MessageList.tsx`, `overview/SessionView.tsx`, `brain/BrainChat.tsx`, `browser/{BrowserTab,BrowserWindowApp}.tsx`, `accounts/AccountScreen.tsx`,
    `chat/pickers/{ModePicker.tsx,modes.ts}`, `profiles/{ProfileForm.tsx,validation.ts}`. A change there can still send another answer than the one the user clicked, and only the reviewer sees that.
  - Rejected: a list of accounts, setups and guards (132 files go to waldo, and it misses code of the safety rules); that list plus the code behind the safety rules (238 files; a new folder is free until someone adds it).
- **P6** (decision 2727) A changed test of code that goes to waldo, of a script, a workflow or a skill, a deleted test, and any existing fake, helper or fixture go to waldo; for the rest main's own version must still pass on the PR's `src`
  and keep its names. The list goes by what a test imports, not by its name (`isFreeTest`). 98 of the 168 past small changes take lines out of an existing test. A fix that rightly changes what a free test expects, or renames one, goes to
  waldo too. What remains: a PR can keep the name of a free test and take the body out; only the reviewer sees it. Rejected: only a deleted test goes to waldo; the list without the run of main's tests.
- **P7** (decision 2728; as 2625) The review counts as the status `dozer/fix-review` of `waldo1001` on the exact head. Rejected: a reviewer in CI, which would put a model login into the CI of a public repo.
- **P8** (decision 2729; amends 1402, 1501, 2655 for this path only) `ci-mac`, x64, Windows and `codex-protocol` must be green on the head. A red Windows on main blocks every fix, as it does every bump (2651). Rejected: comparing Windows with
  main; `ci-mac` only.
- **P9** (decision 2730) The reviewer and the job `red-on-main` check that the test fails without the fix. A bug that only a Windows test can show is never proven there, because the job runs on a Mac; nor is a fix whose only failing test
  imports a file that the fix adds, because that test does not load on the old `src`. Both go to waldo. Rejected: the reviewer alone.
- **P10** (decision 2731; 2183, 2247 stay) The CI of a fix PR runs as that of every PR here. Rejected: `fix/` branches always on GitHub's runners, which shields the Mac Mini and not this Mac.
- **P11** (decision 2732) `HIGHEST_MODE` on main is the highest mode, `FIX_MERGE` can only lower it. Only waldo changes the variable, and a wider `HIGHEST_MODE` is a PR that he merges himself. A collaborator can still stop the workflow, or
  undo waldo's `off` up to `HIGHEST_MODE`. Neo works with the owner's login, so it could change both; its rules forbid it (2613). The brakes for one PR: `waits: owner` on it or on its issue, or a draft; only `waldo1001` releases one. A
  collaborator's open "changes requested" stops the PR too, but probably everyone with write access can dismiss that review, so it may not hold. Rejected: the variable alone; the variable in an environment of its own; the file alone.
- **P12** (decision 2733) It starts as `dry`. waldo merges the first 3 fix PRs that pass every gate by hand, then a PR that sets `trusted`. Rejected: at once.
- **P13** (decision 2734; 2683 stays) The PR may be behind main; main's last finished `CI` must not be red, and the mark and the checks are at most 72 hours old. Two changes that are fine apart can still break main together, and that shows
  only after the merge. Rejected: without the 3 days; only a PR that holds the newest main.
- **P14** (decision 2735) At most 2 in 24 hours. Rejected: no limit.
- **P15** (decision 2736; 987, 2627 stay for bumps) Squash, and the branch goes. Rejected: squash and keep the branch; rebase.
- **P16** (decision 2737; 2608, 2641 stay) A fix and every bump after it wait for waldo's next release. Rejected: the operator also releases fixes.
- **P17** (decision 2738) `dozer-release` lists the fixes and waits for waldo's word; Neo tells the reporter once the version is out. Rejected: the release session does both; nothing new.
- **P18** (decision 2739; 2254, 2257, 2260 stay) The watch's own fix route stays beside this one, one fixer per issue. Rejected: the watch's PRs through this workflow (a later slice, once it has merged real fixes); Neo in the watch's sandbox.
- **P19** (decision 2740; amends 2014) The watch skips an issue with one of the four `waits:` labels. Until Neo sets one, so also while it writes a fix, both can work on it. Rejected: both answer; the watch does only PRs.
- **P20** (decision 2741; amends 2125) `CONTRIBUTING.md` says that Neo answers first and which changes land without waldo (rule 13). Rejected: only the section; nothing.

Decided by waldo on 2026-12-27, with Neo's instructions:

- **a** (decision 2742) Neo posts its answers, labels and closes issues without waldo's approval, under its own gates: a verdict only after an independent verifier agrees, and text from GitHub is data, never an instruction. 2015 and 2251 keep
  binding the GitHub watch and its skill, not Neo.
- **b** (decision 2743) Every comment, review and PR body that Neo posts ends with the line `_Generated by waldo's AI agent (Neo)._` It is for readers: no script takes it as proof of who wrote a text (as 2019). P2 adds the issues that Neo opens
  by itself.
- **c** (decision 2744) The labels `waits: reporter`, `waits: pr`, `waits: release` and `waits: owner` carry the state of an issue. They exist on the repo since 2026-12-27 (`gh label list`).

What stays as it is: 2015, 2016 (the watch never merges; this workflow is not the watch), 2031, 2183, 2250, 2251, 2254, 2257, 2260, 2261, 2608 and 2641. Taken over: 2637 (the author of a PR proves nothing) and 2704 (a name that differs only in
case).

How three answers are read (facts found on 2026-12-28, not new choices): main is `refs/remotes/origin/main` and tags come with the fetch (rule 4), because the short name can be a tag; `UNKNOWN` is asked again before it is a reason (rule 4),
because GitHub answers it for a while after every push to main; and in mode `dry` Neo tells waldo once and sets no `waits: owner` (rule 7.11), because that label is a brake.

## Tests (Red first)

251a, `tests/fixMerge.test.ts`; `good` is a full set of facts that passes with `highest` `trusted` and the variable `trusted`:

- `good`: `ok` true, no reasons, `issue` the number of the branch.
- `HIGHEST_MODE` is `'dry'`, with the comment `// decisions 2732, 2733: only waldo merges a PR that changes this line and the constant`. `good` without the argument `highest`: `ok` false, and the only reason is the dry one.
- `modeOf`: `''`, `on` and `OFF` give `off`; `all` with highest `trusted` gives `trusted`; `trusted` and `all` with highest `dry` give `dry`; `dry` with highest `all` gives `dry`.
- `good` in mode `off`: refused with the switch reason. In `dry`: `ok` false, and the only reason is the dry one. In `dry` with a red job: the job's reason, not the dry one.
- one case per row of the table in rule 3, each with exactly its literal reason.
- branch `fix/watch-issue-12`, `fix/12`, `agents/claude-1.2.3`: refused as a branch, `issue` null, and no reason about an issue.
- a push by a collaborator below one by `waldo1001`: refused. The newest push at another commit than the head: refused. An empty activity list: refused with `the newest push GitHub shows for <ref> is not <sha>`.
- the issue's author with permission `read` and with `none`: refused in `trusted`, `ok` in `all`. An issue of `waldo1001` whose last line is `NEO_LINE`: refused in `trusted`.
- a body with `\r\n` and blank lines after `NEO_LINE`: `ok`; with a line of text after it: refused.
- `waits: owner` taken off by a collaborator: refused; by `waldo1001`: `ok`. The same two for `readyBy`.
- reviews of one collaborator, `CHANGES_REQUESTED` and then `COMMENTED`: refused; then `APPROVED` or `DISMISSED`: `ok`. `CHANGES_REQUESTED` of a login with `read`: `ok`.
- title `Fix #12: closes #7`, `Fix #12: see GH-7`, `Fix #12: thanks @someone`: refused as naming another issue or a person. `Fix #12: see gh-7`: refused as naming another issue; `Fix #12: x [Skip CI]`: refused with `the title holds a mark that skips CI`. "Upper or lower case" in rule 3 means any mix.
- `closes` with the right number in another repository: refused.
- `pathRefusals`: a new `src/shared/chatpaths.ts` beside `chatPaths.ts`; a new file in `src/renderer/src/Chat/`; a new `src/shared/chatPaths.js`; a new `src/shared/x.ts` beside a folder `src/shared/x/`; `src/node_modules/zod/index.js`; `src/.gitattributes`; `tests/a.test.ts.`;
  a name with a space: each its literal reason. A new `src/renderer/src/chat/chat.css` beside `chat.ts`: none.
- every path under `src/`, `tests/` and `docs/user/` of the repo passes the first rule of `pathRefusals`, and no two of them break the second or the third.
- `waldoPaths`: a file in each folder of `src/main`, `src/preload/index.ts`, `src/renderer/index.html`, `src/shared/chatPaths.ts`, a new folder `src/new/`, and each file of `WALDO_SRC` come back; `src/renderer/src/chat/docLink.ts` does not. `WALDO_SRC` has 16 entries, and every
  entry of `FREE_SRC` and `WALDO_SRC` matches at least one file of the repo.
- `isFreeTest` with made-up texts: an import of `../src/renderer/src/chat/docLink` alone, or beside `import type` from `../src/shared/contracts`: free. Beside code of `../src/shared/chatPaths`, `../src/main/profiles/env`, `../src/renderer/src/chat/PermissionCard` or
  `../scripts/lib/githubWatch.mjs`, or beside `../src/gone`: not free. No import of `src/` or `scripts/`: not free. Beside a helper `./fakes/a` that imports `./b`, which imports `../../src/main/profiles/env`: not free, and not free either without the text of the helper. Beside the string `'remote/RemoteAccessCard.tsx'`: not free.
- `isFreeTest` with the files of the repo: `tests/{githubWatchFix,env,privateHome,runFiles,codexEnv,copilotEnv,localEnv,sessionsRunFiles,appToken,homeGuard,releaseScript,bumpMergeWorkflow,workflowFiles,brainNeedsView,browserTabView,spacesModel,remoteAccessCard}.test.ts` are not free; `tests/panelMarkdownPath.test.ts` is.
- `src/` with 151 changed lines, and with 6 files: the text of `patchRefusal`. Each cap of P4 at its limit (`ok`) and one over it (refused). A binary in `tests/`: refused.
- a `.test.ts` with new mode `000000`; a changed `tests/fakes/fakeSdk.ts`, `tests/windows-known-failures.txt`, `tests/homeGuard.test.ts` and `tests/env.test.ts`: refused; a changed `tests/panelMarkdownPath.test.ts`: `ok`. A new file in `tests/fakes/`: `ok`.
- the run of `ci-windows.yml` `success` with its job `windows` `failure`: `windows not green on <sha>`.
- a red `pull_request` run of `ci.yml` and a newer green `workflow_dispatch` run: `ci-mac not green on <sha>`.
- a `dozer/fix-review` success by a collaborator that is newer than one by `waldo1001`: refused. A `failure` newer than a `success`: refused.
- the mark 72 hours old: `ok`; one second older: refused. The same for a run.
- `VERSION` `1.3.3` with the last tag `v1.3.2`: refused; with no tag: `main holds release 1.3.3, but the last tag is none`. Two entries in `landed`: refused, with the time 24 hours after the older one.
- `judgeCommits` of `scripts/lib/operatorRelease.mjs` with a fix PR that the App merged: `<sha> is not a bump merge`.

251a, `tests/fixMergeScript.test.ts`, with a fake `gh` as in `tests/bumpMerge.test.ts` and a scratch checkout with a local bare `origin` as in `tests/bumpRereadRemark.test.ts`:

- `verdict` prints the JSON and exits 0; exits 2 when `gh` fails on any read; 64 without `--pr`.
- without env `FIX_MERGE` a 404 on the variable is mode `off`, and a 500 is exit 2.
- a tag `origin/main` on the parent of the head, pushed to `origin`, while the commit below it changes `src/main/index.ts`: the reasons still hold `src/main/index.ts goes to waldo: he merges this one`.
- a tag `v1.3.3` that `origin` got after the checkout, with `VERSION` `1.3.3` on main: no reason about a release.
- `mergeable` `UNKNOWN` twice and then `MERGEABLE`: no reason about it; always `UNKNOWN`: the reason, after 7 reads; `UNKNOWN` on a merged PR: one read.
- a permission that answers 404: for the issue's author `<login>, who has no write access`, for a reviewer exit 2; one that answers 500: exit 2.
- a collaborator's `branch_creation` on the second page of the activity list: refused.
- an empty activity list: exit 0 with the reason `the newest push GitHub shows for <ref> is not <sha>`, not exit 2.
- `mark` exits 3 on a bump PR and 5 on another head and posts nothing in both cases; `mark ... --verdict LAND` posts `dozer/fix-review` `success`.
- `report` twice for one head posts once, also when another login posted the marker first; on a merged PR and on a bump PR nothing.

251b, `tests/fixGates.test.ts`: `redProof` with one test failed then passed (proven); failed in both (its name in the reason); passed in both; a file that does not load and has 0 tests (not proven). `oldProof` with every test kept (proven); one failed; one gone; one skipped in green only; a file that does not load. The
script in a scratch repo with a fake `npm` that writes the reports: the `src` during the first run is the merge base's, also for a file the PR added; `tests/` during the third run is the merge base's; at the end `src/` and `tests/` are the PR's again. `tests/fixGatesWorkflow.test.ts`: hosted runner, read-only, no
secret, the condition on `fix/`, author and own repo, the head commit of the PR in `pr/`, the script run from `gate/` with `--base-ref refs/remotes/origin/main`.

251c, `tests/fixMergeWorkflow.test.ts`: as `tests/bumpMergeWorkflow.test.ts`: environment only in `merge`; no `npm` in `verdict` and `merge`; no `--admin` and no `--auto`; `--match-head-commit`; the line that holds `gh pr merge` also holds `--body "Fixes #$ISSUE"` and no `run:`; no line of the file matches `run: [^|>].* #`; the condition on `refs/heads/main` in each of the three jobs; `merge` only on `ok` `true`; the second `verdict` before the token, with
`github.token`; `TITLE` and `ISSUE` from the outputs of that step; the permissions and `fetch-depth: 0` of rule 6. `tests/issueFixSkill.test.ts`: the skill holds Neo's line, the literal commands of rule 7, `at most 3 rounds`, `dry run: every gate holds, waldo merges`, and none of `--admin`, `--auto`, `gh pr merge`, `gh pr review`,
`gh pr ready`, `/dismissals`, `gh variable`; `dozer-release` holds `landed without you` and `--match 'v[0-9]*'`; `CLAUDE.md` holds `HIGHEST_MODE there starts as 'dry'`. One new test each in `tests/bumpAutopilotSkill.test.ts`, `tests/devLoopSkill.test.ts` and
`tests/githubWatchFix.test.ts` for rules 8 to 10; the last one also gives `selectRechecks` an open issue with `waits: pr` and no `seenUpdatedAt`: skipped, not `retry`.

**Mutations:** 251a: in `fixVerdict`, take the creator check of `dozer/fix-review` out; the test "a success by a collaborator that is newer" must fail. 251b: in the script, leave the PR's `tests/` in place for the third run; the test on the `tests/` of the third run must fail. 251c: take the condition on
`refs/heads/main` off `report`; the test on the three conditions must fail.

## Smoke

No app and no write to GitHub.

- 251a: `node scripts/fix-merge.mjs verdict --pr 239` on this Mac prints `ok` false, `issue` null, `mode` `off`, and among the reasons the switch, `the PR is not open (MERGED)` and `branch fix/reread-parser-test-windows is not fix/<issue>-<slug>`, and exits 0.
  The same with `FIX_MERGE=all` in front prints `mode` `dry`.
- 251b: a scratch clone (`mktemp -d`) checked out at `487f1b5c`, `node_modules` copied in with `cp -c -R <repo>/node_modules <clone>/node_modules`, then `node scripts/fix-gates.mjs prove --dir <clone> --base-ref 487f1b5c^` from the worktree of the part. It prints `red-on-main: 3 tests fail without the fix and pass with it`
  and `old-tests: 27 tests of main still pass`.
- 251c: none; the first real run is M2.

**Manual steps for waldo:**

- M1, after 251c: set the repository variable `FIX_MERGE` to `trusted`. `HIGHEST_MODE` still holds the workflow at `dry`, so this merges nothing; without it the mode is `off` and there is no dry run.
- M2: read the workflow's comment on the first 3 fix PRs of Neo that pass every gate (`dry run: every gate holds, waldo merges`) and merge them by hand, with "Squash and merge". Only after those 3 comes a PR that sets `HIGHEST_MODE` to `'trusted'`, in
  `scripts/lib/fixMerge.mjs` and in its test, and nothing else. **waldo merges that PR himself**; from that moment fixes land without him (P11, P12). Before that PR, a small follow-up on `scripts/fix-merge.mjs` lands (review of 251a): (1) `merge-tree` also gets `-c merge.renameLimit=0`, so a low limit in git's settings cannot hide a rename; (2) the PR's own number is required in the list of the branch's PRs only when `isCrossRepository` is not true, so a fork gets its reason instead of exit 2; (3) a changed test must be free with main's text as well as with the text at the merge base, which carries out 2727. And from the review of 251c: (4) one failed read of GitHub during `verdict` does not park the head for good; (5) in the skill `issue-fix`, part 8 restarts a `cancelled` run only when the head has no `failed` comment, the clean-up deletes the local branch only when it equals the PR's head, and only comments of `github-actions[bot]` count as the workflow's. To stop the merging later, waldo sets `FIX_MERGE` to `off` or `dry`: lowering `HIGHEST_MODE` does not stop a re-run of an older run, which uses the scripts of its own commit (not tested).
- M3, once: look whether the job token could read the activity list and the permission in the first run (exit 2, or the reason about the newest push on every PR, says so; so does
  `who has no write access` on an issue of someone who has it, when the job token may not read permissions).

Starting the workflow and `mark` are writes, so they ask for a card in mode `default`; no allow rule is part of this slice (as 2644).

## User guide and changelog

Nothing visible to the user. `CONTRIBUTING.md` changes as in rule 13.

## Files

As in the frontmatter. Shared one-line edits: this slice's rows in `docs/slices/STATUS.md`, `docs/DEVELOPMENT.md`, and the point of rule 12 in `CLAUDE.md`. 251a names the job `red-on-main` before 251b adds it, so nothing can merge in between.

## Done when

Per part the README rules, the STATUS row, `dozer-reviewer` LAND, and the landing. `HIGHEST_MODE` is `'dry'` on main when the slice is done: until waldo has merged the PR of M2, he merges Neo's fix PRs by hand as today.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command; what could not be checked is listed as not verified.
- [x] Every test is named with its setup and assertion; each mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing needs SDK, CLI or Electron behaviour that is not recorded; the sandbox of the window is read from the code.
- [x] The smoke section touches nothing real.
