---
slice: 237
title: An autonomous route for an accepted Codex protocol diff
depends: 227, 228, 241
owns.237: tests/codexPinAccepted.test.ts
edits.237: scripts/lib/bumpMerge.mjs, scripts/lib/bumpMerge.d.mts, scripts/bump-merge.mjs, tests/bumpMerge.test.ts, tests/bumpAutopilotSkill.test.ts, .claude/skills/bump-autopilot/SKILL.md, .github/workflows/bump-gates.yml
---

# Slice 237: an autonomous route for an accepted Codex protocol diff (amends 2602, 2605)

Queued. Depends on: 227, 228 (done), 241 (the check compares the pinned text, so a pushed pin is proven equal to the binary's). Decisions: 2600-2602, 2605,
2613, 2615, 2636-2638, 2645-2648, 2656, 2657. Written by Neo's spec session on 2026-12-24; answered by waldo on 2026-12-25.

## Goal

A Codex bump whose generated protocol differs from the pin goes to waldo (2605). Today waldo then does every step himself: run `pin` on the bump
branch, push, and merge, because `bump-merge.yml` refuses any file outside `BUMP_FILES`, so a pushed `docs/codex-protocol/**` makes the PR unsafe
for the App. After this slice waldo reads the diff and approves the PR; the autopilot pins, pushes and starts the merge workflow. Out of scope: the diff
of the protocol itself; a Codex default that flips without a protocol change (24 Dec, Codex #68884) stays the job of probe D-16 (2648).

## Verified against the code (2026-12-24, origin/main 8756782)

| Fact | Where | Consequence |
|---|---|---|
| The file gate allows only `package.json`, `package-lock.json`, `src/main/codex/binary.ts`, `src/main/copilot/runtime.ts` (+ the re-read files on a Claude bump) | `scripts/lib/githubWatch.mjs:672` (`BUMP_FILES`); decision 2602, 2607 | A pushed pin makes the PR unsafe. |
| The content gate also checks `package.json` and the lock line by line | decision 2637, `scripts/lib/bumpMerge.mjs` | A pin commit must not touch those. |
| `pin` rewrites `docs/codex-protocol/` (VERSION, files.sha256, scope.json and the in-scope `.ts`) | `scripts/lib/codexProtocol.mjs:127-139` | The accepted change is a fixed set of paths. |
| `bump-codex-protocol` runs `check` on the PR head | `.github/workflows/bump-gates.yml:64-78` | After a pin push the gate re-runs and is green when the pin matches the binary. |
| The App and the operator never approve; waldo may | decision 2613 | waldo's approval can be the acceptance. |
| The protocol diff alone misses a default flip | decision 2648 (D-16 added for #68884) | Any route still needs `bump-codex-probe` green. |
| PR #179 (Codex 0.178.0 -> 0.180.0) went this manual way on 24 Dec: its files hold `docs/codex-protocol/{VERSION,files.sha256,scope.json}` and five `v2/*.ts`, and `waldo1001` merged it | `gh pr view 179 --json mergedBy,files` | The case this slice is about happened on the day of the lessons. |
| A push dismisses waldo's approval: the ruleset has `dismiss_stale_reviews_on_push: true`. On #139 the review 6456261775 of `waldo1001` is now `DISMISSED` with its `commit_id` unchanged, and the event `review_dismissed` holds `{"review_id":6456261775,"state":"approved","dismissal_commit_id":"5422c9e..."}`, the pushed head | `gh api repos/waldo1001/waldo.Dozer/rulesets/29719454`, `gh api .../pulls/139/reviews`, `gh api .../issues/139/events` (2026-12-25) | After the pin push the approval of the parent is never `APPROVED` any more. The gate must read an approval that the pin commit itself dismissed as an approval. |
| The verdict job already reads the PR's events, with `pull-requests: read` | `scripts/bump-merge.mjs:75`, `.github/workflows/bump-merge.yml` (job `verdict`) | Reviews and events need no new permission. |
| `gh pr view <n> --json reviews` gives `author.login`, `state` and `commit.oid` per review | `gh pr view 139 --json reviews` (2026-12-25) | The autopilot reads the approval without `gh api`. |
| A head with a comment of the merge workflow is `left` and nothing is started for it | `.claude/skills/bump-autopilot/SKILL.md` step 1 | The pin route must be named there as the one exception. |
| A test holds the autopilot to its helper commands and to `git fetch` and `git ls-remote` | `tests/bumpAutopilotSkill.test.ts` | It gets the commands of rule 5 in the same change. |

## Behaviour

1. `scripts/lib/bumpMerge.mjs`: `export const PIN_DIR = 'docs/codex-protocol/'` and the pure function
   `acceptedPinRefusal({ provider, headParents, headFiles, pinVersion, binaryVersion, approvedParent })`. It returns `null` or the first reason of:
   - `provider` is not `codex`: `only a codex bump may change docs/codex-protocol/`;
   - `headParents.length !== 1`: `the pin commit is not a commit with one parent`;
   - a file of `headFiles` outside `PIN_DIR`: `the pin commit also changes <files, comma separated>`; no file at all: `the pin commit changes no file`;
   - `pinVersion !== binaryVersion`, or one is null: `docs/codex-protocol/VERSION is <pinVersion>, PINNED_CODEX_VERSION is <binaryVersion>`;
   - `approvedParent` is not true: `waldo did not approve the commit before the pin`.
2. `scripts/lib/bumpMerge.mjs`: the pure function `approvedBeforePin({ reviews, dismissals, parent, head })`. A review with state `DISMISSED` counts as `APPROVED` only when a
   dismissal has its id, `state` `approved` and `dismissal_commit_id === head`: then the pin push, and nothing else, dismissed it. The reviews read that way go through
   `approvedOnHead(reviews, STATUS_CREATOR, parent)` of `scripts/lib/githubWatch.mjs`. A review waldo dismissed by hand, or that another push dismissed, stays dismissed.
3. `mergeVerdict`: on a codex bump the files under `PIN_DIR` are not refused by the file list; instead `acceptedPinRefusal` with `pr.pin` is asked once and its reason
   is added (`pr.pin` missing: `the pin commit was not read`). On a claude or copilot bump they stay refused as today. The gates `bump-codex-protocol` and
   `bump-codex-probe` on the head stay required (2638), so the pushed pin is compared with the binary.
4. `scripts/bump-merge.mjs` `verdict`: only when a file of the PR is under `docs/codex-protocol/` and the provider is codex, it reads `repos/{owner}/{repo}/commits/<sha>`
   (parents, files with `previous_filename`), `docs/codex-protocol/VERSION` at the head (trimmed), `PINNED_CODEX_VERSION` from the head's `src/main/codex/binary.ts`,
   `repos/{owner}/{repo}/pulls/<n>/reviews` and the `review_dismissed` events of `repos/{owner}/{repo}/issues/<n>/events` (a call of its own), and sets `facts.pin`.
   All reads, all paginated lists through `list`.
5. `.claude/skills/bump-autopilot/SKILL.md`, new section `### 3c. Codex only: the protocol diff waldo accepted`. Step 1 of the skill names it as the one exception to "a judged and
   refused head is `left`". A Codex PR takes it when all of this holds:
   - `node scripts/bump-merge.mjs verdict --pr <n>` gives exactly one reason, `bump-codex-protocol not green on <sha>` (so the content gate and every other check hold, decision 2637);
   - `gh pr view <n> --json headRefOid,reviews`: the newest review of `waldo1001` that is not `COMMENTED` or `PENDING` is `APPROVED` with `commit.oid` equal to that `<sha>`.

   Then, `<wt>` being `../waldo.Dozer-wt/pin-<to>` and `<to>` the version in the branch name:

```
git fetch origin <branch>
git worktree add --track -b pin-<to> <wt> origin/<branch>
git -C <wt> rev-parse HEAD
npm ci --prefix <wt>
node <wt>/scripts/codex-protocol.mjs pin
git -C <wt> add docs/codex-protocol
git -C <wt> status --porcelain
git -C <wt> commit -m "Codex protocol pin <to>"
git -C <wt> -c core.hooksPath=/dev/null push --force-with-lease=refs/heads/<branch>:<sha> origin HEAD:refs/heads/<branch>
```

   `rev-parse` must print `<sha>`; `status` must list only files under `docs/codex-protocol/`, and at least one; otherwise `left`, and nothing is pushed. A refused push is
   `left`. The push starts the workflows by itself. Then 3b with the new head. The worktree stays. A Codex PR that waldo did not approve stays `left`.
6. The same skill, "Hard rules": its writes get "the one commit of 3c on a Codex bump branch, only in `docs/codex-protocol/`, after waldo's approval (decision 2656)"; the
   lease of 3c is no force push: its commit is a child of the leased head. Step 2: exit 13 of `ci release` is also expected on a Codex PR whose head holds the pin.
7. `.github/workflows/bump-gates.yml`, the comment above `bump-codex-protocol`: `# A difference in the pinned protocol files sends the PR to waldo: he approves the PR to accept the diff, and the autopilot pins it (decisions 2605, 2656, slice 237).`

## Interfaces

```ts
// scripts/lib/bumpMerge.d.mts (additions)
export interface PinFacts { headParents: string[]; headFiles: string[]; pinVersion: string | null; binaryVersion: string | null; approvedParent: boolean }
// PrFacts gets: pin?: PinFacts | null
export const PIN_DIR: string
export function acceptedPinRefusal(input: PinFacts & { provider: Provider | null }): string | null
export function approvedBeforePin(input: {
  reviews: { id: number; login: string; state: string; commit_id: string; submitted_at: string }[]
  dismissals: { review_id: number; state: string; dismissal_commit_id: string | null }[]
  parent: string
  head: string
}): boolean
```

## Decisions

Follows 2600-2602, 2605, 2613, 2637, 2638, 2648. Answered by waldo, 2026-12-25 ("all recommended"):

- **P1** (decision 2656) waldo accepts the diff with an approval of the PR on its head; the autopilot pins, pushes one commit and starts `bump-merge.yml`. Rejected:
  everything by waldo, as today; a reviewer that accepts instead of waldo (a protocol diff is exactly where Codex changed something Dozer depends on).
- **P2** (decision 2657) The gate allows `docs/codex-protocol/**` only when all of this holds: the PR is a Codex bump (`agents/codex-*`); waldo's newest review that is
  not a comment is an approval of the commit that is the parent of the head; the head has that one parent and changes only paths under `docs/codex-protocol/`;
  `docs/codex-protocol/VERSION` on the head equals `PINNED_CODEX_VERSION` on the head; `bump-codex-protocol` and `bump-codex-probe` are green on the head.
  Anything else stays refused.

How P2 is read (a fact found on 2026-12-25, not a new choice): the pin push itself dismisses that approval (see the table), so an approval that exactly the head commit dismissed
is still "an approval of the parent". Without rule 2 the condition could never hold.

## Tests (Red first)

- `tests/codexPinAccepted.test.ts`: `acceptedPinRefusal` with a one-parent head changing only `docs/codex-protocol/VERSION` and `docs/codex-protocol/files.sha256`, versions equal, approved parent: returns `null`.
- same: head also changes `package.json`: returns `the pin commit also changes package.json`.
- same: a two-parent head (a merge): returns `the pin commit is not a commit with one parent`.
- same: `approvedParent` false: returns `waldo did not approve the commit before the pin`.
- same: `VERSION` `0.178.0`, binary `0.180.0`: returns a reason naming both versions.
- same: provider `claude`: returns `only a codex bump may change docs/codex-protocol/`.
- same: `approvedBeforePin` with an `APPROVED` review of `waldo1001` on the parent: true; the same review on the head: false; by `someone-else`: false.
- same: a `DISMISSED` review on the parent with a dismissal `{ state: 'approved', dismissal_commit_id: head }`: true; with another commit, with `null`, or without a dismissal: false.
- same: an approval of the parent followed by a newer `CHANGES_REQUESTED`: false.
- `tests/bumpMerge.test.ts`: `mergeVerdict` of a green Codex bump with `docs/codex-protocol/VERSION` in its files and a good `pin`: `ok` true; without `pin`: the reason `the pin commit was not read`; the same file on a Claude bump: refused as today.
- same: the command line against the fake gh with the four new routes: `verdict` prints `ok` true for that PR, and asks none of them for a PR without a pin file.
- `tests/bumpAutopilotSkill.test.ts`: the allowed `git` and `node` commands get exactly those of rule 5; the push holds `--force-with-lease=refs/heads/<branch>:<sha>`, and no other push is in the skill.
- Mutation: drop the parent-count check of `acceptedPinRefusal`; the two-parent test fails.

## Smoke

No app launch. `node scripts/bump-merge.mjs verdict --pr 179` (merged, read-only) prints a verdict with `the PR is not open (MERGED)` and exits 0, not an error. Manual step for waldo:
the next Codex bump with a protocol diff: approve it, and read the autopilot's report.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/codexPinAccepted.test.ts`; edits `scripts/lib/bumpMerge.mjs`, `scripts/lib/bumpMerge.d.mts`, `scripts/bump-merge.mjs`, `tests/bumpMerge.test.ts`, `tests/bumpAutopilotSkill.test.ts`, `.claude/skills/bump-autopilot/SKILL.md`, a comment in `.github/workflows/bump-gates.yml`.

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
