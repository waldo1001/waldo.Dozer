---
slice: 89
title: Reveal and VS Code in the space menu
parts: 89
depends: 47, 54
owns.89: src/main/files/spaceFolder.ts, src/renderer/src/spaces/FolderActionItem.tsx, tests/spaceFolderActions.test.ts, tests/spacesFolderActionItem.test.ts
edits.89: src/main/files/instance.ts, src/main/ipc/files.ts, src/renderer/src/spaces/SpacesSection.tsx
---

# Slice 89: Reveal and VS Code in the space menu

`queued`, released by waldo 2026-11-20 (decisions 1032-1039). Depends on: 47 (the VS Code launcher), 54 (the space menu with `Copy path`), both done. Decisions: 77, 360-364, 467-471;
1032-1039 (P1-P8 below, in order). Owns: `src/main/files/spaceFolder.ts`, `src/renderer/src/spaces/FolderActionItem.tsx`, `tests/spaceFolderActions.test.ts`,
`tests/spacesFolderActionItem.test.ts`.

## Goal

The space menu (right-click on a space header, or its `…` button) gets two items right after `Copy path`: **Reveal in Finder** (Finder opens
the parent folder with the space folder selected) and **Open in VS Code** (VS Code opens the space folder). Main acts only on a path that is a
listed space. Out of scope: the two items on hidden-space rows, session rows, tabs or the Chats section; any change to the Overview tab's
`Reveal` and `VS Code` buttons; detecting VS Code beforehand; other editors.

This reverses the last clause of decision 471 ("no Reveal or VS Code in the space menu"); P5 records that.

## Verified against the code (2026-11-20, 5217146)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The space menu is `div.sp-menu[role=menu]`; children: `<CopyPathItem path={space.path} onDone={() => onOpenMenu(false)} />`, `Default profile ▸`, `Hide space` | `src/renderer/src/spaces/SpacesSection.tsx:76-110` | The two new items go between `CopyPathItem` and the `Default profile` button (P1) |
| Right-click on `div.sp-head` and the `…` button open the same menu; a window `mousedown` closes it; `div.sp-menu` stops `mousedown` propagation | `SpacesSection.tsx:49-52, 72, 76, 162-173` | Both entry points get the items; `onDone={() => onOpenMenu(false)}` closes it |
| `openFolderInVsCode(folder, run?)` runs `/usr/bin/open -b com.microsoft.VSCode <folder>` with an empty env, 10 s timeout; rejects `VS Code is not installed.` or `VS Code could not be opened.` | `src/main/files/vscode.ts:20-30`; decisions 360-364 | Reused unchanged |
| The files service's `openInVsCode` and `reveal` take a session id; `openInVsCode` takes no path from the renderer | `src/main/files/service.ts:46, 345-360`; `src/shared/contracts.ts:820-821` | A space needs a new, path-taking call; it must be guarded (P6) |
| `reveal` calls `deps.shell.showItemInFolder(real)`; the Overview tab's `Reveal` uses it on the project path | `service.ts:346-351`; `src/renderer/src/panel/overview/OverviewTab.tsx:82-88` | `Reveal in Finder` uses `shell.showItemInFolder(space.path)` too (P3) |
| The git handlers accept a path only when it equals a listed space: `deps.spaces().some((space) => space.path === path)` else `Not a space: the path is not in the Spaces list` | `src/main/ipc/git.ts:42-46` | Same guard and same text here (P6) |
| `spacesService().list()` returns every space, hidden ones included (flagged) | `src/main/spaces/service.ts:34-37`; `contracts.ts:753` | A hidden space passes the guard; harmless, its row has no menu (P5) |
| A folder Claunes started a session in stays a space even when the folder is gone (`isRule2`) | `src/main/spaces/buildSpaces.ts:93, 97-100` | A space can point at a missing folder: main checks for a directory first (P4) |
| `files` handlers live in `filesHandlers(service)`; `registerFiles()` registers them; `tests/filesIpc.test.ts:16` calls `filesHandlers(service)` with one argument | `src/main/ipc/files.ts:16-37` | The new second parameter is optional with a default, so that test stays valid |
| The renderer builds the API from `API_GROUPS` by channel name; the preload only forwards `invoke` | `src/shared/ipc.ts:4`; `src/preload/index.ts:6-11` | New `files` methods need only `contracts.ts` and the handler; no preload change |
| `files.instance.ts` builds the one files service with `shell` from Electron and `openFolderInVsCode` | `src/main/files/instance.ts:16-29` | The space folder actions are built there too |
| `errorText(e)` strips `Error invoking remote method '...': Error: ` | `src/renderer/src/panel/overview/ContextRefresh.ts:22` | The item shows the bare main text |
| Tests have no DOM: `renderToStaticMarkup`, source-text checks, `vi.mock('../src/renderer/src/lib/api')` | `tests/panelOverviewVsCode.test.ts:1-30`; `tests/spacesCopyPath.test.ts` | Same kinds of test here |
| No open slice lists `SpacesSection.tsx`, `ipc/files.ts` or `files/instance.ts`; the queue is empty | `node scripts/slice-queue.mjs next --parallel 4 --json` → `{"start":[],"waiting":[],"noFrontmatter":[]}`; `docs/slices/STATUS.md` (only 28b open, main only) | No `notWith` |

## Behaviour

1. **Menu order** (P1). `div.sp-menu` children in `SpaceBlock` of `SpacesSection.tsx`: `Copy path`, `Reveal in Finder`, `Open in VS Code`,
   `Default profile ▸`, `Hide space`.
2. **Labels** (P2). Exactly `Reveal in Finder` and `Open in VS Code`.
3. **Reveal** (P3). `files.revealSpace(path)` in main: guard (rule 5), directory check (rule 6), then `shell.showItemInFolder(path)`: Finder
   shows the parent folder with the space folder selected.
4. **VS Code**. `files.openSpaceInVsCode(path)` in main: guard (rule 5), directory check (rule 6), then `openFolderInVsCode(path)` from
   `src/main/files/vscode.ts` (decisions 360-364: VS Code comes to the front, its texts unchanged).
5. **Guard** (P6). In `createSpaceFolderActions` (`src/main/files/spaceFolder.ts`): the argument must be a string that equals the `path` of a
   space in `deps.spaces()` (exact string compare, as `ipc/git.ts:43`); otherwise reject `Not a space: the path is not in the Spaces list` and
   call nothing.
6. **Missing folder** (P4). After the guard: `deps.isDirectory(path)` false → reject `That folder no longer exists` and call nothing. Both items.
7. **Renderer item** (P4). `FolderActionItem` in `src/renderer/src/spaces/FolderActionItem.tsx`: a `button[type=button][role=menuitem]`.
   States `idle`, `pending`, `failed` (with a message). Click in `idle` or `failed`: state `pending`, call `run()`. Resolve: call `onDone()`
   (the menu closes at once). Reject: state `failed`, the label becomes `errorText(e)`, the menu stays open until a click elsewhere. A click
   while `pending` is ignored (P8). Label: `idle` and `pending` show the item's label; `failed` shows the message.
8. **Wiring**. In `SpaceBlock`:
   `<FolderActionItem label="Reveal in Finder" run={() => api.files.revealSpace(space.path)} onDone={() => onOpenMenu(false)} />` and
   `<FolderActionItem label="Open in VS Code" run={() => api.files.openSpaceInVsCode(space.path)} onDone={() => onOpenMenu(false)} />`.
9. **Fresh per open**. The menu unmounts on close, so each open starts in `idle`.
10. **Only there** (P5). `FolderActionItem` is used only in `SpacesSection.tsx`; hidden-space rows keep only `Show`.

## Interfaces

```ts
// src/shared/contracts.ts, inside `files` (add-only), after openInVsCode:
    /** Slice 89: reveals a listed space's folder in Finder (selected in its parent). Rejects `Not a space: ...` for any other path. */
    revealSpace(path: string): Promise<void>
    /** Slice 89: opens a listed space's folder in VS Code (decisions 360-364). Rejects `Not a space: ...` for any other path. */
    openSpaceInVsCode(path: string): Promise<void>

// src/main/files/spaceFolder.ts (new, no Electron import)
export const NOT_A_SPACE = 'Not a space: the path is not in the Spaces list'
export const FOLDER_GONE = 'That folder no longer exists'
export interface SpaceFolderDeps {
  spaces(): ReadonlyArray<{ path: string }>
  isDirectory(path: string): boolean
  showItemInFolder(path: string): void
  openFolderInVsCode(folder: string): Promise<void>
}
export interface SpaceFolderActions {
  reveal(path: unknown): Promise<void>
  openInVsCode(path: unknown): Promise<void>
}
export function createSpaceFolderActions(deps: SpaceFolderDeps): SpaceFolderActions

// src/main/files/instance.ts (add)
export function spaceFolderActions(): SpaceFolderActions   // lazy singleton:
//   spaces: () => spacesService().list(), isDirectory: statSync(p).isDirectory() with false on any throw,
//   showItemInFolder: (p) => shell.showItemInFolder(p), openFolderInVsCode: (f) => openFolderInVsCode(f)

// src/main/ipc/files.ts
export function filesHandlers(service: () => FilesService, spaceFolder: () => SpaceFolderActions = spaceFolderActions): ClaunesApi['files']
//   revealSpace: async (path) => spaceFolder().reveal(path),
//   openSpaceInVsCode: async (path) => spaceFolder().openInVsCode(path)

// src/renderer/src/spaces/FolderActionItem.tsx (new)
export type FolderActionState = { kind: 'idle' } | { kind: 'pending' } | { kind: 'failed'; message: string }
export function folderActionLabel(label: string, state: FolderActionState): string
/** Slice 89: one folder action in the space menu; closes the menu on success, shows main's text on failure. */
export function FolderActionItem(props: { label: string; run(): Promise<void>; onDone(): void }): React.JSX.Element
```

No preload change.

## Decisions

Follows 77 (a space is a folder, identified by its path), 360-364 (the VS Code launch and its texts), 470 (Copy path first).

- **P1** Order: `Copy path`, `Reveal in Finder`, `Open in VS Code`, `Default profile ▸`, `Hide space`. waldo, 2026-11-20.
- **P2** Labels: `Reveal in Finder` and `Open in VS Code`. waldo, 2026-11-20.
- **P3** Reveal selects the space folder in its parent (`shell.showItemInFolder`), as the Overview tab's Reveal. waldo, 2026-11-20.
- **P4** Errors: the item's label turns into main's text (`That folder no longer exists`, `VS Code is not installed.`, `VS Code could not be
  opened.`) and the menu stays; success closes the menu at once. waldo, 2026-11-20.
- **P5** Scope: the menu of a visible space only; hidden-space rows, session rows, tabs and Chats get nothing. Supersedes the clause "no Reveal
  or VS Code in the space menu" of decision 471. waldo, 2026-11-20.
- **P6** Main acts only on a listed space (exact match against `spacesService().list()`), else `Not a space: the path is not in the Spaces
  list`. waldo, 2026-11-20.
- **P7** IPC: `files.revealSpace(path)` and `files.openSpaceInVsCode(path)`; one part. waldo, 2026-11-20.
- **P8** Details proposed by the spec session, accepted with the release: the directory check comes after the guard; a click while pending is
  ignored; `FolderActionItem` shows the label (not a spinner) while pending.

## Tests (Red first)

`tests/spaceFolderActions.test.ts` (Vitest, fakes only; no test calls Electron, `open` or Finder):

- Setup `deps` with `spaces: () => [{ path: '/s/alpha' }]`, `isDirectory: vi.fn(() => true)`, `showItemInFolder: vi.fn()`, `openFolderInVsCode: vi.fn(async () => {})`.
- `reveal('/s/alpha')` resolves; `showItemInFolder` called once with `'/s/alpha'`; `openFolderInVsCode` not called.
- `openInVsCode('/s/alpha')` resolves; `openFolderInVsCode` called once with `'/s/alpha'`; `showItemInFolder` not called.
- `reveal('/s/other')`, `reveal('/s/alpha/')`, `reveal('/s/alpha/../alpha')`, `reveal(42)`, `reveal(undefined)` each reject `NOT_A_SPACE`; `isDirectory`, `showItemInFolder` never called.
- Same five for `openInVsCode`: reject `NOT_A_SPACE`; `openFolderInVsCode` never called.
- `isDirectory` → false: `reveal('/s/alpha')` and `openInVsCode('/s/alpha')` reject `FOLDER_GONE`; neither action called.
- `openFolderInVsCode` rejects `new Error('VS Code is not installed.')`: `openInVsCode('/s/alpha')` rejects with that same message.
- `filesHandlers(() => service, () => actions)`: `revealSpace('/x')` calls `actions.reveal('/x')`; `openSpaceInVsCode('/x')` calls `actions.openInVsCode('/x')`.
- `API_GROUPS` still contains `files`; `filesHandlers(() => service)` (one argument) has `revealSpace` and `openSpaceInVsCode` functions.

`tests/spacesFolderActionItem.test.ts` (no DOM; `vi.mock('../src/renderer/src/lib/api', ...)` as `tests/panelOverviewVsCode.test.ts:6-12`; `src()` strips comments as `tests/sessionLinksMenu.test.ts:13`):

- `folderActionLabel('Reveal in Finder', { kind: 'idle' })` → `'Reveal in Finder'`; `{ kind: 'pending' }` → `'Reveal in Finder'`; `{ kind: 'failed', message: 'That folder no longer exists' }` → `'That folder no longer exists'`.
- `renderToStaticMarkup(<FolderActionItem label="Open in VS Code" run={run} onDone={done} />)` contains `type="button"`, `role="menuitem"`, `>Open in VS Code</button>`; `run` and `done` not called on render.
- Source check on `spaces/SpacesSection.tsx`: the indexes of `<CopyPathItem`, `label="Reveal in Finder"`, `label="Open in VS Code"`, `Default profile`, `Hide space` are strictly increasing.
- Source check: `SpacesSection.tsx` contains `api.files.revealSpace(space.path)` and `api.files.openSpaceInVsCode(space.path)`, and both `FolderActionItem` uses pass `onDone={() => onOpenMenu(false)}`.
- Source check on `FolderActionItem.tsx`: the click handler returns early when `state.kind === 'pending'`, the rejection branch uses `errorText(`, and `onDone()` is called only in the resolve branch.
- Source check: `FolderActionItem` appears in no file under `src/renderer/src` other than `spaces/SpacesSection.tsx` and `spaces/FolderActionItem.tsx`.

**Mutation:** in `createSpaceFolderActions`, replace the exact match `space.path === path` with `path.startsWith(space.path)`. The test
"`reveal('/s/alpha/')` ... rejects `NOT_A_SPACE`" must fail. Restore it.

## Smoke

Scratch only, fake SDK, `Test-*` profiles. Inside Claunes (`CLAUNES_AGENTS_SESSION=1`) build a copy first with `scripts/build-app-copy.sh --adhoc`
and `export SMOKE_APP=<bundle it prints>`; never touch the running app. The smoke never succeeds a Reveal or VS Code launch (that would open
Finder or VS Code on waldo's desktop): it checks the menu, the guard and the missing-folder path. Expected output after `#`.

```sh
CLAUNES_HOME=$(mktemp -d); export CLAUNES_HOME
mkdir -p "$CLAUNES_HOME/My Repo"
CLAUNES_HOME="$CLAUNES_HOME" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9389     # TEST COPY banner; "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9389 "$1"; }
W='new Promise(r => setTimeout(r, 900))'
ACC=$(E "window.claunes.accounts.create({label:'Test-Acc'}).then(a => a.id)" | tr -d '"')
P=$(E "window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', accountId: '$ACC'}).then(p => p.id)" | tr -d '"')
S=$(E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/My Repo'}).then(s => s.id)" | tr -d '"')
E "$W.then(() => [...document.querySelectorAll('.sp-title')].map(e => e.textContent))"           # ["My Repo"]
E "document.querySelector('.sp-head').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})); $W.then(() => [...document.querySelectorAll('.sp-menu > [role=menuitem]')].map(b => b.textContent.trim()))"
#   ["Copy path","Reveal in Finder","Open in VS Code","Default profile ▸","Hide space"]
E "window.claunes.files.revealSpace('/tmp').then(() => 'ok', e => e.message)"                    # ...Not a space: the path is not in the Spaces list
E "window.claunes.files.openSpaceInVsCode('$CLAUNES_HOME').then(() => 'ok', e => e.message)"     # ...Not a space: the path is not in the Spaces list
mv "$CLAUNES_HOME/My Repo" "$CLAUNES_HOME/Moved"                                                  # the space stays listed (rule 2), its folder is gone
E "[...document.querySelectorAll('.sp-menu [role=menuitem]')].find(b => b.textContent === 'Reveal in Finder').click(); $W.then(() => [[...document.querySelectorAll('.sp-menu > [role=menuitem]')].map(b => b.textContent.trim())[1], document.querySelector('.sp-menu') !== null])"
#   ["That folder no longer exists",true]
E "[...document.querySelectorAll('.sp-menu [role=menuitem]')].find(b => b.textContent === 'Open in VS Code').click(); $W.then(() => [...document.querySelectorAll('.sp-menu > [role=menuitem]')].map(b => b.textContent.trim())[2])"
#   "That folder no longer exists"
E "document.body.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); document.querySelector('.sp-act[aria-label^=\"More for\"]').click(); $W.then(() => [...document.querySelectorAll('.sp-menu > [role=menuitem]')].map(b => b.textContent.trim()))"
#   ["Copy path","Reveal in Finder","Open in VS Code","Default profile ▸","Hide space"]: the … button opens the same menu, reset
```

Then stop only the printed test copy: `kill <PID>`.

Manual steps for waldo (after landing, on his real build):

- **M1** Right-click a space, `Reveal in Finder`: Finder comes up with the parent folder open and the space folder selected; the menu closed.
- **M2** Right-click a space, `Open in VS Code`: VS Code comes to the front on that folder; the menu closed.

## Files

Owned: `src/main/files/spaceFolder.ts`, `src/renderer/src/spaces/FolderActionItem.tsx`, `tests/spaceFolderActions.test.ts`,
`tests/spacesFolderActionItem.test.ts`.

One-concern edits:

- `src/shared/contracts.ts`: the two `files` methods of Interfaces (add-only).
- `src/main/files/instance.ts`: export `spaceFolderActions()` (lazy, imports `spacesService` from `../spaces/instance`, `statSync`).
- `src/main/ipc/files.ts`: the optional `spaceFolder` parameter and the two handlers.
- `src/renderer/src/spaces/SpacesSection.tsx`: import `FolderActionItem` and `api` (`../lib/api`) if not yet imported; the two items after `<CopyPathItem ... />`.
- `docs/slices/STATUS.md` row 89; `README.md` (feature list) one line if it lists the space menu.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the mutation was run and caught; the smoke above gives the expected output; `STATUS.md`
row set; `claunes-reviewer` returns LAND; landed on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
