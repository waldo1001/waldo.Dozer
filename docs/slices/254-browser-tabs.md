---
slice: 254
title: Browser tabs
parts: 254a, 254b, 254c
depends:
notWith:
owns.254a: tests/browserTabs.test.ts, tests/browserTabsIpc.test.ts
edits.254a: src/main/browser/pages.ts, src/main/ipc/browser.ts, src/shared/contracts.ts, src/shared/browser.ts, tests/fakes/fakeBrowserHost.ts, tests/browserPages.test.ts, tests/browserIpc.test.ts, tests/browserShared.test.ts, docs/DEVELOPMENT.md
owns.254b: src/renderer/src/browser/BrowserTabStrip.tsx, src/renderer/src/browser/TabLimitBar.tsx, tests/browserTabStrip.test.ts
edits.254b: src/renderer/src/browser/BrowserTab.tsx, src/renderer/src/browser/BrowserWindowApp.tsx, src/renderer/src/browser/BrowserToolbar.tsx, src/renderer/src/browser/browser.css, tests/browserTabView.test.ts, tests/browserWindowApp.test.ts, tests/browserToolbarView.test.ts, docs/user/browser.md, CHANGELOG.md, docs/DEVELOPMENT.md
owns.254c: src/main/browser/toolset/tabs.ts, scripts/probe-browser-tabs.mjs, scripts/fixtures/browser-tabs/**, tests/browserTabTools.test.ts, tests/browserTabPopups.test.ts
edits.254c: src/main/browser/host.ts, src/main/browser/electronHost.ts, src/main/browser/pages.ts, src/main/browser/server.ts, src/main/browser/toolset/index.ts, src/main/browser/toolset/types.ts, src/shared/browser.ts, tests/fakes/fakeBrowserHost.ts, tests/browserPages.test.ts, tests/browserServer.test.ts, tests/browserToolset.test.ts, tests/browserShared.test.ts, tests/browserManager.test.ts, docs/user/browser.md, CHANGELOG.md, docs/SDK-FACTS.md, docs/DEVELOPMENT.md
---

# Slice 254: Browser tabs

Queued, released by waldo 2026-12-31. Depends on: nothing open (slice 112 and every browser slice after it are done). Decisions: 1270-1297 and 1315-1316 (slice 112) stand except where 2762-2775 (P1-P14 below, in order) revise
them: 1279 (multiple tabs were left out), 1284 and 1287 (the toolbar gets a tab strip above it) and 1285 (a popup loaded in the same page). 1271, 1277, 1280, 1281, 1295-1297
stand unchanged. Owns: see the frontmatter. Three parts, in this order, never in parallel: **254a** tabs in the main process, **254b** the tab strip in the panel and the
window, **254c** new tabs from pages plus Claude's four tab tools. After each part the app is coherent: after 254a nothing is visible, after 254b waldo has tabs, after 254c
pages and Claude have them too.

## Goal

A session's built-in browser has up to 8 tabs, so several web apps stay open at once. waldo opens one with `+`, picks one in a strip above the toolbar and closes one with its
`x`. A link or a sign-in window that asks for a new tab or window gets a real tab (today it replaces the page waldo was on, and a sign-in popup cannot answer its opener).
Claude gets four tools to list, switch, open and close tabs, and works in one tab at a time, marked in the strip.

Out of scope, by name (P9 rule 15, P5, P13): reordering tabs, keyboard shortcuts for tabs, tabs coming back after a restart of Dozer (decision 1280 stands), a window per tab
(P6: `Open in window` moves the whole browser), uploads, a `Leave this page?` question when a tab closes (P9 rule 7), `Tab n of m` lines in the answers of the existing tools
(P12), Codex and Copilot sessions (no browser), the kept logins (slice 253).

## Verified against the code (2026-12-31, 10c40fb)

"one-off" = a probe the spec session ran on 2026-12-31 (Electron 45.2.3, macOS arm64, hidden window, scratch `--user-data-dir`, only its own server on 127.0.0.1). It is not in
the repo: C0 turns it into `scripts/probe-browser-tabs.mjs`.

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `BrowserPages` holds exactly one `Page` per session | `src/main/browser/pages.ts:198` (`pages = new Map<SessionId, Page>()`), `:219` `peek`, `:224` `ensure` | A1: a session holds a list of tabs; `peek` and `ensure` keep their meaning for the tools (Claude's tab). |
| Notes for the model, waiting downloads and the placement live on the `Page` | `pages.ts:96` `notes`, `:98` `placement`, `:100` `pageHeight`, `:102` `downloads`; `:203` `carried` | A2: notes and downloads become the session's; `carried` goes away. |
| A popup is denied and its address loads in the same page | `src/main/browser/electronHost.ts:83-86`; `pages.ts:347-350` | C2 replaces both. Unchanged in 254a and 254b. |
| The toolbar IPC acts on the session's one page | `src/main/ipc/browser.ts:18-37`, `:53` | A5: on the shown tab. |
| `setBounds`, `popOut`, `bringBack` and `parkPanelPages` are keyed by session | `pages.ts:542`, `:585`, `:596`, `:577` | A4: they act on the shown tab of the session; the window holds the whole browser. |
| A download finds its page by the view, over every page | `pages.ts:619-620` | Works for any tab without change. |
| One tool action at a time per jar, with the holder page | `pages.ts:463-478` (`act`), `:481` (`takeTurn`) | Stays (P9 rule 11); the holder tells whose click opened a tab (C2.4). |
| The tools reach their page through `pages.ensure(sessionId)`, then `pages.act`, then `page.takeNotes()` | `src/main/browser/toolset/index.ts:35-56` | Existing tools need no change: `ensure` answers Claude's tab. |
| Tool names come from two lists; a read tool is in `allowedTools`, an action tool asks through the broker with a session grant only | `src/shared/browser.ts:7-8`; `src/main/sessions/manager.ts:2804`, `:2850-2853`; `src/main/browser/server.ts:42-44`, `:63-69` | C3: two names per list is the whole approval wiring (P4). `manager.ts` is not edited. |
| The fake SDK calls any browser handler by name: `browser call <tool> <json>` | `src/main/sessions/devFakeSdk.ts:692-715` | The smoke drives the new tools without editing the fake. |
| The panel and the window render `BrowserToolbar`, the bars and `BrowserSurface` from one `BrowserState` | `src/renderer/src/browser/BrowserTab.tsx:24-47`, `BrowserWindowApp.tsx:11-21` | B1: the strip goes above the toolbar in both. |
| `BrowserState` and `DozerApi['browser']` | `src/shared/contracts.ts:1211-1225`, `:1347-1362` | A3: add-only fields and four methods. |
| The renderer's methods need no list besides the contract: the group is registered from the handler object | `src/main/ipc/browser.ts:58-64`; `grep -rln dismissPasskeyHint src` lists only `contracts.ts`, `pages.ts`, `ipc/browser.ts` and two renderer files | A new method is a contract line and a handler. |
| A page can open a real second view: `setWindowOpenHandler` returning `{ action: 'allow', createWindow }` with `new WebContentsView({ webContents: options.webContents })` | one-off: the popup's title is `popup-opener-yes`, the opener got its `postMessage` (title `got:from-popup`), `popup.session === opener.session`, the popup sends the jar's cookies, `typeof require` and `typeof process` are `undefined`, `getLastWebPreferences()` is `sandbox: true, contextIsolation: true, nodeIntegration: false`, no preload; `electron.d.ts:21548` (`createWindow`), `:25649` (`webContents`) | C1: a new tab is safe in the same way as a page made by `create`. |
| With `{ action: 'deny' }` `window.open` returns `null` | one-off | Today a sign-in popup cannot answer its opener. |
| The debugger attaches to the adopted view at once, inside `createWindow`, before it loaded anything | one-off: `Runtime.enable` answered; `1+1` evaluated to 2 after the load | C2.3: no `about:blank` load first for a tab a page opened. |
| `window.open('')` followed by `w.location = url` reaches the handler with `about:blank` and then loads the address in the new view | one-off | C2.1 allows the empty page. |
| A popup can open a popup | one-off: third view, title `target-opener-yes` | The handler is set on every view, also an adopted one. |
| `<a target="_blank">`, with and without `rel="noopener"`, reaches the handler with `disposition: 'foreground-tab'`; the new page has no `window.opener` | one-off | A plain new-tab link becomes a tab too. |
| `window.close()` from the opener destroys the popup's `webContents` (`destroyed` fires) | one-off | C2.6: a tab can close itself. |
| Closing the opener destroys the popup unless `outlivesOpener: true` | one-off: destroyed `true` without it, `false` with it and the popup still answers | C1 sets `outlivesOpener: true` (P9 rule 9). |
| A new-tab link that turns into a download: the handler makes the view, `will-download` comes from that view, whose `getURL()` is `''` | one-off | C2.7 recognises the empty tab (P9 rule 6). |
| A download goes on after the view that started it closed | one-off: the view closed at 0 bytes received; the item ended `completed` with all 2,621,440 bytes | C2.7 may close the tab at once. |
| `sessionStorage` belongs to one view; a second view of the same jar and origin does not see it; cookies and `localStorage` are shared | one-off: second view reads `ss: null, ls: 'ls1'` | A site that keeps its login in `sessionStorage` asks again in a tab opened with `+`. The guide says nothing about it; it is a site matter. |
| `Runtime.evaluate` of `run_javascript` runs with `userGesture: true`; `click` sends real mouse events | `src/main/browser/evaluate.ts:15`; `src/main/browser/toolset/shared.ts:19-27` | Both can open a tab; the smoke uses `click`. |

## Behaviour

Words used below. **Tab**: one `Page` of a session, with its own view. **Shown tab**: the tab waldo sees. **Claude's tab**: the tab the tools work in. **The session's
browser**: the record that holds a session's tabs (A1).

### Part 254a: tabs in the main process

Nothing changes for the user in this part: no code opens a second tab yet. It makes the main process ready and keeps every existing test green.

#### A1. The session's browser (`src/main/browser/pages.ts`)

1. `BrowserPages` replaces `pages: Map<SessionId, Page>` by one record per session (name it `Tabs`; it is private to the file): `list: Page[]` in opening order, `shownId:
   number | null`, `claudeId: number | null`, `nextId: number` (starts at 1), `inWindow: boolean`, `surface: { host: 'panel' | 'window'; rect: BrowserBounds } | null`, `notes:
   string[]`, `downloads: TrackedDownload[]`, `saving: TrackedDownload[]`, `limitHint: boolean`, `jar: string`.
2. The record is made at the first `ensure`, `ensureShown` or `openTab` of a session and removed only by `close(sessionId)`. It stays when its last tab closes.
3. `Page` gains `readonly tabId: number` and `openerId: number | null` (null in 254a). A tab's number is `nextId++`: 1, 2, 3 in opening order, never reused while the record
   lives (P9 rule 1).
4. Invariant: `list` is empty exactly when `shownId` and `claudeId` are both null. The first tab of a session is both the shown tab and Claude's tab, whoever opened it.
5. `TAB_LIMIT = 8` (`src/shared/browser.ts`, P3). Tabs that are still starting count.
6. `ensure(sessionId)` (unchanged signature): Claude's tab; when the session has no tab it makes tab 1 exactly as `start` does today (parked, `about:blank`, the three CDP
   calls, the appearance). Two calls while tab 1 starts share one promise, as today. A session without an owner rejects with `NOT_AVAILABLE`, as today.
7. `peek(sessionId)`: Claude's tab, or undefined. `shown(sessionId)`: the shown tab, or undefined. `ensureShown(sessionId)`: the shown tab, made as tab 1 when there is none.
   `tabsOf(sessionId)`: a copy of `list`.
8. `openTab(sessionId, by)`: rejects with `new Error(TAB_LIMIT_TEXT)` at 8 tabs; else starts a tab like `ensure` does, appends it, makes it the shown tab (A4.3) and, when
   `by === 'claude'` or the list was empty, Claude's tab. Resolves with the page.
9. `selectTab(sessionId, tabId, by)`: throws `new Error('Unknown tab.')` when the session has no such tab. `by === 'user'`: the tab becomes the shown tab. `by === 'claude'`:
   it becomes Claude's tab and the shown tab (P1). Selecting the tab that already is selected does nothing and publishes nothing.
10. `closeTab(sessionId, tabId, by)` with `by: 'user' | 'claude' | 'page'`: throws `Unknown tab.` like A1.9. Otherwise, in this order:
    - the successor is chosen (P9 rule 5): the tab whose `tabId` equals the closing tab's `openerId` when it is still in `list`; else the tab after it in `list`; else the tab
      before it; else none;
    - the tab leaves `list`; its waiting loads end with `settleFailed('The page was closed.', '')`; its view is closed (`closeView`);
    - when it was the shown tab, the successor becomes the shown tab (A4.3), or `shownId` is null;
    - when it was Claude's tab, the successor becomes Claude's tab, or `claudeId` is null, and unless `by === 'claude'` the note of A2.3 is added;
    - when no tab is left and `inWindow` is true: `bringBack(sessionId)` (the window closes);
    - one `browser:state`.
    Closing never asks, also when the page asks to stay (P9 rule 7): `view.close()` does not wait for `beforeunload`.
11. A crashed tab (`gone`): `CRASH_NOTE` is added to the session's notes, then `closeTab(sessionId, tabId, 'page')`. When it was the last tab, only `CRASH_NOTE` is in the
    notes (the note of A2.3 is not added when no tab is left after a crash), so the next tool result reads as today.
12. `close(sessionId)`: every tab closes as today's one page does (waiting downloads cancelled and discarded, loads settled, views closed, the window closed), the record is
    removed, one `browser:state`. `closeAll()` as today.
13. Every place that today asks "is this still the session's page" (`this.pages.get(page.sessionId) !== page` in `gone`, `askLeave`, the download listeners, `finalize`,
    `changed`) asks instead whether the tab is still in its session's `list`; for a download, whether the record still exists.
14. `refreshAppearance()` and `parkPanelPages()` go over every tab of every session; `parkPanelPages` parks the shown tab of each session that is placed in the panel.

#### A2. Notes and downloads belong to the session

1. `page.notes`, `page.downloads` and `page.saving` are the arrays of the session's record (every tab of a session holds the same three arrays). `page.note(text)` and
   `page.takeNotes()` keep their signatures. So a note reaches Claude with its next tool result, whatever tab that runs on (P9 rule 12), and `carried` is removed.
2. A download waits in the session's list whichever tab started it. `closeTab` does not touch the session's downloads (P9 rule 13); `close(sessionId)` ends them as today.
   `answerDownload` and `state().downloads` read the session's list.
3. The note when Claude's tab closed and Claude did not close it: `Tab <n> was closed. You are now in tab <m>: <url>.` with the successor's `view.url()`, written
   `about:blank` when that is empty; or `Tab <n> was closed. No tabs are left.` Export both as one function `tabClosedNote(closed: number, now: { id: number; url: string } |
   null): string`.

#### A3. State and contract (`src/shared/contracts.ts`, add-only)

1. `BrowserState` gains `tabs?: BrowserTabInfo[]` and `tabLimitHint?: boolean`. `state(sessionId)` always fills both for a session with a record (`tabs: []` when it has no
   tab). A session without a record answers today's object plus `tabs: []` and `tabLimitHint: false`.
2. `tabs` is in `list` order: `{ id, title: view.title(), url, loading: view.loading(), shown, claude }`, `url` being `''` for `about:blank` as today.
3. `exists` is `list.length > 0`. `url`, `title`, `loading`, `canGoBack`, `canGoForward` and `passkeyHint` describe the shown tab. `placement` is `'window'` when `inWindow`,
   else the shown tab's own placement (`'panel'` or `'parked'`), else `'parked'`. `downloads` is the session's list, oldest first.
4. Events of a tab that is not the shown one (title, loading, navigation) publish too: the strip shows them. The throttle stays one `browser:state` per 100 ms per session.
5. `tabLabel(tab: { title: string; url: string }): string` in `src/shared/browser.ts` (P10): the title when it is not empty after `trim()`; else the `host` of the address
   when it parses; else `New tab`.

#### A4. Placement

1. `setBounds(sessionId, host, rect)` places the shown tab exactly as it places the page today, and answers the same five results. `'no-page'` when the session has no tab.
   `'elsewhere'` when `host === 'panel'` and `inWindow`, and when `host === 'window'` and not `inWindow`. A non-null rect that was accepted is kept in `surface`; a null rect
   sets `surface` to null.
2. Every tab that is not the shown tab is in the parking window at `parked(page)` and zoom 1, with `placement === 'parked'`.
3. Making another tab the shown tab: the old one parks (A4.2); the new one is placed with the kept `surface` through the same fit as A4.1 (`hostZoom`, `fitPage`), or parks
   when `surface` is null or the fit is null. Its `pageHeight` follows the fit, as today.
4. `popOut(sessionId)`: `ensureShown`, the window opens, `inWindow = true`, `surface = null`, the shown tab parks until the window's surface places it. `bringBack(sessionId)`:
   `inWindow = false`, `surface = null`, the shown tab parks, the window closes (P6: the whole browser moves; there is one window per session, as today).
5. `Page.placement` stays per tab (`clickAt`, `stayAsked`, `shownPagesOf` and the zoom rules read it unchanged). The `'window'` value of a page means: this is the shown tab and
   the browser is in its window.

#### A5. IPC (`src/main/ipc/browser.ts`)

1. `navigate`: `ensureShown`, then today's `userLoad`. `back`, `forward`, `reload`: on `shown(id)`. `dismissPasskeyHint`: the shown tab's hint.
2. New: `newTab(sessionId)` calls `openTab(id, 'user')` and resolves with nothing; at the limit it rejects with `TAB_LIMIT_TEXT`. `selectTab(sessionId, tabId)` and
   `closeTab(sessionId, tabId)` call the pages with `by: 'user'`. `dismissTabLimitHint(sessionId)` sets `limitHint` to false and publishes when it was true. `BrowserPages.flagTabLimit(sessionId)` is its counterpart (sets it to true and publishes when it was false; a session without a record: nothing); 254a only tests it, C2.2 calls it.
3. `tabId` must be a number that `Number.isSafeInteger` accepts and that is at least 1; anything else rejects with `Invalid tab.` before the pages are reached. `sessionId`
   goes through `parseId` as in every other method.

### Part 254b: the tab strip

#### B1. Where (`BrowserTab.tsx`, `BrowserWindowApp.tsx`)

1. `BrowserTabView` and `BrowserWindowAppView` render `<BrowserTabStrip>` as their first child, above `BrowserToolbar`, when `state.exists` (P7: always when the session has a
   page, also with one tab). Without a page there is no strip and the body says `NO_PAGE_TEXT` as today; the address field makes tab 1.
2. Under the toolbar, in this order: the passkey bar, the tab limit bar (B3), the download bar, the body.
3. `BrowserToolbar` gets `key={shownId}` (the id of the shown tab, `0` when none), so a draft address does not move to another tab, and a prop `notice?: string | null`: when
   its own `model.error` is null and `notice` is a string, the alert line (`.browser-error`, `role="alert"`) shows `notice`.

#### B2. The strip (`src/renderer/src/browser/BrowserTabStrip.tsx`)

1. `BrowserTabStripView({ tabs, onSelect, onClose, onNew })` is pure: a `div.browser-tabstrip` with `role="tablist"` and `aria-label="Browser tabs"`, one item per tab in
   `tabs` order, then the new-tab button.
2. An item is `div.browser-tabitem` (class `shown` added for the shown tab) holding:
   - a `button.browser-tabitem-main` with `role="tab"`, `aria-selected` true for the shown tab, `title` = the full label; inside it, for Claude's tab, first a
     `span.browser-tab-claude` with `title="Claude works in this tab"` and `aria-label="Claude works in this tab"` (a dot of 6 px, the accent colour, P10); then the label
     `tabLabel(tab)`. Clicking it calls `onSelect(tab.id)`.
   - a `button.browser-tabitem-close` with `title="Close tab"` and `aria-label="Close tab"`, an `x` icon of 10 px. Clicking it calls `onClose(tab.id)` and does not select.
3. The new-tab button: `button.browser-icon` with `title="New tab"` and `aria-label="New tab"`, a `+` icon of 14 px, after the last item. It is never disabled: at 8 tabs the
   click is refused by main (B2.5).
4. Layout (`browser.css`, appended): the strip is one row of 28 px, `display: flex`, `overflow-x: auto`, no wrapping; an item is `flex: 0 1 180px`, `min-width: 80px`, its
   label one line with an ellipsis; a tab that is loading shows its label in the muted text colour. Colours come from the theme variables the toolbar already uses; no new
   variable.
5. `BrowserTabStrip({ sessionId, tabs, onNotice })` wires it: `onSelect` → `api.browser.selectTab`, `onClose` → `api.browser.closeTab`, `onNew` → `api.browser.newTab`. A
   rejection of `newTab` calls `onNotice(message)` with the text after the `Error invoking remote method '...': Error: ` prefix (the `REMOTE_PREFIX` rule of
   `BrowserToolbar.tsx`; export it from there). A call that resolved, of any of the three, calls `onNotice(null)`. Rejections of `selectTab` and `closeTab` are ignored (the
   tab is gone already).
6. `LocalBrowserTab` and `BrowserWindowApp` hold the notice in a `useState<string | null>` and pass it to the views; the views pass it to `BrowserToolbar` as `notice`.
7. After `+`, the new tab is the shown tab (main does that); the strip scrolls it into view (`scrollIntoView({ block: 'nearest', inline: 'nearest' })` on the shown item
   whenever `shownId` changes).

#### B3. The tab limit bar (`src/renderer/src/browser/TabLimitBar.tsx`)

`TabLimitBar({ onDismiss })`: the shape of `PasskeyHintBar` (`div.browser-downloads`, `role="note"`, `aria-label="Tabs"`), the text `TAB_LIMIT_BAR_TEXT` and a `Dismiss`
button (`button small`). Shown when `state.tabLimitHint === true`; `Dismiss` calls `api.browser.dismissTabLimitHint(sessionId)`. Nothing sets the flag before 254c.

### Part 254c: new tabs from pages, and Claude's tools

#### C0. The probe (step 1, before any code of this part)

`scripts/probe-browser-tabs.mjs`, run as `npx electron scripts/probe-browser-tabs.mjs --user-data-dir="$(mktemp -d)"`, in the shape of `scripts/probe-browser-views.mjs`
(hidden window, only its own server on 127.0.0.1, one `ok` or `FAIL` line per check, `RESULT ok` and exit 0, or `RESULT FAIL` and 1). Every view is made as
`electronHost.ts` makes it. Checks, each one a row of the table above marked one-off:

| Check | Must be |
|---|---|
| N1 | `window.open(url)` with the handler of C1: a second view exists; its page has `window.opener`; the opener received its `postMessage`; same `Session` object; no `require`, no `process`; `getLastWebPreferences()` has `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false` and no `preload` |
| N2 | `debugger.attach('1.3')` and `Runtime.enable` inside `createWindow` answer within 4 s; `Runtime.evaluate` of `1+1` after the load gives 2 |
| N3 | `window.open('')` then `w.location = url`: the handler got `about:blank`; the new view ends on the address |
| N4 | a popup opens a popup: a third view |
| N5 | `<a target="_blank">` clicked (`element.click()` with a user gesture), with and without `rel="noopener"`: the handler is called, `disposition` is `foreground-tab` |
| N6 | the opener calls `w.close()`: the popup's `webContents` fires `destroyed` |
| N7 | the opener's view is closed: the popup made with `outlivesOpener: true` is not destroyed and still evaluates script |
| N8 | a `target="_blank"` link to a response with `Content-Disposition: attachment`: `will-download` comes from the new view and that view's `getURL()` is `''` |
| N9 | N8 with a slow response (40 chunks of 64 KB, one per 50 ms): the new view is closed 300 ms after `will-download`; the item ends `completed` with every byte |
| N10 | with `{ action: 'deny' }`: `window.open` returns `null` |

Record the results in `docs/SDK-FACTS.md` under `## Built-in browser (slice 254)`. A failing check: stop and report (README rule 4).

#### C1. The host (`src/main/browser/host.ts`, `electronHost.ts`)

1. `PageView` loses the event `popup` and gains:
   - `onTabAsked(decide: (url: string) => boolean): void`: `decide` is called at once, inside Electron's window open handler, with the address the page asked for. Exactly
     `true` opens a tab; anything else, or an exception, opens nothing. One function; a later call replaces it.
   - the event `tab-opened` with `(view: PageView, url: string)`: the page opened a tab; `view` is the new, adopted view (not yet in any window), `url` the address asked for.
   - the event `closed`: the view's `webContents` was destroyed.
2. `ElectronView`: the handler becomes: `decide(url) === true` → `{ action: 'allow', outlivesOpener: true, createWindow: (options) => ... }`, else `{ action: 'deny' }`.
   `createWindow` makes `new WebContentsView({ webContents: options.webContents })`, wraps it in an `ElectronView` with the opener's session id, registers it in the host's
   `views` map (so its downloads are found), emits `tab-opened` on the opener and returns the adopted `webContents`. No other option of `options` is used.
3. Every `ElectronView`, adopted or made by `create`, sets the same handlers in its constructor (window open, `will-prevent-unload`, `did-start-navigation`, the debugger
   messages) and emits `closed` from `webContents.on('destroyed')`.
4. `electronHost.ts` stays the only file that imports Electron's views; nothing of C1 is unit tested (the probe and the smoke are).

#### C2. Pages that open and close tabs (`src/main/browser/pages.ts`)

1. `wire(page)` sets `view.onTabAsked`. The answer is true only when the address is `''`, `about:blank` or one that `openableUrl` accepts with an `http:` or `https:`
   protocol (P9 rule 3), and the session has fewer than `TAB_LIMIT` tabs. Any other address: false, nothing else happens (as today for a popup that is not openable).
2. At the limit (P3, P9 rule 10): false, `flagTabLimit(sessionId)`, and when the new tab would have been Claude's (C2.4) the note `TAB_LIMIT_NOTE`. Nothing
   loads in the old tab instead.
3. On `tab-opened`: a `Page` with the next `tabId` and `openerId` = the opener's `tabId`; `wire` it; append it; place it in the parking window at `parked(page)`, zoom 1; make
   it the shown tab (A4.3); then, without loading `about:blank`, send `Runtime.enable`, `Page.enable`, `Emulation.setFocusEmulationEnabled { enabled: true }` and the
   appearance of the session (as `start` does). If one of those rejects, `closeTab(sessionId, tabId, 'page')`.
4. Whose tab it is (P2, P9 rule 4): Claude's when, at the moment `onTabAsked` is called, the turn of the opener's jar is running with the opener as its holder, or the opener's
   `lastActionAt` is at most `CLAUDE_TAB_WINDOW_MS = 2_000` ago. `act()` sets `page.lastActionAt = now()` in its `finally`. Otherwise the tab is waldo's.
5. Claude's: the new tab becomes Claude's tab too, and the session gets the note `A new tab opened: tab <n>, <url>. You are working in it now.` with the address asked for
   (`about:blank` for the empty one). Export it as `tabOpenedNote(id: number, url: string): string`. waldo's: Claude's tab does not change and there is no note.
6. On `closed` of a tab that is still in its session's list: `closeTab(sessionId, tabId, 'page')`. So a sign-in window that closes itself hands the shown tab, and Claude when
   it was there, back to the tab that opened it (P2).
7. A download whose tab has an `openerId` and whose `view.url()` is `''` or `about:blank` (P9 rule 6): the download is tracked as always, then
   `closeTab(sessionId, tabId, 'page')`. The download's own note (`A download of ... is waiting ...`) comes before the note of A2.3.
8. The will-leave guard, the stay rule (slice 148), the passkey hint and the console buffer apply to every tab, as `wire` gives them.
   Amended in the review of 254c: the guard never calls `stop()` inside `did-start-navigation` (that can crash the main process, `docs/SDK-FACTS.md`, slice 254); it
   does so in a later task, and only when main has heard of no newer main-frame navigation of the tab by then (one started a task later, or an app load right after,
   can still be lost with the blocked one; accepted). A blocked preview in a new tab leaves an empty `about:blank` tab.

#### C3. Claude's four tools (`src/main/browser/toolset/tabs.ts`)

1. `src/shared/browser.ts`: `BROWSER_READ_TOOLS` gains `'list_tabs'` and `'switch_tab'` at its end; `BROWSER_ACTION_TOOLS` gains `'new_tab'` and `'close_tab'` at its end
   (P4: the first two never ask, the last two ask `Allow once`, `Allow for this session`, `Deny` like every action tool; no lasting grant, decision 1281).
2. `toolset/types.ts`: `BrowserTool` becomes `PageTool | SessionTool`. `PageTool` is today's interface. `SessionTool` has `name`, `kind`, `description`, `schema` and
   `session(input: Record<string, unknown>, ctx: ToolContext): Promise<BrowserResult>`, and no `handle`. The fourteen existing tools are `PageTool`s unchanged.
3. `toolset/index.ts`: `BROWSER_TOOL_LIST` gets `listTabs, switchTab, newTab, closeTab` at its end. For a `SessionTool`, `run` calls `tool.session(args, { pages, sessionId })`
   with no `ensure`, no `act` and no effects; an exception is an error result; then the session's notes are appended as for every tool (`pages.peek(sessionId)?.takeNotes()`,
   or the record's notes when the session has no tab: add `pages.takeNotes(sessionId): string[]` for that and use it for both kinds of tool).
4. `list_tabs` (read), schema `{}`, description `List the tabs of this session's browser: number, title and address, and which one you are working in.` Answer:
   - no tab: `No tabs yet. navigate or new_tab opens one.`
   - else `Tabs (<count> of 8):` and one line per tab in `list` order: `<id>. <tabLabel> - <url>`, the url written `about:blank` when empty; then ` (you are here)` for
     Claude's tab; then ` (the user is looking at this one)` for the shown tab when it is not Claude's tab.
5. `switch_tab` (read), schema `{ tab: z.number().int().min(1) }`, description `Work in another tab of this session's browser; the user's Browser tab shows it too. tab: the
   number from list_tabs.` It calls `selectTab(sessionId, tab, 'claude')` and answers `Now in tab <id>: <tabLabel> - <url>`. No such tab: the error
   `There is no tab <n>. list_tabs shows the tabs.` An input without a valid `tab`: the same error with the value as given, or `?` when it is not a number.
6. `new_tab` (action), schema `{ url: z.string().optional() }`, description `Open a new tab in this session's browser and work in it. url: an http or https address to open
   there (optional; without it the tab is empty). A session has at most 8 tabs.` Order: a `url` that `openableUrl` refuses → the error
   `Only http and https addresses can be opened.` and no tab is made; then `openTab(sessionId, 'claude')`, whose limit rejection becomes the error `TAB_LIMIT_TOOL_TEXT`; then,
   with a `url`, the load of `navigate` inside the jar's turn: `pages.act(page, async () => loadOutcome(page, await page.load(() => void page.view.load(url), url)))`. The
   answer is `Opened tab <id>.`, and with a `url` a new line and the text of that outcome (its sign-in and passkey lines included); a failed load keeps the tab and is an error
   result with both lines.
7. `close_tab` (action), schema `{ tab: z.number().int().min(1).optional() }`, description `Close a tab of this session's browser; what is not saved on it is lost. tab: the
   number from list_tabs (optional; without it the tab you are working in).` No tab in the session: the error `No tabs yet. navigate or new_tab opens one.` No such tab: the
   error of C3.5. Else `closeTab(sessionId, id, 'claude')` and the answer: `Closed tab <id>.` when it was not Claude's tab; `Closed tab <id>. Now in tab <m>: <tabLabel> -
   <url>` when it was; `Closed tab <id>. No tabs are left.` when none is left.
8. None of the four takes the jar's turn except the load of `new_tab`.
9. `server.ts` registers them like the others (`read` or `act` by `kind`). `SESSION_TEXT` and `CHAT_TEXT` change as in Interfaces (P11).

## Interfaces

```ts
// src/shared/browser.ts (254a)
export const TAB_LIMIT = 8
export const TAB_LIMIT_TEXT = 'This session has 8 tabs, the most it can have. Close one first.'
export const TAB_LIMIT_BAR_TEXT = 'A page wanted to open a new tab, but this session already has 8. Close one first.'
export function tabLabel(tab: { title: string; url: string }): string

// src/shared/browser.ts (254c)
export const TAB_LIMIT_TOOL_TEXT = 'This session has 8 tabs, the most it can have. Close one with close_tab first.'
export const TAB_LIMIT_NOTE = 'The page wanted to open a new tab, but this session already has 8. Close one with close_tab first.'
export const BROWSER_READ_TOOLS = ['screenshot', 'read_page', 'read_console', 'wait_for', 'read_table', 'list_tabs', 'switch_tab'] as const
export const BROWSER_ACTION_TOOLS = ['navigate', 'go_back', 'go_forward', 'reload', 'click', 'type', 'press_key', 'scroll', 'run_javascript', 'new_tab', 'close_tab'] as const

// src/shared/contracts.ts (254a, add-only)
export interface BrowserTabInfo {
  id: number
  title: string
  /** '' for about:blank. */
  url: string
  loading: boolean
  /** The tab the user sees. */
  shown: boolean
  /** The tab Claude's tools work in. */
  claude: boolean
}
// in BrowserState:
  /** Slice 254: the tabs of the session, in opening order; [] when it has none. */
  tabs?: BrowserTabInfo[]
  /** Slice 254: a page asked for a ninth tab and the user has not dismissed the bar. */
  tabLimitHint?: boolean
// in DozerApi['browser']:
    /** Slice 254: a new empty tab, shown at once. Rejects with `This session has 8 tabs, the most it can have. Close one first.` at 8. */
    newTab(sessionId: SessionId): Promise<void>
    /** Slice 254: the tab the user sees. Claude's tab does not change. */
    selectTab(sessionId: SessionId, tabId: number): Promise<void>
    closeTab(sessionId: SessionId, tabId: number): Promise<void>
    dismissTabLimitHint(sessionId: SessionId): Promise<void>

// src/main/browser/pages.ts (254a)
export type TabActor = 'user' | 'claude' | 'page'
export function tabClosedNote(closed: number, now: { id: number; url: string } | null): string
// class Page: readonly tabId: number; openerId: number | null
// class BrowserPages:
shown(sessionId: SessionId): Page | undefined
ensureShown(sessionId: SessionId): Promise<Page>
tabsOf(sessionId: SessionId): Page[]
openTab(sessionId: SessionId, by: 'user' | 'claude'): Promise<Page>
selectTab(sessionId: SessionId, tabId: number, by: 'user' | 'claude'): Page
closeTab(sessionId: SessionId, tabId: number, by: TabActor): void
dismissTabLimitHint(sessionId: SessionId): void
flagTabLimit(sessionId: SessionId): void

// src/main/browser/pages.ts (254c)
export const CLAUDE_TAB_WINDOW_MS = 2_000
export function tabOpenedNote(id: number, url: string): string
// class Page: lastActionAt: number  (0 before its first action)
// class BrowserPages:
takeNotes(sessionId: SessionId): string[]
claudeTabId(sessionId: SessionId): number | null
shownTabId(sessionId: SessionId): number | null

// src/main/browser/host.ts (254c), in PageView
onTabAsked(decide: (url: string) => boolean): void
on(event: 'loaded' | 'failed' | 'navigated' | 'title' | 'loading' | 'console' | 'gone' | 'tab-opened' | 'closed' | 'will-leave' | 'zoom-changed', listener: (...args: any[]) => void): void

// src/main/browser/toolset/types.ts (254c)
interface ToolBase { name: string; kind: 'read' | 'action'; description: string; schema: z.ZodRawShape }
export interface PageTool extends ToolBase { queued?: false; effects?: true; handle(page: Page, input: Record<string, unknown>, ctx: ToolContext): Promise<BrowserResult> }
export interface SessionTool extends ToolBase { session(input: Record<string, unknown>, ctx: ToolContext): Promise<BrowserResult> }
export type BrowserTool = PageTool | SessionTool

// src/main/browser/toolset/tabs.ts (254c)
export const listTabs: SessionTool
export const switchTab: SessionTool
export const newTab: SessionTool
export const closeTab: SessionTool
```

The two server paragraphs (254c, P11), word for word; `FRAMES_TEXT` and the chat's download sentence follow as today:

```
This session has its own browser inside Dozer, with up to 8 tabs: each page is 1280 CSS px wide; its height follows the user's panel or window (400 to 1600), with the website logins of this profile. Your tools work in one tab at a time: list_tabs shows the tabs, switch_tab, new_tab and close_tab change them, and a link you click that opens a new tab moves you into it. The user sees the tab you work in in the Browser tab of the right panel and can click and type in it too. When a site needs a login or MFA, ask the user to do it there. Coordinates are CSS pixels of the page; call read_page or screenshot before you click.
```

```
This chat has its own browser inside Dozer, with up to 8 tabs: each page is 1280 CSS px wide; its height follows the user's panel or window (400 to 1600), with the website logins kept for the chats of this account. Your tools work in one tab at a time: list_tabs shows the tabs, switch_tab, new_tab and close_tab change them, and a link you click that opens a new tab moves you into it. The user sees the tab you work in in the Browser tab of the right panel and can click and type in it too. When a site needs a login or MFA, ask the user to do it there. Coordinates are CSS pixels of the page; call read_page or screenshot before you click.
```

## Decisions

Standing: 1271 and 1274 (the jar), 1277 (reading never asks, acting asks), 1280 (blank after a restart), 1281 (no lasting grant), 1284 (the first tool call opens the panel on
the Browser tab), 1295-1297 (one action per jar, 20 s, `read_console` outside the queue), 1610 (a session is offered only registered tools). Revised: 1279 (tabs were out),
1285 (a popup loaded in the same page), 1287 (the window's toolbar: it gets the strip too).

| # | Choice | waldo's answer (2026-12-31) |
|---|---|---|
| P1 | Which tab Claude's tools work in | Claude has its own tab, marked in the strip, and may switch tabs itself to move between web apps. waldo's click on a tab changes only what he sees; when Claude switches, the panel shows that tab. |
| P2 | A link or popup asks for a new tab | Who clicked goes along: the new tab always comes to the front; when Claude's click opened it Claude works on there and is told; when waldo's click did, Claude stays where it was. A popup that closes itself brings the earlier tab back. |
| P3 | How many tabs | 8 per session. A ninth is refused, with a message for waldo and for Claude; the existing tabs stay. |
| P4 | Approvals of the four tools | `list_tabs` and `switch_tab` never ask; `new_tab` and `close_tab` ask like every action tool. |
| P5 | After a restart of Dozer | Empty, as today (decision 1280): no tabs come back. |
| P6 | `Open in window` | The whole browser moves; the window has the same tab strip. One window per session stays. |
| P7 | When the strip shows | Always when the session has a page, also with one tab; `+` is in the strip. |
| P8 | The cut | Two slices: 253 (logins) and this one, in three parts after each other: a main, b strip, c new tabs from pages and Claude's tools. |
| P9 | Small rules, as approved in the question's preview (rules 1-15) | 1: 0 to 8 tabs, numbered in opening order, a number never reused in a session. 2: two markers, waldo's and Claude's; `switch_tab`, `new_tab` and a tab from Claude's own click move both. 3: a page may open a tab for an http or https address or an empty page that loads later; anything else is refused. 4: a new tab is Claude's when it opens during a tool action on the opener or within 2 s after one. 5: a closed tab's place goes to its opener, else the tab on its right, else on its left. 6: a new tab that only starts a download closes by itself. 7: closing a tab never asks. 8: closing the last tab leaves `No page yet.` 9: a tab stays when its opener closes. 10: at 8 a page's new tab is refused with a bar and a note; nothing loads in the old tab instead. 11: one tool action at a time per profile stays, also between tabs. 12: notes for Claude are per session. 13: downloads belong to the session. 14: `Open in window` takes the strip along. 15: out of scope as listed under Goal. |
| P10 | Texts waldo sees | The label rule (title, else host, else `New tab`), `Close tab`, `New tab`, a dot with `Claude works in this tab`, the two limit texts, the changelog lines and the guide lines, as approved in the question's preview (quoted in this spec). |
| P11 | Texts Claude sees | The four tools' answers and errors, the notes and the server paragraphs, as approved in the question's preview (quoted in this spec). |
| P12 | `Tab n of m` in `read_page` and `navigate` | No: the existing tools keep their answers. |
| P13 | A `Leave this page?` question when a tab closes | No (rule 7 as shown). |
| P14 | A site that signs out by itself, and logins per profile | Not this slice's concern; see slice 253, P2 and P3 (decisions 2756, 2757). |

## Tests (Red first)

Fake kit (`tests/fakes/fakeBrowserHost.ts`), 254a: `createBrowserKit`'s `viewOf(sessionId)` keeps meaning "the view of Claude's tab"; add `viewsOf(sessionId): FakeView[]`
(the views of the session's tabs, in `list` order). 254c: `FakeView` gets `onTabAsked`, `askTab(url): boolean` (calls the decide function as the real handler would; false
when there is none) and `openTab(url): FakeView | null` (calls `askTab`; on true makes a `FakeView` of the same owner, pushes it to the host's `views`, fires `tab-opened`
with it and the url, and returns it); `FakeView.close()` fires `closed` once; `FakeView.fire('popup', ...)` is gone.

### 254a

`tests/browserTabs.test.ts` (`createBrowserKit`):
- T1: `ensure('s1')`: `state('s1').tabs` is one tab `{ id: 1, shown: true, claude: true }`; `peek`, `shown` and `tabsOf('s1')[0]` are the same page; `page.tabId` is 1 and `page.openerId` is null.
- T2: `openTab('s1', 'user')` on a session without tabs gives tab 1, shown and Claude's; a second `openTab('s1', 'user')` gives tab 2 with `shown: true, claude: false` while tab 1 has `shown: false, claude: true`; `peek('s1').tabId` is 1.
- T3: `openTab('s1', 'claude')` after T1: tab 2 is shown and Claude's; `ensure('s1')` resolves with tab 2.
- T4: eight tabs, then `openTab('s1', 'user')` rejects with exactly `This session has 8 tabs, the most it can have. Close one first.` and the host made eight views. Two `openTab` calls started together at seven tabs: one resolves, one rejects.
- T5: `selectTab('s1', 1, 'user')` with Claude on tab 2: shown is 1, Claude's stays 2. `selectTab('s1', 1, 'claude')`: both are 1. `selectTab('s1', 9, 'user')` throws `Unknown tab.` Selecting the selected tab publishes no state (the `states` array does not grow after the timers ran).
- T6: tabs 1, 2, 3 with shown and Claude on 2; `closeTab('s1', 2, 'user')`: shown and Claude's are 3; the session's notes are `['Tab 2 was closed. You are now in tab 3: about:blank.']`; tab 2's view is `closed`. Then `closeTab('s1', 3, 'user')`: both are 1. A new tab after that has id 4, not 2.
- T7: the opener wins: tabs 1, 2, 3; set tab 3's `openerId` to 1 (assign the field; nothing sets it before 254c); with shown on 3, `closeTab('s1', 3, 'page')`: shown is 1, not 2.
- T8: `closeTab('s1', 2, 'claude')` with Claude on 2 adds no note; `closeTab` of a tab that is neither shown nor Claude's changes neither id and adds no note.
- T9: closing the last tab: `state('s1')` has `exists: false`, `tabs: []`, `url: ''`; the notes hold `Tab 1 was closed. No tabs are left.`; a following `ensure('s1')` makes tab 2 (not 1) and its `takeNotes()` returns that note once.
- T10: a crash of the only tab (`view.fire('gone')`): the notes are exactly `[CRASH_NOTE]` and the next `ensure` makes a new tab that carries it (the existing test `is closed, and the next tool result says so once` stays green). A crash of Claude's tab 2 of two: the notes are `[CRASH_NOTE, 'Tab 2 was closed. You are now in tab 1: about:blank.']`.
- T11: notes are the session's: `tabsOf('s1')[0].note('x')` then `tabsOf('s1')[1].takeNotes()` returns `['x']` and a second `takeNotes()` on either returns `[]`.
- T12: downloads are the session's: a download fired on tab 2's view (`downloadDirs: { s1: ... }`) is in `state('s1').downloads`; `closeTab('s1', 2, 'user')` leaves it there and does not cancel the item; `answerDownload('s1', id, 'refuse')` then cancels it; `close('s1')` with one waiting cancels it.
- T13: placement: `setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })` places tab 1 in `main`; `openTab('s1', 'user')`: tab 1's last placement is `parking` 1280 wide at zoom 1 with `placement === 'parked'`, tab 2's is `main` with the same rect and zoom as tab 1 had; `selectTab('s1', 1, 'user')` swaps them back.
- T14: `setBounds('s1', 'panel', null)` then `openTab`: the new tab parks (no kept surface) and the next non-null `setBounds` places it.
- T15: `popOut('s1')` with two tabs: `state.placement` is `window`, the panel's `setBounds` answers `elsewhere`, a window `setBounds` places the shown tab in `own`; `selectTab` to the other tab places that one in `own` and parks the first; `bringBack` parks the shown tab and `state.placement` is `parked`. Closing the last tab while in the window closes the window (`window.close` was called for `s1`).
- T16: state follows the shown tab: tab 1 on `https://a.example/`, tab 2 shown on `https://b.example/` with `back = true`: `state.url` is `https://b.example/`, `canGoBack` true; `tabs[0].url` is `https://a.example/`. A title change of tab 1 (not shown) publishes one `browser:state` whose `tabs[0].title` is the new title.
- T17: `close('s1')` with three tabs closes three views and publishes a state with `exists: false`; a second `close` does nothing; `closeAll()` closes the tabs of two sessions.
- T18: `tabClosedNote(3, { id: 1, url: 'https://a.example/' })` is `Tab 3 was closed. You are now in tab 1: https://a.example/.`; `tabClosedNote(3, { id: 1, url: '' })` ends `tab 1: about:blank.`; `tabClosedNote(3, null)` is `Tab 3 was closed. No tabs are left.`

`tests/browserShared.test.ts` (add): T19: `tabLabel({ title: ' Moore You ', url: 'https://x.example/a' })` is `Moore You`; `{ title: '', url: 'https://x.example:8443/a' }` gives `x.example:8443`; `{ title: '  ', url: '' }` and `{ title: '', url: 'not a url' }` give `New tab`. `TAB_LIMIT` is 8.

`tests/browserTabsIpc.test.ts` (`browserHandlers` over the kit):
- T20: `newTab('s1')` twice gives two tabs, the second shown; at eight it rejects with `TAB_LIMIT_TEXT`.
- T21: `selectTab('s1', 1)` and `closeTab('s1', 2)` reach the pages with `by: 'user'` (Claude's tab does not move on select). A `tabId` of `0`, `-1`, `1.5`, `'1'`, `null` and `Number.MAX_SAFE_INTEGER + 1` each reject with `Invalid tab.` and the pages are untouched; an unknown tab rejects with `Unknown tab.`
- T22: `navigate`, `back`, `forward` and `reload` act on the shown tab, not on Claude's: with Claude on 1 and shown on 2, `navigate('s1', 'b.example')` loads `https://b.example/` in tab 2's view and nothing in tab 1's.
- T23: `dismissTabLimitHint('s1')` on a session with the hint set (`pages.flagTabLimit('s1')`) publishes one state with `tabLimitHint: false`; without the hint it publishes nothing; a bad session id is refused by `parseId`.
- `tests/browserIpc.test.ts`: `registers the ten methods of the group` becomes fourteen, with the four new names.

`tests/browserPages.test.ts`: the existing cases stay green; where one reads `pages.state('s1')` with `toEqual`, add `tabs` and `tabLimitHint` to the expected object.

**Mutation 254a (required):** in `closeTab`, always pick the tab after the closing one as the successor (ignore `openerId`): T7 must fail. Run the suite red, restore, green.

### 254b

`tests/browserTabStrip.test.ts` (`renderToStaticMarkup` and, for clicks, the helper the other browser view tests use):
- T30: two tabs `[{ id: 1, title: 'Moore You', url: 'https://client.example.be/', loading: false, shown: false, claude: true }, { id: 2, title: '', url: 'https://my.example.com/x', loading: false, shown: true, claude: false }]`: the markup has `role="tablist"`, two `role="tab"` buttons with the labels `Moore You` and `my.example.com` in that order, `aria-selected="true"` only on the second, the class `shown` only on the second item, exactly one `Claude works in this tab` marker and it is inside the first item, two `Close tab` buttons and one `New tab` button after them.
- T31: a tab with no title and no url is labelled `New tab`.
- T32: clicking a tab's main button calls `onSelect` with its id and not `onClose`; clicking its close button calls `onClose` with its id and not `onSelect`; clicking `New tab` calls `onNew`.
- T33: `BrowserTabStrip` with a mocked `api.browser`: select, close and new call `selectTab('s1', 2)`, `closeTab('s1', 2)` and `newTab('s1')`; a `newTab` that rejects with `Error invoking remote method 'browser:newTab': Error: This session has 8 tabs, the most it can have. Close one first.` calls `onNotice` with `This session has 8 tabs, the most it can have. Close one first.`; a `newTab` that resolves calls `onNotice(null)`.

`tests/browserTabView.test.ts` and `tests/browserWindowApp.test.ts` (add):
- T34: with `exists: true` and one tab, the strip is in the markup and comes before the toolbar (the index of `role="tablist"` is lower than that of `aria-label="Address"`), in the tab view and in the window view.
- T35: with `exists: false` there is no `role="tablist"` and the note `NO_PAGE_TEXT` shows.
- T36: `tabLimitHint: true` shows `A page wanted to open a new tab, but this session already has 8. Close one first.` with a `Dismiss` button that calls `dismissTabLimitHint` for the session; `false` and absent show no such text. The bar sits after the passkey bar and before the download bar when all three show.

`tests/browserToolbarView.test.ts` (add): T37: `notice="x"` with no error of its own shows one `role="alert"` with `x`; an address error of its own wins over the notice; no notice and no error shows no alert.

**Mutation 254b (required):** in `BrowserTabStripView`, call `onSelect` from the close button as well: T32 must fail.

### 254c

`tests/browserTabPopups.test.ts` (`createBrowserKit`):
- T40: `viewOf('s1').askTab('https://a.example/x')` is true; `askTab('')` and `askTab('about:blank')` are true; `askTab('file:///etc/hosts')`, `askTab('javascript:alert(1)')` and `askTab('data:text/html,x')` are false and change no state.
- T41: `openTab('https://a.example/x')` from waldo (no tool action running): a tab 2 with `openerId` 1, shown; Claude's tab stays 1; no note. The new view's `sent` starts with `Runtime.enable`, `Page.enable`, `Emulation.setFocusEmulationEnabled` and its `loads` is `[]` (no `about:blank`).
- T42: the same from inside `pages.act(page1, async () => { viewOf('s1').openTab('https://a.example/x') })`: tab 2 is shown and Claude's; the notes are `['A new tab opened: tab 2, https://a.example/x. You are working in it now.']`.
- T43: with a fake clock: an action on tab 1 ends at t; `openTab` at t + 2,000 ms is Claude's; at t + 2,001 ms it is waldo's.
- T44: at eight tabs `askTab('https://a.example/')` is false, `state.tabLimitHint` is true, no view was made and tab 1's `loads` did not grow; from inside an action the notes hold `TAB_LIMIT_NOTE`, from waldo they hold nothing.
- T45: a tab opened by Claude's click then closes itself (`view.close()` fires `closed`): shown and Claude's are back on tab 1 and the notes end with `Tab 2 was closed. You are now in tab 1: about:blank.` A `closed` of a tab already removed by `closeTab` does nothing.
- T46: the opener closes: `closeTab('s1', 1, 'user')` with tab 2 opened by it: tab 2 stays, is shown, and its view is not closed.
- T47: a download from a tab with an opener and an empty address (`downloadDirs` set): the download is in `state.downloads`, the tab is closed, shown is the opener; the notes are the download's note followed, when it was Claude's tab, by `Tab 2 was closed. You are now in tab 1: ...`. A download from a tab with an opener that shows `https://a.example/` does not close the tab. A download from tab 1 (no opener, `about:blank`) does not close it.
- T48: a start-up call that rejects on the adopted view (`answers.set('Page.enable', () => { throw new Error('no') })` on the next view the host makes): the tab is closed again and the shown tab is the opener.
- T49: `tabOpenedNote(3, '')` is `A new tab opened: tab 3, about:blank. You are working in it now.`

`tests/browserTabTools.test.ts` (`browserTools(pages, 's1')` over the kit):
- T50: `list_tabs` on a new session: `No tabs yet. navigate or new_tab opens one.`, not an error, and no view was made.
- T51: tabs 1 (`Moore You`, `https://client.example.be/x`, Claude's) and 2 (title empty, `https://my.example.com/`, shown): `list_tabs` answers exactly `Tabs (2 of 8):\n1. Moore You - https://client.example.be/x (you are here)\n2. my.example.com - https://my.example.com/ (the user is looking at this one)`. With both markers on tab 1 the line ends ` (you are here)` only. An empty tab reads `New tab - about:blank`.
- T52: `switch_tab { tab: 2 }`: `Now in tab 2: my.example.com - https://my.example.com/`; Claude's and shown are 2; no jar turn was taken (a held turn of the jar does not delay it). `switch_tab { tab: 5 }`: the error `There is no tab 5. list_tabs shows the tabs.` `switch_tab {}` and `{ tab: 'x' }`: the error `There is no tab ?. list_tabs shows the tabs.`
- T53: `new_tab {}`: `Opened tab 2.`; the tab is shown and Claude's and loaded nothing but `about:blank`. `new_tab { url: 'a.example' }`: `Opened tab 3.\nOpened https://a.example/\nTitle: ...`. `new_tab { url: 'file:///etc/hosts' }`: the error `Only http and https addresses can be opened.` and no tab. A load that fails: an error result that starts `Opened tab 4.\nCould not open `; tab 4 exists.
- T54: `new_tab` on a session without tabs gives `Opened tab 1.` and one view. At eight tabs: the error `This session has 8 tabs, the most it can have. Close one with close_tab first.`
- T55: `close_tab {}` with Claude on 2 of two: `Closed tab 2. Now in tab 1: Moore You - https://client.example.be/x`; no note was added. `close_tab { tab: 1 }` with Claude on 2: `Closed tab 1.` `close_tab {}` on the last tab: `Closed tab 1. No tabs are left.` `close_tab {}` with no tab: the error `No tabs yet. navigate or new_tab opens one.` `close_tab { tab: 9 }`: `There is no tab 9. list_tabs shows the tabs.`
- T56: notes reach a session tool: a note added to the session, then `list_tabs`: the answer ends with `\n\nNote: <text>` once.
- T57: an existing page tool follows Claude's tab: after `switch_tab { tab: 2 }`, `navigate { url: 'b.example' }` loads in tab 2's view.

`tests/browserToolset.test.ts` and `tests/browserServer.test.ts`: "fourteen" becomes eighteen in the three cases that count tools and handlers; T1's ordered list ends with `list_tabs`, `switch_tab`, `new_tab`, `close_tab` with kinds `read`, `read`, `action`, `action`; the server paragraphs match the two texts of Interfaces word for word (the case `names the 1280 CSS px width` stays green). `tests/browserShared.test.ts`: the two name lists as in Interfaces. `tests/browserPages.test.ts`: the case `T10: a popup loads in the same page` is replaced by T40 and T41 (delete it there). `tests/browserManager.test.ts`: where a case lists or counts the read or action tool names, it follows the two lists of Interfaces; no other change.

**Mutation 254c (required):** in C2.4, treat every new tab as waldo's (never Claude's): T42 and T43 must fail.

## Smoke

Each part: `npm test`, `npm run typecheck`, `npm run build`, then a test copy (scratch folders only, no real account, `Test-*` profiles, the fake SDK, port 9333; stop only the
smoke's own pid and the http server it started). Read the window with `node scripts/read-window.mjs 9333`, change it with `node scripts/eval-window.mjs 9333 '<expression>'`.

```
scripts/build-app-copy.sh --adhoc
H="$(mktemp -d)"
DOZER_HOME="$H" DOZER_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_APP="<that bundle>" scripts/smoke.sh 9333
```

**254a** (a profile `Test-Tabs` on a `Test-*` account of the scratch home, one session on it; `<id>` is its session id):
1. `browser call navigate {"url":"http://127.0.0.1:9333/json/version"}` answers `Opened ...` (any local page will do; this one is the copy's own debugging port).
2. `node scripts/eval-window.mjs 9333 'window.dozer.browser.state("<id>").then(s => s.tabs)'` prints one tab with `id: 1, shown: true, claude: true`.
3. `window.dozer.browser.newTab("<id>")`, then the state: two tabs, the second `shown: true, claude: false`; the Browser tab of the panel shows an empty page.
4. `window.dozer.browser.selectTab("<id>", 1)`: the panel shows the first page again. `window.dozer.browser.closeTab("<id>", 2)`: one tab.
5. Seven more `newTab` calls resolve; the next one rejects with a message that ends `This session has 8 tabs, the most it can have. Close one first.`

**254b** (same set-up):
1. After the first `browser call navigate ...` the panel shows a strip with one tab and a `+` above the toolbar.
2. Click `+` (through `eval-window`: `document.querySelector('[aria-label="New tab"]').click()`): a second tab labelled `New tab`, selected; the address field is empty.
3. Type an address of a local page in the address field and press Enter: the second tab's label becomes that page's title or host; the first tab keeps its own.
4. Click the first tab: the page and the address change back; the dot stays on tab 1 (Claude's).
5. Click the `x` of tab 2: one tab left. Click the `x` of tab 1: `No page yet. Type an address above, or ask Claude to open one.` and no strip.
6. `Open in window`: the window shows the same strip; `Back to panel` brings it back.
7. Open eight tabs with `+`; the ninth click shows `This session has 8 tabs, the most it can have. Close one first.` under the toolbar.

**254c**: step 0 is the probe: `npx electron scripts/probe-browser-tabs.mjs --user-data-dir="$(mktemp -d)"` prints `RESULT ok`, exit code 0. Fixtures in
`scripts/fixtures/browser-tabs/`: `opener.html` (title `opener`; a button `#popup` that runs `window.open('popup.html')`; a link `#blank` with `target="_blank"` to
`other.html`; a listener that sets the title to `got:` plus the data of a `message` event), `popup.html` (title `popup`; posts `hello` to `window.opener`; a button `#done`
that runs `window.close()`), `other.html` (title `other`). Serve them with `python3 -m http.server 8768 --bind 127.0.0.1 --directory scripts/fixtures/browser-tabs &`.
1. `browser call navigate {"url":"http://127.0.0.1:8768/opener.html"}`, `browser call read_page {}` to get the element numbers, then `browser call click {"element":<n of #popup>}`: the answer ends with `Note: A new tab opened: tab 2, http://127.0.0.1:8768/popup.html. You are working in it now.`; the strip shows two tabs with the dot on the second.
2. `browser call list_tabs {}`: `Tabs (2 of 8):`, `1. got:hello - ...opener.html` and `2. popup - ...popup.html (you are here)`: the popup reached its opener.
3. `browser call click {"element":<n of #done>}` in tab 2 (after a `read_page`): the strip shows one tab again; the next tool answer carries `Note: Tab 2 was closed. You are now in tab 1: http://127.0.0.1:8768/opener.html.`
4. `browser call click {"element":<n of #blank>}` (after a `read_page`): the answer ends with `Note: A new tab opened: tab 3, http://127.0.0.1:8768/other.html. You are working in it now.` and `browser call list_tabs {}` shows `3. other - ...other.html (you are here)`. (A click by waldo himself is in the manual steps: a test copy's page is a native view that the debugging port of the window cannot click.)
5. `browser call switch_tab {"tab":1}`: `Now in tab 1: ...`; the panel shows the opener. `browser call new_tab {"url":"http://127.0.0.1:8768/other.html"}`: `Opened tab 4.` and `Opened http://127.0.0.1:8768/other.html`. `browser call close_tab {}`: `Closed tab 4. Now in tab ...`.
6. `browser call switch_tab {"tab":99}`: `There is no tab 99. list_tabs shows the tabs.`

### Manual steps for waldo

Not blocking. After the deploy that has 254c: (1) in the Browser tab open two web apps you use in two tabs, ask Claude to read something in the second and then the first, and
watch the dot and the panel follow; (2) click a link that opens a new tab yourself and check that Claude's dot stays where it was; (3) try one site whose sign-in opens a
separate window (a `Sign in with Microsoft` or `Sign in with Google` button) and tell me whether the window closes and the first tab ends signed in.

## User guide and changelog

**254a:** Nothing visible to the user. (No guide or changelog edit.)

**254b:**
- `docs/user/browser.md`, `## What it is`: the first sentence `Every Claude session and plain chat gets a browser page of its own.` becomes `Every Claude session and plain chat gets a browser of its own, with tabs.`
- `docs/user/browser.md`, `## How to use it`: a new step after step 2 (the toolbar), and the later steps move down one number:
  `The strip above the toolbar shows the tabs of this session, at most 8. **+** opens a new one, **x** closes one. A dot marks the tab Claude works in; clicking another tab only changes what you see.`
- `docs/user/browser.md`, `## Limits`, two new lines after the first:
  `- At most 8 tabs per session. Closing a tab never asks, also when the page has unsaved work.`
  `- Tabs are not kept over a restart of Dozer; your logins are.`
  And the last line `The browser exists while the session does: it closes when you mark the session Done or quit Dozer.` stays.
- `CHANGELOG.md`, under `## Unreleased`: `- The built-in browser has tabs: keep several web apps open in one session, and open a new one with +.`

**254c:**
- `docs/user/browser.md`, the step added by 254b gets one more sentence at its end: ` When Claude switches tabs, the panel follows it.` And a new step right after it:
  `A link or a sign-in window that asks for a new tab gets one, in front. When your own click opened it, Claude stays in its tab; when Claude's click did, Claude works on in the new tab.`
- `docs/user/browser.md`, `## What it is`: in the list of what Claude's tools can do, after `read a table`, add `, open, switch and close tabs`.
- `CHANGELOG.md`, under `## Unreleased`: the line of 254b gets a second sentence, so it reads
  `- The built-in browser has tabs: keep several web apps open in one session, and open a new one with +. Links and sign-in windows that ask for a new tab now get one.`
  and a new line after it: `- Claude can open, switch and close browser tabs, so it can work in several web apps in one task.`
  If 254b's line was already released under a version heading, leave it there and add both sentences of 254c as new lines under `## Unreleased`.

## Files

**254a.** Owned: `tests/browserTabs.test.ts`, `tests/browserTabsIpc.test.ts`. Edited, one concern each: `src/main/browser/pages.ts` (A1, A2, A3.1-A3.4, A4),
`src/main/ipc/browser.ts` (A5), `src/shared/contracts.ts` (add-only: `BrowserTabInfo`, two `BrowserState` fields, four methods), `src/shared/browser.ts` (`TAB_LIMIT`, the two
texts, `tabLabel`), `tests/fakes/fakeBrowserHost.ts` (`viewsOf`), `tests/browserPages.test.ts`, `tests/browserIpc.test.ts`, `tests/browserShared.test.ts`,
`docs/DEVELOPMENT.md` (one paragraph `Built-in browser, tabs (slice 254a, ...)`).

**254b.** Owned: `src/renderer/src/browser/BrowserTabStrip.tsx`, `src/renderer/src/browser/TabLimitBar.tsx`, `tests/browserTabStrip.test.ts`. Edited:
`src/renderer/src/browser/BrowserTab.tsx` and `BrowserWindowApp.tsx` (B1, the notice state), `BrowserToolbar.tsx` (the `notice` prop, `REMOTE_PREFIX` exported),
`browser.css` (appended rules only), the three renderer tests named above, `docs/user/browser.md`, `CHANGELOG.md`, `docs/DEVELOPMENT.md`.

**254c.** Owned: `src/main/browser/toolset/tabs.ts`, `scripts/probe-browser-tabs.mjs`, `scripts/fixtures/browser-tabs/**`, `tests/browserTabTools.test.ts`,
`tests/browserTabPopups.test.ts`. Edited: `src/main/browser/host.ts` and `electronHost.ts` (C1), `pages.ts` (C2, `lastActionAt`, `takeNotes`, the two id getters),
`server.ts` (the two paragraphs), `toolset/index.ts` and `toolset/types.ts` (C3.2, C3.3), `src/shared/browser.ts` (the two lists, two texts),
`tests/fakes/fakeBrowserHost.ts`, `tests/browserPages.test.ts`, `tests/browserServer.test.ts`, `tests/browserToolset.test.ts`, `tests/browserShared.test.ts`, `tests/browserManager.test.ts`,
`docs/user/browser.md`, `CHANGELOG.md`, `docs/SDK-FACTS.md` (C0), `docs/DEVELOPMENT.md`.

Not edited by any part: `src/main/sessions/manager.ts`, `src/main/sessions/devFakeSdk.ts`, `src/preload/**`, `src/main/browser/instance.ts`, `src/main/browser/window.ts`.
If a part seems to need one of them, stop and report.

Shared one-liners: `docs/slices/STATUS.md` (the row of the part), `docs/slices/README.md` (the table row, once).

## Done when

Per part: README rules 1-5; `npm test`, `npm run typecheck`, `npm run build`; the part's mutation ran red then green; the part's smoke passed (254c: the probe passed and its
results are in `docs/SDK-FACTS.md`); the STATUS row of the part is `done`; the review by `dozer-reviewer` returned LAND; then land on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (C0 is step 1 of 254c; 254a and 254b need no new Electron behaviour.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
