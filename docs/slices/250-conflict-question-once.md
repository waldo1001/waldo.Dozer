---
slice: 250
title: GitHub watch: a conflict question is news once
depends: 249
owns.250: tests/githubWatchConflictQuestion.test.ts
edits.250: scripts/github-watch.mjs, scripts/lib/githubWatch.mjs, scripts/lib/githubWatch.d.mts, .claude/skills/github-watch/SKILL.md, .claude/skills/github-watch/posting.md, tests/githubWatchConflicts.test.ts, tests/githubWatchSkillCommands.test.ts, tests/bumpMainMergeRule.test.ts
---

# Slice 250: a conflict question of the GitHub watch is news once

Queued. Depends on: 249 (done). Decisions: 2258, 2265, 2330, 2487, 2618, 2708, 2714, 2715, 2719-2721.
Written with waldo on 2026-12-27, from the review of slice 249.

## Goal

A question about a conflict with main reaches waldo once and stays in the list until the conflict is solved or he skips it, whatever else happens to that PR in the meantime. And it no longer wipes out another need of
the same PR, such as an approval. Out of scope: which PRs the watch merges main into, the texts of the questions (2330, 2487, 2715), the merge itself, the bump autopilot's skill, a run that breaks off before its report.

## Verified against the code (2026-12-27, origin/main 76f21c9f)

| Fact | Where (file:line, command) | Consequence |
|---|---|---|
| An item holds one need, `needs: { kind, text, since }`; setting one replaces the other | `scripts/lib/githubWatch.mjs:775`, `setNeed` | The conflict question shares its place with everything else. |
| Step 1 calls a conflict question new when the item has no `question` need with exactly that text | `.claude/skills/github-watch/SKILL.md:62-63` (2708) | Whatever clears, replaces or changes the need makes the same question new again. |
| (1) Step 2.5 clears the need of an item that ends in `WAIT CI` or `FIXING` | `SKILL.md`, step 2.5, `clears the need` | The next run reports the question again. |
| (2) `skip <k>` clears the need | `posting.md:20` | The next run asks what waldo skipped. |
| (3) Step 2.5 sets `approve`, `merge`, `question` or `post` on the item, and step 1 of the next run sets the conflict question over it | `SKILL.md`, steps 1 and 2.5 | The question is new again, and the other need is lost: the PR has no new activity, so it is not judged again. |
| (4) Step 4 adds `Stub PR open.` to the text of the need | `SKILL.md:134-137` | The text changed, so the question is new again. |
| A push dismisses an approval on main | `gh api repos/{owner}/{repo}/rulesets/<id>`: `dismiss_stale_reviews_on_push` true | An approval before the conflict is solved does not last; the line must say that the PR conflicts. |
| `needs-you` drops an item whose PR is closed, checks the stub's PR for a `spec` need, keeps one that cannot be read | `scripts/github-watch.mjs:955-988`, `needsYou` | Rule 4 keeps all three. |
| A reply is resolved by the item's number: `needs-you --item <k>` prints the item name | `scripts/github-watch.mjs:957-961` | One line and one number per item stays enough. |
| `.claude/settings.json` allows `Bash(node scripts/github-watch.mjs ledger *)` | line 12 | New `ledger` commands need no new permission. |
| A test checks that every command a skill names is in the helper's header | `tests/githubWatchSkillCommands.test.ts:274` | Rule 5 adds both lines. |
| Rules 1 to 7 were built on a trial copy | the four cases, a closed stub PR, a merged PR, old data and wrong input behaved as below; of the 317 tests in the files that name the watch 310 passed, 1 was skipped, and the six under Tests must follow; typecheck ok | The code under Interfaces works. |

## Behaviour

1. **The ledger, `scripts/lib/githubWatch.mjs`.** An entry of a PR can hold `conflict: { text, since, skipped?: true }` beside `needs`. `parseEntry` keeps a well-formed one and drops anything else. An old entry, whose `needs` is a
   `question` with a text that starts like a conflict question, is read as `conflict` with the same `text` and `since`, and without `needs`. So a question that was open before this slice is not reported again.
   A conflict text starts with `Conflicts with main in `, `Still conflicting with main` or `Could not merge main into this PR: ` (the list moves here from `scripts/github-watch.mjs:1352`).
   Both hold for a `pr-` item only (on any other item a stored `conflict` is dropped and a `question` stays a need), and a need is read as `conflict` only while no `conflict` is stored: with one stored it stays a need, unless its text is the stored text, then it goes.
2. **`ledger conflict pr-<n> --text "<text>"`** stores the question and prints `{"news":true}` when there was none or its text differs, else `{"news":false}`, and then changes nothing: a skipped question stays skipped. A new text takes `skipped` away and
   keeps `since`. `needs` is never touched. Exit 1, with nothing written, for: no `--text` (`ledger conflict pr-<n> needs --text <1 to 200 characters>`), a text `setNeed` refuses (its message), another start
   (`text starts with one of: "Conflicts with main in ", "Still conflicting with main", "Could not merge main into this PR: "`), an item that is no `pr-<n>` (`<name>: only a pr- item has a conflict question`).
3. **`ledger skip <name>`** (waldo's `skip`) clears `needs`, marks a `conflict` as skipped, and prints the entry as `ledger needs` does. `ledger needs <name> --clear` clears only `needs`.
4. **`needs-you`** lists every item that has `needs` or a `conflict` that is not skipped, one line and one number per item:
   - only a conflict: a line of kind `question` with its text and its own age, as today;
   - both: the line of `needs`, unchanged in kind, place, age and reply, with the conflict text at the end of the text: `[1] approve pr-5: Tray fix (PunkyGP). LAND, CI green (2 days). Conflicts with main in src/a.ts: not a file the watch resolves. Resolve it, or ask PunkyGP. Reply: approve 1`.
     A need without a closing full stop gets one before the conflict text. ` (could not be read)` stays at the end, before the reply;
   - a PR that is not open loses both. A `spec` need whose stub PR is closed goes alone: the conflict then stands as its own `question` line, checked on the PR itself.
5. **`scripts/github-watch.mjs`.** `conflicts` clears `conflict` (also a skipped one) in the cases in which it clears the need today: any state but `DIRTY` and `UNKNOWN`, a PR that is no longer in the list, a PR this run merged main into. `cleared` keeps its meaning. It touches no `needs`.
   The header gets a line for each new command, the usage text and the error of `ledger` name `conflict` and `skip` after `needs`.
6. **`.claude/skills/github-watch/SKILL.md`.** In step 1:
   - ``gets a `question` need: `node scripts/github-watch.mjs ledger needs pr-<n> --kind question --text "<text>"` with the text`` becomes ``gets a conflict question: `node scripts/github-watch.mjs ledger conflict pr-<n> --text "<text>"` with the text``;
   - ``when `ledger needs` refuses the text because`` becomes ``when `ledger conflict` refuses the text because``;
   - `gets no need: the next run tries again` becomes `gets no question: the next run tries again`;
   - the other two ``gets a `question` need with the text`` (`retry: false`, and each `skipped` PR) become `gets a conflict question with the text`;
   - the point `before you set such a question, ...` becomes:

     ```
     - `ledger conflict` prints `{"news":true}` when that question is new or its text changed: a new conflict question is news (decision 2708). It prints `{"news":false}` when the same question
       is still open, or when waldo skipped it. The question is kept apart from what else the item needs: no `ledger needs` touches it, and `needs-you` puts it at the end of the item's line;
     ```
   - `The helper clears a conflict need by itself once` becomes `The helper clears a conflict question by itself once`.

   In the paragraph `Autopilot PRs`, ``, unless its need (`node scripts/github-watch.mjs ledger get pr-<n>`) is a conflict question of step 1: that one stays, `conflicts` clears it itself (decisions 2487, 2714)`` becomes
   `` (a conflict question of step 1 is kept apart and stays, decisions 2487, 2714)``. Steps 2.5 and 4 do not change.
7. **`.claude/skills/github-watch/posting.md`.** The row of `skip <k>` becomes:
   ``| `skip <k>` | `node scripts/github-watch.mjs ledger skip <item>`: the item comes back only on new activity on GitHub, its conflict question only when the text changes or when the conflict was solved and a new one appears. |``
   The other rows do not change: `ledger needs <item> --clear` after `approve`, `merge` and `post` leaves the conflict question in the list.

## Interfaces

`scripts/lib/githubWatch.mjs` (all exported but the two `is...`; the same signatures in `githubWatch.d.mts`):

```js
const CONFLICT_PREFIXES = ['Conflicts with main in ', 'Still conflicting with main', 'Could not merge main into this PR: ']
function isConflictText(text) // starts with one of them
function isConflict(v) // isNeed({ kind: 'question', text: v.text, since: v.since }) and isConflictText(v.text)

export function setConflict(state, name, text, now) {
  if (parseItemName(name).kind !== 'pr') throw new Error(`${name}: only a pr- item has a conflict question`)
  setNeed(state, name, { kind: 'question', text }, now) // the same checks of the text; its result is not used
  if (!isConflictText(text)) throw new Error(`text starts with one of: ${CONFLICT_PREFIXES.map((p) => JSON.stringify(p)).join(', ')}`)
  const before = state.items[name] ?? {}
  if (before.conflict?.text === text) return { state, news: false }
  return { state: { ...state, items: { ...state.items, [name]: { ...before, conflict: { text, since: before.conflict?.since ?? now } } } }, news: true }
}
export function clearConflict(state, name) // the state without `conflict` of that item; the same state when it has none
export function skipItem(state, name, now) // setNeed(state, name, null, now), and `skipped: true` on a `conflict`
```

`scripts/lib/githubWatch.d.mts`:

```ts
export interface ConflictQuestion { text: string; since: string; skipped?: true }
// LedgerEntry gets: conflict?: ConflictQuestion
export function setConflict(state: WatchState, name: string, text: string, now: string): { state: WatchState; news: boolean }
export function clearConflict(state: WatchState, name: string): WatchState
export function skipItem(state: WatchState, name: string, now: string): WatchState
```

A row of `needsList` gets an optional `conflict?: string`, the text to put behind the need. Header lines of `scripts/github-watch.mjs`, after the one of `ledger needs`:

```
//   node scripts/github-watch.mjs ledger conflict pr-<n> --text <1 to 200 characters>   the conflict question of a PR, kept apart from its other need; prints {"news":true|false} (slice 250)
//   node scripts/github-watch.mjs ledger skip <name>   waldo's `skip`: clears the need; the conflict question stays away until its text changes or the conflict ended
```

## Decisions

Follows the decisions named above. Answered by waldo, 2026-12-27:

- **P1** (decision 2719; refines 2708, 2714) The watch keeps the conflict question of a PR apart from its other need, so a judgement, a skip, another need or a stub never makes the same question new again. A question that is open when this lands is not reported again. Rejected: only the case of running checks.
- **P2** (decision 2720; refines 2258) A PR with a conflict and another need has one line in the list: the other need, with the conflict text at its end. The age in that line is that of the other need; the conflict shows none. Rejected: only the conflict; only the other need.
- **P3** (decision 2721; refines 2265) `skip` keeps a conflict question away until its text changes, or until the conflict was solved and a new one appears. It skips the whole line, so also the other need. Rejected: until new activity; the next run.

## Tests (Red first)

`tests/githubWatchConflictQuestion.test.ts` (new; not on Windows for the CLI tests, as in `tests/githubWatchActions.test.ts:577`; the same kind of fixture: a temp `DOZER_WATCH_ROOT`, a fake `gh` with a routes file; `Q` is
`Conflicts with main in src/a.ts: not a file the watch resolves. Resolve it, or ask PunkyGP.`, `Q2` the same with `src/a.ts, src/b.ts`; PR 5 is `OPEN`):

- `ledger conflict pr-5 --text Q` twice: `{"news":true}`, then `{"news":false}`; `needs-you` prints `[1] question pr-5: <Q>`.
- After `ledger needs pr-5 --clear` (a judgement that ends in `WAIT CI`) the same question is `{"news":false}` and still in the list.
- After `ledger needs pr-5 --kind approve --text "Tray fix (PunkyGP). LAND, CI green."` the same question is `{"news":false}`, the need is still `approve`, and the list has one line, `[1] approve pr-5: Tray fix (PunkyGP). LAND, CI green. <Q> Reply: approve 1`; `needs-you --item 1` prints `pr-5`.
- The same with ` Stub PR open.` added to the text of the need: `{"news":false}`.
- After `ledger skip pr-5` the list is `## Needs you (0)`, the same question is `{"news":false}` and stays away; `Q2` is `{"news":true}` and in the list.
- `ledger conflict` with `Something else.`, with 201 characters, for `issue-5` and without `--text`: exit 1, the state file unchanged.
- A `spec` need whose stub PR is `CLOSED` on a PR with a conflict: the list has only `question pr-5: <Q>`, and `needs` is gone. PR 5 `MERGED`: the list is empty, both keys are gone.
- An old state file with `needs` `{ kind: 'question', text: Q, since }` on `pr-5`: `ledger conflict` with `Q` is `{"news":false}`, the entry has `conflict` with that `since` and no `needs`. A `question` with another text stays a need.
- A skipped question, then `conflicts` with PR 5 `UNKNOWN`: `cleared` is `[]`; with PR 5 `CLEAN`: `cleared` is `[5]`, and the same question is `{"news":true}` again. A need `approve` on that PR is still there.
- `needsList` with an aged need and a conflict: `(2 days).` stands before the conflict text; a need without a full stop gets one.
- With a conflict stored, open or skipped, a `ledger needs pr-5 --kind question` whose text only starts like a conflict question stays and is listed; with the stored text itself the need goes.
- A `question` need of `issue-5` with such a text stays a need and `ledger needs issue-5 --clear` removes it; a stored `conflict` of a `stub-` or `issue-` item is dropped.

Existing tests that follow (these six and no others failed on the trial copy):

- `tests/githubWatchConflicts.test.ts`: `clears a conflict need of a PR that is no longer DIRTY ...` and `keeps a conflict need while GitHub answers UNKNOWN ...` read `conflict` where they read `needs` for a conflict question.
- `tests/githubWatchSkillCommands.test.ts`: the two tests that read the row of `skip <k>` expect `ledger skip <item>`; the test of step 1 expects ``ledger conflict pr-<n>`` before the `No items` line instead of `ledger get pr-<n>`, `{"news":true}`, and no longer `exactly the text you then set`.
- `tests/bumpMainMergeRule.test.ts:97`: the sentence of rule 6.

Mutation: in `setConflict`, return `news: true` for the same text; the first test of the new file fails.

## Smoke

No app code changes, so no launch. In the worktree, with `W=$(mktemp -d)` and `git init -q "$W"` (the helper refuses a folder that is no git checkout), each command with `DOZER_WATCH_ROOT=$W` on the command itself: `node scripts/github-watch.mjs ledger conflict pr-5 --text "Still conflicting with main after the watch merged main. Resolve it, or ask PunkyGP."`
prints `{"news":true}`, the second time `{"news":false}`; `ledger skip pr-5` prints an entry with `"skipped":true`. No `gh` command, and nothing outside `$W`.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/githubWatchConflictQuestion.test.ts`; edits the files of `edits.250` and `docs/DEVELOPMENT.md` (its own log line).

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
