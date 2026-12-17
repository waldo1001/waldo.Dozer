---
slice: 189
title: GitHub watch: the flake check reads real logs
depends: 187
owns.189: scripts/github-watch.mjs, scripts/lib/githubWatch.mjs, scripts/lib/githubWatch.d.mts, tests/githubWatch.test.ts, tests/githubWatchMainFailures.test.ts, tests/githubWatchRecheck.test.ts, tests/fixtures/githubWatch/**, .claude/skills/github-watch/SKILL.md, .claude/skills/github-watch/issue-flow.md, .claude/skills/github-watch/pr-flow.md, tests/githubWatchSkillCommands.test.ts
---

# Slice 189: GitHub watch: the flake check reads real logs

`queued`, released by waldo 2026-12-17. Depends on: 187 (done). Decisions: 1501, 2012-2038, 2109-2122; 2132-2136 (P1-P5 below, P<n> = decision 2131+n) and 2155 (P6). Revised 2026-12-17 after the first review: P6. Owns: see the frontmatter.

## Goal

`main-failures` (slice 187a) returns an empty list for every workflow, so a flaky test on main still counts against a PR and no flaky-test stub is ever opened. Afterwards it finds main's failing tests in real `gh` logs, on Windows too. The scan also stops losing three kinds of items: a bump PR that waited for a check, an item reset with `ledger forget-seen`, and an item whose session got `STUCK`.

Out of scope: fixing any flaky or broken test, rerunning CI (never, decision 2110), changing `ci-windows.yml`, `stub open`, the sandbox and `wt` commands, `posting.md`, `.claude/settings.json`, app code.

## Verified against the code (2026-12-17, commit 2c331d7)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `gh run view <id> --log-failed` prints colour codes as the caret character and a bracket (bytes `5e 5b 5b 32 32 6d` = `^[[22m`), not as ESC bytes | `gh run view 49861429038 --log-failed`, piped to `xxd` | Slice 187's table said "a real byte"; that was wrong |
| `parseFailedTests` strips only the ESC form, so it finds 0 tests in real logs; with both forms stripped it finds 1, 3, 7 and 1 | `scripts/lib/githubWatch.mjs:320-336`; trial on runs 49861429038, 49814318541, 50041726890, 50012482951 | Behaviour 1 |
| The tests build their log lines with ESC bytes, so they pass on the broken parser | `tests/githubWatchMainFailures.test.ts` (`ESC`, `failLine`) | The fixture becomes a captured real log |
| `main-failures` reads only runs with conclusion `failure`; the Windows job has `continue-on-error: true`, so its run says `success` while the job says `failure` | `scripts/github-watch.mjs` `mainFailures`; `.github/workflows/ci-windows.yml:35`; `gh run view 50041726890 --json jobs` | Behaviour 2 |
| `--log-failed` on that "successful" Windows run prints the failing tests; on a green x64 run it prints 0 bytes and exits 0 | runs 50041726890 (7 distinct tests), 50051693654 | Every finished run can be read the same way |
| Of main's last 20 completed Windows push runs 8 finished and 12 were cancelled; for x64 18 and 2 | trial, `gh run list --workflow <w> --branch main --event push --status completed --limit 100` | P1 |
| Reading 20 finished runs takes 42 s (x64) and 44 s (Windows) | trial | The skill gives the command a longer Bash timeout |
| With both fixes, all failing tests of #105 on x64 (1) and Windows (5) are also failures of main | trial with `mainOwnsFailure` | The rule of decision 2120 works on real data |
| On Windows one test fails in 20 of 20 finished runs, three in 7 | trial | Those are broken, not flaky: P2 |
| A finished check does not change a PR's `updatedAt` | `gh pr view 112` and `114 --json updatedAt,statusCheckRollup`: checks completed up to 1 h 23 min after `updatedAt` | A `WAIT` PR never comes back: P3 |
| `statusCheckRollup` gives per check `__typename`, `workflowName`, `status`, `conclusion`, and one entry per workflow for #105, which had 3 attempts of x64 | `gh pr view 105 --json statusCheckRollup` | One read per waiting PR is enough |
| `selectItems` skips every item not updated since the watermark, before it looks at the ledger | `scripts/lib/githubWatch.mjs` `selectItems`; trial with a `FIX` and a `STUCK` entry without `seenUpdatedAt`: both `not updated since the watermark` | `forget-seen` alone has no effect and a `STUCK` item is lost: P4 |
| The skill says of a `STUCK` item "the next run tries again", and of `WAIT CI` "the next run looks again" | `.claude/skills/github-watch/SKILL.md` Turn 1 step 2; `pr-flow.md:68` | True only after this slice |
| With the filter `!e.loop` in `recheckNames` (the first version of this spec), an issue with `loop` set that got `STUCK` or `forget-seen` never came back; `selectItems` does not look at `loop`, and `followUps` checks `FOLLOW_UP_END` itself | review of c27bb39: `scripts/lib/githubWatch.mjs:427`, `:141-170`, `:182` | Drop the filter: P6 |
| `ghOrThrow` throws where `gh` ends the process | `scripts/github-watch.mjs` `ghOrThrow` | One unreadable item must not end the scan |
| No user guide page mentions the watch | slice 187's table | Nothing visible to the user |

## Behaviour

All code is in `scripts/github-watch.mjs` with the pure logic in `scripts/lib/githubWatch.mjs` (types in `scripts/lib/githubWatch.d.mts`).

1. **Colour codes.** `parseFailedTests` strips both forms with `/(?:\x1b|\^\[)\[[0-9;]*m/g`, then matches as today.
2. **`main-failures`.** It runs `gh run list --workflow <file> --branch main --event push --status completed --limit 100 --json databaseId,conclusion`. `finishedRuns(rows, limit)` keeps the rows whose `conclusion` is `success` or `failure`, in gh's order (newest first), and takes the first `limit`. Then `gh run view <id> --log-failed` for each of them, smallest id first. `--limit` still means the number of finished runs: default 20, 1 to 50. The output shape, the sort order, the exit codes and the 512 MB buffer stay; `runs` is the number of finished runs read.
3. **Rechecks in `scan`.** After `selectItems`, `recheckNames(state, items)` returns, sorted by kind then number, the `pr-` and `issue-` names of the ledger that are not already in `items`, have a `verdict`, and either have no `seenUpdatedAt` or have a verdict that starts with `WAIT `. The `loop` key plays no part here (P6): `followUps` alone reads it, so a follow-up still runs once (decision 2027), and neither `ledger stuck` nor `forget-seen` changes it. For each name `scan` reads, with `ghOrThrow`:
   - a PR: `gh pr view <n> --json number,title,url,author,updatedAt,isDraft,state,statusCheckRollup`
   - an issue: `gh issue view <n> --json number,title,url,author,updatedAt,state`

   When that throws, the name goes to `skipped` with `could not be read: <message>` and the scan goes on.
4. **`selectRechecks({ rows, state, self })`** decides per row, first match wins:

   | Condition | Result |
   |---|---|
   | `state` is not `OPEN` | skipped, `closed` |
   | an own PR, or a draft that is not the bump bot's | skipped with the two texts `selectItems` uses today |
   | the entry has no `seenUpdatedAt` | item, reason `retry` |
   | verdict starts with `WAIT x64` and `checksReady('WAIT x64', rollup)` | item, reason `checks finished` |
   | verdict starts with `WAIT CI` and `checksReady('WAIT CI', rollup)` | item, reason `checks finished` |
   | otherwise | skipped, `still waiting for its checks` |

   An item has the same fields as one of `selectItems`. `scan` adds them to `items` and sorts the whole list by `updatedAt`, oldest first. A name that `selectItems` had skipped keeps only its recheck row in `skipped`, and none when it became an item. `doneAt` and `truncated` do not change.
5. **`checksReady(verdict, rollup)`.** `WAIT x64`: there is at least one entry with `workflowName` `CI x64`, and all of those have `status` `COMPLETED` and `conclusion` `SUCCESS`. `WAIT CI`: there is at least one entry and none is pending. Pending means: an entry with a `status` other than `COMPLETED`, or an entry without `status` whose `state` is `PENDING` or `EXPECTED`.
6. **`ledger stuck <name> --seen <iso>`** (new). `markStuck(state, name, seen)` sets the verdict to `STUCK`. When the verdict before was not `STUCK` it removes `seenUpdatedAt`, so the next scan returns the item once (reason `retry`). When it was already `STUCK` it sets `seenUpdatedAt` to `--seen`, so the item stays quiet until GitHub activity or `forget-seen`. It prints the entry. Without `--seen`: exit 1, `ledger stuck needs --seen <iso>`. Only `pr-` and `issue-` names; another name: exit 1, `<name>: only a pr- or issue- item can be stuck`.
7. **Header and usage.** Both name `ledger stuck`. The header line of `main-failures` says `the failing tests of main's last finished push runs`. The comment of `forgetSeen` stays true and needs no change.
8. **SKILL.md.**
   - The decision range gains `2132-2136 and 2155`, next to the literal `2109-2120`.
   - "Long commands" also names `main-failures` (it reads 20 logs; 600000 ms).
   - Turn 1 step 2, the `STUCK` paragraph: run `node scripts/github-watch.mjs ledger stuck <name> --seen <the scan row's updatedAt>` instead of `ledger set`. The next run retries the item once; a second `STUCK` waits for activity on GitHub or for waldo's `ledger forget-seen`. This is only for an item whose session gave no verdict; a stub that fails to open in step 4 is reported as `STUCK` there but its ledger entry is not touched.
   - Every `<new|updated>` becomes `<new|updated|retry|checks finished>`, here, in `issue-flow.md` and in `pr-flow.md`.
   - Step 4, the source URL of a flake: only `ci-x64.yml`.
   - The report gets the line `Also failing on main (Windows): <file> > <name>; ...` for an item whose `analysis.md` has it.
9. **pr-flow.md, V2 point 1.** A failure main owns does not change the verdict on either workflow. Only a failure of `CI x64` gets a key on the `flakes:` line and a `stub.md`. A `CI Windows` failure that main owns goes on one line `windows on main: <file> > <name>; ...` in `analysis.md` and `verification.md`, with no key and no stub. "main's last 20 push runs" becomes "main's last 20 finished push runs", and the stub text becomes "fails on main in <k> of the last 20 finished runs".

## Interfaces

```
node scripts/github-watch.mjs main-failures --workflow <file.yml> [--limit <n>]     (unchanged)
node scripts/github-watch.mjs ledger stuck <pr-<n>|issue-<n>> --seen <iso>
```

```ts
// scripts/lib/githubWatch.d.mts; WatchItem.reason becomes 'new' | 'updated' | 'retry' | 'checks finished'
export interface GhCheck { __typename?: string; workflowName?: string; status?: string; conclusion?: string; state?: string }
export interface RecheckRow extends GhRow { kind: 'pr' | 'issue'; state: string; statusCheckRollup?: GhCheck[] }
export function finishedRuns(rows: { databaseId: number; conclusion: string }[], limit: number): { databaseId: number; conclusion: string }[]
export function recheckNames(state: WatchState, items: WatchItem[]): string[]
export function checksReady(verdict: 'WAIT x64' | 'WAIT CI', rollup: GhCheck[]): boolean
export function selectRechecks(input: { rows: RecheckRow[]; state: WatchState; self: string }): { items: WatchItem[]; skipped: { name: string; why: string }[] }
export function markStuck(state: WatchState, name: string, seen: string): WatchState
```

## Decisions

Followed: 1501, 2016, 2021, 2023, 2110, 2111, 2116. Amended on release: 2109 and 2111 (P2), 2120 (P1).

- **P1** (decision 2132) The flake check reads main's 20 newest push runs that finished (`success` or `failure`), out of the last 100; cancelled runs do not count. waldo, 2026-12-17.
- **P2** (decision 2133) Only a flaky `CI x64` test gets a stub. A `CI Windows` failure that main has too still never counts against a PR, but is only listed in the report. waldo, 2026-12-17.
- **P3** (decision 2134) The scan reads the checks of every open PR whose last verdict is `WAIT`: `WAIT x64` comes back when `CI x64` passes, `WAIT CI` when nothing is pending. A rerun that fails again stays silent. waldo, 2026-12-17.
- **P4** (decision 2135) The scan also returns open items without `seenUpdatedAt` (reset with `forget-seen`), whatever their date. A `STUCK` item is retried once, by the next run; stuck again, it waits for GitHub activity or `forget-seen`. waldo, 2026-12-17.
- **P5** (decision 2136) One part: helper, tests and skill text land together. waldo, 2026-12-17.
- **P6** (decision 2155) An issue whose follow-up was handled (`loop` is `drafted`, `did-not-hold` or `closed`) comes back like any other open item without `seenUpdatedAt`: after its first `STUCK` and after `forget-seen`. The fix is part of this slice, not a slice of its own. waldo, 2026-12-17.

## Tests (Red first)

Fixtures in `tests/fixtures/githubWatch/`, captured with the real `gh` (read-only), never typed by hand: `log-x64.txt` = the lines of `gh run view 50012482951 --log-failed` that contain ` FAIL ` or ` Tests `, and `log-windows.txt` = the same of run 50041726890. The first line of each test that uses one asserts that the file contains the characters `^[[` and no ESC byte.

`tests/githubWatch.test.ts` (pure):
- `parseFailedTests(log-x64.txt)` gives exactly `[{ file: 'tests/remoteHost.test.ts', name: 'remote host (122c, B2.4-B2.8) > a client whose unsent bytes pass 64 MiB gets bye, slow client, and is closed' }]`.
- `parseFailedTests(log-windows.txt)` gives 7 tests, one of them in `tests/connectorsCopyLogin.test.ts`; no name contains `^[`.
- The existing ESC-byte test stays green.
- `finishedRuns` on `[cancelled, success, failure, skipped, success]` with limit 2 gives the first success and the failure.
- `checksReady('WAIT x64')`: x64 `COMPLETED`/`SUCCESS` with Windows `FAILURE` is true; x64 `FAILURE`, x64 `IN_PROGRESS` and no x64 entry are false.
- `checksReady('WAIT CI')`: all `COMPLETED` (one `FAILURE`) is true; one `QUEUED`, one `{ state: 'PENDING' }` and an empty list are false.
- `recheckNames`: returns an entry without `seenUpdatedAt` and a `WAIT CI` entry with one; leaves out a `flake-` entry, an entry without a verdict, a `LAND` entry with `seenUpdatedAt`, and a name already in `items`.
- `recheckNames` and `loop` (P6): for each of `drafted`, `did-not-hold` and `closed`, `issue-12` with verdict `STUCK` and that `loop` and no `seenUpdatedAt` is returned; with a `seenUpdatedAt` it is not.
- `selectRechecks`: one row per line of the Behaviour 4 table, each with its reason or skip text; the bump bot's draft is returned.
- `markStuck`: on `LAND` with a `seenUpdatedAt` gives `STUCK` without it; on that result it gives `STUCK` with the new date.

`tests/githubWatchMainFailures.test.ts` (CLI, fake gh):
- The existing tests follow the new `run list` arguments and expect `run view` for every finished run.
- Runs `[303 success, 202 cancelled, 101 failure]` with `log-303.txt` = the Windows fixture: the failures of 303 are listed, `runs` is 2, and `calls.log` has no `run view 202`.

`tests/githubWatchRecheck.test.ts` (CLI, temp `CLAUNES_WATCH_ROOT`, fake gh that serves `pr list`, `issue list`, `api user`, `pr view <n>` and `issue view <n>` from files):
- Watermark later than the PR's `updatedAt`, then `ledger set pr-30 --verdict FIX --seen <iso>` and `ledger forget-seen pr-30`: `scan` returns `pr-30` with reason `retry`.
- `WAIT x64` with a red x64: skipped with `still waiting for its checks`; the same with a green x64: returned with `checks finished`.
- `ledger stuck pr-30 --seen <iso>`: the next `scan` returns it; after a second `ledger stuck` with the PR's `updatedAt` it does not.
- P6: watermark later than the `updatedAt` of the open `issue-12`, then `ledger set issue-12 --verdict CONFIRMED --fix-pr 91 --loop drafted --seen <iso>`: `scan` does not return it; after `ledger stuck issue-12 --seen <iso>` it returns it with reason `retry`, `followUps` is empty, and `ledger get issue-12` still has `loop` `drafted`. The same set-up with `ledger forget-seen issue-12` instead of `ledger stuck` gives the same three results.
- `pr view` fails for one of two names: exit 0, that name in `skipped` with `could not be read: `, the other one returned.
- `ledger stuck flake-0123456789ab --seen <iso>` and `ledger stuck pr-30` without `--seen` exit 1 with their literal text, and `state.json` is unchanged.

`tests/githubWatchSkillCommands.test.ts`:
- SKILL.md contains `ledger stuck`, `retry|checks finished` and `Also failing on main (Windows):`; pr-flow.md contains `windows on main:` and `finished push runs`; no skill file contains `<new|updated>`.
- The existing tests pass, with `ledger stuck` in the list of helper commands that the usage must name.

**Mutation:** in `parseFailedTests`, strip only the ESC form again. The `log-x64.txt` test must fail.

## Smoke

Not an app change (2012), so no app launch. From the worktree, with the real `gh`; every call reads only, and none writes a file or touches `.claunes-watch/` of the main checkout:

1. `node scripts/github-watch.mjs main-failures --workflow ci-x64.yml` (Bash timeout 600000): `runs` is 20 and `failures` is not empty. When it is empty, check with `gh run view <id> --log-failed` of a failed run before calling it green.
2. The same for `ci-windows.yml`: `failures` contains `tests/connectorsCopyLogin.test.ts`, unless main fixed it since.

Put both outputs in the report. This step exists because slice 187 was tested only against a log format nobody had looked at.

## User guide and changelog

Nothing visible to the user.

## Files

- Owned: the files in the frontmatter.
- Shared: `docs/slices/STATUS.md` (one row), `docs/slices/README.md` (one row), `DECISIONS.md` (on release only).

## Done when

README rules, `STATUS.md` row `done`, `claunes-reviewer` LAND, then land (decision 2038).

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
