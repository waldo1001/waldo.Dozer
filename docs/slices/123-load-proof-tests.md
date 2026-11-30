---
slice: 123
title: Load-proof FIFO and PowerShell tests
parts: 123
depends:
notWith:
owns.123: tests/filesFifo.test.ts, tests/terminalPowershellInit.real.test.ts
---

# Slice 123: Load-proof FIFO and PowerShell tests

`queued`. Depends on: nothing open. Decisions: 1470-1474 (P1-P5 below). Owns: `tests/filesFifo.test.ts`, `tests/terminalPowershellInit.real.test.ts`.

## Goal

`npm test` on a busy Mac (load average 4 to 9, other agents running) no longer fails in `tests/filesFifo.test.ts` and
`tests/terminalPowershellInit.real.test.ts` while the code under test is fine, so the 0.19.0 release can run on a green local suite.
Both tests keep catching the regressions they were written for. Test files only: no production code changes.

Out of scope, by name: the other load timeouts seen on 2026-11-30 (`tests/filesBoundary.test.ts` "list marks the account config dir
locked and read throws", `tests/filesRefusal.test.ts` "an NFC spelling is refused when the home is spelled NFD", `tests/gitRun.test.ts`
"R3 a timeout kills and fails with \"timed out\"") (P3); why interactive pwsh 7.6 takes about 5 s to its first prompt on this Mac;
`vitest.config.mts`.

## Verified against the code (2026-11-30, c9447fd)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `filesFifo` budget is 1 s, the helper writer opens the FIFO after 2 s | `tests/filesFifo.test.ts:19-20` (`GUARD_MS = 2000`, `QUICK_MS = 1000`), `:55` (`sleep 2` hard-coded in the helper), `:59-63` (`quickly()`) | The helper delay is a literal, not `GUARD_MS`: both must change together |
| The FIFO cases take 0-6 ms alone, 1.0-3.4 s under full-suite load | `npx vitest run tests/filesFifo.test.ts --reporter=verbose` (3 runs, all pass, max 6 ms); `npm test -- tests/filesFifo.test.ts tests/terminalPowershellInit.real.test.ts` (failures `expected 1029` to `expected 3380 to be less than 1000` at `filesFifo.test.ts:62`) | 3.4 s is past the 2 s writer: only raising the budget is not enough, the writer delay must grow too (P1) |
| The FIFO gate opens with `O_NONBLOCK` | `src/main/files/regular.ts:22` | Mutation target for this slice |
| A blocked read would return the helper's branch | `tests/filesFifo.test.ts:55` writes `ref: refs/heads/FROM-FIFO`; the tests assert `branch: null` / `kind: 'none'` | The content assertions stay; they catch a block that returns late |
| The pwsh test waits 20 s per marker, including the first prompt, and types its steps even when the marker did not come | `tests/terminalPowershellInit.real.test.ts:43-51` (`waitFor`, `20_000`, no check after `await waitFor(1)`) | A slow start makes the steps go into a shell that is not ready; markers misalign |
| Per-test limit 60 s, four tests, one pwsh session each | `tests/terminalPowershellInit.real.test.ts:68, 91, 101, 106` | Raise to 120 s (P2) |
| Interactive pwsh 7.6.0 needs about 5 s to its first prompt here, also without the Claunes init | debug runs 2026-11-30: plain `-NoLogo -NoProfile` first cursor query at 5239 ms, Claunes init at 4721 ms, `TERM=dumb` 3507 ms; fresh vs warm HOME and `POWERSHELL_UPDATECHECK=Off` + `POWERSHELL_TELEMETRY_OPTOUT=1` all about 5 s | Not a Claunes bug; the test must tolerate a slow start |
| Under load the start grows | debug runs: 8.4-11.9 s at load average 6.2 with two shells at once; the real file alone passed in 5-7 s on one run and failed at 45 s on the next | 45 s for the first prompt (P2) |
| After the first prompt each command answers in 20-165 ms; every cursor query is answered | debug runs: markers 2-4 at +165, +21, +21 ms; `asked=8 answered=8` in 10 of 10 shells | Steps keep 20 s each; no change to the cursor-query answer |
| The prompt marker is printed before PSReadLine reads: the Enter of a step typed 15-50 ms after it is swallowed, and the wait for the next marker runs to its limit | debug runs 2026-11-30 (coder): 7 of 16 sessions stalled at step 1 with no settle, also unloaded; 0 of 12 with a 300 ms silence before typing; every cursor query was answered | The longer waits of P2 alone do not make the file green; each step waits for a quiet pty first (P5) |
| The prompt marker comes from the init's `prompt` function | `src/main/terminal/powershellInit.ts:53` | Mutation target for this slice |
| The global test timeout is 30 s and per-test limits must not undercut it | `vitest.config.mts` (`testTimeout: 30_000`), `tests/vitestConfig.test.ts:13-15` | 120 s and the 10 s writer are both above or within it; nothing undercuts it |
| GitHub CI on c9447fd is green | `gh run list -w CI -b main -L 1` | Both failures are local load only |

## Behaviour

1. `tests/filesFifo.test.ts` (P1):
   - `GUARD_MS = 10_000`, `QUICK_MS = 5_000`.
   - The helper in `fifo(path)` sleeps `GUARD_MS / 1000` seconds (built from the constant, no literal `2` or `10` in the shell string), then writes `ref: refs/heads/FROM-FIFO\n` as today.
   - `quickly()` keeps its elapsed check against `QUICK_MS`; `expect(GUARD_MS).toBeGreaterThan(QUICK_MS)` stays.
   - Every content assertion stays as it is.
   - `afterAll` keeps killing the helpers with `SIGKILL`.
2. `tests/terminalPowershellInit.real.test.ts`, function `session()` (P2):
   - The first prompt gets its own wait of up to `FIRST_PROMPT_MS = 45_000`, polling every 50 ms as today.
   - When the first marker has not arrived by then, `session()` kills the pty with `SIGKILL` (errors ignored) and throws `new Error('pwsh gave no first prompt in 45 s')`. It writes no step.
   - Each step keeps its wait of up to `STEP_MS = 20_000`.
   - Before it types each step, `session()` waits until the pty has been silent for `SETTLE_MS = 250`, at most `SETTLE_MAX_MS = 5_000` (P5).
   - Every per-test limit goes from `60_000` to `120_000`.
   - Everything else (env, profile, cursor-query answer, `exit`, assertions) stays.
3. No other file changes, apart from the `STATUS.md` row and one line in `README.md` if the README names these timings (the coder checks with `grep -n "QUICK_MS\|first prompt" README.md`; no hit, no README edit).

## Interfaces

```ts
// tests/filesFifo.test.ts
const GUARD_MS = 10_000
const QUICK_MS = 5_000
const helper = spawn('sh', ['-c', `sleep ${GUARD_MS / 1000}; printf 'ref: refs/heads/FROM-FIFO\\n' > '${path}'`], { stdio: 'ignore' })

// tests/terminalPowershellInit.real.test.ts
const FIRST_PROMPT_MS = 45_000
const STEP_MS = 20_000
const SETTLE_MS = 250
const SETTLE_MAX_MS = 5_000
// session(): wait for marker 1 up to FIRST_PROMPT_MS; if missing: pty.kill('SIGKILL') and throw new Error('pwsh gave no first prompt in 45 s')
```

## Decisions

- P1 = decision 1470 (waldo, 2026-11-30): the FIFO writer waits 10 s and the budget is 5 s. A real block still shows as about 10 s, and the content checks still catch it. A regression costs about 10 s per FIFO test instead of 2 s.
- P2 = decision 1471 (waldo, 2026-11-30): the pwsh test waits up to 45 s for the first prompt and fails fast with `pwsh gave no first prompt in 45 s` instead of typing ahead. Steps keep 20 s each, and each test's limit goes to 120 s.
- P3 = decision 1472 (waldo, 2026-11-30): only these two files. filesBoundary, filesRefusal and gitRun R3 stay known load flakes for a later slice.
- P4 = decision 1473 (waldo, 2026-11-30): released at once and run through /dev-loop before the 0.19.0 release.
- P5 = decision 1474 (waldo, 2026-11-30, a named deviation found by the coder): `session()` waits for a pty silent for 250 ms (at most 5 s) before it types each step, because the Enter of a step typed right after the prompt marker was swallowed in about a third of sessions, also unloaded. No assertion changes.

## Tests (Red first)

This slice changes tests only, so Red is shown on the old tests under load and on the mutations:

- Red evidence: run `npm test -- tests/filesFifo.test.ts tests/terminalPowershellInit.real.test.ts` on the unchanged files while the Mac is loaded (for example `for i in 1 2 3 4 5 6; do (yes > /dev/null &) ; done`, stopped afterwards with `pkill -x yes`). Record a failure of the old tests; if the old tests happen to pass, record that and go on.
- Green: the same command, with the same load, passes 3 runs out of 3 on the changed files.
- `tests/filesFifo.test.ts` "F4: read answers \"missing\" at once, and open and reveal refuse it": unchanged setup, call and assertions; it now passes under load.
- `tests/terminalPowershellInit.real.test.ts`, every test: unchanged setup, call and assertions; they now pass under load.

Named mutations, each run once and restored:

- M-a (run it with `-t "read answers"`: under M-a the next test reuses the writer-less FIFO and the whole file blocks forever): remove `| (fs.constants.O_NONBLOCK ?? 0)` from `src/main/files/regular.ts:22`. "F4: read answers \"missing\" at once, and open and reveal refuse it" must fail.
- M-b: replace `claunes-prompt` with `claunes-prompX` in `src/main/terminal/powershellInit.ts:53`. "a Set-StrictMode -Version Latest profile cannot keep a credential or drop the prompt marker" must fail with `pwsh gave no first prompt in 45 s`.

## Smoke

No app launch: the slice changes only tests. The smoke is the full `npm test` once under the load described in Tests, which must not fail in these two files. Other failures are listed with their file names and are not the coder's to fix (P3).

## Files

Owned: `tests/filesFifo.test.ts`, `tests/terminalPowershellInit.real.test.ts`. Shared one-line edits: `docs/slices/STATUS.md` (row 123).

## Done when

The STATUS row 123 is `done`, the review by `claunes-reviewer` said LAND, and the part has landed. Then the 0.19.0 release follows.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
