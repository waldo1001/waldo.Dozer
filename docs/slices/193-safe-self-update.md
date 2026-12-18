---
slice: 193
title: Safe self-update
depends: 190b
notWith: 190
owns.193: tests/updatesHelperSwap.test.ts, tests/updatesInstallFailed.test.ts
edits.193: src/main/updates/helper.ts, src/main/updates/helperWindows.ts, src/main/updates/service.ts, src/renderer/src/updates/updateText.ts, src/renderer/src/updates/UpdateLine.tsx, tests/updatesHelper.test.ts, tests/updatesWindowsHelper.test.ts, tests/updatesHelpers.ts, tests/updatesText.test.ts, tests/updatesLine.test.ts, docs/user/updates.md, CHANGELOG.md
---

# Slice 193: Safe self-update

`queued`, released by waldo 2026-12-18 (P1-P8 = decisions 2184-2191). Depends on: 190b (done: the bridge steps in `helper.ts` this slice replaces). Never beside 190 (190e owns all of `src/**`); it runs
before 190c so it is in Dozer 1.0.0 for sure (P4). Decisions: 406-421 (updates), 1409-1410 (Windows updater and its folder swap), 1520 (Windows elevation), 2137-2153 (Dozer), P1-P8 below; the CLAUDE.md rule "no hard deletes" (the Trash and the Recycle Bin only).
Owns: see the frontmatter. One part.

## Goal

An update on the Mac never leaves the user without an app: the new bundle is copied beside the old one, verified, and only then swapped in by
two renames, with a roll back when the swap fails. This is what the Windows helper already does. After any failed or refused install the old
app opens again when the user pressed **Restart now**, on the Mac and on Windows, and the next start says in Settings and the sidebar footer
that the update failed.

Out of scope: an automatic skip of a version that keeps failing (the next check retries, as today); the `waited` outcome (the app did not
exit) stays log-only and never reopens; the Windows copy and swap steps themselves (already safe); the helper of 0.31.0, which is shipped
and installs Dozer 1.0.0 with its own bridge steps (already safe for that case).

## Verified against the code (2026-12-18, bd8b76f)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Mac self-update (CURRENT == TARGET) sends the old bundle to the Trash first, then `ditto`s the stage in: a failed `ditto` leaves no app | `src/main/updates/helper.ts:103-115` | The gap this slice closes |
| The bridge (CURRENT != TARGET) trashes a Dozer.app of ours in the way first, then `ditto`s, trashes a partial copy, verifies the copy with `codesign`, then trashes CURRENT | `helper.ts:97-125` | Replaced by the one path of B1 (P2) |
| Every Mac failure after the wait exits without opening anything, also with reopen 1 | `helper.ts:69-125` (exits 1, 4, 5); open only at `helper.ts:135-137` | B3 adds the reopen |
| The Mac helper calls `ditto`, `codesign`, `osascript` by name, with the system folders appended to `PATH` | `helper.ts:18`, `:79`, `:104`, `:108` | `mv` is called by name too, so a test can put a fake `mv` first on `PATH` |
| The fake `osascript` moves a path under the test root into the test trash, and refuses any other path | `tests/updatesHelpers.ts:28-53` | `<App>.app.new` and `.previous` lie under the root: no change needed to the fake |
| Windows already copies to `<target>.new`, renames the old folder to `<target>.previous`, renames `.new` into place and rolls back | `src/main/updates/helperWindows.ts:91-93`, `:121-177` | The Mac follows the same names and steps (P1) |
| Windows reopens only on the elevate failures; `unverified version`, `failed recycle`, `failed copy`, `failed rename` exit without it | `helperWindows.ts:119`, `:123`, `:134`, `:161`, `:176`; `Reopen` at `:85`, `:143-148` | B4 adds `Reopen` to those |
| Windows guard refusals (step 0) run before the wait for the app to exit | `helperWindows.ts:97-108` before step 1 at `:110-113` | A reopen there first waits for the exit (B4.2) |
| The app reads `last-result.json` once at start and deletes it; only `unverified` changes the status | `src/main/updates/service.ts:106-112`, `:422-437` | B5 adds `install-failed` for outcome `failed` |
| A status stays until the next `report`, which replaces anything but `ready` | `service.ts:212-215` | `install-failed` disappears when the next check reports |
| The Windows restore of a staged folder at start runs only from `idle` | `service.ts:114-120` | With `install-failed` it does not run; the first check works as today; `autoTried` (`service.ts:146-151`) already stops a loop |
| `failed` already means "Could not check" in the UI | `src/renderer/src/updates/updateText.ts:38-39` | A new kind `install-failed`, not a reuse of `failed` |
| The footer shows only `ready` and `unverified`; `unverified` opens Settings with class `update-unverified` | `updateText.ts:52-56`, `src/renderer/src/updates/UpdateLine.tsx:26-37` | `install-failed` uses the same button and class |
| `contracts.ts` is add-only | CLAUDE.md, `src/shared/contracts.ts:761-770` | One new union member |
| The helper is part of the running app, so a fix helps updates from a version that has it | `spawnHelper` writes `HELPER_SCRIPT` at update time, `helper.ts:145-151` | It must be in Dozer 1.0.0; no release of its own (P4) |

## Behaviour

### B1. Mac helper: copy beside, verify, swap (`HELPER_SCRIPT` in `src/main/updates/helper.ts`, step 4)

Steps 0 to 3 stay as they are (arguments, names, test switches, wait, stage checks, target checks, the foreign Dozer.app check of P8 of 190).
Step 4 is replaced, for both CURRENT == TARGET and CURRENT != TARGET (P2):

```
NEW="$TARGET.new"         # e.g. /Applications/Dozer.app.new  (a plain folder name, not an app, for Finder)
PREV="$TARGET.previous"   # e.g. /Applications/Dozer.app.previous
```

1. **Leftovers** (P3). For `p` in `$NEW`, `$PREV`: if `-L "$p"`: `result refused target`, reopen (B3), exit 4. Else if `-e "$p"`: Finder delete
   (the same `osascript` line as today), log `moved to the Trash: $p`; on failure `result failed recycle`, reopen, exit 5.
2. `mkdir -p "${TARGET:h}"`; `ditto "$STAGED" "$NEW"`. On failure: if `-e "$NEW"` Finder delete it (log line as today), `result failed install`,
   reopen, exit 5.
3. `codesign --verify --deep --strict "$NEW"`. On failure: Finder delete `$NEW`, `result unverified signature`, reopen, exit 1. (Now for the
   self-update too, not only the bridge.)
4. If `-e "$TARGET"` (the old bundle, or a Dozer.app of ours in the bridge case): `mv "$TARGET" "$PREV"`. On a non-zero exit, or when afterwards
   `-e "$TARGET"` or `! -e "$PREV"`: log `rename failed: $TARGET`, Finder delete `$NEW`, `result failed rename`, reopen, exit 5. Log
   `set aside: $TARGET`.
5. Only when `! -e "$TARGET"` (never `mv` onto an existing folder: `mv` would move into it): `mv "$NEW" "$TARGET"`. On failure (non-zero exit,
   or `! -e "$TARGET"`, or `-e "$NEW"`): log `put in place failed: $TARGET`; if `-e "$PREV"`: `mv "$PREV" "$TARGET"`; success logs
   `rolled back: $TARGET`, then Finder delete `$NEW` (if it is there), `result failed rename`, reopen, exit 5. If the roll back fails: log
   `rollback failed: the old version is in $PREV, rename it back to $TARGET`, `result failed rollback`, exit 5 **without** reopen.
   Log `in place: $TARGET`.
6. If `-e "$PREV"`: Finder delete it; failure only logs `warning: could not trash $PREV`.
7. If CURRENT != TARGET and `-e "$CURRENT"`: Finder delete CURRENT as today (`helper.ts:122-124`).
8. `lsregister` (only `real_place`), the stage to the Trash, `result installed done`, reopen TARGET: unchanged (`helper.ts:126-137`).

`mv` is called by name (no `/bin/mv`), with `--` before the paths: `mv -- "$TARGET" "$PREV"`. No `-f`, no `-n`.

### B2. Mac helper: the header comment

The comment at `helper.ts:8-16` names the new steps and the new step words `recycle`, `rename`, `rollback`. The exit codes stay
0 installed, 1 unverified, 2 refused (arguments, test seams), 3 waited, 4 refused (target, stage, name), 5 failed.

### B3. Mac helper: reopen the old app after a failure (P5, P8)

A function `reopen_old` in `HELPER_SCRIPT`:

```
reopen_old() {
  [[ "$REOPEN" == 1 ]] || return 0
  if [[ -L "$CURRENT" || ! -d "$CURRENT" ]]; then say "nothing to reopen: $CURRENT"; return 0; fi
  if [[ "${CLAUNES_UPDATE_NO_OPEN:-}" == 1 ]]; then say "would open $CURRENT"; else say "opening $CURRENT"; open "$CURRENT"; fi
}
```

It runs before every `exit 1`, `exit 4` and `exit 5` **after** step 1 (the wait): the stage checks (`helper.ts:76`), the bundle checks
(`:79-90`), the target checks (`:94-98`) and every failure of B1 except `failed rollback`. It never runs for exit 2 (arguments or test
switches, before the wait) or exit 3 (`waited`: the app is still running).

### B4. Windows helper: reopen the old app after a failure (`windowsHelperScript` in `src/main/updates/helperWindows.ts`) (P5, P8)

1. Add `; Reopen` before the exit of: `Result 'unverified' 'version'` (step 2), `Result 'failed' 'recycle'` (step 3), `Result 'failed' 'copy'`
   (step 4), both `Result 'failed' 'rename'` (step 5 deadline and step 6 after a successful roll back). Not after `Result 'failed' 'rollback'`
   (the target folder is gone) and not after `Result 'waited' 'wait'`.
2. The guard refusals of step 0 (`Result 'refused' 'target'`, `'stage'`, `'guard'`) go through a new function:
   `function Refuse($step) { Result 'refused' $step; if (-not $testMode) { Wait-Process -Id ([int]$appPid) -Timeout <WINDOWS_HELPER_WAIT_S> -ErrorAction SilentlyContinue; if (-not (Get-Process -Id ([int]$appPid) -ErrorAction SilentlyContinue)) { Reopen } }; exit 4 }`.
   It waits for the app to exit first, so the reopened app does not meet the old one's single-instance lock. In test mode a refusal never
   reopens (the test-mode refusal is about a path outside the temp folder). The `Refuse` function stands with the other functions, before
   step 0.
3. `Reopen` stays the function at `helperWindows.ts:85` (it opens `<target>\<app>.exe`, and the target folder is the old app after these
   failures).

### B5. The app: `install-failed` at start (`UpdateService.start` in `src/main/updates/service.ts`) (P6)

1. In `start()`, after `readLastResult()`: `result.outcome === 'failed'` sets
   `this.current = { kind: 'install-failed', current: this.deps.current, version: result.version, step: result.step }`. Like `unverified` it
   comes before the `off` branch, so it also shows with automatic checks off. It writes no state (no skip: the next check retries).
2. Outcomes `refused` and `waited` stay log-only (as today).
3. Nothing else changes: the first check (after 60 s, or **Check now**) reports and replaces the status (`report`, `service.ts:212-215`).

### B6. The texts (`src/renderer/src/updates/updateText.ts`) (P6, P7)

- `updateLineText`, case `install-failed`: `The update to ${status.version} failed. Your current version still works; Check now tries again.`
- `sidebarLine`: `install-failed` returns `{ text: \`Update ${status.version} failed\`, action: 'settings' }`.
- `src/renderer/src/updates/UpdateLine.tsx`: the comment at line 26 reads "Only `ready`, `unverified` and `install-failed` show anything." No
  other change: the `settings` button and its class `update-unverified` already serve it.

## Interfaces

`src/shared/contracts.ts` (add-only, one member of `UpdateStatus`):

```ts
  | { kind: 'install-failed'; current: string; version: string; step: string }
```

No new IPC, no new file, no new argument to either helper.

## Decisions

Numbered decisions this spec follows: 406-421 (the updater), 1409 (which Windows copy updates), 1410 (the Windows folder swap, which P1 copies
for the Mac), 1520 (Windows elevation, unchanged), 2137-2153 (Dozer names, bridge, P8 foreign Dozer.app). The CLAUDE.md safety rule "no hard
deletes" holds: every removal is the Trash or the Recycle Bin.

Choices waldo made on 2026-12-18:

- **P1** = decision 2184. Mac self-update mechanism: like Windows. `ditto` to `<App>.app.new` beside the target, `codesign` check on that copy, rename the old
  bundle to `<App>.app.previous`, rename `.new` into place, the old one to the Trash. Visible plain folder names (not hidden dot names).
- **P2** = decision 2185. One path for both cases: the bridge (CURRENT != TARGET) uses the same `.new` then rename steps; a Dozer.app of ours in the way is
  renamed aside instead of trashed first.
- **P3** = decision 2186. Leftover `.new` or `.previous` of an earlier run go to the Trash first (like Windows step 3); failure is `failed recycle`, old app
  untouched and reopened.
- **P4** = decision 2187. Order: now, before 190c; never beside 190. No release of its own: it ships in the next release and so in Dozer 1.0.0.
- **P5** = decision 2188. After a failed install (copy, swap, or a new copy that does not verify) the old app reopens when the user pressed **Restart now**, on
  the Mac and on Windows.
- **P6** = decision 2189. A failed install shows at the next start: a new status kind `install-failed` with the card line
  `The update to <version> failed. Your current version still works; Check now tries again.`
- **P7** = decision 2190. And in the sidebar footer: `Update <version> failed`, opening Settings, like `unverified`.
- **P8** = decision 2191. `refused` also reopens the old app (the old app is intact and closed); `waited` does not (the app is still running); refused
  arguments (exit 2) do not.

## Tests (Red first)

Mac tests run only on macOS (`describe.skipIf(process.platform === 'win32')`), with the real zsh script, scratch folders and the fakes of
`tests/updatesHelpers.ts`, as `tests/updatesHelper.test.ts` does. A fake `mv` is a script in the test `bin` that fails on the call whose
source path ends in a given suffix and runs `/bin/mv` otherwise; add `writeFakeMv(bin, failWhenSourceEndsWith)` to `tests/updatesHelpers.ts`.

New file `tests/updatesHelperSwap.test.ts`:

1. Self-update, dead pid, reopen 1: target has 0.9.9, `Claunes Agents.app.previous` is in the fake trash with 0.0.1, neither `.new` nor
   `.previous` beside the target, outcome `installed`, the log holds `set aside:`, `in place:` and `would open <target>`, in that order.
2. Self-update with a fake `ditto` that fails: the target still has 0.0.1, no `.new` beside it, outcome `failed`, step `install`, exit 5, the
   log holds `would open <target>`.
3. Self-update with a fake `ditto` that copies part of the bundle and fails: the target is unchanged, the partial `.new` is in the fake trash.
4. Self-update with a fake `codesign` that fails only for a path ending in `.app.new`: target unchanged, `.new` in the fake trash, outcome
   `unverified`, step `signature`, exit 1, `would open`.
5. Fake `mv` failing for the source `Claunes Agents.app` (set aside fails): target unchanged at 0.0.1, `.new` in the fake trash, step `rename`,
   exit 5, `would open`.
6. Fake `mv` failing for the source ending in `.app.new` (put in place fails): the target has 0.0.1 again (rolled back), the log holds
   `rolled back:`, step `rename`, exit 5, `would open`.
7. Fake `mv` failing for both `.app.new` and `.app.previous` (put in place and roll back fail): no target, `Claunes Agents.app.previous` beside
   it with 0.0.1, step `rollback`, exit 5, the log holds `rename it back to` and NOT `would open`.
8. Leftovers: a `Claunes Agents.app.new` and a `Claunes Agents.app.previous` folder beside the target before the run: both in the fake trash,
   outcome `installed`.
9. A leftover `Claunes Agents.app.new` that is a symbolic link: exit 4, step `target`, the link and the target unchanged, `would open`.
10. A wrong stage version with reopen 1: outcome `unverified`, `would open <target>`; with reopen 0: no `would open`.
11. Bad arguments (exit 2) and `waited` (live pid, wait cut to 1 s) with reopen 1: no `would open` in the log.
12. Bridge: Claunes Agents.app as CURRENT, a Dozer.app of ours as TARGET: the old Dozer.app ends in the fake trash as `Dozer.app.previous`,
    the new Dozer.app is in place, Claunes Agents.app is in the fake trash, outcome `installed`.
13. Bridge with `mv` failing for the source ending in `Dozer.app.new`: the old Dozer.app is back, Claunes Agents.app untouched, step
    `rename`, `would open <current>` (Claunes Agents.app).

Changes to `tests/updatesHelper.test.ts`: the tests at lines 75, 265, 278, 289, 302 and 328 assert the new trash names
(`Claunes Agents.app.previous`, `Dozer.app.previous`) and the reopen log lines where they now apply; no test is removed.

`tests/updatesWindowsHelper.test.ts` (script text, like the existing tests; it runs on every platform):

14. Each of `Result 'unverified' 'version'`, `Result 'failed' 'recycle'`, `Result 'failed' 'copy'` and both `Result 'failed' 'rename'` is
    followed by `; Reopen` before its `exit`.
15. `Result 'failed' 'rollback'` and `Result 'waited' 'wait'` are not followed by `Reopen`.
16. The script defines `function Refuse(`, it contains `Wait-Process` and `Reopen` inside that function after `-not $testMode`, and step 0 holds
    no `Result 'refused'` of its own (every refusal there is `Refuse '<step>'`).

New file `tests/updatesInstallFailed.test.ts` (the service with the fakes of the existing service tests, scratch `updates` folder):

17. `last-result.json` with outcome `failed`, version `0.9.9`, step `rename`: after `start()`, `status()` is
    `{ kind: 'install-failed', current, version: '0.9.9', step: 'rename' }`, and the file is gone.
18. The same with automatic checks off: still `install-failed`, not `off`.
19. Outcome `refused` and outcome `waited`: `status()` is not `install-failed`.
20. After `install-failed`, a check that finds 0.9.9 again reports `ready` (the status is replaced).
21. Windows (`platform: 'win32'`) with a complete staged 0.9.9 folder and outcome `failed`: `status()` is `install-failed`, not `ready`, and
    `installAtStart` returns false.

`tests/updatesText.test.ts` and `tests/updatesLine.test.ts`:

22. `updateLineText({ kind: 'install-failed', current: '0.9.8', version: '0.9.9', step: 'rename' }, ...)` is
    `The update to 0.9.9 failed. Your current version still works; Check now tries again.`
23. `sidebarLine` of the same status is `{ text: 'Update 0.9.9 failed', action: 'settings' }`; the footer renders a button with that text and
    class `update-unverified`, and a click calls `onSettings`.

**Mutation:** in B1 step 4, remove the check that the target is gone after the first `mv` and let step 5 run `mv "$NEW" "$TARGET"` while the
target is still there (simulate it by making the fake `mv` for the old bundle exit 0 without moving anything). Test 5 must fail: the new
bundle lands inside the old one as `Claunes Agents.app/Claunes Agents.app.new` and the outcome is not `failed rename`.

## Smoke

No new smoke: the helper never runs against a test copy's real place (the test switches refuse `/Applications`, `helper.ts:52-64`), and the
tests above run the real script on scratch folders. Run `scripts/smoke.sh` as usual to show the app still starts (scratch `CLAUNES_HOME`,
scratch `--user-data-dir`, `CLAUNES_TEST_COPY=1`, fake SDK) and that Settings > Updates shows the test-copy line.

### Manual steps for waldo

- M1 (after the next release that carries this slice, on his Mac): **Restart now** on an update; `~/.claunes/logs/update-helper.log` shows
  `set aside:`, `in place:` and `installed (done)`, and `/Applications` holds no `.new` or `.previous` folder afterwards.

## User guide and changelog

`docs/user/updates.md`:

- A new paragraph after step 3 of "How to use it":
  `An update is copied beside the running version first and takes its place only when the copy is complete and verified. If the install fails, your current version stays, opens again after Restart now, and Settings > Updates says so; the next check tries again.`
- A new bullet in "The state line can also read":
  `` - `The update to <version> failed. Your current version still works; Check now tries again.`: the footer says `Update <version> failed`. ``

`CHANGELOG.md`, under `## Unreleased`:

- `A failed update no longer leaves you without the app: your current version stays and opens again.`

## Files

Owned: `tests/updatesHelperSwap.test.ts`, `tests/updatesInstallFailed.test.ts`.

Edited (files of slices 50, 118, 130, 174 and 190b, all done): `src/main/updates/helper.ts` (B1-B3), `src/main/updates/helperWindows.ts` (B4),
`src/main/updates/service.ts` (B5), `src/renderer/src/updates/updateText.ts` and `UpdateLine.tsx` (B6), `tests/updatesHelper.test.ts`,
`tests/updatesWindowsHelper.test.ts`, `tests/updatesHelpers.ts` (`writeFakeMv`), `tests/updatesText.test.ts`, `tests/updatesLine.test.ts`,
`docs/user/updates.md`, `CHANGELOG.md`.

Shared: `src/shared/contracts.ts` (one union member, add-only), `docs/slices/STATUS.md` (row 193).

## Done when

The README rules hold, the `STATUS.md` row says done, `claunes-reviewer` returned LAND, and it landed through a PR before 190c starts.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
