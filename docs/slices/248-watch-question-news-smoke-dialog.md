---
slice: 248
title: The watch reports a new conflict question, smoke.sh names a permission dialog
depends: 245
owns.248: tests/smokeSystemEvents.test.ts
edits.248: scripts/smoke.sh, .claude/skills/github-watch/SKILL.md, docs/ci-runner.md, tests/githubWatchSkillCommands.test.ts, tests/bumpLoopLeftovers.test.ts, tests/archiveCopy.watcher.test.ts
---

# Slice 248: the watch reports a new conflict question, smoke.sh names a permission dialog

Queued. Depends on: 245 (done). Runs beside 247. Decisions: 2258, 2320-2333, 2487, 2683, 2708-2712.
Written with waldo on 2026-12-27, from the reviews of slices 235 and 245 and from the CI runs that hung that day.

## Goal

A question about a merge the watch had to refuse reaches waldo in the run that finds it. A macOS permission dialog on the CI Mac no longer looks like slow tests: the script says
what is wrong and goes on. `CLAUDE.md` and `docs/ci-runner.md` say what is true today, and one test no longer depends on a single file event. Out of scope: the watch helper's code,
other needs than those of the conflict merge, pm2 and the runner themselves, `scripts/deploy.sh` and `scripts/build-app-copy.sh` (their `osascript` calls ask the Finder).

## Verified against the code (2026-12-27, origin/main fdfe2336)

| Fact | Where (file:line, command) | Consequence |
|---|---|---|
| A run with no items ends with `Nothing new on GitHub`, also when `conflicts` refused a PR | `.claude/skills/github-watch/SKILL.md:70` (names `merged` and `enabled`, not `refused` or `skipped`) | The question waits for the next report with other news. |
| A refused PR is refused again in every run while it conflicts, and its need is set again | same file, `:59-61` | Only a new or changed question may count as news, else every run reports. |
| `ledger get <name>` prints the item with `needs.kind` and `needs.text`, or `null` | `scripts/github-watch.mjs`, `case 'ledger'`, `sub === 'get'` | The skill can compare before it sets the need; no code changes. |
| `CLAUDE.md` says the watch merges main into a conflicting trusted PR, without the exception for Claude bumps | `CLAUDE.md:65`; pinned by `tests/githubWatchSkillCommands.test.ts` (`CLAUDE.md has the one line of decision 2322`) | Rule 2 changes both. |
| `docs/ci-runner.md` says `Per bump PR: nothing by hand.` | `docs/ci-runner.md:113` | Not true for a bump that conflicts with main (2683). |
| pm2 ran from `/opt/homebrew/Cellar/node@22/22.23.4/bin/node`, which `brew upgrade node@22` had deleted | `lsof` on the pm2 process, 2026-12-27 | macOS asked again whether it may control System Events. |
| Each of the three `smokeRestart` tests that launch the fake app then hung to the 60 s limit, in CI and by hand | CI run 52100840189; the macOS log: a dialog opened at 12:22:20 and closed after 120 s, then `not permitted to send this AppleEvent` | `osascript` waits as long as the dialog is open. |
| `launchctl kickstart` of the pm2 LaunchAgent then failed with `OS_REASON_CODESIGNING`; `bootout` and `bootstrap` of the unchanged file worked | `launchctl print`, same day | The doc must name these two commands. |
| `smoke.sh` calls `osascript` in a loop of 20, without a limit | `scripts/smoke.sh:75-83` | Rule 4. |
| The loop of rule 4 was tried on a copy of the script with a fake `osascript` | a hanging one: message after 10 s, exit code of the app passed on, the `osascript` process gone; one that fails at once: 1.3 s, no message; one that answers `false`: 3.3 s, no message | The code under Interfaces works in zsh with `set -euo pipefail`. |
| The first test of `tests/archiveCopy.watcher.test.ts` has `rescanMs: 60_000`, its ceiling is 45 s | `:13`, `:30`; three siblings have `2_000` (`:59`, `:110`, `:143`) | One lost file event cannot be recovered in time. Not proven to be the cause of the one failure. |
| With `rescanMs: 2_000` in that test no test proves that the live copy reacts to file events: with the `schedule(...)` call of the `fs.watch` callback switched off the whole suite stayed green, where the old test failed (review round 1) | `src/main/archive/copy/watcher.ts`, `attach` | Rule 6. |

## Behaviour

1. **`.claude/skills/github-watch/SKILL.md`, step 1.** After the point on `skipped`, a new point:

   ```
   - before you set such a question, read `node scripts/github-watch.mjs ledger get pr-<n>`: the question is new when that item has no need of kind
     `question` with exactly this text. A new conflict question is news (decision 2708); the same question in a later run is not;
   ```

   In the line that ends a run, `` `enabled` empty and main not red on Windows `` becomes `` `enabled` empty, no new conflict question and main not red on Windows ``, and
   `(a run whose only news is a conflict merge is news: step 5 reports it)` becomes
   `(a run whose only news is a conflict merge is news, and so is a run whose only news is a new conflict question: step 5 reports it)`.
2. **`CLAUDE.md`, the GitHub watch paragraph.** `It merges main into a conflicting trusted PR by itself, only in DECISIONS.md` becomes
   `It merges main into a conflicting trusted PR by itself, never into a Claude bump (decision 2683), only in DECISIONS.md`. Nothing else in that file.
3. **`docs/ci-runner.md`.** Two changes:
   - After the section `The GUI session after a reboot`, a new section with exactly this text (review round 1: the comment of its first
     command says to stop, so the block pasted in one go is not read as going on after another answer):

     ````
     ## After an upgrade of node@22

     pm2 and everything it starts run from `/opt/homebrew/Cellar/node@22/<version>/bin/node`. `brew upgrade node@22`, also as part of another
     `brew install`, deletes that file. What runs goes on, but macOS no longer knows the program and asks again whether it may control System Events.
     Until someone answers, `scripts/smoke.sh` cannot hide its window and says `System Events did not answer within 10 s`. Seen on 2026-12-27.

     In Terminal.app on the Mini, when no job runs. It stops every pm2 service for about a minute:

     ```bash
     grep -c 'Cellar/node' ~/.pm2/dump.pm2    # must print 0; if not, stop here and read below
     pm2 kill
     launchctl bootout gui/$(id -u)/com.waldo.jarvis.pm2
     launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.waldo.jarvis.pm2.plist
     sleep 20
     pm2 status    # every process online
     ```

     - Not `launchctl kickstart`: macOS ties the loaded LaunchAgent to the old program and refuses the new one (`OS_REASON_CODESIGNING`).
     - Not 0: a service names the deleted file as its program and will not start. After `pm2 kill`, replace that path in `~/.pm2/dump.pm2` by
       `/opt/homebrew/opt/node@22/bin/node`, which stays valid after an upgrade. That file can hold secrets: never print it.
     - The next CI run makes macOS ask whether `node` may control System Events. Click **Allow** within two minutes.
     ````
   - `Per bump PR: nothing by hand. The bump autopilot starts the merge;` becomes `Per bump PR: nothing by hand, unless it conflicts with main: nothing merges main into a Claude bump or a draft, so a person
     does, or the PR of the next version replaces it (decision 2683). The bump autopilot starts the merge;`.
4. **`scripts/smoke.sh`, hiding the window.** One `osascript` call gets at most 10 s. No answer by then: the script stops that `osascript` (its own process, no other), tries no more, and prints on stderr
   `smoke: System Events did not answer within 10 s; a macOS permission dialog may be open on this Mac (docs/ci-runner.md). The window of pid <pid> was not hidden.`
   The rest goes on as today: the app's own exit code is passed on, else the window is read. The line `warning: could not hide the window ...` is then not printed too. A call that answers in time, with any answer,
   behaves as today (20 tries, 0.5 s apart).
5. **`tests/archiveCopy.watcher.test.ts:30`.** `rescanMs: 60_000` becomes `rescanMs: 2_000`. The time limits and assertions stay.
6. **`tests/archiveCopy.watcher.test.ts`, one more test** (review round 1). Only a file event can copy in it: `rescanMs: 600_000`, a line appended every second until the copy
   exists, the ticker and the watcher stopped in a `finally`. The limits of the group stay.

## Interfaces

`scripts/smoke.sh`, in place of the loop of today (names are free, the behaviour is not):

```zsh
hidden=0
answered=1
HIDE_OUT=$(mktemp -t dozer-smoke-hide)
for ((i = 0; i < 20; i++)); do
  kill -0 "$PID" 2>/dev/null || break
  osascript -e "tell application \"System Events\" to set visible of (first process whose unix id is $PID) to false" \
    -e "tell application \"System Events\" to get visible of (first process whose unix id is $PID)" >"$HIDE_OUT" 2>/dev/null &
  HIDE=$!
  for ((j = 0; j < 100; j++)); do
    kill -0 "$HIDE" 2>/dev/null || break
    sleep 0.1
  done
  if kill -0 "$HIDE" 2>/dev/null; then
    kill "$HIDE" 2>/dev/null || true
    answered=0
    echo "smoke: System Events did not answer within 10 s; ..." >&2
    break
  fi
  wait "$HIDE" 2>/dev/null || true
  if [ "$(cat "$HIDE_OUT")" = "false" ]; then
    hidden=1
    break
  fi
  sleep 0.5
done
```

## Decisions

Follows 2320-2333, 2487, 2683. Answered by waldo, 2026-12-27:

- **P1** (decision 2708; refines 2258) A conflict question that is new, or whose text changed, is news: the watch reports that run. While the same question stays open, later runs stay silent. Rejected: staying silent.
- **P2** (decision 2709) `CLAUDE.md` names the exception of 2683: the watch never merges main into a Claude bump.
- **P3** (decision 2710) `docs/ci-runner.md` gets the steps after an upgrade of `node@22`, and says that a bump that conflicts with main needs a person. Rejected: only the pm2 steps.
- **P4** (decision 2711) `scripts/smoke.sh` waits at most 10 s for System Events, then says that a permission dialog may be open and goes on without hiding the window. Rejected: only naming the symptom in the doc.
- **P5** (decision 2712) The first test of `tests/archiveCopy.watcher.test.ts` rescans every 2 s, like its siblings; its limits stay. Rejected: longer limits.

## Tests (Red first)

`tests/smokeSystemEvents.test.ts` (new; not on Windows; the fake bundle of `tests/smokeRestart.test.ts`; a temp folder with a fake `osascript` first in `PATH`; group timeout 60 s):

- `osascript` writes its pid to a file and sleeps 60 s, the app sleeps 3 s, prints `Refused: x` and exits 78: status 78; stderr holds `System Events did not answer within 10 s`, `docs/ci-runner.md`, `Refused: x` and
  `the app exited at once with code 78`, not `could not hide`; it took less than 30 s; the pid of the fake `osascript` is no longer alive.
- `osascript` exits 1 at once, the app sleeps 1 s and exits 78: status 78, stderr without `did not answer`.
- `scripts/smoke.sh` read as text holds `osascript -e` exactly once.

`tests/githubWatchSkillCommands.test.ts` (existing): the sentence of `CLAUDE.md` with rule 2; new in the test of step 1: `ledger get pr-<n>` stands before the `No items` line, which holds `no new conflict question`, and
`a new conflict question: step 5 reports it`.

`tests/bumpLoopLeftovers.test.ts` (existing), new: `docs/ci-runner.md` holds `## After an upgrade of node@22`, `launchctl bootstrap gui/$(id -u)` and `unless it conflicts with main`.

`tests/smokeRestart.test.ts` and `tests/archiveCopy.watcher.test.ts` pass; in the second one number changed.

- (review round 1) `tests/archiveCopy.watcher.test.ts`, new: a watcher with `rescanMs: 600_000`; a line is appended every second; the archive copy exists within 45 s, checked before `stop()`.
  It fails when the `schedule(...)` call of the `fs.watch` callback is switched off.

Mutation: in `scripts/smoke.sh`, replace the inner wait loop by a plain `wait "$HIDE"`; the first test of `tests/smokeSystemEvents.test.ts` fails.

## Smoke

`DOZER_HOME=$(mktemp -d) DOZER_FAKE_SDK=1 scripts/smoke.sh 9410` in the worktree (it builds that worktree's own `dist/`): the output shows `Test copy — not your real app` and `Fake SDK`, the window is hidden, and stderr has no
`did not answer`. Every launch sets `DOZER_HOME` on the command itself.

## User guide and changelog

Nothing visible to the user.

## Files

Owns `tests/smokeSystemEvents.test.ts`; edits the files of `edits.248`, `CLAUDE.md` (rule 2 only) and `docs/DEVELOPMENT.md` (its own log line).

## Done when

README rules, the STATUS row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing needs SDK, CLI or Electron behaviour that is not recorded.
- [x] The smoke section touches nothing real.
