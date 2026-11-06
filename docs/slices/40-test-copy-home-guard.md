---
slice: 40
title: Test copy home guard
parts: 40
owns.40: src/main/platform/homeGuard.ts, tests/homeGuard.test.ts, tests/smokeRestart.test.ts
edits.40: src/main/index.ts, scripts/smoke.sh, scripts/build-app-copy.sh, docs/slices/37-predefined-themes.md, docs/slices/28-handover-followups.md, docs/slices/TEMPLATE.md, .claude/skills/claunes-slice/SKILL.md, .claude/skills/dev-loop/SKILL.md, .claude/agents/claunes-coder.md, .claude/agents/claunes-reviewer.md, README.md, CLAUDE.md, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 40: Test copy home guard

**Released by waldo 2026-11-06 (decisions 258-263, P1-P6 in order; amended the same day after review: 291-293, P7-P9).** Before starting, re-run the "Verified against the code" list if the code moved.

`now`. Depends on: nothing. Must land before part 37c starts (P6). Decisions: 8, 43, 80, 84, 86, 114, 258-263 (P1-P6) and 291-293 (P7-P9) below. Owns: `src/main/platform/homeGuard.ts`, `tests/homeGuard.test.ts`, `tests/smokeRestart.test.ts`. No IPC, no new dependency, the preload stays frozen.

## Goal

A test copy or a launch from an agent session can no longer run on waldo's real data: without a safe `CLAUNES_HOME` the app stops before it opens anything. On 2026-11-06 a test copy from slice 37b's smoke ran about 6 s on the real `~/.claunes`, ran `claude auth status` on the 3 real accounts and wrote `profiles.json`, because `export CLAUNES_HOME` does not carry over between Bash calls and a restart check launched the app directly.

Out of scope: the normal app (no test variable, no session marker) behaves as today. No change to what a test copy does once it has a safe home. No cleanup of that incident, and no change to `paths.ts`. Older specs whose slices are done keep their text.

## Verified against the code (2026-11-06, a82bd12)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The home falls back to `~/.claunes` when `CLAUNES_HOME` is undefined; an empty value is used as it is | `src/main/platform/paths.ts:9` (`??`) | Rule 2 treats empty as unsafe |
| The single-instance lock is keyed on userData, so a scratch `--user-data-dir` gets its own lock on the real home | `src/main/index.ts:78-81` | The lock is no protection. The guard runs before it |
| `main()` opens the database, then sweeps run files, then opens the store and starts the auth service, which runs `claude auth status` on every account at start | `src/main/index.ts:97-99`, `:112`, `:136`; `src/main/auth/monitor.ts:73` | All of it must stay behind the guard (rule 4) |
| With `CLAUNES_HOME` unset the archive also takes `~/.claude` as a root | `src/main/archive/copy/roots.ts:32` | Same |
| `log()` creates and appends to a file under the home | `src/main/platform/log.ts:15-16` | The refusal must not call `log()` (P3) |
| `isTestCopy` is true for exactly `CLAUNES_TEST_COPY=1` or `CLAUNES_FAKE_SDK=1` | `src/shared/testCopy.ts:10-12` | Rule 1 reuses it. `src/shared` is also imported by the renderer, so `node:` imports go in a main-process file |
| Every session and terminal-tab shell carries `CLAUNES_AGENTS_SESSION=1` | `src/main/profiles/env.ts:34`, `:67`; `src/main/terminal/shellEnv.ts:60-62` | Rule 1 includes it (P1). `npm run dev` in a Claunes terminal tab now needs a safe home too |
| `open` DOES pass the caller's environment: from a session or a Claunes terminal tab a build receives `CLAUNES_AGENTS_SESSION=1`, is refused, and `open` itself returns 0 with no window (corrected after review; the first version of this spec said the opposite) | Slice 40's review: `open -n` on a stub bundle and on a real test build, with `--stderr <file>`; `scripts/build-app-copy.sh:114` prints `open "$APP"` | P7: stays refused; the printed line says where to open it. Dock, Finder and a plain Terminal carry no marker; not tested, so M1 checks it |
| `scripts/smoke.sh` already requires `CLAUNES_HOME`, then launches with `CLAUNES_TEST_COPY=1` and a `--user-data-dir` under it, with the app's stderr sent to `/dev/null` | `scripts/smoke.sh:20-21` | Restart mode (rule 6) compares against that exact argument; a refusal must reach the reader (rule 6b) |
| Chromium creates `--user-data-dir` before any JS runs, so a refused launch through `smoke.sh` on a real folder leaves an empty `electron-user-data` there | Slice 40's review, on a scratch `HOME` | P9: `smoke.sh` refuses before launching |
| `realpathSync` throws on a missing leaf, so a missing leaf under a symlink is not resolved, and `/tmp` versus `/private/tmp` compares unequal on macOS | Slice 40's review: `CLAUNES_HOME=/x/link/new` returned `null` | P8, rule 5 |
| `homedir()` reads `HOME`; `HOME=""` gives `''`, and `HOME=<scratch> CLAUNES_HOME=<real path>` passes a check on `$HOME` alone. With `HOME` unset it falls back to the passwd home | Slice 40's review | P8, rule 4 |
| `README.md:53-54` tells the reader to launch the built app in a second command, where the `CLAUNES_HOME=` prefix no longer applies; the claunes-slice skill still offers launching "any other way" | `README.md:53-54`; `.claude/skills/claunes-slice/SKILL.md:44` | Rule 7 |
| CI smoke sets `CLAUNES_HOME=$(mktemp -d)` | `.github/workflows/ci.yml:59` | CI passes the guard unchanged |
| Open parts whose specs tell the reader to `export` the home: 37c, 28b | `grep -n '^export CLAUNES_HOME' docs/slices/*.md`; `STATUS.md` | Those two specs are corrected (rule 7). The others are `done` |
| The probe's overlap rule | `scripts/probe-usage.ts:35-39` | Rule 2 uses the same three-way test |
| A `blocked` row is not runnable in the queue | `scripts/lib/sliceQueue.mjs:26`, `:144` | P6 holds 37c with its row |
| Tests run in `node` under Electron's Node; `homeGuard.ts` needs no Electron import | `CLAUDE.md`, "Build and test" | Pure tests |

## Behaviour

1. **When it applies** (`homeRefusal`, P1). Only when `isTestCopy(env)` is true or `env['CLAUNES_AGENTS_SESSION'] === '1'`. Otherwise it returns `null`, whatever `CLAUNES_HOME` holds.
2. **What is refused** (`homeRefusal`, P2), checked in this order, returning this exact reason:
   1. `CLAUNES_HOME` undefined: `CLAUNES_HOME is not set`.
   2. `CLAUNES_HOME` empty after `trim()`: `CLAUNES_HOME is empty`.
   3. Overlap with a real folder: `CLAUNES_HOME overlaps ~/.claunes`, `~/.claude` or `~/.clauth`, checked in that order. The value overlaps a real folder when, after `resolve()` and then the `realpath` argument, compared lowercased because macOS volumes are usually case-insensitive, it is that folder, is inside it (`real + sep` prefix) or contains it (`value + sep` prefix of the real folder, or the value is the root `/`). The real folders are `join(home, '.claunes')`, `.claude` and `.clauth` for EACH entry of `homes`, each also put through the rule 5 resolver; the first home is checked first.
   `/h/.claunes-test` does not overlap. Only a whole path segment counts.
3. **What happens** (`src/main/index.ts`, P3). When `homeRefusal` returns a reason: write exactly `Refused: a test copy or agent session needs a scratch CLAUNES_HOME (<reason>). Nothing was started.` plus a newline to `process.stderr`, then `app.exit(78)`. No window, no dialog, no `log()`, and no write anywhere.
4. **Where** (`src/main/index.ts`). The check is the first statement of the module body, before `const testCopy` (`:34`) and before `app.requestSingleInstanceLock()` (`:81`). Neither the lock nor `main()` runs when it refuses:
   ```ts
   const refusal = homeRefusal(process.env, loginHomes())
   const primary = refusal === null && app.requestSingleInstanceLock()
   ...
   if (refusal !== null) {
     process.stderr.write(`Refused: a test copy or agent session needs a scratch CLAUNES_HOME (${refusal}). Nothing was started.\n`)
     app.exit(78)
   } else if (primary) {
     main()
   } else {
     log('info', 'app', 'another copy runs on this data dir; quitting')
     app.quit()
   }
   ```
   `loginHomes()` is in `homeGuard.ts` (P8): `os.homedir()` and `os.userInfo().homedir`, in that order, without empty values and duplicates; if `userInfo()` throws, only the first. So `HOME=<scratch> CLAUNES_HOME=<real path>` is refused, and the real refusal tests still set `HOME` to scratch because nothing there can write.
5. **Resolving** (`homeGuard.ts`, P8). `resolveDeep(path, realpath)`: `resolve()` the path, then try `realpath` on it; when that throws, try its parent, and so on up to the root, then append the missing tail back. So `/x/link/new` resolves through `/x/link`, and `/tmp/ref/fake` becomes `/private/tmp/ref/fake`. The value and every real folder go through it. The `realpath` argument defaults to `fs.realpathSync.native`.
6. **Restart mode** (`scripts/smoke.sh`, P4). With `SMOKE_RESTART=<pid>` set, after `USER_DATA` is computed and before the launch:
   - `<pid>` must be whole digits, and `ps -o command= -p <pid>` must contain the exact text `--user-data-dir=$USER_DATA`. Otherwise print `smoke: pid <pid> is not a test copy on this CLAUNES_HOME; nothing stopped` to stderr and `exit 2`. Never print the `ps` output: session command lines can hold secrets.
   - `kill <pid>`, then check `kill -0` every 0.5 s for up to 10 s. Still alive: print `smoke: pid <pid> did not stop` to stderr and `exit 3`.
   - Then the script carries on as usual, with a new pid. The match is the whole argument, not a substring: `cmd=$(ps -o command= -p "$RPID" 2>/dev/null)`, then `[[ " $cmd " == *" --user-data-dir=$USER_DATA "* ]]`, so `<home>/electron-user-data-old` does not match. Line 9's "only this script's own pid is ever killed" becomes "only this script's own pid, or the one named in `SMOKE_RESTART` after this check". Usage line 3 gains: `# Restart a copy on the same home: CLAUNES_HOME=<same scratch> SMOKE_RESTART=<pid> SMOKE_APP=... scripts/smoke.sh <port>`.
6a. **Pre-check** (`scripts/smoke.sh`, P9). Right after `USER_DATA` is computed and before anything else: resolve `CLAUNES_HOME` with zsh's `${CLAUNES_HOME:A}`, and the same for `.claunes`, `.claude` and `.clauth` under `$HOME` and under the login home (`eval "echo ~$(id -un)"`). When the value is, is inside or contains one of them: print `smoke: CLAUNES_HOME overlaps a real folder; nothing started` to stderr and `exit 2`. Nothing is created. A direct launch with a real `--user-data-dir` cannot be stopped this way; the guard still refuses it, and only an empty Chromium folder can result.
6b. **A refusal is visible** (`scripts/smoke.sh`). The app's stderr goes to a temp file (`mktemp -t claunes-smoke`, left in `$TMPDIR`), printed to stderr only on an early exit, so a kept app never holds a reader of the script's stderr open; stdout still goes to `/dev/null`. When the app has exited before the hide loop ends: skip the "could not hide" warning, `wait` for its code without tripping `set -e`, print `smoke: the app exited at once with code <code>` to stderr, and when the code is not 0 `exit <code>`, before `read-window.mjs`.
7. **Wording** (P5). Replace the `export` line and the "start again" step where an open part reads them:
   - `docs/slices/37-predefined-themes.md:308`: instead of `export CLAUNES_HOME=$(mktemp -d)`, the block starts with `H=/tmp/claunes-37-smoke; mkdir -p "$H"     # Each Bash call is a new shell: export does not carry over.` and every launch line reads `CLAUNES_HOME="$H" SMOKE_APP=... scripts/smoke.sh 9341`.
   - `docs/slices/37-predefined-themes.md:319`, step 4: `Restart: CLAUNES_HOME="$H" SMOKE_RESTART=<pid> SMOKE_APP="<bundle>" SMOKE_KEEP=1 scripts/smoke.sh 9341, then E "location.search" holds theme=claude.` Update the two lines the same way wherever 37c's own smoke steps restart.
   - `docs/slices/28-handover-followups.md`, its `export CLAUNES_HOME=...` block (`:267`): the same form, for 28b.
   - One sentence, the same in each of these: `Set CLAUNES_HOME on the launch command itself: export does not carry over between Bash calls, and a direct launch without a safe home is refused. Restart with SMOKE_RESTART=<pid>.`: `docs/slices/TEMPLATE.md` under "Smoke"; `.claude/skills/claunes-slice/SKILL.md` section 5; `.claude/agents/claunes-coder.md` and `.claude/agents/claunes-reviewer.md`; and `CLAUDE.md`, the "Every test launch" bullet.
   - `.claude/skills/dev-loop/SKILL.md`, coder prompt template: that sentence, plus `Do not run or touch the real keychain or the security command (decision 114).`
   - `scripts/build-app-copy.sh`: after the printed `open` line, print `Open it from Terminal, Finder or Dock: from a Claunes terminal tab it refuses to start without a window (P7).`
   - `CLAUDE.md`, "Tell waldo the open command it prints": add `, to run from Terminal, Finder or Dock, not from a Claunes tab`.
   - `README.md:53-54`: rewrite to `CLAUNES_HOME=<scratch> CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9365`, then the debugging steps against that port. `.claude/skills/claunes-slice/SKILL.md:44`: remove "When you launch the app any other way, ..."; the skill only names `scripts/smoke.sh`.
   - `docs/slices/37-predefined-themes.md` manual step M1: drop the claim that a plain `open` passes no environment. The command `open -n --env CLAUNES_HOME=<scratch> --env CLAUNES_TEST_COPY=1 "<bundle>" --args --user-data-dir=<scratch>/electron-user-data` stays, to run from Terminal.
   - `README.md:123,298,314,318`: those `CLAUNES_FAKE_SDK=1` examples get `CLAUNES_HOME=$(mktemp -d) ` in front. The "Test copies" paragraph (`:390`) gains one sentence: `Without a safe CLAUNES_HOME such a copy, or a launch from an agent session, refuses to start and exits with code 78.`

## Interfaces

```ts
// src/main/platform/homeGuard.ts (no Electron import; pure apart from the default realpath)
/** Null when the launch may go on; otherwise the reason of rule 2. */
export function homeRefusal(
  env: Record<string, string | undefined>,
  homes: string[],
  realpath?: (path: string) => string   // throws for a missing path; default fs.realpathSync.native
): string | null
/** os.homedir() and os.userInfo().homedir, without empty values and duplicates. */
export function loginHomes(): string[]
```

`scripts/smoke.sh` gains the environment variable `SMOKE_RESTART=<pid>`, the exit codes 2 and 3 of rule 6, exit code 2 of rule 6a, and passes on the app's non-zero exit code (rule 6b).

## Decisions

Follows 8 (`CLAUNES_HOME`), 43, 80 and 84 (run files, the lock), 86, 114. waldo's choices, 2026-11-06:

- **P1 Which launches.** `CLAUNES_TEST_COPY=1`, `CLAUNES_FAKE_SDK=1` and `CLAUNES_AGENTS_SESSION=1`. The normal app is not affected.
- **P2 Unsafe values.** Unset, empty, or is, is inside or contains `~/.claunes`, `~/.claude` or `~/.clauth`.
- **P3 Refusal.** One line on stderr and exit code 78. No window, no dialog, no log file, no write.
- **P4 Restart.** `SMOKE_RESTART=<pid>` in `scripts/smoke.sh`, which stops the pid only if its command line holds that home's `--user-data-dir`.
- **P5 Wording.** The open specs, the template, the skills, the agents, `CLAUDE.md` and the README stop inviting a direct launch.
- **P6 Order.** STATUS row 37c is `blocked (after 40)` from this spec's release until slice 40 lands; slice 40's landing commit sets it back to `todo`.
- **P7 `open` from a Claunes tab.** Stays refused; `scripts/build-app-copy.sh` prints where to open a build. waldo can no longer `open` a build from a Claunes tab.
- **P8 Bypasses.** Both closed: the deepest existing ancestor is resolved on both sides, and the check also runs against `os.userInfo().homedir`.
- **P9 Refused launches through `smoke.sh`.** It refuses a real folder before launching. Narrows 260: a direct launch with a real `--user-data-dir` can still leave one empty Chromium folder.

## Tests (Red first)

`tests/homeGuard.test.ts` (pure; `homes` is `['/h']`, written below as `'/h'`; `realpath` defaults to `(p) => p` in the tests unless stated):

- T1 `homeRefusal({}, '/h')` → `null`; `{CLAUNES_HOME: '/h/.claunes'}` with no test variable → `null`.
- T2 each of `{CLAUNES_TEST_COPY:'1'}`, `{CLAUNES_FAKE_SDK:'1'}`, `{CLAUNES_AGENTS_SESSION:'1'}` → `CLAUNES_HOME is not set`.
- T3 `{CLAUNES_AGENTS_SESSION:'0'}`, `{CLAUNES_AGENTS_SESSION:''}`, `{CLAUNES_TEST_COPY:'true'}` → `null`.
- T4 `{CLAUNES_TEST_COPY:'1', CLAUNES_HOME:''}` and `'   '` → `CLAUNES_HOME is empty`.
- T5 with `CLAUNES_TEST_COPY:'1'`: `/h/.claunes` and `/h/.claunes/x` → `CLAUNES_HOME overlaps ~/.claunes`; `/h/.claude/y` → `... ~/.claude`; `/h/.clauth` → `... ~/.clauth`.
- T6 `/h` and `/` (contain all three) → `CLAUNES_HOME overlaps ~/.claunes`.
- T7 `/h/.claunes-test`, `/tmp/x`, `/h/work/x` → `null`.
- T8 `/h/.CLAUNES` → `CLAUNES_HOME overlaps ~/.claunes`.
- T9 `realpath` maps `/tmp/link` to `/h/.claude`, value `/tmp/link` → `CLAUNES_HOME overlaps ~/.claude`.
- T10 `/h/./.claunes/../.claunes` → `CLAUNES_HOME overlaps ~/.claunes`.
- T9a `realpath` maps `/x/link` to `/h/.claunes` and throws for `/x/link/new`, value `/x/link/new` → `CLAUNES_HOME overlaps ~/.claunes`.
- T9b `realpath` maps `/tmp` to `/private/tmp` and throws for anything below it, `homes` `['/tmp/ref/fake']`, value `/tmp/ref` → `CLAUNES_HOME overlaps ~/.claunes`.
- T9c `realpath` maps `/sym` to `/real` and throws for `/sym/.claunes` and `/real/.claunes/x`, `homes` `['/sym']`, value `/real/.claunes/x` → `CLAUNES_HOME overlaps ~/.claunes`.
- T9d `homes` `['/scratch', '/h']`, value `/h/.claude` → `CLAUNES_HOME overlaps ~/.claude`; value `/tmp/x` → `null`.
- T9e `loginHomes()` holds no empty value and no duplicate, and holds `os.userInfo().homedir`.
- T11 read `src/main/index.ts`: the offset of `homeRefusal(process.env` is before those of `const testCopy` and `requestSingleInstanceLock(`; the file holds `app.exit(78)` and the literal message of rule 3; the refusal branch holds no `log(`.

`tests/smokeRestart.test.ts` (real `/bin/zsh scripts/smoke.sh`, temp dirs only; the target is a `node -e "setTimeout(()=>{},60000)"` child this test spawned with the argument `--user-data-dir=<tmp>/electron-user-data` or another; `SMOKE_APP` is a temp bundle folder whose `Contents/MacOS/Claunes Agents` is a script that exits 0; each run has a timeout of 30 s; the test kills its own child in `afterEach`):

- T12 the target has another `--user-data-dir`, `SMOKE_RESTART=<its pid>` → exit code 2, stderr contains `is not a test copy on this CLAUNES_HOME`, the target is still alive, and the stdout and stderr hold none of the target's command line. The same with `--user-data-dir=<tmp>/electron-user-data-old` (a prefix of the right argument): exit code 2, alive.
- T13 `SMOKE_RESTART=abc` → exit code 2.
- T14 the target has the matching `--user-data-dir` and is asserted alive first, `SMOKE_RESTART=<its pid>` → the target is gone when the script has run. The exit code is not asserted: the fake app has no debugging port.
- T15 `CLAUNES_HOME` unset → non-zero exit code and the target is still alive (the existing `:?` check still comes first).
- T15a `HOME=<tmp>`, `CLAUNES_HOME=<tmp>/.claunes` → exit code 2, stderr contains `overlaps a real folder`, and `<tmp>/.claunes` was not created; a target with the matching argument and `SMOKE_RESTART` stays alive. A symlink `<tmp>/l` to `<tmp>/.claude` with `CLAUNES_HOME=<tmp>/l/new` gives the same.
- T15b the fake app writes `Refused: x` to stderr and exits 78 → the script exits 78, stderr holds `Refused: x` and `the app exited at once with code 78`, and no `could not hide` warning.
- T15c the fake app writes its pid to a file and runs `sleep 25`, `SMOKE_KEEP=1`, `spawnSync` with pipes → the run returns in under 20 s; the test stops the fake app afterwards.

**Mutation:** in `homeRefusal`, remove the `CLAUNES_AGENTS_SESSION` condition. T2 must fail.

## Smoke

Build a test copy, then check the refusal with `HOME` set to a scratch folder, so that even a broken guard lands in scratch. Each Bash call is a new shell, so every block below sets everything itself. Only pids you started are stopped. `$APP` is the printed bundle's `Contents/MacOS/Claunes Agents`, written out in full in each command.

```sh
scripts/build-app-copy.sh --adhoc     # prints the bundle path

# Refused, once for each line. Expect `exit=78`, the literal line of rule 3, `alive=0`, and no folder $H/fake/.claunes.
H=/tmp/claunes-40-smoke; mkdir -p "$H/fake"; env -u CLAUNES_HOME HOME="$H/fake" CLAUNES_TEST_COPY=1 "$APP" --user-data-dir="$H/ud" 2>"$H/err" & P=$!; sleep 5; kill -0 $P 2>/dev/null && { echo alive=1; kill $P; } || echo alive=0; wait $P; echo exit=$?; cat "$H/err"; ls -a "$H/fake"
H=/tmp/claunes-40-smoke; env CLAUNES_HOME="" HOME="$H/fake" CLAUNES_FAKE_SDK=1 "$APP" --user-data-dir="$H/ud" 2>"$H/err" & P=$!; sleep 5; kill -0 $P 2>/dev/null && { echo alive=1; kill $P; } || echo alive=0; wait $P; echo exit=$?; cat "$H/err"
H=/tmp/claunes-40-smoke; env CLAUNES_HOME="$H/fake/.claunes" HOME="$H/fake" CLAUNES_TEST_COPY=1 "$APP" --user-data-dir="$H/ud" 2>"$H/err" & P=$!; sleep 5; kill -0 $P 2>/dev/null && { echo alive=1; kill $P; } || echo alive=0; wait $P; echo exit=$?; cat "$H/err"

# Allowed, then restarted on the same home. Expect the window text with TEST COPY, then a new pid, with the first pid gone.
H=/tmp/claunes-40-smoke; CLAUNES_HOME="$H/home" SMOKE_APP="<bundle>" SMOKE_KEEP=1 scripts/smoke.sh 9344     # prints: app left running, pid <pid1>
H=/tmp/claunes-40-smoke; CLAUNES_HOME="$H/home" SMOKE_RESTART=<pid1> SMOKE_APP="<bundle>" SMOKE_KEEP=1 scripts/smoke.sh 9344     # prints <pid2>
kill <pid2>
```

Also check the printed line of `scripts/build-app-copy.sh`, and `HOME="$H/fake" CLAUNES_HOME="$H/fake/.claude" SMOKE_APP="<bundle>" scripts/smoke.sh 9344`: exit code 2, and no folder `$H/fake/.claude`. If a refusal line prints `alive=1`, or `exit=` is not 78, stop and report; do not retry without `HOME` set to scratch. Your own session carries `CLAUNES_AGENTS_SESSION=1`, so `env -u CLAUNES_HOME` with that marker alone is covered by T2, not launched here.

## Manual steps for waldo

- **M1 (not blocking).** Quit and reopen the real app from `/Applications`, and `open` a build copy from a plain Terminal: both start as usual. `open` a build copy from a Claunes terminal tab: no window opens (P7).

## Files

Owned: `src/main/platform/homeGuard.ts`, `tests/homeGuard.test.ts`, `tests/smokeRestart.test.ts`. One-concern edits: `src/main/index.ts` (one import of `homeRefusal` and `loginHomes`, rules 3 and 4), `scripts/smoke.sh` (rules 6, 6a, 6b), `scripts/build-app-copy.sh` (rule 7), and the wording of rule 7 in `docs/slices/37-predefined-themes.md`, `docs/slices/28-handover-followups.md`, `docs/slices/TEMPLATE.md`, `.claude/skills/claunes-slice/SKILL.md`, `.claude/skills/dev-loop/SKILL.md`, `.claude/agents/claunes-coder.md`, `.claude/agents/claunes-reviewer.md`, `CLAUDE.md`, `README.md`; `docs/slices/STATUS.md` (rows 40 and 37c, P6); `docs/slices/README.md` (row 40).

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the smoke values are as stated; the mutation fails T2; `claunes-reviewer` returns LAND; landed on main with `Slice 40` in the commit title and STATUS rows 40 = `done` and 37c = `todo` in the landing commit.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
