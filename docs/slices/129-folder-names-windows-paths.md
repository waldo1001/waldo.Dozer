---
slice: 129
title: Folder names for Windows paths
parts: 129
depends:
notWith:
owns.129: src/shared/folderName.ts, tests/sharedFolderName.test.ts, tests/diffTitle.test.ts
edits.129: src/main/spaces/buildSpaces.ts, src/renderer/src/spaces/model.ts, src/renderer/src/panel/files/FilesTab.tsx, src/renderer/src/diff/DiffApp.tsx, tests/spacesModel.test.ts, tests/spacesBuild.test.ts
---

# Slice 129: Folder names for Windows paths

`now`. Depends on: nothing open (spaces: decisions 77, 78, 102, 112; slice 117 Windows). Decisions: 1513-1518 (P1-P6). Owns:
`src/shared/folderName.ts` and its tests; one-concern edits listed under Files.

## Goal

On Windows the Spaces list shows the full path as a space's name (`c:\_Work\iFacto\AL\CodeReviewBrain`) where macOS shows
the folder name (`CodeReviewBrain`). Afterwards Windows shows only the folder name in the Spaces list, the Files tab header
and the Changes (diff) window title, and the grey hint under two spaces with the same name shows the parent folder, with the
home folder as `~`. macOS behaviour does not change.

Out of scope: the same folder stored once as `c:\…` and once as `C:\…` showing as two spaces (P3: its own slice, specced
next); filtering spaces on the full path (P4: the filter keeps matching the name only); any change to stored paths or the
database.

## Verified against the code (2026-12-01, d024fed)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A space's name is `folderName(path)`, which splits only on `/` | `src/main/spaces/buildSpaces.ts:22-25`, used at `:138` | A Windows path has no `/`, so the whole path becomes the name. Root cause. |
| The space header renders `space.name`; the full path is the header's `title` tooltip and the … menu's Copy path | `src/renderer/src/spaces/SpacesSection.tsx:59`, `:78`, `:98` | The full path stays reachable without new UI (P4). |
| The duplicate-name hint is `pathHint(path)`: cuts at the last `/`, shortens `/Users/<name>` to `~` | `src/renderer/src/spaces/model.ts:40-43`; tests `tests/spacesModel.test.ts:78-80` | On Windows it returns the path unchanged. Gets a Windows branch (P2). |
| The hint shows only for names in `duplicateNames(spaces)` (exact string match) | `src/renderer/src/spaces/model.ts:83`; `SpacesSection.tsx:237`, `:289` | Today Windows names are full paths, so they never collide; after this slice two `BASE` folders show a hint. |
| The Spaces filter matches `name` only | `src/renderer/src/spaces/model.ts` `filterSpaces` | After this slice, typing a parent folder (`DistriApps`) no longer finds a Windows space. Accepted (P4). |
| `compareSpaces` breaks ties on name, then path | `src/main/spaces/buildSpaces.ts:28-34` | Order among spaces with the same activity time may change on Windows. Accepted, no test change. |
| The Files tab header shows `projectPath.split('/').filter(Boolean).pop()` | `src/renderer/src/panel/files/FilesTab.tsx:383` | Same bug; fixed in scope (P1). |
| The Changes window title falls back to `path.slice(path.lastIndexOf('/') + 1)` when no space is known | `src/renderer/src/diff/DiffApp.tsx:23-26` (`titleOf`, not exported) | Same bug in the fallback; fixed in scope (P1). `titleOf` gets exported for its test. |
| `languageOf` in `DiffBody.tsx:9` uses `lastIndexOf('/')` on git's relative file paths | `src/renderer/src/diff/DiffBody.tsx:8-13` | Git always reports `/`; not a bug, not touched. |
| No test covers `FilesTab.tsx` or `DiffApp.tsx` | `Select-String tests\*.ts* -Pattern "FilesTab'|DiffApp'"` (no hits) | New `tests/diffTitle.test.ts`; FilesTab is covered through the shared helper plus a source check. |
| `src/shared` is add-only and imported by main and renderer | `CLAUDE.md` layout; e.g. `src/shared/chatPaths.ts` | The helper lives in a new file `src/shared/folderName.ts`. |
| Slice 128 (128a, 128b) is the only open work; its owns and edits are remote, overview and workspace files | `docs/slices/128-remote-inline.md` frontmatter | No file overlap; may run beside 128. |

## Behaviour

1. **Windows-shaped path** (`isWindowsPath` in `src/shared/folderName.ts`, P5): the path matches `^[A-Za-z]:[\\/]` (drive,
   either case, either separator) or starts with `\\` (UNC). Only then are `\` and `/` both separators. Any other path uses
   `/` only, exactly as today; a macOS folder named `a\b` still shows `a\b`.
2. **Folder name** (`folderName`): split on the separators of rule 1, drop empty segments, return the last one.
   - `C:\_Work\iFacto\AL\CodeReviewBrain` → `CodeReviewBrain`; `c:/work/x/` → `x`; `C:\work\x\` → `x`.
   - A drive root (`C:\`, `c:\`, `C:/`, `C:`) → the path unchanged, as stored (P6). No uppercasing.
   - `\\server\share\proj` → `proj`; `\\server\share` → `share`.
   - POSIX: `/a/b` → `b`; `/` → `/`; `''` → `''` (unchanged from today's function).
3. **Space name**: `buildSpaces.ts` deletes its private `folderName` and imports the shared one. Nothing else in that file changes.
4. **Duplicate hint** (`pathHint` in `src/renderer/src/spaces/model.ts`, P2): for a Windows-shaped path, drop trailing
   separators, cut at the last `\` or `/`; a result that is only a drive (`C:`) becomes drive + `\` (`C:\`). Then replace a
   leading `<drive>:\Users\<name>` (case-insensitive, either separator, followed by a separator or the end) with `~`.
   Separators are kept as stored.
   - `C:\_Work\iFacto\AL\DistriApps\BASE` → `C:\_Work\iFacto\AL\DistriApps`
   - `C:\Users\Gunte\Projects\x` → `~\Projects`; `c:\users\gunte\x` → `~`; `C:\x` → `C:\`
   - POSIX paths: unchanged (`tests/spacesModel.test.ts:78-80` keep passing).
5. **Files tab header** (`FilesTab.tsx:383`): `{folderName(projectPath)}`. The `title={projectPath}` stays.
6. **Changes window title** (`DiffApp.tsx`): `titleOf` is exported; its fallback becomes `folderName(path)`. The rest of the
   title text is unchanged.

## Interfaces

```ts
// src/shared/folderName.ts (new)
/** Slice 129 (P5): a drive path (C:\, c:/) or a UNC path (\\server). Only these split on backslashes too. */
export function isWindowsPath(path: string): boolean
/** Slice 129: the last segment of a folder path, as Finder shows it. A drive root or '/' comes back unchanged (P6). */
export function folderName(path: string): string
```

```ts
// src/renderer/src/diff/DiffApp.tsx: only `export` is added
export function titleOf(space: Space | undefined, path: string): string
```

`pathHint(path: string): string` keeps its signature.

## Decisions

Follows decisions 77, 78 (spaces), 102 (order), 112 (spaces are repos). Asked of waldo, 2026-12-01:

- **P1 Scope (decision 1513):** the Spaces list plus the same `/`-only folder name in the Files tab header and the Changes window title. (waldo: "Spaces + same bug")
- **P2 Duplicate hint on Windows (decision 1514):** the parent folder with backslashes kept, `C:\Users\<name>` shortened to `~`. (waldo)
- **P3 `c:\` vs `C:\` as two spaces (decision 1515):** not in this slice; its own spec, written right after this one. (waldo)
- **P4 Full path (decision 1516):** reachable through the existing tooltip and Copy path; the filter keeps matching the name only. (waldo)
- **P5 Separator rule (decision 1517):** backslash is a separator only in Windows-shaped paths (drive letter or UNC). (waldo)
- **P6 Drive root (decision 1518):** shows the path as stored (`C:\` or `c:\`), like `/` on macOS. (waldo)

## Tests (Red first)

- `tests/sharedFolderName.test.ts`: `isWindowsPath` true for `C:\x`, `c:/x`, `C:\`, `\\srv\share`; false for `/Users/w`, `a\b`, `C:` alone, `''`.
- `tests/sharedFolderName.test.ts`: `folderName('C:\\_Work\\iFacto\\AL\\CodeReviewBrain')` → `'CodeReviewBrain'`.
- `tests/sharedFolderName.test.ts`: `folderName('c:/work/x/')` → `'x'`; `folderName('C:\\work\\x\\')` → `'x'`.
- `tests/sharedFolderName.test.ts`: `folderName('C:\\')` → `'C:\\'`; `folderName('c:\\')` → `'c:\\'`.
- `tests/sharedFolderName.test.ts`: `folderName('\\\\srv\\share\\proj')` → `'proj'`; `folderName('\\\\srv\\share')` → `'share'`.
- `tests/sharedFolderName.test.ts`: POSIX unchanged: `'/a/b'` → `'b'`, `'/'` → `'/'`, `'/Users/w/a\\b'` → `'a\\b'`.
- `tests/sharedFolderName.test.ts`: reads `src/renderer/src/panel/files/FilesTab.tsx` as text; asserts it contains `folderName(projectPath)` and not `split('/').filter(Boolean).pop()`.
- `tests/spacesBuild.test.ts`: `buildSpaces` with one session whose `projectPath` is `C:\\_Work\\iFacto\\AL\\CodeReviewBrain` → the space's `name` is `'CodeReviewBrain'` and its `path` is unchanged.
- `tests/spacesModel.test.ts`: `pathHint('C:\\_Work\\iFacto\\AL\\DistriApps\\BASE')` → `'C:\\_Work\\iFacto\\AL\\DistriApps'`.
- `tests/spacesModel.test.ts`: `pathHint('C:\\Users\\Gunte\\Projects\\x')` → `'~\\Projects'`; `pathHint('c:\\users\\gunte\\x')` → `'~'`; `pathHint('C:\\x')` → `'C:\\'`.
- `tests/spacesModel.test.ts`: the existing POSIX `pathHint` cases (lines 78-80) stay as they are.
- `tests/diffTitle.test.ts`: `titleOf(undefined, 'C:\\work\\proj')` → `'Changes — proj'`; `titleOf(undefined, '/Users/w/proj')` → `'Changes — proj'`.

**Mutation:** in `folderName`, replace the separator regex `/[\\/]/` with `'/'` (split on `/` only). `tests/sharedFolderName.test.ts`
"folderName('C:\\_Work\\iFacto\\AL\\CodeReviewBrain')" and the `spacesBuild.test.ts` Windows case must fail.

## Smoke

The fix is pure path logic, so the smoke runs on whichever platform the coder works on:

1. `npm test`, `npm run typecheck`, `npm run build` all pass.
2. macOS: `scripts/smoke.sh` with a scratch `CLAUNES_HOME` and `--user-data-dir`, the fake SDK and a `Test-*` profile; start a
   session in a scratch folder `/tmp/claunes-smoke-129/proj`. The Spaces list shows `proj`; hovering shows the full path.
3. Windows (if coded there): the same launch through `scripts/build-windows.mjs` output with `CLAUNES_HOME` set on the launch
   command, `CLAUNES_TEST_COPY=1`, a scratch `--user-data-dir`; start a session in `%TEMP%\claunes-smoke-129\proj`. The Spaces list
   shows `proj`, the Files tab header shows `proj`. Stop only the test copy's own pid.

### Manual steps for waldo

- On his Windows PC, after the release: the Spaces list shows `waldo.Claunes.Agents`, `CodeReviewBrain`, `BASE`, … without paths.

## Files

Owned: `src/shared/folderName.ts`, `tests/sharedFolderName.test.ts`, `tests/diffTitle.test.ts`.

One-concern edits:
- `src/main/spaces/buildSpaces.ts`: delete the private `folderName`, import the shared one.
- `src/renderer/src/spaces/model.ts`: the Windows branch of `pathHint`.
- `src/renderer/src/panel/files/FilesTab.tsx`: line 383 uses `folderName(projectPath)`, one import.
- `src/renderer/src/diff/DiffApp.tsx`: `export` on `titleOf`, its fallback uses `folderName`, one import.
- `tests/spacesModel.test.ts`, `tests/spacesBuild.test.ts`: the new cases above.

## Done when

The README rules hold, the `STATUS.md` row is `done`, `claunes-reviewer` returned LAND, and it is landed on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
