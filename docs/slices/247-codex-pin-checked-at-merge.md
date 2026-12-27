---
slice: 247
title: Codex protocol pin: the merge step reads git's own file list
depends: 244
owns.247: tests/codexPinTree.test.ts
edits.247: scripts/lib/codexProtocol.mjs, scripts/lib/bumpMerge.mjs, scripts/lib/bumpMerge.d.mts, scripts/bump-merge.mjs, .claude/skills/bump-autopilot/SKILL.md, tests/codexPinAccepted.test.ts, tests/bumpMerge.test.ts, tests/bumpAutopilotSkill.test.ts, tests/codexPinUnknownFiles.test.ts, tests/codexProtocol.test.ts, tests/codexProtocolPinnedText.test.ts
---

# Slice 247: the merge step reads git's own file list of the Codex pin (amends decision 2687)

Queued. Depends on: 244 (done). Runs beside 248. Decisions: 2602, 2637, 2656, 2657, 2687-2690, 2704-2707.
Written with waldo on 2026-12-27, from the review of slice 244. Best on main before the next Codex bump that changes the protocol.

## Goal

Nothing foreign under `docs/codex-protocol/` can merge by itself any more, also not a nested repo, a link, a name that differs only in upper or lower case, or a
`.DS_Store`, and also not from a branch that was cut from an older main. waldo gets the newest reason when a merge is refused twice, and every name shows in the output of
the check. Out of scope: `codex-protocol.mjs check` on the disk stays as it is (a normal PR with such an entry waits for waldo's approval anyway); an old `check` on an old
branch that misses anything other than a foreign entry; the comment of `bump-merge.yml` stays one per head.

## Verified against the code (2026-12-27, origin/main fdfe2336)

| Fact | Where (file:line, command) | Consequence |
|---|---|---|
| `check` lists the pin folder from the disk | `scripts/lib/codexProtocol.mjs:86`, `:189` (`filesUnder`) | An empty folder (a submodule that is not checked out) has no file, and two names that differ only in case are one file on a case-insensitive disk. |
| `unknownPinFiles` leaves `.DS_Store` out | same file, `unknownPinFiles` | A forced `.DS_Store` in a commit passes. The review of 244 committed all three forms in a temp repo; `check` exited 0. |
| `bump-codex-protocol` checks out the PR's head | `.github/workflows/bump-gates.yml:65-79` (`ref: head.sha`) | A bump branch from an older main runs the older `check`. |
| `bump-merge.yml` runs `verdict` from a checkout without `ref`, on a `workflow_dispatch` | `.github/workflows/bump-merge.yml:35-48`; the autopilot starts it without `--ref` (3b.3) | The verdict runs main's code. Rule 2 belongs there. |
| `verdict` reads the pin commit only for a Codex bump whose files touch `docs/codex-protocol/` | `scripts/bump-merge.mjs`, `verdict` (`facts.pin`) | The new read goes in the same block. |
| GitHub's compare lists a changed submodule as a file | `gh api repos/git/git/compare/<parent>...<commit>` on `sha1collisiondetection`: `modified` | A nested repo alone already makes the verdict read the pin commit. |
| The tree API takes a folder of a commit: `git/trees/<sha>:docs/codex-protocol?recursive=1` | run on `fdfe2336`: `truncated` false, 246 `blob`, 2 `tree`, modes `100644` and `040000` | One read-only call, paths relative to the folder. |
| A submodule is `160000` `commit` in the tree API | `gh api repos/git/git/git/trees/master` | The mode tells it apart. A link is `120000`. |
| All 246 pinned files have mode `100644`; `scope.json` lists 243 of them | `git ls-tree -r origin/main -- docs/codex-protocol`; `scope.json` | A known file is `100644` and nothing else. |
| `acceptedPinRefusal` gives one reason, the first that holds | `scripts/lib/bumpMerge.mjs:208` | The new reason needs a place in that order. |
| `report` writes one comment per head and kind | `scripts/bump-merge.mjs:100`, `alreadyReported` | A second refusal of the same head writes nothing; the autopilot then reads the old comment (3b.4). |
| Step 1 of the autopilot never dispatches a head with the `failed` marker; the last paragraph of 3c does not say so | `.claude/skills/bump-autopilot/SKILL.md`, steps 1 and 3c | Rules 5 and 6. |
| `check` prints lists as `  <item>`, and only unknown files are escaped | `scripts/lib/codexProtocol.mjs:188-206` | A file named `~~~` closes the block of the step summary; the names of `scope.json` can hold a line break. |
| The runner takes `::command::` at the start of a line after spaces, and `##[command]` anywhere in a line | `actions/runner`, `src/Runner.Common/ActionCommand.cs:51-63`, `:121-139` | A list item alone does not stop the second form. |
| `::stop-commands::<token>` stops both forms until `::<token>::` | same repo, `src/Runner.Worker/ActionCommandManager.cs:68-116` | Rule 4 wraps the output. |

## Behaviour

1. **`foreignPinEntries`, `scripts/lib/bumpMerge.mjs`** (new, pure). From the entries of the pin folder in git (`path` relative to the folder) and the `files` of the head's `scope.json`: the
   `path` of every entry that is not of type `tree`, and that is not a `100644` entry whose path is, letter for letter, `VERSION`, `files.sha256`, `scope.json` or in `files`. Sorted
   with `sort()`. No exception for `.DS_Store`.
2. **`verdict`, `scripts/bump-merge.mjs`**, in the block that fills `facts.pin`. It reads
   `repos/{owner}/{repo}/git/trees/<sha>:docs/codex-protocol?recursive=1` (`truncated`, and `path`, `mode`, `type` of each entry) and `docs/codex-protocol/scope.json` at the head,
   and sets `facts.pin.foreign`. `truncated` true, a `scope.json` that is missing or cannot be parsed, or one whose `files` is not a list: the PR could not be read, exit 2, as a missing `VERSION` does today.
3. **`acceptedPinRefusal`, `scripts/lib/bumpMerge.mjs`.** After the version check and before the approval check: `foreign` not empty gives
   `docs/codex-protocol/ holds what is not part of the pin: <names, joined with ", ">`. So waldo reads it before he approves.
4. **`check`, `scripts/lib/codexProtocol.mjs`, the output.** Every item of every list is written as `  - <item>`, `<item>` being `JSON.stringify(item).slice(1, -1)`; the escaping of the unknown files alone goes.
   When `deps.env.GITHUB_ACTIONS` is `'true'`, the lines after the first one are logged between `::stop-commands::<token>` and `::<token>::`, `<token>` a new `randomUUID()`. The first line, the
   diff, the step summary's blocks and the exit codes stay.
5. **`.claude/skills/bump-autopilot/SKILL.md`, step 1.** `except the Codex PR of 3c: the one exception to a refused head.` becomes
   `except the Codex PR of 3c: the one exception to a refused head, and only when that head has no `failed` comment.`
6. **The same skill, 3c, last paragraph.** `A Codex PR whose head already holds a pin commit and that step 1 found refused goes to 3b again when` becomes
   `A Codex PR whose head already holds a pin commit and that step 1 found refused, without a `failed` comment on that head, goes to 3b again when`.
7. **The same skill, 3b.4.** The point `still open with the workflow's comment: `left`, with the reasons of the comment.` gets, in the same point:

   ```
   When that comment was there before this run (the PR came from the last paragraph of 3c), the workflow writes no second one: `left` with the
   `reasons` that `node scripts/bump-merge.mjs verdict --pr <n>` gives now and the run url. When it gives `ok` true, the merge itself failed:
   `left` with `the merge run failed` and the run url, and start no further merge in this run.
   ```

8. **The same skill, 3c, the conditions of the step** (review round 1). The list after `when all of this holds:` gets a third condition:
   `the head has no `failed` comment of the workflow (step 1, decision 2707).` Without it 3c pins and pushes on top of a head whose merge run crashed, once waldo approved it.

## Interfaces

```ts
// scripts/lib/bumpMerge.d.mts
export interface PinFacts {
  // ... the five fields of today, and:
  /** What the pin folder of the head holds beside the pin, from git's own list (`foreignPinEntries`). */
  foreign: string[]
}
export function foreignPinEntries(entries: { path: string; mode: string; type: string }[], files: string[]): string[]
```

## Decisions

Follows 2602, 2637, 2656, 2657, 2688-2690. Answered by waldo, 2026-12-27:

- **P1** (decision 2704; amends 2687) The merge step, which always runs from main, compares git's own list of `docs/codex-protocol/` on the head with the pin's list and refuses anything extra.
  Rejected: also reading git's list in the CI check; leaving it.
- **P2** (decision 2705) When the same commit is refused a second time, the autopilot reports the newest reasons with the link of the newest run, not the first comment.
- **P3** (decision 2706) Every name in the output of the protocol check is a list item, so all of them show.
- **P4** (decision 2707; adds to 2690) A commit whose merge run crashed (the `failed` comment) is never tried again by the autopilot, also not after an approval, and it does not pin on top of it: it waits for waldo.

## Tests (Red first)

`tests/codexPinTree.test.ts` (new):

- `foreignPinEntries` with `VERSION`, `files.sha256`, `scope.json`, `v2/A.ts` as `100644` `blob`, a `v2` `tree`, and `files` `['v2/A.ts']`: `[]`.
- the same plus `evil` (`160000`, `commit`), `v2/a.ts` (`100644`), `.DS_Store` (`100644`) and `CLAUDE.md` (`100644`): `['.DS_Store', 'CLAUDE.md', 'evil', 'v2/a.ts']`.
- a known path with mode `120000` or `100755`: that path is foreign.
- the repo's own folder: `git ls-tree -r HEAD -- docs/codex-protocol` against its `scope.json`: `[]`.
- not on Windows (the fake `/bin/sh` binary of `tests/codexPinUnknownFiles.test.ts`): a temp pin with a file named `~~~`: log and step summary hold `unknown files:\n  - ~~~`, and no line of the summary between the two fences is `  ~~~`; exit 1.
- not on Windows: the same with `GITHUB_ACTIONS: 'true'` in `deps.env`: the second line logged is `::stop-commands::<token>` with a UUID, the last one `::<token>::` with the same; without that variable neither is logged.
- not on Windows: a `scope.json` whose `files` also names `x\n~~~`: `removed:` shows it on one line, as `  - x\\n~~~`.

`tests/codexPinAccepted.test.ts` (existing): `facts()` gets `foreign: []`; new: `foreign: ['CLAUDE.md', 'evil']` gives `docs/codex-protocol/ holds what is not part of the pin: CLAUDE.md, evil`, also with `approved: false`; with another
version the version reason comes first.

`tests/bumpMerge.test.ts` (existing): the fake `gh` answers `/git/trees/<SHA>:docs/codex-protocol` and `contents/docs/codex-protocol/scope.json`; both join `PIN_ASKS`, so a PR without a pin file still asks none. New, on the command line: a
`160000` entry gives `ok: false` with exactly the reason of rule 3; `truncated: true` exits 2; a `scope.json` with the text `x` exits 2.

`tests/bumpAutopilotSkill.test.ts` (existing): the paragraph of 3c with rule 6; new: step 1 holds the sentence of rule 5, 3b.4 the text of rule 7.

`tests/codexPinUnknownFiles.test.ts`, `tests/codexProtocol.test.ts`, `tests/codexProtocolPinnedText.test.ts` (existing): the list lines get `  - ` instead of `  `. No other assertion changes.

(review round 1) `tests/bumpAutopilotSkill.test.ts`: the conditions of 3c, between `when all of this holds:` and `Then,`, hold the one of rule 8.

Mutation: in `foreignPinEntries`, drop the condition on the mode; the test with a known path as `120000` fails.

## Smoke

No app launch. `node scripts/codex-protocol.mjs check` in the worktree exits 0. With an empty `docs/codex-protocol/x.md` added it exits 1 and prints `  - x.md`; remove that file again before the commit.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/codexPinTree.test.ts`; edits the files of `edits.247`, and `docs/DEVELOPMENT.md` (its own log line).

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
