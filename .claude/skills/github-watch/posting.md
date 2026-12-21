# Posting (turn 2 and later)

Only what waldo named in the run, always by the number of the `needs-you` list ("post 1 and 3", "post all but 2", "change 3: ...", "drop 3", or a reply by number, next section). Stubs opened in turn 1 are not posted here (SKILL.md, Turn 1 step 4); a draft stub is, when waldo says "post k" for its `[k] slice stub` (row below). A bump PR has no draft here (decision 2112). Each command below is not on the allowlist, so each
raises a card: the card is the gate (decisions 2015 and 2035). Never batch several writes into one shell command, so each card
shows exactly one write. A denied card is final for that draft: note it and go on.

## Replies by number (decision 2265)

The report starts with the list of `needs-you`; waldo answers with a word and its number. A number is always the number of that list, everywhere (a draft
line under `## Details` carries the list number of its item, `[k]`): resolve it with `node scripts/github-watch.mjs needs-you --item <k>` (it prints the item name, or exits 13 for a number that is not in the list:
ask waldo again). Every write that is not a command of the helper still raises its card, which is the gate.

| Reply | What the run does |
|---|---|
| `approve <k>` | the card `gh pr review <n> --approve --body-file .dozer-watch/items/pr-<n>/draft-<j>.md` (the approval draft of that item), then `node scripts/github-watch.mjs merge auto` without a card (decision 2255), then "After posting". |
| `merge <k>` | `node scripts/github-watch.mjs merge check pr-<n>` (exit 13: tell waldo the reason and stop), then the card `gh pr merge <n> --rebase --admin --match-head-commit <head>` with the `head` it printed (decision 2254), then "After posting". |
| `post <k>` | every draft of that item, one write per card, a draft stub opened by its row below. `post 1 and 3` and `post all but 2` are list numbers too. |
| `change <k>: ...`, `drop <k>` | the draft of that item that waldo means. An item with more than one draft and no word of waldo which one: ask him, never guess. |
| `retry <k>` | `node scripts/github-watch.mjs ledger forget-seen <item>`: the next run judges the item again and sets its need anew (the old one stays listed until then). (After slice 202b: `fix reset <item>` first.) |
| `skip <k>` | `node scripts/github-watch.mjs ledger needs <item> --clear`: the item comes back only on new activity on GitHub. |

After `approve`, `merge` and `post` the need is done, but an item holds one need, so look first: when the item's stub PR is still open (its ledger entry has a `slice` and a `note`, including one that `post <k>` just opened),
set `node scripts/github-watch.mjs ledger needs <item> --kind spec --text "<title of the stub>, stub PR open."` instead; otherwise `node scripts/github-watch.mjs ledger needs <item> --clear`.

## Text format

Every comment and review body is written to a file under `.dozer-watch/items/<name>/` and posted with `--body-file`:

```
**Dozer triage** (prepared by the GitHub watch, approved by waldo)

<verdict line, e.g. "Confirmed on main 0.30.0: tests/foo.test.ts fails with ...">

<the evidence that matters to the reader: steps, test, file:line, decision N>

<what happens next: question to the reporter / slice NN planned / what the PR needs>

<!-- dozer-watch -->
```

Keep it short and factual, no em dash or en dash, links as full URLs. The marker line is required: it is how a reader, and a
later run reading the thread, tells the watch's posts from waldo's own. Comments posted before the rename to Dozer carry `<!-- claunes-watch -->`; read both as the watch's own (`isWatchComment` in `scripts/lib/githubWatch.mjs`). It is not what keeps the item quiet: that is the ledger
step under "After posting".

## Commands per draft kind

| Draft | Command |
|---|---|
| Issue comment | `gh issue comment <n> --body-file .dozer-watch/items/issue-<n>/draft-<k>.md` |
| Labels | `gh issue edit <n> --add-label <label>` (only labels that exist: `gh label list`) |
| PR approve (LAND) | `gh pr review <n> --approve --body-file .dozer-watch/items/pr-<n>/draft-<k>.md` |
| PR request changes (FIX, BLOCK; only for what the PR's own diff causes) | `gh pr review <n> --request-changes --body-file ...` |
| Close after a held fix | First `gh issue comment <n> --body-file <the fixed draft>`, then `gh issue close <n>` (two cards). |
| Slice stub (an approved stub draft) | `node scripts/github-watch.mjs stub open <item> --run <doneAt> --source <url>` (decision 2121): `<item>` is `issue-<n>`, `<doneAt>` the run's scan, `<url>` the item's url. The helper reserves the number and opens the PR; no card is needed for it, and the cap of 3 per run holds (exit 6: tell waldo, and add the line `- <item> <source url>` under `## Stubs waiting for the next run` in `.dozer-watch/report.md`, creating the section when it is missing: the next run opens it first). |
| Close a superseded PR | `gh pr comment <n> --body-file .dozer-watch/items/pr-<n>/draft-<k>.md` (the thank-you naming the commit or slice on main), then `gh pr close <n>` (two cards). |

## After posting

For every item touched, right after its last write: read its `updatedAt` now
(`gh issue view <n> --json updatedAt --jq .updatedAt` or `gh pr view <n> --json updatedAt --jq .updatedAt`) and record it with
`node scripts/github-watch.mjs ledger set <name> --seen <updatedAt>`. Without it the next run sees our own post as new activity
and verifies the item again. Then remove the worktrees no draft needs any more (`wt rm`). End with a short list of what was
posted, with links.
