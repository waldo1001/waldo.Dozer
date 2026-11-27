---
slice: 115
title: Windows Open guard
parts: 115
owns.115: tests/filesOpenWindows.test.ts
edits.115: src/main/files/boundary.ts, docs/slices/STATUS.md
---

# Slice 115: Windows Open guard

`queued`, released by Gunter for waldo 2026-11-26. Depends on: nothing. Decisions: 135 stands; 1323 and 1326 (slice 114, P7 and P10) extend it, and 1321
(slice 114, P5) is why this is its own slice: the Open guard was part 114b, and the queue runs the parts of one slice in order, so it became slice 115 to
run beside 114a as decided. Owns: see the frontmatter. One part. Third slice of the Windows port (`docs/WINDOWS-ROADMAP.md`, row b).

## Goal

A click on a path that would run a program on Windows (`.exe`, `.bat`, `.lnk`, `.ps1`, ...) gives Reveal only, as decision 135 already does for the Mac, also
when Windows would drop a trailing dot or space from the name. Out of scope, by name: an allowlist, `PATHEXT`, the private home (slice 114), the file
list's other columns.

## Verified against the code (2026-11-26, main at dee5091)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Node reports mode `666` on Windows for every file, `electron.exe` included | `node -e "...statSync(f).mode & 0o777..."` on Gunter's PC, 2026-11-26 | The execute-bit check of `isOpenable` never fires on Windows; only the type list protects there. |
| Decision 135's list (21 types) and the check | `src/main/files/boundary.ts:121-130` | B1 adds types and the name trim; the reasons keep their wording. |
| The extension is `name.slice(lastIndexOf('.')).toLowerCase()` | `src/main/files/boundary.ts:126-127` | `setup.exe.` gives `.` and `setup.exe ` gives `.exe `, and both open today. |
| `isOpenable` is used by `files.open` (before `shell.openPath`) and the file list | `src/main/files/service.ts:259,339-349` | No caller changes. |
| The existing tests of `isOpenable` | `tests/filesOpen.test.ts:42-56` | This slice adds a new test file and leaves that one alone. |

## Behaviour

**B1. `isOpenable(stat, name)`** (`src/main/files/boundary.ts`), on every platform (decisions 1323, 1326):
1. The name used for the extension has trailing dots and spaces removed first (`name.replace(/[. ]+$/, '')`); `setup.exe.` and `setup.exe ` give `.exe`.
2. `LAUNCHABLE_EXTENSIONS` gets, beside its 21 entries:
   `.exe .com .bat .cmd .ps1 .psm1 .vbs .vbe .js .jse .wsf .wsh .msi .msp .msc .scr .pif .cpl .lnk .hta .reg .inf .appref-ms .application .appx .msix .appinstaller .settingcontent-ms .library-ms .diagcab .chm .scf .gadget .iso .img .vhd .vhdx`
   (37 entries; 58 in all). The comment above it names decision 135 and slice 115.
3. The execute-bit check and both reason texts stay as they are: `This file is executable, so opening it would run it. Use Reveal.` and
   ``A ${ext} file runs when opened. Use Reveal.`` (with the trimmed extension, lower case).

On the Mac this also gives Reveal only for these types, `.js` among them (decision 1323: one list on every platform, as `.py` and `.rb` already are).

## Interfaces

```ts
// src/main/files/boundary.ts (signature unchanged)
export function isOpenable(stat: { mode: number }, name: string): { openable: boolean; reason: string | null }
```

## Decisions

Followed: 135, 1321 (two parallel pieces), 1323 (the list, every platform), 1326 (trim trailing dots and spaces). No new choices.

## Tests (Red first)

`tests/filesOpenWindows.test.ts`:
- `it.each` over the 37 Windows extensions of B1: `isOpenable({ mode: 0o100644 }, 'x' + ext).openable` is `false`, also upper case, and the reason is ``A ${ext} file runs when opened. Use Reveal.``.
- `isOpenable({ mode: 0o100666 }, 'setup.exe.')` and `'setup.exe  '` → `{ openable: false, reason: 'A .exe file runs when opened. Use Reveal.' }`.
- `isOpenable({ mode: 0o100666 }, 'notes.txt.')` → `{ openable: true, reason: null }` (Windows-style mode `666`, no execute bit).
- `isOpenable({ mode: 0o100666 }, 'readme.md')` and `'page.html'` → openable (the list is still a blocklist, decision 135).

**Mutation M1:** remove `.lnk` from the list; the `it.each` case for `.lnk` must fail.

## Smoke

On the Mac: `scripts/smoke.sh` as in every slice (scratch `CLAUNES_HOME`, `--user-data-dir` in scratch, `CLAUNES_TEST_COPY=1`, fake SDK); in the test copy's
chat fixture a path `x.lnk` in a scratch project offers Reveal only (DevTools protocol on the smoke port, as slice 17 did for `.sh`).

## Files

Owns `tests/filesOpenWindows.test.ts`; one-concern edits: `src/main/files/boundary.ts` (`LAUNCHABLE_EXTENSIONS`, the trim in `isOpenable`),
`docs/slices/STATUS.md` (row 115).

## Done when

Tests green on the Mac, the mutation fails its named test, the Mac smoke passes, `STATUS.md` row 115 is `review (branch <name>)`, `claunes-reviewer`
returned LAND, then the coder lands and sets the row to `done`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.

> Note (slice 113 review round 1, decision 1381): slice 113 already made `boundary.ts` Windows-aware (`slashed`, `isInside`, `selfAndAncestors` and `BoundaryContext.platform`, tested in `tests/windowsGuards.test.ts`). This slice adds the blocked file types and keeps those rules; the line numbers above were refreshed after that edit.
