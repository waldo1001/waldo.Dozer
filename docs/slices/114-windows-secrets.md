---
slice: 114
title: Windows secrets: private home and the Open guard
parts: 114a, 114b
owns.114a: src/main/platform/privateHome.ts, tests/privateHome.test.ts, tests/privateHomeStart.test.ts
edits.114a: src/main/index.ts, docs/SDK-FACTS.md, docs/WINDOWS-ROADMAP.md, docs/slices/STATUS.md, README.md
owns.114b: tests/filesOpenWindows.test.ts
edits.114b: src/main/files/boundary.ts, docs/slices/STATUS.md
---

# Slice 114: Windows secrets: private home and the Open guard

`queued`, released by Gunter for waldo 2026-11-26. Depends on: nothing (P9). Decisions: 8, 40 (home guard, exit 78), 63, 80, 84, 113, 135, 1292 and 1298-1314 stand; 1317-1327 (P1-P11 below, in order) add to them
(P7 extends 135's list). Owns: see the frontmatter. Parts 114a and 114b share no file and may run in parallel (P5). Second slice of the Windows port
(`docs/WINDOWS-ROADMAP.md`, row b).

## Goal

On Windows, every file Claunes keeps secrets in (run files of decision 80, account MCP files, terminal init files, handover copies, Copilot pictures,
the built-in browser's cookies) is readable only by the user, SYSTEM and Administrators, because Claunes makes its two data folders private at every
start and refuses to start when it cannot (114a). And a click on a path that would run a program on Windows (`.exe`, `.bat`, `.lnk`, ...) gives Reveal
only, as decision 135 already does for the Mac (114b).

Out of scope, by name: the Mac's per-file modes (unchanged, P1); the POSIX mode tests on `tests/windows-known-failures.txt` (stay there, P4); the
archive export to a folder the user picks (P11); resetting rights of existing files inside the home (P2); the updater's helper script (roadmap row e);
Codex and Copilot on Windows (row f); an app launch on Windows before 113 has landed.

## Verified against the code (2026-11-26, main at 40dc2ae)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Node ignores POSIX modes on Windows: `statSync(...).mode & 0o777` is `666` for `electron.exe`, `package.json` and `scripts/smoke.sh` | `node -e "...statSync(f).mode..."` on Gunter's PC, 2026-11-26 | The `0600`/`0700`/`0755` calls protect nothing on Windows, and the execute-bit check of `isOpenable` never fires there. |
| Secret writes with a mode, all under `CLAUNES_HOME`: run files `setups/runFiles.ts:72-82`; account MCP file `mcp/accountServers.ts:131-136`; terminal init `terminal/shellInit.ts:205-213` (dir `terminal/instance.ts:25`, `<home>/terminal/init`); handover copy `handover/copy.ts:112`; Copilot pictures `sessions/copilot/pictures.ts:49-63`; folders `codex/connection.ts:42`, `copilot/connection.ts:38-39`, `copilot/env.ts:124-143`, `plugins/accountPlugins.ts:175-176`, `sessions/chat.ts:35`, `spaces/deleteSpace.ts:103-176` (root `spaces/instance.ts:60`, `<home>/trash-staging`), `updates/helper.ts:118-119` (`updates/instance.ts:54`, `<home>/updates`) | `grep -rnE "0o[0-7]{3}\|chmod\|mode:" src/main` | One private root covers all of them (P1); none of these files change. |
| The one mode write outside `CLAUNES_HOME` is the archive export to a user-chosen path | `src/main/archive/export.ts:149` | Left as is (P11). |
| Default ACL of the user profile and of `%TEMP%`: SYSTEM, Administrators, the user, Full control, inherited | `icacls %USERPROFILE%`, `icacls %TEMP%` | The default `~/.claunes` and `%APPDATA%\Claunes Agents` are private already; the rule matters for folders elsewhere. |
| Default ACL of `C:\`: `Authenticated Users:(OI)(CI)(IO)(M)`, `BUILTIN\Users:(OI)(CI)(RX)` | `icacls C:\` | A home such as `C:\claunes` would let every signed-in user read and change the secrets. |
| `icacls <dir> /inheritance:r /grant:r *<userSid>:(OI)(CI)F *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F` exits 0, leaves exactly those three entries on the folder, and a file created later in a new subfolder shows the three as `(I)(F)` (inherited) | scratch folder `scratchpad/acl-probe` on Gunter's PC, 2026-11-26 | The private root of B1 works and is inherited. |
| One such icacls call takes about 135 ms | `Measure-Command` on the same folder | Two calls per start (P3) cost about 0.3 s, Windows only. |
| icacls exits 2 on a missing folder and prints a localised message ("Het systeem kan het opgegeven bestand niet vinden.") | `icacls C:\does-not-exist-claunes /inheritance:r` | Only exit codes are trusted; the message is shown as is, never parsed. Built-in accounts are given by SID (`*S-1-5-18`, `*S-1-5-32-544`), because their names are localised. |
| `C:\Windows\System32\whoami.exe /user /fo csv /nh` prints `"gpd2k24\gunte","S-1-5-21-974179395-898604416-2457555283-1001"` | on Gunter's PC | The user's SID is the second CSV field. |
| In Git Bash `whoami` on the PATH is Git's own (`C:\Program Files\Git\usr\bin\whoami.exe`), which has no `/user` | `where whoami` | Both tools are called by absolute path `%SystemRoot%\System32\<tool>.exe`, never through the PATH. |
| `dialog.showErrorBox` may be called before `ready` | `node_modules/electron/electron.d.ts:8224-8229` | The refusal dialog of B3 works before the window exists. |
| The home guard of slice 40 runs first, then the single-instance lock, then `main()`; a refusal writes a line to stderr and `app.exit(78)` | `src/main/index.ts:44-46,91,256-262` | The private-folder step goes in the `primary` branch before `main()` (B3); `main()` opens the database and writes run files (`index.ts:104-111`). |
| `tests/homeGuard.test.ts` T11 reads `index.ts` as text and checks the guard comes before the lock and the `refusal !== null` branch | `tests/homeGuard.test.ts:124-131` | B3 must not move or reword that branch. |
| Decision 135's list and check | `src/main/files/boundary.ts:92-102` | B5 adds types and the name trim; the reasons keep their wording. |
| `isOpenable` is used by `files.open` and the file list | `src/main/files/service.ts:259,339-349` | No caller changes. |
| The existing tests of `isOpenable` | `tests/filesOpen.test.ts:42-56` | 114b adds a new test file and leaves this one alone. |

## Behaviour

### 114a: private home on Windows

**B1. `ensurePrivateFolder(folder, deps)`** (`src/main/platform/privateHome.ts`). Windows only; on any other platform it returns `null` at once and runs nothing.
1. `mkdirSync(folder, { recursive: true })`. A throw returns `could not create the folder (<error code, else 'error'>)`, for example
   `could not create the folder (EPERM)`, and nothing else runs.
2. The user's SID: run `<SystemRoot>\System32\whoami.exe` with `['/user', '/fo', 'csv', '/nh']` (`SystemRoot` from the environment, default `C:\Windows`), no
   shell, 10 s timeout. The SID is the second quoted CSV field and must match `^S-1-5-21(-\d+)+$`. Anything else returns
   `could not read your Windows account (whoami: <exit code or 'timeout'>)`.
3. Run `<SystemRoot>\System32\icacls.exe` with `[folder, '/inheritance:r', '/grant:r', '*<sid>:(OI)(CI)F', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', '/Q']`,
   no shell, 10 s timeout. Exit 0 returns `null`. Otherwise it returns `icacls <exit code or 'timeout'>: <stderr, else stdout, trimmed, at most 300 characters>`.
Only the folder itself is set; nothing inside it is reset (P2). The SID is computed once per process and cached in the module.

**B2. `ensurePrivateFolders(folders, deps)`** runs B1 for each folder in order and returns the first failure as `{ folder, reason }`, or `null`. The folders
are, in this order: `paths.home(process.env)` (CLAUNES_HOME) and `app.getPath('userData')` (P3). A folder that is equal to or inside the one before it is
skipped (a test copy's `--user-data-dir` under its scratch home).

**B3. At start** (`src/main/index.ts`). The branch `} else if (primary) { main() }` becomes: call `ensurePrivateFolders`; on `null` run `main()`; on a
failure log `('error', 'app', 'a data folder is not private', { folder, reason })`, call
`dialog.showErrorBox('Claunes Agents could not start', 'Claunes Agents could not make <folder> private: <reason>. Nothing was started.')`, write the same
text as one line to stderr, and `app.exit(78)` (P6). The home-guard branch above it stays byte for byte. On macOS and Linux nothing changes.

**B4. Docs.** `docs/SDK-FACTS.md` gets a section "Windows folder rights (slice 114)" with the table rows above on icacls, whoami and modes. `docs/WINDOWS-ROADMAP.md`
row b gets "slice 114". `README.md`: one line that on Windows the Claunes folder and the app data folder are private to the user at every start.

### 114b: the Open guard on Windows

**B5. `isOpenable(stat, name)`** (`src/main/files/boundary.ts`), on every platform (P7, P10):
1. The name used for the extension has trailing dots and spaces removed first (`name.replace(/[. ]+$/, '')`); `setup.exe.` and `setup.exe ` give `.exe`.
2. `LAUNCHABLE_EXTENSIONS` gets, beside its 21 entries:
   `.exe .com .bat .cmd .ps1 .psm1 .vbs .vbe .js .jse .wsf .wsh .msi .msp .msc .scr .pif .cpl .lnk .hta .reg .inf .appref-ms .application .appx .msix .appinstaller .settingcontent-ms .library-ms .diagcab .chm .scf .gadget .iso .img .vhd .vhdx`
   (37 entries; 58 in all). The comment above it names decision 135 and slice 114.
3. The execute-bit check and both reason texts stay as they are: `This file is executable, so opening it would run it. Use Reveal.` and
   ``A ${ext} file runs when opened. Use Reveal.`` (with the trimmed extension, lower case).

## Interfaces

```ts
// src/main/platform/privateHome.ts
export interface PrivateHomeDeps {
  platform: NodeJS.Platform
  env: NodeJS.ProcessEnv
  mkdir(path: string): void
  run(file: string, args: string[], timeoutMs: number): { status: number | null; stdout: string; stderr: string; timedOut: boolean }
}
export const PRIVATE_ACL_TIMEOUT_MS = 10_000
export function windowsTool(env: NodeJS.ProcessEnv, name: 'whoami' | 'icacls'): string // `${SystemRoot ?? 'C:\\Windows'}\\System32\\${name}.exe`
export function parseUserSid(csv: string): string | null
export function ensurePrivateFolder(folder: string, deps: PrivateHomeDeps): string | null // null = private (or not Windows); else the reason
export function ensurePrivateFolders(folders: string[], deps: PrivateHomeDeps): { folder: string; reason: string } | null
export function defaultPrivateHomeDeps(): PrivateHomeDeps // node:fs mkdirSync recursive, node:child_process spawnSync without a shell
```

```ts
// src/main/files/boundary.ts (signature unchanged)
export function isOpenable(stat: { mode: number }, name: string): { openable: boolean; reason: string | null }
```

## Decisions

Followed: 8, 40 (exit 78), 63, 80, 84, 113, 135, 1292, 1298-1314. Answers by Gunter for waldo (decision 1298), 2026-11-26:

- **P1** How: a private root. At every start on Windows, icacls makes CLAUNES_HOME private (no inherited rights; the user, SYSTEM and Administrators, inherited
  by everything inside). The call sites that write with a mode stay unchanged; the Mac is unchanged.
- **P2** Only the root, at every start; nothing inside is reset.
- **P3** Electron's userData folder gets the same rule (it holds the browser's cookies).
- **P4** The POSIX mode tests stay Mac-only on `tests/windows-known-failures.txt`; 114 adds only its own tests.
- **P5** Two parts, 114a and 114b, which may run in parallel.
- **P6** When a folder cannot be made private, Claunes refuses to start: a dialog, then exit 78.
- **P7** The Open guard keeps decision 135's blocklist and adds the fixed Windows list of B5 on every platform.
- **P8** The private ACL holds the user, SYSTEM and Administrators.
- **P9** No dependency on slice 113.
- **P10** `isOpenable` strips trailing dots and spaces before it takes the extension, on every platform.
- **P11** The archive export keeps the rights of the folder the user picks.

## Tests (Red first)

114a, `tests/privateHome.test.ts` (fake `run`, fake `mkdir`, no real process; runs on the Mac):
- `ensurePrivateFolder('/x', deps{platform:'darwin'})` → `null`, and neither `mkdir` nor `run` was called.
- `windowsTool({ SystemRoot: 'D:\\Win' }, 'icacls')` → `'D:\\Win\\System32\\icacls.exe'`; `windowsTool({}, 'whoami')` → `'C:\\Windows\\System32\\whoami.exe'`.
- `parseUserSid('"pc\\me","S-1-5-21-1-2-3-1001"\r\n')` → `'S-1-5-21-1-2-3-1001'`; `parseUserSid('"pc\\me","S-1-5-18"')` → `null`; `parseUserSid('garbage')` → `null`.
- win32, whoami prints a good SID, icacls status 0 → `null`; `mkdir` got the folder; icacls was called with exactly `[folder,'/inheritance:r','/grant:r','*S-1-5-21-1-2-3-1001:(OI)(CI)F','*S-1-5-18:(OI)(CI)F','*S-1-5-32-544:(OI)(CI)F','/Q']` and timeout `10000`; both tools by absolute path.
- win32, fake `mkdir` throws an error with `code: 'EPERM'` → `'could not create the folder (EPERM)'`, and `run` was not called.
- win32, whoami status 1 → `'could not read your Windows account (whoami: 1)'`, icacls not called.
- win32, whoami `timedOut: true` → `'could not read your Windows account (whoami: timeout)'`.
- win32, icacls status 5, stderr `'Toegang geweigerd.\r\n'` → `'icacls 5: Toegang geweigerd.'`.
- win32, icacls status 2, stderr empty, stdout 400 × `'a'` → the reason ends with exactly 300 `a`.
- `ensurePrivateFolders(['C:\\h', 'C:\\u'], ok)` → `null`, icacls ran twice in that order.
- `ensurePrivateFolders(['C:\\h', 'C:\\h\\electron-user-data'], ok)` → icacls ran once (the second folder is inside the first).
- `ensurePrivateFolders(['C:\\h', 'C:\\u'], icacls fails on the second)` → `{ folder: 'C:\\u', reason: 'icacls 5: ...' }`.
- two folders on win32 → `whoami` ran once (the SID is cached; reset the cache between tests with an exported test hook `resetPrivateHomeCacheForTests()`).

114a, `tests/privateHomeStart.test.ts` (reads `src/main/index.ts` as text, like `tests/homeGuard.test.ts` T11):
- the `primary` branch calls `ensurePrivateFolders` before `main()`, and `main()` is only reached on `null`.
- the failure path contains `'Claunes Agents could not start'`, `'could not make '`, `'. Nothing was started.'`, `dialog.showErrorBox(` and `app.exit(78)`.
- the folder list is `paths.home(process.env)` then `app.getPath('userData')`.

114b, `tests/filesOpenWindows.test.ts`:
- `it.each` over the 37 Windows extensions of B5: `isOpenable({ mode: 0o100644 }, 'x' + ext).openable` is `false`, also upper case, and the reason is ``A ${ext} file runs when opened. Use Reveal.``.
- `isOpenable({ mode: 0o100666 }, 'setup.exe.')` and `'setup.exe  '` → `{ openable: false, reason: 'A .exe file runs when opened. Use Reveal.' }`.
- `isOpenable({ mode: 0o100666 }, 'notes.txt.')` → `{ openable: true, reason: null }` (Windows-style mode `666`, no execute bit).
- `isOpenable({ mode: 0o100666 }, 'readme.md')` and `'page.html'` → openable (the list is still a blocklist, decision 135).

**Mutations.** 114a M1: in `ensurePrivateFolder`, drop `'/inheritance:r'` from the icacls arguments; the "exactly …" test must fail. 114b M2: remove `.lnk`
from the list; the `it.each` case for `.lnk` must fail.

## Smoke

114a on the Mac: `scripts/smoke.sh` as in every slice (scratch `CLAUNES_HOME`, `--user-data-dir` in scratch, `CLAUNES_TEST_COPY=1`, fake SDK): the test copy
starts (the step is a no-op on darwin). 114b on the Mac: the same smoke, then in the test copy's chat fixture a path `x.lnk` in a scratch project offers Reveal
only (DevTools protocol on the smoke port, as slice 17 did for `.sh`).

## Manual steps for Gunter

- **M1** (after 113 and 114a have landed, not blocking): on Windows, start a test copy with `CLAUNES_HOME=C:\claunes-test-114` (outside the profile),
  `CLAUNES_TEST_COPY=1`, `CLAUNES_FAKE_SDK=1` and `--user-data-dir=C:\claunes-test-114\electron-user-data`; it starts, and `icacls C:\claunes-test-114` lists
  exactly Administrators, SYSTEM and you, without `(I)`. Then start a test copy the same way with `CLAUNES_HOME=C:\Windows\System32\claunes-x` (a
  folder a normal user cannot create): the dialog of B3 shows `could not create the folder (EPERM)` (or the code Windows gives) and the process ends with
  exit 78. Remove `C:\claunes-test-114` afterwards.

## Files

114a owns `src/main/platform/privateHome.ts`, `tests/privateHome.test.ts`, `tests/privateHomeStart.test.ts`; one-concern edits: `src/main/index.ts` (the
`primary` branch and one import of `dialog`/`ensurePrivateFolders`), `docs/SDK-FACTS.md` (append), `docs/WINDOWS-ROADMAP.md` (row b), `README.md` (one line),
`docs/slices/STATUS.md` (row 114a).
114b owns `tests/filesOpenWindows.test.ts`; one-concern edits: `src/main/files/boundary.ts` (`LAUNCHABLE_EXTENSIONS`, the trim in `isOpenable`),
`docs/slices/STATUS.md` (row 114b).

## Done when

Each part: its tests green on the Mac, its mutation fails its named test, the Mac smoke passes, its `STATUS.md` row is `review (branch <name>)`,
`claunes-reviewer` returned LAND, then the coder lands and sets the row to `done`. Slice 114 is done when both rows are `done`; M1 follows when 113 is in.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions. (Answered by Gunter for waldo, decision 1298.)
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (icacls,
  whoami and modes were probed on Windows for this spec and are recorded by B4; `showErrorBox` before ready is in `electron.d.ts`.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
