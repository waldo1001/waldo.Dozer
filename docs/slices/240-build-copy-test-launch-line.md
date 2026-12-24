---
slice: 240
title: build-app-copy prints a safe test-copy launch line
owns.240: tests/buildAppCopyLaunchLine.test.ts
edits.240: scripts/build-app-copy.sh
---

# Slice 240: build-app-copy prints a safe test-copy launch line

Queued. Depends on: nothing. Decisions: 258-263 (slice 40, the test copy home guard), 291-293. Lessons of 24 Dec 2026, written by Neo's spec session.

## Goal

`scripts/build-app-copy.sh` ends with `open "<app>"`, the line to switch waldo's real app. A session that wants to try the new build on a test copy
has to assemble the launch itself (`DOZER_HOME`, `--user-data-dir`, `DOZER_TEST_COPY=1`), and on 24 Dec that went wrong more than once. After this slice
the script also prints two ready lines that start the same bundle as a test copy on scratch data: one for a session (through `scripts/smoke.sh`) and
one for waldo in Terminal. Out of scope: `scripts/build-windows.mjs`, the smoke script itself.

## Verified against the code (2026-12-24, origin/main 8756782)

| Fact | Where | Consequence |
|---|---|---|
| The script prints only the `open` line and a note at the end | `scripts/build-app-copy.sh:119-122` | The new lines go after them. |
| `APP` is the bundle path `<builds>/<stamp>/<mac-arm64\|mac>/Dozer.app` | `scripts/build-app-copy.sh:74-81` | Both lines use `$APP`. |
| `smoke.sh` takes another bundle through `SMOKE_APP`, keeps it running with `SMOKE_KEEP=1`, needs `DOZER_HOME`, uses `$DOZER_HOME/electron-user-data` and `DOZER_TEST_COPY=1`, hides the window | `scripts/smoke.sh:1-30`, `:70` | The session line is a `smoke.sh` call; it carries every safety rule of CLAUDE.md. |
| A test copy or agent launch without a safe `DOZER_HOME` exits 78 | CLAUDE.md "Working on Dozer from inside Dozer"; slice 40 | A scratch folder from `mktemp -d` is safe. |
| The binary inside the bundle is `Contents/MacOS/Dozer` | `scripts/smoke.sh:25` | The manual line starts it directly. |
| The modes `--prune-only`, `--trash-build`, `--check-only` exit before the build | `scripts/build-app-copy.sh:71-72`, `:87` | They print nothing new. |
| Tests run the script with `--builds-dir` and `BUILD_COPY_STAMP`, and check text in it | `tests/buildAppCopyScript.test.ts:28-110` | The new test can read the script text and run a stubbed tail. |

## Behaviour

1. After a successful build and `prune`, `scripts/build-app-copy.sh` makes one scratch folder: `SCRATCH=$(mktemp -d -t dozer-test-copy)` (under `$TMPDIR`, never under the repo, never under `~/.dozer`).
2. Then it prints, after the existing three lines, exactly:

```

Try it as a test copy first (scratch data, TEST COPY banner, your real app keeps running):
  from a session (hidden window, debugging port 9333):
    DOZER_HOME="<SCRATCH>" SMOKE_APP="<APP>" SMOKE_KEEP=1 scripts/smoke.sh 9333
  from Terminal (visible window):
    DOZER_HOME="<SCRATCH>" DOZER_TEST_COPY=1 "<APP>/Contents/MacOS/Dozer" --user-data-dir="<SCRATCH>/electron-user-data"
```

   with `<SCRATCH>` and `<APP>` replaced by the absolute paths. The `open` lines above stay as they are and stay first.
3. Nothing of this is printed in `--prune-only`, `--trash-build`, `--check-only`, or when the build fails.
4. The script never starts either line itself.

## Interfaces

None beyond the printed text.

## Decisions

Follows 258-263, 291-293. Choices made in Neo's spec session, not yet answered by waldo (he answers by merging the PR, or in its review):

- **P1** Two lines, one for a session (smoke, hidden) and one for waldo (visible). Rejected: only the smoke line (waldo cannot look at a hidden window); only the visible line (an agent launch must hide its window, CLAUDE.md).
- **P2** The script creates the scratch folder itself with `mktemp -d -t dozer-test-copy`, so the printed line has no `$(...)` and can be copied as it is.
- **P3** Port 9333, the smoke default.

## Tests (Red first)

`tests/buildAppCopyLaunchLine.test.ts`:
- reads `scripts/build-app-copy.sh`: it holds `mktemp -d -t dozer-test-copy` and the literal `Try it as a test copy first (scratch data, TEST COPY banner, your real app keeps running):`.
- reads the script: the session line holds `SMOKE_APP=` and `SMOKE_KEEP=1 scripts/smoke.sh 9333` and `DOZER_HOME=`; the Terminal line holds `DOZER_TEST_COPY=1`, `/Contents/MacOS/Dozer"` and `--user-data-dir="` followed by the scratch variable and `/electron-user-data"`.
- reads the script: the `mktemp` line comes after `prune` at the end and after the `open` line, and no line of the script runs `smoke.sh` or `Contents/MacOS/Dozer` (only `echo` lines name them).
- runs `scripts/build-app-copy.sh --check-only --builds-dir <tmp>/builds`: stdout does not contain `Try it as a test copy`.
- Mutation: drop `DOZER_TEST_COPY=1` from the Terminal line; the second test fails.

## Smoke

`scripts/build-app-copy.sh --adhoc` in the worktree (writes `builds/<stamp>/`, never `dist/`). Copy the printed session line and run it: the window
text holds `TEST COPY`, and `ps -o command= -p <pid>` of the started pid holds `--user-data-dir=<scratch>/electron-user-data` (print only that one
pid's line, never a full `ps` listing). Stop only that pid. Do not run the Terminal line from a session.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/buildAppCopyLaunchLine.test.ts`; edits `scripts/build-app-copy.sh` (the tail after `prune`).

## Done when

README rules, the STATUS row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path.
- [x] Every behaviour has the literal strings it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [ ] Every choice is a `P<n>` with waldo's answer. **P1-P3 are Neo's recommendations; waldo answers by merging the PR or in its review.**
- [x] Nothing needs SDK, CLI or Electron behaviour that is not recorded.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
