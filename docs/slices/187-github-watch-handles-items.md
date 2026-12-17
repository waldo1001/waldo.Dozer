---
slice: 187
title: GitHub watch handles items
parts: 187a, 187b
depends: 185
notWith:
owns.187a: scripts/github-watch.mjs, scripts/lib/githubWatch.mjs, tests/githubWatch.test.ts, tests/githubWatchStub.test.ts, tests/githubWatchMainFailures.test.ts
edits.187a:
owns.187b: .claude/skills/github-watch/SKILL.md, .claude/skills/github-watch/issue-flow.md, .claude/skills/github-watch/pr-flow.md, .claude/skills/github-watch/posting.md, tests/githubWatchSkillCommands.test.ts
edits.187b:
---

# Slice 187: GitHub watch handles items

`queued`. Depends on: 185 (done). Decisions: 1501, 2012-2038, 2082, 119, 118; 2109-2122 (this spec's P1-P12). Owns: see the frontmatter.
187a is the helper and its tests, 187b the skill text on top of it. They run in order, never in parallel.

## Goal

waldo, 2026-12-17: "When there is an issue or PR - it needs to handle it. You're not handling it." Since 16 Dec the watch handled 5 items
(#19, #30, #73, #74, #105). It moved none of them forward: its only output is a review, and the review goes to an author who cannot act
on it (a bot, or a collaborator asked to fix flaky tests on main). Afterwards the watch (1) stops treating CI x64 and CI Windows flakes
on main as the PR's fault, and opens one slice stub per flaky test; (2) for a bump PR, posts nothing and tells waldo the exact next
step, opening a stub itself when the bump breaks a fact; (3) for a collaborator PR, drafts an approve on LAND and a thank-you plus close
when main has superseded it; (4) for a CONFIRMED bug with a proven cause, opens the slice stub PR itself in turn 1.

Out of scope: merging (2016 stays), running PR code (2023 stays), rerunning CI (no `gh run rerun` anywhere), fixing the flaky tests
themselves (that is what the stubs are for), approving a spec (119 stays: waldo grills every stub with `claunes-spec`), features and
questions (their flow stays as it is), app code (2012: no app change).

## Verified against the code (2026-12-17, eb2659b)

| Fact | Where | Consequence |
|---|---|---|
| V2 point 1 requires `CI x64` to pass | `.claude/skills/github-watch/pr-flow.md:29`; decision 2029 | Contradicts decision 1501 ("CI x64 gets the same treatment as CI Windows ... never stops") and `.github/workflows/ci-x64.yml:7-9` ("OPTIONAL ... Never add CI x64 to the required checks"). P1 resolves it. |
| CI x64 on main is flaky, not broken | `gh run list --workflow ci-x64.yml --limit 60`: push runs failure=6, success=19, cancelled=2; main eb2659bd passed (run 49933334003); main failed on a githubWatch sandbox test (run 49861429038) | A rule of "main's last run" misses it; P12 looks back 20 runs. |
| #30 was FIX only for an x64 flake | `.claunes-watch/items/pr-30/analysis.md:16-22` (remoteHost.test.ts:270, a file the PR does not touch) | Under P1 it is LAND. |
| #105 got a request-changes review addressed to `app/github-actions` | `.claunes-watch/items/pr-105/draft-1.md`; `gh pr view 105` reviews `waldo1001:CHANGES_REQUESTED` | P4: no review on a bump. |
| #19 is BLOCK because main already covers it, and is still open | `.claunes-watch/items/pr-19/analysis.md:53`; `gh pr view 19` state OPEN | P5: thank-you comment plus close. |
| #73 and #74 were closed by waldo by hand after slices 183 and 182 | `gh pr view 73/74` last comments | P9: such a slice gets an automatic stub. |
| The vitest failure line in a `--log-failed` log | `gh run view 49861429038 --log-failed`: `^[[41m^[[1m FAIL ^[[22m^[[49m tests/githubWatch.test.ts^[[2m > ^[[22mgithub-watch contained runs (macOS sandbox)^[[2m > ^[[22mreset puts ...` | After stripping ANSI (`/\x1b\[[0-9;]*m/g`; in `gh` output the ESC is a real byte), the line matches `/ FAIL\s+(tests\/\S+\.test\.tsx?)\s+>\s+(.+)$/`: group 1 the file, group 2 the full name (`describe > ... > test`). |
| The helper is on the allowlist; its gh is replaceable in tests | `.claude/settings.json` `Bash(node scripts/github-watch.mjs *)`; `scripts/github-watch.mjs:46-47` (`CLAUNES_WATCH_ROOT`, `CLAUNES_WATCH_GH`); fake gh in `tests/githubWatch.test.ts:202-214` | `stub open` and `main-failures` run without a card; tests use a fake gh and a temp root. |
| The helper's header says it never writes to GitHub | `scripts/github-watch.mjs:2-4` | P7 changes it: `stub open` is its only GitHub write. |
| Item names | `scripts/lib/githubWatch.mjs:41` `NAME_RE = /^(pr|issue|stub)-([1-9][0-9]{0,6})$/` | Extend with `flake-<12 hex>` (P3). |
| `parseState` keeps only `version`, `watermark`, `items` | `scripts/lib/githubWatch.mjs:67-75` | Must also keep `stubRuns` (P8). |
| `applyLedger` refuses unknown keys | `scripts/lib/githubWatch.mjs:109-114` | `seenUpdatedAt` can be set but not removed: `ledger forget-seen` is new (P10). |
| The existing stub worktree uses branch `docs/slice-stub-issue-<n>` | `scripts/github-watch.mjs:355-360` | `stub open` uses `docs/slice-stub-<item>`; `wt add stub-<n>` stays as it is. |
| `slice-queue.mjs reserve` keeps its registry in the git common dir of the repo it runs in | `scripts/slice-queue.mjs:131-136` | Called from `CLAUNES_WATCH_ROOT`, a test's temp repo gets a temp registry. |
| A spec without frontmatter is skipped by the queue, not an error | `scripts/lib/sliceQueue.mjs:189` (`noFrontmatter`) | A stub has no frontmatter, so the dev-loop never takes it before `claunes-spec`. |
| The skill-command test lists `pr create` and `api` as non-read | `tests/githubWatchSkillCommands.test.ts:30` | 187b adds `run rerun` (named only to forbid it), `pr comment` and `pr close` (the superseded drafts, cards on purpose). |
| The x64 bundle check is a step of the shared composite, after `test` | `.github/actions/ci-checks/action.yml:32` (`test`), `:51` (`Bundle check`), `:92` (`Smoke`); `ci-x64.yml` runs that composite | A composite's steps are not separate job steps in `gh` output, so P2 is checked as "`CI x64` passes", which implies the bundle check ran. |
| No user guide page mentions the watch | `grep -rl "GitHub watch" docs/user CHANGELOG.md`: nothing | Nothing visible to the user. |

## Behaviour

### 187a: the helper (`scripts/github-watch.mjs`, pure logic in `scripts/lib/githubWatch.mjs`)

1. **Names.** `parseItemName` also accepts `flake-<12 lowercase hex>` (kind `flake`, no number). `flakeKey(file, name)` returns
   `'flake-' + sha256(`${file} > ${name}`).hex.slice(0, 12)`. A `flake-` name is a ledger name only: `wt add|test|typecheck|reset|rm flake-*`
   fails with `flake-...: not a checkout name` (exit 1).
2. **`main-failures --workflow <file> [--limit <n>]`** (default 20, max 50; `<file>` must match `^[a-z0-9-]+\.yml$`, else exit 1):
   runs `gh run list --workflow <file> --branch main --event push --limit <n> --json databaseId,conclusion`, then
   `gh run view <id> --log-failed` for each `failure` run, oldest first. `parseFailedTests(log)` strips ANSI and returns the distinct
   `{ file, name }` of the FAIL lines (rule from the verification table). Prints JSON
   `{ "workflow": "<file>", "runs": <number looked at>, "failures": [{ "file", "name", "key", "runIds": [..] }] }`,
   failures sorted by `file` then `name`. Read-only. A `gh` error exits 1 with gh's stderr.
3. **`mainOwnsFailure(failure, mainFailures, diffFiles)`** (lib, pure): true when `failure.file` is not in `diffFiles` and a failure with
   the same `file` and `name` is in `mainFailures.failures`. The skill uses it through rule 2's output. The rule itself is P1/P12.
4. **`stub open <item> --run <doneAt> --source <url>`**, `<item>` one of `issue-<n>`, `pr-<n>`, `flake-<key>`; `--source` must start with
   `https://github.com/` (exit 1 otherwise). Steps, in this order:
   1. Ledger `items[<item>].slice` is set: print `{"slice":"<NN>","already":true}`, exit 0, no write of any kind.
   2. `state.stubRuns[<doneAt>] >= 3`: stderr `cap of 3 stubs for this run reached`, **exit 6**, no write.
   3. Read `.claunes-watch/items/<item>/stub.md` (through `checkedDir`; exit 5 rules as today). Refuse with exit 1 when it is missing,
      starts with `---` (`stub has frontmatter; the spec session adds it`), or its first line does not match `^# Slice NN: (.{1,80})$`.
      The title is group 1; the slug is the title lowercased, every run of non `[a-z0-9]` replaced by `-`, trimmed of `-`, cut to 40.
   4. `git ls-remote --heads origin docs/slice-stub-<item>` not empty: stderr `branch docs/slice-stub-<item> exists on origin`, **exit 7**, no write.
   5. `node scripts/slice-queue.mjs reserve "<title>"` in `ROOT`: the number NN. A failure exits 1 with its stderr.
   6. Count the stub now: `stubRuns[<doneAt>] += 1` (keep the 20 newest keys). From here a later failure leaves a gap in the numbers, which is allowed.
   7. `git fetch --quiet origin main`; `git worktree add --quiet -B docs/slice-stub-<item> .claunes-watch/wt/open-<item> origin/main`
      (an internal folder, not a `wt` name; `checkedDir` on it). Write `docs/slices/<NN>-<slug>.md`: the stub text with every `NN`
      in the first line replaced by the number. `git add` that one file, `git commit -m "Slice <NN> spec stub from <item> (not approved)"`,
      `git push -u origin docs/slice-stub-<item>`. Never `--force`, never another refspec. The same `SAFE_GIT` options as today.
   8. `gh pr create --base main --head docs/slice-stub-<item> --title "Slice <NN> spec stub from <item> (not approved)" --body-file <tmp>`,
      the body exactly:
      ```
      Spec stub opened by the GitHub watch from <source>. Not approved.

      waldo grills it with `claunes-spec` before it is approved; until then the dev-loop does not take it (the stub has no frontmatter).

      🤖 Generated with [Claude Code](https://claude.com/claude-code)
      ```
   9. `ledger` patch `{ slice: "<NN>", note: "<the PR url gh printed>" }`; `git worktree remove --force .claunes-watch/wt/open-<item>`
      and `git branch -D docs/slice-stub-<item>` (local only). Print `{"slice":"<NN>","pr":"<url>"}`, exit 0.
   Any failure after step 7 starts: remove the `open-<item>` worktree, print the error, exit 1.
5. **`ledger forget-seen <name>`**: removes `seenUpdatedAt` from the item (P10), prints the item. No other key changes.
6. Header comment and usage line name `main-failures`, `stub open` and `ledger forget-seen`. The header's "It never writes to GitHub"
   becomes "Its only GitHub write is `stub open`: one branch `docs/slice-stub-<item>` and one PR, at most 3 per run (decisions of slice 187)."

### 187b: the skill

7. **Hard rules (SKILL.md).** "First turn = read, verify, draft" gets one exception: `node scripts/github-watch.mjs stub open`, run only
   by the run's own session, never by an item session. `gh run rerun` joins the Never list ("never rerun CI: report the command to waldo").
8. **PR V2 point 1 (pr-flow.md)** becomes: `CI` must pass. A failing test of `CI x64` or `CI Windows` counts against the PR **unless** its
   file is not in the diff's files and `node scripts/github-watch.mjs main-failures --workflow <ci-x64.yml|ci-windows.yml>` lists the same
   file and name. Such a failure is main's: it does not change the verdict, and its `key` goes into the item's `flakes:` line in
   `analysis.md` and `verification.md`. The analyst writes for each a `.claunes-watch/items/<key>/stub.md` when that folder has none yet
   (`# Slice NN: Flaky test <file> > <name>`, the run links, the failing lines, "fails on main in <k> of the last 20 runs").
9. **Bump PRs (pr-flow.md).** No GitHub review, ever. Verdicts, replacing LAND/FIX/BLOCK for bumps:
   | Verdict | When | Report line "Your next step" |
   |---|---|---|
   | `READY` | V1 notes read, `CI` passes, x64 rule below holds, no fact broken | `run the live probes <the PR body's list> on a test copy, then gh pr merge <n> --rebase --delete-branch --admin` |
   | `WAIT x64` | Codex bump whose CI x64 bundle check step did not pass (skipped or failed) | `gh run rerun <x64 run id> --failed` |
   | `WAIT CI` | a check still pending | `nothing: the next run looks again` |
   | `BREAKS <fact>` | a recorded fact or decision is broken (as #73, #74) | `grill the stub PR <url> with claunes-spec` |
   | `BREAKS <error>` | the bump's own `CI` is red (typecheck, a test, bundle check), or a non-Codex bump's x64 failure is not main's (P14) | `grill the stub PR <url> with claunes-spec` |
   Codex bump x64 rule (P2): the `CI x64` check must be `pass` on the last commit (`gh pr checks <n> --json workflow,bucket`). The
   composite runs `Bundle check` only after `test` passes, so a red or skipped x64 means the x64 binary was never checked; P1 does not
   excuse it here. `READY` with fact follow-ups (a stale line in SDK-FACTS or CODEX-FACTS) and `BREAKS` both write `.claunes-watch/items/pr-<n>/stub.md`.
10. **Collaborator PRs (pr-flow.md).** `LAND` drafts an approve (a card after "post N", as now). New verdict `SUPERSEDED`: main already
    does what the PR does (file:line on main): drafts a thank-you comment naming the commit or slice on main, plus `gh pr close <n>`;
    two cards. `FIX` and `BLOCK` request changes only for what the PR's own diff causes; a point outside the diff is never asked of the author.
11. **Bugs (issue-flow.md).** A final `CONFIRMED` with `CAUSE PROVEN` (agreed, not DISPUTED): the item session writes `stub.md` instead
    of `stub-<n>.md`; the run opens it in turn 1. The comment and labels stay drafts for "post N". An OPEN+FITS feature and a TRACED or CAUSE LIKELY bug also write `stub.md`, but as a draft: the report lists it as `[k] slice stub`, and only "post k" makes the run session run `stub open` in turn 2 (P13). Every other issue verdict writes no stub.
12. **The run (SKILL.md, Turn 1).** New step after the items, before the report: for every agreed item whose agreed verdict carries a turn-1 stub (CONFIRMED with CAUSE PROVEN, BREAKS, READY with fact follow-ups; never only because a `stub.md` exists, it may be left from an earlier run) and has a `stub.md` (oldest item
    first, flakes after the item that found them) run `stub open <item> --run <doneAt> --source <the item's url, or for a flake the
    newest main run url>`. Exit 6: list the rest under "Stubs waiting for the next run" and stop opening. Exit 7: report `STUCK`
    with the message. The report gets per item a line `Opened: slice <NN> stub <pr url>` and, for a bump, `Your next step: <line>`.
13. **posting.md.** The section "Slice stub (approved stub drafts)" is replaced by one row: an approved stub draft is opened with
    `node scripts/github-watch.mjs stub open <item> --run <the run's doneAt> --source <the item's url>` (P13); turn-1 stubs are opened by
    the run (SKILL.md step 4), not posted. New row: `Close a superseded PR | gh pr comment <n> --body-file ... then gh pr close <n> (two cards)`.

## Interfaces

```
node scripts/github-watch.mjs main-failures --workflow <file.yml> [--limit <n>]
node scripts/github-watch.mjs stub open <issue-<n>|pr-<n>|flake-<key>> --run <doneAt> --source <https://github.com/...>
node scripts/github-watch.mjs ledger forget-seen <name>
Exit codes, new: 6 the stub cap of the run is reached, 7 the stub branch exists on origin.
```

```js
// scripts/lib/githubWatch.mjs (all exported)
export const STUB_CAP = 3
export function flakeKey(file, name)                                   // 'flake-' + 12 hex
export function parseFailedTests(log)                                  // [{ file, name }], distinct, in log order
export function mainOwnsFailure(failure, mainFailures, diffFiles)      // boolean
export function stubSlug(title)                                        // the rule of Behaviour 4.3
export function parseStub(text)                                        // { title } or throws with the literal messages of 4.3
export function forgetSeen(state, name)                                // new state without items[name].seenUpdatedAt
export function countStub(state, doneAt)                               // new state, stubRuns[doneAt] + 1, 20 newest kept
export function stubsLeft(state, doneAt)                               // STUB_CAP - count, never below 0
// parseState also keeps `stubRuns` (an object of string -> number; anything else becomes {}).
```

## Decisions

Followed: 1501 (x64 and Windows advisory), 2016 (never merge), 2023 (no PR code), 2030-2031, 2035 (approve stays a card), 119 (specs are
grilled by waldo), 118 (numbers from `reserve`). Amended on release: 2015 (one write without "post N": `stub open`), 2026 (a confirmed
bug's stub opens in turn 1), 2029 (P1, P2, P4), 2033 (the helper may write to GitHub through `stub open` only).

- **P1** (decision 2109) Flaky CI: CI x64 and CI Windows are advisory. A failure on a test outside the diff that also failed on main is main's problem, not
  the PR's, and gets one slice stub. waldo, 2026-12-17.
- **P2** (decision 2110) Codex bump exception: the x64 bundle check must have passed. Skipped by a flake gives `WAIT x64`, and the report hands waldo the
  rerun command. The watch reruns nothing. waldo, 2026-12-17.
- **P3** (decision 2111) One flaky stub per test, keyed by file plus full test name (`flake-<12 hex>`). waldo, 2026-12-17.
- **P4** (decision 2112) Bump PRs get no GitHub review. The report gives waldo the exact next step (live probes, `merge --admin`), and fact follow-ups
  become a stub. waldo, 2026-12-17.
- **P5** (decision 2113) Collaborator PRs: LAND drafts an approve; superseded gives a thank-you plus close (cards); request changes only for what the
  author's diff caused. waldo, 2026-12-17.
- **P6** (decision 2114) A CONFIRMED + CAUSE PROVEN bug gets its number and stub PR in turn 1 without "post N"; waldo grills it with `claunes-spec`.
  waldo, 2026-12-17.
- **P7** (decision 2115) The turn-1 writes go through a helper subcommand `stub open` (branch `docs/slice-stub-*` and one PR only), not through allow
  rules or cards. waldo, 2026-12-17.
- **P8** (decision 2116) At most 3 stubs per run, exit 6 beyond. waldo, 2026-12-17.
- **P9** (decision 2117) A bump that BREAKS a fact opens its stub itself. waldo, 2026-12-17.
- **P10** (decision 2118) pr-19, pr-30 and pr-105 are judged once more under the new rules: waldo runs `ledger forget-seen` for them after landing
  (manual step M1). waldo, 2026-12-17.
- **P11** (decision 2119) Two parts: 187a helper, then 187b skill. waldo, 2026-12-17.
- **P13** (decision 2121) OPEN+FITS features and TRACED/CAUSE LIKELY bugs keep a draft stub that "post k" opens with `stub open` in turn 2. waldo, 2026-12-17 (review of 187b).
- **P14** (decision 2122) A bump whose own `CI` is red, or a non-Codex bump whose x64 failure is not main's, is `BREAKS <error>` with a turn-1 stub. waldo, 2026-12-17 (review of 187b).
- **P12** (decision 2120) "Also fails on main" means the same file and test name failed in any of main's last 20 push runs of the same workflow, and
  the diff does not touch that test file. waldo, 2026-12-17.

## Tests (Red first)

187a, `tests/githubWatch.test.ts` (pure):
- `parseItemName('flake-0123456789ab')` gives kind `flake`; `flake-0123`, `flake-XYZ...`, `flake-0123456789abc` throw.
- `flakeKey('tests/a.test.ts', 'd > t')` equals `'flake-' + sha256('tests/a.test.ts > d > t').slice(0,12)` and is stable across calls.
- `parseFailedTests` on the literal ANSI line of the verification table (with real ESC bytes) gives `[{ file: 'tests/githubWatch.test.ts', name: 'github-watch contained runs (macOS sandbox) > reset puts tracked files back, keeps new ones and the stub, and rm leaves nothing' }]`; the same line twice gives one entry; a log without FAIL lines gives `[]`.
- `mainOwnsFailure`: file not in diff and listed on main gives true; file in the diff gives false; same file, other name gives false.
- `stubSlug('Flaky test tests/remoteHost.test.ts > slow client')` gives `flaky-test-tests-remotehost-test-ts-slow` (40 chars, no trailing `-`).
- `parseStub` throws `stub has frontmatter; the spec session adds it` on text starting with `---`, and throws on a first line without `# Slice NN: `.
- `countStub` thrice on the same doneAt makes `stubsLeft` 0; 21 distinct doneAts keep 20 keys; `parseState` keeps a valid `stubRuns` and turns `"x"` into `{}`.
- `applyLedger` still refuses unknown keys; `forgetSeen(state, 'pr-30')` removes only `seenUpdatedAt`.

187a, `tests/githubWatchMainFailures.test.ts` (CLI, temp `CLAUNES_WATCH_ROOT`, fake gh via `CLAUNES_WATCH_GH` serving `runs.json` and `log-<id>.txt`):
- two failure runs and one success: prints the JSON of Behaviour 2 with `runs: 3`, the failure of both runs once with both ids, and calls `run view` only for the two failures (calls.log).
- `--workflow ../x.yml` exits 1; `--limit 51` exits 1; a fake gh exit 9 makes the helper exit 1.

187a, `tests/githubWatchStub.test.ts` (CLI, temp git repo as `CLAUNES_WATCH_ROOT` with a bare temp `origin`, fake gh answering `pr create` with a URL):
- a valid `items/issue-7/stub.md`: exit 0, origin has branch `docs/slice-stub-issue-7` with exactly one new file `docs/slices/<NN>-<slug>.md` whose first line has the number, calls.log holds the exact `pr create` arguments, the ledger holds `slice` and the URL, no `wt/open-issue-7` folder is left.
- a second `stub open issue-7`: exit 0 with `"already":true`, calls.log has no second `pr create`, origin unchanged.
- three different items on one `--run`, then a fourth: the fourth exits 6, origin has 3 branches, the registry has 3 numbers.
- branch already on origin: exit 7, no number reserved (registry unchanged), no `pr create`.
- `stub.md` with frontmatter: exit 1 with the literal message, nothing reserved.
- `--source http://x`: exit 1. `stub open stub-3`: exit 1.
- fake gh failing `pr create`: exit 1, no `open-*` folder left, the number stays used (registry), ledger has no `slice`.
- `ledger forget-seen pr-30` after `ledger set pr-30 --verdict FIX --seen <iso>`: the verdict stays, `seenUpdatedAt` is gone.
- `wt add flake-0123456789ab`: exit 1 `not a checkout name`.

187b, `tests/githubWatchSkillCommands.test.ts`:
- `NOT_READ` gains `run rerun`, `pr comment` and `pr close`; the existing "every read gh command matches a rule" passes over the new text.
- SKILL.md contains the literal `node scripts/github-watch.mjs stub open` and `never rerun CI`; pr-flow.md contains `READY`, `WAIT x64`, `WAIT CI`, `BREAKS`, `SUPERSEDED` and `main-failures`; posting.md no longer contains `slice-queue.mjs reserve`.
- No skill file contains `gh pr merge` outside the Never list and the READY next-step line (count the occurrences: exactly 2).

**Mutation (187a):** in `mainOwnsFailure`, drop the `diffFiles` check. The `mainOwnsFailure` test "file in the diff gives false" must fail.

## Smoke

Not an app change (2012). The smoke is the helper on scratch:
1. `t=$(mktemp -d)`; make a git repo in `$t/repo` with a bare `$t/origin.git` as origin and one commit holding `docs/slices/` and `scripts/` copied from the branch.
2. `CLAUNES_WATCH_ROOT=$t/repo CLAUNES_WATCH_GH=<the test's fake gh> node scripts/github-watch.mjs stub open issue-7 --run 2026-12-17T10:00:00.000Z --source https://github.com/waldo1001/x/issues/7`
   after writing `$t/repo/.claunes-watch/items/issue-7/stub.md`. Look for: exit 0, the branch in `$t/origin.git`, the printed JSON.
3. The real `gh` is never called, and nothing touches this repo's `.claunes-watch/` or GitHub.

## User guide and changelog

Nothing visible to the user.

## Files

- 187a owns `scripts/github-watch.mjs`, `scripts/lib/githubWatch.mjs`, `tests/githubWatch.test.ts`, `tests/githubWatchStub.test.ts`, `tests/githubWatchMainFailures.test.ts`.
- 187b owns the four files of `.claude/skills/github-watch/` and `tests/githubWatchSkillCommands.test.ts`.
- Shared: `docs/slices/STATUS.md` (one row per part), `docs/slices/README.md` (one row), `DECISIONS.md` (on release).
- `.claude/settings.json` does not change: the helper is already allowed.

## Manual steps for waldo

- **M1** (after 187b lands): `node scripts/github-watch.mjs ledger forget-seen pr-19`, the same for `pr-30` and `pr-105`, so the next run judges them once more (P10).
- **M2**: the first real `stub open` pushes to this repo as waldo1001. Watch the first run's report and the stub PR it opens.

## Done when

README rules, `STATUS.md` rows `done`, `claunes-reviewer` LAND on each part, then land (`--admin`, decision 2038).

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
