---
slice: 238
title: No auto-merge on bump PRs
depends: 228
owns.238: tests/bumpNoAutoMerge.test.ts
edits.238: scripts/lib/githubWatch.mjs, scripts/lib/bumpMerge.mjs, scripts/lib/bumpMerge.d.mts, scripts/bump-merge.mjs
---

# Slice 238: no auto-merge on bump PRs (makes 2601 hold in code)

Queued. Depends on: 228 (done). Decisions: 965, 2031, 2255, 2600, 2601, 2613, 2640, 2658. Written by Neo's spec session on 2026-12-24; answered by waldo on
2026-12-25.

## Goal

Decision 2601 says a bump PR is merged by the Dozer App through `bump-merge.yml`, "never auto-merge". The repo setting "Allow auto-merge" stays on for
collaborator PRs (2031), and the watch turns auto-merge on after waldo's approval (2255). Nothing guarantees that a bump PR never gets GitHub's
auto-merge: a bump PR with auto-merge on would land the moment its required check `ci-mac` is green, past the gates of 2602 that only the
workflow checks. After this slice the watch never turns it on for a bump PR, and the merge workflow refuses a bump PR that has it on. Out of scope:
auto-merge on any other PR; turning an auto-merge off that someone switched on by hand.

## Verified against the code (2026-12-24, origin/main 8756782)

| Fact | Where | Consequence |
|---|---|---|
| The watch's `merge auto` turns auto-merge on for every PR waldo approved on its head, if the author is trusted | `scripts/github-watch.mjs:894-929`, `scripts/lib/githubWatch.mjs:722-727` (`autoMergeReady`) | The rule names no bump exception. |
| A bump PR's author `app/github-actions` is not trusted there today, by accident of the login pattern | `scripts/github-watch.mjs:788` (`LOGIN_RE` has no `/`), `:809-821` (`trustedAuthor` returns false) | Today `merge auto` skips bump PRs, but only because of a regex; other paths (`fixablePr`, `conflicts`) do treat `BUMP_BOT` as trusted (`:1028`, `:1541`). |
| No code path of the repo enables auto-merge on a bump PR | `grep -rn -- "--auto" scripts .github` (only `merge auto` above) | What remains: waldo or a collaborator clicking "Enable auto-merge" on a bump PR, and a future edit of `trustedAuthor`. |
| `bump-merge.mjs` reads the PR but not `autoMergeRequest` | `scripts/bump-merge.mjs:49` (`--json author,baseRefName,headRefName,headRefOid,isCrossRepository,state,title`) | A bump PR with auto-merge on is judged as if it had none. |
| PR #220 (Claude 0.3.358) was merged by `app/dozer-for-waldo-dozer` with no auto-merge request | `gh pr view 220 --json mergedBy,autoMergeRequest` | The App path works; older bump PRs (#105, #3, #2) were merged by waldo. |
| The ruleset's only required check is `ci-mac` | ruleset 29719454 | Auto-merge would wait only for `ci-mac`, not for `windows`, `Build` or the bump gates (2628, 2638). |

## Behaviour

1. `scripts/lib/githubWatch.mjs` `autoMergeReady`: first line `if (pr.author === BUMP_BOT) return false`, with a comment that names decision 2601.
2. `scripts/bump-merge.mjs` `verdict`: `autoMergeRequest` added to the `--json` fields of its `gh pr view`; it reaches `mergeVerdict` through `...pr`.
3. `scripts/lib/bumpMerge.mjs` `mergeVerdict`: when `pr.autoMergeRequest` is neither null nor undefined, the reason
   `auto-merge is on; only the bump merge workflow merges a bump PR (decision 2601)`. The PR is then left to waldo, who turns it off.
4. `scripts/lib/bumpMerge.d.mts`: `PrFacts` gets `autoMergeRequest?: unknown`.

## Decisions

Follows 2031, 2255, 2601, 2613. Answered by waldo, 2026-12-25 ("all recommended"):

- **P1** (decision 2658) A guard in code: `autoMergeReady` refuses the bump bot by name, and the bump merge refuses a bump PR with auto-merge on. Rejected: one sentence
  in the skill (no guard against a click or a later code change); the workflow turning auto-merge off itself (one more write for the App, 2613); the repo
  setting off (breaks the collaborators' landing path of 2031 and 2255).

## Tests (Red first)

- `tests/bumpNoAutoMerge.test.ts`: `autoMergeReady` with author `app/github-actions`, approved on head, trusted `true`: returns false; the same PR by `PunkyGP`: true.
- same: `mergeVerdict` of a clean bump fixture (the shape of `tests/bumpMerge.test.ts`) with `autoMergeRequest: { enabledAt: '2026-12-24T00:00:00Z' }`: `ok` false, and its only reason is `auto-merge is on; only the bump merge workflow merges a bump PR (decision 2601)`.
- same: the same fixture with `autoMergeRequest: null`, and without the field: no such reason.
- same: `scripts/bump-merge.mjs verdict` against a fake gh whose `pr view` answers `autoMergeRequest` only when the `--json` list names it: the reason is in the output.
- `tests/bumpMerge.test.ts` and `tests/githubWatchActions.test.ts` pass unchanged.
- Mutation: remove the `BUMP_BOT` line from `autoMergeReady`; the first test fails (it passes `trusted: true`, so the login pattern no longer hides it).

## Smoke

None: no app change.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/bumpNoAutoMerge.test.ts`; edits `scripts/lib/githubWatch.mjs` (one line), `scripts/bump-merge.mjs` (one field), `scripts/lib/bumpMerge.mjs` (one reason), `scripts/lib/bumpMerge.d.mts` (one field).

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
