---
slice: 235
title: A Claude bump that conflicts with main, and the npm that rebuilds the lock
depends: 208, 226, 228, 239c
owns.235: tests/bumpMainMergeRule.test.ts
edits.235: scripts/lib/githubWatch.mjs, scripts/lib/githubWatch.d.mts, scripts/github-watch.mjs, .claude/skills/github-watch/SKILL.md, .claude/skills/bump-autopilot/SKILL.md, .claude/skills/bump-reread/SKILL.md, tests/githubWatchConflicts.test.ts
---

# Slice 235: a Claude bump that conflicts with main (extends slices 208 and 230)

Queued. Depends on: 208, 226, 228, 239c (all done). Decisions: 2252, 2320-2333, 2602, 2606, 2625, 2640, 2652, 2653, 2662, 2663, 2683-2686.
Written by Neo's spec session on 2026-12-24, answered by waldo on 2026-12-25; revised with waldo on 2026-12-27 after the review of 239c.

## Goal

A Claude bump that conflicts with main gets one clear outcome: nothing merges main into it by itself, no re-read is spent on it, and the autopilot
reports it with what waldo can do. The GitHub watch no longer rebuilds `package-lock.json` with an npm that breaks it. Out of scope: carrying a
re-read over a merge of main by itself (dropped, P3), a change of `bump-reread.mjs` (P6), Codex and Copilot bumps (the watch keeps merging main
into them), the npm that `wt add` uses in the watch's checkouts.

## Verified against the code (2026-12-27, origin/main e070948e)

| Fact | Where (file:line, command) | Consequence |
|---|---|---|
| `conflictCandidates` skips every draft and takes the bump bot as trusted | `scripts/lib/githubWatch.mjs:554-570`, `scripts/github-watch.mjs:1541` | A Claude bump is merged with main only when somebody marked it ready. |
| A Claude bump always opens as a draft (its tripwire fails by design) and stays one until `bump-merge.yml` marks it ready and merges it | `scripts/agents-pr.mjs:159`, `.github/workflows/bump-merge.yml:79`, decision 2640; `gh pr view` of #104, #141, #155, #178: draft, #220: marked ready by waldo1001 | "The watch merges main into it" is almost never true for a Claude bump. |
| The autopilot calls every conflicting bump `waiting (the GitHub watch merges main into it)` | `.claude/skills/bump-autopilot/SKILL.md` step 3b.1 | For a Claude bump that wait never ends; the reason must say so. |
| The autopilot runs the re-read before it looks at `mergeable` | same file, 3a before 3b.1 | A conflicting bump costs a Sonnet run and an Opus review for nothing. |
| A `left` line gives a PR back to the watch, which then judges it; a `waiting` line does not | same file, step 5; `.claude/skills/github-watch/SKILL.md` "Autopilot PRs"; decision 2112 | A conflicting Claude bump is `waiting`: else the red tripwire gives `BREAKS` and a stub PR. |
| Of the Claude bumps #104, #141, #155, #178, #220 only #104 met a conflict in `package-lock.json` alone | replay with `git merge-tree` against every later commit of main that changes the lock | The automatic route would run almost never. |
| The bump bot closes the older PR of a provider when it opens a newer one | `scripts/agents-pr.mjs`, `open`, `Superseded by #` | A conflicting Claude bump is replaced by the next SDK version. |
| npm 10.9.9 removes the `libc` lines of the Linux packages when it rebuilds main's lock; npm 11.21.3 keeps them | `npm install --package-lock-only --ignore-scripts` on origin/main in a scratch clone: 55 lines removed with 10.9.9, 1 with 11.21.3 | The npm version decides what the watch pushes. |
| The merge gate refuses the lock of npm 10 and accepts the one of npm 11 | `mergeVerdict` on #220 plus a Codex bump, lock rebuilt with each: 18 reasons `package-lock.json changes more than the claude versions: ...` against none | Rebuild only with npm 11 or newer. |
| waldo's shell has Node 22.23.4 with npm 10.9.9 first on `PATH`; CI uses Node 24; the guide asks for Node 24 | `~/.zprofile:1`, `.github/workflows/ci.yml:86`, `docs/DEVELOPMENT.md:539` | Manual step M1. |
| The watch takes `npm` from `PATH` | `scripts/github-watch.mjs:374` (`which`), `:432`, `:1458`; `contained`, `pathDirs` | A bare `npm` in the sandbox was not always the checked one: node's folder comes first on the sandbox `PATH` (review round 1). Rule 12 runs the checked `npm` by its absolute path. |
| A refusal with empty `files` and `retry: false` becomes the question `Could not merge main into this PR: <why>. Resolve it, or ask <author>.`, cleared when the PR no longer conflicts | `.claude/skills/github-watch/SKILL.md` step 1 and "Autopilot PRs", `scripts/github-watch.mjs:1351` | No new question text is needed, but "Autopilot PRs" cleared this question for a bump of the autopilot, so the npm refusal reached nobody (review round 1). Rule 11 keeps it. |
| `prepare` refuses a branch that already holds a re-read (exit 3) | `scripts/lib/bumpReread.mjs`, `cleanHeadRefusal` | "The full re-read" after a refused `remark` ends there; the skill must say so. |

## Behaviour

1. **`conflictCandidates`, `scripts/lib/githubWatch.mjs`.** A row whose author is `BUMP_BOT` and whose `headRefName` starts with `agents/claude-` is
   passed over, draft or not: not in `candidates` and not in `skipped` (a `skipped` PR gets a question for waldo). It stands right after the
   `trusted` check. A branch of that name by another author is judged as before.
2. **`lockNpmRefusal`, `scripts/lib/githubWatch.mjs`** (new, pure). The major version is the number before the first dot. 11 or higher: `null`.
   Anything else: `npm 11 or newer is needed to rebuild package-lock.json (found <version>; install Node 24)`, `<version>` the trimmed input, or
   `no version` when that is empty.
3. **`conflictMerge`, `scripts/github-watch.mjs`.** When `package-lock.json` conflicts, after the check of the platform and before
   `checkout --theirs`: the version is `runOrThrow(which('npm'), ['--version'])` (its folder is the repo root, never the PR's checkout). A refusal of
   rule 2 returns `refuse(<that text>)`: empty `files`, `retry` false. Nothing is pushed, and the worktree goes as after every refusal.
4. **The help line of `conflicts`** in the header of `scripts/github-watch.mjs`: `every open conflicting PR of a trusted author,` becomes `every open conflicting PR of a trusted author but a Claude bump,`.
5. **`.claude/skills/github-watch/SKILL.md`, Turn 1 step 1.** `(the bump bot's too)` becomes
   `(the bump bot's Codex and Copilot PRs too, never a Claude bump)`.
6. **`.claude/skills/bump-autopilot/SKILL.md`, step 3a**, directly after the paragraph that starts `Skip to 3b when`:

   ```
   Then `gh pr view <n> --json mergeable`. `UNKNOWN`: ask again after a minute, at most 5 times, then go on. `CONFLICTING`: the PR is `waiting`
   with the reason `conflicts with main: merge main into it, or wait for the PR of the next SDK version`, and nothing below runs for it. Nothing
   merges `main` into a Claude bump by itself.
   ```

7. **The same skill, step 3b.1.** The command becomes `gh pr view <n> --json headRefOid,mergeable,isDraft`, and the sentence on `CONFLICTING` becomes:

   ```
   `mergeable` `CONFLICTING`: start no merge, the PR is `waiting`. A Claude PR has the reason of 3a. A Codex or Copilot PR gets `main` from the
   GitHub watch, unless it is a draft: then the reason is `conflicts with main and is a draft: merge main into it, or wait for the PR of the next version`.
   ```

8. **The same skill, "Hard rules".** After the bullet that starts `Never merge, approve, tag`:
   `- Never merge `main` into an `agents/` branch. The GitHub watch does that for a conflicting Codex or Copilot bump, only a person for a Claude bump.`
   In the first bullet `the status that `mark` posts` becomes `the status that `mark` or `remark` posts`.
9. **The same skill, step 5, the message to waldo.** `PRs waiting for the next run;` becomes `PRs waiting, each with its link and why;`.
10. **`.claude/skills/bump-reread/SKILL.md`, step 7.** `(main was merged into the bump after the re-read)` becomes
    `(a person merged main into the bump after the re-read; nothing else does)`, and the exit 6 item ends in
    `the full re-read from step 1 (on a branch that already holds one, `prepare` stops with exit 3 and the PR waits for waldo).`
11. **github-watch skill, "Autopilot PRs"** (review round 1). `ledger needs pr-<n> --clear` leaves the question of step 1 on a PR this run's `conflicts` refused
    with `retry: false` or put in `skipped` (decision 2487).
12. **`conflictMerge`** (review round 1). The `npm` whose version was checked is the one `contained` runs, by its absolute path, not a bare `npm` (decision 2685).
13. **bump-autopilot skill, step 3a.3** (review round 1). After the second verdict `mergeable` is read again: `CONFLICTING` is `waiting`, and no re-read runs (decision 2684).

## Interfaces

```ts
// scripts/lib/githubWatch.d.mts
/** Why this npm may not rebuild package-lock.json, or null. `version` is what `npm --version` printed. */
export function lockNpmRefusal(version: string): string | null
```

`conflictCandidates` keeps its signature. No new command, no new exit code.

## Decisions

Follows 2252, 2320-2333, 2602, 2606, 2625, 2640, 2662, 2663. Answered by waldo, 2026-12-25:

- **P1** (decision 2652) Only the watch's `conflicts` merges main into a re-read Claude bump, and only on a conflict. **Replaced by P3.**
- **P2** (decision 2653) A merged head is safe again only after `remark` passes and a fresh `dozer-reviewer` returns LAND. Still holds, for a merge by hand (P6).

Answered by waldo, 2026-12-27:

- **P3** (decision 2683; amends 2329, replaces 2652) The watch never merges main into a Claude bump, draft or ready, with or without a re-read. Rejected: carrying the
  re-read over the merge by itself (loosens a check for a case that almost never happens), a second full re-read, merging only before the re-read.
- **P4** (decision 2684) A Claude bump that conflicts and has no re-read gets none: the autopilot reports it. Rejected: re-reading it anyway.
- **P5** (decision 2685) The watch rebuilds `package-lock.json` only with npm 11 or newer and refuses with the version it found; waldo installs Node 24 (M1).
  Rejected: a pinned npm 11 in a temp folder, leaving it as it is.
- **P6** (decision 2686) `bump-reread.mjs remark` stays as it is, for a merge of main by hand. Rejected: `--head <sha>`, removing it.

## Tests (Red first)

`tests/bumpMainMergeRule.test.ts` (new, pure, runs on every platform):

- `conflictCandidates` with a `DIRTY` row of `app/github-actions` on `agents/claude-0.3.400`, once `isDraft: false` and once `true`, everyone trusted:
  `{ candidates: [], skipped: [] }`.
- the same row on `agents/codex-0.181.0`: a candidate; `agents/claude-0.3.400` with author `PunkyGP`: a candidate.
- the Claude row with a ledger `mainMerge` at its head and the same main: still `skipped: []`.
- `lockNpmRefusal`: `'10.9.9\n'` gives `npm 11 or newer is needed to rebuild package-lock.json (found 10.9.9; install Node 24)`; `'11.0.0'` and `'24.1.0'` give
  `null`; `''` gives the text with `found no version`.
- the autopilot skill, between `### 3a.` and `### 3b.`: the reason of rule 6 stands before `node scripts/bump-merge.mjs verdict --pr <n>`.
- the autopilot skill, 3b: holds both texts of rule 7 and no longer `` `waiting` (the GitHub watch merges `main` into it) ``; its hard rules hold rule 8.
- the github-watch skill holds `never a Claude bump`; step 7 of the bump-reread skill holds `a person merged main into the bump`.
- (review round 1) the autopilot skill, 3a: the sentence of rule 13 stands after the second `bump-merge.mjs verdict --pr <n>` and before `bump-reread.mjs prepare <pr>`.
- (review round 1) the "Autopilot PRs" line of the github-watch skill holds the exception of rule 11 after the `--clear` command.

`tests/githubWatchConflicts.test.ts` (existing):

- `takes only the plain DIRTY trusted PR of base main`: PR 2 becomes `agents/codex-1`, and a new row `pr(10, { author: { login: 'app/github-actions' }, headRefName: 'agents/claude-1' })`
  changes nothing in the expected result.
- new, macOS only: a conflict in `package-lock.json` with a folder first on `PATH` that holds an executable `npm` (`#!/bin/sh`, `echo 10.9.9`): exit 0, `merged` empty,
  `refused` is `[{ pr: 5, files: [], why: <the text with 10.9.9>, retry: false }]`, the branch on origin is unchanged, no worktree is left. `cli` gets an optional third argument with extra env.
- the existing lock test (`a conflict in package-lock.json only`) also skips when `lockNpmRefusal` refuses the `npm` on `PATH`; CI has Node 24 and runs it.
- (review round 1) new, macOS sandbox only: a fake `npm` first on `PATH`, in a folder without `node`, that prints `11.0.0` for `--version` and fails anything else:
  refused with `npm could not regenerate package-lock.json`, files `['package-lock.json']`, the fake's own line on stderr, origin unchanged, no worktree left.

Mutation: remove the Claude line from `conflictCandidates`; the first test fails.

## Smoke

None: no app code. `conflicts` is not run against GitHub: it writes. Its calls are covered by the fake `gh`.

## User guide and changelog

Nothing visible to the user.

## Manual steps for waldo

- **M1** (needed for the watch, not for landing): `brew install node@24`, change `node@22` to `node@24` in line 1 of `~/.zprofile`, and check in a new session that
  `npm -v` prints 11 or higher. Until then the watch asks about each PR whose `package-lock.json` conflicts.

## Files

Owns `tests/bumpMainMergeRule.test.ts`; edits the files of `edits.235`, each only for the rules above.

## Done when

README rules, the STATUS row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing needs SDK, CLI or Electron behaviour that is not recorded.
- [x] The smoke section touches nothing real.
