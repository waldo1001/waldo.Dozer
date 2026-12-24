---
slice: 237
title: Proposal: an autonomous route for an accepted Codex protocol diff
owns.237: tests/codexPinAccepted.test.ts
edits.237: scripts/lib/bumpMerge.mjs, scripts/bump-merge.mjs, tests/bumpMerge.test.ts, .claude/skills/bump-autopilot/SKILL.md, .github/workflows/bump-gates.yml
---

# Slice 237: an autonomous route for an accepted Codex protocol diff (proposal; amends 2602, 2605)

**Proposal: waldo decides P1 (and P2 for option B) before anything is built.** The STATUS row is `proposal`, which `/dev-loop` never starts.

Queued. Depends on: 227, 228 (done), 241 (the check compares the pinned text, so a pushed pin is proven equal to the binary's). Decisions: 2600-2602, 2605, 2613, 2615, 2636, 2637, 2645-2648.

## Goal

A Codex bump whose generated protocol differs from the pin goes to waldo (2605). Today waldo then does every step himself: run `pin` on the bump
branch, push, and merge, because `bump-merge.yml` refuses any file outside `BUMP_FILES`, so a pushed `docs/codex-protocol/**` makes the PR unsafe
for the App. This proposal keeps the judgement with waldo (or a reviewer) and takes the mechanical steps off him. Out of scope: the diff of the
protocol itself; a Codex default that flips without a protocol change (24 Dec, Codex #68884) stays the job of probe D-16 (2648).

## Verified against the code (2026-12-24, origin/main 8756782)

| Fact | Where | Consequence |
|---|---|---|
| The file gate allows only `package.json`, `package-lock.json`, `src/main/codex/binary.ts`, `src/main/copilot/runtime.ts` (+ the re-read files on a Claude bump) | `scripts/lib/githubWatch.mjs:672` (`BUMP_FILES`); decision 2602, 2607 | A pushed pin makes the PR unsafe. |
| The content gate also checks `package.json` and the lock line by line | decision 2637, `scripts/lib/bumpMerge.mjs` | A pin commit must not touch those. |
| `pin` rewrites `docs/codex-protocol/` (VERSION, files.sha256, scope.json and the in-scope `.ts`) | `scripts/lib/codexProtocol.mjs:127-139` | The accepted change is a fixed set of paths. |
| `bump-codex-protocol` runs `check` on the PR head | `.github/workflows/bump-gates.yml:64-78` | After a pin push the gate re-runs and is green when the pin matches the binary. |
| The App and the operator never approve; waldo may | decision 2613 | waldo's approval can be the acceptance. |
| The protocol diff alone misses a default flip | decision 2648 (D-16 added for #68884) | Any route still needs `bump-codex-probe` green. |
| PR #179 (Codex 0.178.0 -> 0.180.0) went this manual way on 24 Dec: its files hold `docs/codex-protocol/{VERSION,files.sha256,scope.json}` and five `v2/*.ts`, and `waldo1001` merged it | `gh pr view 179 --json mergedBy,files` | The case this proposal is about happened on the day of the lessons. |

## P1 (open, waldo decides): who accepts the diff, and who does the rest?

| Option | What happens | Cost |
|---|---|---|
| A. waldo, as today | No change; the decision 2605 path stays fully manual. The proposal ends here. | Each protocol diff costs waldo the pin, the push and the merge. |
| **B. waldo accepts, the operator and the App do the rest (Recommended)** | waldo reads the diff in the `bump-codex-protocol` summary and approves the PR on its head (an approval, 2613 allows him). The autopilot then runs `node scripts/codex-protocol.mjs pin` in a worktree of the bump branch, pushes one commit `Codex protocol pin <version>` that changes only `docs/codex-protocol/**`, and starts `bump-merge.yml`. The gate allows `docs/codex-protocol/**` on a Codex bump only when P2's conditions hold. | One new autopilot write (a pin push, like the re-read's push of 2607); the gate grows one rule. waldo's part is one approval. |
| C. A reviewer accepts | Like the Claude re-read (2606): `dozer-reviewer` (Opus) reads the protocol diff against `src/main/codex/**` and `src/main/sessions/codex/**`; LAND posts a status `dozer/codex-protocol` (by `waldo1001`, as 2625), and the autopilot pins and merges as in B. | Fully autonomous; but a protocol diff is exactly the case where Codex changed something Dozer depends on, and the 24 Dec lesson was that such changes are subtle. |

## P2 (option B, open): when may the gate allow `docs/codex-protocol/**`?

Recommended, all of: the PR is a Codex bump (`agents/codex-*`); waldo's newest review that is not a comment is an approval of the commit that is the
**parent** of the head (`approvedOnHead` of `scripts/lib/githubWatch.mjs:729`, applied to `head^`); the head commit has that one parent and changes only
paths under `docs/codex-protocol/`; `docs/codex-protocol/VERSION` on the head equals `PINNED_CODEX_VERSION` of `src/main/codex/binary.ts` on the head;
`bump-codex-protocol` and `bump-codex-probe` are green on the head (2638). Anything else stays refused as today.

## Behaviour (P1 B, to be confirmed)

1. `scripts/lib/bumpMerge.mjs`: new pure function `acceptedPinRefusal({ provider, files, headParents, headFiles, pinVersion, binaryVersion, approvedParent })` returns `null` or a reason string; the file gate calls it for files under `docs/codex-protocol/`.
2. `scripts/bump-merge.mjs`: reads the head's parents and files, the two versions and waldo's reviews (read-only `gh api .../pulls/<n>/reviews`).
3. `.claude/skills/bump-autopilot/SKILL.md`: a Codex bump `left` for `bump-codex-protocol` and approved by waldo on its head gets the pin route: worktree, `pin`, one commit, `git push` with a lease on the head it read, then step 3b.
4. `.github/workflows/bump-gates.yml` comment at `bump-codex-protocol`: "waldo approves the PR to accept the diff; the autopilot pins it (slice 237)".

## Decisions

Follows 2600-2602, 2605, 2613, 2637, 2638, 2648. P1 and P2 above are open.

## Tests (P1 B)

- `tests/codexPinAccepted.test.ts`: `acceptedPinRefusal` with a one-parent head changing only `docs/codex-protocol/VERSION` and `docs/codex-protocol/files.sha256`, versions equal, approved parent: returns `null`.
- same: head also changes `package.json`: returns a reason naming `package.json`.
- same: approval on the head, not on the parent: returns `waldo did not approve the commit before the pin`.
- same: `VERSION` `0.178.0`, binary `0.180.0`: returns a reason naming both versions.
- same: a Claude bump with a `docs/codex-protocol/` file: refused.
- Mutation: drop the parent-count check; a new test with a two-parent head (a merge) passes wrongly and fails.

## Smoke

None locally; manual step for waldo: the next Codex bump with a protocol diff, approve it, and read the autopilot's report.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/codexPinAccepted.test.ts`; edits `scripts/lib/bumpMerge.mjs`, `scripts/bump-merge.mjs`, `tests/bumpMerge.test.ts` (fixtures), `.claude/skills/bump-autopilot/SKILL.md`, a comment in `.github/workflows/bump-gates.yml`.

## Done when

waldo has answered P1 (and P2); the README rules, the STATUS row, `dozer-reviewer` LAND, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path.
- [x] Every behaviour has the literal strings it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command.
- [x] Every test is one line; the mutation names the test it breaks.
- [ ] Every choice is a `P<n>` with waldo's answer. **P1 and P2 are open: this is a proposal.**
- [x] Nothing needs SDK or CLI behaviour.
- [x] The smoke section touches nothing real.
