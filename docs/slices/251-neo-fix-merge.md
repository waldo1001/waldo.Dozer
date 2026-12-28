---
slice: 251
title: Proposal: Neo's fix PRs land through a merge workflow
parts: 251a, 251b, 251c
depends: 250
owns.251a: scripts/fix-merge.mjs, scripts/lib/fixMerge.mjs, scripts/lib/fixMerge.d.mts, scripts/lib/prHead.mjs, scripts/lib/prHead.d.mts, tests/fixMerge.test.ts, tests/fixMergeScript.test.ts
edits.251a: scripts/lib/bumpMerge.mjs, scripts/lib/bumpMerge.d.mts, scripts/bump-reread.mjs
owns.251b: scripts/fix-gates.mjs, scripts/lib/fixGates.mjs, scripts/lib/fixGates.d.mts, .github/workflows/fix-gates.yml, tests/fixGates.test.ts, tests/fixGatesWorkflow.test.ts
owns.251c: .github/workflows/fix-merge.yml, .claude/skills/issue-fix/SKILL.md, tests/fixMergeWorkflow.test.ts, tests/issueFixSkill.test.ts
edits.251c: .claude/skills/bump-autopilot/SKILL.md, .claude/skills/dev-loop/SKILL.md, .claude/skills/dozer-release/SKILL.md, .claude/skills/github-watch/SKILL.md, .claude/skills/github-watch/fix-flow.md, scripts/github-watch.mjs, scripts/lib/githubWatch.mjs, scripts/lib/githubWatch.d.mts, .github/CODEOWNERS, CONTRIBUTING.md, tests/bumpAutopilotSkill.test.ts, tests/devLoopSkill.test.ts, tests/githubWatchFix.test.ts
---

# Slice 251: Neo's fix PRs land through a merge workflow (proposal; would amend 1402, 1501, 2014, 2030, 2038, 2600, 2601, 2613, 2655)

**Proposal: waldo answers P1 to P20 before anything is built.** The STATUS rows are `proposal`, which `/dev-loop` never starts.

waldo answers with a comment on PR #250 that names the P numbers, or in his chat with Neo. "P1 C, P5 B, the others as recommended" is a full answer. Merging the PR only records this proposal and the
three decisions of "Already decided". It answers no question: a P carries waldo's answer, not a recommendation (119). A follow-up gives the answers and a, b and c their numbers in `DECISIONS.md` and
turns this text into the final spec.

The questions that decide how much Neo may do alone are P1, P2, P5, P11 and P12.

Queued. Depends on: 250 (done). Decisions: 119, 1402, 1501, 2013-2016, 2019, 2030, 2031, 2038, 2183, 2247, 2248-2261, 2484, 2600-2602, 2606, 2608, 2613, 2623, 2625, 2627, 2628, 2637-2642, 2651, 2654, 2655,
2658, 2660, 2661, 2683, 2704, 2707, 2716, 2717.

## Goal

Neo, waldo's agent for his repos, fixes a proven bug of an issue and the fix lands on main without waldo, after a review and after gates that code checks on the exact commit. Today only bump PRs have a
merge workflow. A fix PR of Neo is opened with waldo's own login, so waldo cannot approve it and merges it by hand with the admin bypass (2038).

Out of scope: features and design changes, PRs of collaborators and of forks, bump PRs (`bump-merge.yml` stays as it is), releases (`operator-release.yml` stays as it is), a GitHub login of Neo's own
(P1, option E), other repos, and the path holes of rule 2 in the watch's own `fix push`, which uses the same `patchRefusal` (a small slice of its own).

## What is given

From Neo's instructions, approved by waldo on 2026-12-27, as Neo's brief for this spec states them: the bug is reproduced on main first; the fix starts with a test that fails without it; the work is in a
worktree `neo-<x>` on a branch `fix/<n>-<slug>`; the PR body has `Fixes #<n>`; tests and typecheck pass before the push; `dozer-reviewer`, which did not write the code, reviews the PR in at most 3 rounds,
then it goes to waldo; CI is green on the exact head; Neo never approves, never merges itself, never uses `--admin` and never turns auto-merge on; Neo never checks out or runs code of a fork or of an
author without write access.

## What the gates prove, and what they do not

With the recommended answers. A gate of "code on main" runs from main, on the exact commit, whatever the PR holds.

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
| The App may merge only bump PRs and the release PR | 2600, 2613 | Both must be amended (P1). |
| The bump gate reads required jobs from the Actions API, for the exact head, and refuses a second PR of the branch, a changed base, auto-merge and any unfinished run | read: `scripts/lib/bumpMerge.mjs:34-45` (`counts`, `gateRuns`), `:254-302` (`mergeVerdict`); 2638, 2658 | The fix gate shares this logic. |
| That gate also counts `push` and `workflow_dispatch` runs, and takes the newest run per workflow file. `ci.yml`, `ci-x64.yml` and `ci-windows.yml` can be started by hand on any branch | read: `bumpMerge.mjs:35`, `:41-44`; `workflow_dispatch` in the three files | A manual run tests the branch alone, with the branch's own older workflow files, and its green would replace a red PR run. The fix gate counts only `pull_request` runs. |
| The run of CI Windows says `success` while its job `windows` failed | `ci-windows.yml:71` (`continue-on-error: true`); ran: run 51967058219: run `success`, job `failure` | The gate reads the job, as the bump gate does. |
| The watch's file rule: only `src/`, `tests/`, `docs/user/`, `CHANGELOG.md`; plain files; at most 5 files and 150 changed lines under `src/`, no binary there; at least one file under `tests/`; not `tests/watch-*` and not `tests/argvSecrets.test.ts` | read: `scripts/lib/githubWatch.mjs:919-948` (`patchPathAllowed`, `patchRefusal`), `:952` (`parseDiffEntries`); 2253, 2260 | Pure functions on a git diff, so the workflow can use them. |
| That rule lets through: 300 deleted guide pages, a rewrite of 5000 changelog lines, a binary in `docs/user/` or `tests/`, a deleted or emptied test, `src/main/index.ts`, `src/renderer/index.html`, `src/.gitattributes` | ran: `patchRefusal` returns `null` for each, with one line in `src` and one test file | P4, P5 and P6. |
| A new path that differs only in case from a file replaces that file on a Mac and on Windows; the diff shows only an added file | ran: a commit that adds `src/toolgrants.ts` beside `src/toolGrants.ts`; a fresh clone on a Mac holds one file, with the new content; `patchRefusal` returns `null`. 2704 closed this for the Codex pin | Rule 2. |
| A new `toolGrants.js`, `.mjs` or `.mts` beside `toolGrants.ts` replaces it in the build, because the imports name no extension. The same for `src/main/index.js` beside `index.ts`, and a committed `src/node_modules/zod/` replaces the dependency `zod` | ran: scratch builds with the repo's `vite` and `electron-vite`; `.gitignore` does not stop `git add -f` | Rule 2. |
| No file of main breaks the path rules of rule 2 | ran over the 1802 files under `src`, `tests` and `docs/user`, and the whole tree for case | They cost nothing today. |
| The code behind the safety rules of `CLAUDE.md` is spread wide: the start guard `src/main/index.ts:313-341` (exit 78), the MCP servers and settings of a session (decision 80) `src/main/sessions/manager.ts:2814-2830,2887-2918`, `src/main/archive/`, `src/main/mcp/secrets.ts`, `src/main/spaces/deleteSpace.ts`, `src/main/terminal/`, the Content-Security-Policy in `src/renderer/index.html` | read | A list of sensitive files is long and ages (P5). |
| The window runs in Electron's sandbox, without Node | read: `src/main/index.ts:99-101` | Code under `src/renderer/src/` cannot open a file, start a process or go around the main process. |
| 168 of the 1235 commits since 2026-11-15 change `src` and `tests` and pass the watch's file rule, when a slice's own paperwork is left out: `docs/` outside `docs/user/`, and the `.md` files in the root except `CHANGELOG.md` (with only `docs/` left out it is 122). 98 of them take lines out of an existing file under `tests/`, 8 change a fake or helper, 5 are over a cap of P4 B | ran: `patchRefusal` over `git rev-list --no-merges` | The numbers in P4, P5 and P6. These are mostly parts of slices, not fixes of reported bugs: only 7 have a title that starts with "Fix". |
| Only `main`, `slice-claims` and the tags `v*` have a ruleset; 6 collaborators have write access | ran: `gh api .../rulesets`, `.../collaborators` | Each of them can push to `fix/<n>-<slug>`, and the PR's author stays `waldo1001`. As 2637 says for bumps: the PR author proves nothing. |
| GitHub keeps who pushed what to a branch | ran: `gh api "repos/{owner}/{repo}/activity?ref=refs/heads/spec/fix-merge"` gives actor, before and after per push, and on the 6 `fix/` branches of collaborators the actor is the collaborator; docs: a token with `contents: read` may call it | A gate can want that every push is by `waldo1001` (rule 3). |
| Every login with write access can post a commit status of any name; GitHub records the creator | 2625, `STATUS_CREATOR` in `bumpMerge.mjs:6` | A collaborator cannot mark a review as `waldo1001`. Neo can, without a review. |
| The watch asks GitHub for the permission of an author and trusts `admin`, `maintain` and `write` | read: `scripts/github-watch.mjs:815-828` (`trustedAuthor`); ran: `waldo1001` is `admin`, a stranger `read` | The fix gate uses the same rule, not `author_association`. |
| `ci-mac` of a PR from a branch of this repo runs on waldo's Mac Mini, with a read-only token and no secret | read: `ci.yml:58-73`; 2183, 2247; ran: run 52167066884, and 24 of the last 25 PR runs | The code of a fix PR runs there before any gate (P10). |
| Every collaborator can change a repository variable. For a variable of an environment GitHub's pages disagree | docs: "Use variables" says for a repository variable "you must be a repository collaborator", for one of an environment "you must be the repository owner"; REST "Actions variables" says for both, at create, update and delete, "Authenticated users must have collaborator access" | P11. Nobody has tried either. |
| Only a job that references an environment gets its variables, and a job can reference one environment | docs: "Deployments and environments" and "Deployment environments" | With P11 C the job `merge`, which runs in `dozer-app`, cannot read a variable of `fix-merge`. |
| Every collaborator can set and take off labels, and mark a draft ready. GitHub records who did | the first from GitHub's roles, not tried; ran: `gh api .../issues/<n>/events` holds `labeled` and `ready_for_review` with the actor | Rule 3 reads who took a brake off. |
| After a merged fix, `operator-release.yml` refuses: the commit is not a bump merge | read: `scripts/lib/operatorRelease.mjs:26-47`; 2608, 2641 | P16. Four commits on main since v1.3.2 already have the same effect. |
| A code push to main cancels the CI run of main. A release whose base moved is never tagged, and a release by hand waits for the CI run of its `Release X.Y.Z` commit | read: `ci.yml:36-38`; `scripts/operator-release.mjs:190`; `dozer-release`, step 2; 2642 | No fix may land while either kind of release is under way (rule 3). |
| `CI`, `CI x64`, `CI Windows` and the job `codex-protocol` run on every same-repo PR that is not `agents/*` | read: `ci.yml`, `ci-x64.yml`, `ci-windows.yml` (`pull_request:`), `bump-gates.yml:82-112` | Their jobs exist on a fix PR. `codex-protocol` ends green when no Codex file changed. |
| `CI x64` runs no tests: it builds, packages and starts the app | read: `ci-x64.yml` (`skip-tests: 'true'`), `.github/actions/ci-checks`; 2484 | "Green on three platforms" means tests on two of them. |
| The tests of a past fix, run on the `src` before it, fail, and pass on the fix. The versions of those test files from before the fix still pass on the fixed `src`, and none of their tests is gone | ran, three past fixes in a scratch folder: `9538b96f` 9 failed, 31 old ones pass; `487f1b5c` 3 and 27; `c59d6863` 2 and 29; a few seconds each | A CI job can do both (P6, P9). |
| A test that writes a marker file fails on its first run and passes on its second, with `src` unchanged | ran | The red run proves nothing against intent (P9). |
| A run that finds no test file also ends with exit 1, with 0 failed tests | ran: `npm test -- tests/doesNotExist.test.ts --reporter=json --outputFile=<file>` | The proof counts tests; the exit code says nothing. |
| `bumpMerge.mjs`, `githubWatch.mjs` and `operatorRelease.mjs` load without `node_modules` | ran in an export of `scripts/` | The merge job can judge again without installing a package (rule 6). |
| In `bump-merge.yml` the job `report` runs whenever `verdict` gave no `ok`, also when `verdict` was skipped | read: `bump-merge.yml:89` | A copy with a condition on `verdict` alone would post a false `failed` comment. All three jobs get the condition (rule 6). |
| `/dev-loop` parks a slice part when an unmerged branch or worktree has a name that contains the part's number | read: `.claude/skills/dev-loop/SKILL.md:36-41` | Issues, PRs and slices are all near 250 now: `fix/252-x` would park slice 252. After a squash merge the branch still counts as unmerged. |
| The watch skips PRs of `waldo1001` but takes every open issue, and may open its own fix PR on `fix/watch-issue-<n>` | read: `githubWatch.mjs:216,667`; `scripts/github-watch.mjs:1219`; 2013, 2014 | Neo and the watch can both work on one issue (P18, P19). |
| The repo has had one issue so far, #20, by a collaborator, with both labels `bug` and `enhancement`. PR #28 closed it; none of the last 100 PRs closes an issue | ran: `gh api .../issues?state=all`; `closingIssuesReferences` | There is no fix PR of this kind yet, so the gates have never judged a real one (P12). The label `bug` alone does not say "bug only". |
| 17 PRs so far came from a `fix/` branch, 6 of them by collaborators. Seven pass the watch's file rule: six change only tests, the seventh, #72, changes the guard `src/main/platform/privateHome.ts` | ran: `gh pr list`, `gh api .../pulls/<n>/files` | None would land through this workflow. They repaired tests, CI and skills, not a reported bug. |
| `CONTRIBUTING.md` says "Every change to main needs waldo's approval" | `CONTRIBUTING.md:22`; also the comment in `.github/CODEOWNERS` | Not exact since 2600, and wrong after this slice (P20). |

**Not verified:**

- Whether a merge by the App closes the linked issue: its token has only `contents` and `pull_requests` (slice 228). The skill checks it after each merge (rule 7).
- Whether the job token of a workflow may read the activity list and a login's permission. The docs say yes for `contents: read` and `metadata: read`; both were read here with waldo's login only.
- Whether GitHub refuses a collaborator who changes a repository variable or one of an environment. For the first the docs say he may, for the second two pages disagree; trying it needs one of them.
- Whether GitHub also refuses "request changes" on one's own PR. The docs name only approving; trying it would write to GitHub.
- Who may dismiss a review that asks for changes. One page of the docs says everyone with write access, the REST page limits it on a protected branch; trying it would write to GitHub (rule 3, P11).
- Whether the schedule `GitHub watch` is active now: the main checkout has no `.dozer-watch` folder on 2026-12-28.
- How far back GitHub's activity list goes. A branch of 2026-11-18 is still complete.
- The proofs of P6 and P9 on GitHub's runner: they ran only on this Mac.

# The questions

## Who and what

### P1 (open): who merges a fix PR of Neo?

| Option | What happens | Cost |
|---|---|---|
| A. waldo by hand, as today | Nothing is built; only "Already decided" and P20 stay of this spec. | Every fix waits for waldo. |
| B. The workflow, whoever reported the bug | A new `fix-merge.yml` merges with the App when every gate below holds. | An outsider writes the text a fix starts from, and no person sees the fix before it is on main. waldo's release is the first human look. |
| **C. The workflow for bugs reported by someone with write access; waldo for the others (Recommended)** | The same workflow. For an issue of anyone else it checks every gate, says so in one comment, and leaves the merge to waldo. | One merge by hand per outsider's bug. It holds back the merge only: Neo still writes that fix, and its code still runs on this Mac and on the Mac Mini (P10). |
| D. As C, and Neo writes no fix for an outsider's bug until waldo says so | Exactly the line waldo drew for the watch: only a bug of waldo or a collaborator gets a fix PR (2250). | An outsider's proven bug waits for waldo twice: for the word to start, and for the merge. |
| E. Neo gets a GitHub login of its own | waldo can then approve Neo's PR with one click, and auto-merge lands it (2031), without `--admin`. It is the only option in which GitHub can tell Neo from waldo. | A second login on this Mac, in every session of Neo; still one click per fix. A spec of its own; it can follow C or D. |

Why C and not B: on 2026-12-21 waldo drew this line for the watch (2250), together with a second one: comments of outsiders do not stop a fix, never reach the coder, and are reported (2261). C takes that second line
over in the skill (rule 7). It rests on the skill's text: Neo itself reads everything, because it answers the issues.
"Write access" is what the watch asks GitHub for (`trustedAuthor`): permission `admin`, `maintain` or `write`. Going from C to B later is one line in a file and waldo's merge of it (P11).

### P2 (open): does an issue opened with waldo's own login count as reported by waldo?

GitHub shows `waldo1001` for waldo, for Neo and for every other session. So under P1 C, Neo could open an issue, fix it, mark it and have it merged, and no person was in it anywhere.

| Option | What happens | Cost |
|---|---|---|
| A. Yes, always | Every issue of `waldo1001` counts. | A bug that Neo finds and reports itself lands with no person in it at all. |
| **B. Yes, unless Neo reported it by itself (Recommended)** | Neo ends the body of an issue it opens on its own with its line of decision b (b names comments, reviews and PR bodies, so this adds issues). The gate leaves such an issue to waldo. An issue Neo writes down because waldo asked for it has no line. | It rests on Neo's word: no code can see who typed the issue. |
| C. No: only issues of a collaborator count | An issue of `waldo1001` always goes to waldo. This is the one version GitHub itself can hold. | waldo merges the fixes of the bugs he reports himself, and those may be most of them. |

### P3 (open): which PRs qualify?

| Option | What happens | Cost |
|---|---|---|
| **A. Bugs only (Recommended)** | Branch `fix/<n>-<slug>` in this repo, opened by `waldo1001`, with Neo's line at the end of the body. It closes exactly issue `<n>`, which is open, has the label `bug` and not `enhancement`. | A gap in the guide goes to waldo. |
| B. Also gaps in the guide | As A, and an issue labelled `documentation` whose PR changes only `docs/user/` and `CHANGELOG.md`. | A second rule set, without the proof of P9. |

The label, the branch and Neo's line say what the PR is meant to be. They prove nothing: anyone with write access can set a label or edit a PR body. What protects main are P4 to P9.

### P4 (open): which files, and how large?

| Option | What happens | Cost |
|---|---|---|
| A. The watch's rule | `patchRefusal` as it is: four places (2260), and 5 files and 150 changed lines under `src/` (2253). | Nothing limits the rest: 300 deleted guide pages, a rewritten changelog or a binary pass with one line in `src`. |
| **B. The watch's rule, and a cap on everything else (Recommended)** | As A, and: under `tests/` at most 10 files and 500 changed lines; under `docs/user/` at most 3 pages that exist already and 40 changed lines; `CHANGELOG.md` only gains lines, at most 3; no binary anywhere. | 5 of 168 past small changes were over one of these caps. |
| C. The four places without any cap | Larger fixes land too. | A review of a large change is less certain, and "small" was waldo's own condition (2250). |

In every option the text a fix writes for users, in the guide and the changelog, ships in the app, and waldo sees it first at his release (P17).
`.github/**`, `scripts/**`, `.claude/**`, `package.json`, `package-lock.json`, `DECISIONS.md`, `docs/slices/**` and `CODEOWNERS` need no rule: every option allows only the four places. That is also why the workflow
files and the gate scripts of a judged PR are main's own, as long as only its `pull_request` runs count (rule 3).

### P5 (open): which code under `src/` always goes to waldo?

A list says which file changes, not what the change does. "Free" counts the 168 past small changes of the table above that touch nothing on the list.

| Option | Goes to waldo | Free | Cost |
|---|---|---|---|
| A. The first list: accounts, setups and guards | 132 of 854 files | 119 of 168 | It misses code that the safety rules of `CLAUDE.md` are about (option B). |
| B. A plus the code behind the safety rules | 238 files | 74 of 168 | The list must follow the code: a new folder is free until someone adds it. A free file of the main process can still delete, start a process or open a connection, and only the reviewer sees that. |
| **C. Everything but the window (Recommended)** | 447 files: all of `src/` except `src/renderer/src/`, and 16 named files in there | 53 of 168 | A bug in sessions, terminals, the archive, schedules or the shared code waits for waldo. A new folder outside the window is waldo's by itself. |

Why C first: the window runs in Electron's sandbox, without Node, so code there cannot by itself delete a file, start a process or read a login; it can only ask the main process. It can ask for all that the main process offers, though: the bridge between them is generic
(`src/preload/index.ts:9-11`), so window code can call every handler, also the ones that delete an account or put a space in the Trash. Only the reviewer sees such a call.
`src/shared/` is not free, although the window uses it too: the main process imports code from 34 of its 38 files, and there it runs with full rights. `testCopy.ts` decides whether the start guard looks at a launch (`src/main/platform/homeGuard.ts:143`), and `chatPaths.ts` helps
decide which files a session may read (`src/main/files/service.ts:252`). When C has landed some fixes well, a folder can be set free with a line in a file, in a PR that waldo merges.

What is in which option. Say it when a line should move.

| Paths | A | B | C |
|---|---|---|---|
| `src/preload/`; `src/main/{auth,browser,codex,copilot,local,platform,profiles,remote,setups,updates}/`; `src/main/terminal/shellEnv.ts`; `src/main/spaces/deleteGuard.ts`; `src/main/sessions/{permissions,toolGrants}.ts`; `src/main/sessions/{codex,copilot}/approvals.ts` | waldo | waldo | waldo |
| `src/main/index.ts` (the start guard with exit 78), `src/main/sessions/manager.ts` (MCP servers and settings of a session, decision 80), `src/main/archive/` (only copies; hides secrets), `src/main/mcp/`, `src/main/spaces/`, `src/main/terminal/`, `src/renderer/index.html` (Content-Security-Policy) | free | waldo | waldo |
| `src/shared/`: the main process imports code from 34 of its 38 files | free | waldo | waldo |
| The 16 named files in `src/renderer/src/`, on which the user allows something or sees what he allows: `chat/{PermissionCard.tsx,dozerToolCard.ts,QuestionCard.tsx,answers.ts}`, `chat/pickers/{PlanCard.tsx,plan.ts}`, `chat/codex/{CodexPermissionCard.tsx,codexCardView.ts}`, `chat/copilot/{CopilotPermissionCard.tsx,copilotCardView.ts}`, `accounts/{AlwaysAllowedCard,NestedSessionsCard}.tsx`, `remote/RemoteAccessCard.tsx`, `operators/reach/SpacesList.tsx` ("Always allow" per space), `brain/lenses/needs/NeedsLens.tsx` (Allow and Deny in the brain view), `browser/DownloadBar.tsx` (Save or Refuse a download) | free | waldo | waldo |
| The rest of `src/main/`, among them `db/` (migrations), `files/` (what a session may read), `git/`, `handover/`, `ipc/`, `operators/`, `assistant/`, `schedules/`, `sessionLinks/`, `plugins/`, `quit/`, the rest of `sessions/`, `overview/titles.ts` and `usage/usageRun.ts` (both build a session's options) | free | free | waldo |
| The rest of `src/renderer/src/`, among it files that only pass an answer, a mode or a setting on: `chat/MessageList.tsx` (picks the card), `overview/SessionView.tsx` and `brain/BrainChat.tsx` (send the answer), `browser/{BrowserTab,BrowserWindowApp}.tsx` (the answer on a download), `accounts/AccountScreen.tsx`; and `chat/pickers/{ModePicker.tsx,modes.ts}` (the permission mode) and `profiles/{ProfileForm.tsx,validation.ts}` (its default) | free | free | free |

A change in a file of the last row can still send another answer than the one the user clicked. The main process cannot know what was clicked, so only the reviewer sees that.

### P6 (open): may a fix change tests that exist already?

The gates run the PR's own tests, so a fix that empties a test makes its own check easier. The watch's rule stops this only for `tests/argvSecrets.test.ts` and `tests/watch-*`.

| Option | What happens | Cost |
|---|---|---|
| A. Yes; only a deleted test file goes to waldo | The first version of this spec. | Any other test can be weakened or emptied, also those of the guards. Only the reviewer sees it. |
| B. A list goes to waldo | A changed test of code that goes to waldo (P5), or of a script, a workflow or a skill, goes to waldo. So do any deleted test file and any existing fake, helper or fixture. | Every other test can be weakened, and only the reviewer sees it. |
| **C. The list of B, and main's own tests must still pass (Recommended)** | The CI job of P9 also takes each test file the PR changes as main had it, and runs it on the PR's `src`. Every test must pass there, and every test name must still be in the PR's version. | A fix that rightly changes what a test expects, or renames a test, goes to waldo. A few seconds more in CI. It needs the job of P9 B: with P9 A, only A or B is possible here. |

The list goes by what a test imports, not by its name. An existing test stays free only when it imports code of a free file (P5), and none of a file that goes to waldo or of `scripts/`. What it imports through a helper under `tests/` counts too. A test that names one of the 16 files of P5, for example to read it from disk, is not free. A test that imports neither, because it reads a workflow, a skill or a style sheet or starts a script, goes to
waldo too. With P5 C that leaves 220 of today's 887 test files free, all of them tests of the window, and 667 go to waldo. Of the 53 past small changes that are free under P5 C, 12 change a test that goes to waldo.

What remains, also with C: in a free test a PR can keep the name and take the body out, without touching the code under test. That passes, and later changes are then checked less well. Only the reviewer sees it.

## Proof

### P7 (open): how does the review count?

| Option | What happens | Cost |
|---|---|---|
| **A. A mark on the commit, as for the Claude re-read (Recommended)** | After `dozer-reviewer` returns LAND, Neo runs `fix-merge.mjs mark`, which posts the commit status `dozer/fix-review`. The gate wants its newest one on the head to be a success by `waldo1001`. A push voids it. | It rests on Neo's word (below). |
| B. A reviewer that runs in CI | A job runs the review with a model login stored in the repo. | Neo cannot fake it. It puts a model login into the CI of a public repo, where the gates so far need none (2603), and each round costs money. |

What A proves: GitHub recorded that the login `waldo1001` put LAND on exactly the commit that lands, so no collaborator and no outsider marked it, and nothing was pushed after it. What it does not prove: that a review took place, that
another agent did it, or that waldo saw it. That is why the file gates and the CI jobs exist: they do not rest on Neo's word.

A mark says nothing about who wrote the commit. Every collaborator can push to a branch of this repo, so the gate also wants every push of the branch to be by `waldo1001` (rule 3), and Neo reviews and marks only a commit it pushed
itself (rule 7).

### P8 (open): which checks must be green on the head?

| Option | What happens | Cost |
|---|---|---|
| **A. The three platforms and the Codex check (Recommended)** | The jobs `ci-mac`, `build` of CI x64 (no tests there, 2484), `windows` of CI Windows and `codex-protocol` of Bump gates, read as jobs (2638). The reason of 2628 holds here too: nobody looks at the PR before it lands. | A red Windows on main blocks every fix, as it does every bump (2651). For this path only, it amends 1402 and 1501 (Windows and x64 never hold anything up) and 2655 (`codex-protocol` only reports). With P5 C `codex-protocol` ends green without checking anything: it looks only when a Codex file changed (`bump-gates.yml:99`), and those files all go to waldo. |
| B. As A, but Windows is compared with main | Only a Windows test that is green on main and red on the PR blocks. | More code, and a comparison of logs that can be wrong. |
| C. `ci-mac` only, as the ruleset asks | Fastest; 1402, 1501 and 2655 stay as they are. | A fix that breaks Windows or Intel lands unseen. |

### P9 (open): who checks that the test fails without the fix?

| Option | What happens | Cost |
|---|---|---|
| A. The reviewer | `dozer-reviewer` takes the fix out, runs the test and puts it back. This is more than its step 5 asks today, which repeats the mutation the coder named. | The proof is a sentence in a report. |
| **B. The reviewer and a CI job (Recommended)** | A new job `red-on-main` runs the PR's new and changed test files on the `src` that main had where the branch started. At least one test must fail there and pass on the PR. | One more hosted Mac job per fix PR. A bug that only a Windows test can show is never proven there, because the job runs on a Mac: that PR goes to waldo. So does a fix whose only failing test imports a file that the fix adds: on the old `src` that test does not load, so it is "not proven" (rule 5). |

What the job is for: it catches a test that by mistake does not depend on the fix. It proves nothing against intent: the test runs in the job that judges it, so it can make itself
red the first time and green the second, or write the report itself. Running the script from main (rule 5) does not change that.

### P10 (open): where does the CI of a fix PR run?

| Option | What happens | Cost |
|---|---|---|
| **A. As every PR of this repo (Recommended)** | `ci-mac` on waldo's Mac Mini when it is online (2183, 2247), the rest on GitHub's runners. | The code of a fix runs on the Mac Mini before any gate or review has seen it, also when an outsider's text led to it (P1). The job has a read-only token and no secret, but it is waldo's own machine. |
| B. A `fix/` branch always on GitHub's runners | The job `pick` of `ci.yml` sends `fix/<n>-<slug>` to `macos-26` (2183 amended for this branch). | A change in the one check that every PR needs. It shields the Mac Mini, not this Mac. |

Why A: the same code already ran on waldo's own Mac, because Neo runs the tests there before the push, and outside the sandbox that the watch uses (2248). B closes the smaller half. Whoever wants the whole takes P18 C.

## Control

### P11 (open): the switch

A review by waldo is not a brake: on a PR of his own login GitHub gives him no approval, and probably no "request changes" either. The modes are `off`, `dry` (judge and comment, never merge), `trusted` (P1 C or D) and `all` (P1 B).

| Option | What happens | Cost |
|---|---|---|
| A. The repository variable `FIX_MERGE` | One click in the settings, both ways. | GitHub's docs let every collaborator of a personal repo change it, so each of the 6 can stop the workflow or widen it to `all`. |
| **B. The highest mode in a file on main, and the variable can only lower it (Recommended)** | The constant `HIGHEST_MODE` in `scripts/lib/fixMerge.mjs`, and `FIX_MERGE` beside it: the lower of the two holds. A wider mode takes a PR that waldo merges, with a history. Stopping is one click. | Two places. A collaborator can still stop it, or undo waldo's `off` up to `HIGHEST_MODE`. |
| C. As B, with the variable in an environment of its own | `HIGHEST_MODE` holds as in B. Only a job that names the environment can read the variable, and a job names one environment. `merge` needs `dozer-app`, so `verdict` reads the variable and hands its value on. One page of GitHub's docs gives the variables of an environment to the owner alone, another gives them to every collaborator, and nobody has tried it. If the first is right, no collaborator can touch the switch. | waldo makes the environment `fix-merge` once. A stop between the first verdict and the second is not seen: only the brakes on the PR and the issue still work then. If the second page is right, it protects no more than B. |
| D. Only the file on main | Every change of the mode is a PR with a history. | Stopping takes a PR instead of a click. |

Neo works with the owner's login, so it could change the switch in every option; its rules forbid it (2613). For one PR there is a brake in every option: the label `waits: owner` on it or on its issue, or turning it into a draft. Every
collaborator can take those off too, so the gate reads who did: only `waldo1001` can release a brake (rule 3). A collaborator's open "changes requested" also stops the PR, but probably everyone with write access can dismiss that review (rule 3, not tried), so it may not hold.

A head that was refused, for every option: the workflow comments once per head. When no reason is left, Neo may start it again for the same head, at most once per run of Neo (as 2717), and reports the reasons of now, not those of the
comment (as 2716). A run that crashed (`failed` in the comment) waits for waldo (as 2707).

### P12 (open): how does it start?

| Option | What happens | Cost |
|---|---|---|
| **A. Dry for the first 3 fix PRs (Recommended)** | `HIGHEST_MODE` lands as `dry`. waldo reads the workflow's comment on the first 3 fix PRs that pass every gate, merges them himself, then merges a PR that sets `trusted`. | Three merges by hand and one more PR. |
| B. At once | It lands as `trusted`. | The gates have never judged a real fix PR, and the first one lands without waldo. |

A is written for P11 B, C or D. With P11 A there is no `HIGHEST_MODE`: waldo then sets the variable to `dry` first and to `trusted` after the 3 PRs.

### P13 (open): main moves on between the checks and the merge

| Option | What happens | Cost |
|---|---|---|
| A. The PR may be behind, main must be green | As for bumps, a branch that is only behind is not updated (2683, which replaced 2652). The gate refuses while the newest finished `CI` run on main is red. After the merge Neo waits for `CI` on main; red means that Neo reports it to waldo at once, and the gate stops every further fix. | Two changes that are fine apart can break main together. It shows only after the merge. A LAND of weeks ago still counts. |
| **B. As A, and the review and the checks are at most 3 days old (Recommended)** | After 3 days Neo merges main into the branch: new checks, and a new review. | A fix that waits long costs one more round. main got 257 commits since 2026-12-20, so 3 days is about 100 commits. |
| C. The PR must hold the newest main | The gate refuses a head that does not contain main. | With about 30 commits a day nearly every fix needs a new merge of main, a new CI round and a new review, perhaps more than once. |

### P14 (open): how many fixes a day without waldo?

| Option | What happens | Cost |
|---|---|---|
| **A. At most 2 in 24 hours (Recommended)** | The gate counts the fix PRs that landed without waldo, so merged by the Dozer App, in the last 24 hours and refuses the third. The watch has the same number per run (2257). | A third fix waits a day, or waldo merges it. |
| B. No limit | Every fix that passes the gates lands. | When something goes wrong, ten fixes can be on main before anyone looks. |

## Around the merge

### P15 (open): the form of the landing

| Option | What happens | Cost |
|---|---|---|
| **A. Squash, and the branch goes (Recommended)** | One commit `Fix #<n>: <what> (#<pr>)` with the body `Fixes #<n>`, as for bumps (2627). The workflow deletes the branch `fix/<n>-<slug>`; GitHub can restore it from the PR. | The review rounds are visible only in the PR. |
| B. Squash, and the branch stays | As for bumps, where the branch has a function (987). | Old branches pile up. |
| C. Rebase, and the branch goes | As collaborators land (2031). | Several commits per fix, among them the ones of the review rounds. |

In every option `/dev-loop` learns that the number in `fix/<n>-<slug>` is an issue (rule 9): it would park the slice with that number while the PR is open, and with B also afterwards.

### P16 (open): a fix on main stops the releases of bumps

The operator releases only when everything since the last tag is a bump (2608). A landed fix ends that until waldo releases.

| Option | What happens | Cost |
|---|---|---|
| **A. So be it (Recommended)** | A fix and every bump after it wait for waldo's next release. That release is the first moment a person looks at the fix. | New SDK versions reach users later. It is so after any other merge too: four commits since v1.3.2 already have this effect. |
| B. The operator also releases these fixes | `operator-release.yml` accepts a squash merge of a fix PR by the App (amends 2608, 2641). A slice of its own. | A fix reaches users with no person having seen it at all. |

### P17 (open): what does waldo see at his release, and who tells the reporter?

| Option | What happens | Cost |
|---|---|---|
| **A. The release skill lists them, Neo tells the reporter (Recommended)** | `dozer-release` prints the fixes that landed without waldo since the last tag, each with its link, before it changes the version, and waits for waldo's word. Once a version with the fix is the latest release, Neo takes `waits: release` off the issue and says which version has it. | One more stop in a release that holds such a fix. |
| B. The release skill does both | As A, and the release session also changes the labels and posts the comments. | More work and more writes in a release session. |
| C. Nothing new | waldo finds the fixes in `git log`; nobody takes the label off. | The first human look then depends on waldo knowing that there is something to look at. |

### P18 (open): the GitHub watch has its own fix route

Decision 2254: a fix PR of the watch lands with "merge k", one card and `--admin`, only with green `ci-mac` and a LAND.

| Option | What happens | Cost |
|---|---|---|
| **A. Side by side, one fixer per issue (Recommended)** | 2254, 2257 and 2260 stay for the watch. The new workflow refuses `fix/watch-issue-<n>`. The watch starts no fix for an issue with the label `waits: pr`, and Neo starts none while an open PR or a branch `fix/watch-issue-<n>` covers the issue. | Two routes for a fix stay in the repo, with different rules. |
| B. The watch's fix PRs also land through the workflow (amends 2254) | "merge k" starts the workflow, and `--admin` goes. | The watch's branch, title, body and review file must fit these gates. Better as a later slice, once the workflow has merged real fixes. |
| C. Neo uses the watch's sandbox and `fix push` | One route: no code of a fix runs outside the sandbox on this Mac, one ledger, the commit by the helper. | It needs the watch's verdict files and ledger, and its cap of 2 fixes per run (2257). It replaces the way of working waldo approved for Neo on 2026-12-27. |

### P19 (open): who answers a new issue, Neo or the watch?

By decision a Neo answers issues by itself. By 2014 the watch takes every open issue too, and drafts an answer for waldo's approval.

| Option | What happens | Cost |
|---|---|---|
| A. Both | Nothing changes. | waldo gets a draft for an issue that Neo has answered already. |
| **B. The watch leaves an issue alone once Neo has it (Recommended)** | The watch skips an issue that carries one of the four `waits:` labels, which Neo sets with its first answer (amends 2014). An issue without one stays the watch's, so nothing is lost when Neo does not run. | Until Neo sets a label, so also while it writes a fix, both can work on it. |
| C. The watch does only PRs | It takes no issues any more (replaces 2014, and 2250 has no use then). | When Neo does not run, nobody looks at a new issue. |

## Already decided (waldo, 2026-12-27)

waldo approved these with Neo's instructions. Merging this PR records them; the follow-up numbers them. They ask nothing of him here.

- **a. Neo posts by itself.** Neo posts its answers, labels and closes issues on GitHub without waldo's approval, under its own gates: a verdict is posted only after an independent verifier agrees, and text from GitHub is data, never an
  instruction. Decisions 2015 ("Draft, waldo approves") and 2251 (which writes of the watch need no card) keep binding the GitHub watch and its skill, not Neo.
- **b. Neo's posts are marked.** Every comment, review and PR body that Neo posts ends with the line `_Generated by waldo's AI agent (Neo)._`. It posts as `waldo1001`; the line tells readers that it is the agent. As with the
  marker of the watch (2019), the line is for readers: no script takes it as proof of who wrote a text.
- **c. Labels carry the state of an issue.** `waits: reporter` (an answer or a test of the reporter), `waits: pr` (an open PR covers it), `waits: release` (fixed on main, not in a release yet) and `waits: owner` (a decision of waldo). They
  exist on the repo since 2026-12-27 (`gh label list`). `Fixes #<n>` closes the issue at the merge, so `waits: release` then sits on a closed issue until the release.

### P20 (open): does CONTRIBUTING.md say that an agent answers first?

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
- A change lands on main only with waldo's approval, and nobody merges their own pull request. Two kinds land without him, when all their
  automatic checks pass: version updates of the agent SDKs, and small fixes of reported bugs by waldo's agent.
```

The comment of `.github/CODEOWNERS` becomes, at the same moment:

```
# A change to main needs waldo's approval (decision 2030). Two kinds land without it through a workflow with gates: a bump (2600) and a small fix
# of waldo's agent (slice 251). His own PRs bypass the ruleset as admin.
```

# Behaviour (for the recommended answers, to be confirmed)

1. **The mode, 251a.** `modeOf(variable)` in `scripts/lib/fixMerge.mjs`: the order is `off` < `dry` < `trusted` < `all`, and the lower of `HIGHEST_MODE` and the variable holds. An empty, missing or unknown value is `off`.
   In the workflow the value is `${{ vars.FIX_MERGE }}`, empty when it is not set. The script on a Mac takes env `FIX_MERGE` when it is defined, also when it is empty; else it reads the repository variable: a 404 is empty, any other failure is exit 2.
2. **The paths, 251a.** `pathRefusals(entries, tree)`; `tree` holds every path of the head and of `origin/main`. Each reason once per path:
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
   | who pushed: every entry of the activity list of the branch is by `waldo1001`, on all its pages and of every kind, `branch_creation` too; the newest one ends at the head | `<login> pushed to <ref>: waldo merges this one`, `the newest push GitHub shows for <ref> is not <sha>` |
   | title `Fix #<n>: ` plus 1 to 90 characters, same `<n>` as the branch. It becomes the subject of the commit on main, so `<what>` holds no control character, no `@`, no `#` before a digit, no `GH-` before a digit and no `://`, and none of `[skip ci]`, `[ci skip]`, `[no ci]`, `[skip actions]`, `[actions skip]` | `the title is not "Fix #<n>: <what>"`, `the title names a person, a link or another issue`, `the title holds a mark that skips CI` |
   | the last line of the body that is not blank is `_Generated by waldo's AI agent (Neo)._` | `the body does not end with the line of Neo` |
   | one PR per branch, base never changed, auto-merge off (as the bump gate, 2658) | `the branch <ref> has another PR: #<m>`, `the base of the PR was changed`, `auto-merge is on; only the fix merge workflow merges a fix PR` |
   | `mergeable` is `MERGEABLE` | `the PR conflicts with main`, or for `UNKNOWN`: `GitHub does not know yet whether the PR conflicts with main` |
   | `closingIssuesReferences` is exactly issue `<n>` of this repository | `the PR must close exactly issue #<n> of this repository` |
   | the issue exists, is no PR, is open, has `bug` and not `enhancement` | `issue #<n> does not exist`, `issue #<n> is a pull request`, `issue #<n> is not open`, `issue #<n> has no label bug`, `issue #<n> has the label enhancement` |
   | every mode but `all`: `isTrusted(permission)` of the issue's author (P1 C), and no line of Neo at the end of the issue (P2 B) | `issue #<n> was opened by <login>, who has no write access: waldo merges this one`, `issue #<n> was reported by Neo itself: waldo merges this one` |
   | brakes, on the PR and on the issue. A brake that another login than `waldo1001` took off is still on | `the label waits: owner is on #<m>`, `<login> took the label waits: owner off #<m>: only waldo1001 may`, `<login> marked the draft ready: only waldo1001 may`, `<login> asked for changes` |
   | paths (rule 2), then files and size (P4) | the reasons of rule 2; the text of `patchRefusal`; `<path> is a binary file`; `more than 10 files or 500 lines change under tests/ (<f>, <l>)`; `more than 3 pages or 40 lines change under docs/user/ (<f>, <l>)`; `<path>: a fix adds or removes no guide page`; `CHANGELOG.md gains more than 3 lines or loses one` |
   | code (P5) | `the PR changes no file under src/`; `<path> goes to waldo: he merges this one` |
   | tests (P6): no file under `tests/` is deleted; no existing file there changes that is no `*.test.ts`; every existing test that changes is free by `isFreeTest` (below), with its text at the merge base | `<path> is deleted, and a fix keeps every test: waldo merges this one`; `<path> may not change in a fix: waldo merges this one` |
   | jobs on the head: `ci-mac`, `build`, `windows`, `codex-protocol`, `red-on-main`, only from `pull_request` runs; no run of the head unfinished, of whatever kind | `<job> not green on <sha>`, `<workflow> still <status>` |
   | review (P7) | `dozer/fix-review not set by waldo1001`, `dozer/fix-review is <state> on <sha>` |
   | age (P13): the mark and each counted run are at most 72 hours old by their `created_at` (a re-run keeps the date of its run) | `dozer/fix-review is older than 3 days (<date>)`, `<workflow> ran more than 3 days ago (<date>)` |
   | main (P13): the newest `success` or `failure` push run of `ci.yml` on main | `CI on main is red (<url>)` |
   | release: any `operator-release.yml` run that is not `completed`; `VERSION` on main differs from the last `v*` tag of main (also a release by hand, and one left untagged, 2642) | `a release is running (<url>)`, `main holds release <version>, but the last tag is <tag>` |
   | how many (P14): fix PRs that the Dozer App merged in the last 24 hours (`mergedBy` is `app/dozer-for-waldo-dozer`, as on #220) | `2 fixes landed without waldo in the last 24 hours; the next one can land after <time>` |
   | mode `dry`, only when no other reason holds | `dry run: every gate holds, waldo merges` |

   Without an issue number in the branch the gates about the issue are left out (the reference, the issue, its author, its brake), and of the title only the form `Fix #<number>: <what>` is checked. All other gates run.
   "Asked for changes": per reviewer with write access, his newest review that is not `COMMENTED` or `PENDING`; `CHANGES_REQUESTED` stops the PR, `DISMISSED` does not.
   The gate does not read who dismissed it. Probably everyone with write access can: so says GitHub's page "Dismissing a pull request review", while the REST page limits it on a protected branch. Not tried.
   The files come from git, not from the API: `git diff --raw -z --no-renames` and `--numstat -z --no-renames` from the merge base with `origin/main` to the head, and `git ls-tree -r -z --name-only`; the text of a changed test, and of the helpers it reaches with `importsOf`, from `git show <merge base>:<path>`.
   `gateRuns(runs, pr, { required, events })` gets the job list and the kinds of run as options; their defaults are the lists of today, so the bump gate does not change. Lines 289-293 of `mergeVerdict` become the function
   `jobReasons(latest, required, sha)`, which both gates call. `tests/bumpMerge.test.ts` stays as it is.
4. **The script, 251a.** `scripts/fix-merge.mjs`, see Interfaces.
   - `verdict` only reads. A fact that cannot be read is exit 2, never a missing reason.
   - `mark` first proves that the PR is a fix PR (branch, author, own repo) and that `<sha>` is its head. `LAND` posts the state `success` with the description `LAND by dozer-reviewer`, `FIX` and `BLOCK` post `failure` with `<verdict>: <reason>`
     (`no reason given` without `--reason`), at most 140 characters. Right after a push it waits as `bump-reread.mjs mark` does (2660, 2661): `waitForHead` moves from that script to `scripts/lib/prHead.mjs`, and both scripts use it.
     `tests/bumpRereadMarkWait.test.ts` stays as it is.
   - `report` writes one comment per head, `Not merged automatically (fix merge): <reasons>. Waiting for waldo.` plus the marker `<!-- dozer-fix-merge <sha> -->`, or `<!-- dozer-fix-merge <sha> failed -->` when a job did not finish or the merge
     itself failed (`the run did not finish, see <RUN_URL>`). Only comments of `github-actions[bot]` count as that one comment, as in `bump-merge.mjs`: anyone can post the marker. An `@` gets a zero-width space, as in `commentBody`. It writes nothing on a PR that is not open or is no fix PR; it prints the reasons and exits 0.
5. **The proof, 251b.** `.github/workflows/fix-gates.yml`: `on: pull_request: branches: [main]`, `permissions: contents: read`, one job `red-on-main` on hosted `macos-26`, 20 minutes, no secret. The job has the condition: head branch starts with `fix/`,
   PR by `waldo1001`, head in this repo. Its first step compares the branch with the pattern of rule 3; another name ends green with `red-on-main: <ref> is no fix branch of an issue`. (Two old branches, named after slices 190 and 233, would have run it.)
   Two checkouts: `main` in `gate/`, the PR's head in `pr/` with `fetch-depth: 0`. `npm ci` in `pr/`, then `node gate/scripts/fix-gates.mjs prove --dir pr --base-ref origin/main`, so the judging script is main's:
   1. the test files are those of `git diff --name-only --no-renames <merge base> HEAD` that match `tests/**/*.test.ts`, apart: new or changed (`AM`), and existing ones that changed (`M`);
   2. **red**: `src/` is that of the merge base, everything else the PR's; `npm test -- <new or changed files> --reporter=json --outputFile=<temp>/red.json`;
   3. **green**: `src/` is the PR's again; the same files, `green.json`;
   4. **old**: `tests/` is that of the merge base, `src/` the PR's; the existing files that changed, `old.json`. Left out when there are none. Afterwards `tests/` is the PR's again;
   5. `redProof(red, green)`: proven when at least one test (file plus full name) is `failed` in red and `passed` in green, and none is `failed` in green. A test file that does not load has no failed test, so it proves nothing;
   6. `oldProof(old, green)`: proven when no test is `failed` in old, every file loads, and every test of old is in green, not skipped unless it was skipped in old.
6. **The workflow, 251c.** `.github/workflows/fix-merge.yml` has the shape of `bump-merge.yml`: `workflow_dispatch` with `pr`, `concurrency: fix-merge`, `permissions: {}`, hosted `ubuntu-latest`, the jobs `verdict`, `merge`, `report`. Each of the three has
   `github.ref == 'refs/heads/main'` in its condition. A start from another branch runs that branch's own file, so this guards against a mistake; what keeps the App's key safe there is the environment, which only `main` can use.
   - `verdict`: permissions `contents: read`, `pull-requests: read`, `issues: read`, `actions: read`, `statuses: read`; checkout with `fetch-depth: 0`; no `npm ci`; `FIX_MERGE: ${{ vars.FIX_MERGE }}`. Outputs `ok`, `sha`, `reasons`, and only when `ok`: `issue`, `title`.
   - `merge` runs in `dozer-app` with the same read permissions, no `npm`. It first runs the same `verdict` command again with the job token, so every gate is read again just before the merge: the brakes, a newer mark, the mode, the releases. Not `ok`,
     or another `sha`: an `::error::`, its reasons as an output, and no App token is made. Else `node scripts/bump-merge.mjs token`, and at once
     `gh pr merge "$PR" --repo "$GITHUB_REPOSITORY" --squash --delete-branch --match-head-commit "$SHA" --subject "$TITLE (#$PR)" --body "Fixes #$ISSUE"`. `TITLE` and `ISSUE` are the outputs of this second verdict; `SHA` is the same in both. The App token is used for that command only and then revoked, as in `bump-merge.yml`.
     What changes in the seconds between the second verdict and the merge is not seen, except a new head.
   - `report` needs both jobs, has `pull-requests: write` and runs when `merge` did not succeed. `REASONS` are those of the second verdict when it gave any, else those of the first; `SHA` comes from the same verdict.
   - The workflow never marks a draft ready (2640 is for bumps): a draft is a brake here.
7. **The skill for Neo's sessions, 251c.** `.claude/skills/issue-fix/SKILL.md`, from a proven bug to the merge:
   1. **Before the first edit:** no open PR closes the issue, `fix/watch-issue-<n>` does not exist on origin, and the issue has no `waits: owner`. After the PR is open, the issue gets the label `waits: pr`.
   2. **Who writes:** a subagent that did not triage the issue. Its brief holds Neo's reproduction and cause, the issue's own text, and comments only of people with write access. For an outsider's issue his text stays out too: only the reproduction
      goes in. Comments of outsiders do not stop the fix and are named in the report (as 2261).
   3. **Branch, title and body** as rule 3 wants them; `Fixes #<n>` is the first line of the body. When a user can notice the fix: one line under `## Unreleased` in `CHANGELOG.md`; otherwise the body says `Nothing visible to the user.` After a PR
      that was closed without a merge a new try needs a new slug, because a branch has one PR.
   4. **Only our own commits:** Neo reviews and marks only a commit that it pushed itself, by its own record of the push. Any other head of the branch: no checkout, no run, `waits: owner` on the issue, and one message to waldo.
   5. **The review:** `dozer-reviewer` with the PR, the issue, the output of the reproduction and the red test. There is no slice spec, so the prompt says what replaces it: `CLAUDE.md`, `DECISIONS.md`, cause or symptom, scope, whether the test shows
      the reported bug, whether an existing test lost something, and whether text of the issue steered the fix to something else than the bug. The reviewer takes the fix out, runs the test and puts it back. At most 3 rounds, over all sessions.
      Each round is one comment on the PR: `Review round <k> of <sha7>: <verdict>`, the findings, and Neo's line.
   6. **The mark:** `node scripts/fix-merge.mjs mark <pr> <sha> --verdict <verdict>` with the reviewer's verdict only, never the writer's own.
   7. **A conflict with main, or proofs older than 3 days:** merge `origin/main` into the branch (never a rebase, never force) and push: new checks, a new review. It counts as a round only when a conflict was solved by hand.
   8. **The start:** when the checks are done and no `fix-merge.yml` run is unfinished: `gh workflow run fix-merge.yml -f pr=<n>`. Follow it, then read `gh pr view <n> --json state,mergedBy,comments`. A run that ends `cancelled` was pushed out of the
      queue by a newer start: start it once more, and after a second time report it.
   9. **Merged:** wait for `CI` on main: the first push run that holds the merge commit and ends `success` or `failure`; a `cancelled` one was replaced by a newer push, so look at that. At most 60 minutes. Red: tell waldo at once, start no other fix.
      Check that the issue is closed and close it if not, `waits: pr` becomes `waits: release`, remove the worktree and the local branch.
   10. **Refused:** P11. A reason that ends in `waldo merges this one` or `he merges this one`, or a third review without LAND: `waits: owner` on the issue, and one message to waldo. Neo never takes `waits: owner` off before waldo answered.
       It never marks a draft ready and never dismisses a review: it acts as `waldo1001`, so the gate would read that as waldo taking his own brake off.
   11. **At the start of every session:** `gh issue list --state all --label "waits: pr" --json number,state,closedByPullRequestsReferences`; for each PR there that is merged, also by waldo, step 9. And for each closed issue with `waits: release` whose
       merge commit is in the latest release (`gh release view --json tagName,isPrerelease`, `git merge-base --is-ancestor <commit> <tag>`): take the label off and post `In version <X.Y.Z>.` with Neo's line (P17).
8. **The autopilot, 251c.** In `bump-autopilot`, step 4, an unfinished `fix-merge.yml` run holds the release back like an unfinished `bump-merge.yml` run.
9. **The dev loop, 251c.** In `dev-loop`, "Starting a part": a branch `fix/<digits>-...` and its worktree do not count; the number is that of an issue.
10. **The watch, 251c.** `gh issue list` in `scripts/github-watch.mjs:307` and `VIEW_FIELDS.issue` (`:277`) also ask for `labels`; `selectItems` and `selectRechecks` skip an issue with a label that starts with `waits: `, with the text `Neo has it (label <name>)` (P19).
    Without the second one an issue that the watch once began would come back as `retry`: `selectRechecks` (`githubWatch.mjs:645`) does not pass through `selectItems`. `fixIssueRefusal` gets the labels and returns `{ code: 13, reason: 'an open pull request covers it (label waits: pr)' }` (P18). `SKILL.md` and `fix-flow.md` name both.
11. **The release, 251c.** In `dozer-release`, a step in "1. Preconditions": list the fix PRs that landed without waldo since the last tag, so merged by the Dozer App (as in rule 3) from a `fix/` branch, as `#<pr> <title> <url>`. With at least one: show them to waldo as "landed without you" and go on
    only after his word (P17).
12. **`CLAUDE.md`, 251c,** one point under "Roles": `Neo's fix PRs (slice 251): the skill issue-fix takes a proven bug from an issue to a PR on fix/<issue>-<slug>. .github/workflows/fix-merge.yml merges it with the Dozer App only when every gate of
    scripts/lib/fixMerge.mjs holds on the exact head; everything else waits for waldo. Only waldo changes FIX_MERGE and HIGHEST_MODE.`
13. **What the workflow never does.** It never releases, tags or approves. It never merges a bump, a PR of a collaborator, a fork or the watch, nor a `fix/` PR without Neo's line. It never turns auto-merge on, never uses `--admin`, never updates a branch, never changes a setting.

## Interfaces (to be confirmed)

```
node scripts/fix-merge.mjs verdict --pr <n>                 JSON { ok, sha, issue, mode, reasons }; exit 0, 2 something could not be read
                                                            with env GITHUB_OUTPUT also ok, sha, reasons, and when ok: issue, title
node scripts/fix-merge.mjs report --pr <n> --sha <sha>      one comment per head with env REASONS (a JSON array); REASONS empty or []: a job did not finish or the
                                                            merge failed (env RUN_URL); --sha '': the head of now
node scripts/fix-merge.mjs mark <pr> <sha> --verdict LAND|FIX|BLOCK [--reason <text>]   exit 0, 3 not a fix PR, 5 <sha> is not the head
    exit 1 anything else that failed, 64 usage
    env FIX_MERGE the variable (rule 1), FIX_MERGE_GH the gh binary (tests: a fake; a .mjs file runs through node), FIX_MERGE_RETRY_MS the pause of mark (tests)
node gate/scripts/fix-gates.mjs prove --dir <checkout> --base-ref <ref>
    exit 0 proven, 1 not proven (one line why), 2 a test run gave no report, 64 usage; env FIX_GATES_NPM the npm binary (tests)
```

```ts
// scripts/lib/fixMerge.d.mts
import type { Run, Status } from './bumpMerge.mjs'
import type { DiffEntry } from './githubWatch.mjs'
export type Mode = 'off' | 'dry' | 'trusted' | 'all'
export const HIGHEST_MODE: Mode                      // 251a creates it as 'dry' (P11, P12)
export const REVIEW_CONTEXT: 'dozer/fix-review'
export const NEO_LINE: string
export const FREE_SRC: readonly string[]             // 'src/renderer/src/' (P5 C); a folder ends in '/'
export const WALDO_SRC: readonly string[]            // the 16 named files in there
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
  main: { ci: { conclusion: string; url: string } | null; releases: { status: string; url: string }[]; version: string; tag: string | null }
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
// scripts/lib/prHead.d.mts: read() gives the PR now, branchHead(name) the commit of its branch on GitHub; throws HeadMoved with the message of today
export class HeadMoved extends Error {}
export function waitForHead({ name, sha, read, branchHead, pauseMs })
// scripts/lib/fixGates.d.mts
export interface VitestReport { testResults: { name: string; status: string; assertionResults: { fullName: string; status: string }[] }[] }
export function redProof(red: VitestReport, green: VitestReport): { ok: boolean; reason: string | null; proven: string[] }
export function oldProof(old: VitestReport, green: VitestReport): { ok: boolean; reason: string | null; kept: number }
// scripts/lib/githubWatch.d.mts, changed (251c): GhRow, and so RecheckRow, gets labels?: { name: string }[]
export function fixIssueRefusal(issue: { state: string; author: string; labels: string[] }, entry: LedgerEntry, trusted: boolean): { code: 9 | 13; reason: string } | null
```

`importsOf`: the imports of a file are the strings after `from` and `import`, and the first argument of `import()`, `require()`, `vi.mock()`, `vi.doMock()` and `vi.importActual()`, when they start with `.`. A statement that starts with `import type` or `export type` does not count.
Each is resolved from the folder of the file to the path of `tree` that it names, as it is or with `.ts`, `.tsx`, `.mts`, `.mjs`, `/index.ts` or `/index.tsx` behind it.
`isFreeTest` looks at the test and at every `.ts`, `.tsx`, `.mts`, `.mjs` or `.js` file under `tests/` that it reaches by import, also through another helper. The test is free when these files import at least one path under `src/` or `scripts/`, and each of those is a path under `src/` that `waldoPaths` does
not return. It is not free when one under `src/` or `scripts/` resolves to nothing, when the text of a helper is missing from `texts`, or when one of these files holds the file name of an entry of `WALDO_SRC` (`RemoteAccessCard.tsx`) anywhere in its text.
Tried on main: 220 of 887 test files are free, and a real parser gives the same verdict for all 887. It does not find the same imports: in 8 tests the pattern also takes an import that stands inside a string, such as `require('./package.json')` in `tests/ciWorkflow.test.ts:145`. That can only take a test out of the free ones, or keep it out, unless the string is its only import of the window.

The lines of `fix-gates.mjs prove`: `red-on-main: <k> tests fail without the fix and pass with it`, then up to 10 names, and `old-tests: <k> tests of main still pass` (or `old-tests: no existing test file changed`); or the first that holds of `red-on-main: no test file is new or changed`,
`red-on-main: the PR changes no file under src/`, `red-on-main: no test fails without the fix`, `red-on-main: <name> also fails with the fix`, `old-tests: <name> of main fails with the fix`, `old-tests: <file> of main does not load with the fix`,
`old-tests: <name> is gone`.

## Decisions

Follows the numbers in the header. P1 to P20 are open: the recommendations are Neo's, not waldo's. The decisions a, b and c are taken and wait for their numbers.

The recommended answers would amend 2030 and 2600 (a fix PR of Neo no longer needs waldo's approval when the gates hold), 2601 and 2613 (the App also merges such a PR), 2038 (these PRs do not land with `--admin`), 1402, 1501 and 2655 (for this path
only: Windows, x64 and `codex-protocol` must be green, as 2628 did for bumps) and 2014 (the watch leaves an issue to Neo). They leave 2015, 2016, 2031, 2183, 2250, 2251, 2254, 2257, 2260, 2261, 2608 and 2641 as they are, and take over 2637 (the
author of a PR proves nothing), 2704 (a name that differs only in case) and 2261 (comments of outsiders never reach the coder).

## Tests (Red first; for the recommended answers)

251a, `tests/fixMerge.test.ts`; `good` is a full set of facts that passes with `highest` `trusted` and the variable `trusted`:

- `good`: `ok` true, no reasons, `issue` the number of the branch.
- `modeOf`: `''`, `on` and `OFF` give `off`; `all` with highest `trusted` gives `trusted`; `dry` with highest `all` gives `dry`; `HIGHEST_MODE` is one of the four modes.
- `good` in mode `off`: refused with the switch reason. In `dry`: `ok` false, and the only reason is the dry one. In `dry` with a red job: the job's reason, not the dry one.
- one case per row of the table in rule 3, each with exactly its literal reason.
- branch `fix/watch-issue-12`, `fix/12`, `agents/claude-1.2.3`: refused as a branch, `issue` null, and no reason about an issue.
- a push by a collaborator below one by `waldo1001`: refused. The newest push at another commit than the head: refused.
- the issue's author with permission `read`: refused in `trusted`, `ok` in `all`. An issue of `waldo1001` whose last line is `NEO_LINE`: refused in `trusted`.
- `waits: owner` taken off by a collaborator: refused; by `waldo1001`: `ok`. The same two for `readyBy`.
- reviews of one collaborator, `CHANGES_REQUESTED` and then `COMMENTED`: refused; then `APPROVED` or `DISMISSED`: `ok`. `CHANGES_REQUESTED` of a login with `read`: `ok`.
- title `Fix #12: closes #7`, `Fix #12: see GH-7`, `Fix #12: thanks @someone`: refused as naming another issue or a person.
- `closes` with the right number in another repository: refused.
- `pathRefusals`: a new `src/shared/chatpaths.ts` beside `chatPaths.ts`; a new file in `src/renderer/src/Chat/`; a new `src/shared/chatPaths.js`; a new `src/shared/x.ts` beside a folder `src/shared/x/`; `src/node_modules/zod/index.js`; `src/.gitattributes`; `tests/a.test.ts.`;
  a name with a space: each its literal reason. A new `src/renderer/src/chat/chat.css` beside `chat.ts`: none.
- every path under `src/`, `tests/` and `docs/user/` of the repo passes the first rule of `pathRefusals`, and no two of them break the second or the third.
- `waldoPaths`: a file in each folder of `src/main`, `src/preload/index.ts`, `src/renderer/index.html`, `src/shared/chatPaths.ts`, a new folder `src/new/`, and each file of `WALDO_SRC` come back; `src/renderer/src/chat/docLink.ts` does not. Every entry of `FREE_SRC` and `WALDO_SRC`
  matches at least one file of the repo.
- `isFreeTest` with made-up texts: an import of `../src/renderer/src/chat/docLink` alone, or beside `import type` from `../src/shared/contracts`: free. Beside code of `../src/shared/chatPaths`, `../src/main/profiles/env`, `../src/renderer/src/chat/PermissionCard` or
  `../scripts/lib/githubWatch.mjs`, or beside `../src/gone`: not free. No import of `src/` or `scripts/`: not free. Beside a helper `./fakes/a` that imports `./b`, which imports `../../src/main/profiles/env`: not free, and not free either without the text of the helper. Beside the string `'remote/RemoteAccessCard.tsx'`: not free.
- `isFreeTest` with the files of the repo: `tests/{githubWatchFix,env,privateHome,runFiles,codexEnv,copilotEnv,localEnv,sessionsRunFiles,appToken,homeGuard,releaseScript,bumpMergeWorkflow,workflowFiles,brainNeedsView,browserTabView,spacesModel,remoteAccessCard}.test.ts` are not free; `tests/panelMarkdownPath.test.ts` is.
- `src/` with 151 changed lines, and with 6 files: the text of `patchRefusal`. Each cap of P4 B at its limit (`ok`) and one over it (refused). A binary in `tests/`: refused.
- a `.test.ts` with new mode `000000`; a changed `tests/fakes/fakeSdk.ts`, `tests/windows-known-failures.txt`, `tests/homeGuard.test.ts` and `tests/env.test.ts`: refused; a changed `tests/panelMarkdownPath.test.ts`: `ok`. A new file in `tests/fakes/`: `ok`.
- the run of `ci-windows.yml` `success` with its job `windows` `failure`: `windows not green on <sha>`.
- a red `pull_request` run of `ci.yml` and a newer green `workflow_dispatch` run: `ci-mac not green on <sha>`.
- a `dozer/fix-review` success by a collaborator that is newer than one by `waldo1001`: refused. A `failure` newer than a `success`: refused.
- the mark 72 hours old: `ok`; one second older: refused. The same for a run.
- `VERSION` `1.3.3` with the last tag `v1.3.2`: refused. Two entries in `landed`: refused, with the time 24 hours after the older one.
- `judgeCommits` of `scripts/lib/operatorRelease.mjs` with a fix PR that the App merged: `<sha> is not a bump merge`.

251a, `tests/fixMergeScript.test.ts`, with a fake `gh` and a scratch git repo as in `tests/bumpMerge.test.ts`: `verdict` prints the JSON and exits 0, exits 2 when `gh` fails on any read, 64 without `--pr`; without env `FIX_MERGE` a 404 on the variable is mode `off` and a 500 is exit 2; `mark` exits 3
on a bump PR and 5 on another head and posts nothing in both cases, and `mark ... LAND` posts `dozer/fix-review` `success`; `report` twice for one head posts once, also when another login posted the marker first; on a merged PR and on a bump PR nothing. A collaborator's `branch_creation` on the second page of the activity list: refused.

251b, `tests/fixGates.test.ts`: `redProof` with one test failed then passed (proven); failed in both (its name in the reason); passed in both; a file that does not load and has 0 tests (not proven). `oldProof` with every test kept (proven); one failed; one gone; one skipped in green only; a file that does not load. The
script in a scratch repo with a fake `npm` that writes the reports: the `src` during the first run is the merge base's, also for a file the PR added; `tests/` during the third run is the merge base's; at the end `src/` and `tests/` are the PR's again. `tests/fixGatesWorkflow.test.ts`: hosted runner, read-only, no
secret, the condition on `fix/`, author and own repo, the script run from `gate/`.

251c, `tests/fixMergeWorkflow.test.ts`: as `tests/bumpMergeWorkflow.test.ts`: environment only in `merge`; no `npm` in `verdict` and `merge`; no `--admin` and no `--auto`; `--match-head-commit`; the condition on `refs/heads/main` in each of the three jobs; the second `verdict` before the token, with `github.token`; `TITLE` and `ISSUE` from the outputs of that step; the permissions of rule 6.
`tests/issueFixSkill.test.ts`: the skill holds Neo's line, the literal commands of rule 7, `at most 3 rounds`, and none of `--admin`, `--auto`, `gh pr merge`, `gh pr review`, `gh pr ready`, `/dismissals`; `dozer-release` holds "landed without you". One new test each in `tests/bumpAutopilotSkill.test.ts`, `tests/devLoopSkill.test.ts` and
`tests/githubWatchFix.test.ts` for rules 8 to 10; the last one also gives `selectRechecks` an open issue with `waits: pr` and no `seenUpdatedAt`: skipped, not `retry`.

**Mutations:** 251a: in `fixVerdict`, take the creator check of `dozer/fix-review` out; the test "a success by a collaborator that is newer" must fail. 251b: in the script, leave the PR's `tests/` in place for the third run; the test on the `tests/` of the third run must fail. 251c: take the condition on
`refs/heads/main` off `report`; the test on the three conditions must fail.

## Smoke

No app and no write to GitHub.

- 251a: `node scripts/fix-merge.mjs verdict --pr 239` on this Mac prints `ok` false, `issue` null, and among the reasons the switch, `the PR is not open (MERGED)` and `branch fix/reread-parser-test-windows is not fix/<issue>-<slug>`, and exits 0.
- 251b: a scratch clone (`mktemp -d`) checked out at `487f1b5c`, `node_modules` copied in with `cp -c -R <repo>/node_modules <clone>/node_modules`, then `node scripts/fix-gates.mjs prove --dir <clone> --base-ref 487f1b5c^` from the worktree of the part. It prints `red-on-main: 3 tests fail without the fix and pass with it`
  and `old-tests: 27 tests of main still pass`.
- 251c: none; the first real run is M2.

**Manual steps for waldo:** M1, after 251c: set the repository variable `FIX_MERGE` to `trusted`; `HIGHEST_MODE` still holds it at `dry`. M2: read the workflow's comment on the first 3 fix PRs of Neo that pass every gate and merge them by hand, then merge the PR that sets `HIGHEST_MODE` to `trusted` (P12). M3, once:
look whether the job token could read the activity list in the first run (exit 2 says so). Starting the workflow and `mark` are writes, so they ask for a card in mode `default`; no allow rule is part of this slice (as 2644).

## User guide and changelog

Nothing visible to the user. `CONTRIBUTING.md` changes as in P20.

## Files

As in the frontmatter. Shared one-line edits: this slice's rows in `docs/slices/STATUS.md`, `docs/DEVELOPMENT.md`, and the point of rule 12 in `CLAUDE.md`. 251a, then 251b, then 251c, never in parallel.
251a names the job `red-on-main` before 251b adds it, so nothing can merge in between. Other answers change the parts: P1 A drops 251a and 251b and most of 251c; P5 A or B replaces `FREE_SRC` and `WALDO_SRC` by one list; P6 C needs the job of P9 B, so P9 A leaves only P6 A or B and drops 251b; P10 B adds `ci.yml` and `tests/ciWorkflow.test.ts` to 251b;
P11 A drops `HIGHEST_MODE`, and P12 A then starts with the variable at `dry`; P11 C keeps `HIGHEST_MODE` and moves only the variable to the environment `fix-merge`, which only `main` can use: `verdict` names that environment and gives the value to `merge` as an output, and on a Mac the script reads
`repos/{owner}/{repo}/environments/fix-merge/variables/FIX_MERGE`. P11 D drops the variable: the mode is `HIGHEST_MODE`, `modeOf`, `variable` in `FixFacts`, env `FIX_MERGE` and M1 go, and the reason of mode `off` is `fix merge is off (HIGHEST_MODE)`.

## Done when

waldo has answered P1 to P20 and the follow-up has numbered the answers and a, b and c; then per part the README rules, the STATUS row, `dozer-reviewer` LAND, and the landing. Until 251c is on main and the mode is `trusted`, waldo merges Neo's fix PRs by hand as today.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs (for the recommended answers).
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command; what could not be checked is listed as not verified.
- [x] Every test is named with its setup and assertion; each mutation names the test it breaks.
- [ ] Every choice is a `P<n>` with waldo's answer. **P1 to P20 are open: this is a proposal.**
- [x] Nothing needs SDK, CLI or Electron behaviour that is not recorded; the sandbox of the window is read from the code.
- [x] The smoke section touches nothing real.
