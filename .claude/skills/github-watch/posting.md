# Posting (turn 2 and later)

Only what waldo named in the run ("post 1 and 3", "all but 2", "change 1: ..."). Each command below is not on the allowlist, so each
raises a card: the card is the gate (decisions 2015 and 2035). Never batch several writes into one shell command, so each card
shows exactly one write. A denied card is final for that draft: note it and go on.

## Text format

Every comment and review body is written to a file under `.claunes-watch/items/<name>/` and posted with `--body-file`:

```
**Claunes triage** (prepared by the GitHub watch, approved by waldo)

<verdict line, e.g. "Confirmed on main 0.30.0: tests/foo.test.ts fails with ...">

<the evidence that matters to the reader: steps, test, file:line, decision N>

<what happens next: question to the reporter / slice NN planned / what the PR needs>

<!-- claunes-watch -->
```

Keep it short and factual, no em dash or en dash, links as full URLs. The marker line is required: it is how a reader, and a
later run reading the thread, tells the watch's posts from waldo's own. It is not what keeps the item quiet: that is the ledger
step under "After posting".

## Commands per draft kind

| Draft | Command |
|---|---|
| Issue comment | `gh issue comment <n> --body-file .claunes-watch/items/issue-<n>/draft-<k>.md` |
| Labels | `gh issue edit <n> --add-label <label>` (only labels that exist: `gh label list`) |
| PR approve (LAND) | `gh pr review <n> --approve --body-file .claunes-watch/items/pr-<n>/draft-<k>.md` |
| PR request changes (FIX, BLOCK) | `gh pr review <n> --request-changes --body-file ...` |
| Proposed test (FIX) | Inside the review body as a fenced code block from `proposed-test.ts`; never pushed to the author's branch. |
| Close after a held fix | First `gh issue comment <n> --body-file <the fixed draft>`, then `gh issue close <n>` (two cards). |

## Slice stub (approved stub drafts)

1. `node scripts/github-watch.mjs wt add stub-<n>` (branch `docs/slice-stub-issue-<n>` from origin/main).
2. `node scripts/slice-queue.mjs reserve "<title>"` (card): the number NN.
3. Write `.claunes-watch/wt/stub-<n>/docs/slices/NN-<slug>.md` from the stub, NN filled in, status not approved.
4. Commit and push from the main repo with `git -C .claunes-watch/wt/stub-<n> add docs/slices/NN-<slug>.md`, `git -C ... commit -m
   "Slice NN spec stub from issue #<n> (not approved)"`, `git -C ... push -u origin docs/slice-stub-issue-<n>` (cards).
5. `gh pr create --base main --head docs/slice-stub-issue-<n> --title "Slice NN spec stub from issue #<n> (not approved)" --body-file`
   a body that links the issue and says waldo grills it with `claunes-spec` before it is approved. End the body with
   `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
6. `ledger set issue-<n> --slice NN`, then `wt rm stub-<n>`.

## After posting

For every item touched, right after its last write: read its `updatedAt` now
(`gh issue view <n> --json updatedAt --jq .updatedAt` or `gh pr view <n> --json updatedAt --jq .updatedAt`) and record it with
`node scripts/github-watch.mjs ledger set <name> --seen <updatedAt>`. Without it the next run sees our own post as new activity
and verifies the item again. Then remove the worktrees no draft needs any more (`wt rm`). End with a short list of what was
posted, with links.
