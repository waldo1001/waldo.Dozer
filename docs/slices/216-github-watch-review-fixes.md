---
slice: 216
title: GitHub watch: fixes from the 208b review
depends: 208
owns.216: scripts/github-watch.mjs, scripts/lib/githubWatch.mjs, scripts/lib/githubWatch.d.mts, .claude/skills/github-watch/SKILL.md, .claude/skills/github-watch/fix-flow.md, tests/githubWatchConflicts.test.ts, tests/githubWatchFix.test.ts, tests/githubWatchSkillCommands.test.ts
edits.216: CLAUDE.md
---

# Slice 216: GitHub watch: fixes from the 208b review

`queued`, released by waldo 2026-12-23 (PR #185). Depends on: 208 (done). Decisions: 2320-2333 (slice 208), 2248-2271 (slice 202); 2477-2486 (P1-P10 below, P<n> = decision 2476+n). Owns: see the frontmatter. One part.

## Goal

The reviewer of slice 208b (PR #167) found six weak spots in the GitHub watch's conflict merge. This slice closes them. Afterwards the watch merges main into a PR again when main
moves after its first merge. A failed login read no longer stops the run halfway. A merge that fails for a reason other than a file shows up as a question in waldo's list. A PR's own
`.gitattributes` can no longer get a conflict past the file list. A push never recreates a branch that was deleted meanwhile. CLAUDE.md and SKILL.md say the same thing about approvals as decision 2323.

Out of scope, by name: the four rule files and their rules (decision 2322), the cap (2328), the carry-over condition (2323, 2324), the fix flow's limits (2253, 2256, 2257, 2260), the issue path of
`fix push` (a new branch `fix/watch-issue-<n>`; creating it is intended), `stub open`'s push, a retry counter for refusals, the user guide, app code under `src/`.

## Verified against the code (2026-12-23, origin/main ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Finding 1 as reported ("skipped only while main has not moved") is wrong: `conflictCandidates` skips a DIRTY PR while its head is still `mainMerge.to`, however far main has moved since | `scripts/lib/githubWatch.mjs:552-567` (line 559-562) | A PR that conflicts again after main moved is never merged a second time: rule 1 (P1) |
| A DIRTY PR at the watch's own merge commit means main moved since (the pushed merge had no conflict with the main it merged) | `scripts/github-watch.mjs:1405-1443` (the merge refuses any unresolved conflict before it commits) | Recording main's sha in `mainMerge` is enough to tell a new conflict from a stale one |
| `mainMerge` is kept by `parseEntry` only as `{ from, to }`, two 40-hex shas | `scripts/lib/githubWatch.mjs:112, 121-124`; `scripts/lib/githubWatch.d.mts:31` | Rule 1 adds an optional `main` |
| `carryOver(entry, from, to, filesOk)` always sets `mainMerge: { from, to }` | `scripts/lib/githubWatch.mjs:573-577` | Rule 1 passes `main` through |
| Finding 2 as reported ("a failure is read as an empty login") is wrong in its effect: `waldoLogin()` calls `gh()`, which calls `run()`, which calls `fail()`, which calls `process.exit(1)`, so the whole process stops | `scripts/github-watch.mjs:1001-1003`, `179-181`, `170-176`, `128-131` | In `carryAfterMerge` this runs after the push: no ledger `mainMerge`, the other PRs not processed, no JSON printed (rule 2, P2) |
| `waldoLogin()` is called only inside a `try` whose `catch` gives the safe answer | `scripts/github-watch.mjs:1006-1018` (`approvedByWaldo`, catch returns `true`), `:1478-1500` (`carryAfterMerge`, catch sets `approval = 'none'`) | Throwing instead of exiting makes those catches work |
| `ghOrThrow` throws with the stderr tail instead of exiting | `scripts/github-watch.mjs:183-185`, `161-168` | Rule 2 uses it |
| Finding 3: SKILL.md gives a refused PR without `files` no need, only a line under `## Waiting` | `.claude/skills/github-watch/SKILL.md:60` | Lasting refusals repeat unseen every run (rule 3, P3) |
| Refusals without files in `conflictMerge`: `could not fetch the PR and main: ...`, `the head moved while the watch read it`, `git merge failed: ...`, `main is already in the branch`, `the branch moved; the next run tries again`, `push failed: ...`, and any thrown error (cut to 300 characters) | `scripts/github-watch.mjs:1381, 1385, 1408, 1414, 1451, 1454` | Only the two "moved" ones fix themselves |
| `conflicts` clears a question need whose text starts with one of `CONFLICT_NEED_PREFIXES` once the PR is no longer DIRTY | `scripts/github-watch.mjs:1340`, `:1526-1535` | Rule 3 adds the new prefix |
| A need text is at most 200 characters, no control characters | `scripts/lib/githubWatch.mjs:735-748` | Rule 3 cuts `<why>` to fit |
| Finding 4: CLAUDE.md says the watch "never approves a PR or merges by itself"; SKILL.md says "Reviews, answers, labels and closing stay cards"; decision 2323 lets the helper post waldo's approval again without a card | `CLAUDE.md:65`; `.claude/skills/github-watch/SKILL.md:25`; `DECISIONS.md` row 2323; `scripts/github-watch.mjs:1485-1494` | Rule 4 (P4) |
| `fix-flow.md` "It never approves a PR or a spec, never merges" is about the fix flow only, which posts no approval | `.claude/skills/github-watch/fix-flow.md:64` | Unchanged |
| Finding 5, proved in a scratch repo: a PR that adds `*.ts merge=union` to `.gitattributes` makes `git merge --no-ff --no-commit main` exit 0 with both sides of a conflicting `f.ts` glued together and `git diff --name-only --diff-filter=U` empty; `-c core.attributesFile=/dev/null` does not change it | this session, `git init` in `mktemp -d`, git 2.56.0 | The file list of decision 2322 is bypassed; the approval could carry (rule 5, P5) |
| The same merge with `git --attr-source=<main sha> merge ...` (or `GIT_ATTR_SOURCE=<main sha>`) leaves `f.ts` unmerged | same probe | Rule 5 uses the flag, not the variable: a git that does not know the flag exits non-zero, a git that does not know the variable ignores it silently |
| `--attr-source` works in `/opt/homebrew/bin/git` 2.56.0 and `/usr/bin/git` 2.54.0 (Apple Git-157) | `git --attr-source=HEAD status` in a scratch repo, exit 0 | No version check; an old git makes the merge fail, which is a refusal (rule 3) |
| `SAFE_GIT` is `-c core.fsmonitor=false -c core.hooksPath=/dev/null -c core.attributesFile=/dev/null`; the merge runs in a detached worktree at the PR head, so the PR's in-tree `.gitattributes` applies | `scripts/github-watch.mjs:124`, `:1397-1405` | Rule 5 |
| The repo's own `.gitattributes` has `* text=auto eol=lf` and five `binary` lines, no `merge=` | `cat .gitattributes` | Main's attributes are safe today |
| Finding 6, proved in a scratch repo: after the branch is deleted on origin, `git push origin HEAD:refs/heads/feat` creates it again; `git push --force-with-lease=refs/heads/feat:<old sha> origin HEAD:refs/heads/feat` is rejected and the branch stays gone | this session, bare repo in `mktemp -d` | Rule 6 (P6) |
| The conflict push is a plain push; a refused push whose stderr matches `/rejected\|non-fast-forward\|fetch first\|stale info/i` is `the branch moved; the next run tries again` | `scripts/github-watch.mjs:1449-1452` | A lease rejection ("stale info") already lands on the transient reason |
| `fix push` of a PR pushes with `gitIn(wt, ['push', '--quiet', 'origin', 'HEAD:refs/heads/<branch>'])`; any error is `fail(e.message)` (exit 1) after `cleanupPush` | `scripts/github-watch.mjs:1211-1215`, `gitIn` at `:650-652` | Rule 7 (P7, P8) |
| Exit 13 is `fix push`'s "the head moved" code; fix-flow.md step 47 treats exit 13 as "no push; verdict.md is `FIXING \| the head moved or the patch changed`, the next run goes on" | `scripts/github-watch.mjs:1180, 1193`; `.claude/skills/github-watch/fix-flow.md:47` | Rule 7 reuses 13; fix-flow.md needs one word more |
| Existing tests to adjust: `does not merge again for a head the watch produced that is still DIRTY: skipped, no loop`, `a PR whose mainMerge is for an older head is a candidate again`, the `carryOver` and `parseState` cases | `tests/githubWatchConflicts.test.ts:106-136, 151-170, 510-524` | Rule 1 changes the signature and the ledger shape |
| `tests/githubWatchFix.test.ts` was owned by slice 204, which is done | `docs/slices/204-ci-test-fixes.md:7`; `docs/slices/STATUS.md` row 204 | This slice may own it |
| No open slice owns the watch files | `grep -ln github-watch docs/slices/*.md` against the STATUS rows: every one `done` | No `notWith` |

## Behaviour

1. **A second merge when main moved (P1).** `scripts/lib/githubWatch.mjs`:
   - `mainMerge` becomes `{ from, to, main? }`. `parseEntry` keeps `main` only when it is a 40-hex sha; an entry with a bad `main` keeps `{ from, to }`; an entry without `main` (written by 208b) stays valid.
   - `carryOver(entry, from, to, filesOk, main)` sets `mainMerge: { from, to, main }`.
   - `conflictCandidates(rows, state, trusted, mainSha)`: a DIRTY PR whose `mainMerge.to` equals its `headRefOid` is skipped with the same `why: 'still conflicting after the watch merged main'` only when `mainMerge.main === mainSha`. Otherwise (main moved, or no `main` recorded) it is a candidate.
   - `scripts/github-watch.mjs` `conflicts()`: before `conflictCandidates`, `git [...SAFE_GIT] fetch --quiet origin main` and `mainSha = git rev-parse origin/main`. A failed fetch: `fail('could not fetch main: <stderr tail>')`, exit 1, before any write.
   - `conflictMerge` passes the `mainSha` it merged to `carryAfterMerge`, which passes it to `carryOver`.
   - SKILL.md line 61: `each skipped PR (it conflicts again after the watch's own merge, and main has not moved since)`; the need text stays.
2. **The login read (P2).** `waldoLogin()` in `scripts/github-watch.mjs` uses `ghOrThrow(['api', 'user', '--jq', '.login'])`; a trimmed empty result throws `new Error('gh api user gave no login')`. Nothing else changes: `approvedByWaldo` returns `true` on the throw (no fix), `carryAfterMerge` gives `approval: 'none'` and still writes the ledger (`mainMerge`, `judgedHead` as `carryOver` says), and `conflicts` goes on with the next PR and prints its JSON.
3. **A refusal without files reaches waldo (P3).**
   - `conflictMerge` adds `retry: true` to the two refusals that fix themselves: `the head moved while the watch read it` and `the branch moved; the next run tries again`. Every other refusal has `retry: false`. The `refused` entries of the output become `{"pr","files","why","retry"}`.
   - `CONFLICT_NEED_PREFIXES` gets a third entry `'Could not merge main into this PR: '`, so `conflicts` clears that need too once the PR is no longer DIRTY.
   - SKILL.md, the scan step (line 58-61): a refused PR with `files` not empty: the need of decision 2330, unchanged. A refused PR with empty `files` and `retry: true`: no need, named under `## Waiting` as today. A refused PR with empty `files` and `retry: false`: a `question` need with the text `Could not merge main into this PR: <why>. Resolve it, or ask <author>.` (`<author>` as for the other need). When the text is over 200 characters, `<why>` is cut and ends in `...` so the whole text is 200 characters.
   - The output line in SKILL.md line 58 shows `"refused":[{"pr","files","why","retry"}]`.
4. **One wording for approvals (P4).**
   - `CLAUDE.md` line 65: `(decisions 2012-2037, 2248-2271)` becomes `(decisions 2012-2037, 2248-2271, 2320-2333)`. The sentence `..., at most 3 attempts per item, and never approves a PR or merges by itself (auto-merge goes on only after waldo's approval). It merges main into a conflicting trusted PR by itself, only in DECISIONS.md, the two slice tables and package-lock.json (slice 208), never with force.` becomes:
     `..., at most 3 attempts per item. It never approves a PR on its own judgement: its one approval without a card posts waldo's approval again on the head of its own merge of main, when the PR's files stay its own (decision 2323). It never merges a PR itself (auto-merge goes on only after waldo's approval). It merges main into a conflicting trusted PR by itself, only in DECISIONS.md, the two slice tables and package-lock.json (slice 208), with main's .gitattributes, and never overwrites a branch: each push carries a lease on the head it read (slice 216).`
   - SKILL.md line 25: `Reviews, answers, labels and closing stay cards.` becomes `Reviews, answers, labels and closing stay cards, except the approval that conflicts posts again on the head of its own merge of main (decision 2323).`
   - SKILL.md line 22-23: `never with force;` becomes `never overwriting a branch (each push carries a lease on the head it read);`.
   - `fix-flow.md:64` stays.
5. **Main's attributes (P5, P9).** In `conflictMerge`, after the fetch check (`fetched !== from`) and before the worktree:
   - The PR's own files: `git [...SAFE_GIT] diff --name-only -z $(git merge-base <from> <mainSha>) <from>`. When any path is `.gitattributes` or ends in `/.gitattributes`: refuse with `why: 'the PR changes .gitattributes; the watch does not merge main into it'`, `files: []`, `retry: false` (it gets the need of rule 3).
   - Every git call in the worktree (the `merge` spawn and every `gitM` call: `diff`, `rev-parse`, `checkout --theirs`, `add`, `commit`) gets the top-level option `--attr-source=<mainSha>` right after `SAFE_GIT`, before the subcommand. A git that does not know it fails the merge: `git merge failed: ...`, a refusal with `retry: false`.
6. **The conflict push carries a lease (P6).** The push in `conflictMerge` becomes `git [...SAFE_GIT] push --quiet --force-with-lease=refs/heads/<branch>:<from> origin HEAD:refs/heads/<branch>`. The regex of the refusal stays, so a lease rejection (`stale info`: the branch moved or is gone) is `the branch moved; the next run tries again` with `retry: true`, not counted against the cap. No other push of the helper changes except rule 7.
7. **The fix push of a PR carries a lease (P7, P8).** In `fixPush`, for `kind === 'pr'` only: the push becomes `gitIn(wt, ['push', '--quiet', '--force-with-lease=refs/heads/<branch>:<fix.startHead>', 'origin', 'HEAD:refs/heads/<branch>'])`. When it throws and the message matches `/rejected|stale info|non-fast-forward|fetch first/i`: `cleanupPush(dir, scratch)`, then `fail('the branch of <name> moved or is gone since <startHead 7>: nothing pushed', 13)`. Any other error: exit 1 as today. The issue path (`fix/watch-issue-<n>`) stays a plain push.
   - fix-flow.md line 47: `Exit 13 (the author pushed meanwhile)` becomes `Exit 13 (the author pushed meanwhile, or the branch is gone)`.

## Interfaces

```ts
// scripts/lib/githubWatch.d.mts (change)
mainMerge?: { from: string; to: string; main?: string }
export function conflictCandidates(rows: PrListRow[], state: WatchState, trusted: (login: string) => boolean, mainSha: string): { candidates: number[]; skipped: { pr: number; why: string }[] }
export function carryOver(entry: LedgerEntry, from: string, to: string, filesOk: boolean, main: string): LedgerEntry
```

```
node scripts/github-watch.mjs conflicts --run <doneAt>
  -> {"merged":[...],"refused":[{"pr":<n>,"files":[...],"why":"...","retry":true|false}],"waiting":[...],"skipped":[...],"cleared":[...]}
node scripts/github-watch.mjs fix push pr-<n> --sha256 <hex>
  -> exit 13 "github-watch: the branch of pr-<n> moved or is gone since <sha7>: nothing pushed" when the lease is refused
```

## Decisions

Follows 2320-2333 (slice 208) and 2248-2271 (slice 202). Amends 2320 ("plain push, no force": the push now carries a lease, P6) and 2322 (the file list now also needs main's attributes and no `.gitattributes` change in the PR, P5).

- P1 Second merge: `mainMerge` records main's sha; a PR still at the watch's own merge is skipped only while origin/main is that sha; when main moved it is merged again (waldo: "Skip while main same").
- P2 Login read: `waldoLogin` uses `ghOrThrow` and throws on an empty login, so the existing safe catches apply (waldo: "ghOrThrow + empty throws").
- P3 Refusals without files: the two "moved" reasons stay without a need; every other refusal gets the question need `Could not merge main into this PR: <why>. Resolve it, or ask <author>.`, cleared like the other conflict needs (waldo: "Need except 2 transient").
- P4 Wording: CLAUDE.md and SKILL.md name the one approval without a card (decision 2323); CLAUDE.md cites 2320-2333; fix-flow.md stays (waldo: "Name the one exception").
- P5 Attributes: the merge reads main's `.gitattributes` (`--attr-source=<main sha>`) and a PR whose own diff touches a `.gitattributes` file is refused (waldo: "Both: main's attrs + refuse").
- P6 Deleted branch: the conflict push carries `--force-with-lease=refs/heads/<branch>:<old head>` (waldo: "Lease on the old head").
- P7 Fix push: the PR path of `fix push` gets the same lease; the issue path stays (waldo: "Yes, both pushes").
- P8 Fix push exit: a refused lease exits 13 with `the branch of pr-<n> moved or is gone since <sha7>: nothing pushed` (waldo: "Exit 13, nothing pushed").
- P9 The `.gitattributes` refusal is a refusal without files, so it gets the "Could not merge" need (waldo: "The 'could not merge' need").
- P10 One part; nothing visible to the user (waldo: "One part, nothing visible").

## Tests (Red first)

In `tests/githubWatchConflicts.test.ts` (the fixtures of the file: temp repo with a bare origin, `refs/pull/<n>/head` on origin, fake gh with routes, `DOZER_WATCH_*`):
- `conflictCandidates`: `mainMerge: { from: OTHER, to: HEAD, main: MAIN }`, the PR DIRTY at HEAD, `mainSha` MAIN -> skipped with `still conflicting after the watch merged main` (replaces the case at line 106).
- `conflictCandidates`: the same with `mainSha` MAIN2 -> a candidate, nothing skipped.
- `conflictCandidates`: `mainMerge: { from: OTHER, to: HEAD }` (no `main`) -> a candidate.
- `carryOver(entry, HEAD, OTHER, true, MAIN)` -> `mainMerge: { from: HEAD, to: OTHER, main: MAIN }` (the cases at line 131-136 gain `main`).
- `parseState`: `mainMerge` with `main: MAIN` kept; with `main: 'short'` -> `{ from, to }` kept without `main`.
- CLI `conflicts` (replaces line 510): a first run merges pr-5; a second run with main unchanged and pr-5 DIRTY at the merge -> `skipped` holds pr-5, origin's branch unchanged.
- CLI `conflicts`: a first run merges pr-5; main then appends another `DECISIONS.md` row and the fake gh reports pr-5 DIRTY at the watch's merge -> the second run has pr-5 in `merged` with `from` = the first merge's head, and origin's branch head has main's new row.
- CLI `conflicts`: fake gh route `api user` exits 1, ledger `judgedHead` = old head, waldo's `APPROVED` on the old head, two conflicting PRs -> exit 0, one JSON line, both PRs in `merged`, the first with `approval: 'none'`, ledger `mainMerge` set on both, no review POST in the fake gh log.
- CLI `conflicts`: a conflict in `src/a.ts` -> the refused entry has `retry: false` and `files: ['src/a.ts']`; the branch-moved case (line 457) has `retry: true`; the head-moved case (line 475) has `retry: true`.
- CLI `conflicts`: a ledger need `Could not merge main into this PR: git merge failed: x. Resolve it, or ask a.` on pr-7, pr-7 not DIRTY -> `cleared` holds 7 and the need is gone.
- CLI `conflicts`: the PR's branch adds `.gitattributes` with `*.ts merge=union` and changes `src/a.ts`, main changes the same line of `src/a.ts` -> refused with `why: 'the PR changes .gitattributes; the watch does not merge main into it'`, `files: []`, `retry: false`; origin's branch unchanged; no worktree left.
- CLI `conflicts`: the merge base has `.gitattributes` with `*.ts merge=union`, main removes that line and changes line 2 of `src/a.ts`, the PR changes line 2 of `src/a.ts` without touching `.gitattributes` -> refused with `files: ['src/a.ts']` (main's attributes held, no union).
- CLI `conflicts`: `refs/pull/5/head` set on origin, the branch `fix/b5` deleted on origin before the run (as the branch-moved test at line 457 makes the branch differ from `refs/pull/5/head`) -> refused `the branch moved; the next run tries again`, `retry: true`, `git ls-remote origin refs/heads/<branch>` empty afterwards, the cap counter unchanged.

In `tests/githubWatchFix.test.ts` (the `fix diff and fix push of a PR` fixtures of tests 18 and 19):
- `fix push pr-<n>` after the PR branch was deleted on origin (after `fix start`, before `fix push`, with the fetched `refs/pull/<n>/head` still at `startHead`) -> exit 13, stderr `github-watch: the branch of pr-<n> moved or is gone since <sha7>: nothing pushed`, `git ls-remote origin refs/heads/<branch>` empty, no comment in the fake gh log, no worktree left.
- Test 18 (line 556) still passes: the fake gh log and origin's branch show the one fix commit.

In `tests/githubWatchSkillCommands.test.ts`:
- SKILL.md holds `Could not merge main into this PR: <why>. Resolve it, or ask <author>.`, `"retry"`, `except the approval that conflicts posts again` and `and main has not moved since`, and no longer `never with force`.
- fix-flow.md holds `or the branch is gone`.
- CLAUDE.md (read from the repo root) holds `2320-2333`, `It never approves a PR on its own judgement` and `each push carries a lease`, and no longer `never approves a PR or merges by itself`.

Mutation: remove `--attr-source=<mainSha>` from the merge spawn in `conflictMerge`. The test "the merge base has `.gitattributes` with `*.ts merge=union`, main removes that line ..." must fail (the union driver of the PR side glues the file and the PR is merged).

## Smoke

No app launch: the slice changes only the watch helper, the skill and CLAUDE.md. The smoke is `node scripts/github-watch.mjs conflicts --run 2026-01-01T00:00:00.000Z` against the temp repos of the tests above, with
`DOZER_WATCH_ROOT`, `DOZER_WATCH_GH` (the fake gh of `tests/githubWatchConflicts.test.ts`) and `DOZER_WATCH_SCRATCH` set to a scratch folder on the command itself, never against the real repo or the real `gh`:
the union case prints the `.gitattributes` refusal with `"retry":false`, the deleted-branch case prints `"retry":true` and leaves the branch gone.

Manual steps for waldo: none. The first real run with a refused PR shows the new need in the list.

## User guide and changelog

Nothing visible to the user.

## Files

- Owns: `scripts/github-watch.mjs`, `scripts/lib/githubWatch.mjs`, `scripts/lib/githubWatch.d.mts`, `.claude/skills/github-watch/SKILL.md`, `.claude/skills/github-watch/fix-flow.md`, `tests/githubWatchConflicts.test.ts`, `tests/githubWatchFix.test.ts`, `tests/githubWatchSkillCommands.test.ts`.
- Shared: the one sentence and the decision range in `CLAUDE.md` line 65 (Behaviour 4); the `STATUS.md` row; `DECISIONS.md` (P1-P10 at release).
- Not touched: `posting.md`, `pr-flow.md`, `issue-flow.md`, `.claude/settings.json`, `vitest.config.mts`, anything under `src/`.

## Done when

README rules, the `STATUS.md` row 216, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
