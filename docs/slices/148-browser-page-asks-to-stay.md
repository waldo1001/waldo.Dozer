---
slice: 148
title: Browser page asks to stay
parts: 148
depends: 143
owns.148: scripts/probe-browser-unload.mjs, scripts/fixtures/browser-frames/stay.html, src/main/browser/leaveDialog.ts, tests/browserStay.test.ts, tests/browserLeaveDialog.test.ts
edits.148: src/main/browser/host.ts, src/main/browser/electronHost.ts, src/main/browser/pages.ts, src/main/browser/instance.ts, src/main/browser/toolset/load.ts, src/main/browser/toolset/navigate.ts, src/main/browser/toolset/goBack.ts, src/main/browser/toolset/goForward.ts, src/main/browser/toolset/reload.ts, src/main/ipc/browser.ts, tests/fakes/fakeBrowserHost.ts, tests/browserToolNavigate.test.ts, tests/browserIpc.test.ts, docs/SDK-FACTS.md, docs/slices/STATUS.md, README.md
---

# Slice 148: Browser page asks to stay

`queued`, released by waldo 2026-12-03. Depends on: 143 (done; the browser toolset of slices 138 to 143). Follows decisions 1270 to 1297 (slice 112) and 1591 to 1611 (slice 138). Decisions of this slice: 1631 to 1635 and 1627
(P1 to P6 below). Owns: `scripts/probe-browser-unload.mjs`, `scripts/fixtures/browser-frames/stay.html`, `src/main/browser/leaveDialog.ts`, `tests/browserStay.test.ts`,
`tests/browserLeaveDialog.test.ts`. One part; its first step is a probe. Runs in parallel with slice 147 (no shared file).

## Goal

A page can ask to stay when it is left (`beforeunload`; Business Central does while a card is open). Today the built-in browser then stays without a word: `navigate` answers
`Opened <the old address>`, and waldo's own toolbar does nothing. After this slice the model is told, and can leave with `leave: true`; waldo gets a `Leave this page?` dialog for what
he does in the toolbar. Found in a functional test against Business Central on 2026-12-03 (GitHub issue #20 stays closed).

Out of scope, by name: a dialog for a link waldo clicks inside the page (the page stays, P2); `alert`, `confirm` and `prompt` of a page; closing a page (it never asks, P6 rule 4);
frames of another site (slice 144).

## Verified against the code (2026-12-03, commit 968d5cb, and the live page of a Business Central sandbox)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| With a card open, the frame of Business Central has `window.onbeforeunload = () => this.onBeforeUnload()`, and it returned `If you choose to continue, then all open dialog boxes will be closed.` when `navigate` ran; on the list page (no card) the same `navigate` loaded | live `run_javascript` (the handler wrapped to record its answer), then `navigate` to `?page=119` | the page asks to stay from inside a same-site frame |
| That `navigate` answered `Opened https://businesscentral.dynamics.com/...page=50...` with the title of the card; `location.href` was unchanged | the tool results of the functional test | the bug: a stay is reported as a load |
| Electron 45.2.3: `will-prevent-unload` is "Emitted when a `beforeunload` event handler is attempting to cancel a page unload. Calling `event.preventDefault()` will ignore the `beforeunload` event handler and allow the page to be unloaded." | `node_modules/electron/electron.d.ts:18725-18734`; `node_modules/electron/package.json` | B2 builds on it; the probe (B0) proves it for a `WebContentsView` and a frame |
| Nothing listens to `will-prevent-unload` | `grep -rn "will-prevent-unload" src` is empty; the listeners of the view are at `src/main/browser/electronHost.ts:57-87` | B2 adds the listener |
| `docs/SDK-FACTS.md` records nothing about `beforeunload` | `grep -n "unload" docs/SDK-FACTS.md` is empty | the probe is step 1 and records it |
| `Page.load(start, requested)` resolves on `loaded`, `failed` (not code -3) or after 30 s; `LoadResult` is `loaded`, `failed` or `timeout` | `src/main/browser/pages.ts:53`, `:117-144` | B3 adds `stayed` |
| A tool action runs inside `BrowserPages.act`, which holds the turn of the page's jar: `turn.running` and `turn.holder === page` | `pages.ts:147-152`, `:334-374`; `src/main/browser/toolset/index.ts:49` | B4: that is how a model action is told from waldo's |
| `navigate` loads with `page.load(() => void page.view.load(url), url)`; `go_back`, `go_forward` and `reload` with `page.load(() => page.view.goBack(), null)` and the like | `toolset/navigate.ts:17`, `goBack.ts:11`, `goForward.ts`, `reload.ts:10` | B5 passes `leave` |
| `loadOutcome` turns a `LoadResult` into the tool's text | `toolset/load.ts:23-30` | B5 adds the two new texts |
| waldo's toolbar calls `page.view.load(target)`, `goBack()`, `goForward()` and `reload()` directly | `src/main/ipc/browser.ts:18-36` | B6 routes them through `BrowserPages.userLoad` |
| Notes of a page are added to the next tool result as `\n\nNote: <text>` | `pages.ts:105-111`; `toolset/index.ts:55-56` | B4 uses `page.note` |
| A page's `placement` is `'parked'`, `'panel'` or `'window'` | `pages.ts:85`; `src/shared/contracts.ts` (`BrowserPlacement`) | B4 rule 5, and the dialog's parent window |
| `isTestCopy(env)` is true with `CLAUNES_TEST_COPY=1` or the fake SDK | `src/shared/testCopy.ts`; `src/main/index.ts:57-58` | B7: a test copy never shows the dialog |
| The one `BrowserPages` is made in `browserPages()` with its deps | `src/main/browser/instance.ts:37-58` | B7 adds the dep `confirmLeave` there |
| The fake view fires `loaded` in a microtask after `load`, `reload`, `goBack` and `goForward` | `tests/fakes/fakeBrowserHost.ts:112-135` | the fake gets `staysOn` (Interfaces) |

## Behaviour

**B0. Probe first.** `scripts/probe-browser-unload.mjs`, built like `scripts/probe-browser-frames.mjs` (a server of its own on 127.0.0.1 serving `scripts/fixtures/browser-frames`, one
hidden 1280x800 window, one `WebContentsView` with `sandbox: true`, the debugger attached, `--user-data-dir` in scratch; prints `ok`/`FAIL` per check, then `RESULT`). The page is
`stay.html` (Interfaces). A "click" is the three CDP mouse events at the centre of an element, after two animation frames.

- **U-1** After a click on `#arm`, `loadURL(<server>/index.html)`: `will-prevent-unload` fires; without `preventDefault()` the address is still `stay.html` 1,000 ms later. Recorded:
  the ms from `loadURL` to the event, whether the promise of `loadURL` resolved, rejected (with what) or is still pending, and which of `did-start-navigation`, `did-stop-loading` and
  `did-fail-load` (with its code) fired and in which order.
- **U-2** The same with `event.preventDefault()` in the listener: `index.html` loads (title `Frame fixture`).
- **U-3** After a click on `#arm-frame` (inside the same-site frame), `loadURL(<server>/index.html)`: `will-prevent-unload` fires and the page stays.
- **U-4** A fresh load of `stay.html?armed=1` (the handler is set by the page, no click at all), then `loadURL`: recorded whether the event fires (Chromium asks only after a user
  gesture). Not a pass or fail check.
- **U-5** After a click on `#arm`: `reload()` fires the event and the page stays; after a load of `index.html` and then `stay.html` and a click on `#arm`, `goBack()` fires the event
  and the page stays.
- **U-6** After a click on `#arm`, `webContents.close()`: recorded whether the event fires and whether the view is destroyed within 1,000 ms. Not a pass or fail check.

The probe exits 0 only when U-1, U-2, U-3 and U-5 pass. The results go into `docs/SDK-FACTS.md` under `## Built-in browser (slice 148)`. **If one of the four fails, stop: write
what was seen in `SDK-FACTS.md` and report; do not build B2 to B7 on another mechanism.** If U-6 shows that a close is held up, stop and report as well (P6 rule 4 needs a decision).

**B1. Texts** (exact):

- `STAY_TEXT`: `The page asks to stay: something on it is open or not saved. Close it first, or call this tool again with leave: true. Nothing was loaded.`
- `LEFT_LINE`: `The page asked to stay and was left.`
- `STAY_NOTE`: `The page asked to stay, so it was not left. Use navigate with leave: true to leave it.`
- Added to the end of the descriptions of `navigate`, `go_back`, `go_forward` and `reload`, after one space: `leave: true leaves a page that asks to stay (what is not saved on it is lost).`
- The dialog: message `Leave this page?`, detail `Changes you made may not be saved.`, buttons `Leave` and `Stay`, in that order.

**B2. The view** (`src/main/browser/host.ts`, `electronHost.ts`). `PageView.onStayAsked(decide)` keeps one function. `ElectronView` listens to `will-prevent-unload` of its
`webContents`: it calls `decide()` inside the listener, without awaiting anything, and calls `event.preventDefault()` only when the answer is exactly `true`; an exception of `decide`
or no `decide` counts as `false` (the page stays).

**B3. The page** (`Page` in `src/main/browser/pages.ts`). `load(start, requested, leave = false)` sets `this.leave = leave` and `this.asked = false` before `start` runs; the waiter's
`resolve` sets `this.leave = false`. `settleLoaded()` resolves with `{ kind: 'loaded', url, title, leftAsked: true }` when `this.asked` is true (and sets it false), else as today.
`settleStayed()` resolves every waiter with `{ kind: 'stayed', url: this.view.url() }`.

**B4. Who decides** (`BrowserPages.stayAsked(page): boolean`, wired in `wire(page)` with `view.onStayAsked(() => this.stayAsked(page))`). The first rule that holds:

1. `page.leave` is true (a tool called with `leave: true` is loading): `page.asked = true`; answer `true`.
2. `page.leaveOnce` is true (waldo said Leave, B6): set it false; answer `true`.
3. The turn of the page's jar is running and its holder is this page (an action of the model): when the page has a load waiter, `page.settleStayed()`; else `page.note(STAY_NOTE)`
   unless the last note of the page is already that text. Answer `false`.
4. `page.userRetry` is not null (waldo's toolbar, B6): take it, set `page.userRetry = null`, start `this.askLeave(page, retry)` without awaiting it; answer `false`.
5. `page.placement === 'parked'`: `page.note(STAY_NOTE)` unless the last note is already that text; answer `false`.
6. Anything else (a shown page, for example a link waldo clicked in it): answer `false`. No note, no dialog.

**B5. The tools.** `navigate`, `go_back`, `go_forward` and `reload` get `leave: z.boolean().optional()` in their schema and pass `input['leave'] === true` as the third argument of
`page.load`. `loadOutcome` (`toolset/load.ts`): `stayed` gives `{ result: fail(STAY_TEXT), loaded: false, signIn: false }`; `loaded` with `leftAsked` gives
`Opened <url>\nTitle: <title>\n` + `LEFT_LINE`, then the sign-in line as today when it applies. `navigate` runs no `waitFor` after `stayed` (it is not `loaded`).

**B6. waldo's toolbar** (`src/main/ipc/browser.ts`, `BrowserPages.userLoad`). The four handlers call `pages().userLoad(page, start)` with the call they make today as `start`
(`() => void page.view.load(target)`, `() => page.view.goBack()`, `() => page.view.goForward()`, `() => page.view.reload()`; the `canGoBack` and `canGoForward` checks stay in front).
`userLoad` does nothing while `page.asking` is true; else it sets `page.userRetry = start` and calls `start()`. The `loaded`, `navigated` and `failed` handlers of `wire` set
`page.userRetry = null` and `page.leaveOnce = false`. `askLeave(page, retry)`: sets `page.asking = true`; awaits
`deps.confirmLeave(page.sessionId, page.placement === 'window' ? 'own' : 'main')` (absent dep or a rejection: `false`); sets `page.asking = false`; when the answer is `true` and the
page is still the page of its session: `page.leaveOnce = true`, `page.userRetry = null`, `retry()`.

**B7. The dialog** (`src/main/browser/leaveDialog.ts`, wired in `instance.ts` as the dep `confirmLeave`). `leaveAnswer(env)`: in a test copy (`isTestCopy(env)`) `true` when
`env.CLAUNES_BROWSER_LEAVE === 'leave'`, else `false`; outside a test copy `null`. `confirmLeave(parent, env, show)`: when `leaveAnswer(env)` is not `null` it is the answer and nothing
is shown; else `show(parent, { type: 'question', message: 'Leave this page?', detail: 'Changes you made may not be saved.', buttons: ['Leave', 'Stay'], defaultId: 1, cancelId: 1, noLink: true })`
and the answer is `response === 0`. `show` is `dialog.showMessageBox` (with the parent window when there is one, without it otherwise); it never blocks the main process. In
`instance.ts` the parent is `mainWindow()` for `'main'` and `browserWindowOf(sessionId)` for `'own'`.

## Interfaces

```ts
// src/main/browser/host.ts
export interface PageView {
  // ... today's members
  /** 148: `decide` is called at once when the page asks to stay (Electron `will-prevent-unload`); exactly `true` leaves the page anyway. One function; a later call replaces it. */
  onStayAsked(decide: () => boolean): void
}

// src/main/browser/pages.ts
export type LoadResult =
  | { kind: 'loaded'; url: string; title: string; leftAsked?: true }
  | { kind: 'failed'; url: string; description: string }
  | { kind: 'timeout'; url: string }
  | { kind: 'stayed'; url: string }
export const STAY_NOTE: string
export interface BrowserPagesDeps {
  // ... today's members
  /** 148 (B7): asks waldo whether to leave a page that asks to stay; true is Leave. Absent in tests that need none: the page stays. */
  confirmLeave?(sessionId: SessionId, window: 'main' | 'own'): Promise<boolean>
}
class Page {
  leave: boolean      // false
  asked: boolean      // false
  leaveOnce: boolean  // false
  asking: boolean     // false
  userRetry: (() => void) | null  // null
  load(start: () => void, requested: string | null, leave?: boolean): Promise<LoadResult>
  settleStayed(): void
  hasWaiters(): boolean
}
class BrowserPages {
  userLoad(page: Page, start: () => void): void
}

// src/main/browser/toolset/load.ts
export const STAY_TEXT: string
export const LEFT_LINE: string

// src/main/browser/leaveDialog.ts (new)
export interface LeaveBox { type: 'question'; message: string; detail: string; buttons: string[]; defaultId: number; cancelId: number; noLink: boolean }
export function leaveAnswer(env: NodeJS.ProcessEnv): boolean | null
export function confirmLeave(parent: BrowserWindow | undefined, env: NodeJS.ProcessEnv, show: (parent: BrowserWindow | undefined, box: LeaveBox) => Promise<{ response: number }>): Promise<boolean>

// tests/fakes/fakeBrowserHost.ts, on FakeView
staysOn: boolean                 // false. While true: load, reload, goBack and goForward call the decide function first; on `false` (or without one) they
                                 // change nothing and fire no event; on `true` they go on as today.
onStayAsked(decide: () => boolean): void
askStay(): boolean               // calls the decide function as the real view would; false when there is none
```

### The fixture `scripts/fixtures/browser-frames/stay.html`

```html
<!doctype html>
<html><head><meta charset="utf-8"><title>Stay fixture</title></head>
<body>
<button id="arm">Arm</button> <button id="disarm">Disarm</button> <a id="out" href="index.html">Out</a>
<iframe id="app" style="width:400px;height:100px;border:0" srcdoc='<button id="arm-frame">Arm frame</button>
<script>document.getElementById("arm-frame").onclick=()=>{window.onbeforeunload=()=>"stay"}</script>'></iframe>
<script>
const stay=(e)=>{e.preventDefault();e.returnValue="stay";return "stay"};
arm.onclick=()=>{window.onbeforeunload=stay;document.title="Stay fixture (armed)"};
disarm.onclick=()=>{window.onbeforeunload=null;document.title="Stay fixture"};
if(new URLSearchParams(location.search).get("armed")==="1")window.onbeforeunload=stay;
</script>
</body></html>
```

## Decisions

Followed as they are: 1281 (no lasting grant; `leave` is a parameter of an action tool the user already approves per call), 1284 (the toolbar), 1296 and 1297 (the turn of a jar),
1601 (tool descriptions; this slice adds one sentence to four of them).

Asked of waldo on 2026-12-03; released as decisions 1631 (P1), 1632 (P2), 1633 (P3), 1627 (P4, shared with slice 147), 1634 (P5) and 1635 (P6):

- **P1** The model's `navigate`, `go_back`, `go_forward` or `reload` on a page that asks to stay: the page stays, the tool answers an error that says so, and `leave: true` on those
  four tools leaves anyway.
- **P2** waldo's own toolbar (address, back, forward, reload): a Leave or Stay dialog that does not block the main process. The page stays first; Leave repeats the toolbar action and
  leaves. A link clicked inside the page that the page blocks just stays, with no dialog. (waldo first chose "ask Leave or Stay"; told that a dialog shown at the moment the page asks
  freezes every session until it is answered, he chose this form.)
- **P3** A parked page that asks to stay while no tool of the model runs: it stays, and the model's next tool result carries the note.
- **P4** The cut: this slice in one part, in parallel with slice 147.
- **P5** The texts of B1 as approved in the question preview; the dialog's default button is Stay.
- **P6** The small rules, approved as a set: (1) who decides: a tool with `leave: true` leaves, any other action of the model stays, the rest is waldo; (2) a click, key or script of
  the model that makes the page ask gets the note and the page stays; (3) a test copy never shows the dialog and answers Stay, unless `CLAUNES_BROWSER_LEAVE=leave` is set; (4) closing
  a page never asks; (5) the probe is step 1, and when `will-prevent-unload` does not behave as B0 needs, the coder stops and reports.

## Tests (Red first)

All with `createBrowserKit` of `tests/fakes/fakeBrowserHost.ts`; a page is made with `pages.ensure`, a tool is called through `browserTools(pages, sessionId)`.

- `tests/browserStay.test.ts` S1: `view.staysOn = true`, `navigate { url: 'https://b.example/' }`: an error result whose text is `STAY_TEXT`; `view.url()` is unchanged; no `Runtime.evaluate` with `SIGN_IN_SCRIPT` was sent; the call settled without the 30 s timer (fake timers never advanced).
- S2: the same with `leave: true`: the text is `Opened https://b.example/\nTitle: <title>\nThe page asked to stay and was left.` and not an error; a second `navigate` without `leave` on a view with `staysOn = false` has no `LEFT_LINE`.
- S3: `leave: 'yes'` and `leave: 1` count as no `leave` (the page stays).
- S4: `go_back` (with `canGoBack` true), `go_forward` and `reload` on a view with `staysOn = true`: each answers `STAY_TEXT` as an error; each with `leave: true` answers `Opened ...` with `LEFT_LINE`.
- S5: `navigate { url, waitFor: 'x' }` on a view that stays sends no wait evaluate.
- S6: inside a scripted `click` (its handler's `Input.dispatchMouseEvent` answer calls `view.askStay()`): `askStay()` returned `false`, and the click's result ends with `\n\nNote: ` + `STAY_NOTE`; two `askStay()` calls in one action give one note.
- S7: no tool running, placement `parked`: `view.askStay()` is `false` and the next tool result (`read_page`) ends with the note; with the page placed in the panel (`setBounds` as in `tests/browserPages.test.ts`) `askStay()` is `false`, no note is added and `confirmLeave` was not called.
- S8 `userLoad` with the dep `confirmLeave` resolving `true`, page in the panel, `view.staysOn = true`: `pages.userLoad(page, () => void view.load('https://b.example/'))`: the first load stays, `confirmLeave` was called once with `(sessionId, 'main')`, and after its promise settled the load ran again and the address is `https://b.example/`; `page.leaveOnce` and `page.userRetry` are false and null after the `loaded` event.
- S9: the same with `confirmLeave` resolving `false`, rejecting, or absent: the address is unchanged, `start` ran once.
- S10: while the dialog is open (a `confirmLeave` promise that is not settled yet) a second `userLoad` does not call `start`.
- S11: a page placed in its own window calls `confirmLeave(sessionId, 'own')`.
- S12: `userLoad` on a view with `staysOn = false`: `start` runs once, `confirmLeave` is not called, and `page.userRetry` is null after the `loaded` event.
- S13: the descriptions of the four tools end with the sentence of B1 and their schemas hold an optional boolean `leave`.
- `tests/browserLeaveDialog.test.ts` D1 `leaveAnswer`: `{ CLAUNES_TEST_COPY: '1' }` gives `false`; with `CLAUNES_BROWSER_LEAVE: 'leave'` gives `true`; with `CLAUNES_BROWSER_LEAVE: 'stay'` gives `false`; `{ CLAUNES_FAKE_SDK: '1' }` gives `false`; `{}` gives `null`; `{ CLAUNES_BROWSER_LEAVE: 'leave' }` without a test copy gives `null`.
- D2 `confirmLeave` with `{}`: `show` is called once with the box of B7 (deep equal) and the parent; `response: 0` gives `true`, `response: 1` gives `false`.
- D3 `confirmLeave` with `{ CLAUNES_TEST_COPY: '1' }`: `show` is never called.
- `tests/browserIpc.test.ts` (added): the handlers `navigate`, `back`, `forward` and `reload` call `userLoad` (a view with `staysOn = true` and `confirmLeave` resolving `true` ends on the new address for `navigate`; `back` without `canGoBack` calls nothing).
- `tests/browserToolNavigate.test.ts` (updated): T12's description assertion gets the added sentence.

**Mutation (named `M-holder`):** in `BrowserPages.stayAsked`, skip rule 3. S1 must fail (the call would wait for the load that never comes).

## Smoke

Step 0, the probe: `npx electron scripts/probe-browser-unload.mjs --user-data-dir="$(mktemp -d)"` prints `RESULT ok`, exit code 0.

Then the build, server and launch lines of slice 138's Smoke (fixture folder `scripts/fixtures/browser-frames`, port 8765, test copy on 9333, profile `Test-Browser`, a session in a
scratch folder, `CLAUNES_HOME` set on the launch command itself, read with `node scripts/read-window.mjs 9333`), with `CLAUNES_BROWSER_LEAVE=leave` added to the launch command.
Stop only the smoke's own pid and the http server it started.

1. `browser call navigate {"url":"http://127.0.0.1:8765/stay.html"}`: `Opened http://127.0.0.1:8765/stay.html` and `Title: Stay fixture`.
2. `browser call read_page {}`, then `browser call click {"element":<N>}` with the number of `button "Arm"`.
3. `browser call navigate {"url":"http://127.0.0.1:8765/index.html"}`: an error result with the text of `STAY_TEXT`; `browser call run_javascript {"code":"document.title"}` answers `"Stay fixture (armed)"`.
4. `browser call click {"element":<M>}` with the number of `link "Out"`: the result ends with `Note: The page asked to stay, so it was not left. Use navigate with leave: true to leave it.`
5. `browser call reload {}`: the text of `STAY_TEXT`.
6. With the panel on the Browser tab, type `127.0.0.1:8765/index.html` in the address field and press Enter (`scripts/eval-window.mjs`): no dialog shows, and the address field ends on `http://127.0.0.1:8765/index.html` (the test copy answers Leave).
7. `browser call navigate {"url":"http://127.0.0.1:8765/stay.html"}`, arm it again as in step 2, then `browser call navigate {"url":"http://127.0.0.1:8765/index.html","leave":true}`: `Opened http://127.0.0.1:8765/index.html`, `Title: Frame fixture`, `The page asked to stay and was left.`

### Manual steps for waldo

Not blocking. The real dialog cannot show in a test copy. After the next deploy: open a Business Central card in the Browser tab, type another address and press Enter; the dialog
`Leave this page?` shows over the window, sessions in other tabs keep running while it is open, `Stay` keeps the card and `Leave` loads the address.

## Files

Owned: `scripts/probe-browser-unload.mjs`, `scripts/fixtures/browser-frames/stay.html`, `src/main/browser/leaveDialog.ts`, `tests/browserStay.test.ts`,
`tests/browserLeaveDialog.test.ts`. Edited: `src/main/browser/host.ts` (one member), `electronHost.ts` (the listener, `onStayAsked`), `pages.ts` (`LoadResult`, the `Page` members,
`stayAsked`, `askLeave`, `userLoad`, three lines in `wire`, the dep), `instance.ts` (the dep `confirmLeave`), `toolset/load.ts`, `toolset/navigate.ts`, `toolset/goBack.ts`,
`toolset/goForward.ts`, `toolset/reload.ts`, `src/main/ipc/browser.ts` (the four handlers), `tests/fakes/fakeBrowserHost.ts`, `tests/browserToolNavigate.test.ts`,
`tests/browserIpc.test.ts`; `docs/SDK-FACTS.md` (the probe's section), the row in `docs/slices/STATUS.md`, one paragraph in `README.md`. No renderer file and nothing in
`src/shared/**`. Slice 146 (not released) edits `pages.ts`, `toolset/load.ts` and `ipc/browser.ts` too: the queue keeps the two apart.

## Done when

The probe passed and `docs/SDK-FACTS.md` holds its section; `npm test`, `npm run typecheck` and `npm run build` pass; the mutation `M-holder` made S1 fail and was undone; the smoke
steps passed on a test copy; a `README.md` paragraph `Built-in browser, a page that asks to stay (slice 148)` with the try-it line of smoke steps 1 to 3; the `STATUS.md` row is
`done`; reviewed by `claunes-reviewer`; then landed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (`will-prevent-unload` is not recorded: B0 is step 1 and has a stop rule.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
