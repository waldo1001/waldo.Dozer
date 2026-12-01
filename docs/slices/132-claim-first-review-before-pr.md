---
slice: 132
title: Claim first, review before the PR
parts: 132a, 132b
owns.132a: scripts/slice-queue.mjs, scripts/lib/sliceQueue.mjs, scripts/lib/sliceQueue.d.mts, tests/sliceQueueClaim.test.ts, tests/sliceQueueClaimCli.test.ts
edits.132a: tests/sliceQueue.test.ts, tests/sliceQueueCli.test.ts
owns.132b: .claude/skills/dev-loop/SKILL.md, .claude/skills/claunes-slice/SKILL.md, .claude/agents/claunes-coder.md, tests/claimFlowDocs.test.ts
edits.132b: tests/devLoopSkill.test.ts, docs/slices/STATUS.md, DECISIONS.md
---

# Slice 132: Claim first, review before the PR

`queued`. Depends on: nothing (the queue of slice 26 is done). Decisions: 43, 86, 108-111, 1442, 1501, 1532-1544.
Owns: see the frontmatter. Workflow only: no app code, no release needed.

## Goal

Several coders (waldo's `/dev-loop`, a coder started by hand, a colleague on a Windows laptop) never code the same part: every route
claims the part on `origin/main` with one dated STATUS line before any code, the push is the lock, and a claim older than 2 days is free
again. A reviewed part reaches main only through a pull request that carries the Opus review and merges after the Mac mini `CI` check on
the PR is green. Out of scope: GitHub branch protection, any app change, changes to the reviewer agent, the release flow.

## Verified against the code (2026-12-01, commit 4b60bc6)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `parseStatus` maps a state cell starting with `in` to `in_progress`; `todo`, `ready`, `done`, `review`, `blocked` by first word | `scripts/lib/sliceQueue.mjs:134-152` | A claim line `in progress (since ...)` already parses as `in_progress` |
| Only `todo` and `ready` are runnable | `sliceQueue.mjs:26` (`RUNNABLE`), `:369` | Stale claims need an extra runnable case with a date |
| `nextParts(repo, { running, limit })` has no notion of time | `sliceQueue.mjs:361` | Add `today` to its options; CLI passes the UTC date |
| CLI commands are `validate`, `next`, `reserve`; usage exit 64; git via `execFileSync` in `repoRoot` | `scripts/slice-queue.mjs:11-23,58` | Add `claim` and `release`; add `--repo` so tests run on a scratch clone |
| CLI tests spawn the script with `process.execPath` and `ELECTRON_RUN_AS_NODE=1` on temp fixtures | `tests/sliceQueueCli.test.ts:21-31` | Same pattern for the claim CLI tests, with a bare scratch origin |
| No row on main is `in progress` today | `grep -n "in progress" docs/slices/STATUS.md` → only the header line 3 | No legacy claims to migrate; an undated `in progress` row is never stale (rule 4) |
| STATUS header lists the states as `` `in progress (session name)` `` | `docs/slices/STATUS.md:3` | 132b rewrites that line to the claim format |
| `main` is not protected; merge, squash and rebase merges are allowed; branches are not deleted on merge | `gh api repos/waldo1001/waldo.Claunes.Agents/branches/main/protection` → 404 "Branch not protected"; `gh api repos/... --jq .allow_rebase_merge,.delete_branch_on_merge` → true, false | Claims can be pushed straight to main; `--rebase --delete-branch` must be passed explicitly |
| `CI`, `CI x64`, `CI Windows` all run on `pull_request`; the Mac mini workflow is named `CI`, job `build` (`CI x64` also has a job `build`) | `.github/workflows/ci.yml:1,jobs.build`; `ci-x64.yml:1,26`; `ci-windows.yml:1,24` | The PR gate must select the check by workflow `CI`, never by name `build` |
| `gh pr checks --json` offers `bucket, name, state, workflow` (gh 2.102.0) | `gh pr checks --help` | The wait reads `workflow == "CI"` and its `bucket` |
| dev-loop starts a part with a branch/worktree check, then a worktree, no claim on main; parked rows live only on the branch | `.claude/skills/dev-loop/SKILL.md:31-41,72-76`; decision 109 | 132b adds the claim and moves parking to main |
| claunes-slice claims only "if you picked it yourself", lands by `git push origin HEAD:main` | `.claude/skills/claunes-slice/SKILL.md:20-22,70-85` | 132b: always claim; land through a PR |
| claunes-coder sets `review (branch <name>)` on its branch and lands by push to main | `.claude/agents/claunes-coder.md:22-24` | 132b: no branch STATUS edit; land through a PR |
| `devLoopSkill.test.ts` pins the eight headings and the coder prompt placeholders | `tests/devLoopSkill.test.ts:15-30` | 132b keeps the headings; updates the pinned sentences it changes |

## Behaviour

### 132a: the queue script

1. **Claim line** (exact): `in progress (since <YYYY-MM-DD>, <who>, branch <branch>)`, written as the whole state cell of the part's row;
   the Notes cell is left as it was. `<who>` is `git config user.name` + `@` + the short host name (`os.hostname()` up to the first `.`),
   e.g. `waldo@MacMini1`. `<YYYY-MM-DD>` is today in UTC.
2. **Parse** (`sliceQueue.mjs`, new `parseClaim(raw)`): `/^in progress \(since (\d{4}-\d{2}-\d{2}), ([^,]+), branch ([^)]+)\)/` →
   `{ since, who, branch }`, else `null`.
3. **Stale** (new `isStaleClaim(row, today)`): true when the row is `in_progress`, `parseClaim` gives a date, and `today` is at least 2
   calendar days after `since` (claimed `2026-12-01` → stale from `2026-12-03`). An `in progress` row without a parsable date is never stale.
   `blocked` never expires.
4. **Runnable** (`nextParts`): a part is a candidate when its row is `todo`, `ready`, or a stale claim. `nextParts(repo, { running, limit, today })`;
   `today` defaults to the current UTC date. The JSON output of `next` gains `"stale": [{ "id", "who", "since" }]` for stale claims among the
   candidates; the text output adds a line `stale claim: <id> (<who>, since <date>)` per entry.
5. **`claim <id> --branch <branch> [--who <who>] [--today YYYY-MM-DD] [--repo <dir>]`** (`slice-queue.mjs`, pure part `claimStatus(markdown, id, { who, branch, today })` in the lib):
   1. `git fetch origin` in `<repo>` (default the script's repo).
   2. Read `docs/slices/STATUS.md` of `origin/main` (`git show origin/main:docs/slices/STATUS.md`).
   3. The row of `<id>` (rowOfPart rules) must exist, else stderr `unknown part <id>`, exit 1.
   4. Free = `todo`, `ready`, or a stale claim. A row claimed by the same `<who>` with the same branch counts as free (re-claim refreshes the date).
      Anything else: stdout `taken <id>: <state cell>`, exit 3.
   5. In a temp detached worktree of `origin/main` (`git worktree add --detach <os.tmpdir()/claunes-claim-XXXX> origin/main`), replace the cell,
      `git commit -m "Claim <id>: <who>"` touching only `docs/slices/STATUS.md`, `git push origin HEAD:main` (plain, never force).
   6. Push rejected: remove the temp worktree, start again at step 1; at most 3 attempts, then stderr `push rejected 3 times`, exit 1.
   7. Success: stdout `claimed <id>: <claim line>`, exit 0. The temp worktree is always removed (`git worktree remove --force`), success or not.
   8. `git config user.name` empty and no `--who`: stderr `git user.name is not set`, exit 1.
6. **`release <id> [--blocked "<why>"] [--force] [--who <who>] [--repo <dir>]`** (pure part `releaseStatus(markdown, id, { who, blocked, force })`):
   same fetch, temp worktree, 3 tries. The row must be `in_progress` with a parsable claim. Its `<who>` must equal this `<who>`, else stdout
   `claimed by <their who>`, exit 3, unless `--force`. New cell: `todo`, or `blocked (<why>)` with `--blocked`. Commit `Release <id>: <new cell>`.
   Success: stdout `released <id>: <new cell>`, exit 0. Row not claimed: stdout `not claimed <id>: <state cell>`, exit 3.
7. Usage line of the script gains both commands; unknown options exit 64 as today. `validate` and `next` stay read-only.

### 132b: the workflow text

8. **dev-loop "Starting a part"**: after the existing branch/worktree check, run
   `node scripts/slice-queue.mjs claim <id> --branch feat/loop-<id>`. Exit 3: the part is taken; do not park it, drop it from this round and
   refill. Exit 1: stop starting parts and report. Exit 0: `git fetch origin`, then create the worktree from `origin/main` (which now holds the
   claim), copy `node_modules`, launch the coder. The loop's "Before the first part" line 6 (tell waldo to set `in progress` by hand) is replaced by:
   `Every coder claims with slice-queue.mjs claim; a part claimed elsewhere is skipped.`
9. **Coder prompt template**: `... commit, push your branch, then STOP. Do not touch STATUS.md until told "land".` replaces the
   `STATUS row {id} = review (branch {branch})` sentence.
10. **Parking** (replaces decision 109's "on its branch"): the session runs `node scripts/slice-queue.mjs release <id> --blocked "<why>"`; the
    row on main is `blocked (<why>)` and never expires. The `parked` set stays (its files stay reserved). The Refill sentence "A parked part's
    `blocked (...)` row exists only on its own branch ..." is removed.
11. **Land through a PR** (dev-loop Events `reviewer LAND`, claunes-slice step 7, claunes-coder step 6). The session's "land" message carries the
    reviewer's verdict and findings. The coder:
    1. sets its row to `done (see git log: Slice NN)` and updates `README.md` as today, commits on its branch, `git fetch origin && git rebase origin/main`,
       `npm test && npm run typecheck && npm run build`;
    2. pushes the branch (`git push origin HEAD:feat/loop-<id>`, or `--force-with-lease` after a rebase, only on its own branch, never main);
    3. `gh pr create --base main --head <branch> --title "Slice NN: <name>" --body-file <file>`; the body has `## Review` with the verdict and
       findings as given, `## Tests`, `## Mutation`, `## Smoke`, and ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`;
    4. waits for the check of workflow `CI` on the PR: `gh pr checks <n> --json workflow,bucket` until the `CI` entry's `bucket` is `pass`
       (`fail` or `cancel`: report `landing failed: CI on PR <url>`, stop); `CI x64` and `CI Windows` are not waited for;
    5. `gh pr merge <n> --rebase --delete-branch`. Not mergeable (main moved, conflict): back to 11.1, at most 3 rounds, then report and stop;
    6. reports `landed`, the PR URL and the merged sha.
12. **After landing** (dev-loop Events `coder landed`): verify the PR is merged and the row on `origin/main` is `done`; do NOT wait for `CI` on main.
    Watch it in the background; a red `CI` on main still stops new parts. Then land the next `land-queued` part and refill. Landings stay one at a time.
13. **claunes-slice step 1**: always claim with `slice-queue.mjs claim <id> --branch <branch>` before Red, unless the prompt says the part was
    claimed for you (the loop). Step 6 (stop): `release <id> --blocked "<why>"` instead of committing `blocked` on the branch.
14. **claunes-coder.md step 5**: commit, push the branch, stop. No STATUS edit. Step 6: land through the PR per rule 11.
15. **STATUS.md line 3**: `Update your own row only, with node scripts/slice-queue.mjs claim and release. States: todo, in progress (since YYYY-MM-DD, user@host, branch b), done (commit), blocked (why). A claim older than 2 days is free.`
16. **DECISIONS.md**: decision 109's row gets ` Changed by slice 132: parked rows are set on main (release --blocked).` appended to its Why cell.

## Interfaces

```ts
// scripts/lib/sliceQueue.d.mts (additions)
export interface Claim { since: string; who: string; branch: string }
export function parseClaim(raw: string): Claim | null
export function isStaleClaim(row: StatusRow, today: string): boolean
export function claimStatus(markdown: string, id: string, opts: { who: string; branch: string; today: string }):
  { ok: true; markdown: string; line: string } | { ok: false; reason: 'unknown' | 'taken'; cell: string }
export function releaseStatus(markdown: string, id: string, opts: { who: string; blocked?: string; force?: boolean }):
  { ok: true; markdown: string; cell: string } | { ok: false; reason: 'unknown' | 'not-claimed' | 'not-owner'; cell: string; who?: string }
export function nextParts(repo: Repo, opts?: { running?: string[]; limit?: number; today?: string }):
  { start: string[]; waiting: Waiting[]; stale: { id: string; who: string; since: string }[] }
```

```
node scripts/slice-queue.mjs claim <id> --branch <branch> [--who <who>] [--today YYYY-MM-DD] [--repo <dir>]
node scripts/slice-queue.mjs release <id> [--blocked "<why>"] [--force] [--who <who>] [--repo <dir>]
```

## Decisions

Follows 43, 86 (review before landing), 108, 110, 111, 1442/1501 (only `CI` gates). Changes 109 (parking on main). New, asked of waldo on 2026-12-01 (released as decisions 1532-1544):

- **P1** (decision 1532) Claim before coding: every route pushes one dated line to main; a plain push is the lock. waldo: yes.
- **P2** (decision 1533) A claim is stale when it is 2 days old; `next` treats it as free. waldo: "when it's 2 days old - it's stale".
- **P3** (decision 1534) Parked parts are `blocked (<why>)` on main and never expire. waldo: as recommended.
- **P4** (decision 1535) Review before the PR; the PR opens only after `LAND` and carries the verdict and findings. waldo: yes.
- **P5** (decision 1536) The PR merges only after the `CI` check (Mac mini) on the PR is green. waldo: as recommended.
- **P6** (decision 1537) Rebase merge (`gh pr merge --rebase`). waldo: as recommended.
- **P7** (decision 1538) Claims go through `slice-queue.mjs claim <id>` (and `release`), exit 0 claimed, 3 taken. waldo: as recommended.
- **P8** (decision 1539) The branch is deleted on merge (`--delete-branch`). waldo: as recommended.
- **P9** (decision 1540) `<who>` is `git user.name@short-host`. waldo: as recommended.
- **P10** (decision 1541) The loop does not wait for `CI` on main after a merge; it watches it, and red still stops new parts. waldo: as recommended.
- **P11** (decision 1542) Main shows `in progress (since ...)` from claim to merge, `blocked` when parked, `done` at merge; no `review` rows. waldo: as recommended.
- **P12** (decision 1543) A coder may `--force-with-lease` only its own branch after a rebase; main is never force-pushed. waldo: as recommended.
- **P13** (decision 1544) Only the owner releases a claim (`--force` overrides); two parts, 132a then 132b. waldo: as recommended (both).

## Tests (Red first)

132a, `tests/sliceQueueClaim.test.ts` (pure):
- T1: `parseClaim('in progress (since 2026-12-01, waldo@MacMini1, branch feat/loop-131)')` → `{ since:'2026-12-01', who:'waldo@MacMini1', branch:'feat/loop-131' }`; `parseClaim('in progress (old session)')` → `null`.
- T2: `isStaleClaim` with since `2026-12-01`: today `2026-12-02` → false; `2026-12-03` → true; undated `in progress (x)` with today `2030-01-01` → false; `blocked (x)` → false.
- T3: `nextParts` on a fixture whose part `30a` row is a claim since `2026-12-01`: today `2026-12-02` → `30a` not in `start`; today `2026-12-03` → in `start` and `stale` = `[{ id:'30a', who:'waldo@MacMini1', since:'2026-12-01' }]`.
- T4: `claimStatus` on a `todo` row → `ok`, the row's state cell equals the claim line, the Notes cell unchanged, no other line changed.
- T5: `claimStatus` on a `done` row and on a fresh claim by `jan@PC` → `{ ok:false, reason:'taken' }`; on the same who and branch → `ok` with the new date.
- T6: `claimStatus` on an unknown id → `reason:'unknown'`.
- T7: `releaseStatus` by the owner → cell `todo`; with `blocked:'needs waldo'` → `blocked (needs waldo)`; by `jan@PC` → `not-owner` with `who:'waldo@MacMini1'`; with `force` → `ok`; on a `todo` row → `not-claimed`.

132a, `tests/sliceQueueClaimCli.test.ts` (scratch bare origin in a temp dir, two clones, each with `tests/fixtures/slices/basic` copied to `docs/slices`):
- T8: clone A `claim 30a --branch feat/a --who a@A --today 2026-12-01 --repo <A>` → exit 0, stdout `claimed 30a: in progress (since 2026-12-01, a@A, branch feat/a)`; `git show origin/main:docs/slices/STATUS.md` holds that cell; last commit message `Claim 30a: a@A`, touching only STATUS.md.
- T9: then clone B `claim 30a --branch feat/b --who b@B --today 2026-12-02 --repo <B>` → exit 3, stdout starts `taken 30a: in progress (since 2026-12-01`.
- T10: clone B with `--today 2026-12-03` → exit 0 (stale takeover), origin holds `b@B`.
- T11: a third clone pushes an unrelated commit to origin first; then clone A (whose local `main` is behind) runs `claim 32 --branch feat/a --who a@A --today 2026-12-01 --repo <A>` → exit 0, and `origin/main` holds both the unrelated commit and `Claim 32: a@A` (claim bases on the fetched `origin/main`, not the local branch).
- T12: `release 30a --who b@B --blocked "needs waldo" --repo <B>` → exit 0, cell `blocked (needs waldo)`; `release 30a --who a@A` on a claim of b@B → exit 3, stdout `claimed by b@B`.
- T13: after T8-T12, `git worktree list` in each clone shows no `claunes-claim-` worktree.
- T14: `claim` without `--branch` → exit 64.

132a edit, `tests/sliceQueueCli.test.ts`: `next --json` output gains `"stale":[]` on the basic fixture.

132b, `tests/claimFlowDocs.test.ts`:
- T15: dev-loop SKILL.md contains `slice-queue.mjs claim <id> --branch feat/loop-<id>` before the sentence that creates the worktree.
- T16: dev-loop SKILL.md contains `release <id> --blocked` and no longer contains `exists only on its own branch`.
- T17: dev-loop, claunes-slice and claunes-coder all contain `gh pr merge` with `--rebase --delete-branch`, and `workflow` `CI` with `bucket`; none contains `git push origin HEAD:main`.
- T18: claunes-slice SKILL.md no longer contains `If you picked it yourself`; it contains `slice-queue.mjs claim`.
- T19: claunes-coder.md does not contain `review (branch`.
- T20: every `--force-with-lease` in the three files is on the same line as `feat/loop-<id>` or `own branch`; none mentions `main` on that line.
- T21: STATUS.md line 3 equals rule 15's text.

132b edit, `tests/devLoopSkill.test.ts`: the coder prompt test asserts `Do not touch STATUS.md until told "land"` instead of the review row.

**Mutation (132a):** in `isStaleClaim` change the 2-day threshold to 1; T2 (`2026-12-02` → false) must fail.
**Mutation (132b):** put `git push origin HEAD:main` back into claunes-slice step 7; T17 must fail.

## Smoke

132a: in a scratch dir, `git init --bare origin.git`, two clones with a copy of `tests/fixtures/slices/basic` as `docs/slices`, an initial
commit pushed; run T8-T10 by hand with `node <repo>/scripts/slice-queue.mjs claim ... --repo <clone>`; confirm `git log origin/main` shows
`Claim 30a: ...` commits and no temp worktree remains. Never against the real `origin`.

132b: no app. `node scripts/slice-queue.mjs validate` prints `ok`; `npm test` green. The first real PR is the manual step below.

### Manual steps for waldo

1. Allow `git push --force-with-lease origin HEAD:feat/loop-*` for coders in auto mode (P12), if the classifier refuses it.
2. The first `/dev-loop` after 132b: confirm a PR opens with `## Review`, its `CI` check runs on the Mac mini, and it rebase-merges.
3. Tell every other coder (Windows laptop) to run `node scripts/slice-queue.mjs claim <id> --branch <b>` before starting, and to install `gh`.

## Files

- 132a owns `scripts/slice-queue.mjs`, `scripts/lib/sliceQueue.mjs`, `scripts/lib/sliceQueue.d.mts`, `tests/sliceQueueClaim.test.ts`,
  `tests/sliceQueueClaimCli.test.ts`; edits `tests/sliceQueue.test.ts`, `tests/sliceQueueCli.test.ts` (the `stale` field only).
- 132b owns `.claude/skills/dev-loop/SKILL.md`, `.claude/skills/claunes-slice/SKILL.md`, `.claude/agents/claunes-coder.md`,
  `tests/claimFlowDocs.test.ts`; edits `tests/devLoopSkill.test.ts`, `docs/slices/STATUS.md` (line 3 only), `DECISIONS.md` (decision 109 row only).
- 132b after 132a; never in parallel with another part that edits the dev-loop or claunes-slice skills.

## Done when

Both parts: `npm test`, `npm run typecheck`, `node scripts/slice-queue.mjs validate` green; `claunes-reviewer` LAND; landed. 132a lands the
old way (push to main): the PR flow exists only after 132b. 132b is the last part landed the old way.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
