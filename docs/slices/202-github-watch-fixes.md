---
slice: 202
title: GitHub watch fixes by itself
parts: 202a, 202b
depends: 189
owns.202a: scripts/github-watch.mjs, scripts/lib/githubWatch.mjs, scripts/lib/githubWatch.d.mts, tests/githubWatchActions.test.ts, tests/githubWatchSkillCommands.test.ts, .claude/skills/github-watch/SKILL.md, .claude/skills/github-watch/pr-flow.md, .claude/skills/github-watch/posting.md
owns.202b: scripts/github-watch.mjs, scripts/lib/githubWatch.mjs, scripts/lib/githubWatch.d.mts, tests/githubWatchFix.test.ts, tests/githubWatch.test.ts, tests/githubWatchSkillCommands.test.ts, .claude/skills/github-watch/SKILL.md, .claude/skills/github-watch/pr-flow.md, .claude/skills/github-watch/issue-flow.md, .claude/skills/github-watch/posting.md, .claude/skills/github-watch/fix-flow.md, .claude/settings.json
---

# Slice 202: GitHub watch fixes by itself

`queued`, released by waldo 2026-12-21. Depends on: 189 (done). Decisions: 980, 1501, 2012-2038, 2109-2122, 2132-2136, 2155; 2248-2271 (P1-P24 below, P<n> = decision 2247+n). Owns: see the frontmatter.

## Goal

The GitHub watch only judges today, so work stands still until waldo acts. Afterwards it releases and reruns blocked CI, turns on auto-merge after waldo's approval, and shows one list of everything that waits for him (202a). It also fixes small problems itself, on a collaborator's PR branch or in a PR for a proven bug, with an independent review and at most 3 attempts (202b).

Out of scope: approving a PR or a spec (always waldo); merging without his word; fixing for outsiders or forks; Claude bumps (P5); the live probes of a bump; fixing in `scripts/`, `.github/`, dependencies, specs or decisions; changing the schedule's times; app code.

Revised 2026-12-21 after 202a landed (911c616): rules 13 to 15 of 202b (P19 to P24).

## Verified against the code (2026-12-21, commit 1ed060e)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The CI runs of the bump bot's PRs #141 and #142 ended as `action_required`; actor and triggering actor are `github-actions[bot]` | `gh api repos/waldo1001/waldo.Dozer/actions/runs/50734173728` | The checks never ran; the watch said `WAIT x64` and nothing would ever change |
| `POST /repos/{owner}/{repo}/actions/runs/<id>/approve` releases them: it answered `{}` and all three runs went to `in_progress`, `run_attempt` 2. waldo allowed this probe | done on 50734173700, 50734173728, 50734173861 on 2026-12-21 | 202a rule 1 needs no further probe |
| Releasing a run does not change the PR's `updatedAt` | `gh pr view 142 --json updatedAt` right after: 05:18:09Z | The recheck of `WAIT` items (decision 2134) brings the PR back |
| After the release, `CI` of #142 passed and `CI x64` failed on `tests/authDevFakeLogin.test.ts`, a file the diff does not touch | `gh run view 50734173728 --log-failed` | The case for one rerun (rule 2) |
| `gh run rerun <id> --failed` reruns only the failed jobs | `gh run rerun --help` | Rule 2 |
| A bump touches only `package.json`, `package-lock.json`, `src/main/codex/binary.ts`, `src/main/copilot/runtime.ts` | `scripts/bump-agents.mjs:17` (`PIN_FILES`) | The file list of rule 1 |
| `CI Windows` has `continue-on-error`, so its run says `success` while its job failed | `.github/workflows/ci-windows.yml`; run 50813518631 | Rule 2 never reruns it |
| #146 was judged `FIX`, approved by waldo (commit 7df40deb) and not merged; auto-merge was off | `gh pr view 146 --json reviewDecision,autoMergeRequest`; `.dozer-watch/report.md` | Rule 3; an approved PR is never fixed (202b rule 1) |
| "Allow auto-merge" is on; the ruleset on main needs `ci-mac` and one code-owner approval, dismisses stale approvals on a push, and does not need the last push approved by someone else | `gh api repos/waldo1001/waldo.Dozer --jq .allow_auto_merge`; `gh api .../rulesets/<id>` | Rule 3; waldo's approval counts after the watch pushed as him |
| `gh pr merge` has `--auto`, `--admin`, `--rebase` and `--match-head-commit` | `gh pr merge --help` | A merge is bound to the commit that was judged |
| #143 has base `spec-199`, not `main` | `gh pr view 143 --json baseRefName` | Rule 3 skips a PR whose base is not `main`, and never deletes a branch |
| The permission API answers `write` for a collaborator and `read` for any stranger on this public repo | `gh api repos/waldo1001/waldo.Dozer/collaborators/<login>/permission` for PunkyGP and torvalds | Trust is `admin`, `maintain` or `write`; never `read` |
| Everything the watch writes is written as waldo1001; GitHub refuses an approval of your own PR | decision 2038 | P7 |
| `scan` skips every PR of waldo's own account | `scripts/lib/githubWatch.mjs` `selectItems`, `selectRechecks` | 202b rule 9 lets the watch's own fix PRs through |
| `wt add|test|typecheck|reset pr-<n>` is refused with exit 3 | `scripts/github-watch.mjs` `checkout`, `wtAdd`; `tests/githubWatch.test.ts:421` | 202b changes this and that test |
| Checkout code runs in `sandbox-exec` with an environment built from nothing; its git folder is outside the checkout and not writable for its code | `scripts/github-watch.mjs` `contained`, `restore`; `sandboxProfile` | Reused as it is for a PR |
| The install step may write the shared cache folder | `sandboxProfile` (`network` adds `cache`) | A PR's install gets a cache of its own (202b rule 2) |
| main holds no symlink and no submodule | `git ls-tree -r origin/main`, modes 120000 and 160000: 0 | A PR that has one can be refused outright |
| `applyLedger` refuses unknown keys | `scripts/lib/githubWatch.mjs` `LEDGER_KEYS` | New keys are added there |
| `Bash(node scripts/github-watch.mjs *)` is allowed without a card | `.claude/settings.json` | Every write without a card goes through the helper, which enforces the limits |
| Two tests pin the skill text: `gh pr merge` appears exactly twice, and `run rerun` is named only to forbid it | `tests/githubWatchSkillCommands.test.ts` | Both change in 202a |
| No user guide page mentions the watch | `grep -ril "github watch" docs/user` | Nothing visible to the user |
| `gh pr review` has `--approve`, `--body`, `--body-file`, `--comment` and `--request-changes`, and no flag for a commit | `gh pr review --help` | The approval card cannot be bound to the judged commit with it (P19) |
| The REST call that creates a review takes `commit_id`, `event` and `body`; `gh api -F key=@<path>` reads a value from a file | GitHub REST docs, "Create a review for a pull request"; `gh api --help` | The card posts the approval on the judged commit (rule 14) |
| `approve <k>` and the table row "PR approve (LAND)" use `gh pr review <n> --approve --body-file ...`; `post <k>` posts every draft of the item | `.claude/skills/github-watch/posting.md:15,17,51` (911c616) | Both paths change (rule 14, P21) |
| 202a's `merge check pr-<n>`: open, base `main`, `ci-mac` green, verdict exactly `LAND` or `READY`, `judgedHead` equal to the head, else exit 13; it writes nothing | `scripts/github-watch.mjs:813` `mergeCheck`; `checkedHead` at `:702` | `approve check` follows it (rule 13) |
| The ledger holds `judgedHead` only for a PR judged `LAND` or `READY`, from the `head:` line of evidence.md | `.claude/skills/github-watch/SKILL.md` Turn 1 step 2.4; `scripts/github-watch.mjs` `ledger set --judged-head` | No `judgedHead` means nothing to approve |
| A push to the PR moves its `updatedAt`, so the next scan offers it again | decision 2134; the 202a review of `selectItems` | P20 needs no recheck of its own |
| Step 2.5 describes `WAIT CI` only as "a check of `CI` or `CI x64` is still pending or running" | `.claude/skills/github-watch/SKILL.md:66` | Rule 15a |
| Nothing removes or renames a `verdict.md` of an earlier run before an item session starts; a session without a new one is STUCK, but an old one would be read | `.claude/skills/github-watch/SKILL.md:54-72,131` | Rule 15b; CLAUDE.md allows no hard delete here, so it is renamed (P23) |
| Step 4 counts a flake from the `flakes:` lines of `analysis.md` and `verification.md` of any agreed item | `.claude/skills/github-watch/SKILL.md:87` | Rule 15c: a `WAIT CI | released` or `| head moved` item has no files of this run |

[PR #146](https://github.com/waldo1001/waldo.Dozer/pull/146), which changed `scripts/github-watch.mjs` (`rmTree`) and `tests/githubWatch.test.ts`, landed as cceb288 before this spec was released: build on it.

## Behaviour

All code is in `scripts/github-watch.mjs`, the pure logic in `scripts/lib/githubWatch.mjs` (types in `.d.mts`). Every new command first runs the existing item-name check. `<n>` is the PR number, `head` its `headRefOid`. Every `gh` call uses `gh`/`ghOrThrow`, so the tests' fake works.

New exit codes: `9` not trusted, `10` the fix cap of the run, `11` the attempts are used, `12` the patch or the tree is not allowed, `13` a condition of the command does not hold (the message says which). Every refusal happens before the first write.

### Part 202a: CI, auto-merge, the list

1. **`ci release pr-<n>`** (P4). Conditions, else exit 13: the PR is open, its author is `app/github-actions`, it is not cross-repository, `headRefName` starts with `agents/`, and every changed file is in `BUMP_FILES` (the four pin files above). It lists `gh api repos/{owner}/{repo}/actions/runs?head_sha=<head>&per_page=100` and posts `/approve` for each run whose `conclusion` is `action_required`. Output: `{"released":[<ids>]}`; an empty list is exit 0.
2. **`ci rerun pr-<n> --workflow <ci.yml|ci-x64.yml>`** (P4). Any other workflow: exit 1. The author must be trusted (rule 5) or the bump bot, else exit 9. It takes the newest run of that workflow on `head`; exit 13 unless its conclusion is `failure`, and exit 13 when a failing test's file (`parseFailedTests` of `--log-failed`) is in the PR's diff. A failure without a `FAIL` line may be rerun. Once per workflow per head: the ledger key `reruns` holds `"<workflow>@<head>"` entries (the 10 newest); a second time is exit 13 `already rerun`. The entry is written before `gh run rerun <id> --failed`. Output: `{"rerun":<id>}`.
3. **`merge auto`** (P8), no item argument. It lists open PRs (`gh pr list --state open --limit 200 --json number,author,baseRefName,isDraft,isCrossRepository,reviewDecision,autoMergeRequest,headRefOid,statusCheckRollup`) and takes those where all hold: not waldo's own, not a draft, base `main`, not cross-repository, author trusted, `reviewDecision` `APPROVED`, `autoMergeRequest` null, no `ci-mac` check that finished with anything but `SUCCESS`. For each it reads the reviews (`gh api repos/{owner}/{repo}/pulls/<n>/reviews --paginate`) and requires that waldo's own newest review that is not a `COMMENTED` one is `APPROVED` with `commit_id` equal to `head`. Then `gh pr merge <n> --auto --rebase --match-head-commit <head>`. Never `--admin`, never `--delete-branch`. One PR that fails does not stop the others. Output: `{"enabled":[<n>],"failed":[{"pr":<n>,"why":"..."}]}`, exit 0. GitHub merges at once when `ci-mac` is already green: that is what P8 asks.
4. **The list.** New ledger key `needs`: `{ kind, text, since }`.
   - `ledger needs <item> --kind <approve|merge|post|spec|question> --text <one line, 1 to 200 characters>` sets it; `since` stays when the kind is unchanged, otherwise it is now. `ledger needs <item> --clear` removes it.
   - `needs-you` reads every item with `needs`. For a `pr-` or `issue-` item it asks GitHub for the state and drops the entry when it is not open; for kind `spec` it checks the stub's PR (`note`) instead. An item that cannot be read stays, with ` (could not be read)` after its text.
   - It prints markdown, numbered from 1, sorted by kind in the order approve, merge, question, post, spec, then oldest `since` first:

     ```
     ## Needs you (2)
     [1] approve pr-146: Windows CI fix (PunkyGP). LAND, CI green. Reply: approve 1
     [2] spec issue-148: stub open since 1 day. Reply: grill it with dozer-spec
     ```

     Nothing open: `## Needs you (0)`. The age ` (<k> days)` follows the text from 1 day on (`1 day`, `2 days`).
   - The numbers with their items go to state key `list`, replaced on every call. `needs-you --item <k>` prints the item name of a number, or exits 13.
5. **Trust.** `isTrusted(permission)` is true for `admin`, `maintain` and `write`. The helper asks `gh api repos/{owner}/{repo}/collaborators/<login>/permission --jq .permission` for the author. A failed call is not trusted.
6. **`merge check pr-<n>`** (P7) prints `{"head":"<sha>"}` when the PR is open, its base is `main`, `ci-mac` succeeded on `head`, and the ledger verdict is `LAND` or `READY` with ledger key `judgedHead` equal to `head`; else exit 13 with the reason. `ledger set` gets `--judged-head <40 hex>`.
7. **Skill, the run.** `SKILL.md` Turn 1 changes:
   - Step 1: after `scan`, always run `node scripts/github-watch.mjs merge auto`. The run is silent only when there are no items, no follow-up and `enabled` is empty.
   - The item session of a bump PR starts with `ci release pr-<n>`. When it released something the verdict is `WAIT CI` and the session ends there, without a verifier.
   - A red `CI` or `CI x64` whose failing files are outside the diff gets `ci rerun` once; the verdict is then `WAIT CI`. Refused with 13: the existing rules apply. `ci-windows.yml` is never rerun.
   - After each verdict the run sets `needs`: `LAND` of a collaborator PR is `approve`; `READY` is `merge` with the live probes in the text; `DISPUTED`, `STUCK` and `NEEDS DECISION` are `question`; a draft to post is `post`; an opened stub is `spec`. Any verdict that needs nothing from waldo runs `--clear`.
   - The report (P11) is: the output of `needs-you`, then `## Done without you` (one line per action, with its link), then `## Waiting` (one line per item that waits for CI). The existing per-item sections move below these, under `## Details`.
8. **Skill, the replies.** `posting.md` gets this table (P18); a number is resolved with `needs-you --item <k>`:

   | Reply | What the run does |
   |---|---|
   | `approve <k>` | the card `gh pr review <n> --approve --body-file ...`, then `merge auto` without a card |
   | `merge <k>` | `merge check pr-<n>`, then the card `gh pr merge <n> --rebase --admin --match-head-commit <head>` |
   | `post <k>` | as today |
   | `retry <k>` | 202b: `fix reset <item>`; before 202b `ledger forget-seen <item>` |
   | `skip <k>` | `ledger needs <item> --clear`; the item comes back only on new activity |

9. The rule texts that forbid this change: "never rerun CI" becomes "rerun CI only through `ci rerun`", and the `Never` list keeps `gh pr merge` except the card of `merge <k>`.

### Part 202b: fixing

1. **What may be fixed** (P1, P3, P5, P13). A PR with verdict `FIX`, or a bump with `BREAKS`; an issue with an agreed `CONFIRMED` and `CAUSE PROVEN` that needs no decision and touches no SDK fact or safety rule (the verifier says so on a line `small fix: yes|no` in `verification.md`). Not: a cross-repository PR; an author who is not trusted; a branch `agents/claude-*`; a PR whose base is not `main`; a PR that waldo approved on its head. Everything else keeps today's draft or stub.
2. **PR checkouts** (P1). `wt add pr-<n>` works for a PR that rule 1 allows, else exit 9 (trust) or 13. It fetches `refs/pull/<n>/head`, requires that the fetched commit is `head` (else 13), and refuses with 12, before any checkout, a tree with a mode `120000` or `160000` entry. The rest is `wtAdd` as it is, except that the cache folder is `.dozer-watch/cache-pr`. `wt test`, `wt typecheck`, `wt reset` and `wt rm` then accept `pr-<n>`. A checkout that was not made by `wt add` still ends with exit 5 or "no checkout".
3. **`fix start <item> --run <doneAt>`** (P9, P10). Checks rule 1, then the counters:
   - at most 2 starts per run (`fixRuns` in the state, kept like `stubRuns`), else exit 10;
   - at most 3 attempts per item, else exit 11. The ledger key `fix` is `{ attempts, startHead, pushedHead }`. For a PR with `fixFor` (rule 8) the counter is the issue's.
   - For a PR: when `head` is neither `startHead` nor `pushedHead`, the author pushed and `attempts` starts at 0 again.

   It counts the attempt before any work, removes an older checkout of the item, runs `wt add`, and prints `{"attempt":<1..3>,"of":3,"dir":"<checkout>"}`. `fix reset <item>` sets `attempts` to 0.
4. **`fix diff <item>`** prints the patch and, on stderr, `sha256 <hex>`. It runs `git add -A -- . ':(exclude)scripts/github-watch.mjs'` in the sandbox with `gitWrite`, then `git diff --cached --binary --no-ext-diff --no-textconv refs/watch/head` with `gitW`. The patch is refused with exit 12 and the reason when:
   - it is empty;
   - a path is outside `src/**`, `tests/**`, `docs/user/**` and `CHANGELOG.md`, or matches `tests/watch-*` or `tests/argvSecrets.test.ts` (P13);
   - an entry is not a plain file of mode `100644`, or a mode changes;
   - more than 5 files or more than 150 added plus deleted lines under `src/` (P6; tests, guide and changelog do not count; a binary file under `src/` is refused);
   - no file under `tests/` changes.
5. **The attempt**, in the item session, in this order (new file `.claude/skills/github-watch/fix-flow.md`):
   1. `fix start`. Exit 10: the item waits for the next run, verdict `FIXING`. Exit 11: `needs` `question` with what was tried.
   2. One subagent, `general-purpose`, model `sonnet`, with the coder prompt: the findings to solve, the checkout folder, the allowed paths and limits, a failing test first, then the smallest fix, then `wt test <item> -- <files>` and `wt typecheck <item>` green. It gets text of waldo, collaborators and our own evidence only; comments of anyone else are left out and named in the report (P14).
   3. `fix diff <item>`, saved by the session as `items/<item>/patch.md`.
   4. One subagent, `general-purpose`, model `opus`, with the reviewer prompt: the patch, the evidence, `CLAUDE.md` and `DECISIONS.md`. It never sees the coder's reasoning. It checks cause versus symptom, scope, safety rules, decisions, that the test fails without the fix (it runs `wt test` with the source change reverted by hand and puts it back), and that no decision of waldo is needed. Verdict `LAND`, `FIX` or `BLOCK` with the `sha256` it judged.
   5. `LAND`: `fix push`. `FIX`: verdict `FIXING`, the findings in `items/<item>/fix-findings.md` for the next attempt, in the next run. `BLOCK`: `needs` `question`; no further attempt.
   6. `wt rm <item>`.

   The full suite is not run here: a few tests cannot pass in the sandbox (decision 2037), and CI runs everything.
6. **`fix push <item> --sha256 <hex>`** (P2, P12). It builds the patch again as in rule 4 and refuses with 12 when the hash differs. It reads `items/<item>/fix.md`: exactly the four lines `title: `, `problem: `, `change: `, `test: `, each 1 to 200 characters, without `@`; else exit 1. For a PR it reads `head` again and refuses with 13 when it is not `startHead`. Then, with `SAFE_GIT`, in a detached worktree `.dozer-watch/wt/push-<item>` of `startHead` (for an issue: the commit of its checkout): `git apply --index --binary`, one commit, `git push origin HEAD:refs/heads/<branch>` without force, and the worktree is removed, also after a failure. No code runs in that worktree. Commit message:

   ```
   <title>

   Problem: <problem>
   Change: <change>
   Test: <test>

   Fix from the GitHub watch.

   Co-Authored-By: Claude <noreply@anthropic.com>
   ```
7. **After a push to a PR** it posts this comment (P12) and prints `{"pushed":"<sha>","pr":"<url>"}`:

   ```
   **Dozer triage** (automatic, not yet reviewed by waldo)

   I pushed a fix to this branch: <commit url>

   - Problem: <problem>
   - Change: <change>
   - Test: <test>

   Pull before you continue. If you disagree, revert the commit or say so here; I will not push it again.

   <!-- dozer-watch -->
   ```

   The ledger gets `fix.pushedHead`, verdict `WAIT CI` and `seenUpdatedAt` (the PR's `updatedAt` read after the comment). A failed comment does not undo the push: the output has `"comment":"failed"`. When the author's reply or a revert of `pushedHead` follows, the analyst's verdict may not start another fix of the same problem: `needs` `question`.
8. **After a fix for an issue** (P3) the branch is `fix/watch-issue-<n>` (it exists on origin: exit 7) and the helper opens a PR to `main`, title `<title>`, body: `Fixes #<n>`, the Problem, Change and Test lines, `Opened by the GitHub watch, reviewed by an independent Opus agent; waldo decides.`, and `🤖 Generated with [Claude Code](https://claude.com/claude-code)`. Ledger: the issue gets `fixPr`; `pr-<m>` gets `fixFor: "issue-<n>"`, verdict `WAIT CI` and `seenUpdatedAt`.
9. **Scan.** An own PR whose ledger entry has `fixFor` is not skipped in `selectItems` and `selectRechecks`. An item with verdict `FIXING` comes back in the next scan, reason `fix again`. Items with reason `fix again` or `checks finished` are fixed first, then oldest first; two fixes of a run go one after the other (P10).
10. **The end.** CI is never waited for: `WAIT CI` brings the item back when its checks are done, and it is judged again as a whole. `LAND` on a collaborator PR is `approve`; `LAND` on a watch PR is `merge` (P7). A red check that the fix caused is `FIX`, the next attempt.
11. **Permissions.** `.claude/settings.json` adds only these `Edit` rules: `/.dozer-watch/wt/pr-*/src/**/*.ts`, `.tsx` and `.css`; `/.dozer-watch/wt/issue-*/src/**/*.css`; for both `pr-*` and `issue-*`: `tests/**/*.ts`, `docs/user/*.md`, `CHANGELOG.md`. No `Bash` rule is added.
12. **Texts.** `CLAUDE.md` (the GitHub watch line), `SKILL.md`, `pr-flow.md` and the header of the helper stop saying that PR code is never fetched or run; they say: only of a trusted author's PR in this repo, only in the sandbox, only through `wt` and `fix`. A fork's code is never fetched or run.

13. **`approve check pr-<n>`** (P19, P21). Prints `{"head":"<sha>"}` when the PR is open, its base is `main`, it is not cross-repository, the ledger verdict is exactly `LAND`, and `judgedHead` equals `headRefOid`; else exit 13 with the reason of `approveRefusal`. It writes nothing. The pure part is `approveRefusal(pr, entry)` in `scripts/lib/githubWatch.mjs`, checked in this order, with these literal reasons:
    - `the PR is not open (<state>)`
    - `the base is <baseRefName>, not main`
    - `the PR comes from another repository`
    - `the verdict is <verdict or none>, not LAND`
    - `pushed after the verdict: judged <judgedHead or no commit>, head <headRefOid>`
14. **Every approval card** (P19, P20, P21, P24), in `posting.md`. `approve <k>`, and `post <k>` of an item whose drafts hold an approval, first run `approve check pr-<n>`:
    - Exit 0: the card is `gh api repos/{owner}/{repo}/pulls/<n>/reviews -X POST -f event=APPROVE -f commit_id=<head> -F body=@.dozer-watch/items/pr-<n>/draft-<j>.md`, with `<head>` from the check. A push between the check and the card leaves the approval on the older commit, where it does not count. Then, for `approve <k>`, `merge auto` as before. The row "PR approve (LAND)" of the command table has the same command. `gh pr review <n> --approve` appears nowhere in the skill files any more.
    - Exit 13 whose reason starts with `pushed after the verdict`: post nothing of that item, no draft at all (P24); run `ledger needs pr-<n> --kind question --text "Pushed after the verdict (judged <first 7 characters of judgedHead>, head now <first 7 characters of head>). Nothing approved; the next run judges it again."` and say that line to waldo. The push is new activity, so the next scan judges the new head (P20); this run starts no new item session.
    - Any other exit 13: post nothing of that item, tell waldo the reason, leave the need as it is.
15. **Three repairs from the 202a review** (P23), in `SKILL.md`:
    - a. Step 2.5: the bracket after `WAIT CI` reads, literally: (a check of `CI` or `CI x64` is still pending or running, or `ci release` just started its runs, or the head moved while judging).
    - b. Step 2.1: before `start_session`, when `.dozer-watch/items/<name>/verdict.md` exists, the run renames it to `verdict-<doneAt>.md` (`<doneAt>` of the scan, with `:` replaced by `-`; an existing file of that name is never overwritten: add `-2`, `-3`). Nothing is deleted. A session that ends without a new `verdict.md` is then STUCK, never an old verdict.
    - c. Step 4: an item recorded `WAIT CI` because its `verdict.md` starts with `WAIT CI | released` or `WAIT CI | head moved while judging` found no flakes; the `flakes:` lines in its folder are from an earlier run and are not counted.

## Interfaces

```
node scripts/github-watch.mjs ci release pr-<n>
node scripts/github-watch.mjs ci rerun pr-<n> --workflow <ci.yml|ci-x64.yml>
node scripts/github-watch.mjs merge auto
node scripts/github-watch.mjs merge check pr-<n>
node scripts/github-watch.mjs approve check pr-<n>      # 202b, rule 13
node scripts/github-watch.mjs needs-you [--item <k>]
node scripts/github-watch.mjs ledger needs <name> --kind <approve|merge|post|spec|question> --text <text> | --clear
node scripts/github-watch.mjs fix start <pr-<n>|issue-<n>> --run <doneAt>
node scripts/github-watch.mjs fix diff <pr-<n>|issue-<n>>
node scripts/github-watch.mjs fix push <pr-<n>|issue-<n>> --sha256 <hex>
node scripts/github-watch.mjs fix reset <pr-<n>|issue-<n>>
```

```ts
// scripts/lib/githubWatch.d.mts, 202a
export const BUMP_FILES: string[]
export type NeedKind = 'approve' | 'merge' | 'question' | 'post' | 'spec'
export interface Need { kind: NeedKind; text: string; since: string }
export function isTrusted(permission: string): boolean
export function releaseRefusal(pr: { state: string; author: string; isCrossRepository: boolean; headRefName: string; files: string[] }): string | null
export function rerunRefusal(input: { conclusion: string; failed: FailedTest[]; files: string[]; reruns: string[]; key: string }): string | null
export function autoMergeReady(pr: { author: string; baseRefName: string; isDraft: boolean; isCrossRepository: boolean; reviewDecision: string; autoMergeRequest: unknown; headRefOid: string; statusCheckRollup: GhCheck[] }, reviews: { login: string; state: string; commit_id: string; submitted_at: string }[], self: string, trusted: boolean): boolean
export function setNeed(state: WatchState, name: string, need: { kind: NeedKind; text: string } | null, now: string): WatchState
export function needsList(rows: { name: string; need: Need; unread?: boolean }[], now: string): { text: string; list: string[] }
// 202b
export const FIX_ATTEMPTS: 3
export const FIX_RUN_CAP: 2
export interface FixState { attempts: number; startHead: string; pushedHead?: string }
export function nextAttempt(fix: FixState | undefined, head: string): FixState | null
export function patchRefusal(entries: { path: string; oldMode: string; newMode: string; added: number | null; deleted: number | null }[]): string | null
export function parseFixNote(text: string): { title: string; problem: string; change: string; test: string }
export function approveRefusal(pr: { state: string; baseRefName: string; isCrossRepository: boolean; headRefOid: string }, entry: { verdict?: string; judgedHead?: string }): string | null
```

`LedgerEntry` gains `needs`, `reruns`, `judgedHead` (202a), `fix`, `fixFor` (202b); `WatchState` gains `list` (202a) and `fixRuns` (202b). `parseState` drops malformed values of each, as it does for `stubRuns`; a state file from before this slice stays valid.

## Decisions

Amends 2013, 2015, 2016, 2023, 2033, 2110, 2112 and 2114. Kept: 119 (a spec is waldo's), 980 (the tripwire), 2035 (an approval is always a card), 2038 (`--admin` landing).

- **P1** Code of a collaborator's or the bump bot's PR may be fetched and run, only in the macOS sandbox; never a fork's. waldo, 2026-12-21.
- **P2** A fix goes as a commit on the PR's own branch, never with force, only when the branch did not change meanwhile. waldo, 2026-12-21.
- **P3** A small proven bug of an issue by waldo or a collaborator gets a fix PR; everything else stays a stub. waldo, 2026-12-21.
- **P4** Without a card: release the bot's CI, rerun a failed run once, push a fix, open a fix PR and post its comment. Reviews, answers, labels and closing stay cards. waldo, 2026-12-21.
- **P5** A Claude bump is never fixed by the watch; it stays a stub. waldo, 2026-12-21.
- **P6** Small is at most 5 files and 150 changed lines under `src/`, enforced by the helper. waldo, 2026-12-21.
- **P7** The watch's own fix PR lands with "merge k" in the run: one card, `--admin`, only with green `ci-mac` and a LAND. waldo, 2026-12-21.
- **P8** Auto-merge goes on after every approval of waldo, given in the run or on GitHub, without another card. waldo, 2026-12-21.
- **P9** 3 attempts per PR or issue, over all runs; new commits of the author start the count again; then it goes to waldo. waldo, 2026-12-21.
- **P10** At most 2 fixes per run, one after the other, one attempt per item per run; CI is not waited for. waldo, 2026-12-21.
- **P11** The report starts with everything that waits for waldo, old items too; a run without news stays silent. waldo, 2026-12-21.
- **P12** The comment after a push is short and says it is automatic. waldo, 2026-12-21.
- **P13** The watch pushes only in `src`, `tests`, `docs/user` and `CHANGELOG.md`; other changes stay a proposed review. waldo, 2026-12-21.
- **P14** Comments of outsiders do not stop a fix, never reach the coder, and are reported. waldo, 2026-12-21.
- **P15** Two parts: CI, auto-merge and the list first, then fixing. waldo, 2026-12-21.
- **P16** The CI release was tried on #142 before this spec. waldo, 2026-12-21.
- **P17** An approved PR is never fixed: waldo's approval overrules the watch's `FIX` (as on #146). waldo, 2026-12-21.
- **P18** The replies are `approve`, `merge`, `post`, `retry` and `skip` with a number. waldo, 2026-12-21.
- **P19** `approve <k>` first checks with the helper that the PR's head is still the judged commit, and the approval card is bound to that commit through the REST call. waldo, 2026-12-21.
- **P20** A push after the verdict: nothing is approved, the need becomes a `question`, and the next scheduled run judges the new head. waldo, 2026-12-21.
- **P21** The check holds for every approval card, also one that `post <k>` posts. waldo, 2026-12-21.
- **P22** The text of that need: `Pushed after the verdict (judged <7>, head now <7>). Nothing approved; the next run judges it again.` waldo, 2026-12-21.
- **P23** The three points of the last 202a review go into 202b: the `WAIT CI` wording, an old `verdict.md` renamed to `verdict-<doneAt>.md` (never deleted), and no old flakes on a released or head-moved `WAIT CI`. waldo, 2026-12-21.
- **P24** When the head moved, `post <k>` posts no draft of that item at all. waldo, 2026-12-21.

## Tests (Red first)

The CLI tests use a temp git repo with a bare temp origin and a fake `gh` that logs its calls, as `tests/githubWatchStub.test.ts` does, and are skipped on Windows. "No write" means: the call log holds no `-X POST`, `rerun`, `merge`, `comment` or `create`, and origin's refs are unchanged.

`tests/githubWatchActions.test.ts` (202a):
1. `releaseRefusal`: a bot PR with the four pin files gives null; a fifth file, another author, a cross-repository PR and a branch `x/agents` each give a reason.
2. `ci release pr-5` with runs `action_required`, `success`, `action_required` posts `/approve` for exactly the two and prints their ids.
3. `ci release pr-5` with an extra changed file `src/main/index.ts`: exit 13, no write.
4. `ci rerun pr-5 --workflow ci-x64.yml`, failed test outside the diff: one `run rerun <id> --failed`; the same command again: exit 13 `already rerun`; with a new head: allowed again.
5. `ci rerun` with the failing file in the diff: 13; `--workflow ci-windows.yml`: 1; an author with permission `read`: 9; each no write.
6. `autoMergeReady`: true for the base case; false for each of draft, base `spec-1`, cross-repository, not trusted, own PR, `ci-mac` `FAILURE`, auto-merge already on, an approval of another commit, an approval by someone else, a later `CHANGES_REQUESTED` by waldo.
7. `merge auto` with two ready PRs whose first merge fails: the second is enabled, the first is in `failed`, exit 0; every merge call has `--match-head-commit` and none has `--admin` or `--delete-branch`.
8. `merge check`: 13 for a `judgedHead` other than `head`, for verdict `FIX` and for a pending `ci-mac`; else prints `head`.
9. `needsList`: the order of rule 4, the ages `1 day` and `2 days`, the exact text of the example, and `## Needs you (0)`.
10. `ledger needs` keeps `since` for the same kind and renews it for another; `--text` of 201 characters: exit 1.
11. `needs-you` drops a merged PR, keeps an unreadable one with ` (could not be read)`; `--item 1` prints its name, `--item 9` exits 13.
12. `parseState` of a state file without the new keys gives them empty, and drops malformed ones.

`tests/githubWatchFix.test.ts` (202b):
13. `nextAttempt`: undefined gives 1; the same head gives 2 and 3, then null; an unknown head gives 1; `pushedHead` as head counts on.
14. `patchRefusal`: null for one `src` and one `tests` file; a reason for each of 6 `src` files, 151 `src` lines, `.github/x.yml`, `scripts/x.mjs`, `package.json`, `docs/slices/1.md`, `DECISIONS.md`, `tests/argvSecrets.test.ts`, `tests/watch-a.test.ts`, mode `120000`, mode `100755`, a binary under `src/`, no test, empty; 400 lines in `tests/` are fine.
15. `parseFixNote`: accepts the four lines; throws on a missing line, a fifth line, 201 characters and an `@`.
16. `fix start pr-5` for an author with `read`: 9; for a fork, `agents/claude-1`, a base other than `main` and an approved PR: 13; the third start in one run: 10; the fourth attempt: 11; each makes no checkout.
17. `wt add pr-5 --no-install` of a trusted PR checks out its head; a tree with a symlink: 12 and no checkout; a head that moved between the read and the fetch: 13.
18. `fix push pr-5` (macOS only) with the right hash: origin's branch has one more commit with the exact message, the comment is the exact text, the ledger has `pushedHead` and `WAIT CI`, and no `push-` worktree is left.
19. `fix push` with another hash: 12; after the author pushed meanwhile: 13 and the author's commit is still the tip; each no write.
20. `fix push issue-7`: branch `fix/watch-issue-7`, a PR whose body starts with `Fixes #7`, and both ledger entries of rule 8.
21. `selectItems` and `selectRechecks`: an own PR with `fixFor` is an item, one without is skipped; `FIXING` comes back with reason `fix again`.
24. (202b) `approveRefusal`: null for an open PR on `main` from this repo with verdict `LAND` and `judgedHead` equal to the head; each reason of rule 13, literally, for state `MERGED`, base `spec-1`, cross-repository, verdict `READY`, no verdict, no `judgedHead`, and a `judgedHead` other than the head.
25. (202b) `approve check pr-5`: prints `{"head":"<sha>"}` when it matches; exit 13 with `pushed after the verdict` when the head moved; the call log holds no write in either case.

`tests/githubWatch.test.ts` (202b): the test at line 421 now expects exit 9 for `wt add` of an untrusted author's PR and "no checkout" for `wt test`, `wt typecheck` and `wt reset` of a PR that was never added.

`tests/githubWatchSkillCommands.test.ts`:
22. (202a) The reply table has the five replies; `ci rerun` is the only way to rerun; `gh pr merge` appears only in the `Never` list, the `READY` text and the `merge <k>` row; the report starts with `needs-you`.
23. (202b) `fix-flow.md` is in `FILES`; it names `fix start`, `fix diff`, `fix push`, `wt rm` in that order, model `sonnet` for the coder and `opus` for the reviewer, and the sentence about comments of outsiders. `.claude/settings.json` has exactly the new `Edit` rules and no new `Bash` rule.
26. (202b) `posting.md`: `gh pr review` never appears with `--approve`; the `approve <k>` row and the row "PR approve (LAND)" name `approve check` before `-f commit_id=<head>`; the `post <k>` row names `approve check` for an approval draft; the literal need text of rule 14 is there.
27. (202b) `SKILL.md`: step 2.5 has the bracket of rule 15a; step 2.1 renames an old `verdict.md` to `verdict-<doneAt>.md` before `start_session` and the word `rm` is not used for it; step 4 names `WAIT CI | released` and `WAIT CI | head moved while judging` as items without flakes.

**Mutation 202a:** drop the `commit_id === headRefOid` check from `autoMergeReady`: test 6 must fail. **Mutation 202b:** drop the `src/` line limit from `patchRefusal`: test 14 must fail. A second one: drop the `judgedHead` comparison from `approveRefusal`: tests 24 and 25 must fail.

## Smoke

No app launch: no app code changes. On macOS, after `npm test`, `npm run typecheck` and `npm run build`:

- 202a: `node scripts/github-watch.mjs needs-you` in a scratch `DOZER_WATCH_ROOT` prints `## Needs you (0)`.
- 202b: with the temp repo of test 18, `wt add pr-5` (without `--no-install` only when the fixture has a lockfile), a file that tries to read `~/.gitconfig` and to write `/tmp/x` run through `wt test`: both are refused.

Never run `ci release`, `ci rerun`, `merge auto` or `fix push` against the real repository during the slice.

## Manual steps for waldo

- **M1** After 202a landed: start the schedule once by hand and check that the list shows what you expect.
- **M2** After 202b landed: look at the first fix the watch pushes, before you approve it.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: see the frontmatter; 202b starts after 202a landed, so both may own the helper. Shared, one edit each: `docs/slices/STATUS.md`, `DECISIONS.md` (at release), `CLAUDE.md` (202b, the GitHub watch line, rule 12).

## Done when

README rules, the `STATUS.md` rows, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
