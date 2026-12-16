---
slice: 181
title: Claims off main
parts: 181a, 181b
depends: 132
owns.181a: scripts/slice-queue.mjs, scripts/lib/sliceQueue.mjs, scripts/lib/sliceQueue.d.mts, tests/sliceClaimsBranch.test.ts, tests/sliceClaimsBranchCli.test.ts
edits.181a: tests/sliceQueue.test.ts, tests/sliceQueueCli.test.ts, tests/sliceQueueClaim.test.ts, tests/sliceQueueClaimCli.test.ts
owns.181b: .claude/skills/dev-loop/SKILL.md, .claude/skills/claunes-slice/SKILL.md, .claude/agents/claunes-coder.md, .claude/skills/claunes-spec/SKILL.md, tests/claimsBranchDocs.test.ts
edits.181b: tests/claimFlowDocs.test.ts, tests/devLoopSkill.test.ts, docs/slices/STATUS.md, docs/slices/README.md, DECISIONS.md, CLAUDE.md
---

# Slice 181: Claims off main

`queued`. Depends on: 132 (done). Decisions: 108-111, 118, 1532-1544, 2030, 2036, 2038, 2039-2052. Owns: see the frontmatter. Workflow only:
no app code, no release needed.

## Goal

Every coder (waldo's, PunkyGP's, SorenKlemmensen's, Delbast's) can still claim, release and park a slice part once main only takes
pull requests (the ruleset of decision 2030): claims and blocked notes move from `docs/slices/STATUS.md` on main to a file
`claims.md` on an unprotected branch `slice-claims`, where the push is still the lock, and `next` reads main's STATUS with the claims
laid over it. Out of scope: turning on the rulesets (waldo does that after 181b lands, decision 2036), any app change, the release
flow, the reviewer agent, how `done` reaches main (still the coder's PR, claunes-slice step 7.1).

## Verified against the code (2026-12-16, commit fefba36)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `claim` and `release` fetch origin, read `docs/slices/STATUS.md` at `origin/main`, change one row in a temp detached worktree, commit and push `HEAD:main`; a rejected push retries, 3 tries | `scripts/slice-queue.mjs:133-176` (`changeStatus`) | The same loop moves to `origin/slice-claims` and `claims.md`; the temp worktree is no longer needed (rule 9) |
| The claim line is `in progress (since YYYY-MM-DD, <who>, branch <b>)`; `<who>` defaults to `<git user.name>@<short host>` | `scripts/lib/sliceQueue.mjs:430-434,496`; `slice-queue.mjs:125-128` | Same text in `claims.md`; `parseClaim` and `isStaleClaim` stay as they are |
| `claimStatus` and `releaseStatus` find the row with `findRow`, decide on it, and rewrite only the state cell with `withCell` | `sliceQueue.mjs:452-523` | They are replaced by claims-file functions (rule 7); `findRow`, `withCell` may stay for other uses or go |
| `release` writes `blocked (<why>)` with `--blocked`, else `todo`; only the claim's owner may release unless `--force`; exit 3 `claimed by <who>` / `not claimed <id>: <cell>` | `sliceQueue.mjs:505-516`; `slice-queue.mjs:204-213` | Same outcomes, written to `claims.md`: release without `--blocked` removes the line |
| `parseStatus` reads any markdown table: first cell starting with an id, second cell the state; first word decides the state, `in` gives `in_progress` | `sliceQueue.mjs:134-152` | `claims.md` is parsed with `parseStatus` unchanged |
| `next` loads `STATUS.md` from a folder (`loadRepo(dir)`, default `docs/slices`), and every state lookup goes through `rowOfPart` | `sliceQueue.mjs:162-166,194-200`; `slice-queue.mjs:225,238` | The overlay goes into `rowOfPart` (and so into `stateOfId`, `validate`, `nextParts`) |
| A claim older than 2 calendar days is free again (`STALE_DAYS = 2`); blocked and undated rows never are | `sliceQueue.mjs:359-360,449-454` (decision 1533) | Unchanged; it now applies to claim lines in `claims.md` |
| Only `todo` and `ready` are runnable | `sliceQueue.mjs:26` (`RUNNABLE`) | The overlay applies only when main's row is `todo` or `ready` (P2) |
| claunes-spec step 6 runs `next` on a `git archive origin/main docs/slices scripts` copy, which has no git | `.claude/skills/claunes-spec/SKILL.md:89-92` | `--claims <file>` exists for it (P5); 181b changes step 6 |
| On main today 4 rows are `blocked (...)`: 151b, 151c, 154c, 158b; none is `in progress` | `grep -n -E "\| (in progress\|blocked)" docs/slices/STATUS.md` → lines 247, 248, 259, 268 | `claims-init` moves exactly those (rule 11); no claim to migrate |
| Since 2026-12-01 the STATUS commits on main are waldo's (183) and Gunter Peeters' (31) | `git log --format=%an --since=2026-12-01 -- docs/slices/STATUS.md \| sort \| uniq -c` | Collaborators do claim today; their pushes to main fail once the ruleset is on |
| Under the ruleset waldo's direct push to main passes as a bypass; a collaborator's would not | Decision 2038 (scratch repo `waldo1001/claunes-ruleset-test`, 2026-12-16) | After 181b nobody pushes STATUS lines to main any more; the claims branch carries them |
| dev-loop and claunes-slice tell coders to claim and release on main, and tell waldo to set a parked row back to `todo` on main | `.claude/skills/dev-loop/SKILL.md:29-30,41-46,73,90-96,110`; `.claude/skills/claunes-slice/SKILL.md` (claim step); `.claude/agents/claunes-coder.md:23-26` | 181b rewrites those lines |
| `tests/claimFlowDocs.test.ts` pins sentences of the claim flow in the three skill files; `tests/devLoopSkill.test.ts` pins headings | `tests/claimFlowDocs.test.ts`, `tests/devLoopSkill.test.ts:15-30` | 181b updates the pinned sentences it changes, keeps the headings |
| `tests/sliceQueueClaimCli.test.ts` fails on Windows CI with EPERM on its temp clones (also on main) | CI Windows run 49669974909 (main 21768fc): `FAIL tests/sliceQueueClaimCli.test.ts ... EPERM` | New CLI tests remove temp clones with `rmGitTree` (`tests/fakes/rmGitTree.ts`) |

## Behaviour

**The claims file** (`scripts/lib/sliceQueue.mjs`)

1. Branch `slice-claims`, file `claims.md` at the branch root, nothing else in the branch. Exact text, LF line ends, the table rows
   sorted by part id with `comparePartIds` (rule 6), ending in one newline:

   ```
   # Slice claims

   Written only by node scripts/slice-queue.mjs claim, release, unblock and claims-init (slice 181). A part's state is its row in docs/slices/STATUS.md on main, unless that row is todo or ready and a line here names the part.

   | Part | State |
   |---|---|
   | 151b | blocked (M1: ...) |
   ```

   With no lines the table keeps its header and separator. Read with `parseStatus`. A cell may not contain `|` or a line break
   (the CLI already refuses such `--who`, `--branch`, `--blocked`).
2. `renderClaims(rows)` writes that text from `{ id, raw }[]`; `parseClaims(markdown)` is `parseStatus(markdown)`. A part id appears
   at most once; `renderClaims` throws `duplicate part <id>` otherwise.

**The overlay** (P2)

3. `effectiveRow(repo, partId)`: take the main row (`rowOfPart` as today). If it is null, null. If its state is `todo` or `ready` and
   `repo.claims` has a row with the same id, return that claims row (`in_progress` or `blocked`, with its `raw`). Otherwise return the
   main row. `rowOfPart` callers in `stateOfId`, `validate` and `nextParts` use `effectiveRow`; `Repo` gains `claims: StatusRow[]`.
   A main row `done` always wins, so a landed part's old line changes nothing.
4. `stale` in `next` is computed on the effective row, as today.

**Reading the claims in `next` and `validate`** (`scripts/slice-queue.mjs`, P5, P12)

5. Source, first match wins:
   1. `--claims <file>`: that file (read error → exit 1, `claims: cannot read <file>`).
   2. `--dir <folder>` given: `<folder>/claims.md` when it exists, else no claims (an empty list).
   3. Otherwise `git show origin/slice-claims:claims.md` in the repo of the script. Missing → exit 1 with exactly
      `claims: origin/slice-claims not found; run git fetch origin, or pass --claims <file>`.
   `next` never fetches. `validate` reads claims the same way and additionally reports `claims.md: part <id> has no STATUS row` for a
   claims line whose id has no main row (exit 1, with the other errors).
6. `comparePartIds(a, b)`: by the number, then by the letter (`99` < `151b` < `154c` < `180a`; `151` < `151a`). Used for the file
   order only; the `next` candidate order stays as today.

**Writing: claim, release, unblock** (P1, P7, P8, P9, P11)

7. Pure functions on `(claimsMarkdown, statusMarkdown, specs, id, opts)`, each returning `{ ok: true, markdown, line|cell }` or
   `{ ok: false, reason, ... }`, the part id resolved with `resolveRowId(statusMarkdown, specs, id)`:
   - `claimInClaims`: unknown row on main → `unknown`. Effective state free when: main row runnable and no claims line; or the claims
     line is a stale claim; or it is the same `who` and `branch` (claim again: unchanged text). Main row `done`, `review`, `blocked`
     or `other`, or a live claim of someone else, or a claims `blocked` line → `taken` with the effective cell. Writes
     `in progress (since <today>, <who>, branch <branch>)`.
   - `releaseInClaims`: no claims line, or a `blocked` line → `not-claimed` with the effective cell. Other owner without `--force` →
     `not-owner`. With `--blocked <why>` the line becomes `blocked (<why>)`; without it the line is removed.
   - `unblockInClaims` (new, P7, P9): only a `blocked` claims line is removed. No line → `not-blocked` with the effective cell; an
     `in progress` line → `not-blocked`. Anyone may run it (no owner check).
   - Every successful write also removes the lines of parts whose main row is `done` (P10), then renders with rule 1.
8. CLI outcomes (same codes as slice 132): claim ok → stdout `claimed <id>: <line>`, exit 0; `taken` → `taken <id>: <cell>`, exit 3;
   release ok → `released <id>: <cell or "todo">`, exit 0; `not-owner` → `claimed by <who>`, exit 3; `not-claimed` →
   `not claimed <id>: <cell>`, exit 3; unblock ok → `unblocked <id>`, exit 0; `not-blocked` → `not blocked <id>: <cell>`, exit 3;
   `unknown` → stderr `unknown part <id>`, exit 1. The commit messages stay `Claim <id>: <who>` and `Release <id>: <cell>`, plus
   `Unblock <id>: <who>`.
9. The write loop `changeClaims(decide)` replaces `changeStatus`: up to 3 tries of: `git fetch origin`; `origin/main` and
   `origin/slice-claims` must both exist (no `origin/slice-claims` → exit 1, stderr
   `claims: origin/slice-claims not found; run node scripts/slice-queue.mjs claims-init`); read `STATUS.md` at `origin/main` and
   `claims.md` at `origin/slice-claims`; decide; same text → exit 0 with the stdout, no commit; else make the commit without a
   worktree: `git hash-object -w --stdin` (the new text), `git mktree` (one entry `100644 blob <sha>\tclaims.md`), `git commit-tree
   <tree> -p origin/slice-claims -m <message>`, then `git push --no-follow-tags origin <commit>:refs/heads/slice-claims`. A rejected
   push starts the next try; after 3: stderr `push rejected 3 times: <git error>`, exit 1. Author and committer are git's
   configured identity (the same that names `<who>`).
10. Nothing in `claim`, `release` or `unblock` pushes to `main` any more.

**Creating the branch** (P6, P13)

11. `node scripts/slice-queue.mjs claims-init`: `git fetch origin`; `origin/slice-claims` exists → stderr
    `claims: origin/slice-claims exists`, exit 1. Else build `claims.md` with one line per row of `STATUS.md` on `origin/main` whose
    state is `in_progress` or `blocked`, `raw` copied as is, sorted by rule 6; commit with no parent
    (`git commit-tree <tree> -m "Claims: init from main"`); push with
    `git push --force-with-lease=refs/heads/slice-claims: origin <commit>:refs/heads/slice-claims` (the empty lease: only when the
    branch does not exist). Push rejected → stderr `claims: push rejected: <git error>`, exit 1. Ok → stdout
    `claims-init: <n> lines (<ids comma separated or "none">)`, exit 0. It never changes main.

**181b: the switch-over and the texts**

12. `claims-init` runs on the real repo right after 181a merges, by the session running the loop (decision 2066, amends P13); 181b's
    coder still runs it first when landing and takes exit 1 `origin/slice-claims exists` as done. 181b's PR sets to `todo` every main
    row that `claims-init` copied and that is still `blocked (...)` or `in progress (...)` on main at that moment (the four rows 151b,
    151c, 154c, 158b, and any other such row; decision 2067), keeping the Notes cell, so `next` shows them through the overlay and
    `release`/`unblock` work on their copied lines.
13. `docs/slices/STATUS.md` header line 3 becomes exactly: `Rows here change only through pull requests. Claims and blocked notes
    live in claims.md on the branch slice-claims, written with node scripts/slice-queue.mjs claim, release and unblock. States:
    todo, in progress (since YYYY-MM-DD, user@host, branch b), done (commit), blocked (why). A claim older than 2 days is free.`
14. dev-loop: the claim, release and park sentences name the branch `slice-claims`; `git fetch origin` before every `next` (already
    in step 3 of Refill: keep it); the parked-row text "tell waldo to set the row back to `todo`, a one-line STATUS commit on
    `origin/main` that only he makes" becomes "run `node scripts/slice-queue.mjs unblock <id>` (anyone may), then claim again"; the
    Never line becomes "Push to main yourself (only a coder lands, through a pull request, after `LAND`; claims go to `slice-claims`,
    never to main); never force-push main or `slice-claims`; never run two landings at once."
15. claunes-slice and claunes-coder: the claim and release steps say the line goes to `slice-claims`; nothing else in their land steps
    changes.
16. claunes-spec step 6: after the archive, `git show origin/slice-claims:claims.md > "$t/claims.md"` and run
    `node scripts/slice-queue.mjs next --parallel 4 --json --claims "$t/claims.md"` (and `validate --claims "$t/claims.md"`).
17. `CLAUDE.md`, the line that names `slice-queue.mjs ... validate|next|reserve`: add `claim|release|unblock (claims on the branch
    slice-claims, slice 181)`.
18. After 181b lands, waldo turns on (decision 2036, P4): the main ruleset of decision 2030, and a second ruleset on `slice-claims`
    with only `deletion` and `non_fast_forward`. Manual step, not code.

## Interfaces

```ts
// scripts/lib/sliceQueue.d.mts (add; keep the existing exports)
export interface Repo { specs: SliceSpec[]; status: StatusRow[]; claims: StatusRow[]; noFrontmatter: string[]; errors: string[] }
export function loadRepo(slicesDir: string, claimsMarkdown?: string | null): Repo
export function comparePartIds(a: string, b: string): number
export function parseClaims(markdown: string): StatusRow[]
export function renderClaims(rows: { id: string; raw: string }[]): string
export function effectiveRow(repo: Repo, partId: string): StatusRow | null
export function claimsFromStatus(statusMarkdown: string): { id: string; raw: string }[]   // rule 11
type Write = { ok: true; markdown: string; line?: string; cell?: string } | { ok: false; reason: 'unknown' | 'taken' | 'not-claimed' | 'not-owner' | 'not-blocked'; cell: string; who?: string }
export function claimInClaims(claims: string, status: string, specs: SliceSpec[], id: string, o: { who: string; branch: string; today: string }): Write
export function releaseInClaims(claims: string, status: string, specs: SliceSpec[], id: string, o: { who: string; blocked?: string; force?: boolean }): Write
export function unblockInClaims(claims: string, status: string, specs: SliceSpec[], id: string): Write
```

```
node scripts/slice-queue.mjs validate [--dir <slicesDir>] [--claims <file>]
node scripts/slice-queue.mjs next [--parallel N] [--running id,id] [--dir <slicesDir>] [--claims <file>] [--json] [--today YYYY-MM-DD]
node scripts/slice-queue.mjs claim <id> --branch <branch> [--who <who>] [--today YYYY-MM-DD] [--repo <dir>]
node scripts/slice-queue.mjs release <id> [--blocked "<why>"] [--force] [--who <who>] [--repo <dir>]
node scripts/slice-queue.mjs unblock <id> [--who <who>] [--repo <dir>]
node scripts/slice-queue.mjs claims-init [--repo <dir>]
```

`loadRepo(dir, claimsMarkdown)`: `claimsMarkdown` null or undefined means no claims. The CLI resolves the source by rule 5 and passes
the text.

## Decisions

Followed: 108-111 (queue and frontmatter), 118 (numbers), 1532-1544 (claim first, 2-day stale rule, exit codes), 2030 (the main
ruleset), 2036 (the ruleset waits for this slice), 2038 (waldo's bypass and `--admin`).

Asked of waldo on 2026-12-16; P<n> is decision 2038 + n (2039-2052):

- P1 Where a claim lives: one branch `slice-claims` with one file `claims.md`; claim, release and unblock push there with the push as
  the lock.
- P2 How `next` combines: the claims overlay main; a part's state is main's row unless that row is `todo`/`ready` and `claims.md` has a
  line for it. A `done` row on main always wins.
- P3 Blocked: in progress and blocked both live in `claims.md`; the 4 blocked rows on main move there once, and main's rows become
  `todo` in 181b's PR.
- P4 Protecting `slice-claims`: a second ruleset with only `deletion` and `non_fast_forward`, set up by waldo with the main ruleset.
- P5 Reading the claims: `next` and `validate` read `origin/slice-claims:claims.md` with git, or `--claims <file>`; with neither (and
  no `--dir`) exit 1 with the message of rule 5. claunes-spec step 6 passes `--claims`.
- P6 Creating the branch: a one-off `claims-init` builds it from main's `in progress` and `blocked` rows; claim, release and unblock
  refuse (exit 1, hint) while it is missing.
- P7 Freeing a blocked part: a new command `unblock <id>`, which anyone may run.
- P8 Parts: 181a code and tests, 181b skills, STATUS, README, decisions, after 181a.
- P9 `unblock` on an `in progress` claim: refuses, exit 3, `not blocked <id>: <cell>`.
- P10 Cleanup: every claim, release and unblock also drops the lines of parts that are `done` on main.
- P11 Order in `claims.md`: by part id, number then letter.
- P12 `--dir` without `--claims`: read `<dir>/claims.md` when present, else no claims.
- P13 `claims-init` is run by 181b's coder as the first step of landing, before its PR; `exists` counts as done.
- P14 User guide and changelog: neither; the app does not change.

## Tests (Red first)

181a, `tests/sliceClaimsBranch.test.ts` (pure functions, strings in memory):

- `comparePartIds` sorts `['180a','99','151b','151','154c','151a']` to `['99','151','151a','151b','154c','180a']`.
- `renderClaims([])` equals the rule 1 text with an empty table; `renderClaims` of two rows given out of order writes them sorted;
  a duplicate id throws `duplicate part 151b`.
- `parseClaims(renderClaims(rows))` gives the same ids and raws back (round trip, with a `blocked (a, b: c)` raw).
- `effectiveRow`: main `todo` + claims `in progress (...)` → the claims row; main `done` + claims line → main `done`; main `review` +
  claims line → main `review`; main `todo`, no line → main `todo`; unknown part → null.
- `nextParts` on a fixture repo with `claims` set: a part with a live claims line is not in `start`; one with a 2-day-old claims line
  is in `start` and in `stale`; a part with a `blocked` claims line is not in `start`; a part after a `done` part with an old claims
  line starts.
- `claimInClaims`: free part → line `in progress (since 2026-12-16, a@h, branch feat/loop-9a)`; same who and branch again → same
  markdown; other who on a live claim → `taken` with the cell; stale claim of another → ok; claims `blocked` line → `taken`; main
  `done` → `taken`; unknown id → `unknown`.
- `releaseInClaims`: own claim, no `--blocked` → the line is gone; with `blocked: 'M1'` → `blocked (M1)`; other owner →
  `not-owner` with `who`; with `force` → ok; no line → `not-claimed`; a `blocked` line → `not-claimed`.
- `unblockInClaims`: `blocked` line → gone; `in progress` line → `not-blocked`; no line → `not-blocked`.
- Cleanup: a claims file with a line for a part that is `done` on main loses that line on any successful write.
- `claimsFromStatus` on a STATUS text with `todo`, `done`, `blocked (x)` and `in progress (...)` rows returns only the last two, sorted.
- `resolveRowId` is used: claiming part `181` of a single-part slice whose STATUS row is `181` writes a line `181`.

181a, `tests/sliceClaimsBranchCli.test.ts` (spawn the script with `process.execPath` and `ELECTRON_RUN_AS_NODE=1`, a bare scratch
origin with `main` holding a fixture `docs/slices` and a clone as `--repo`; temp folders removed with `rmGitTree`):

- `claims-init` on an origin without the branch → exit 0, stdout `claims-init: 2 lines (151b, 158b)` for a fixture with those two
  blocked rows; `git show origin/slice-claims:claims.md` equals `renderClaims` of them; `git log origin/main` is unchanged; the
  branch commit has no parent. A second run → exit 1, stderr `claims: origin/slice-claims exists`.
- `claim 9a --branch feat/loop-9a --who a@h` before `claims-init` → exit 1, stderr contains `run node scripts/slice-queue.mjs claims-init`.
- After `claims-init`: `claim` → exit 0, the line is on `origin/slice-claims`, `origin/main` has no new commit; a second `claim` by
  `b@h` → exit 3 `taken 9a: in progress (...)`.
- `release 9a --who a@h --blocked "needs M1"` → `claims.md` holds `blocked (needs M1)`; `claim 9a --who b@h` → exit 3;
  `unblock 9a --who b@h` → exit 0 `unblocked 9a`; `claim 9a --who b@h` → exit 0.
- `unblock` on an in-progress claim → exit 3 `not blocked 9a: in progress (...)`.
- Race: two clones claim the same part at once (spawned together); exactly one exit 0 and one exit 3, and `claims.md` holds one line.
- `next --repo` style default source: in the clone after `git fetch`, `next --json` (no `--dir`) lists a claimed part neither in
  `start`; without the branch (fresh origin) it exits 1 with the rule 5 message.
- `next --dir <fixture> --json` with a `claims.md` in the fixture honours it; without one, behaves as before (existing tests pass unchanged).
- `next --claims <file>` uses that file; a missing file → exit 1 `claims: cannot read <file>`.
- `validate --dir <fixture>` with a `claims.md` line for an id without a STATUS row → exit 1 and
  `claims.md: part 77z has no STATUS row`.

181a edits: the existing claim tests in `tests/sliceQueueClaim.test.ts` and `tests/sliceQueueClaimCli.test.ts` that assert a push to
`main` are rewritten to the claims branch (same cases, same exit codes); `tests/sliceQueue.test.ts` and `tests/sliceQueueCli.test.ts`
only where `Repo` gains `claims`.

181b, `tests/claimsBranchDocs.test.ts`: dev-loop, claunes-slice and claunes-coder contain `slice-claims` and none of them contains
`origin/main` together with `claim` in one sentence; dev-loop contains `slice-queue.mjs unblock`; claunes-spec step 6 contains
`--claims`; the `STATUS.md` header line equals the rule 13 text; rows 151b, 151c, 154c and 158b in `STATUS.md` start with `todo`, and no
row of `STATUS.md` starts with `blocked` or `in progress` (rule 12, decision 2067).

**Mutation (181a):** in `effectiveRow`, drop the `todo`/`ready` check so a claims line always wins. The test "main `done` + claims
line → main `done`" fails, and so does "a part after a `done` part with an old claims line starts".

## Smoke

No app launch: this slice changes no app code. Run in a scratch folder only:

```
t=$(mktemp -d) && git init -q --bare -b main "$t/origin.git" && git clone -q "$t/origin.git" "$t/a" && git clone -q "$t/origin.git" "$t/b"
```

Copy `docs/slices` (STATUS.md and one spec with part `9a`, plus one `blocked (x)` row `8a`) into `$t/a`, commit, push main; then
from the repo: `node scripts/slice-queue.mjs claims-init --repo $t/a` (expect `1 lines (8a)`), `claim 9a --branch feat/loop-9a --repo
$t/a --who a@h` (0), `claim 9a --branch feat/loop-9a --repo $t/b --who b@h` (3), `release 9a --repo $t/a --who a@h --blocked x` (0),
`unblock 9a --repo $t/b --who b@h` (0), and `git -C $t/a log --oneline origin/main` shows only the fixture commit. Remove `$t` with
`rm -r -f` on that exact path.

Manual steps for waldo (after 181b lands): turn on both rulesets (rule 18); then one collaborator claim from Gunter's machine as the
live check.

## User guide and changelog

Nothing visible to the user.

## Files

181a owns `scripts/slice-queue.mjs`, `scripts/lib/sliceQueue.mjs`, `scripts/lib/sliceQueue.d.mts`, `tests/sliceClaimsBranch.test.ts`,
`tests/sliceClaimsBranchCli.test.ts`; edits the four existing slice-queue test files named in the frontmatter.
181b owns `.claude/skills/dev-loop/SKILL.md`, `.claude/skills/claunes-slice/SKILL.md`, `.claude/agents/claunes-coder.md`,
`.claude/skills/claunes-spec/SKILL.md`, `tests/claimsBranchDocs.test.ts`; edits `tests/claimFlowDocs.test.ts`,
`tests/devLoopSkill.test.ts` (pinned sentences only), and one-line edits to `docs/slices/STATUS.md` (header, four rows, its own row),
`docs/slices/README.md` (its row), `DECISIONS.md` (P1-P14 at release), `CLAUDE.md` (rule 17).
181b runs after 181a; never in parallel with any slice that edits the slice-queue scripts or the three loop skill files.

## Done when

181a: the tests above green, `npm test` and `npm run typecheck` green, the mutation shown, review LAND, landed through a PR
(claunes-slice step 7). 181b: `claims-init` run (rule 12), the texts changed, the docs test green, review LAND, landed through a PR,
and `node scripts/slice-queue.mjs next --json` on the main checkout (after `git fetch origin`) shows 151b, 151c, 154c and 158b as not
startable. Then waldo's rule 18.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
