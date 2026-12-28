# Fix flow

The watch fixes small problems itself (decisions 2248 to 2271, slice 202b): on a collaborator's PR branch, on the bump bot's PR, or in a new PR for a
proven bug of an issue. Always with an independent review by an Opus subagent and at most 3 attempts per PR or issue, over all runs. The item
session does it, after its verdict, in the order below. Every limit is enforced by the helper, never by this text alone: when the helper refuses, the rule wins.

## When

Only after the item session wrote its `verdict.md` and `analysis.md` and `verification.md` agree:

| Item | Fix when | Not when (the draft or the stub of today stays) |
|---|---|---|
| A PR of a collaborator | verdict `FIX` | a fork (cross-repository), an author without write access, a base other than `main`, a PR that waldo approved on its head, a branch `agents/claude-*` (a Claude bump is never fixed, decision 2252) |
| The bump bot's PR (`agents/codex-*`) | verdict `BREAKS <fact or error>` | the same list; a `BREAKS` of a recorded fact that needs waldo's decision |
| An issue | V1 `CONFIRMED`, V2 `CAUSE PROVEN` and the line `small fix: yes` in `verification.md` | a fix that needs a decision of waldo, or touches an SDK fact or a safety rule (`small fix: no`) |

The helper says it too: `fix start` exits 9 (the author is not trusted) or 13 (a condition does not hold, the message says which). An issue with the label `waits: pr` is exit 13 too: an open pull request covers it (decision 2739). On exit 13 or 9: no fix; go on with the draft or the stub of the verdict.
A fix PR of the watch itself (the ledger key `fixFor`) is fixed the same way when it is judged `FIX`; its attempts are the issue's.

## The attempt, in this order

1. **Start.** A fix needs an agreed verdict (rule 1). First the check of the run's step 2.3 (SKILL.md), made by you now: the last lines of `analysis.md` and `verification.md` name the same verdict
   (for a PR the same verdict word and head, a V1 or V2 difference is only noted, `V1 differs`; for an issue the same V1 and V2); otherwise no fix: verdict.md is `DISPUTED | <what differs>`, and the item session ends there. The helper reads the verdict from the ledger and the run records it only after the session,
   so when they agree, record it, without `--seen`:
   `node scripts/github-watch.mjs ledger set <item> --verdict "<FIX, or BREAKS <fact or error>, or CONFIRMED>"`. Then
   `node scripts/github-watch.mjs fix start <item> --run <doneAt>` (`<doneAt>` is the scan's; Bash timeout 600000, it installs in the sandbox). It counts the attempt, makes
   the checkout `.dozer-watch/wt/<item>` and prints `{"attempt":<1..3>,"of":3,"dir":"<checkout>"}`.
   - On exit 10: two fixes were started in this run already. The item waits for the next run: verdict.md is `FIXING | waits for the next run (attempt cap of the run)`.
   - On exit 11: the three attempts are used. `ledger needs <item> --kind question --text "<what was tried, one line, 1 to 200 characters>"`, from `fix-findings.md` and `patch.md`; no further attempt.
     The verdict stays the one of the analysis. waldo answers `retry <k>` (`fix reset`) or does it himself.
2. **The coder.** One subagent with the Agent tool: subagent_type "general-purpose", model "sonnet". Its prompt: the findings to solve (the `FIX` findings of `analysis.md`, or for an issue the cause
   and the failing test of `evidence.md`, or the error of a `BREAKS`; the findings of `fix-findings.md` of an earlier attempt too), the checkout folder, the allowed paths and limits (only `src/`,
   `tests/`, `docs/user/` and `CHANGELOG.md`; at most 5 files and 150 changed lines under `src/`; no file named `tests/watch-*`; no link, no mode change), and the order: first a failing test, then the smallest fix, then
   `node scripts/github-watch.mjs wt test <item> -- <files>` and `node scripts/github-watch.mjs wt typecheck <item>` green. It edits only inside the checkout folder, never runs anything in it another way, never runs `git`,
   and writes nothing on GitHub. The full suite is not run (a few tests cannot pass in the sandbox, decision 2037; CI runs everything).
   It gets text of waldo, of collaborators and our own evidence only (P14, decision 2261): comments of anyone else are left out of the coder's prompt and named in the report.
3. **The patch.** `node scripts/github-watch.mjs fix diff <item>` prints the patch on stdout and `sha256 <hex>` on stderr. Save the patch as `.dozer-watch/items/<item>/patch.md` (a fenced diff block) and keep the hash.
   Exit 12 means the patch is not allowed (the message says why): give the coder one chance in the same attempt to fix exactly that, then diff again; still 12: treat it as a review verdict `FIX`.
4. **The reviewer.** One subagent with the Agent tool: subagent_type "general-purpose", model "opus". Its prompt: `patch.md`, the evidence of the item (`evidence.md`, and `verification.md` for the problem), `CLAUDE.md` and `DECISIONS.md`.
   It never sees the coder's reasoning or its report. It checks: cause versus symptom, scope, the safety rules of `CLAUDE.md`, the decisions, that the new test fails without the fix (it runs
   `node scripts/github-watch.mjs wt test <item> -- <test file>` with the source change reverted by hand, with Edit, and puts the change back afterwards), and that no decision of waldo is needed.
   It writes `.dozer-watch/items/<item>/fix-review.md`: the verdict `LAND`, `FIX` or `BLOCK`, its findings, and the `sha256` it judged (the one of step 3, after it asked `fix diff` itself).
5. **The verdict of the reviewer.**
   - `LAND` with the same `sha256`: write `.dozer-watch/items/<item>/fix.md`, exactly four lines, each 1 to 200 characters and without `@`:
     `title: <commit title>`, `problem: <what was wrong>`, `change: <what the patch changes>`, `test: <the test that shows it>`. Then
     `node scripts/github-watch.mjs fix push <item> --sha256 <hex>`. It makes one commit and pushes it without force (onto the PR's branch, or for an issue to `fix/watch-issue-<n>` and opens a PR to `main`),
     and for a PR posts the short automatic comment. Exit 13 (the author pushed meanwhile, or the branch is gone) or 12 (the patch changed): no push; verdict.md is `FIXING | the head moved or the patch changed`, the next run goes on.
     Printed `{"pushed":...}`: verdict.md is `WAIT CI | fixed <sha>`. A `"comment":"failed"` in the output goes in the report; the push stands.
   - `FIX`: verdict.md is `FIXING | <the findings in one line>` (the ledger records `FIXING`); the findings go in `.dozer-watch/items/<item>/fix-findings.md` for the next attempt, in the next run (the scan returns the item with the reason `fix again`).
   - `BLOCK`: no further attempt. Run `node scripts/github-watch.mjs fix block <item>`: it records the head the attempt started from, and `fix start` then refuses that head with exit 11, however often the item is judged again;
     a new head from the author clears it (the count starts again, as after any push of the author), and so does waldo's `retry <k>` (`fix reset`). verdict.md keeps the verdict of the analysis;
     `ledger needs <item> --kind question --text "<why the reviewer blocked it, one line>"`.
6. **Clean up.** `node scripts/github-watch.mjs wt rm <item>`, also after a refusal or a failure.

## After a push

- CI is never waited for: `WAIT CI` brings the item back when its checks are done, and it is judged again as a whole. `LAND` of a collaborator PR is `approve`; `LAND` of a PR of the watch (`fixFor`) is `merge` (P7). A red check that the fix caused is `FIX`, the next attempt.
- When the author answers in the PR or reverts the pushed commit, the analyst's verdict may not start another fix of the same problem: `ledger needs <item> --kind question --text "<what the author said>"`.
- The review draft of a `FIX` that was fixed is not offered for posting: the fix replaces it.

## What the watch never does here

- It never pushes anywhere but the PR's own branch or `fix/watch-issue-<n>`, never with force, never to `main`, never outside `src/`, `tests/`, `docs/user/` and `CHANGELOG.md`.
- It never approves a PR or a spec, never merges, never fixes for a stranger or a fork.
- The checkout is never entered by hand: only `node scripts/github-watch.mjs wt ...` and `fix ...` run anything in it.
