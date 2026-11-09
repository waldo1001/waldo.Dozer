---
slice: 54
title: Copy path of a space
parts: 54
depends: 48, 51
owns.54: src/renderer/src/spaces/CopyPathItem.tsx, tests/spacesCopyPath.test.ts
edits.54: src/renderer/src/spaces/SpacesSection.tsx
---

# Slice 54: Copy path of a space

`now`, released by waldo 2026-11-08. Depends on: 48 (the copy controller of `Copy link to session`), 51 (the current space header), both done. Decisions: 77, 372, 382;
467-472 (P1-P6 below, in order). Owns: `src/renderer/src/spaces/CopyPathItem.tsx`, `tests/spacesCopyPath.test.ts`.

## Goal

Right-click on a space header (or its `…` button, which opens the same menu) shows a first item **Copy path**; a click puts the space's
absolute folder path on the clipboard. Out of scope: Copy path on session rows, tabs, the Chats section or the Overview tab; Reveal in Finder or
Open in VS Code in the space menu; a tilde or shell-quoted form; a keyboard shortcut.

## Verified against the code (2026-11-08, b805f3c)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `Space.path` is the absolute folder path and the identity of the space | `src/shared/contracts.ts:346-347` | The item copies `space.path` as is; no contract change |
| Right-click on `div.sp-head` calls `preventDefault()` and `onOpenMenu(true)`; the `…` button toggles the same `menuOpen` | `src/renderer/src/spaces/SpacesSection.tsx:43-49, 69` | One menu, both entry points get the item |
| The menu is `div.sp-menu[role=menu]` with `onMouseDown` stopPropagation; items: `Default profile ▸` (button with submenu), then `Hide space` | `SpacesSection.tsx:72-106` | `Copy path` goes before `Default profile` (P4) |
| A window `mousedown` closes the open space menu (`setMenuFor(null)`); `onOpenMenu(false)` closes it from an item | `SpacesSection.tsx:145, 162-173, 204` | The item's `onDone` is `() => onOpenMenu(false)` |
| `createCopyLinkController({ link, write, onState, onDone })` writes `link` once per click, `copied` then `onDone` after `COPIED_MS = 800`, `failed` and no `onDone` on a rejected write; `dispose()` cancels | `src/renderer/src/sessionLinks/CopyLinkItem.tsx:5, 21-50` | Reused unchanged with `link: path`; the only new logic is the label |
| `CopyLinkItem` is the React pattern: `useRef` controller, `write` override prop, `navigator.clipboard.writeText` default, `dispose` on unmount, `button[type=button][role=menuitem]` | `CopyLinkItem.tsx:53-77` | `CopyPathItem` mirrors it with its own labels |
| The repo has no DOM: renderer tests use the controller under fake timers, `renderToStaticMarkup`, and source-text checks on `SpacesSection.tsx` | `tests/sessionLinksMenu.test.ts:1-13, 90-95` | Same three kinds of test here |
| The sidebar hint shows a tilde form via `replace(/^\/Users\/[^/]+.../, '~')` | `src/renderer/src/spaces/model.ts:42` | Not used: the clipboard gets the raw path (P2) |
| A smoke replaces `navigator.clipboard.writeText` so waldo's clipboard stays untouched | `docs/slices/36-copy-code-block.md:194`, `docs/slices/48-session-links.md:48, 328` | Same in this smoke |
| `navigator.clipboard.writeText` already ships in the app with a failure branch | `src/renderer/src/accounts/LoginSheet.tsx:110`, `CopyLinkItem.tsx:63` | No probe needed |
| `SpacesSection.tsx` is edited only by done slices; open slices 28b and 52 do not list it | `docs/slices/STATUS.md`; `grep -n "SpacesSection" docs/slices/{28,52}-*.md` finds none | No `notWith` |

## Behaviour

1. **Label.** `copyPathLabel(state: CopyLinkState): string` in `src/renderer/src/spaces/CopyPathItem.tsx`: `'idle'` → `Copy path`,
   `'copied'` → `Copied`, `'failed'` → `Could not copy` (P1, P3).
2. **What is copied.** Exactly `space.path`: no quotes, no `~`, no trailing newline or slash added, nothing trimmed (P2). A path with spaces is
   copied with its spaces.
3. **Click.** `CopyPathItem` writes with `navigator.clipboard.writeText` on a click only, never on render. Success: the item reads `Copied` for
   800 ms (`COPIED_MS` from `sessionLinks/CopyLinkItem.tsx`), then the menu closes. Failure: the item reads `Could not copy` and the menu stays
   until a click elsewhere (P3, as decision 382).
4. **Place.** In `SpaceBlock` of `SpacesSection.tsx`, `<CopyPathItem path={space.path} onDone={() => onOpenMenu(false)} />` is the first child
   of `div.sp-menu`, before the `Default profile` button. Menu order: `Copy path`, `Default profile ▸`, `Hide space` (P4).
5. **Only there.** No other file gets the item (P5).
6. **Fresh per open.** The menu unmounts on close, so each open starts at `Copy path`; unmount calls `dispose()`.

## Interfaces

```ts
// src/renderer/src/spaces/CopyPathItem.tsx (new)
import { COPIED_MS, createCopyLinkController, type CopyLinkState } from '../sessionLinks/CopyLinkItem'
export function copyPathLabel(state: CopyLinkState): string
/** Slice 54: the first item of the space menu. Writes the space's absolute path on a click, never on render. */
export function CopyPathItem(props: { path: string; onDone(): void; write?: (text: string) => Promise<void> }): React.JSX.Element
// renders <button type="button" role="menuitem" onClick=...>{copyPathLabel(state)}</button>
// the controller is createCopyLinkController({ link: props.path, write, onState: setState, onDone })
```

`COPIED_MS` need not be re-exported; import it only if used. No change to `src/shared/contracts.ts`, IPC, preload or main.

## Decisions

Follows 77 (a space is a project folder, identified by its path), 372 and 382 (copy items in menus, the `Copied` cue).

- **P1** Label: `Copy path` (sentence case). waldo, 2026-11-08.
- **P2** Clipboard content: the full absolute path, raw (no quotes, no tilde, no trailing newline). waldo, 2026-11-08.
- **P3** Feedback: as decision 382: `Copied` for 800 ms then the menu closes; `Could not copy` on failure and the menu stays. waldo, 2026-11-08.
- **P4** Position: first item of the space menu, before `Default profile`. waldo, 2026-11-08.
- **P5** Scope: the space menu only; not on session rows, tabs, Chats or the Overview tab, and no Reveal / VS Code items. waldo, 2026-11-08.
- **P6** Parts: one part. waldo, 2026-11-08.

## Tests (Red first)

All in `tests/spacesCopyPath.test.ts` (Vitest, no DOM, fake timers where noted; `src()` strips comments as in `tests/sessionLinksMenu.test.ts:13`):

- `copyPathLabel`: `'idle'` → `'Copy path'`, `'copied'` → `'Copied'`, `'failed'` → `'Could not copy'`.
- Raw path: `renderToStaticMarkup(createElement(CopyPathItem, { path: '/Users/test/My Repo', onDone, write }))` contains `role="menuitem"`,
  `type="button"` and `>Copy path<`; `write` was not called (no write on render).
- Controller with the path (fake timers): `createCopyLinkController({ link: '/Users/test/My Repo', write, onState, onDone })`, `copy()` → `write`
  called once with exactly `'/Users/test/My Repo'`; states `['copied']`; `onDone` not called at 799 ms, called once at 800 ms.
- Rejecting write: states `['failed']`, `onDone` never called after 2,000 ms.
- Source check on `spaces/SpacesSection.tsx`: contains `<CopyPathItem path={space.path} onDone={() => onOpenMenu(false)} />`, and its index is
  after the index of `className="sp-menu"` and before the index of `Default profile`.
- Source check on `spaces/CopyPathItem.tsx`: contains `createCopyLinkController(` and `link: path` (or `link: props.path`), and does not contain
  `'~'` or `replace(`.
- Source check: `CopyPathItem` appears in no other file under `src/renderer/src` than `spaces/SpacesSection.tsx` and `spaces/CopyPathItem.tsx`
  (walk the folder with `readdirSync({ recursive: true })`).

**Mutation:** in `CopyPathItem.tsx` pass `link: path.replace(/^\/Users\/[^/]+/, '~')` to the controller. The source check "does not contain
`'~'` or `replace(`" fails (the repo has no DOM to click the rendered button, so this source check is the guard on what reaches the clipboard).

## Smoke

Scratch only, fake SDK, `Test-*` profiles. Inside Claunes (`CLAUNES_AGENTS_SESSION=1`) build a copy first with `scripts/build-app-copy.sh --adhoc`
and `export SMOKE_APP=<bundle it prints>`; never touch the running app. The clipboard is replaced first (as `36-copy-code-block.md:194`), so
waldo's clipboard stays untouched. Expected output after `#`.

```sh
CLAUNES_HOME=$(mktemp -d); export CLAUNES_HOME
mkdir -p "$CLAUNES_HOME/My Repo"
CLAUNES_HOME="$CLAUNES_HOME" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9354     # TEST COPY banner; "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9354 "$1"; }
W='new Promise(r => setTimeout(r, 900))'
ACC=$(E "window.claunes.accounts.create({label:'Test-Acc'}).then(a => a.id)" | tr -d '"')
P=$(E "window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', accountId: '$ACC'}).then(p => p.id)" | tr -d '"')
S=$(E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/My Repo'}).then(s => s.id)" | tr -d '"')
E "$W.then(() => [...document.querySelectorAll('.sp-title')].map(e => e.textContent))"           # ["My Repo"]
E "window.__c=[]; Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:(t)=>{window.__c.push(t);return Promise.resolve()}}); true"
E "document.querySelector('.sp-head').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})); $W.then(() => [...document.querySelectorAll('.sp-menu > [role=menuitem]')].map(b => b.textContent.trim()))"
#   ["Copy path","Default profile ▸","Hide space"]
E "[...document.querySelectorAll('.sp-menu [role=menuitem]')].find(b => b.textContent === 'Copy path').click(); new Promise(r => setTimeout(r, 200)).then(() => [window.__c, document.querySelector('.sp-menu [role=menuitem]').textContent])"
#   [["<CLAUNES_HOME>/My Repo"],"Copied"]   one write, the raw absolute path with its space
E "$W.then(() => document.querySelector('.sp-menu'))"                                              # null: the menu closed after 800 ms
E "document.querySelector('.sp-act[aria-label^=\"More for\"]').click(); $W.then(() => document.querySelector('.sp-menu [role=menuitem]').textContent)"   # "Copy path": the … button opens the same menu, reset
E "Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:()=>Promise.reject(new Error('denied'))}); document.querySelector('.sp-menu [role=menuitem]').click(); $W.then(() => [document.querySelector('.sp-menu [role=menuitem]')?.textContent, document.querySelector('.sp-menu') !== null])"
#   ["Could not copy",true]: failure keeps the menu
```

Then stop only the printed test copy: `kill <PID>`.

Manual steps for waldo (after landing, on his real build): M1, right-click a space, click `Copy path`, paste in Terminal or Finder's Go to
Folder: the folder's full path. This is the only check of the real clipboard.

## Files

Owned (created): `src/renderer/src/spaces/CopyPathItem.tsx`, `tests/spacesCopyPath.test.ts`.

Edits, one concern each:

- `src/renderer/src/spaces/SpacesSection.tsx`: import `CopyPathItem` from `./CopyPathItem`; insert `<CopyPathItem path={space.path} onDone={() => onOpenMenu(false)} />` as the first child of `div.sp-menu`.
- `README.md` (repo root), section `## Spaces`, after the `- **...** (or right-click) hides a space; ...` bullet (line 259): one bullet
  `- **...** (or right-click) > **Copy path** puts the space's full folder path on the clipboard; the item reads \`Copied\` and the menu closes (slice 54).`
- `docs/slices/STATUS.md`: own row.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the smoke above gives the expected output; `STATUS.md` row set; `claunes-reviewer` returns
LAND; landed on main with `Slice 54` in the commit title.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
