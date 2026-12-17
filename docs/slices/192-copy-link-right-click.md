---
slice: 192
title: Copy link on right-click
depends: 48, 54
owns.192: src/renderer/src/chat/LinkMenu.tsx, tests/chatLinkMenu.test.ts
edits.192: src/renderer/src/chat/Markdown.tsx, src/renderer/src/sessionLinks/openSessionLink.tsx, docs/user/sessions.md, CHANGELOG.md
---

# Slice 192: Copy link on right-click

`queued`, released by waldo 2026-12-17 (P1-P4 = decisions 2165-2168). Depends on: 48 (session links, the row menu and its copy controller) and 54 (the same pattern for a path), both done. Decisions:
244, 314, 382 stand; P1-P4 below add to them. Owns: see the frontmatter. One part, renderer only.

## Goal

Right-click a link in a reply and choose **Copy link**: the URL is on the clipboard. It works on web links and on links to a Claunes session,
everywhere Markdown renders.

Out of scope: an `Open link` item (P2); file links, `mailto:` and `#anchor` links (P1); the Terminal tab, the built-in browser, the title links
of nested session notices (`NestedMessage.tsx`) and the user's own messages, where a URL is plain text (P3); a keyboard shortcut.

## Verified against the code (2026-12-17, ef75362)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A right-click on a link does nothing today: no `onContextMenu` in `src/renderer/src/chat`, no native context menu in main | `grep -rnE "onContextMenu" src/renderer/src/chat`; `grep -rnE "context-menu\|\.popup\(" src/main` both find nothing | Nothing to replace |
| Every Markdown link goes through `MdLink`; its branches are session link, http(s), path, inert | `src/renderer/src/chat/Markdown.tsx:115-152` | One place for the menu |
| Inline code that is exactly a session link is a clickable `code.md-path` in `MdCode` | `Markdown.tsx:69-93` | It is a session link too, so it gets the menu |
| `Markdown` renders in replies, plan cards, question cards, the Files preview and fenced blocks of the user's own message | `grep -rn "<Markdown" src/renderer/src`: `AssistantMessage.tsx:22`, `pickers/PlanCard.tsx:27`, `QuestionCard.tsx:41,56,107`, `panel/files/FilesTab.tsx:528`, `UserText.tsx:25` | Nothing per place (P3) |
| The user's own text is literal; only a fenced block goes through `Markdown` | `src/renderer/src/chat/UserText.tsx:7-11` | No links there |
| `isExternalHref(href)` is true for absolute http and https only; `parseSessionLink(text)` gives the id when the whole string is a session link | `src/shared/externalUrl.ts:17-21`, `src/shared/sessionLinks.ts:15-18` | The two tests of P1 |
| `sessionLinkAnchor(open, id, children)` is hook-free; callers are `Markdown.tsx:120` and `nested/NestedMessage.tsx:18`, and a test calls it with three arguments | `src/renderer/src/sessionLinks/openSessionLink.tsx:12-27`, `tests/sessionLinksMarkdown.test.ts:23` | A fourth, optional parameter leaves both as they are |
| `createCopyLinkController({ link, write, onState, onDone })` writes `link` as is; `copied`, then `onDone` after `COPIED_MS` = 800; `failed` without `onDone`; `dispose()` cancels | `src/renderer/src/sessionLinks/CopyLinkItem.tsx:5, 21-50` | Reused unchanged |
| `SessionRowMenu` is the menu pattern: portal into `document.body`, `div.sl-menu[role=menu]`, closes on window `mousedown` and on Escape (`isMenuCloseKey`) | `src/renderer/src/sessionLinks/SessionRowMenu.tsx:8-31`, `rowMenu.ts:18-20` | Same structure and the same CSS class |
| `.sl-menu` is `position: fixed`, `min-width: 180px`, padding 4px, 1px border; its one button has 5px padding and 13px text; `box-sizing: border-box` is global | `src/renderer/src/sessionLinks/sessionLinks.css:2-25`, `src/renderer/src/styles.css:9` | With this slice's labels the menu is 180px wide and less than 40px high |
| `SessionRowMenu` does not keep itself inside the window; it opens in the sidebar, at the left | `SessionRowMenu.tsx:10` | A link can sit at the right or bottom edge, so this menu clamps (rule 5) |
| The repo has no DOM in tests: controller under fake timers, `renderToStaticMarkup`, source checks | `tests/sessionLinksMenu.test.ts:13-75` | Same kinds of test; the smoke proves the real event |
| `navigator.clipboard.writeText` ships already, with a failure branch | `CopyLinkItem.tsx:63`, `src/renderer/src/spaces/CopyPathItem.tsx:19` | No probe needed |
| The fake SDK echoes the first 60 characters of a message as Markdown: `You said: "<text>"` | `src/main/sessions/devFakeSdk.ts`, the last `streamed(` of `scriptTurn` | The smoke gets real rendered links by sending them |

## Behaviour

1. **Which links** (P1). `linkToCopy(href)` in `src/renderer/src/chat/LinkMenu.tsx`:

   | `href` | Result |
   |---|---|
   | a whole session link, `claunes://session/<id>` | `href` |
   | absolute `http:` or `https:` | `href` |
   | anything else (path, `file://`, `mailto:`, `#top`, empty, undefined) | `null` |

2. **What is copied.** Exactly the link's `href`, the address the tooltip of a web link shows: never the link text, nothing trimmed, added or
   normalised (`https://example.com` stays without a trailing slash).
3. **Right-click.** On a link with a non-null result, `contextmenu` calls `preventDefault()` and opens a menu at the cursor. On any other link
   there is no handler, so a right-click does nothing, as today. A left click on a link is unchanged.
4. **The menu** (P2). `div.sl-menu[role=menu]`, in a portal in `document.body`, with one `button[type=button][role=menuitem]`: `Copy link`.
   It closes on a mousedown outside it and on Escape. Clicks inside it do not reach the React parents of the link (`stopPropagation` on
   `onClick` and `onMouseDown`).
5. **Inside the window.** `left` = `clientX`, at most `innerWidth - 184`; `top` = `clientY`, at most `innerHeight - 44`; both at least 0.
6. **Feedback** (382). A click writes with `navigator.clipboard.writeText`, never on render. Success: the item reads `Copied` for 800 ms, then the
   menu closes. Failure: it reads `Could not copy` and the menu stays until Escape or a click elsewhere.
7. **Where** (P3). In `Markdown.tsx` only: `MdLink` (session link and http(s) branch, and a session link in the inert branch when no
   `OpenSessionLinkContext` is set) and the session link branch of `MdCode`. No per-place switch.
8. **A growing link** (added after the review, waldo, 2026-12-17). `LinkMenuView` gives `CopyUrlItem` `key={url}`: the copy controller keeps the url it was made with, so a link that grows while the reply streams in needs a new item.

## Interfaces

```tsx
// src/renderer/src/chat/LinkMenu.tsx (new); imports '../sessionLinks/sessionLinks.css'
export const LINK_MENU_WIDTH = 180
export const LINK_MENU_HEIGHT = 40
export const LINK_MENU_MARGIN = 4
export interface LinkMenuState { x: number; y: number }

/** Rule 1. */
export function linkToCopy(href: string | undefined): string | null
/** Rule 5: Math.max(0, Math.min(clientX, width - LINK_MENU_WIDTH - LINK_MENU_MARGIN)), and the same for y with the height. Calls preventDefault(). */
export function linkMenuAt(event: { preventDefault(): void; clientX: number; clientY: number }, viewport: { width: number; height: number }): LinkMenuState
/** 'Copy link' | 'Copied' | 'Could not copy' */
export function copyUrlLabel(state: CopyLinkState): string
/** Mirrors CopyPathItem (spaces/CopyPathItem.tsx): createCopyLinkController({ link: url, ... }), `write` override, dispose on unmount. */
export function CopyUrlItem(props: { url: string; onDone(): void; write?: (text: string) => Promise<void> }): React.JSX.Element
/** The menu without the portal. */
export function LinkMenuView(props: { url: string; x: number; y: number; onClose(): void }): React.JSX.Element
/** Portal plus the mousedown and Escape listeners, as SessionRowMenu. Not exported. */
function LinkMenu(props: { url: string; x: number; y: number; onClose(): void }): React.JSX.Element
/** `onContextMenu` is undefined and `menu` null when url is null. The handler passes { width: window.innerWidth, height: window.innerHeight }. */
export function useLinkMenu(url: string | null): { onContextMenu: ((event: React.MouseEvent) => void) | undefined; menu: React.JSX.Element | null }

// src/renderer/src/sessionLinks/openSessionLink.tsx: one optional parameter, set on the <a>
export function sessionLinkAnchor(open: (id: string) => void, id: string, children: React.ReactNode, onContextMenu?: (event: React.MouseEvent) => void): React.JSX.Element
```

In `Markdown.tsx`:

- `MdLink` calls `const { onContextMenu, menu } = useLinkMenu(linkToCopy(href))` with its other hooks, before any return. The session, http(s) and
  inert branches return `<>{anchor}{menu}</>`, the anchor with `onContextMenu={onContextMenu}`; the menu is a sibling, never inside the `<a>`. The
  path branch is unchanged.
- `MdCode` calls `const { onContextMenu, menu } = useLinkMenu(sessionId !== null && text !== null ? text : null)` after `sessionId` is computed and
  before any return; its session branch returns `<><code ... onContextMenu={onContextMenu}>...</code>{menu}</>`.
- The list in the comment above `CodeBlock` gets one line: a right-click on an http(s) or session link offers Copy link (slice 192); it writes to
  the clipboard only on a click, never on render.

No change to contracts, IPC, preload or main.

## Decisions

Follows 244 (`isExternalHref` as the rule for a web link), 314 (a link behaves the same wherever it appears) and 382 (the `Copied` cue).

- **P1 Which links:** http(s) links and Claunes session links. File paths, `mailto:` and `#anchors` get no menu. (waldo, 2026-12-17)
- **P2 Menu:** one item, `Copy link`; no `Open link`. (waldo, 2026-12-17)
- **P3 Where:** everywhere Markdown renders: replies, plan cards, question cards, the Archive and the Files preview. Not the Terminal tab, the
  built-in browser or the user's own messages. (waldo, 2026-12-17)
- **P4 Guide:** the guide text and the changelog line below. (waldo, 2026-12-17)

## Tests (Red first)

All in `tests/chatLinkMenu.test.ts`. `ID` = `0a1b2c3d-0000-4000-8000-000000000001`, `LINK` = `claunes://session/` + ID, `src()` as in
`tests/sessionLinksMenu.test.ts:13`.

1. `linkToCopy`: `https://example.com`, `http://a.test/x?b=1#c` and `LINK` each return the identical string.
2. `linkToCopy`: `undefined`, `''`, `./docs/l.md`, `/Users/test/a.md`, `file:///Users/test/a.md`, `mailto:a@b.c`, `#top`, `LINK + '/x'` each return `null`.
3. `linkMenuAt` with a fake event (5, 9) and viewport 1000 x 800: returns `{ x: 5, y: 9 }` and `preventDefault` was called once.
4. `linkMenuAt` with (990, 790) and 1000 x 800: `{ x: 816, y: 756 }`; with (50, 30) and 100 x 20: `{ x: 0, y: 0 }`.
5. `copyUrlLabel`: `'idle'` gives `Copy link`, `'copied'` gives `Copied`, `'failed'` gives `Could not copy`.
6. `renderToStaticMarkup` of `CopyUrlItem` with `url: 'https://example.com'` and a `vi.fn()` as `write`: contains `role="menuitem"`, `type="button"`
   and `>Copy link<`; `write` was not called.
7. `renderToStaticMarkup` of `LinkMenuView` at x 12, y 34: contains `class="sl-menu"`, `role="menu"`, `left:12px`, `top:34px`, `>Copy link<`.
8. `sessionLinkAnchor(open, ID, LINK, handler).props.onContextMenu` is `handler`; with three arguments it is `undefined`.
9. Render `Markdown` with `[site](https://example.com/x)`: the output is exactly
   `<p><a href="https://example.com/x" target="_blank" rel="noreferrer noopener" title="https://example.com/x">site</a></p>` (no menu on render).
10. Source of `chat/LinkMenu.tsx`: contains `createCopyLinkController(`, `link: url`, `createPortal(` and `document.body`.
11. Source of `chat/Markdown.tsx`: contains `useLinkMenu(linkToCopy(href))`, and `onContextMenu` is absent from the path branch (the text between
    `if (open && ref) {` and the next `className="md-inert"` does not contain `onContextMenu`).
12. `LinkMenuView({ url, x: 1, y: 2, onClose })` called as a function for `https://a.test/x` and for `https://a.test/x?b=1`: the `key` of its `CopyUrlItem` child is the `url` each time, so the two differ (added after the review, waldo, 2026-12-17).

**Mutation:** in `linkToCopy` return `new URL(href).href` for a web link. Test 1 must fail (`https://example.com` gains a slash). Revert it.

## Smoke

Scratch only, fake SDK, `Test-*` names. Inside Claunes build a copy first with `scripts/build-app-copy.sh --adhoc`; never touch the running app.
The page's clipboard function is replaced before any click, so waldo's clipboard stays untouched. Define `E` again in each Bash call.

```sh
SCRATCH=$(mktemp -d); mkdir -p "$SCRATCH/alpha"; echo "$SCRATCH"
CLAUNES_HOME="$SCRATCH" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_APP="<bundle>" scripts/smoke.sh 9492   # TEST COPY banner; "app left running, pid N"
E() { node scripts/eval-window.mjs 9492 "$1"; }
W='new Promise(r => setTimeout(r, 1500))'
E "window.claunes.accounts.create({label:'Test-Link-Acc'}).then(a => (window.__acc = a.id))"
E "window.claunes.profiles.create({name:'Test-Link', color:'#336699', icon:'L', accountId: window.__acc}).then(p => (window.__p = p.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$SCRATCH/alpha'}).then(s => (window.__a = s.id))"
E "$W.then(() => { document.querySelector('.sp-session').click(); return 1 })"
E "window.__c=[]; Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:(t)=>{window.__c.push(t);return Promise.resolve()}}); window.__rc=(s)=>{const e=new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:innerWidth-5,clientY:innerHeight-5});document.querySelector(s).dispatchEvent(e);return e.defaultPrevented}; 1"
E "window.claunes.sessions.send(window.__a, '[w](https://a.test/x?b=1) [m](mailto:a@b.c)').then(() => $W).then(() => $W).then(() => document.querySelectorAll('.assistant a').length)"   # 2
```

- **S1** `E "(()=>{const p=window.__rc('.assistant a[target=_blank]');return $W.then(()=>{const r=document.querySelector('.sl-menu').getBoundingClientRect();return [p,document.querySelector('.sl-menu').textContent,r.right<=innerWidth,r.bottom<=innerHeight]})})()"` prints `[true,"Copy link",true,true]`.
- **S2** `E "document.querySelector('.sl-menu button').click(); new Promise(r=>setTimeout(r,200)).then(()=>[window.__c,document.querySelector('.sl-menu').textContent])"` prints `[["https://a.test/x?b=1"],"Copied"]`; then `E "$W.then(()=>document.querySelector('.sl-menu')===null)"` prints `true`.
- **S3** `E "[window.__rc('.assistant a.md-inert'),document.querySelector('.sl-menu')===null]"` prints `[false,true]`: no menu on `mailto:`.
- **S4** `E "window.__rc('.assistant a[target=_blank]'); $W.then(()=>{window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));return $W}).then(()=>document.querySelector('.sl-menu')===null)"` prints `true`.
- **S5** `E "window.claunes.sessions.send(window.__a, 'say link claunes://session/'+window.__a).then(() => $W).then(() => $W).then(() => {window.__rc('.assistant a.md-path');return $W}).then(() => {document.querySelector('.sl-menu button').click();return $W}).then(() => window.__c[1] === 'claunes://session/'+window.__a)"` prints `true`.

Then stop only the printed test copy: `kill <PID>`.

## Manual steps for waldo (after landing, not blocking)

- **M1** In the new build, right-click a web link in a reply, `Copy link`, and paste it in a browser. The only check of the real clipboard.

## User guide and changelog

`docs/user/sessions.md`: directly after the section `### Reuse a code block`, before `### Pick up a finished session later`:

```
### Copy a link

Right-click a web link or a session link in a reply and choose **Copy link**. The item reads `Copied` and the address is on your clipboard. Links to files have no such menu.
```

`CHANGELOG.md`, last line under `## Unreleased`:

```
- New: right-click a link in a reply and choose Copy link to put its address on the clipboard.
```

## Files

- New, owned: `src/renderer/src/chat/LinkMenu.tsx`, `tests/chatLinkMenu.test.ts`.
- Edits: `src/renderer/src/chat/Markdown.tsx` (`MdLink`, `MdCode`, one comment line, one import), `src/renderer/src/sessionLinks/openSessionLink.tsx`
  (one optional parameter), `docs/user/sessions.md`, `CHANGELOG.md`.
- Shared: `docs/slices/STATUS.md` and `docs/slices/README.md` (own rows); `README.md` (repo root), one paragraph directly after the one starting
  `Session links (slice 48)`: ``Copy link (slice 192): right-click a web link or a session link anywhere Markdown renders (replies, plan and question
  cards, the Archive, the Files preview) and choose `Copy link`; the item reads `Copied` and the menu closes. File links, `mailto:` and anchors have no
  menu. Try it in a test copy: send `[w](https://a.test)` to a session on the fake SDK and right-click the link in the reply.``

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass, the mutation fails test 1, the smoke prints the expected values, `STATUS.md` is updated,
`claunes-reviewer` returns LAND, then land with `Slice 192` in the commit title.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
