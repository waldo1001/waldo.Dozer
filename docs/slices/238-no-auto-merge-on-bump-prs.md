---
slice: 238
title: Proposal: no auto-merge on bump PRs
owns.238: tests/bumpNoAutoMerge.test.ts
edits.238: scripts/lib/githubWatch.mjs, scripts/lib/bumpMerge.mjs, scripts/bump-merge.mjs
---

# Slice 238: no auto-merge on bump PRs (proposal; makes 2601 hold in code)

**Proposal: waldo decides P1 before anything is built.** The STATUS row is `proposal`, which `/dev-loop` never starts.

Queued. Depends on: 228 (done). Decisions: 965, 2031, 2255, 2600, 2601, 2613, 2640.

## Goal

Decision 2601 says a bump PR is merged by the Dozer App through `bump-merge.yml`, "never auto-merge". The repo setting "Allow auto-merge" stays on for
collaborator PRs (2031), and the watch turns auto-merge on after waldo's approval (2255). Nothing guarantees that a bump PR never gets GitHub's
auto-merge: a bump PR with auto-merge on would land the moment its required check `ci-mac` is green, past the gates of 2602 that only the
workflow checks. This proposal closes that path. Out of scope: auto-merge on any other PR.

## Verified against the code (2026-12-24, origin/main 8756782)

| Fact | Where | Consequence |
|---|---|---|
| The watch's `merge auto` turns auto-merge on for every PR waldo approved on its head, if the author is trusted | `scripts/github-watch.mjs:894-929`, `scripts/lib/githubWatch.mjs:722-727` (`autoMergeReady`) | The rule names no bump exception. |
| A bump PR's author `app/github-actions` is not trusted there today, by accident of the login pattern | `scripts/github-watch.mjs:788` (`LOGIN_RE` has no `/`), `:809-821` (`trustedAuthor` returns false) | Today `merge auto` skips bump PRs, but only because of a regex; other paths (`fixablePr`, `conflicts`) do treat `BUMP_BOT` as trusted (`:1028`, `:1541`). |
| No code path of the repo enables auto-merge on a bump PR | `grep -rn -- "--auto" scripts .github` (only `merge auto` above) | What remains: waldo or a collaborator clicking "Enable auto-merge" on a bump PR, and a future edit of `trustedAuthor`. |
| `bump-merge.mjs` reads the PR but not `autoMergeRequest` | `scripts/bump-merge.mjs:49` (`--json author,baseRefName,headRefName,headRefOid,isCrossRepository,state,title`) | A bump PR with auto-merge on is judged as if it had none. |
| PR #220 (Claude 0.3.358) was merged by `app/dozer-for-waldo-dozer` with no auto-merge request | `gh pr view 220 --json mergedBy,autoMergeRequest` | The App path works; older bump PRs (#105, #3, #2) were merged by waldo. |
| The ruleset's only required check is `ci-mac` | ruleset 29719454 | Auto-merge would wait only for `ci-mac`, not for `windows`, `Build` or the bump gates (2628, 2638). |

Note for waldo: Neo's brief says "turn off the old auto-merge on bump PRs"; the code shows none enabled by a script today. If an auto-merge was seen on
a bump PR on 24 Dec, it was enabled by hand, and P1 B also covers that case.

## P1 (open, waldo decides)

| Option | What happens | Cost |
|---|---|---|
| A. Document only | One sentence in the github-watch skill: never auto-merge a bump PR. | No guard against a click or a later code change. |
| **B. Guard in code (Recommended)** | `autoMergeReady` returns false for `BUMP_BOT` explicitly (not by regex). `bump-merge.mjs` reads `autoMergeRequest` and, when it is set on a bump PR, refuses with the reason `auto-merge is on; only the bump merge workflow merges a bump PR (decision 2601)` and leaves the PR to waldo. | Two small code changes and tests. A bump with auto-merge on stops until waldo turns it off. |
| C. B, and the workflow turns it off | As B, but `bump-merge.yml` runs `gh pr merge --disable-auto` with the App token before judging. | The App gets one more write it does not have today (2613 lists what it may do); not needed when B refuses. |
| D. Repo setting off | waldo turns "Allow auto-merge" off. | Breaks the collaborator landing path of 2031 and 2255. |

## Behaviour (P1 B, to be confirmed)

1. `scripts/lib/githubWatch.mjs` `autoMergeReady`: first line `if (pr.author === BUMP_BOT) return false`.
2. `scripts/bump-merge.mjs`: `autoMergeRequest` added to the `--json` fields of line 49 and passed into the verdict.
3. `scripts/lib/bumpMerge.mjs` verdict: `pr.autoMergeRequest` not null adds the reason `auto-merge is on; only the bump merge workflow merges a bump PR (decision 2601)`.

## Decisions

Follows 2031, 2255, 2601, 2613. P1 above is open.

## Tests (P1 B)

- `tests/bumpNoAutoMerge.test.ts`: `autoMergeReady` with author `app/github-actions`, approved on head, trusted `true`: returns false.
- same: the bump-merge verdict of a clean bump fixture with `autoMergeRequest: { enabledAt: '2026-12-24T00:00:00Z' }` has the reason `auto-merge is on; only the bump merge workflow merges a bump PR (decision 2601)`.
- same: the same fixture with `autoMergeRequest: null` has no such reason.
- Mutation: remove the `BUMP_BOT` line from `autoMergeReady`; the first test fails (it passes `trusted: true`, so the regex no longer hides it).

## Smoke

None: no app change.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/bumpNoAutoMerge.test.ts`; edits `scripts/lib/githubWatch.mjs` (one line), `scripts/bump-merge.mjs` (one field), `scripts/lib/bumpMerge.mjs` (one reason).

## Done when

waldo has answered P1; the README rules, the STATUS row, `dozer-reviewer` LAND, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path.
- [x] Every behaviour has the literal strings it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command.
- [x] Every test is one line; the mutation names the test it breaks.
- [ ] Every choice is a `P<n>` with waldo's answer. **P1 is open: this is a proposal.**
- [x] Nothing needs SDK or CLI behaviour.
- [x] The smoke section touches nothing real.
