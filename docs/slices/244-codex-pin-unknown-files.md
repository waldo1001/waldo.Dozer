---
slice: 244
title: Codex protocol pin: unknown files, a second approval, a second attempt
depends: 235, 237, 241
owns.244: tests/codexPinUnknownFiles.test.ts
edits.244: scripts/lib/codexProtocol.mjs, scripts/lib/codexProtocol.d.mts, scripts/lib/bumpMerge.mjs, scripts/lib/bumpMerge.d.mts, scripts/bump-merge.mjs, .claude/skills/bump-autopilot/SKILL.md, .claude/skills/dozer-slice/SKILL.md, tests/codexPinAccepted.test.ts, tests/bumpMerge.test.ts, tests/bumpAutopilotSkill.test.ts
---

# Slice 244: the Codex protocol pin after slice 237 (amends decision 2657)

Queued. Depends on: 235 (it edits the same skill), 237, 241 (done). Decisions: 2605, 2615, 2637, 2655-2657, 2668, 2669, 2687-2690.
Written with waldo on 2026-12-27, from the review of slice 237. Best on main before the next Codex bump that changes the protocol.

## Goal

A file that does not belong to the pin can no longer reach main through `docs/codex-protocol/`. waldo's approval of the pin commit counts like his
approval of the commit before it, so approving twice does no harm. A run that stopped halfway no longer blocks the next attempt. Out of scope: an
approval withdrawn between verdict and merge, an approval the watch carried over its own merge (decision 2323), the text of `VERSION`,
`files.sha256` and `scope.json` beyond what is checked today.

## Verified against the code (2026-12-27, origin/main e070948e)

| Fact | Where (file:line, command) | Consequence |
|---|---|---|
| `check` reads only the files that `scope.json` lists | `scripts/lib/codexProtocol.mjs`, `check` (`pinned.files`) | Any other file in the folder passes unseen. |
| The gate allows every path under `docs/codex-protocol/` in the pin commit | `scripts/lib/bumpMerge.mjs`, `acceptedPinRefusal` (`f.startsWith(PIN_DIR)`) | The green check is what must refuse it. |
| The gate wants `bump-codex-protocol` green on the head, and that job runs `check` | `REQUIRED_JOBS.codex` in `scripts/lib/bumpMerge.mjs`, `.github/workflows/bump-gates.yml` | A red `check` stops the merge; the gate needs no rule of its own. |
| On a PR that is not a bump the job `codex-protocol` runs the same `check` | `.github/workflows/bump-gates.yml`, decision 2654 | Both kinds of PR are covered. |
| The folder holds 246 files: the 243 of `scope.json`, `VERSION`, `files.sha256` and `scope.json` | `git ls-tree -r` against `scope.json`: no other file, none missing | `check` stays green on main. |
| A path that `scope.json` lists but the generator does not make is already red | `compareTrees` and `pinnedTextProblems` in `check` | The list of `scope.json` can be trusted as the list of known files. |
| `.DS_Store` is ignored by git | `.gitignore:5` | It cannot be in a commit; locally it must not turn `check` red. |
| The landing step answers every red `the protocol changed` with `codex-protocol.mjs pin` | `.claude/skills/dozer-slice/SKILL.md` step 7.4 | `pin` does not help against an unknown file; the step needs a sentence for it. |
| `pin` removes a file only when the old `scope.json` lists it | `writePin` | It leaves an unknown file alone, as P1 wants. |
| `approvedBeforePin` accepts only an approval of the parent; a newer approval of the head makes it false | `scripts/lib/bumpMerge.mjs`, `approvedBeforePin`; `tests/codexPinAccepted.test.ts` (`not one of the head`) | An approval too many blocks the bump today. |
| A head that the merge workflow refused is `left`, "except the Codex PR of 3c" | `.claude/skills/bump-autopilot/SKILL.md` step 1 | An approval given after a refusal needs a case in 3c. |
| The branch and worktree of a pin are `pin-<to>` | same file, 3c | A second attempt fails at `git worktree add`. |

## Behaviour

1. **`unknownPinFiles`, `scripts/lib/codexProtocol.mjs`** (new, pure). From the paths in the pin folder (relative, with `/`) and the `files` of the pin's
   `scope.json`: every path that is not in `files` and is not `VERSION`, `files.sha256` or `scope.json`, sorted. A path whose last part is `.DS_Store` is left out.
2. **`check`, same file.** The paths are `filesUnder(deps.pinDir)`. A result that is not empty makes `check` exit 1, also when nothing else changed, and gives the list
   `unknown files` after `pinned text`, in the log and in the step summary. Each path is written as `JSON.stringify(path).slice(1, -1)`, so a line break in a
   name cannot start a line of its own. The first line stays `codex-protocol: the protocol changed (<from> -> <to>)`.
3. **`pin` does not change.** It never removes an unknown file; a person looks at it and removes it.
4. **`approvedForPin`, `scripts/lib/bumpMerge.mjs`**, replaces `approvedBeforePin` (same input). True when waldo's newest review that is not a comment is an approval
   of `parent` (one that exactly `head` dismissed still counts, as today) or an approval of `head`. A request for changes, or a dismissal by hand, after it makes it false.
5. **The fact `approvedParent` becomes `approved`** in `acceptedPinRefusal`, `PinFacts` and `scripts/bump-merge.mjs`. The reason
   `waldo did not approve the commit before the pin` becomes `waldo approved neither the pin commit nor the commit before it`. Every other rule of 2657 stays.
6. **`.claude/skills/bump-autopilot/SKILL.md`, 3c, names.** `<sha7>` is the first 7 characters of `<sha>`; `<wt>` is `../waldo.Dozer-wt/pin-<to>-<sha7>` and the branch
   `pin-<to>-<sha7>`: `git worktree add --track -b pin-<to>-<sha7> <wt> origin/<branch>`. When that command fails because the branch or the folder exists, an earlier run
   stopped on this same commit: `left`, with that reason.
7. **The same step, after the push.** The sentence that ends in `that this is expected, and that he must not approve again` ends in
   `that this is expected, and that he need not approve again (an approval of the pin commit counts too)`.
8. **The same step, new last paragraph:**

   ```
   A Codex PR whose head already holds a pin commit and that step 1 found refused goes to 3b again when `node scripts/bump-merge.mjs verdict --pr <n>`
   gives `ok` true and the newest review of `waldo1001` that is not `COMMENTED` or `PENDING` is `APPROVED` with `commit.oid` equal to its `sha`: waldo
   approved the pin commit after the refusal. Nothing is pinned or pushed for it.
   ```

9. **`docs/DEVELOPMENT.md`**, the paragraph `Accepted Codex protocol diff (slice 237`: `do not approve again` becomes `there is no need to approve again, and doing it does no harm (slice 244)`.
10. **`.claude/skills/dozer-slice/SKILL.md`, step 7.4**, after the sentence on `codex-protocol.mjs pin`: `When the log lists `unknown files:`, `pin` does not remove them: remove a file your own slice
    added and push; for any other file report `landing failed: codex-protocol on PR <url>` and stop.`

## Interfaces

```ts
// scripts/lib/codexProtocol.d.mts
/** The paths of the pin folder that are not part of the pin, sorted. */
export function unknownPinFiles(paths: string[], files: string[]): string[]

// scripts/lib/bumpMerge.d.mts: PinFacts.approvedParent is renamed to `approved: boolean`; approvedBeforePin to approvedForPin, same input, same `boolean`.
```

## Decisions

Follows 2605, 2615, 2637, 2655, 2656, 2668, 2669. Answered by waldo, 2026-12-27:

- **P1** (decision 2687; amends 2657) A file under `docs/codex-protocol/` that is not `VERSION`, `files.sha256`, `scope.json` or listed in `scope.json` makes `codex-protocol.mjs check` red, on every PR.
  `pin` only leaves it. Rejected: `pin` removes it (a file someone placed there would go unseen).
- **P2** (decision 2688; amends 2657) waldo's approval of the pin commit counts, also when he never approved the commit before it. Rejected: only on top of that approval.
- **P3** (decision 2689) Branch and worktree of a pin carry the short commit id, `pin-<to>-<sha7>`; a second attempt on the same commit stays with waldo. Rejected: leaving the name.
- **P4** (decision 2690) An approval of the pin commit that comes after the merge workflow refused that head sends the PR to 3b again (rule 8); without it P2 would hold only before the first verdict.

## Tests (Red first)

`tests/codexPinUnknownFiles.test.ts` (new):

- `unknownPinFiles(['VERSION', 'files.sha256', 'scope.json', 'v2/A.ts'], ['v2/A.ts'])`: `[]`.
- with `CLAUDE.md`, `v2/B.ts` and `v2/VERSION` added: `['CLAUDE.md', 'v2/B.ts', 'v2/VERSION']`; with `.DS_Store` and `v2/.DS_Store` added: nothing more.
- the repo's own pin folder against its `scope.json`: `[]`.
- not on Windows (the fake `/bin/sh` binary of `tests/codexProtocolPinnedText.test.ts`): a temp pin made by `pin`, plus `CLAUDE.md`: `check` exits 1, the log and the step summary hold `unknown files:\n  CLAUDE.md`;
  after a second `pin` the file is still there and `check` still exits 1; without the file `check` exits 0.
- not on Windows: a file named `a\nb.md` is written on one line, as `a\\nb.md`.

`tests/codexPinAccepted.test.ts` (existing), with the new names:

- `approvedForPin`: an approval of the head alone is true; an approval of the parent that the head dismissed, then one of the head, is true; an approval of the head, then `CHANGES_REQUESTED` or `DISMISSED`, is false; an
  approval of a third commit is false; one of the head by another login is false.
- `acceptedPinRefusal` with `approved: false`: `waldo approved neither the pin commit nor the commit before it`.

`tests/bumpMerge.test.ts` (existing): the new reason text in its two places; new, on the command line against the fake `gh`: a review of the head and none of the parent gives `ok: true`.

`tests/bumpAutopilotSkill.test.ts` (existing): `PIN_GIT` with the new branch name; the test `tells waldo not to approve again` becomes `tells waldo that he need not approve again` with the sentence of rule 7; new: 3c holds the
paragraph of rule 8, and `Nothing is pinned or pushed for it`.

`tests/codexPinUnknownFiles.test.ts` also reads the dozer-slice skill and finds the sentence of rule 10.

Mutation: in `check`, leave the unknown files out of the condition for exit 0; the test with `CLAUDE.md` in a temp pin fails.

## Smoke

No app launch. `node scripts/codex-protocol.mjs check` in the worktree exits 0. With an empty `docs/codex-protocol/x.md` added it exits 1 and names `x.md`; remove that file again before the commit.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/codexPinUnknownFiles.test.ts`; edits the files of `edits.244`, and `docs/DEVELOPMENT.md` (rule 9 and its own log line).

## Done when

README rules, the STATUS row, the review by `dozer-reviewer`, then land. This PR changes `scripts/lib/codexProtocol.mjs`, so the check `codex-protocol` must be green too (dozer-slice step 7.4).

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing needs SDK, CLI or Electron behaviour that is not recorded.
- [x] The smoke section touches nothing real.
