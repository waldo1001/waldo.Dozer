---
slice: 203
title: PowerShell test waits for PSReadLine
parts: 203
depends:
notWith:
owns.203: tests/terminalPowershellInit.real.test.ts
---

# Slice 203: PowerShell test waits for PSReadLine

`queued`. Depends on: nothing open. Decisions: 2272-2278 (P1-P7 below). Owns: `tests/terminalPowershellInit.real.test.ts`.

## Goal

`tests/terminalPowershellInit.real.test.ts` passes on GitHub's hosted macOS Intel runner (`CI x64`, `macos-26-intel`) and keeps catching
the regressions it was written for (slice 116, B3 and B8). The test types a step only after PSReadLine has shown that it is reading
input, not after a guess based on time. Test file only: no production code changes.

Out of scope, by name: `tests/githubWatchFix.test.ts` test 16 (one 30 s timeout on hosted x64, only on `feat/loop-202b`; P3), a known-failures
list for CI x64, skipping the file on hosted runners, and how PowerShell itself behaves when a user types ahead in a Dozer terminal tab
(that is PowerShell's own behaviour, not this test's).

## Verified against the code (2026-12-21, origin/main 615b3ba)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| CI x64 runs on GitHub's hosted `macos-26-intel` unless a manual start asks for `own` or `auto` | `.github/workflows/ci-x64.yml:72` (`runs-on`), `pick` job default `WANT=hosted`; commit c08e5dc (decision 2247) | Since 2026-12-21 the file runs where pwsh exists; on `gunter-mac-intel` it was skipped (`describe.skipIf(pwsh === undefined)`, line 83) |
| The test types each step after `settle()`: 250 ms of pty silence, at most 5 s | `tests/terminalPowershellInit.real.test.ts:25-26` (`SETTLE_MS`, `SETTLE_MAX_MS`), `:55-57` (`settle`), `:68-71` (loop: `settle`, `write(step + '\r')`, `waitFor(++n, STEP_MS)`); decision 1474 | Silence is a guess about readiness, and it fails on a slow runner |
| On main 615b3ba (run [50844041163](https://github.com/waldo1001/waldo.Dozer/actions/runs/50844041163)) "undoes profile credentials ... survives a throwing profile" failed after 83341 ms: `expected ... to contain 'A=[] B=[] C=[] D=[/acct/a1]'` | the job log of CI x64 run 50844041163 | Each later step waited out its 20 s `STEP_MS` |
| In that output the step text follows the prompt marker as plain echo (`PS ...> ESC[?1h"A=[$env:ANTHROPIC_API_KEY] ..."`), and only then PSReadLine starts (`ESC[?1h ESC= ESC[6n`) and redraws the buffered characters one by one; the line is never run; the next steps (`pwsh -NoProfile -Command exit 3`, ...) are appended to the same input line | the same job log, the received output of the assertion | The step was typed while the tty was still in cooked mode, before PSReadLine read input: its Enter was lost. The 250 ms of quiet passed between the marker and PSReadLine's start |
| PSReadLine sends `ESC[6n` (cursor position) at start and after output; the harness answers `ESC[1;1R` | `docs/SDK-FACTS.md:1171` (probe B8, slice 116a); `tests/terminalPowershellInit.real.test.ts:50` | An `ESC[6n` that arrives AFTER the latest prompt marker is PSReadLine starting to read: the readiness signal (P1). Whether one follows EVERY prompt is not recorded: probe, step 1 |
| An `ESC[6n` can arrive in the same chunk just BEFORE the marker (`ESC[6n ESC]6973;dozer-status;0 BEL ESC]6973;dozer-prompt BEL PS ...>`) | the same job log | Only a `ESC[6n` at an index after the latest `PROMPT_MARKER` in `out` counts |
| `PROMPT_MARKER = '\x1b]6973;dozer-prompt\x07'` | `src/main/terminal/output.ts:5` | The marker the test counts (`count()`, line 46) |
| The other three tests passed in run 50844041163; the Set-StrictMode test failed the same way on `feat/loop-202b` (run [50843460739](https://github.com/waldo1001/waldo.Dozer/actions/runs/50843460739), `expected ... to contain 'API=[]'`) | the job logs of both runs | Any test of the file can hit it; the fix belongs in `session()`, shared by all four |
| The first-prompt path already fails fast: kill with `SIGKILL`, then `throw new Error('pwsh gave no first prompt in 45 s')` | `tests/terminalPowershellInit.real.test.ts:59-66` | The new readiness failure follows the same shape (P4) |
| pwsh 7.6.0 at `/usr/local/bin/pwsh` on waldo's Mac | `which pwsh; pwsh --version` | The local runs and the probe can run here |
| Each test has a 120 s limit; `FIRST_PROMPT_MS = 45_000`, `STEP_MS = 20_000` | `tests/terminalPowershellInit.real.test.ts:21-22`, `:89, 112, 122, 127`; decision 1471 | Unchanged |

## Behaviour

All in `tests/terminalPowershellInit.real.test.ts`, function `session()`.

1. **Readiness (P1).** Before each step, `session()` waits until the output `out` holds the string `'\x1b[6n'` at an index after the
   index of the LAST `PROMPT_MARKER` in `out` (`out.indexOf('\x1b[6n', out.lastIndexOf(PROMPT_MARKER) + PROMPT_MARKER.length) !== -1`).
   It polls every 25 ms, at most `STEP_MS` (20 s) per step. A new helper in the same file does this:
   `const ready = async (ms: number): Promise<boolean>`, true when the signal came.
2. **Then the settle (P5).** After `ready()` returns true, `settle()` runs as today (250 ms of silence, at most 5 s), then the step is
   typed. So the order per step is: `ready(STEP_MS)`, `settle()`, `pty.write(step + '\r')`, `waitFor(++n, STEP_MS)`.
3. **No signal (P4).** When `ready()` returns false, `session()` kills pwsh with `SIGKILL` (in a `try`, like lines 60-64) and throws
   `new Error(\`pwsh was not ready after prompt ${count()} in 20 s\`)`. It never types the step blind.
4. The first-prompt wait (`FIRST_PROMPT_MS`, `pwsh gave no first prompt in 45 s`), `STEP_MS`, `SETTLE_MS`, `SETTLE_MAX_MS`, the
   `ESC[6n` answer, the final `exit\r` and every test's setup and assertions stay as they are.
5. Replace the comment above `SETTLE_MS` (lines 23-24) with one that says: the prompt marker comes before PSReadLine reads input; a step
   typed in between is echoed by the tty and its Enter is lost (hosted x64, slice 203); so each step waits for PSReadLine's `ESC[6n` after
   the marker, then for 250 ms of silence.

## Interfaces

```ts
// tests/terminalPowershellInit.real.test.ts, inside session()
const ready = async (ms: number): Promise<boolean> => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) {
    const at = out.lastIndexOf(PROMPT_MARKER)
    if (at !== -1 && out.indexOf('\x1b[6n', at + PROMPT_MARKER.length) !== -1) return true
  }
  return false
}
```

## Probe (step 1, before any code change)

The fact "an `ESC[6n` follows every prompt marker before PSReadLine reads the next line" is not recorded. The coder proves it first:

- Temporarily log, in `session()`, for each step: the marker count, and whether `out` held `'\x1b[6n'` after the last marker at the moment
  the step is typed and 2 s later. Run the file 5 times locally (`npx vitest run tests/terminalPowershellInit.real.test.ts`) and once on
  hosted x64 (`gh workflow run ci-x64.yml --ref feat/<branch> -f runner=hosted` on a branch with only the logging).
- Every step of all four tests, after the first prompt and after a step with no output (`$env:ANTHROPIC_API_KEY = 'leak'`): the signal is
  there within 2 s. Record the result as one bullet in `docs/SDK-FACTS.md` beside the B8 bullet (line 1171), with the pwsh versions.
- If ANY prompt has no `ESC[6n` after it (P2): stop, do not code the fix, report the probe output and set the slice blocked on
  `slice-claims` with the reason. waldo chooses again.
- Remove the logging before the fix.

## Decisions

Followed: 1471 (45 s first prompt, 20 s per step, 120 s per test, fail fast on no first prompt), 1474 (the 250 ms settle; kept, P5).

- P1 (decision 2272): How the test knows pwsh is ready: wait for PSReadLine's `ESC[6n` after the latest prompt marker, then type (waldo: "Wait for
  PSReadLine"; not retyping Enter, not skipping on hosted, not a known-failures list for x64).
- P2 (decision 2273): If the probe shows a prompt without `ESC[6n` after it: the coder stops and reports; no fallback (waldo: "Stop and report").
- P3 (decision 2274): `tests/githubWatchFix.test.ts` test 16 stays out of this slice (waldo: "Leave it out").
- P4 (decision 2275): No signal within `STEP_MS` (20 s): kill pwsh and throw `pwsh was not ready after prompt <n> in 20 s`; never type blind (waldo: "Fail fast").
- P5 (decision 2276): Keep the 250 ms settle of decision 1474, after the readiness wait (waldo: "Keep it after").
- P6 (decision 2277): Proof on hosted x64: the PR's CI x64 run plus 2 manual `workflow_dispatch` runs with `runner=hosted` on the branch, all green, plus
  10 local runs of the file under load (waldo: "PR + 2 hosted reruns").
- P7 (decision 2278): Nothing in `CHANGELOG.md` or `docs/user`: test-only (waldo: "Nothing").

## Tests (Red first)

- Red evidence: the recorded hosted failures above (runs 50844041163 and 50843460739). Also run the unchanged file 10 times locally under
  load (`for i in 1 2 3 4 5 6; do (yes > /dev/null &); done`, stopped afterwards with `pkill -x yes`) and record the result; a local pass
  is recorded too, the hosted runs are the Red that counts.
- `tests/terminalPowershellInit.real.test.ts`, every one of the four tests: unchanged setup, call and assertions; they pass locally 10 times
  in a row under the load above, and in the three hosted runs of P6.
- Mutation M1: in `ready()`, change `'\x1b[6n'` to `'\x1b[6m'`. All four tests must fail with `pwsh was not ready after prompt 1 in 20 s`
  ("a Set-StrictMode -Version Latest profile cannot keep a credential or drop the prompt marker" is the named one). Undo it.

## Smoke

No app launch: the slice changes only a test. The smoke is the full `npm test` once locally, plus the three hosted CI x64 runs of P6:
`gh workflow run ci-x64.yml --ref feat/<branch> -f runner=hosted`, twice, after the PR's own run; list the three run URLs in the report.
A failure in another file is listed with its name and is not the coder's to fix.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: `tests/terminalPowershellInit.real.test.ts`. Shared one-line edits: `docs/slices/STATUS.md` (row 203), `docs/SDK-FACTS.md`
(one bullet: the probe result), `docs/DEVELOPMENT.md` (dev log line).

## Done when

The probe bullet is in `docs/SDK-FACTS.md`, the three hosted CI x64 runs of P6 are green, the STATUS row 203 is `done`, the review by
`dozer-reviewer` said LAND, and the part has landed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
