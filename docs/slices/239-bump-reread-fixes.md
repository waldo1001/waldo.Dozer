---
slice: 239
title: bump-reread: own parser, mark waits for GitHub, remark after main moved
parts: 239a, 239b, 239c
depends: 226
owns.239a: scripts/lib/rereadParser.mjs, tests/bumpRereadParser.test.ts
edits.239a: scripts/bump-reread.mjs, scripts/lib/bumpReread.mjs, scripts/lib/bumpReread.d.mts
owns.239b: tests/bumpRereadMarkWait.test.ts
edits.239b: scripts/bump-reread.mjs, scripts/lib/bumpReread.mjs, scripts/lib/bumpReread.d.mts
owns.239c: tests/bumpRereadRemark.test.ts
edits.239c: scripts/bump-reread.mjs, scripts/lib/bumpReread.mjs, scripts/lib/bumpReread.d.mts, .claude/skills/bump-reread/SKILL.md, .claude/skills/bump-autopilot/SKILL.md
---

# Slice 239: bump-reread: own parser, mark waits for GitHub, remark after main moved

Queued. Depends on: 226 (done). Decisions: 2606, 2607, 2613, 2625, 2626, 2659-2664. Lessons of the bump PRs of 24 Dec 2026 (#220), written by Neo's spec
session. Three parts in order, all in `scripts/bump-reread.mjs` and its lib, so never in parallel: 239a, then 239b, then 239c.

## Goal

The re-read script (slice 226) stumbled three times on #220. (a) It runs from the main checkout, whose `node_modules` may predate slice 226 and lack
`rolldown`, so `prepare` dies on its first import. (b) `mark` right after the re-read's push asks GitHub for the PR head, GitHub still answers the
old head for a few seconds, and `mark` exits 5 as if the head had moved. (c) When main is merged into the bump after the re-read, the status sits on
the old head and there is no way to renew it short of a full re-read. After this slice `prepare` gets its own parser, `mark` waits for GitHub to
catch up, and `remark` proves that a merge of main changed nothing of the bump and posts a new mark after a reviewer's LAND.
Out of scope: who may merge main into a bump (slice 235), `--sha` for `prepare` (the follow-up of 230b).

## Verified against the code (2026-12-24, origin/main 8756782)

| Fact | Where | Consequence |
|---|---|---|
| The lib imports `rolldown/utils` statically | `scripts/lib/bumpReread.mjs:2` | Without `rolldown` in the checkout's `node_modules`, every subcommand fails at import. |
| `rolldown` is pinned as a devDependency `1.2.16` | `package.json:50`; STATUS row 226 | The version to install is known from `package.json`. |
| The script is run from the main checkout, also when the branch is older | `.claude/skills/bump-reread/SKILL.md` (intro: "Run every command from the main checkout") | That checkout is not guaranteed to have run `npm ci` since 226. |
| The parser is used by `tripwireStrings` and by `argvChangeIsCommentOnly` (through `codeLines`); `argvKeys` uses a regex | `scripts/lib/bumpReread.mjs:45-46`, `:62-69`, `:85-86`, `:103-106`; `scripts/bump-reread.mjs:186`, `254` | `prepare` and `check-push` both need it; `mark` does not. |
| `prepare` already installs packages into a scratch folder with `npm install --save-exact --ignore-scripts --no-audit --no-fund` | `scripts/bump-reread.mjs:74-82` (`install`) | The same call installs the parser. |
| `mark` reads `headRefOid` once and exits 5 when it differs | `scripts/bump-reread.mjs:263-280`, `scripts/lib/bumpReread.mjs:72-73` (`markArgs` throws) | A lagging PR head fails the mark. |
| The re-read's push is followed by `ls-remote` in the skill, so the branch ref is known | `.claude/skills/bump-reread/SKILL.md` step 5 | The branch ref on GitHub is a second source to tell lag from a real move. |
| The watch retries GitHub reads with `DOZER_WATCH_RETRY_MS` | `scripts/github-watch.mjs:889-891` | Same pattern for a test-time delay: `BUMP_REREAD_RETRY_MS`. |
| The status is `dozer/claude-reread`, trusted only from `waldo1001` | `scripts/lib/bumpReread.mjs:72-82` (`STATUS_CONTEXT`), `scripts/lib/bumpMerge.mjs:5`; decision 2625 | `remark` reads statuses of older commits and must accept only that creator. |
| Ruleset 29719454 does not require an up-to-date branch | `strict_required_status_checks_policy: false` | Main is merged into a bump only on a conflict (the watch's `conflicts`, decision 2329). |
| Exit codes in use: 0, 1, 3, 4, 5, 64 | `scripts/bump-reread.mjs:5-9` | `remark` refusal takes the free code 6. |

## Behaviour

### 239a: the parser comes with the script

1. New `scripts/lib/rereadParser.mjs`, `export async function loadParser({ repo, cacheRoot, install })`:
   - reads the wanted version from `<repo>/package.json` `devDependencies.rolldown` (must match `^\d+\.\d+\.\d+$`, else throws `package.json does not pin rolldown to an exact version`);
   - tries `createRequire(join(repo, 'package.json')).resolve('rolldown/package.json')`; when found and its `version` equals the wanted one, imports `rolldown/utils` from there and returns its `parseSync`;
   - else uses `<cacheRoot>/rolldown-<version>/node_modules/rolldown`: when its `package.json` `version` is the wanted one, imports from there; else calls `install(<cacheRoot>/rolldown-<version>, ['rolldown@<version>'])` (the folder gets `{ "private": true }` first), checks the version again, imports;
   - prints to stderr `bump-reread: rolldown <version> from <folder>` when it does not use the repo's copy.
2. `cacheRoot` in the script: `join(tmpdir(), 'dozer-bump-reread-tools')`. `install` is the existing `install` call shape (`npm install --save-exact --ignore-scripts --no-audit --no-fund`, `cwd` the folder). Never writes into the repo or its `node_modules`.
3. `scripts/lib/bumpReread.mjs`: the static import becomes `let parser = null; try { parser = (await import('rolldown/utils')).parseSync } catch {}` at module top, so `scripts/bump-merge.mjs`, `scripts/lib/bumpMerge.mjs` and the existing tests, which run after `npm ci` (`.github/workflows/bump-merge.yml:42`, `:101`), keep working unchanged. `export function useParser(parseSync)` replaces it; `tripwireStrings` and `codeLines` (so `argvChangeIsCommentOnly`) throw `no parser: call useParser first` when it is null.
4. `scripts/bump-reread.mjs`: before `prepare` and `check-push`, `useParser(await loadParser({ repo, cacheRoot, install }))`. `mark` (and `remark` of 239c) loads none.
5. A failed install: exit 1 with `bump-reread: could not install rolldown <version>: <first line of npm's stderr>`.

### 239b: mark waits while GitHub catches up

6. `mark <pr> <sha>`: when `headRefOid` differs from `<sha>`, read the branch on GitHub: `git ls-remote origin refs/heads/<headRefName>` in `repo`.
   - The branch is not at `<sha>`: exit 5 at once, `bump-reread: <sha> is not the PR head (<headRefOid>) and not the branch head (<branch sha>)`.
   - The branch is at `<sha>`: GitHub is behind. Print `bump-reread: waiting for GitHub: the PR head is still <headRefOid 7>, the branch is <sha 7> (<n>/12)` to stderr, wait `BUMP_REREAD_RETRY_MS` (default 5000) and read `gh pr view` again; at most 12 reads after the first.
   - Still different after 12: exit 5, `bump-reread: <sha> is not the PR head (<headRefOid>) after 60 s; GitHub has the branch at <sha>`.
7. The check stays in `markArgs` (it still throws when `sha !== head`); the wait is in the script, a function `waitForHead(number, sha)` that returns the PR once its head is `<sha>`.

### 239c: remark after main moved

8. Usage: `node scripts/bump-reread.mjs remark <pr>` (check only) and `node scripts/bump-reread.mjs remark <pr> --verdict LAND` (check, then post). No other verdict: `BLOCK` and `STOP` go through `mark` as before.
9. The script fetches `origin main` and `pull/<pr>/head`, then takes the PR's first-parent chain from the head back to the merge-base with `origin/main`, at most 50 commits, and finds the newest commit `<from>` with a `dozer/claude-reread` status of state `success` whose `creator.login` is `waldo1001` (`gh api repos/{owner}/{repo}/commits/<c>/statuses`, the newest status of that context per commit counts). None: exit 6 `bump-reread: no LAND mark of waldo1001 on this branch`. `<from>` is the head: exit 6 `bump-reread: the head already has its mark`.
10. Pure function `remarkRefusal({ commits, mainAncestors, diffBefore, diffAfter })` in `scripts/lib/bumpReread.mjs`, `commits` = every commit of `git rev-list <from>..<head>` with `{ sha, parents }`, `mainAncestors` = the set of those parents that `git merge-base --is-ancestor <p> origin/main` holds for. Returns `null` or the first reason of:
    - a commit with one parent: `<sha7> is not a merge of main`;
    - a merge whose parents other than the first are not all in `mainAncestors`: `<sha7> merges a commit that is not on main`;
    - `diffBefore !== diffAfter`: `the PR's own diff changed: <files>` (the files whose diff differs, comma separated).
11. `diffBefore` = `git diff --no-ext-diff --no-textconv --binary <merge-base(<from>, origin/main)> <from>`; `diffAfter` = the same for `<head>`. Each diff is cut into per-file sections to name the files of rule 10.
12. Refused: exit 6 with `bump-reread: remark refused: <reason>`. Passed: print `remark: allowed: carried from <from> over <n> merge(s) of main; the PR's own diff is unchanged`, then the lines `from <from>`, `head <head>`. Without `--verdict`: exit 0.
13. `--verdict LAND`: `waitForHead` of 239b on `<head>`, then posts the status with `markArgs({ sha: head, head, verdict: 'LAND' })` but the description `LAND by dozer-reviewer (remark of <from 7>: main merged, diff unchanged)`, 140 characters at most. Prints `marked <head>: LAND (remark of <from>)`.
14. `.claude/skills/bump-reread/SKILL.md`, new step 7 "Main moved": when the bump's head has no `dozer/claude-reread` but an older commit has LAND, run `remark <pr>`. Exit 0: start `dozer-reviewer` (Opus) with its output and `git diff <from> <head>`, asking whether the merges brought anything into the bump's files; only its `LAND` is posted with `remark <pr> --verdict LAND`. Exit 6: the full re-read from step 1.
15. `.claude/skills/bump-autopilot/SKILL.md` step 3a: before "Follow .claude/skills/bump-reread/SKILL.md from step 1", "When `remark <pr>` exits 0, follow its step 7 instead".

## Interfaces

```js
// scripts/lib/rereadParser.mjs
export async function loadParser(opts: { repo: string, cacheRoot: string, install: (folder: string, packages: string[]) => void }): Promise<(file: string, source: string) => { program: unknown, errors: unknown[] }>
// scripts/lib/bumpReread.mjs (added)
export function useParser(parseSync): void
export function remarkRefusal(input: { commits: { sha: string, parents: string[] }[], mainAncestors: Set<string>, diffBefore: string, diffAfter: string }): string | null
```

```
node scripts/bump-reread.mjs remark <pr> [--verdict LAND]   exit 0 allowed (and marked), 3 not a Claude bump, 5 head moved, 6 refused
env BUMP_REREAD_RETRY_MS   the wait between reads of the PR head (tests: 1)
```

`scripts/lib/bumpReread.d.mts` gets the two new exports.

## Decisions

Follows 2606, 2607, 2613, 2625, 2626. Recommended by Neo's spec session, accepted as written by waldo, 2026-12-25:

- **P1** (decision 2659) (239a) The parser is installed into a cache under the system temp folder, reused across runs, never into the repo. Rejected: `npm ci` in the main checkout (writes waldo's checkout); bundling rolldown (a new committed binary).
- **P2** (decision 2660) (239b) 12 extra reads, 5 s apart (60 s). Rejected: an open-ended wait.
- **P3** (decision 2661) (239b) The wait happens only when the branch on GitHub is already at `<sha>`; any other difference is exit 5 at once, so a real move is never waited out.
- **P4** (decision 2662) (239c) `remark` needs a fresh `dozer-reviewer` LAND before it posts (answered by waldo on 2026-12-25 as 235 P2 A, decision 2653).
- **P5** (decision 2663) (239c) A changed PR diff (for example a lock regenerated by the watch's conflict merge, 2322) refuses; the full re-read runs.
- **P6** (decision 2664) (239c) Exit code 6 for a refused remark.

Taken by the coder while building 239c and accepted by the reviewer, 2026-12-26; accepted by waldo, 2026-12-27:

- **P7** (decision 2694) (239c) The commits checked are `git rev-list <from>..<head> ^origin/main`, not the literal range of rule 10 (which holds main's own one-parent commits); the mark is searched outside main too, and main is named `refs/remotes/origin/main`, so a tag cannot pass for it.
- **P8** (decision 2695) (239c) The two diffs are compared as literal text, so a file that main changed too refuses, even far from the bump's lines (its `index` line differs).
- **P9** (decision 2696) (239c) The diff of rule 11 also gets `--no-color`, `--src-prefix=a/`, `--dst-prefix=b/` and `--ignore-submodules=none`, so the operator's git config cannot hide a change or break the file names.
- **P10** (decision 2697) (239c) `remark` imports `STATUS_CREATOR` from `scripts/lib/bumpMerge.mjs` only when it runs.
- **P11** (decision 2698) (239c) A `FIX` or `BLOCK` of the reviewer on a remark is marked `BLOCK` with `mark`.
- **P12** (decision 2699) (239c) `remark` takes no sha, so step 7 of the skill runs `remark <pr>` once more before the post and needs the reviewed head, and the autopilot needs `head` to be the judged sha.
- **P13** (decision 2700) (239c) The newest commit with any `dozer/claude-reread` status decides, and its newest status, read from all pages, must be a success of `waldo1001`: stricter than rule 9 ("the newest commit with a success"), after decision 2606.

## Tests (Red first)

239a, `tests/bumpRereadParser.test.ts` (temp dirs only):
- a temp repo with `package.json` pinning `rolldown` to the version in this repo's lock and a `node_modules/rolldown` symlink to the real one: `loadParser` returns a function, `install` is never called.
- a temp repo without `node_modules`, a fake `install` that symlinks the real rolldown into `<folder>/node_modules/rolldown`: `loadParser` calls `install` once with `['rolldown@<version>']`, a second call with the same `cacheRoot` calls it zero times.
- a temp repo whose `node_modules/rolldown` has another version: `install` is called (the repo copy is not used).
- `package.json` with `"rolldown": "^1.2.16"`: rejects with `package.json does not pin rolldown to an exact version`.
- `tests/bumpReread.test.ts` and `tests/bumpMerge.test.ts` pass unchanged (the lib still finds the repo's rolldown by itself).
- `useParser(null)`, then `tripwireStrings("expect(code).toContain('x')")`: throws `no parser: call useParser first`; `useParser` with the real `parseSync` afterwards restores it.

239b, `tests/bumpRereadMarkWait.test.ts` (fake gh through `BUMP_REREAD_GH`, a local bare repo as `origin`, `BUMP_REREAD_RETRY_MS=1`):
- the fake answers the old head twice, then `<sha>`; the branch is at `<sha>`: exit 0, one status call, stderr has `(1/12)` and `(2/12)`.
- the fake always answers the old head; the branch is at `<sha>`: exit 5, stderr ends with `after 60 s; GitHub has the branch at <sha>`, 13 `pr view` calls, no status call.
- the branch is at a third commit: exit 5 at once, one `pr view` call, message `and not the branch head`.

239c, `tests/bumpRereadRemark.test.ts`:
- `remarkRefusal` with one merge whose second parent is in `mainAncestors` and equal diffs: `null`.
- a non-merge commit in `commits`: `<sha7> is not a merge of main`.
- a merge of a commit not in `mainAncestors`: `<sha7> merges a commit that is not on main`.
- diffs that differ only in `package-lock.json`: `the PR's own diff changed: package-lock.json`.
- end to end in a temp git repo (main, bump branch with a LAND status in the fake gh on its tip, then a merge of a new main commit that touches another file): `remark <pr>` exits 0 and prints `carried from <tip> over 1 merge(s) of main`; with `--verdict LAND` the fake gh gets one status call on the new head with the description starting `LAND by dozer-reviewer (remark of`.
- the same, the LAND status created by `someone-else`: exit 6 `no LAND mark of waldo1001 on this branch`.

Mutation: in `remarkRefusal` skip the `mainAncestors` check; the "merges a commit that is not on main" test fails.

## Smoke

No app launch. In a scratch clone (`git clone --no-local <repo> <scratch>/r`) with no `node_modules`:
`node scripts/bump-reread.mjs check-push <scratch>/r` prints `bump-reread: rolldown 1.2.16 from <tmp>/dozer-bump-reread-tools/rolldown-1.2.16` and then its usual refusal (the clone is on main, exit 4), not an import error.
`mark` and `remark` are not run against GitHub in the smoke: their GitHub calls are covered by the fake gh.

## User guide and changelog

Nothing visible to the user.

## Files

- 239a owns `scripts/lib/rereadParser.mjs`, `tests/bumpRereadParser.test.ts`; edits `scripts/bump-reread.mjs`, `scripts/lib/bumpReread.mjs`, `scripts/lib/bumpReread.d.mts`.
- 239b owns `tests/bumpRereadMarkWait.test.ts`; edits `scripts/bump-reread.mjs`, `scripts/lib/bumpReread.mjs`, `scripts/lib/bumpReread.d.mts`.
- 239c owns `tests/bumpRereadRemark.test.ts`; edits `scripts/bump-reread.mjs`, `scripts/lib/bumpReread.mjs`, `scripts/lib/bumpReread.d.mts`, `.claude/skills/bump-reread/SKILL.md` (step 7), `.claude/skills/bump-autopilot/SKILL.md` (one sentence in 3a).

## Done when

README rules, the STATUS rows, the review by `dozer-reviewer`, then land, one part at a time.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer.
- [x] Nothing needs SDK, CLI or Electron behaviour that is not recorded.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
