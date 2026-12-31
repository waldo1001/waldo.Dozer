---
slice: 112
title: Built-in browser
parts: 112a, 112b, 112c
depends: 111
notWith: 63, 64
owns.112a: src/shared/browser.ts, src/main/browser/jar.ts, src/main/browser/host.ts, src/main/browser/electronHost.ts, src/main/browser/pages.ts, src/main/browser/tools.ts, src/main/browser/server.ts, src/main/browser/downloads.ts, src/main/browser/instance.ts, src/main/ipc/browser.ts, scripts/probe-browser-views.mjs, tests/browserShared.test.ts, tests/browserJar.test.ts, tests/browserPages.test.ts, tests/browserTools.test.ts, tests/browserDownloads.test.ts, tests/browserServer.test.ts, tests/browserManager.test.ts, tests/browserIpc.test.ts, tests/profilesBrowser.test.ts, tests/fakes/fakeBrowserHost.ts
edits.112a: src/shared/contracts.ts, src/shared/ipc.ts, src/main/ipc/index.ts, src/main/ipc/profiles.ts, src/main/profiles/store.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/sessions/devFakeSdk.ts, src/main/index.ts, CLAUDE.md, docs/SDK-FACTS.md, docs/slices/STATUS.md, README.md
owns.112b: src/renderer/src/browser/browserModel.ts, src/renderer/src/browser/BrowserTab.tsx, src/renderer/src/browser/BrowserToolbar.tsx, src/renderer/src/browser/BrowserSurface.tsx, src/renderer/src/browser/DownloadBar.tsx, src/renderer/src/browser/useBrowser.ts, src/renderer/src/browser/browser.css, tests/browserModel.test.ts, tests/browserTabView.test.ts, tests/browserToolbarView.test.ts, tests/browserPanelTabs.test.ts, tests/profileFormBrowser.test.ts
edits.112b: src/renderer/src/panel/panelState.ts, src/renderer/src/panel/RightPanel.tsx, src/renderer/src/overview/SessionView.tsx, src/renderer/src/profiles/ProfileForm.tsx, src/renderer/src/profiles/ProfileScreen.tsx, src/renderer/src/profiles/validation.ts, src/renderer/src/accounts/provider.ts, tests/panelState.test.ts, src/main/browser/pages.ts, src/main/browser/tools.ts, scripts/probe-browser-views.mjs, tests/fakes/fakeBrowserHost.ts, tests/browserPages.test.ts, tests/browserTools.test.ts, docs/SDK-FACTS.md, docs/slices/STATUS.md, README.md
owns.112c: src/main/browser/window.ts, src/renderer/src/browser/BrowserWindowApp.tsx, tests/browserWindow.test.ts, tests/browserWindowApp.test.ts
edits.112c: src/main/browser/pages.ts, src/main/browser/instance.ts, src/main/ipc/browser.ts, src/shared/contracts.ts, src/renderer/src/main.tsx, src/renderer/src/browser/BrowserTab.tsx, src/renderer/src/browser/BrowserToolbar.tsx, src/renderer/src/browser/useBrowser.ts, src/renderer/src/browser/browserModel.ts, tests/browserPages.test.ts, tests/browserTabView.test.ts, docs/slices/STATUS.md, README.md
---

# Slice 112: Built-in browser

`queued`, released by waldo 2026-11-26. Depends on: 111 (done; the session grant of a connector tool). Decisions: 80, 606-617 and 618-622 stand; 1270-1291 (P1-P22 below, in order) add to them and
revise 619-620 (the "no browser tools" note is no longer sent to a session that has the built-in browser). Owns: see the frontmatter. Parts 112a, then 112b, then 112c;
never two of them in parallel. Never in parallel with a slice that edits `src/main/sessions/chrome.ts` or the Chrome lines of `manager.ts` `launch()` (63, 64).

## Goal

Every Claude session and every plain chat gets a browser of its own inside Claunes: one page per session, driven by the model through twelve tools of an in-process
MCP server `claunes-browser`, and visible to waldo in a new right-panel tab "Browser" that can be opened in its own window. Website logins are kept per profile (per
account for chats). Nothing of it depends on a Claude login, the Claude in Chrome extension or Chrome, so two chats on two subscriptions (Dynex and iFacto) work in a
browser at the same time.

Out of scope, by name: Codex and Copilot sessions; more than one page (tab) per session; file uploads; site permission prompts (camera, microphone, location,
notifications: all denied); a "clear website data" button; a network log tool, GIF recording, window resize and the other ten tools of Claude in Chrome; search from the
address field; restoring the open address after a restart; any change to the Claude in Chrome switch, `--chrome` or the texts of slice 63; showing a screenshot as a
picture in the chat (a tool result shows `[image]`, as today); "Always allow on <account>" for browser tools; Google sign-in inside the built-in browser (Google refuses
embedded browsers).

## Verified against the code (2026-11-26, 56c0663) and by probe

Probe = `scripts/probe-browser-views.mjs`, run by the spec session on 2026-11-26 with `npx electron scripts/probe-browser-views.mjs --user-data-dir=$(mktemp -d)
--focus-emulation --raf-wait` (Electron 45.2.3, Chrome 156.0.8078.80, macOS, hidden window, pages of its own server on 127.0.0.1 only): 30 of 30 checks.

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Two `WebContentsView`s on different partitions, driven at the same time over `webContents.debugger` (CDP 1.3), each navigate, click, type, screenshot, read the accessibility tree and the console of their own page; each sees only its own cookie (`who=A`, `who=B`); a third view on A's partition sees A's cookie | probe, checks "A: ...", "B: ...", "control: a view on the same partition shares the jar" | The whole slice. A jar is a partition; a page is a view. No Claude login is involved anywhere. |
| The embedded page has no `require`, no `process`, no `window.claunes` with `sandbox: true, contextIsolation: true, nodeIntegration: false` and no preload | probe, "control: no Node, no app bridge in the page" | B2.2 fixes these `webPreferences`; the view never gets the preload. |
| A CDP command sent to a view that never loaded anything does not answer (`Runtime.enable` timed out after 10 s) | probe, first run | B2.3: `loadURL('about:blank')` before `debugger.attach`. |
| In a hidden window CDP clicks and typing reach nothing unless `Emulation.setFocusEmulationEnabled { enabled: true }` was sent; with it 30 of 30, five runs in a row | probe without and with `--focus-emulation` | B2.3 sends it once per page. |
| A click sent right after `did-finish-load` is sometimes lost in a visible window (1 of 5 runs with `mouseMoved` first, 5 of 5 without it); after two `requestAnimationFrame`s and a `mouseMoved` first: 0 lost in 6 visible runs and in the hidden run | probe with `--visible`, `--no-move`, `--raf-wait` | B4.5: every click waits two animation frames and sends `mouseMoved`, `mousePressed`, `mouseReleased`. |
| `webContents.sendInputEvent` loses clicks too (2 of 6 visible, 1 of 3 hidden) | probe with `--send-input` | Not used. |
| `webContents.setZoomFactor(w / 1280)` on a view `w` x `w * 0.625` gives `innerWidth` x `innerHeight` = 1280x800 and a CDP click at CSS coordinates hits, for w = 640, 512, 320 | probe 2b; one-off run of the spec session for 640, 320, 260, 200 | B3.2: the page is always laid out at 1280x800 and scaled by the zoom factor. |
| The zoom factor never goes under 0.25: asked 0.203 (w = 260) it stays 0.25, `innerWidth` becomes 1040 and the click misses | same one-off run | B3.3: under 320 px the page is not shown in that place ("too narrow"); it keeps working in the parking window. |
| `Page.captureScreenshot` with `clip { x: 0, y: 0, width: 1280, height: 800, scale: zoomFactor / devicePixelRatio }` returns a 1280x800 PNG at every zoom (`devicePixelRatio` in the page is display scale times zoom) | probe 2b; one-off run | B4.4: the screenshot formula. |
| `Emulation.setDeviceMetricsOverride` with `scale` also lays out at 1280x800, but a CDP click at CSS coordinates misses | probe 2c | Not used. |
| A view moved with `removeChildView` / `addChildView` to another `BrowserWindow` keeps its page, its state and the attached debugger; typing works after the move | probe 2d | B3.1: one view per session, moved between the parking window, the main window and the browser window. |
| `window.open` from a page reaches `setWindowOpenHandler`; `{ action: 'deny' }` opens nothing. `location.href = 'file:///etc/hosts'` from an http page is refused by Chromium itself | probe 2e | B2.4: the handler denies and loads the address in the same page. |
| `Page.navigate` over CDP to `file:///etc/hosts` DOES load it, and `will-navigate` does not fire | probe 2f | B2.5: every address is checked by `openableUrl()` before it is loaded, and `did-start-navigation` stops a main-frame navigation to anything else. |
| `session.fromPath(<folder outside userData>)` reports `isPersistent() === true` but writes no `Cookies` file and a second run finds no cookie; `session.fromPartition('persist:<name>')` and `session.fromPath(<folder inside userData>)` write `Cookies` and a second run finds the cookie | one-off two-run probe of the spec session (cookie `kept=yes`, `expirationDate` + 1 h, `flushStore()`) | B1.1: jars are `persist:` partitions under Electron's `userData`, not under `CLAUNES_HOME` (P16). |
| A download: in `will-download`, `item.setSavePath(target)` then `item.pause()` gives `isPaused() === true` and 0 bytes received after 1 s; a 0-byte file with the target name exists meanwhile; `resume()` completes it (10,485,760 bytes); `cancel()` ends with state `cancelled` and the file is gone. A `done` listener added after `cancel()` never fires | one-off probe of the spec session | B6: the `done` listener is added before the download is paused; a waiting download holds a 0-byte file. (revised by decision 1292, probe 3c: with a slow server the file holds 64 KB, not 0 bytes, and with a fast server a 50 KB to 10 MB download is complete in its save path while `isPaused()` is true; the file therefore waits in a staging folder under userData, not in the project folder.) |
| The default user agent is `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.80 Electron/45.2.3 Safari/537.36` | one-off run, `webContents.getUserAgent()` | B1.3: `plainChromeUserAgent()` removes the ` Electron/<v>` token and the app's own token. |
| The session-link tools are an in-process server built with `createSdkMcpServer({ name, timeout, instructions, tools })`, one per launch, its handlers kept in a `WeakMap` for the dev fake | `src/main/sessionLinks/server.ts:71-107` | `browserServer()` is built the same way. |
| `launch()` puts that server in `options.mcpServers` and its tools in `allowedTools`; `sdk` servers never reach argv | `src/main/sessions/manager.ts:1937`; `src/main/setups/argv.ts:77` | B5.1 adds `claunes-browser` beside it. Decision 80 holds: nothing of it is on argv. |
| `canUseTool` allows link tools at once, checks `toolGrants` and the account's `alwaysAllowedTools` for a grantable tool and asks with `alwaysOn`, else `broker.ask` | `manager.ts:1938-1945` | B5.3 adds one branch for browser action tools before the grantable branch. |
| `isGrantableTool` is true for every `mcp__*` name except the prefix `mcp__claunes-links__`; `broker.ask` then sets `offersSession` | `src/main/sessions/toolGrants.ts:7-12`; `src/main/sessions/permissions.ts:75` | `mcp__claunes-browser__*` is grantable as is: the card shows "Allow for this session" and `answer()` stores the session grant (`manager.ts:756`) with no change. |
| `answer()` refuses `allow_always` when the request has no `alwaysOn` | `manager.ts:747-748` | The browser branch asks without `alwaysOn`, so no lasting grant exists (P12). |
| `launch()` knows `chat` (`this.isChat(summary)`), `profile` (undefined in a chat) and `account`; Codex and Copilot accounts never reach it | `manager.ts:1870-1888` | Claude sessions and chats only, with no extra guard (P4). |
| The Chrome note is computed in `launch()`: `const note = chromeNote(chat, chrome)` and passed to the link server | `manager.ts:1920`, `:1937`; `src/main/sessions/chrome.ts:30-32` | B5.2: `note` is `undefined` when the session has the built-in browser. `chrome.ts` is not edited. |
| A chat is a `claude` process on an account with no profile and no folder of the user's | `src/main/sessions/chat.ts:5`; `manager.ts:1872` | Jar per account for chats (P5); no downloads in a chat (P14). |
| `markDone()` closes the run of a session; `continueFrom()` makes the continuation a new session | `manager.ts:796-807`, `:1360`, `:1487` | B2.7: both close the page of the session they leave. |
| `Profile.chromeEnabled` is the pattern of a profile switch: contract field, `NewProfile` pick, store create / update / list, IPC parse, form switch, screen row, hidden for Codex and Copilot | `src/shared/contracts.ts:161-168`; `src/main/profiles/store.ts:171`, `:200`, `:253`; `src/main/ipc/profiles.ts:61-64`; `src/renderer/src/profiles/ProfileForm.tsx:315-323`; `ProfileScreen.tsx:86-87`; `validation.ts:15`, `:30`; `src/renderer/src/accounts/provider.ts:50-54` | `browserEnabled` follows it line for line, except the default (on, P3). |
| The right panel has three tabs `PANEL_TABS = ['overview', 'files', 'terminal']`, width 260 to 640 px, one saved state `claunes.panel`; a chat passes `CHAT_PANEL_TABS = ['overview']`; a Codex or Copilot session passes no `tabs` | `src/renderer/src/panel/panelState.ts:4-12`; `RightPanel.tsx:92`, `:111`; `src/renderer/src/overview/SessionView.tsx:49`, `:305` | B7.1 adds `'browser'` and `panelTabsFor()`; every `SessionView` passes `tabs` explicitly from then on. |
| A Changes window is a `BrowserWindow` that loads the renderer with `?view=diff&space=...`; `main.tsx` picks the app by `view` | `src/main/git/diffWindow.ts:49-86`; `src/renderer/src/main.tsx:15-20` | 112c: the browser window loads `?view=browser&session=<id>` the same way. |
| The app's dialogs carry `role="dialog"` | `src/renderer/src/shell/Sheet.tsx:14`; `src/renderer/src/overview/QuickSwitcher.tsx:49` | B7.6: the surface hides its page while a `[role="dialog"]` is in the document. |
| `scripts/smoke.sh` launches a test copy with its own `--user-data-dir` under `CLAUNES_HOME` and `CLAUNES_TEST_COPY=1`; `SMOKE_APP` names a built bundle; the dev fake SDK is `CLAUNES_FAKE_SDK=1` | `scripts/smoke.sh:3-21`; `src/main/index.ts:139-142` | The smoke commands; a test copy's jars land in the scratch user data folder. |
| The sessions on screen are known in main: `isViewedSession(id)` | `src/main/overview/viewed.ts:16-18` | B5.5: "in view" for auto-open. |
| A tool result's image block is shown as the text `[image]` in a tool card | `src/main/sessions/translate.ts:128` | A screenshot result does not break the transcript. |
| A permission card can be answered only while its session runs (`active`) | `src/renderer/src/chat/MessageList.tsx:77`; `PermissionCard.tsx:8-9` | The save question of a download is a bar in the browser, not a chat card (P13). |
| IPC groups: one `register*` per group, listed in `API_GROUPS`; the preload is generic | `src/main/ipc/index.ts:20-37`; `src/shared/ipc.ts:4` | A new group `browser`; the preload is not touched. |

Not recorded anywhere and not probed (no login was used): that an `image` content block returned by an in-process SDK MCP tool reaches the model as a picture. See M1.

## Behaviour

### B0. Step 1 of part 112a: finish the probe (before any product code)

Extend `scripts/probe-browser-views.mjs` (keep the 30 checks; default flags become `--focus-emulation --raf-wait`, the two old flags stay accepted) with:

1. `2a`: replace `session.fromPath` by `session.fromPartition('persist:claunes-browser-probe')` and a flag `--jar-run=1|2`: run 1 sets cookie `kept=yes` (https://example.com,
   `expirationDate` now + 3600, then `flushStore()`), run 2 with the same `--user-data-dir` must read it. Expected: run 2 prints `kept=yes`.
2. `3a` key press: a page with `<form onsubmit="document.title='submitted';return false"><input id="i"></form>`; click `#i`, `Input.dispatchKeyEvent` `keyDown` and
   `keyUp` for Enter (`key: 'Enter'`, `code: 'Enter'`, `windowsVirtualKeyCode: 13`, `text: '\r'` on `keyDown`). Expected: title `submitted`.
3. `3b` scroll: a page 3000 px high; `Input.dispatchMouseEvent { type: 'mouseWheel', x: 640, y: 400, deltaX: 0, deltaY: 600 }`, wait two frames. Expected: `scrollY === 600`.
4. `3c` download: the one-off download probe of the table above (pause holds 0 bytes; `resume()` completes; `cancel()` gives `cancelled` and no file), with the `done`
   listener added before `pause()`.
5. `3d` parking: a view on a `BrowserWindow({ show: false, width: 1280, height: 800 })`, then moved to a second window at 512x320 with zoom 0.4, then back at zoom 1; after
   each move a click and a 1280x800 screenshot. Expected: all hit, all 1280x800.

Append the results to `docs/SDK-FACTS.md` under a new heading `## Built-in browser (slice 112)` together with the facts of the table above marked "probe" or "one-off", and
this observation, word for word: "Observed by waldo (2026-11-26, the installed app): a session on the Dynex account could not use the Claude in Chrome tools while the
extension was signed in to the iFacto account; it worked after he switched the extension's login. This contradicts P-D of 2026-11-12 (a second account got `connected` and
a working `tabs_context_mcp`). Not reproduced by a probe. The two accounts are in different organizations; the binary holds the refusal code `org_mismatch`. Treat the
pairing as account or organization bound until a probe says otherwise." No existing line of `SDK-FACTS.md` is changed.

A check that does not give its expected result: stop, report it, code nothing that depends on it (README rule 4).

### B1. Jars (`src/main/browser/jar.ts`)

1. `jarPartition(owner: JarOwner): string` returns `persist:claunes-browser-profile-<id>` for `{ kind: 'profile', id }` and `persist:claunes-browser-account-<id>` for
   `{ kind: 'account', id }`. An id that does not match `/^[A-Za-z0-9_-]{1,64}$/` throws `Error('Invalid jar owner.')`.
2. The owner of a session (`jarOwnerOf` in `instance.ts`): a chat (`manager.isChat(summary)`) has `{ kind: 'account', id: summary.accountId }`; any other session has
   `{ kind: 'profile', id: summary.profileId }`. A chat without `accountId`, or a session with `profileId === ''`: no owner, and every call for it answers
   `The browser is not available for this session.`
3. `plainChromeUserAgent(defaultUserAgent: string, appName: string): string` removes every token ` Electron/<non-space>` and ` <appName>/<non-space>` (the app name
   regex-escaped) and returns the rest unchanged. It is set on the jar's session with `session.setUserAgent()` when the jar is first used.
4. When a jar's session is first used (`prepareJar` in `electronHost.ts`), once per session object: `setPermissionRequestHandler((_wc, _permission, callback) => callback(false))`,
   `setPermissionCheckHandler(() => false)`, the user agent of B1.3, and `on('will-download', ...)` routed to `BrowserPages.onDownload` (B6).
5. Nothing ever deletes a jar. A deleted profile's partition stays on disk (P16).

### B2. Pages (`src/main/browser/pages.ts`, class `BrowserPages`; Electron only behind `PageHost` in `host.ts`, real in `electronHost.ts`)

1. One page per session id, created by `ensure(sessionId)`: on the first browser tool call of the session, or when the user submits an address (B7.3). Opening the Browser
   tab creates nothing (P16, rule 1). `ensure` on a session without an owner (B1.2) rejects with the text of B1.2.
2. The view: `new WebContentsView({ webPreferences: { session: <the jar's session>, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } })`.
   No `preload`, no `partition` option beside `session`.
3. Start-up of a page, in this order: add the view to the parking window (B3.1) at `{ x: 0, y: 0, width: 1280, height: 800 }`, zoom factor 1;
   `await webContents.loadURL('about:blank')`; `debugger.attach('1.3')`; `Runtime.enable`; `Page.enable`; `Emulation.setFocusEmulationEnabled { enabled: true }`.
4. `webContents.setWindowOpenHandler(({ url }) => ...)`: always `{ action: 'deny' }`; when `openableUrl(url)` is not null the same page loads it.
5. Address guard. `openableUrl(input: string): string | null` (in `src/shared/browser.ts`): trim; null when empty or longer than 2,048 characters; when it does not start with
   `/^[a-z][a-z0-9+.-]*:/i`, put `http://` in front if the host part (up to the first `/`, `:` or `?`) is `localhost` or `127.0.0.1`, else `https://`; parse with `new URL`
   (a throw gives null); null unless `protocol` is `http:` or `https:`; return `url.href`. Every load (tool, toolbar, `window.open`) goes through it. On
   `did-start-navigation` of the main frame (not same-document) to a URL whose protocol is neither `http:`, `https:` nor `about:` the page calls `webContents.stop()` (amended by slice 254c: in a later task, never inside the event, which can crash the main process).
6. State. `BrowserPages.state(sessionId): BrowserState` (Interfaces). It is published as the event `browser:state` on `did-navigate`, `did-navigate-in-page`,
   `page-title-updated`, `did-start-loading`, `did-stop-loading`, a placement change and a download change, at most once per 100 ms per session (trailing edge).
7. A page is closed by `close(sessionId)`: waiting downloads are cancelled, the debugger is detached, the view is removed from its window and
   `webContents.close()` is called. Called from `markDone()` (`manager.ts:796`), from `continueFrom()` for the source session after the continuation exists
   (`manager.ts:1487`), and for every page on `will-quit`. After a close the session's next `ensure` starts a blank page. A page whose renderer is gone
   (`render-process-gone`) is closed the same way; the next tool call answers with a new blank page and the note `The page crashed and was closed.`
8. No cap on the number of pages and no idle timeout (P11).
9. Console: the page keeps the last 200 `Runtime.consoleAPICalled` entries as `{ level, text }` (`level` = the event's `type`; `text` = the arguments' `value` or
   `description` joined by a space, cut at 500 characters), across navigations.
10. Notes for the model: `page.notes: string[]`; `takeNotes()` empties and returns them. B4.1 appends them to the next tool result of that session.

### B3. Placement and size (`pages.ts` `place()`, pure `fitPage()` in `src/shared/browser.ts`)

1. A view is always a child of exactly one window: the **parking window** (one per app, made on first use: `new BrowserWindow({ show: false, width: 1280, height: 800,
   skipTaskbar: true, focusable: false })`, never shown, never the main window, closed on `will-quit`), the **main window** (`mainWindow()`), or, from 112c, the session's
   **browser window**. `placement` of a page is `'parked' | 'panel' | 'window'`; it starts `'parked'`.
2. `fitPage(width: number, height: number): { width: number; height: number; zoom: number } | null`: `w = Math.floor(Math.min(width, height * 1.6))`; null when `w < 320`;
   else `{ width: w, height: Math.round(w * 0.625), zoom: w / 1280 }`. The page is drawn at the top left of the offered box.
3. `setBounds(sessionId, host, rect | null)` (IPC, from a `BrowserSurface`), `host` is `'panel'` or `'window'`, `rect` is in CSS pixels of the calling window. Result:
   - no page: `'no-page'`;
   - `host === 'panel'` while `placement === 'window'`: `'elsewhere'` (nothing moves);
   - `rect === null`, or `fitPage(rect.width * hostZoom, rect.height * hostZoom)` is null (`hostZoom` = the host window's `webContents.getZoomFactor()`): the view goes to
     the parking window at 1280x800, zoom 1; result `'hidden'` for null, `'too-narrow'` otherwise; `placement` becomes `'parked'` when the host was the panel;
   - else the view becomes a child of the host window at `{ x: round(rect.x * hostZoom), y: round(rect.y * hostZoom), width: fit.width, height: fit.height }` with
     `setZoomFactor(fit.zoom)`; `placement` is the host; result `'shown'`.
   A rect field that is not a finite number, or over 10,000: the call throws `Error('Invalid bounds.')`.
4. A page keeps working for the model in every placement (probe: hidden and visible). The user's own clicks and typing reach the page directly; there is no lock between
   the user and the model.

### B4. Tools (`src/main/browser/tools.ts`, server in `src/main/browser/server.ts`)

Server name `claunes-browser`, server `timeout` 60,000 ms. Tool names are `mcp__claunes-browser__<name>`.
`BROWSER_READ_TOOLS = ['screenshot', 'read_page', 'read_console']` (annotation `readOnlyHint: true`), `BROWSER_ACTION_TOOLS = ['navigate', 'go_back', 'go_forward',
'reload', 'click', 'type', 'press_key', 'scroll', 'run_javascript']`. Twelve tools (the question to waldo said "Core 11" and listed these twelve; twelve is what he approved, P7).

1. Every tool first `ensure`s the page; a rejection is the result `{ isError: true, text }`. Every result is one text block (the screenshot: an image block, then a text
   block). `takeNotes()` are appended to the text as `\n\nNote: <note>` each. No tool throws: every failure is an `isError` result with the texts below.
2. Result of a load (used by `navigate`, `go_back`, `go_forward`, `reload`): wait for `did-stop-loading` or a main-frame `did-fail-load` or 30,000 ms.
   - loaded: `Opened <final url>\nTitle: <title>`
   - failed (error code other than -3, which is an aborted load): `isError`, `Could not open <url>: <errorDescription>`
   - 30 s: `Still loading after 30 s: <url>` (not an error)
3. Tools, input and result:

| Tool | Input (zod) | What it does | Result text |
|---|---|---|---|
| `navigate` | `{ url: z.string() }` | `openableUrl(url)`; null: `isError` `Only http and https addresses can be opened.`; else `webContents.loadURL` | B4.2 |
| `go_back` | `{}` | `navigationHistory.canGoBack()` false: `isError` `There is no page to go back to.`; else `goBack()` | B4.2 |
| `go_forward` | `{}` | same with `canGoForward()` / `goForward()`; `There is no page to go forward to.` | B4.2 |
| `reload` | `{}` | `webContents.reload()` | B4.2 |
| `screenshot` | `{}` | B4.4 | image block `{ type: 'image', data: <base64>, mimeType: 'image/png' }`, then text `Screenshot of <url> (1280x800).` |
| `read_page` | `{}` | B4.6 | B4.6 |
| `click` | `{ x: z.number(), y: z.number() }` | outside `0 <= x < 1280`, `0 <= y < 800`: `isError` `Coordinates must be inside the 1280x800 page.`; else B4.5 | `Clicked at (<x>, <y>).` |
| `type` | `{ text: z.string() }` | over 10,000 characters: `isError` `Text is longer than 10,000 characters.`; else `Input.insertText { text }` | `Typed <n> characters.` |
| `press_key` | `{ key: z.string() }` | not in `KEYS`: `isError` `Unknown key. Use one of: <KEYS joined by ", ">.`; else `Input.dispatchKeyEvent` `keyDown` then `keyUp` | `Pressed <key>.` |
| `scroll` | `{ dy: z.number(), dx: z.number().optional() }` | either outside -5,000 to 5,000: `isError` `Scroll by at most 5,000 pixels.`; else `Input.dispatchMouseEvent { type: 'mouseWheel', x: 640, y: 400, deltaX: dx ?? 0, deltaY: dy }`, wait two frames | `Scrolled. The page is at (<scrollX>, <scrollY>).` |
| `run_javascript` | `{ code: z.string() }` | `Runtime.evaluate { expression: code, awaitPromise: true, returnByValue: true, userGesture: true, timeout: 10000 }` | `JSON.stringify(value)` (`undefined` gives `undefined`), cut at 20,000 characters plus `\n(cut at 20,000 characters)`; an exception: `isError`, its `exception.description` or `text` |
| `read_console` | `{}` | B2.9 | one line per entry `<level>: <text>`, oldest first; none: `No console messages.` |

   `KEYS` and their `{ code, windowsVirtualKeyCode, text? }`: `Enter` (Enter, 13, `\r`), `Tab` (Tab, 9), `Escape` (Escape, 27), `Backspace` (Backspace, 8), `Delete`
   (Delete, 46), `ArrowUp` (38), `ArrowDown` (40), `ArrowLeft` (37), `ArrowRight` (39), `Home` (36), `End` (35), `PageUp` (33), `PageDown` (34), `Space` (Space, 32,
   text one space; its `key` is `' '`). `text` is sent on `keyDown` only.
4. Screenshot: `dpr = Runtime.evaluate('devicePixelRatio')`; `Page.captureScreenshot { format: 'png', clip: { x: 0, y: 0, width: 1280, height: 800, scale:
   webContents.getZoomFactor() / dpr } }`. The PNG is 1280x800 in every placement.
5. Click: `Runtime.evaluate { expression: 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))', awaitPromise: true }`, then
   `Input.dispatchMouseEvent` three times at `(x, y)`: `{ type: 'mouseMoved' }`, `{ type: 'mousePressed', button: 'left', clickCount: 1 }`,
   `{ type: 'mouseReleased', button: 'left', clickCount: 1 }`, then wait 100 ms.
6. `read_page`: one `Runtime.evaluate` (`returnByValue`) of a fixed script `READ_PAGE_SCRIPT` (a constant in `tools.ts`) that returns
   `{ url, title, text, cut, elements }`: `text` = `document.body ? document.body.innerText : ''` cut at 20,000 characters (`cut` true when it was longer); `elements` = the
   first 200, in document order, of `document.querySelectorAll('a[href], button, input, select, textarea, [role="button"], [role="link"], [contenteditable="true"]')`
   whose `getBoundingClientRect()` has width and height over 0, each `{ role, name, x, y, off }` with `role` = the `role` attribute or the lower-case tag name, `name` =
   the first non-empty of `aria-label`, `innerText`, `value`, `placeholder`, `name`, trimmed, whitespace runs made one space, cut at 80 characters, `x`, `y` = the rounded
   centre of the rect, `off` = true when the centre is outside `0 <= x < innerWidth`, `0 <= y < innerHeight`. Result text:

   ```
   URL: <url>
   Title: <title>

   Text:
   <text>
   (text cut at 20,000 characters)        <- only when cut

   Elements:
   1. <role> "<name>" at (<x>, <y>)
   2. <role> "<name>" at (<x>, <y>) (off screen, scroll first)
   ```
   No element: the line `Elements: none`.
7. Server instructions (`browserInstructions(chat: boolean)`, word for word, one paragraph each):
   - session: `This session has its own browser inside Claunes: one page of 1280x800, with the website logins of this profile. The user sees it in the Browser tab of the right panel and can click and type in it too. When a site needs a login or MFA, ask the user to do it there. Coordinates are CSS pixels of the page; call read_page or screenshot before you click.`
   - chat: `This chat has its own browser inside Claunes: one page of 1280x800, with the website logins kept for the chats of this account. The user sees it in the Browser tab of the right panel and can click and type in it too. When a site needs a login or MFA, ask the user to do it there. Coordinates are CSS pixels of the page; call read_page or screenshot before you click. Downloads are not available in a chat.`
   When the session also has Claude in Chrome (`chrome === 'on'`), this sentence is added at the end of either: ` The mcp__claude-in-chrome__* tools drive the user's own Chrome instead; use them only when the user asks for Chrome.`

### B5. Sessions (`src/main/sessions/manager.ts`, `singleton.ts`)

1. `SessionManagerDeps.browser?: BrowserPort` (Interfaces), set in `singleton.ts` from `browserPages()` of `src/main/browser/instance.ts`. In `launch()`
   (`manager.ts:1918-1937`): `const browserOn = this.deps.browser !== undefined && (chat || profile?.browserEnabled !== false)`. When `browserOn`, `options.mcpServers`
   also holds `[BROWSER_SERVER]: this.deps.browser.serverFor(summary.id, { chat, chrome: chrome === 'on' })` and `options.allowedTools` also holds the three
   `mcp__claunes-browser__` read tool names. The existing spread at `:1937` becomes: build `mcpServers` and `allowedTools` from `links` (as today) and `browserOn`, and set
   each key only when it is not empty. Without `links` and with `browserOn` the browser server is still added. Titles, the command list and usage runs do not go through
   `launch()` and get nothing (decision 611 holds for the browser too).
2. `const note = browserOn ? undefined : chromeNote(chat, chrome)` (`:1920`). The `CHROME_SKIPPED_TEXT` notice (`:1921-1924`) is unchanged.
3. `canUseTool` (`:1938`), a new branch after the link-tool line and before `isGrantableTool`: for a name in the nine action tool names, when
   `this.toolGrants.has(summary.id, toolName)` return allow with `updatedInput: input`; else `return this.broker.ask(summary.id, toolName, input, canUseOptions)` (no
   `alwaysOn`). The account's `alwaysAllowedTools` is never read for a browser tool. In the other permission modes the CLI decides whether `canUseTool` is called at all;
   nothing here changes that (P8).
4. `markDone()` calls `this.deps.browser?.close(id)` after `this.closeRun(live)`; `continueFrom()` calls `this.deps.browser?.close(source.id)` after the line at `:1487`.
5. Activity and auto-open (`server.ts`): each server (one per launch) holds `let revealed = false`. After every tool call it publishes `browser:activity`
   `{ sessionId, reveal }`, where `reveal` is true only for the first call of that server while `isViewedSession(sessionId)` (then `revealed = true`; a first call while the
   session is not in view leaves `revealed` false, so the first call made while it is in view reveals). A download that starts waiting publishes `browser:activity` with
   `reveal: isViewedSession(sessionId)` each time.
6. The profile switch: `Profile.browserEnabled?: boolean`, absent = on. `store.ts`: create `browserEnabled: input.browserEnabled ?? true`; update as `chromeEnabled`
   (`:200`); list `browserEnabled: p.browserEnabled ?? true` (`:253`). `ipc/profiles.ts`: parsed like `chromeEnabled`, error text `"browserEnabled" must be true or false.`
   It applies at the next launch of a session; a running session keeps its tools (rule 4). Chats ignore it (always on, P5).
7. This copy of the app does not matter: test copies, dev copies and builds get the browser too (unlike decision 610: nothing global is written).
8. Dev fake (`devFakeSdk.ts`), for the smoke: a user message matching `/\bbrowse (\S+)/i` calls `navigate` with that address through `browserHandlersOf(options.mcpServers?.[BROWSER_SERVER])`,
   then `read_page`, and streams `Browsed (fake).`; `/\bbrowser click (\d+) (\d+)/i` calls `click`. Each yields the tool use and the tool result like the link verbs at
   `devFakeSdk.ts:414-427`. Without the server: `This run has no browser tools (fake).` The fake calls a handler directly, so an action tool raises no card in a fake run.

### B6. Downloads (`src/main/browser/downloads.ts` pure, `pages.ts` `onDownload`)

`BrowserPages.onDownload(item, webContents)`:

1. No page owns `webContents`: `item.cancel()`.
2. The session is a chat (`deps.downloadDirOf(sessionId) === null`): `item.cancel()`, note `Downloads are not available in a chat.`
3. `item.getTotalBytes() > 524_288_000`: `item.cancel()`, note `The download of <name> was cancelled: it is larger than 500 MB.`
4. Else (revised by decision 1292, waldo 2026-11-26, after probe 3c: `pause()` does not hold a small or fast download): `finalDir = join(summary.projectPath, 'downloads')`, not made yet;
   `name = safeFileName(item.getFilename())` (the base name; `/`, `\`, `:` and control characters become `_`; a leading `.` becomes `_`; empty gives `download`; cut at 200
   characters keeping the extension); `uniqueName(name, taken)` = the name, else `<stem> (2)<ext>`, `(3)` ... up to `(999)`, where a name is taken when it exists in `finalDir` or
   another download of this page waits or saves under it; null: `item.cancel()` with the note `The download of <name> was cancelled: too many files with that name.`
   The download is written to a staging folder: `id = randomUUID()`, `stagingDir = <userData>/browser-downloads/<id>` (made), add the `done` and `updated` listeners,
   `item.setSavePath(join(stagingDir, unique))`, `item.pause()` (best effort). Nothing is written to the project folder in this step.
   The page gets a `PendingDownload { id, name: unique, site: new URL(item.getURL()).host, bytes: total > 0 ? total : null }`, the oldest first in
   `BrowserState.downloads`. Note `A download of <name> is waiting for the user in the Browser tab.`
5. `answerDownload(sessionId, downloadId, 'save' | 'refuse')` (IPC, from the bar): unknown id throws `Error('Unknown download.')`. `save`: the download leaves
   `BrowserState.downloads` at once; when it is complete (now, or at its `done completed`) `finalDir` is made and the staged file moves to `downloads/<unique>` (the name is
   made again against what exists then; rename, and on EXDEV copy then remove the staged file); a download that is not complete gets `item.resume()`. `refuse`: it leaves
   `BrowserState.downloads` at once, `item.cancel()`, the staged file and its folder are removed, note `The user refused the download of <name>.`
6. `updated`: `item.getReceivedBytes() > 524_288_000`: `item.cancel()`, the staging folder is removed, the download leaves the list, and the note of step 3.
7. `done`: State `completed` while it waits: nothing (it stays staged until the answer); after Save: the move of step 5 and the note `Saved <name> to downloads/<name>.`
   State `interrupted`: it leaves the list, its staging folder is removed, note `The download of <name> failed.` State `cancelled`: it leaves the list and its staging
   folder is removed, no further note.
8. Staged files are app temp data (decision 1292): they are removed on Refuse, cancel, the close of the page and the end of the session, and `<userData>/browser-downloads`
   is emptied at app start. Nothing reaches `finalDir` before Save. A refused download makes no `downloads` folder.
9. `formatBytes(bytes: number | null): string`: null gives `size unknown`; under 1,048,576: `<n> KB` (rounded up, at least 1); else `<n.n> MB` (one decimal).
10. Moving a file that cannot be moved (a full disk) gives the note `The download of <name> failed.` and removes the staged file.

Until 112b lands there is no bar: a download waits until its page is closed. That is accepted between the parts.

### B7. The Browser tab (112b, `src/renderer/src/browser/**`)

1. Tabs. `PANEL_TABS = ['overview', 'files', 'terminal', 'browser']`; `TAB_LABELS.browser = 'Browser'`. `panelTabsFor(input: { chat: boolean; claude: boolean; terminal:
   boolean; browserEnabled: boolean }): PanelTab[]` in `browserModel.ts`: chat: `['overview']` plus `'browser'` when `claude`; else `['overview', 'files', 'terminal']`
   plus `'browser'` when `claude && browserEnabled`. `SessionView.tsx:305` passes `tabs={panelTabsFor({ chat: isChat, claude: !codex && !copilot, terminal: hasTerminal,
   browserEnabled: profile?.browserEnabled !== false })}` always. `RightPanel` gets the prop `browser?: React.ReactNode` and `browserDot?: boolean`, and renders
   `{tabs.includes('browser') && <div className="panel-pane" hidden={shown !== 'browser'}>{browser}</div>}` (it stays mounted, like Files). The tab button shows
   `Browser` and, when `browserDot`, a `<span className="panel-tab-dot" aria-label="New activity" />` after the label.
2. `BrowserTab` (props `sessionId`, `active: boolean`): the toolbar, then `DownloadBar` when `state.downloads.length > 0`, then the body:
   - `state.exists === false`: the text `No page yet. Type an address above, or ask Claude to open one.`
   - result of the last `setBounds` is `'too-narrow'`: `The panel is too narrow to show the browser. Widen it, or open the browser in a window.`
   - `'elsewhere'` (112c): `The browser of this session is open in its own window.` and a button `Bring back`
   - else the `BrowserSurface`. (As landed in 112b: the surface stays mounted beside the too-narrow text, so a wider panel is noticed.)
3. `BrowserToolbar`: icon buttons with `title` and `aria-label` `Back` (disabled unless `state.canGoBack`), `Forward` (unless `canGoForward`), `Reload` (disabled when no
   page), an `<input type="text" aria-label="Address" placeholder="Address">` showing `state.url` (empty for `about:blank`; the user's own typing wins until Enter or
   blur), and `Open in window` (112c; in 112b the button is not rendered). Enter in the field: `openableUrl(value)` null shows `Only http and https addresses can be
   opened.` under the toolbar (`role="alert"`) until the next keystroke; else `api.browser.navigate(sessionId, url)` (which `ensure`s the page). While `state.loading` the
   Reload button has the class `loading`.
4. `BrowserSurface` (props `sessionId`, `host: 'panel' | 'window'`, `visible: boolean`): a `<div className="browser-surface">` that fills the rest of the pane. A
   `useLayoutEffect` with a `ResizeObserver` on it, a `window` `resize` listener and a `MutationObserver` on `document.body` (`childList`, `subtree`) calls
   `api.browser.setBounds(sessionId, host, rect)` with its `getBoundingClientRect()` (x, y, width, height), or `null` when `visible` is false or `surfaceHidden(document)`
   is true, coalesced to one call per animation frame and skipped when equal to the last one sent. On unmount: `setBounds(sessionId, host, null)`. The result is kept
   for B7.2. `visible` in the panel is `active && panel.visible` (`active` = this tab is the shown tab).
5. State: `useBrowser(sessionId)` reads `api.browser.state(sessionId)` once and follows `browser:state` for that id.
6. `surfaceHidden(doc: Document): boolean` in `browserModel.ts`: true when `doc.querySelector('[role="dialog"]') !== null` (rule 7).
7. `DownloadBar` (props `download: PendingDownload`, `onAnswer`): shows the oldest: `<name> from <site>, <formatBytes(bytes)>` and the buttons `Save` and `Refuse`
   (`api.browser.answerDownload`).
8. Dot and auto-open, in `SessionView.tsx` through `useBrowserActivity(sessionId, shownTabIsBrowser)` of `useBrowser.ts`: on `browser:activity` for this session the dot
   is set unless the Browser tab is the shown tab of a visible panel; it clears when that tab is shown. When `reveal` is true the panel opens on the Browser tab
   (`update({ ...state, open: true, tab: 'browser' })`, a new `openBrowser` on the `PanelController`, like `openTerminal` at `RightPanel.tsx:71`). Pure:
   `nextDot(dot: boolean, event: 'activity' | 'shown'): boolean`.
9. Profile form (`ProfileForm.tsx`, after the Chrome switch at `:315-323`, hidden when `hidden.includes('browserEnabled')`): switch label `Built-in browser`, hint
   `Sessions of this profile get a browser of their own inside Claunes, with this profile's website logins. Takes effect when a session starts.` `validation.ts`:
   `browserEnabled: boolean`, default `true`; `ProfileForm.tsx:58`: `browserEnabled: profile.browserEnabled ?? true`. `provider.ts`: `HiddenProfileField` gains
   `'browserEnabled'` and Codex and Copilot hide it; `:123` passes it. `ProfileScreen.tsx` after `:87`: `<dt>Built-in browser</dt><dd>{profile.browserEnabled !== false ?
   'On for sessions of this profile' : 'Off'}</dd>`, not rendered for a Codex or Copilot profile (same condition as the Chrome row there).
10. `browser.css`: the toolbar row is 32 px high; `.browser-surface` has `flex: 1; min-height: 0`; `.panel-tab-dot` is a 6 px circle in `var(--accent)`. Nothing is drawn
    inside `.browser-surface`: the native view covers it.

### B8. The browser window (112c)

1. `api.browser.popOut(sessionId)`: no page: `ensure` it first. One window per session (`src/main/browser/window.ts`, a map like `diffWindow.ts:47`): open and not
   destroyed: restore, show, focus; else create `{ width: 1280, height: 872, minWidth: 360, minHeight: 300, title: browserWindowTitle(sessionTitle, testCopy),
   backgroundColor: <as diffWindow.ts:71>, webPreferences: <as diffWindow.ts:72-77> }`, `guardWebContents(window)`, `page-title-updated` prevented, and load the renderer
   with `{ ...(testCopy ? { testCopy: '1' } : {}), ...themeQuery, view: 'browser', session: sessionId }`. `placement` becomes `'window'` at once; the panel's surface then
   gets `'elsewhere'`.
2. `browserWindowTitle(title: string, testCopy: boolean): string` = `Browser - <title>` (a hyphen-minus), prefixed with `${windowTitle(true)} - ` in a test copy.
3. `main.tsx`: `params.get('view') === 'browser'` renders `<BrowserWindowApp sessionId={params.get('session') ?? ''} />`: the `BrowserToolbar` (with a button
   `Back to panel` in place of `Open in window`), the `DownloadBar`, and a `BrowserSurface` with `host="window"`, `visible` always true. The too-narrow text is not
   shown there (min width 360).
4. `api.browser.bringBack(sessionId)` (the `Bring back` button of the tab and `Back to panel` of the window): `placement` becomes `'parked'`, the view goes to the
   parking window, the window is closed; the panel's surface places it at its next `setBounds` (the state event triggers one). Closing the window by its close button
   does the same. `close(sessionId)` of the page closes the window too.
5. The toolbar of the tab gains `Open in window` (`api.browser.popOut`).

### B10. Shared zoom (112b, `src/main/browser/pages.ts`, `src/main/browser/tools.ts`; revision of 2026-11-26, P23-P27, decisions 1293-1297)

Verified on `origin/main` c8eb9d6 (112a landed):

| Fact | Where | Consequence |
|---|---|---|
| Electron keeps zoom per partition and origin, not per view: `setZoomFactor(0.5)` on view A also gave view B on the same `persist:` partition and origin zoom 0.5; a navigation to another origin gave 1 | `docs/SDK-FACTS.md:843` (112a review probe) | Two pages of one jar on one origin cannot hold two zooms at once: each page puts its own zoom back before its tool action (P23). |
| Every tool goes through `run()`: `ensure`, then the action, errors become `fail(message)`, notes appended | `src/main/browser/tools.ts:78-95` | The queue and the re-zoom go into `run()`, around `action`. |
| `reapplyZoom(page)` re-places `page.lastPlace` with `page.view.place`, best effort (try/catch) | `src/main/browser/pages.ts:247-255` | B10.2 and B10.4 reuse it, made callable. |
| `place()` skips a call whose key equals `page.lastPlaced` | `src/main/browser/pages.ts:305-310` | The re-zoom calls `page.view.place` directly (as `reapplyZoom` does), never `place()`. |
| `Page` knows its session and view, not its jar | `src/main/browser/pages.ts:65-77`; `start(sessionId, owner)` at `:168` | `Page` gains `readonly jar: string` = `jarPartition(owner)` (`jar.ts:8`). |
| `read_console` reads only `page.console`, kept in memory | `src/main/browser/tools.ts:172` | It skips the queue and the re-zoom (P27). |
| The server's tool timeout is 60,000 ms; a load waits at most 30,000 ms | B4 above; `tools.ts` `loadResult` | The queue wait is capped at 20,000 ms (P26). |
| Electron documents `zoom-changed` as emitted when the user asks for a zoom change with the mouse wheel; not probed whether `setZoomFactor` on one view emits it on another view of the same partition and origin | Electron docs (web-contents, event `zoom-changed`); not in SDK-FACTS | Probe step 1 below: if it is emitted, 112a's `zoom-changed` re-apply would ping-pong between two pages. |

1. **Step 1 of 112b, before any product code: probe 4a** in `scripts/probe-browser-views.mjs` (same run line as B0, scratch `--user-data-dir`, pages of its own server on
   127.0.0.1). Two views A and B on one `persist:` partition, both on the same origin, both in the hidden 1280x800 window, a `zoom-changed` listener on each:
   - 4a-1: `A.setZoomFactor(0.5)`; after 500 ms, no `zoom-changed` on A or B. Record `B.webContents.getZoomFactor()` (whatever it is).
   - 4a-2: `B.setZoomFactor(1)`, two `requestAnimationFrame`s in B, then B's `innerWidth` x `innerHeight` is `1280x800` and a CDP click at (100, 100) on a button there hits.
   - 4a-3: `A.setZoomFactor(0.5)` again: A's `innerWidth` is 2560.
   Record every result in `docs/SDK-FACTS.md` under "Built-in browser (slice 112)", add-only, as `(probe 4a)`. If 4a-1 sees a `zoom-changed`, or 4a-2 does not give
   1280x800 and a hit: stop, set the STATUS row to `blocked (probe 4a: <what>)` and report; do not code B10.
2. `Page` gains `readonly jar: string`, set in `start()` to `jarPartition(owner)`.
3. `BrowserPages.act<T>(page: Page, action: () => Promise<T>): Promise<T>`, the only way a tool reaches a page:
   1. Wait for the turn of `page.jar`: one action at a time per jar, in call order (FIFO); actions of different jars never wait for each other. When the turn has not come
      after `JAR_WAIT_MS = 20_000` ms, the call leaves the queue and rejects with `The browser is busy with another session on this profile. Try again.`; its action never
      runs (P26). (For a chat the jar is the account's, and the text still says "profile".)
   2. Re-zoom, always (no check of the current zoom first): `page.view.place(last.window, last.bounds, last.zoom)` for `last = page.lastPlace`, in a try/catch that
      ignores the error (the window may be gone, as in `reapplyZoom`); then the two-frame wait of B4.5 (`Runtime.evaluate` of the double `requestAnimationFrame`,
      `awaitPromise: true`); an error of that wait is ignored too.
   3. Run `action()`.
   4. In a `finally`, whatever the action did: `reapplyZoom(p)` for every other page `p` with `p.jar === page.jar` and `p.placement` `'panel'` or `'window'`, each best
      effort (P25); then the turn is released and the next queued call of that jar starts. `act` resolves or rejects with the action's own result or error.
4. `tools.ts` `run()`: after `ensure`, every tool except `read_console` runs as `await pages.act(page, () => action(page, input))`; `read_console` runs its action
   directly (P27). The busy rejection becomes the error result `{ isError: true, text: 'The browser is busy with another session on this profile. Try again.' }` through
   the existing catch; notes are appended as before.
5. Not changed: a navigation typed by waldo in the toolbar (`browser.navigate` IPC) and `setBounds` do not queue and do not re-zoom before; the `navigated` / `loaded` /
   `zoom-changed` re-apply of 112a stays. A page shown in the panel may flicker while another page of its jar runs an action; that is accepted (P24).
6. `tests/fakes/fakeBrowserHost.ts`: zoom becomes shared like Electron's. The fake host keeps `zooms: Map<string, number>` keyed `<partition> <origin>` (`about:blank`
   is its own origin); a view's `place` sets the entry of its partition and current origin, `zoom()` reads it (1 when missing), and `navigate` changes only the origin it
   reads. Every existing test stays green.
7. **112c (revision 2, 2026-11-26, P28-P29, decisions 1315-1316): re-applies outside the queue.** The 112b review found that a re-apply from `wire()` (`loaded`, `navigated`,
   `zoom-changed`) runs outside the queue: a page B whose link click finished loading after its `act` released re-applies B's zoom and leaves page A, shown in the
   panel on the same origin, wrong until A's own next event; and a shown page's own `loaded` can change the zoom under another page's click. Rules (`pages.ts`):
   1. The turn of a jar records its holder: `turns` entries gain `holder: Page | null` (set in `takeTurn` when the turn is granted, `null` in `releaseTurn` when no
      one is waiting).
   2. `wire()`'s three re-applies call `eventReapply(page)` in place of `reapplyZoom(page)`: when the turn of `page.jar` is running and its holder is another page, do
      nothing (the holder's `act` restores the shown pages at its end). Otherwise `reapplyZoom(page)`; then, when `page.placement` is `'parked'`, `reapplyZoom(p)` for
      every page `p` of `page.jar` with placement `'panel'` or `'window'` (all of them, whatever their origin, P29).
   3. `act`'s `finally` restores every page of the jar with placement `'panel'` or `'window'`, the acting page included (112b skipped it), each best effort, then
      releases the turn.

### B9. The safety rule (`CLAUDE.md`, edited by 112a)

The bullet "No telemetry or network calls of the app's own." gains this sentence at its end: `A second exception (slice 112): the built-in browser loads the http and
https pages a session's model or the user navigates to, in a sandboxed view without the preload, on a jar of its own; tests, probes and smokes load only pages of their
own server on 127.0.0.1.` And a new bullet after it: `The built-in browser's jars (website cookies) live under Electron's userData (Partitions/claunes-browser-*), never in
a config dir and never under ~/.claude; nothing reads, logs or copies them, and a test copy's scratch --user-data-dir gives it scratch jars.`

## Interfaces

```ts
// src/shared/browser.ts (112a)
export const BROWSER_SERVER = 'claunes-browser'
export const BROWSER_READ_TOOLS = ['screenshot', 'read_page', 'read_console'] as const
export const BROWSER_ACTION_TOOLS = ['navigate', 'go_back', 'go_forward', 'reload', 'click', 'type', 'press_key', 'scroll', 'run_javascript'] as const
export const browserToolName = (tool: string): string => `mcp__${BROWSER_SERVER}__${tool}`
export const PAGE_WIDTH = 1280
export const PAGE_HEIGHT = 800
export const PAGE_MIN_WIDTH = 320
export const DOWNLOAD_MAX_BYTES = 524_288_000
export function openableUrl(input: string): string | null
export function fitPage(width: number, height: number): { width: number; height: number; zoom: number } | null
export function formatBytes(bytes: number | null): string

// src/shared/contracts.ts (add-only)
export interface PendingDownload { id: string; name: string; site: string; bytes: number | null }
export type BrowserPlacement = 'parked' | 'panel' | 'window'
export interface BrowserState {
  exists: boolean
  url: string            // '' when no page or about:blank
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  placement: BrowserPlacement
  downloads: PendingDownload[]
}
export type BrowserBounds = { x: number; y: number; width: number; height: number }
export type BrowserBoundsResult = 'shown' | 'hidden' | 'too-narrow' | 'elsewhere' | 'no-page'
// Profile: browserEnabled?: boolean   /** Slice 112: sessions of this profile get the built-in browser. Absent = on. */
// NewProfile: 'browserEnabled' joins the Partial<Pick<...>> list.
// ClaunesApi:
//   browser: {
//     state(sessionId: SessionId): Promise<BrowserState>
//     navigate(sessionId: SessionId, url: string): Promise<void>      // openableUrl null -> rejects 'Only http and https addresses can be opened.'
//     back(sessionId: SessionId): Promise<void>
//     forward(sessionId: SessionId): Promise<void>
//     reload(sessionId: SessionId): Promise<void>
//     setBounds(sessionId: SessionId, host: 'panel' | 'window', rect: BrowserBounds | null): Promise<BrowserBoundsResult>
//     answerDownload(sessionId: SessionId, downloadId: string, answer: 'save' | 'refuse'): Promise<void>
//     popOut(sessionId: SessionId): Promise<void>      // 112c
//     bringBack(sessionId: SessionId): Promise<void>   // 112c
//   }
// ClaunesEvents:
//   'browser:state': { sessionId: SessionId; state: BrowserState }
//   'browser:activity': { sessionId: SessionId; reveal: boolean }
// src/shared/ipc.ts API_GROUPS: 'browser' appended.

// src/main/browser/jar.ts
export type JarOwner = { kind: 'profile'; id: string } | { kind: 'account'; id: string }
export function jarPartition(owner: JarOwner): string
export function plainChromeUserAgent(defaultUserAgent: string, appName: string): string

// src/main/browser/host.ts: everything Electron, so tests use tests/fakes/fakeBrowserHost.ts
export interface PageView {
  send(method: string, params?: Record<string, unknown>): Promise<any>   // CDP
  load(url: string): Promise<void>
  stop(): void
  reload(): void
  goBack(): void
  goForward(): void
  canGoBack(): boolean
  canGoForward(): boolean
  url(): string
  title(): string
  loading(): boolean
  zoom(): number
  place(window: 'parking' | 'main' | 'own', bounds: BrowserBounds, zoom: number): void
  on(event: 'loaded' | 'failed' | 'navigated' | 'title' | 'loading' | 'console' | 'gone' | 'popup' | 'will-leave', listener: (...args: any[]) => void): void
  close(): void
}
export interface DownloadLike {
  filename(): string; url(): string; totalBytes(): number; receivedBytes(): number
  setSavePath(path: string): void; pause(): void; resume(): void; cancel(): void
  on(event: 'updated' | 'done', listener: (state: 'completed' | 'cancelled' | 'interrupted' | 'progressing') => void): void
}
export interface PageHost {
  create(owner: JarOwner, onDownload: (item: DownloadLike, view: PageView) => void): Promise<PageView>   // B2.2, B2.3, B1.4
  hostZoom(window: 'main' | 'own', sessionId: string): number
}

// src/main/browser/pages.ts
export interface BrowserPagesDeps {
  host: PageHost
  ownerOf(sessionId: SessionId): JarOwner | null
  downloadDirOf(sessionId: SessionId): string | null          // null for a chat
  isViewed(sessionId: SessionId): boolean
  publish<K extends 'browser:state' | 'browser:activity'>(event: K, payload: ClaunesEvents[K]): void
  fs?: { exists(path: string): boolean; mkdir(path: string): void }
  now?: () => number
}
export class BrowserPages {
  constructor(deps: BrowserPagesDeps)
  ensure(sessionId: SessionId): Promise<Page>
  state(sessionId: SessionId): BrowserState
  setBounds(sessionId: SessionId, host: 'panel' | 'window', rect: BrowserBounds | null): BrowserBoundsResult
  answerDownload(sessionId: SessionId, downloadId: string, answer: 'save' | 'refuse'): void
  close(sessionId: SessionId): void
  closeAll(): void
  act<T>(page: Page, action: () => Promise<T>): Promise<T>   // 112b, B10.3
}
// Page (112b): gains `readonly jar: string` (B10.2). pages.ts exports `JAR_WAIT_MS = 20_000` and `JAR_BUSY = 'The browser is busy with another session on this profile. Try again.'`

// src/main/browser/server.ts
export interface BrowserPort {
  serverFor(sessionId: SessionId, opts: { chat: boolean; chrome: boolean }): McpSdkServerConfigWithInstance
  close(sessionId: SessionId): void
}
export function browserInstructions(opts: { chat: boolean; chrome: boolean }): string
export function browserServer(pages: BrowserPages, sessionId: SessionId, opts: { chat: boolean; chrome: boolean }): McpSdkServerConfigWithInstance
export type BrowserHandlers = Record<(typeof BROWSER_READ_TOOLS)[number] | (typeof BROWSER_ACTION_TOOLS)[number], (input: unknown) => Promise<{ text: string; isError?: boolean; image?: string }>>
export function browserHandlersOf(config: unknown): BrowserHandlers | undefined   // WeakMap, as linkHandlersOf

// src/main/browser/downloads.ts
export function safeFileName(name: string): string
export function uniqueName(name: string, exists: (name: string) => boolean): string | null   // null after (999)

// src/main/browser/window.ts (112c)
export function browserWindowTitle(title: string, testCopy: boolean): string
```

## Decisions

Followed as numbered: 80 (no secret on argv: an `sdk` server never reaches it), 99 (sessions in view), 606-617 (Claude in Chrome, unchanged), 611 (only real launches),
1259-1269 (session grants of connector tools; no lasting grant here). Revised: 619-620 (the note of slice 64 is not sent to a session with the built-in browser, P21).

Asked of waldo on 2026-11-26; P1-P22 are decisions 1270-1291 in `DECISIONS.md`, in order:

| P | Choice | waldo's answer |
|---|---|---|
| P1 | Where the browser shows | A right-panel tab, with the ability to unhook it into its own window ("Right panel tab, but the ability to unhook it to make it its own window"). |
| P2 | Who shares website logins | Per profile, kept on disk. |
| P3 | When a session gets the tools | A profile switch `Built-in browser`, on by default for new and existing profiles. |
| P4 | Which sessions | Claude sessions and plain chats. Not Codex, not Copilot. A nested session has its own page on its profile's jar. |
| P5 | Chats (no profile) | One kept jar per account for its chats; always on, no switch. |
| P6 | Page size | Always 1280x800, scaled to fit. |
| P7 | Tools | The core set: navigate, go_back, go_forward, reload, screenshot, read_page, click, type, press_key, scroll, run_javascript, read_console. |
| P8 | Approvals | Reading never asks (screenshot, read_page, read_console); the nine action tools ask like a connector tool; other permission modes follow their own rule. |
| P9 | Addresses | http and https to any host, localhost and LAN included; every other scheme refused. The safety rule gets the written exception of B9. |
| P10 | Left out | Tabs, uploads, site permission prompts and "clear website data" are out; downloads are in. |
| P11 | Lifetime | Until the session is marked Done or Claunes quits; no cap, no idle timeout; after a restart a blank page, logins kept. |
| P12 | Lasting grant | Session grant only: Allow once, Allow for this session, Deny. No "Always allow on <account>". |
| P13 | The save question of a download | A bar in the browser (tab and window), for the model's downloads and waldo's own, in every permission mode; the dot, auto-open when in view, and the model is told. |
| P14 | Download rules | Always ask; 500 MB cap; an existing name gets ` (2)`, ` (3)`; saved to `<session folder>/downloads/`; refused in a chat. Revised 2026-11-26 (decision 1292): the file waits in a staging folder under userData and moves to `downloads/` only on Save. |
| P15 | Tab UI and auto-open | Toolbar with back, forward, reload, an address field waldo can type in, Open in window. The first browser tool call of a launch opens the panel on the Browser tab, only for a session in view, once per launch; else the dot. |
| P16 | Small rules 1-9 | Approved all nine: page created at the first tool call or address, not on tab open; address field adds https:// (http:// for localhost and 127.0.0.1), no search; jars under Electron userData, a deleted profile's jar stays; the switch applies at the next start, the tab follows at once; continuing on another profile closes the page; the limits of B4; the page hides behind Claunes dialogs; a refused download may leave an empty folder; screenshots to the model are checked in M1. (Rule 8, "a refused download may leave an empty folder", revised by decision 1292: a refused download makes no `downloads` folder at all, it is made at Save.) |
| P17 | User agent | Plain Chrome: the Electron and app tokens removed. |
| P18 | The window | Page plus the same toolbar, with `Back to panel`; closing it brings the page back. |
| P19 | Wording | Every string of B4.7 (session text), B7 and B8 as drafted in the question's preview. |
| P20 | Parts | Three parts, 112a, 112b, 112c, in that order, never in parallel. |
| P21 | Claude in Chrome | Keep both switches as they are; a session with the built-in browser no longer gets the slice 64 note; with both on the model is told which is which. |
| P22 | Chat wording | "...with the website logins kept for the chats of this account." plus "Downloads are not available in a chat." |

Asked of waldo on 2026-11-26 after 112a landed (the zoom finding of its review); P23-P27 are decisions 1293-1297 in `DECISIONS.md`, in order:

| P | Choice | waldo's answer |
|---|---|---|
| P23 | Two pages of one jar on one origin want different zooms | Each page sets its own zoom again before every tool action; a briefly flickering panel is acceptable. |
| P24 | Which part carries it | Fold into 112b: `pages.ts`, `tools.ts` and their tests join 112b's edits (the parts never run in parallel). |
| P25 | Concurrent actions of one jar | One at a time per jar, in call order; after each action the other shown pages of that jar get their own zoom back. |
| P26 | Queue limit | Give up after 20 s with `The browser is busy with another session on this profile. Try again.`; the action never runs. |
| P27 | `read_console` | Skips the queue and the re-zoom; the other eleven tools use both. |

Asked of waldo on 2026-11-26 after 112b landed (the zoom gap of its review); P28-P29 are decisions 1315-1316 in `DECISIONS.md`, in order:

| P | Choice | waldo's answer |
|---|---|---|
| P28 | Re-applies outside the queue (B10.7) | Fix it in 112c: an event re-apply is skipped while another page of the jar holds the queue, and the action's end restores every shown page of the jar including the acting one; a re-apply of a page that is not shown, with the queue free, restores every shown page of its jar. |
| P29 | Which shown pages are restored | All shown pages of the jar, whatever their origin. |

## Tests (Red first)

Vitest, no Electron: every main test builds `BrowserPages` on `tests/fakes/fakeBrowserHost.ts` (a `PageHost` whose `PageView` records `send`, `load` and `place` calls,
answers scripted CDP results and fires events on demand, plus a `FakeDownload`). No test loads a real page; none touches the network.

112a:

- `tests/browserShared.test.ts` T1: `openableUrl` table: `example.com` gives `https://example.com/`; `localhost:3000/x` gives `http://localhost:3000/x`; `127.0.0.1` gives `http://127.0.0.1/`; `http://a.b` kept; `file:///etc/hosts`, `javascript:alert(1)`, `chrome://settings`, `about:blank`, `` and a 2,049 character string give null.
- `tests/browserShared.test.ts` T2: `fitPage(640, 2000)` is `{ width: 640, height: 400, zoom: 0.5 }`; `fitPage(2000, 500)` is `{ width: 800, height: 500, zoom: 0.625 }`; `fitPage(319, 900)` is null; `fitPage(320, 200)` is `{ width: 320, height: 200, zoom: 0.25 }`.
- `tests/browserShared.test.ts` T3: `formatBytes(null)` `size unknown`; `1` gives `1 KB`; `1_048_575` gives `1024 KB`; `13_002_342` gives `12.4 MB`.
- `tests/browserJar.test.ts` T4: `jarPartition` for a profile and an account id gives the two strings of B1.1; an id `../x` throws `Invalid jar owner.`
- `tests/browserJar.test.ts` T5: `plainChromeUserAgent(<the default of the table> + ' claunes-agents/0.15.3', 'claunes-agents')` equals the default without ` Electron/45.2.3` and without the app token.
- `tests/browserPages.test.ts` T6: `ensure` twice for one session creates one view; the fake's log starts `place parking 1280x800 zoom 1`, `load about:blank`, `attach`, `Runtime.enable`, `Page.enable`, `Emulation.setFocusEmulationEnabled`.
- `tests/browserPages.test.ts` T7: two sessions with owners `profile:p1` and `profile:p2` create views on two different partitions; two sessions of `p1` create two views on the same partition.
- `tests/browserPages.test.ts` T8: `ensure` for a session whose `ownerOf` is null rejects with `The browser is not available for this session.`
- `tests/browserPages.test.ts` T9: `setBounds(id, 'panel', { x: 10, y: 50, width: 640, height: 900 })` with host zoom 1 returns `shown` and places `main` at `10,50 640x400` zoom 0.5; with `width: 300` returns `too-narrow` and places `parking 1280x800 zoom 1`; with `null` returns `hidden`; for an unknown session returns `no-page`; `width: NaN` throws `Invalid bounds.`
- `tests/browserPages.test.ts` T10: the fake fires `popup` with `https://a.example/x`: the view loads it; with `file:///etc/hosts`: nothing loads.
- `tests/browserPages.test.ts` T11: the fake fires `will-leave` with `file:///etc/hosts`: `stop()` is called; with `https://a.example`: not called.
- `tests/browserPages.test.ts` T12: `close(id)` cancels a waiting download, calls the view's `close()`, and `state(id).exists` is false; a second `ensure` creates a new view.
- `tests/browserPages.test.ts` T13: three `navigated` events within 100 ms (fake clock) publish one `browser:state` with the last URL.
- `tests/browserPages.test.ts` T14: the fake fires `gone`: the page is closed and the next tool result of that session ends with `Note: The page crashed and was closed.`
- `tests/browserTools.test.ts` T15: `navigate { url: 'file:///x' }` is `isError` `Only http and https addresses can be opened.` and the view loaded nothing.
- `tests/browserTools.test.ts` T16: `navigate { url: 'example.com' }`, the fake fires `loaded` with title `Example`: `Opened https://example.com/\nTitle: Example`; the fake fires `failed` (-105, `ERR_NAME_NOT_RESOLVED`): `isError` `Could not open https://example.com/: ERR_NAME_NOT_RESOLVED`; nothing fires for 30,000 ms (fake clock): `Still loading after 30 s: https://example.com/`.
- `tests/browserTools.test.ts` T17: `click { x: 100, y: 60 }` sends, in order, the two-frame `Runtime.evaluate`, `mouseMoved`, `mousePressed`, `mouseReleased` at 100, 60 and answers `Clicked at (100, 60).`; `click { x: 1280, y: 0 }` is `isError` `Coordinates must be inside the 1280x800 page.` and sends nothing.
- `tests/browserTools.test.ts` T18: `screenshot` with fake zoom 0.5 and `devicePixelRatio` 1 sends `Page.captureScreenshot` with `clip.scale === 0.5`, and the result has an image block with the fake's base64 and the text `Screenshot of <url> (1280x800).`
- `tests/browserTools.test.ts` T19: `read_page` formats a scripted `{ url, title, text, cut: true, elements: [{ role: 'button', name: 'Go', x: 100, y: 60, off: false }, { role: 'a', name: 'More', x: 50, y: 1900, off: true }] }` exactly as B4.6, and `elements: []` as `Elements: none`.
- `tests/browserTools.test.ts` T20: `type` with 10,001 characters is the `isError` of B4.3; with `abc` sends `Input.insertText` and answers `Typed 3 characters.`
- `tests/browserTools.test.ts` T21: `press_key { key: 'Enter' }` sends `keyDown` with `windowsVirtualKeyCode: 13` and `text: '\r'`, then `keyUp` without `text`; `{ key: 'F5' }` is `isError` and starts `Unknown key. Use one of: Enter, Tab,`.
- `tests/browserTools.test.ts` T22: `scroll { dy: 6000 }` is `isError` `Scroll by at most 5,000 pixels.`; `{ dy: 600 }` sends `mouseWheel` at 640, 400 with `deltaY: 600` and answers `Scrolled. The page is at (0, 600).` from the scripted evaluate.
- `tests/browserTools.test.ts` T23: `run_javascript` with a scripted value of 30,000 characters is cut at 20,000 and ends `(cut at 20,000 characters)`; a scripted `exceptionDetails` is `isError` with its description.
- `tests/browserTools.test.ts` T24: `read_console` after 205 scripted console events lists 200 lines, the first being event 6; with none: `No console messages.`
- `tests/browserDownloads.test.ts` T25: `safeFileName('../../a:b.txt')` is `a_b.txt`; `safeFileName('.env')` is `_env`; `safeFileName('')` is `download`; `uniqueName('a.txt', (n) => n === 'a.txt' || n === 'a (2).txt')` is `a (3).txt`.
- `tests/browserDownloads.test.ts` T26: a `FakeDownload` of 1,000 bytes on a session with a temp `downloadDirOf`: the log is `on done`, `on updated`, `setSavePath <dir>/report.bin`, `pause`; `state.downloads` has one entry with `bytes: 1000`; the next tool result ends with `Note: A download of report.bin is waiting for the user in the Browser tab.`
- `tests/browserDownloads.test.ts` T27: `answerDownload(..., 'save')` calls `resume`; the fake fires `done completed`: `state.downloads` is empty and the note is `Saved report.bin to downloads/report.bin.`; `answerDownload(..., 'refuse')` on another calls `cancel` and gives `The user refused the download of report.bin.`; an unknown id throws `Unknown download.`
- `tests/browserDownloads.test.ts` T28: `totalBytes` 524,288,001 is cancelled at once with the 500 MB note and never paused; a download of unknown size whose `updated` reports 524,288,001 received is cancelled with the same note; a chat session (`downloadDirOf` null) is cancelled with `Downloads are not available in a chat.` and no folder is made in the temp dir.
- `tests/browserServer.test.ts` T29: `browserInstructions({ chat: false, chrome: false })` and `({ chat: true, chrome: false })` equal the two texts of B4.7; with `chrome: true` each ends with the Chrome sentence.
- `tests/browserServer.test.ts` T30: `browserHandlersOf(browserServer(...))` has exactly the twelve tool names; a first `navigate` while `isViewed` is true publishes `browser:activity` with `reveal: true` and the second with `reveal: false`; a first call while not viewed publishes `reveal: false` and the next call while viewed `reveal: true`.
- `tests/browserManager.test.ts` T31 (sessions harness, fake SDK, a `BrowserPort` stub): a launch of a session whose profile has no `browserEnabled` has `options.mcpServers['claunes-browser']` and the three read tool names in `options.allowedTools`; with `browserEnabled: false` it has neither; a chat has both regardless of any profile.
- `tests/browserManager.test.ts` T32: `canUseTool('mcp__claunes-browser__read_page', ...)` is never called by the fake for an allowed tool, and `canUseTool('mcp__claunes-browser__click', { x: 1, y: 1 })` raises a `permission_request` whose `offersSession` is true and whose `alwaysOn` is undefined; answering `allow_session` makes a second `click` resolve `allow` with no new request; answering `allow_always` throws `Always allow is only offered for connector tools.`
- `tests/browserManager.test.ts` T33: with the profile's `chromeEnabled` false and the browser on, the link server of the launch was built without `chrome` (the `serverFor` spy of the harness saw no `chrome` key); with `browserEnabled: false` it saw `chrome: 'off'`.
- `tests/browserManager.test.ts` T34: `markDone(id)` calls the stub's `close(id)`; `continueOnAccount(id, other)` calls `close(id)` and not `close(<continuation id>)`.
- `tests/browserIpc.test.ts` T35: `browser.navigate(id, 'ftp://x')` rejects with `Only http and https addresses can be opened.`; `browser.navigate(id, 'example.com')` ensures the page and loads `https://example.com/`; `browser.setBounds(id, 'sideways', null)` rejects with `Invalid host.`
- `tests/profilesBrowser.test.ts` T36 (temp `CLAUNES_HOME`): a created profile lists `browserEnabled: true`; a `profiles.json` written without the field lists `true`; `update({ browserEnabled: false })` persists and lists `false`; the IPC parser rejects `browserEnabled: 'yes'` with `"browserEnabled" must be true or false.`

**Mutation 112a (named `M-guard`):** in `tools.ts` `navigate`, load `url` as given instead of the result of `openableUrl(url)`. `tests/browserTools.test.ts` T15 must fail.

112b:

- `tests/browserPanelTabs.test.ts` T37: `panelTabsFor` table: chat on Claude `['overview', 'browser']`; chat on Codex `['overview']`; Claude session, switch on `['overview', 'files', 'terminal', 'browser']`; switch off and Codex and Copilot sessions `['overview', 'files', 'terminal']`.
- `tests/panelState.test.ts` (edit) T38: `parsePanelState('{"open":true,"width":340,"tab":"browser"}').tab` is `browser`.
- `tests/browserModel.test.ts` T39: `nextDot(false, 'activity')` true; `nextDot(true, 'shown')` false; `surfaceHidden` is true for a document holding `<div role="dialog">` and false without.
- `tests/browserTabView.test.ts` T40 (jsdom, stub `api.browser`): with `exists: false` the tab renders `No page yet. Type an address above, or ask Claude to open one.` and no surface; with `exists: true` and a `setBounds` stub answering `too-narrow` it renders the too-narrow text; answering `shown` it renders neither text.
- `tests/browserTabView.test.ts` T41: with `visible` false the surface calls `setBounds(id, 'panel', null)`; on unmount it calls it again with `null`; adding a `[role="dialog"]` element to the body makes the next call `null`.
- `tests/browserTabView.test.ts` T42: a state with one download renders `report.bin from files.example, 12.4 MB`, `Save` and `Refuse`; clicking `Save` calls `answerDownload(id, <download id>, 'save')`.
- `tests/browserToolbarView.test.ts` T43: typing `ftp://x` and Enter shows `Only http and https addresses can be opened.` with `role="alert"` and calls nothing; typing `example.com` and Enter calls `navigate(id, 'https://example.com/')`; `Back` is disabled when `canGoBack` is false; the button `Open in window` is absent.
- `tests/profileFormBrowser.test.ts` T44: the form of a Claude profile shows the switch `Built-in browser`, checked for a profile without the field, with the hint of B7.9; a Codex profile's form does not show it; submitting after a click sends `browserEnabled: false`.

- `tests/browserPages.test.ts` (edit) T50 (fake host with shared zoom, B10.6): pages A and B of one jar, both navigated to `https://a.example/`; `setBounds(A, 'panel', { x: 10, y: 50, width: 640, height: 900 })` with host zoom 1; then `act(B, fn)` where `fn` records `B.view.zoom()`: `fn` saw 1; the fake log of B shows `place parking 1280x800 zoom 1` and then the two-frame `Runtime.evaluate` before anything `fn` sent; after `act` resolves, the last placement of A is `main 10,50 640x400 zoom 0.5` and `A.view.zoom()` is 0.5.
- `tests/browserPages.test.ts` (edit) T51: two `act` calls on one jar whose first `fn` waits on a deferred: the second `fn` has not started; resolving the first starts the second. An `act` on a page of another jar started meanwhile runs at once.
- `tests/browserPages.test.ts` (edit) T52 (fake timers): an `act` queued behind one that never resolves rejects after 20,000 ms with `The browser is busy with another session on this profile. Try again.` and its `fn` never ran; it does not reject at 19,999 ms; after the first resolves, a third `act` on that jar runs (the timed-out call left the queue).
- `tests/browserPages.test.ts` (edit) T53: when the re-zoom `place` throws (`The main window is not open.`), `act` still runs `fn` and resolves with its value; when the restore of a shown page of the jar throws, `act` still resolves.
- `tests/browserPages.test.ts` (edit) T54: an `act` whose `fn` rejects with `boom`: the shown page of the jar is still restored, the next queued `act` runs, and the call rejects with `boom`.
- `tests/browserTools.test.ts` (edit) T55: `click { x: 5, y: 5 }` for B sends, in order, B's re-zoom `place`, the two-frame `Runtime.evaluate`, then the click's own frames and three mouse events; `read_console` for B while an `act` of its jar is held by a deferred answers at once and sends no `place`.
- `tests/browserTools.test.ts` (edit) T56 (fake timers): `navigate { url: 'https://b.example/' }` for B while its jar is held for 20,000 ms returns `{ isError: true, text: 'The browser is busy with another session on this profile. Try again.' }` and loads nothing.

**Mutation 112b (named `M-tabs`):** in `panelTabsFor`, drop the `claude` condition for a session. `tests/browserPanelTabs.test.ts` T37 must fail (Codex row).

**Mutation 112b (named `M-rezoom`, B10):** in `act`, remove the re-zoom `place` before the action. `tests/browserPages.test.ts` T50 must fail. Both mutations are run and reverted.

112c:

- `tests/browserWindow.test.ts` T45: `browserWindowTitle('Fix login', false)` is `Browser - Fix login`; with `testCopy` true it starts with `windowTitle(true)` and holds no U+2014.
- `tests/browserWindow.test.ts` T46 (fake window deps, as `tests/diffWindow.test.ts`): `popOut(id)` twice creates one window and focuses it the second time; its load query has `view: 'browser'` and `session: id`.
- `tests/browserPages.test.ts` (edit) T47: after `popOut`, `state.placement` is `window` and `setBounds(id, 'panel', rect)` returns `elsewhere` and places nothing; `setBounds(id, 'window', { x: 0, y: 72, width: 1280, height: 800 })` places `own` at zoom 1; `bringBack(id)` gives `placement: 'parked'`, places `parking`, and closes the window; the window's `closed` event does the same.
- `tests/browserWindowApp.test.ts` T48 (jsdom): `BrowserWindowApp` renders the toolbar with `Back to panel` and no `Open in window`; clicking it calls `bringBack`.
- `tests/browserTabView.test.ts` (edit) T49: a `setBounds` answer `elsewhere` renders `The browser of this session is open in its own window.` and `Bring back`; the toolbar of the tab now has `Open in window`, which calls `popOut`.

- `tests/browserPages.test.ts` (edit) T57 (fake host with shared zoom): A shown in the panel at zoom 0.5 on `https://a.example/`, B parked on the same jar and origin; after an `act(B, ...)` has resolved, B's view emits `loaded`: A's last placement is again `main ... zoom 0.5` and `A.view.zoom()` is 0.5.
- `tests/browserPages.test.ts` (edit) T58: while `act(B, fn)` holds the jar (fn waits on a deferred), A's view emits `loaded`: no `place` is logged for A until the deferred resolves; after `act` resolves, A's last placement is its panel placement at 0.5.
- `tests/browserPages.test.ts` (edit) T59: A shown in the panel performs `act(A, fn)` in which `fn` navigates A to `https://b.example/` (fake zoom of that origin is 1): after `act` resolves, `A.view.zoom()` is 0.5 (the acting page is restored too).
- `tests/browserPages.test.ts` (edit) T60: a parked page C on another jar emitting `loaded` places nothing on the pages of jar J.

**Mutation 112c (named `M-late`, B10.7):** in `eventReapply`, drop the restore of the shown pages after a parked page's re-apply. `tests/browserPages.test.ts` T57 must fail. Both 112c mutations are run and reverted.

**Mutation 112c (named `M-elsewhere`):** in `pages.ts` `setBounds`, remove the `'elsewhere'` early return. `tests/browserPages.test.ts` T47 must fail.

## Smoke

All on a test copy with the fake SDK; pages come only from a server the smoke starts on 127.0.0.1.

```
scripts/build-app-copy.sh --adhoc                                             # prints the path of the new bundle under builds/<stamp>/
python3 -m http.server 8765 --bind 127.0.0.1 --directory "$(mktemp -d)" &     # an empty folder is enough: the listing page has a title
CLAUNES_HOME="$(mktemp -d)" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_APP="<that bundle>" scripts/smoke.sh 9333
```

`smoke.sh` sets `--user-data-dir` (under that `CLAUNES_HOME`) and `CLAUNES_TEST_COPY=1` itself; `CLAUNES_FAKE_SDK=1` (`src/main/index.ts:139`) gives the dev fake SDK.
Never `npm run app` from inside a Claunes session (it writes `dist/`).

112a (through `node scripts/eval-window.mjs <port> '<expression>'`; profile `Test-Browser`, a session in a scratch folder):

1. Send `browse http://127.0.0.1:8765/`. Expect in the window text (`node scripts/read-window.mjs <port>`) a tool card `claunes-browser: navigate`, one `claunes-browser: read_page`, and `Browsed (fake).`
2. `await window.claunes.browser.state('<session id>')` gives `exists: true`, `url: 'http://127.0.0.1:8765/'`, `placement: 'parked'`.
3. A second session on a second profile `Test-Browser-2`, same message: both states exist; `ls "$CLAUNES_HOME/electron-user-data/Partitions"` shows `claunes-browser-profile-<id1>` and `claunes-browser-profile-<id2>`.
4. `await window.claunes.browser.navigate('<session id>', 'file:///etc/hosts')` rejects with `Only http and https addresses can be opened.`
5. Mark the first session Done: its state is `exists: false`.

112b: open the session; the panel shows the tab `Browser`; after `browse http://127.0.0.1:8765/` in a session in view the panel is open on that tab; `read-window` shows the
address `http://127.0.0.1:8765/` in the field; type `127.0.0.1:8765` and Enter through `eval-window`: the state's URL follows. In the profile form of `Test-Browser` the
switch `Built-in browser` is on; turn it off, start a new session: no `Browser` tab, and `browse ...` answers `This run has no browser tools (fake).`
Shared zoom (B10), switch back on: two sessions A and B of `Test-Browser`; first widen the panel and pick the tab (`node scripts/eval-window.mjs <port> 'localStorage.setItem("claunes.panel", JSON.stringify({ open: true, width: 640, tab: "browser" })); location.reload()' index.html`); A in view, sent
`browse http://127.0.0.1:8765/?a`; then B sent `browse http://127.0.0.1:8765/?b`. After B's answer: `node scripts/eval-window.mjs <port> 'innerWidth+"x"+innerHeight' '?a'`
is `1280x800` (B, parked, takes the shared zoom of the origin afterwards and is not 1280x800 then; B is 1280x800 during its own action: `browser click` on a button of B's page hits). Before B's message, A's `browser.state` must say `placement: 'panel'`; otherwise the smoke did not test anything.

112c, late load (B10.7): as the B10 smoke of 112b (panel 640 wide, or 500 when the hidden window is too small, A shown), serve a `b.html` with a link `<a href="/?late">` at (100, 100); B sends `browse http://127.0.0.1:8765/b.html`, then `browser click 100 100`; 2 s after B's answer, the `'?a'` page is `1280x800`.
112c: click `Open in window` through `eval-window`: `node scripts/eval-window.mjs <port> 'document.title' view=browser` answers; the tab shows
`The browser of this session is open in its own window.`; `Bring back` closes that page target.

Stop only the smoke's own pid and the http server it started.

### Manual steps for waldo (the installed app, after the part lands)

- **M1 (after 112a and 112b, needs a login):** in a session of a `Test-*` profile ask "open example.com in the built-in browser, take a screenshot and tell me the colour
  of the heading". The answer must describe the picture. If the model says it got no image: report it; that becomes a follow-up slice (P16, rule 9). `read_page` keeps
  working meanwhile.
- **M2 (the goal):** two sessions at the same time, one on the Dynex profile and one on the iFacto profile, each asked to open a different site and click through it. Both
  work at once; neither needs the Chrome extension.
- **M3:** log in to a Business Central or Azure DevOps site in the Browser tab (Microsoft sign-in with MFA), quit Claunes, reopen, start a new session on that profile and
  ask it to open the site: still signed in. A session on another profile is not.
- **M4:** in Ask mode the first `navigate` raises a card with Allow once, Allow for this session and Deny, and no "Always allow"; after "Allow for this session" the next
  `navigate` asks nothing; `screenshot` never asks.
- **M5:** click a download link yourself while the session is idle: the bar appears; `Save` puts the file in `<session folder>/downloads/`.

## Files

Owned and edited: the frontmatter. One-concern edits to shared files:

- `src/shared/contracts.ts` (112a): the types and members of Interfaces, add-only; (112c) nothing new (popOut and bringBack are declared by 112a and throw `Not available yet.` until 112c).
- `src/shared/ipc.ts` (112a): `'browser'` appended to `API_GROUPS`.
- `src/main/ipc/index.ts` (112a): `import { registerBrowser } from './browser'` in group order and `registerBrowser()` after `registerBrain()`.
- `src/main/index.ts` (112a): one `will-quit` step `browserPages().closeAll()` in the sequence at `:113`.
- `src/main/sessions/manager.ts` (112a): B5.1-B5.4 only. `src/main/sessions/singleton.ts`: the dep `browser`. `src/main/sessions/devFakeSdk.ts`: B5.8.
- `src/main/profiles/store.ts`, `src/main/ipc/profiles.ts` (112a): B5.6.
- `CLAUDE.md` (112a): B9. `docs/SDK-FACTS.md` (112a): B0. `README.md`: one paragraph per part under the feature list.
- `src/renderer/src/panel/panelState.ts`, `RightPanel.tsx`, `src/renderer/src/overview/SessionView.tsx`, the profile files (112b): B7.1, B7.8, B7.9.
- `src/renderer/src/main.tsx` (112c): the `view === 'browser'` branch.
- `src/main/browser/pages.ts`, `src/main/browser/tools.ts`, `tests/fakes/fakeBrowserHost.ts`, `tests/browserPages.test.ts`, `tests/browserTools.test.ts` (112b): B10 only.
  `scripts/probe-browser-views.mjs` (112b): check 4a only. `docs/SDK-FACTS.md` (112b): the 4a results, add-only.

Not edited by any part: `src/preload/**`, `src/main/sessions/chrome.ts`, `src/main/sessionLinks/**`, `src/renderer/src/chat/PermissionCard.tsx`, `src/main/sessions/toolGrants.ts`.

## Done when

Per part: `npm test`, `npm run typecheck`, `npm run build` pass; the part's smoke passed; its named mutation made its named test fail and was reverted; README and the
part's `STATUS.md` row are updated; `claunes-reviewer` returned LAND; then land on main with `Slice 112a:` (b, c) in the commit title. 112a also: the probe of B0 ran with
every expected result, and `docs/SDK-FACTS.md` has the new section. The slice is done when M2 passed on waldo's Mac.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (B0 is step 1 of 112a; probe 4a of B10.1 is step 1 of 112b; the one thing no probe without a login can show is M1.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
