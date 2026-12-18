---
slice: 194
title: Update helper review fixes
depends: 193
notWith: 190
owns.194: tests/updatesHelperFixes.test.ts
edits.194: src/main/updates/helper.ts, src/main/updates/helperWindows.ts, tests/updatesHelpers.ts, tests/updatesWindowsHelper.test.ts, tests/updatesWindowsHelper.real.test.ts
---

# Slice 194: Update helper review fixes

`queued`, released by waldo 2026-12-18 (P1 = decision 2192). Depends on: 193 (done). Never beside 190; it lands before 190c so it is in
Dozer 1.0.0. Decisions: 2184-2191 (slice 193), P1 below. Owns: see the frontmatter. One part.

## Goal

Two small holes the review of slice 193 found ([PR #127](https://github.com/waldo1001/waldo.Claunes.Agents/pull/127)), closed: the Mac roll
back never moves the old bundle into a folder that is already at the target's place, and the Windows reopen never hands Explorer an exe that is
not there. Out of scope: any other change to either helper.

## Verified against the code (2026-12-18, 6a35bb5)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| After a failed put in place, the roll back runs `mv -- "$PREV" "$TARGET"` whenever `$PREV` exists, without testing that `$TARGET` is gone; `mv` onto an existing folder moves into it | `src/main/updates/helper.ts:154-164` | B1 adds the test |
| A failed roll back logs `rollback failed: the old version is in $PREV, rename it back to $TARGET`, writes `failed rollback`, exits 5 without reopen | `helper.ts:159-163` | B1 reuses that branch |
| `Reopen` starts Explorer on `<target>\<app>.exe` without checking it exists | `src/main/updates/helperWindows.ts:85` | B2 adds the check |
| `Refuse` calls `Reopen` also when the target folder is missing or a reparse point | `helperWindows.ts:87`, step 0 guards | B2 covers it, since the check is inside `Reopen` |
| The Mac `reopen_old` already logs `nothing to reopen: $CURRENT` for a missing or linked bundle | `helper.ts` (`reopen_old`, slice 193 B3) | B2 uses the same words |
| `writeFakeMv(bin, suffixes, mode)` has modes `fail` and `noop` | `tests/updatesHelpers.ts:60-71` | B3 adds a mode `partial` |
| The real Windows tests run only on Windows, in temp folders, in test mode | `tests/updatesWindowsHelper.real.test.ts:120` | Test 4 goes there |

## Behaviour

### B1. Mac roll back only onto an empty place (`HELPER_SCRIPT` in `src/main/updates/helper.ts`)

In the put-in-place failure branch, the roll back runs only when `-e "$PREV"` **and** `! -e "$TARGET"`. When `$PREV` exists and `$TARGET`
exists too, nothing is moved: log `rollback failed: the old version is in $PREV, rename it back to $TARGET`, `result failed rollback`, exit 5,
no reopen, and `$NEW` is left where it is (the user sees every piece). When `$PREV` does not exist, the branch is unchanged (trash `$NEW` if
there, `failed rename`, `reopen_old`).

### B2. Windows reopen only an exe that exists (`windowsHelperScript` in `src/main/updates/helperWindows.ts`)

`Reopen` becomes, with `<exe>` the `exeName` it uses today:

```
function Reopen { if ($reopenArg -eq '1') { $exePath = Join-Path $target '<exe>'; if (-not (Test-Path -LiteralPath $exePath -PathType Leaf)) { Say ('nothing to reopen: ' + $exePath); return }; Say ('opening ' + $target); Start-Process -FilePath (Join-Path $env:SystemRoot 'explorer.exe') -ArgumentList ('"' + $exePath + '"') } }
```

Every caller (the elevate failures, the failures of slice 193 B4.1, `Refuse`, step 8) keeps calling `Reopen` as today.

### B3. Test helper (`tests/updatesHelpers.ts`)

`writeFakeMv` gets a third mode `'partial'`: for a matching source it creates the destination folder (`mkdir -p "$2"`, the argument after the
source) and exits 1, so it looks like a rename that failed halfway.

## Interfaces

```ts
export function writeFakeMv(bin: string, failWhenSourceEndsWith: string | string[], mode: 'fail' | 'noop' | 'partial' = 'fail'): string
```

No contract, IPC or text change for the user.

## Decisions

Follows 2184-2191 (slice 193). **P1** = decision 2192: waldo chose on 2026-12-18 to fix both low findings of the 193 review now, before 190c,
so both are in Dozer 1.0.0. The Windows message words mirror the Mac `reopen_old` (`nothing to reopen: <path>`).

## Tests (Red first)

New file `tests/updatesHelperFixes.test.ts` (macOS only, `describe.skipIf(process.platform === 'win32')`, the setup of `tests/updatesHelperSwap.test.ts`):

1. Self-update with `writeFakeMv(bin, '.app.new', 'partial')` and reopen 1: exit 5, outcome `failed`, step `rollback`;
   `Claunes Agents.app.previous` still exists beside the target with version 0.0.1; no `Claunes Agents.app.previous` inside the target folder;
   the log holds `rename it back to` and not `would open`.
2. Self-update with `writeFakeMv(bin, '.app.new', 'fail')` (the target is gone): still rolled back exactly as slice 193 test 6 (target 0.0.1,
   `rolled back:`, step `rename`, `would open`), so B1 does not break the normal roll back.

`tests/updatesWindowsHelper.test.ts` (script text, every platform):

3. The text of `function Reopen {` holds `Test-Path -LiteralPath $exePath -PathType Leaf` and `'nothing to reopen: '` before `Start-Process`,
   and the `-ArgumentList` uses `$exePath`.

`tests/updatesWindowsHelper.real.test.ts` (Windows only, temp folders, test mode):

4. A target folder holding only an allowed entry but no `Claunes Agents.exe`, a stage whose exe has the wrong version, reopen 1: exit 1,
   outcome `unverified`, the log holds `nothing to reopen:` and not `opening `.

**Mutation:** in B1, drop the `! -e "$TARGET"` condition from the roll back. Test 1 must fail: `.previous` is moved into the target folder and
the step is not `rollback`.

## Smoke

No new smoke: both helpers run only in the tests above on scratch folders. Run `scripts/smoke.sh` as usual (scratch `CLAUNES_HOME`, scratch
`--user-data-dir`, `CLAUNES_TEST_COPY=1`, fake SDK) to show the app still starts.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: `tests/updatesHelperFixes.test.ts`. Edited (slice 193, done): `src/main/updates/helper.ts` (B1), `src/main/updates/helperWindows.ts`
(B2), `tests/updatesHelpers.ts` (B3), `tests/updatesWindowsHelper.test.ts` (test 3), `tests/updatesWindowsHelper.real.test.ts` (test 4).
Shared: `docs/slices/STATUS.md` (row 194).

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
