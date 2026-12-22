---
slice: 208
title: GitHub watch: conflicts, carried approvals, fewer disputes
parts: 208a, 208b
depends: 202
owns.208a: scripts/github-watch.mjs, scripts/lib/githubWatch.mjs, scripts/lib/githubWatch.d.mts, .claude/skills/github-watch/SKILL.md, .claude/skills/github-watch/pr-flow.md, .claude/skills/github-watch/fix-flow.md, .claude/skills/github-watch/posting.md, tests/githubWatchStub.test.ts, tests/githubWatchActions.test.ts, tests/githubWatchSkillCommands.test.ts
owns.208b: scripts/github-watch.mjs, scripts/lib/githubWatch.mjs, scripts/lib/githubWatch.d.mts, .claude/skills/github-watch/SKILL.md, .claude/skills/github-watch/posting.md, tests/githubWatchConflicts.test.ts, tests/githubWatchSkillCommands.test.ts
edits.208b: CLAUDE.md
---

# Slice 208: GitHub watch: conflicts, carried approvals, fewer disputes

`queued`, released by waldo 2026-12-22. Depends on: 202 (done). Decisions: 2248-2271 (slice 202) and 2320-2333 (P1-P14 below, P<n> = decision 2319+n). Owns: see the frontmatter. 208a then 208b, never in parallel (same files).

## Goal

The GitHub watch handles more of a pull request's life by itself (waldo, 2026-12-22: "You need to be much more autonomous to solve and handle these github PRs").
Afterwards: a trusted PR that conflicts with main gets main merged in by the watch, in files with a fixed rule; a verdict and an approval of waldo carry over that merge, so
auto-merge goes on without a new card; such a PR lands by squash; a PR verdict is no longer `DISPUTED` over a V1 or V2 label when analyst and verifier give the same verdict on the
same head; and a flaky test that a queued spec already owns gets no duplicate stub.

Out of scope, by name: rebasing or any force push (P1), resolving a conflict in any file outside P3's list (it becomes a question), changing a bump's own lines, waiting for CI,
the agreement rule for issues (unchanged), the fix flow's limits (decisions 2253, 2256, 2257, 2260 unchanged), app code under `src/`.

## Verified against the code (2026-12-22, origin/main e0af916)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `merge auto` turns auto-merge on with `--rebase` only | `scripts/github-watch.mjs:863` | 208a: the method follows `rebaseable` (P2) |
| `merge check` prints `{"head"}`; the card in posting.md is `gh pr merge <n> --rebase --admin --match-head-commit <head>` | `scripts/github-watch.mjs:873-887`; `.claude/skills/github-watch/posting.md:16` | 208a: it prints `method` too and the card uses it |
| After a merge of main into the branch, GitHub reports `mergeable: true, rebaseable: false` (PR #139 at 5422c9e, PR #142 at 8b42910) and a rebase auto-merge cannot land | `gh api repos/waldo1001/waldo.Dozer/pulls/139 --jq '{mergeable,rebaseable}'`, the same for 142 | P1, P2 |
| `rebaseable` is a REST field only; `gh pr view --json` has no such field | `gh pr view --help` JSON fields list | The helper reads it with `gh api repos/{owner}/{repo}/pulls/<n> --jq .rebaseable` (the helper already calls `gh api`, line 855) |
| The repo allows rebase, squash and merge commits | `gh repo view --json rebaseMergeAllowed,squashMergeAllowed,mergeCommitAllowed` (all true) | Squash is available |
| `approveRefusal` refuses when `judgedHead` is not the head; `autoMergeReady` needs waldo's newest review to approve exactly the head | `scripts/lib/githubWatch.mjs:799-806`, `:586-598` | After a merge of main both refuse: P4 and P5 carry them over |
| The reviews the watch posts are waldo's own (`self` is `gh api user`) | `scripts/github-watch.mjs:938-940` (`waldoLogin`), `:843` | A carried approval is posted as waldo, bound to the new head |
| `fix push` pushes with a plain `git push origin HEAD:refs/heads/<branch>` from a detached worktree made with `SAFE_GIT`; a branch that moved is refused before | `scripts/github-watch.mjs:1098-1160`, `SAFE_GIT` at `:114`, `OWN_CONFIG_ONLY` at `:116` | The conflict merge uses the same pattern; a moved branch makes the push non-fast-forward, which git refuses |
| The allow rule `Bash(node scripts/github-watch.mjs *)` covers every helper command; a raw `git push` by the session was blocked by auto mode today | `.claude/settings.json:4`; this session, 2026-12-22 | Every push of this slice is a helper command; no new permission rule |
| `fixPrRefusal` refuses `agents/claude-*` for a fix | `scripts/lib/githubWatch.mjs:813-829` (decision 2252) | Not used by the conflict merge (P10) |
| Agreement today: "Same V1 and V2 (and, for a PR, the same verdict and the same head) gives the final verdict; any difference is DISPUTED" | `.claude/skills/github-watch/SKILL.md:141`, `:62-67`; `fix-flow.md:22-23` | 208a: P6 |
| PR #139 was `DISPUTED` with `analyst: TRACED, VERIFIED, LAND | verifier: PROVEN, VERIFIED, LAND`, same head 566f0660 | `.dozer-watch/items/pr-139/verdict.md` of the 2026-12-22 09:00 run | The case P6 fixes |
| `stub open` checks only an existing ledger `slice`, the cap and the branch before it reserves a number | `scripts/github-watch.mjs:659-700` | 208a: a coverage check before the reserve (P12) |
| A flake key is a hash of `<file> > <name>`; the stub's first line holds the file but may be shortened to 80 characters | `scripts/lib/githubWatch.mjs:365-367`; `.claude/skills/github-watch/pr-flow.md:39-42` | The flake stub gets a line `Test file: <path>` (208a) |
| Stub 205 (PR #154, closed) was for `tests/githubWatchFix.test.ts`, which slice 204 owns (`owns.204`), released and `todo` | `docs/slices/204-ci-test-fixes.md:1-8`; `docs/slices/STATUS.md` row 204 | The case P12 fixes |
| `loadRepo(slicesDir, claims)`, `effectiveRow(repo, partId)` and `globsOverlap(a, b)` exist | `scripts/lib/sliceQueue.mjs:164, 218, 370` | The coverage check reuses them |
| The ledger keys are a fixed list | `scripts/lib/githubWatch.mjs:167` (`LEDGER_KEYS`), `parseEntry` `:110-124` | 208b adds `mainMerge` |
| The state holds per-run counters `stubRuns`, `fixRuns` | `scripts/lib/githubWatch.mjs:80-90` | 208b adds `mergeRuns` the same way |
| Exit codes in use: 1, 2, 4, 5, 6, 7, 9, 10, 11, 12, 13 | `grep -on "fail([^)]*, [0-9]\+)" scripts/github-watch.mjs`; fix-flow.md | 14 is new (P12) |
| Today's conflicts: #139 in `DECISIONS.md` (both sides appended rows after 2278); #142 in `package-lock.json` (main removed the line `@openai/codex-darwin-x64` from the root `dependencies`, the PR changed it) | the merges 5422c9e and 8b42910, `git show f6c8d06 -- package-lock.json` | The two rules of P3 |
| `contained(co, name, cmd, args, { network })` runs a command in the sandbox of a checkout, with network only for an install | `scripts/github-watch.mjs:409-458` | The lock regeneration runs through it |

## Behaviour

### 208a

1. **Agreement for a pull request (P6).** In `SKILL.md` (the item session's step 3 and the run's step 2.3) and `fix-flow.md` step 1: for a PR, analyst and verifier agree when they name
   the same verdict word (`LAND`, `FIX`, `BLOCK`, `SUPERSEDED`, `READY`, `WAIT x64`, `WAIT CI`, `BREAKS <...>`) and the same `head:` commit. A V1 or V2 difference is then not a
   dispute: `verdict.md` is `<verdict> | analyst: <V1, V2, verdict> | verifier: <V1, V2, verdict>` as today, and the report's line reads
   `Analyst vs verifier: agree (verdict); V1 differs: <analyst> vs <verifier>` (or `V2 differs`, or both). For an issue the rule stays: same V1 and V2.
2. **The merge method (P2).** New pure function `mergeMethod(rebaseable)` in `scripts/lib/githubWatch.mjs`: `true` gives `'rebase'`, `false` gives `'squash'`, anything else (`null`
   while GitHub computes it) gives `null`. The helper reads `rebaseable` with `gh api repos/{owner}/{repo}/pulls/<n> --jq .rebaseable`; when that gives `null` it waits 5 s and reads once more.
   - `merge auto`: uses `--<method>`; a `null` method skips the PR and adds `{ pr, why: 'rebaseable unknown' }` to `failed`.
   - `merge check pr-<n>`: prints `{"head":"<sha>","method":"rebase"|"squash"}`; a `null` method exits 13 with `GitHub has not computed whether pr-<n> can be rebased; try again`.
   - posting.md's `merge <k>` card becomes `gh pr merge <n> --<method> --admin --match-head-commit <head>`.
3. **No duplicate flake stub (P12).**
   - pr-flow.md: a flake `stub.md` gets, as its second line, `Test file: <file>` (the full path, for example `Test file: tests/githubWatchFix.test.ts`).
   - `stub open flake-<key>`, after step 1 (already opened) and before step 2 (the cap): it reads the line `^Test file: (tests/[^\s]+\.test\.tsx?)$` (missing: exit 1, `a flake stub needs a line "Test file: tests/<file>"`).
     It runs `git fetch --quiet origin main`, extracts `docs/slices` of `origin/main` into a temp folder (`git archive origin/main docs/slices`), and loads it with `loadRepo`. A part covers the file
     when one of its `owns` globs matches the file (`globsOverlap([glob], [file])`) and its `effectiveRow` state is not `done`. The first such part by `comparePartIds` order wins.
   - Covered: nothing is reserved, no branch, no ledger change; stdout `{"covered":"<part id>","state":"<state>"}`, stderr `github-watch: <file> is owned by slice <part id> (<state>): no stub`, exit 14.
   - SKILL.md step 4: exit 14 is not `STUCK`; the report names it under `## Done without you` as `- flake-<key>: covered by slice <id> (<state>), no stub`, and no need is set. If that slice lands and the test still fails on main, a later run opens a stub as usual (the part is `done` then).

### 208b

4. **Finding conflicts (P7, P8).** New command `node scripts/github-watch.mjs conflicts --run <doneAt>`. It lists open PRs with
   `gh pr list --state open --limit 200 --json number,author,baseRefName,isDraft,isCrossRepository,headRefName,headRefOid,mergeStateStatus` and takes, oldest number first, every PR with
   `mergeStateStatus` `DIRTY`, base `main`, not a draft, not cross-repository, a trusted author (`trustedAuthor`, the bump bot counts) and a branch matching `BRANCH_RE`. Any verdict or none;
   Claude bumps (`agents/claude-*`) included (P10).
   - A PR whose ledger `mainMerge.to` equals its head and that is still `DIRTY` is skipped with `why: 'still conflicting after the watch merged main'` (no loop).
5. **The cap (P9).** `CONFLICT_RUN_CAP = 5` merges pushed per run, counted in a new state key `mergeRuns` (run time to count, the newest 20 kept, as `fixRuns`). Over the cap: the PR goes to `waiting`.
6. **The merge, per PR** (function `conflictMerge(pr, doneAt)`), only git with `SAFE_GIT` and `OWN_CONFIG_ONLY`, never a hook:
   1. `git fetch --quiet origin main +refs/pull/<n>/head:refs/dozer-watch/conflict-pr-<n>`; the fetched commit must equal `headRefOid`, else `why: 'the head moved while the watch read it'`. The ref is deleted after.
   2. A detached worktree `.dozer-watch/wt/conflict-pr-<n>` at that commit; `git merge --no-ff --no-commit origin/main`.
   3. The conflicting files: `git diff --name-only --diff-filter=U`. Any file not in `CONFLICT_RULE_FILES` (`DECISIONS.md`, `docs/slices/STATUS.md`, `docs/slices/README.md`, `package-lock.json`):
      abort, `refused` with the list (P3, P11).
   4. **Table files** (P3): new pure function `resolveTableConflict(path, text)` takes the file with git's conflict markers and returns the resolved text, or throws. Every conflict hunk must consist
      only of whole table rows on both sides (lines starting with `| `). The rows of both sides are joined and sorted by their key: for `DECISIONS.md` the decision number (`^\| ([0-9]+) \|`),
      for `STATUS.md` the part id (`^\| ([0-9]{2,3}[a-z]?) `, ordered by `comparePartIds`), for `README.md` the slice number in `[NNN ` of the second cell. The same key on both sides with
      different text, or a line that is not a row: throw `<path>: a conflict the rule does not resolve` (the PR is refused).
   5. **`package-lock.json`** (P3): take main's version (`git checkout --theirs -- package-lock.json`), then, when `package.json` has no conflict, regenerate the lock in the sandbox:
      `contained(co, 'conflict-pr-<n>', 'npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { network: true })`. A non-zero exit: refused, `why: 'npm could not regenerate package-lock.json'`.
   6. Commit with `--no-verify`, message `Merge main into <branch> (GitHub watch)` and a blank line and `Resolved: <files, comma separated>.`; then
      `git push --quiet origin HEAD:refs/heads/<branch>`, never with force. A refused push: `why: 'the branch moved; the next run tries again'`, not counted against the cap.
   7. The worktree and its scratch are removed afterwards in every case (as `cleanupPush`).
7. **Carry-over (P4, P5).** After a pushed merge from `from` (the old head) to `to`:
   - Condition: the set of files `git diff --name-only origin/main to` is a subset of the files `git diff --name-only $(git merge-base from <main before the merge>) from`. If not, nothing carries.
   - Verdict: when the ledger `judgedHead` equals `from`, it becomes `to` (verdict unchanged).
   - Approval: when waldo's newest review approved exactly `from` (`approvedOnHead`), the helper posts, without a card, `gh api repos/{owner}/{repo}/pulls/<n>/reviews -X POST -f event=APPROVE -f commit_id=<to> -F body=@<file>`
     with the body `**Dozer triage** (automatic, by the GitHub watch)` + blank line + `Approved again on <to 7>: the approved <from 7> plus a merge of main (<files>). The diff against main still touches only this PR's files.` + blank line + `<!-- dozer-watch -->`.
   - The ledger entry gets `mainMerge: { from, to }` (a new `LEDGER_KEYS` entry, kept by `parseEntry` only with two 40-hex shas) and `seenUpdatedAt` of the PR after the push, so the next scan does not judge it again for the merge alone.
8. **Output.** stdout one JSON line: `{"merged":[{"pr":<n>,"from":"<sha>","to":"<sha>","files":[...],"verdict":"carried"|"none","approval":"carried"|"none"}],"refused":[{"pr":<n>,"files":[...],"why":"..."}],"waiting":[<n>...]}`, exit 0.
   Exit 5 when a watch folder is not what the helper made (as `wt`).
9. **The run (SKILL.md, Turn 1 step 1).** After `merge auto` today, the order becomes: `conflicts --run <doneAt>`, then `merge auto` (so a carried approval gets auto-merge in the same run).
   - Each `refused` PR gets a `question` need with the text `Conflicts with main in <files>: not a file the watch resolves. Resolve it, or ask <author>.` (at most 3 paths, then `+<k> more`; the 200-character limit holds).
   - Each `merged` PR goes under `## Done without you` as `- main merged into pr-<n> (<files>): <pr url>; verdict <carried|none>, approval <carried|none>`.
   - A run whose only news is a conflict merge is news (`report_run` news true).
   - A `refused` PR's question need is cleared by the run when a later `conflicts` no longer lists it as `DIRTY`.
10. **CLAUDE.md** (one line, in the GitHub watch paragraph): `It merges main into a conflicting trusted PR by itself, only in DECISIONS.md, the two slice tables and package-lock.json (slice 208), never with force.`

## Interfaces

```ts
// scripts/lib/githubWatch.d.mts (add)
export function mergeMethod(rebaseable: unknown): 'rebase' | 'squash' | null
export const CONFLICT_RUN_CAP: 5
export const CONFLICT_RULE_FILES: readonly ['DECISIONS.md', 'docs/slices/STATUS.md', 'docs/slices/README.md', 'package-lock.json']
export function resolveTableConflict(path: 'DECISIONS.md' | 'docs/slices/STATUS.md' | 'docs/slices/README.md', text: string): string
export function conflictCandidates(rows: PrListRow[], state: WatchState, trusted: (login: string) => boolean): { candidates: number[]; skipped: { pr: number; why: string }[] }
export function carryOver(entry: LedgerEntry, from: string, to: string, filesOk: boolean): LedgerEntry
export function countMergeRun(state: WatchState, doneAt: string): WatchState
export function mergeRunsLeft(state: WatchState, doneAt: string): number
```

```
node scripts/github-watch.mjs merge check pr-<n>          -> {"head":"<sha>","method":"rebase"|"squash"}   (208a)
node scripts/github-watch.mjs stub open flake-<key> ...    -> exit 14 {"covered":"<part>","state":"<state>"} (208a)
node scripts/github-watch.mjs conflicts --run <doneAt>     -> {"merged":[...],"refused":[...],"waiting":[...]} (208b)
```

## Decisions

Follows 2248-2271 (slice 202). Amends 2251 (an approval without a card, only the carry-over of P4), 2252 (a Claude bump gets a conflict merge, not a fix) and 2260 (the four files of P3, only for a conflict merge).

- P1 Conflicts: the watch merges main into the branch (plain push, no force) and lands such a PR by squash (waldo: "Merge, land by squash").
- P2 Squash only when needed: `--rebase` stays the default; a PR with `rebaseable: false` lands with `--squash` (waldo: "Only when needed").
- P3 Files: only rule-based files: the append-only tables `DECISIONS.md`, `docs/slices/STATUS.md`, `docs/slices/README.md` (both sides, sorted by key) and `package-lock.json` (main's, regenerated with `npm install --package-lock-only` in the sandbox); any other conflicting file is a question (waldo: "Rule-based files").
- P4 Approval carry-over: after its own merge of main, with the PR's files unchanged, the watch posts waldo's approval on the new head without a card (waldo: "Carry over, no card").
- P5 Verdict carry-over: the same condition moves `judgedHead` of a LAND or READY to the new head (waldo: "Carry over").
- P6 Agreement for a PR: the same verdict word on the same head; a V1 or V2 difference is a note, not `DISPUTED`; issues unchanged (waldo: "Same verdict + head").
- P7 Trigger: every run checks all open trusted PRs for `DIRTY`, not only the run's items (waldo: "Every run, all open").
- P8 Which PRs: every trusted PR with base main, any verdict (waldo: "Every trusted PR").
- P9 Cap: 5 conflict merges per run, apart from the 2 fixes of decision 2257 (waldo: "5 per run").
- P10 Claude bumps: get a conflict merge like any trusted PR; 2252 still forbids a fix (waldo: "Yes, merge only").
- P11 Need text: `Conflicts with main in <files>: not a file the watch resolves. Resolve it, or ask <author>.` (waldo: "Use it").
- P12 Duplicate flake stubs: when a part on main that is not `done` owns the flaky test's file, no stub, exit 14, named in the report (waldo: "No stub, name it").
- P13 Parts: 208a (agreement, merge method, duplicate stub) then 208b (conflicts, carry-over) (waldo: "Two parts").
- P14 Guide and changelog: nothing visible to the user (waldo: "Nothing").

## Tests (Red first)

208a:
- `tests/githubWatchActions.test.ts` `mergeMethod`: `true` -> `'rebase'`, `false` -> `'squash'`, `null`, `undefined`, `'x'` -> `null`.
- `tests/githubWatchActions.test.ts` `merge check`: temp repo and fake gh as the file does today, ledger `pr-5 LAND` on the head, ci-mac green, route `.rebaseable` -> `false`; prints `{"head":<head>,"method":"squash"}`; with `true` -> `"rebase"`; with `null` twice -> exit 13 and the message of rule 2.
- `tests/githubWatchActions.test.ts` `merge auto`: an approved PR with `rebaseable: false` -> the fake gh log holds `pr merge 5 --auto --squash --match-head-commit <head>`; with `null` twice -> no merge call, `failed` holds `rebaseable unknown`.
- `tests/githubWatchStub.test.ts` coverage: a bare origin whose main has `docs/slices/301-x.md` with `owns.301: tests/a.test.ts` and a STATUS row `301 ... | todo |`; `items/flake-<key>/stub.md` with `Test file: tests/a.test.ts`; `stub open flake-<key>` -> exit 14, stdout `{"covered":"301","state":"todo"}`, no branch on origin, `slice-queue` registry unchanged, ledger unchanged.
- `tests/githubWatchStub.test.ts`: the same with the row `done` -> the stub opens (exit 0) as today.
- `tests/githubWatchStub.test.ts`: a flake stub without the `Test file:` line -> exit 1 with the message of rule 3.
- `tests/githubWatchSkillCommands.test.ts`: SKILL.md holds `the same verdict word` and `V1 differs`; posting.md's merge card holds `--<method>` and no `--rebase --admin`; pr-flow.md holds `Test file: <file>`.
- Mutation (208a): make `mergeMethod` return `'rebase'` for `false`; the `merge check` test with `rebaseable: false` must fail.

208b, in a new `tests/githubWatchConflicts.test.ts` (temp repo with a bare origin, `refs/pull/<n>/head` set on origin, fake gh with routes, `DOZER_WATCH_*` as the other watch tests; the npm cases `skipIf(!canSandbox)`):
- `resolveTableConflict('DECISIONS.md', ...)`: ours adds 2279-2280, theirs 2293-2294 after 2278 -> rows 2278, 2279, 2280, 2293, 2294 in that order, no markers.
- `resolveTableConflict('docs/slices/STATUS.md', ...)`: rows `199a`, `199b` vs `204`, `206a` -> sorted by `comparePartIds`.
- `resolveTableConflict('docs/slices/README.md', ...)`: `[199 ` vs `[204 ` -> sorted by number.
- `resolveTableConflict`: the same key with different text -> throws `a conflict the rule does not resolve`; a hunk with a prose line -> throws.
- `conflictCandidates`: a draft, a fork, base `spec-199`, an untrusted author, `CLEAN`, and one with `mainMerge.to` equal to its head -> only the plain `DIRTY` trusted PR is a candidate; the last is skipped with `still conflicting after the watch merged main`.
- CLI `conflicts`: a PR branch and main that both append rows to `DECISIONS.md` -> exit 0, `merged` holds the PR, origin's branch head is a merge commit whose first parent is the old head and second is main, `DECISIONS.md` has both rows sorted, `git log -1 --format=%B` is `Merge main into <branch> (GitHub watch)\n\nResolved: DECISIONS.md.`
- CLI `conflicts`: a conflict in `src/a.ts` -> `refused` with `files: ['src/a.ts']`, origin's branch unchanged, no worktree left under `.dozer-watch/wt/`.
- CLI `conflicts` (sandbox): a conflict in `package-lock.json` only, with a fixture `package.json` of no dependencies -> merged, the lock is main's regenerated (valid JSON, `lockfileVersion` 3).
- CLI `conflicts`: ledger `judgedHead` = old head, fake reviews with waldo's `APPROVED` on the old head -> `verdict: 'carried'`, `approval: 'carried'`, ledger `judgedHead` = new head and `mainMerge` set, the fake gh log holds one `api repos/{owner}/{repo}/pulls/5/reviews -X POST -f event=APPROVE -f commit_id=<new head>`.
- CLI `conflicts`: main's side of the merge adds a file the PR's diff never had in its own diff (the resolution would leave it in the PR diff) -> `verdict: 'none'`, `approval: 'none'`, no review call.
- CLI `conflicts`: the branch on origin moves between the fetch and the push -> `refused` with `the branch moved; the next run tries again`, the cap counter unchanged.
- CLI `conflicts`: 6 conflicting PRs -> 5 `merged`, 1 `waiting`; `mergeRuns[<doneAt>]` is 5.
- Mutation (208b): drop the subset check of rule 7 (always `filesOk = true`); the test "main's side adds a file ..." must fail.

## Smoke

No app launch: the slice changes only the watch helper and the skill. The smoke is the helper against the temp repos of the tests above, plus `node scripts/github-watch.mjs merge check pr-1`
and `node scripts/github-watch.mjs conflicts --run 2026-01-01T00:00:00.000Z` run with `DOZER_WATCH_ROOT`, `DOZER_WATCH_GH` (the fake gh of `tests/githubWatchActions.test.ts`) and `DOZER_WATCH_SCRATCH`
set to a scratch folder on the command itself, never against the real repo or the real `gh`. Exit codes and JSON as in Behaviour.

Manual steps for waldo: the first real run after 208b with a conflicting PR: check the merge commit on GitHub and the carried approval before trusting it further.

## User guide and changelog

Nothing visible to the user.

## Files

- 208a owns: `scripts/github-watch.mjs`, `scripts/lib/githubWatch.mjs`, `scripts/lib/githubWatch.d.mts`, `.claude/skills/github-watch/SKILL.md`, `pr-flow.md`, `fix-flow.md`, `posting.md`, `tests/githubWatchStub.test.ts`, `tests/githubWatchActions.test.ts`, `tests/githubWatchSkillCommands.test.ts`.
- 208b owns: the same helper and lib files, `SKILL.md`, `posting.md`, the new `tests/githubWatchConflicts.test.ts`, `tests/githubWatchSkillCommands.test.ts`.
- Shared: one line in `CLAUDE.md` (208b, Behaviour 10); `STATUS.md` rows; `DECISIONS.md` (P1-P14 at release).
- Not touched: `tests/githubWatchFix.test.ts` (slice 204 owns it), `vitest.config.mts`, `.claude/settings.json`, anything under `src/`.

## Done when

README rules, the `STATUS.md` rows 208a and 208b, the review by `dozer-reviewer` per part, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
