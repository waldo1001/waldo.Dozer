---
slice: 252
title: Clean up old versions after an update
depends: 193
notWith: 199
owns.252: tests/updatesHelperCleanup.test.ts, tests/updatesStageCleanup.test.ts
edits.252: src/main/updates/helper.ts, src/main/updates/service.ts, src/main/updates/instance.ts, src/main/updates/verify.ts, scripts/deploy.sh, tests/updatesHelpers.ts, tests/updatesHelper.test.ts, tests/updatesHelperSwap.test.ts, tests/updatesService.test.ts, tests/deployScript.test.ts, docs/user/updates.md, CHANGELOG.md
---

# Slice 252: Clean up old versions after an update

`queued`, released by waldo 2026-12-28 (P1-P5 = decisions 2747-2751). Depends on: 193 (done). Never beside 199 (PR #143 edits
`service.ts` too). Decisions: 87, 412, 415, 420, 1642, 2184-2186, 2746, and P1-P5 below (2747-2751). Owns: see the frontmatter. One part.

## Goal

After an update on the Mac, exactly one earlier version stays on disk, in Dozer's own data folder, and nothing of Dozer goes to the
Trash any more in a normal update. Today every update puts two app bundles of 1.2 GB each in the Trash, and nothing ever removes them.

Out of scope, by name:

- Windows (P5): `helperWindows.ts` and the Recycle Bin stay as they are.
- What is already in a Trash (P4): Dozer never reads, lists or empties the Trash.
- A download that did not verify (decision 412), a partial or unverified `<App>.app.new`, and leftovers beside the target (2186): these stay
  on the Trash route. They are rare, and by definition they cannot prove that they are ours.
- The timestamped builds of `build-app-copy.sh` (2746): they can be ad-hoc signed, so the signature check of B1 cannot pass for them.
- A rollback button in the app (415).

## Verified against the code (2026-12-28, origin/main, Dozer 1.3.2)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A successful Mac update trashes two bundles: `<App>.app.previous` and the stage folder `updates/<X>` | `src/main/updates/helper.ts:176`, `:184-185` | Both routes change (B2, B3) |
| On this MacBook: 64 updates, 128 moves to the Trash, no warnings | `grep -c` on `~/.dozer/logs/update-helper.log` for `installed (done)` and `moved to the Trash` | Exactly two per update: this is the whole leak of the updater |
| The stage in the Trash is a copy of the version that was just installed (`ditto` stage to `.new`, then rename) | `helper.ts:123-135`, `:148-153` | It has no rollback value: delete it |
| The folders `1.3.2` with `staged.ok` seen on mini1 are these stages; `Dozer.app.previous.app 18.38.24` is the old bundle, renamed by Finder on a name clash | `service.ts` `stage()` writes `staged.ok` (174 B1); `helper.ts:117` | The report is explained by the code |
| A newer download trashes every other stage in `updates/` | `service.ts`, `stage()` | B4 |
| macOS refuses Dozer's own processes any read of the Trash: `ls ~/.Trash` gives `Operation not permitted` | run in a session inside `/Applications/Dozer.app`, macOS 26.6.2 | Dozer cannot find or thin out its items in the Trash. "Keep one in the Trash" cannot be built; the kept version needs a folder of our own (P1) |
| Finder's scripting can move to the Trash, or empty the whole Trash | `helper.ts:45`; emptying is forbidden by waldo's request | No route to delete single items in the Trash |
| Dozer already hard-deletes a verified, unpacked `Dozer.app` at each update: `.download-xxxxxx/x/Dozer.app`; no such folder is left here | `service.ts` `removeDownload()`, decisions 420 and 1642; `ls -la ~/.dozer/updates` | Precedent for a guarded hard delete inside `updates/`, and proof that the app may do it |
| `/Applications` and `~/.dozer` are on one volume here (the same `stat -f %d`) | `stat -f '%d %N'` | A move is a rename. Another volume is handled in B2 step 2 |
| A failed swap rolls back from `<App>.app.previous` before anything is cleaned up | `helper.ts:154-174` | Cleanup stays after `in place:`, so the rollback is not touched |
| The helper that runs is the one of the version being replaced | `spawnHelper()` writes `HELPER_SCRIPT` at quit | The update INTO this version still trashes two bundles; the next one is the first clean one |
| `deploy.sh` trashes older `release-*` stages and the previous install | `scripts/deploy.sh`, `trash_release`, `trash_install`; test 4b | B5 (P3) |
| Windows recycles the old folder and the stage in the same way, and its app is unsigned | `helperWindows.ts` step 7; `docs/user/updates.md` Limits | The signature check cannot work there (P5) |
| An older app opens a newer database without a warning: `migrate` only skips versions it has | `src/main/db/migrate.ts` | The guide says going back is at your own risk (B6) |

## Behaviour

### B1. What counts as ours (`HELPER_SCRIPT`, new function `ours`)

`ours <bundle>` is true only when all hold; anything else, also an unreadable file, is false:

1. it is a folder and not a symbolic link;
2. its `CFBundleIdentifier` (the existing `bundle_id`) is `be.waldo.dozer` or `be.waldo.claunes.agents`;
3. `codesign -dv` prints the line `TeamIdentifier=$TEAM` (captured first, then `grep -qx`, as in step 2 of the helper).

A name never decides. No `codesign --verify`: a damaged copy of ours is still ours.

### B2. The replaced version is kept, one only (`HELPER_SCRIPT`, replaces `helper.ts:176`)

```
KEEP="$DATA/updates/previous"      # holds one entry: <App>.app.previous
```

After `say "in place: $TARGET"`, and only when `-e "$PREV"`, a new function `keep_previous`:

1. `ours "$PREV"` is false: the Trash, as today.
2. `stat -f %d` of `$PREV` and of `$DATA/updates` differ (another volume): the Trash, as today.
3. `-L "$KEEP"`: log `warning: not a folder of ours: $KEEP`, and `$PREV` goes to the Trash.
4. `-e "$KEEP"`: when each entry in it is `Dozer.app.previous`, `Claunes Agents.app.previous` or `.DS_Store`, and every `.previous` in it passes
   `ours`: `rm -rf -- "$KEEP"`, log `deleted: $KEEP`. Otherwise the whole folder goes to the Trash.
5. `$KEEP` is still there: log `warning: could not clear $KEEP`, and `$PREV` goes to the Trash.
6. `mkdir "$KEEP"`, then `mv -- "$PREV" "$KEEP/${PREV:t}"`. Log `kept the previous version: $KEEP/${PREV:t}`. On failure: log
   `warning: could not keep $PREV`, and what is still at `$PREV` goes to the Trash.

The name ends in `.previous` and not in `.app`, so macOS does not see a second Dozer (LaunchServices, Spotlight, `open -a`).
No step changes the outcome or the exit code: the update has succeeded by then. The hard delete never runs in `/Applications`.
The bridge (`CURRENT` != `TARGET`, `helper.ts:177-179`) and the leftovers of 2186 are unchanged.

### B3. The stage is deleted (`HELPER_SCRIPT` step 5, replaces `helper.ts:184-185`)

`STAGE=${STAGED:h}`; the stage check in the helper has already proved that it is `$DATA/updates/$VERSION`. When it is not a symbolic link, each entry
in it is `$APP_NAME.app`, `staged.ok` or `.DS_Store`, and `ours "$STAGED"`: `rm -rf -- "$STAGE"`, log `deleted: $STAGE`. When a condition fails, or the folder
is still there afterwards: the Trash, as today (log `moved to the Trash: ...` or `warning: could not trash ...`).

### B4. A stage that a newer download replaces (`UpdateService.stage` in `src/main/updates/service.ts`)

Mac only. For each `VERSION_DIR` folder, the new dependency `removeStage(path)` runs before `trash(path)`. It returns true when it deleted the folder;
false means "not proved ours", and the folder goes to the Trash as today. The rules are those of B3, in `removeOwnStage` in `verify.ts`:
directly inside `updatesDir`, name `X.Y.Z`, no link, the same allowed entries, and exactly one app, whose bundle id and team are ours. It never throws.
`previous` does not match `VERSION_DIR`, so `stage()` never touches it.

### B5. `scripts/deploy.sh` (P3)

`trash_release` keeps its guards (name, link, running copy). Then: when the folder holds only `mac-arm64` or `mac`, that folder holds only `Dozer.app`
(`.DS_Store` allowed in both), and the bundle id is `be.waldo.dozer` and the team is `$TEAM_ID`: `rm -rf -- "$folder"`, print `deleted: $folder`; with `--dry-run`
print `would delete: $folder`. Otherwise Finder, as today. `trash_install` is unchanged: the previous install goes to the Trash. A script run from Terminal
may need the macOS permission to change apps for a rename in `/Applications`, and Finder does not. The header comment of the script says both.

### B6. Texts in `CLAUDE.md`

The rule "No hard deletes" gets a fourth named exception: the updater's own app bundles on the Mac (the stage `updates/<X>/`, the kept version
`updates/previous/`) and the `release-*` stages of `deploy.sh`, only after the bundle id and the signing team prove they are ours; never anything in the Trash.

## Interfaces

```ts
// src/main/updates/verify.ts
/** Deletes `<updatesDir>/<X.Y.Z>` when it is provably a stage of ours; false (nothing changed) otherwise. Never throws. */
export async function removeOwnStage(updatesDir: string, path: string, team: string): Promise<boolean>

// src/main/updates/service.ts, UpdateDeps
/** Slice 252: Mac only; without it, or when it returns false, the stage goes to the Trash. */
removeStage?(path: string): Promise<boolean>
```

`instance.ts` passes `removeStage` only on `darwin`, with `seams.team ?? UPDATE_TEAM`. No IPC change and no renderer change.

## Decisions

- **P1 (decision 2747) Where the previous version stays** (amends 2184 and 415): `~/.dozer/updates/previous/<App>.app.previous`. waldo, 2026-12-28.
- **P2 (decision 2748) Hard delete of our own bundles** (amends "Trash, never a delete", extends 87, 420 and 1642): only inside `~/.dozer/updates/` and `builds/release-*`, only when
  bundle id and team prove it; every doubt falls back to the Trash. waldo, 2026-12-28.
- **P3 (decision 2749) `deploy.sh`** (amends 87 and 2746): `release-*` stages are deleted, the previous install stays on the Trash route. waldo, 2026-12-28.
- **P4 (decision 2750) Bundles already in a Trash**: the user removes them by hand, with a tip in the guide. waldo, 2026-12-28.
- **P5 (decision 2751) Windows**: a slice of its own after 199. waldo, 2026-12-28.

## Tests (Red first)

The scratch bundles are ad-hoc signed, so their team line is `TeamIdentifier=not set`, as in the tests of 193 (`DOZER_UPDATE_TEAM`, `DEPLOY_TEAM_ID`).

`tests/updatesHelperCleanup.test.ts` (setup as in `updatesHelperSwap.test.ts`; `writeFakeRm(bin, suffix)` in `updatesHelpers.ts` fails for a path that ends in `suffix`
and runs `/bin/rm` otherwise):

1. A self-update: `updates/previous/` holds one entry, version 0.0.1; `updates/0.9.9` is gone; the fake Trash is empty.
2. Two updates in a row of `Dozer.app` (1.0.0 to 1.0.1 to 1.0.2, bundles from `writeFakeBundle`; the helper names every version below 1.0.0 `Claunes Agents`, `helper.ts:52`, so a run
   that crosses 1.0.0 is the bridge): `previous` holds one entry, `Dozer.app.previous`, version 1.0.1; `updates/1.0.1` and `updates/1.0.2` are gone; the Trash is empty.
3. `previous` holds one more file `notes.txt`: the folder goes to the Trash with the file in it, and the new previous version is kept.
4. The kept bundle has bundle id `com.other.app`: the folder goes to the Trash, nothing is deleted.
5. `previous` is a symbolic link to a folder with a file: the link and the file are unchanged, the old bundle goes to the Trash, outcome `installed`.
6. The stage holds an extra file: the stage goes to the Trash.
7. A fake `rm` that fails for `updates/previous`: outcome `installed`, exit 0, `previous` or the old bundle is in the Trash, and no bundle is lost.
8. A fake `mv` that fails for `.app.previous`: outcome `installed`, the old bundle is in the Trash.
9. The put in place fails (fake `mv` for `.app.new`): rolled back as in 193 test 6, and an existing `updates/previous` is unchanged.
10. A replaced bundle signed by another team (a fake `codesign` that answers so for `-dv *.previous`): it goes to the Trash and `previous` is not made.

`tests/updatesStageCleanup.test.ts`: `removeOwnStage` deletes a good stage; it returns false and changes nothing for a link, a name that is not `X.Y.Z`, a path outside
`updatesDir`, a path with `..`, an extra entry, another bundle id and another team; `UpdateService.stage` calls `trash` only when `removeStage` gives false.

`tests/deployScript.test.ts`: a new case with a real fake bundle in `release-1.0.0` is deleted and `osascript` is not called; the empty folders of 4b still go to Finder; dry run prints
`would delete`.

Changed on purpose: `updatesHelper.test.ts` and `updatesHelperSwap.test.ts` where they expect `.previous` or `0.9.9` in the Trash after a success (tests 1 and 12 of the
swap file). The expectations on failed updates do not change.

**Mutation:** make `ours` always return 0. Tests 4 and 10 must fail.

## Smoke

`scripts/smoke.sh` on a test copy with a scratch `DOZER_HOME`: the app starts, `updates/previous` in the scratch home is left alone. The swap is covered by the tests, which
run the real script on scratch folders. Never `/Applications`, never the real `~/.dozer`, never a real Trash.

### Manual steps for waldo

- **M1**, after the second release with this slice, on this MacBook: update with Restart now; then `ls ~/.dozer/updates/previous` shows one `Dozer.app.previous`, and the last lines of
  `~/.dozer/logs/update-helper.log` say `kept the previous version` and `deleted`, with no `moved to the Trash`. This also proves that macOS lets the helper delete a
  version that has run before, which no scratch test can show. If it does not, B2 step 5 falls back to the Trash.

## User guide and changelog

`docs/user/updates.md`:

- Under "How to use it", after "An update is copied beside...": `On a Mac, Dozer keeps the version it replaced, one only, in ~/.dozer/updates/previous (about 1.2 GB). The next update replaces it.`
- A tip "Go back to the previous version (Mac)": untick **Check for updates automatically**, quit Dozer, in Finder choose Go > Go to Folder `~/.dozer/updates/previous`, move
  the current Dozer out of `/Applications`, move `Dozer.app.previous` there and rename it to `Dozer.app`. `Your data stays as the newer version left it, so go back only when the new version does not work for you.`
- A tip "Free the space of old versions (Mac)": `Older versions of Dozer left two copies of the app in the Trash at each update. Open the Trash, search for Dozer and Claunes Agents, also look for folders named after a version such as 1.3.2, select them and choose Delete Immediately. Dozer cannot do this for you: macOS does not let it look in the Trash.`

`CHANGELOG.md`, under `## Unreleased`: `- On a Mac, an update no longer leaves old copies of Dozer in the Trash: Dozer keeps only the previous version, in its own folder. Copies already in the Trash stay until you delete them; see Updates in the guide.`

## Files

Owned: `tests/updatesHelperCleanup.test.ts`, `tests/updatesStageCleanup.test.ts`. Edited: see the frontmatter. Shared: `CLAUDE.md` (B6), `DECISIONS.md`, `STATUS.md`, `docs/slices/README.md`.

## Done when

The README rules, the `STATUS.md` row, the review by `dozer-reviewer`, then land. M1 follows after a release and does not block landing.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the tests it breaks.
- [x] Every choice is a `P<n>` with waldo's answer.
- [x] Nothing needs behaviour that is not recorded, except M1, which has a fallback.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
