---
slice: 138
title: Browser toolset foundation for frames
parts: 138
depends: 120
owns.138: src/main/browser/toolset/**, scripts/probe-browser-frames.mjs, scripts/fixtures/browser-frames/**, tests/fakes/browserToolKit.ts, tests/browserToolset.test.ts, tests/browserToolNavigate.test.ts, tests/browserToolClick.test.ts, tests/browserToolScreenshot.test.ts, tests/browserToolReadPage.test.ts, tests/browserToolType.test.ts, tests/browserToolPressKey.test.ts, tests/browserToolScroll.test.ts, tests/browserToolRunJavascript.test.ts, tests/browserToolReadConsole.test.ts
edits.138: src/main/browser/tools.ts, src/main/browser/server.ts, src/shared/browser.ts, src/main/sessions/manager.ts, src/main/sessions/devFakeSdk.ts, tests/browserTools.test.ts, tests/browserServer.test.ts, tests/browserShared.test.ts, tests/browserManager.test.ts, docs/SDK-FACTS.md, docs/slices/STATUS.md, README.md
---

# Slice 138: Browser toolset foundation for frames

`queued`, released by waldo 2026-12-03. Depends on: 120 (done). Decisions: 80, 1270-1297, 1315-1316, 1369-1380 stand; P1-P21 below are decisions 1591-1611 (waldo, 2026-12-03, released) and cover this slice and
slices 139 to 143. One part. This is the first of six specs that answer GitHub issue #20
(https://github.com/waldo1001/waldo.Claunes.Agents/issues/20): 138 first, then 139, 140, 141 and 142 in parallel, then 143.

## Goal

Nothing changes for the user or the model. This slice cuts `src/main/browser/tools.ts` into one file per tool, fixes the contracts the next four slices
code against, records the Electron facts they build on (one probe), and adds a test fixture and a generic verb of the dev fake SDK. After it, slices 139 to 142
own disjoint files and run in parallel.

Out of scope, by name: any new behaviour of a tool; any new tool that the model can see; frames of another site (a later slice, number 144 is reserved for it).

## Verified against the code (2026-12-03, dd2ae2c)

| Fact | Where | Consequence |
|---|---|---|
| All twelve handlers, the `run` wrapper, `READ_PAGE_SCRIPT`, `KEYS` and the helpers live in one file of 178 lines | `src/main/browser/tools.ts:9-178` | Four slices editing it cannot run in parallel (`docs/slices/README.md`: overlap in owned or edited files). B1 cuts it up. |
| `run` does: `pages.ensure`, then `pages.act(page, action)` unless `queued: false`, errors become `fail(message)`, notes appended | `src/main/browser/tools.ts:79-97` | Moves unchanged to `toolset/index.ts` (B2). |
| The server lists the twelve tools by hand with their zod shapes and `DESCRIPTIONS` | `src/main/browser/server.ts:44-91` | B3: built from the tool list. |
| `BrowserHandlers` is a record keyed by the two name lists | `src/main/browser/tools.ts:16` | Stays; the lists grow (B4). |
| The session manager allows `BROWSER_READ_TOOLS` and asks for `BROWSER_ACTION_TOOLS` | `src/main/sessions/manager.ts:2242`, `:2261` | B4: it uses the names of the tools that are registered. |
| `browserTools` is imported by three tests, `READ_PAGE_SCRIPT` by one | `grep -rn "browser/tools'" src tests`: `tests/browserDownloads.test.ts:6`, `tests/browserPages.test.ts:2`, `tests/browserTools.test.ts:2` | `tools.ts` stays as a re-export, so the first two tests are not touched. |
| The dev fake SDK knows `browse <address>` and `browser click <x> <y>` and calls a handler directly | `src/main/sessions/devFakeSdk.ts:508-530` | B6 adds `browser call`. |
| `tsconfig.json` has `noUncheckedIndexedAccess` | `tsconfig.json:9` | The handler record stays keyed by a union, not `string`. |
| `Runtime.enable`, `Page.enable` and focus emulation are sent when a page starts | `src/main/browser/pages.ts:208-210` | Execution-context events already flow (used by 140). |
| Spec session one-offs on 2026-12-03, Electron 45.2.3, macOS arm64, hidden window, pages of its own servers on 127.0.0.1 and localhost (scripts not in the repo): a top-level `Runtime.evaluate` reads `iframe.contentDocument` of a `srcdoc` frame; a frame on another site gives `contentDocument === null`; a CDP click at the frame box plus the inner rect centre presses the button in the frame; `mouseWheel` at a point inside a scroll container in the frame scrolls it by exactly `deltaX` while the window stays at (0, 0); `scrollIntoView({ block: 'center', inline: 'center' })` on a checkbox 5,000 px to the right inside that container, then a CDP click, flips it; `replMode: true` lets `const d` be declared twice and keeps the last expression, awaits a top-level `await`, but does NOT await a promise that is the last expression (`awaitPromise` gave `{}`); the two steps of 140 B4 gave the awaited value; `while (true) {}` with `timeout: 2000` ended after 2,006 ms in both modes and the page answered afterwards; `Runtime.evaluate` with the `contextId` of the frame's default context returned the frame's title; `Target.setAutoAttach { flatten: true }` attached a target of type `iframe` for the frame on another site and the read script ran in its session | not in SDK-FACTS | B0 repeats every one of them in a probe of the repo and records it. |

## Behaviour

### B0. Step 1: the probe and the fixture (before any product code)

Fixture, three files in `scripts/fixtures/browser-frames/` (used by the probe and by the smokes of 138 to 143):

`index.html`:

```html
<!doctype html>
<html><head><meta charset="utf-8"><title>Frame fixture</title>
<style>body{margin:0;font:14px sans-serif}header{height:48px;background:#222;color:#fff;display:flex;align-items:center;padding:0 16px}
iframe{border:0;width:100%;display:block}</style></head>
<body>
<header><button>Shell button</button></header>
<iframe id="app" style="height:500px" srcdoc='
<!doctype html><html><head><title>Inner app</title><style>
body{margin:0;font:14px sans-serif}
.bar{padding:8px;display:flex;gap:8px}
.wrap{width:900px;height:300px;overflow:auto;border:1px solid #ccc}
table{border-collapse:collapse}
td,th{border:1px solid #eee;padding:4px 8px;white-space:nowrap;min-width:120px}
.dlg{position:fixed;inset:30% 30% auto 30%;background:#fff;border:2px solid #c00;padding:16px;display:none}
</style></head><body>
<div class="bar"><button id="new">New</button><button id="err">Raise error</button>
<span style="position:relative"><button id="cov">Covered</button><span id="lid" role="note" aria-label="Lid" style="position:absolute;inset:0"></span></span>
<input id="qty" aria-label="Quantity" value="100"></div>
<div class="wrap" role="region" aria-label="grid scroller">
<table role="grid" aria-label="User Setup"><thead><tr id="h"></tr></thead><tbody id="b"></tbody></table>
</div>
<div class="dlg" role="alertdialog" aria-modal="true" id="d"><p id="dt"></p><button onclick="d.style.display=`none`">OK</button></div>
<script>
const cols=[...Array(45)].map((_,i)=>i===0?"User ID":i===39?"Register Time":"Column "+i);
h.innerHTML=cols.map(c=>"<th>"+c+"</th>").join("");
setTimeout(()=>{ b.innerHTML=[...Array(10)].map((_,r)=>"<tr>"+cols.map((c,i)=>
  i===0?"<td><span><span>USER."+String.fromCharCode(65+r)+"</span></span></td>":
  i===39?"<td><input type=checkbox aria-label=\"Register Time\" "+(r===9?"checked":"")+"></td>":
  "<td>v"+r+"."+i+"</td>").join("")+"</tr>").join(""); }, 1500);
window.clicks=[];
document.getElementById("new").onclick=()=>window.clicks.push("new");
document.getElementById("cov").onclick=()=>window.clicks.push("cov");
err.onclick=()=>{ window.clicks.push("err"); dt.textContent="The field No. of table Sales Line contains a value (XYZ) that cannot be found in the related table (Item)."; d.style.display="block"; };
</script></body></html>'></iframe>
<iframe id="xo" src="http://localhost:8765/cross.html" style="height:40px"></iframe>
<div style="height:1500px"></div>
</body></html>
```

`cross.html`: `<!doctype html><title>cross</title><body style="margin:0"><button id="c" onclick="window.hit=(window.hit||0)+1" style="width:200px;height:30px">Cross button</button>`

`signin.html`: `<!doctype html><title>Sign in</title><form><input type="email" aria-label="Email"><input type="password" aria-label="Password"><button>Sign in</button></form>`

Probe `scripts/probe-browser-frames.mjs`, run as `npx electron scripts/probe-browser-frames.mjs --user-data-dir=$(mktemp -d)`, built like `scripts/probe-browser-fit.mjs`
(`check(name, ok, detail)`, a step timeout of 8 s, `RESULT n/m`, exit 0 only when all F checks pass; a self-timeout of 60 s that exits 2). One hidden `BrowserWindow`
1280x800 with one `WebContentsView` (`sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true`, a random partition) at 1280x800; a server on
`127.0.0.1` (port 0) serving `index.html` with `http://localhost:8765/cross.html` replaced by the address of a second server on host `localhost` (port 0) that
serves `cross.html`; a third server on `127.0.0.1` (another port) for X-3. `loadURL('about:blank')`, `debugger.attach('1.3')`, `Runtime.enable`, `Page.enable`,
`Emulation.setFocusEmulationEnabled { enabled: true }`, then the fixture. Every `sendCommand` has a `.catch`; no check may leave a rejection unhandled.

| Id | Check | Needed by |
|---|---|---|
| F-1 | From the top context: `document.getElementById('app').contentDocument.title === 'Inner app'` | 139, 142 |
| F-2 | `document.getElementById('xo').contentDocument` is `null` or throws; record which | 139 |
| F-3 | A CDP click (`mouseMoved`, `mousePressed`, `mouseReleased`) at the frame box (`getBoundingClientRect().left + clientLeft`, same for top) plus the centre of `#err` inside it pushes `"err"` to the frame's `clicks` | 141 |
| F-4 | After the rows exist: `mouseWheel` at a point inside `.wrap` (frame box + its rect centre), `deltaX: 3000`: `.wrap.scrollLeft === 3000`, top `scrollX` and `scrollY` stay 0 | 141 |
| F-5 | Top window scrolled to `scrollY = 300` and `.wrap.scrollLeft = 0`; then `scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })` on the checkbox of row 10, two animation frames: its page centre (frame boxes added) is inside 1280x800, `elementFromPoint` in the frame's document at its local centre is the checkbox, and a CDP click there makes `checked` false | 141 |
| F-6a | `Runtime.evaluate { expression: 'const d = 1; d' }` twice without `replMode`: the second is a `SyntaxError` (today's bug) | 140 |
| F-6b | With `replMode: true, returnByValue: false, userGesture: true, timeout: 10000`: `const e = 1; e` then `const e = 2; e` give 1 and 2; `const r = await Promise.resolve(7); r + 1` gives 8 | 140 |
| F-6c | With `replMode: true`: `new Promise((r) => setTimeout(() => r('late'), 50))` returns `result.subtype === 'promise'` with an `objectId`; `Runtime.awaitPromise { promiseObjectId, returnByValue: true }` gives `late`; `Promise.reject(new Error('boom'))` gives `exceptionDetails` from `awaitPromise` | 140 |
| F-6d | With `replMode: true`: `({ a: [1, 2] })` returns an `objectId`; `Runtime.callFunctionOn { objectId, functionDeclaration: 'function () { return this }', returnByValue: true }` gives `{ a: [1, 2] }`; `1 + 1` returns `value: 2` and no `objectId`; `undefined` returns `type: 'undefined'` | 140 |
| F-6e | `while (true) {}` with `replMode: true, timeout: 2000`: the command settles (resolves or rejects; record which and the message) within 3,000 ms and `1 + 1` answers 2 afterwards | 140 |
| F-7 | A `Runtime.executionContextCreated` was seen whose `context.auxData.frameId` is the frame id of `#app` and `auxData.isDefault === true`. `DOM.describeNode { objectId }` for the `#app` element (objectId from a top-level `Runtime.evaluate` with `returnByValue: false`) gives `node.frameId` equal to it. `Runtime.evaluate { expression: 'document.title', contextId, replMode: true }` gives `Inner app` | 140 |
| F-8 | In the frame's document, `elementFromPoint` at the centre of `#cov` is `#lid` | 141 |
| F-9 | At the end of `loadURL` the frame has 0 rows; a 200 ms poll of the frame's `body.innerText.includes('USER.A')` turns true between 1,000 and 3,000 ms later | 140 |
| X-1 | `Target.setAutoAttach { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }`, reload: a `Target.attachedToTarget` with `targetInfo.type === 'iframe'` arrives; `sendCommand('Runtime.evaluate', { expression: 'document.title', returnByValue: true }, sessionId)` gives `cross` | record only |
| X-2 | Is `DOM.describeNode` of `#xo` `.node.frameId` equal to that target's `targetInfo.targetId`? Record both values' relation | record only |
| X-3 | Set `#xo.src` to the third server (same host `127.0.0.1`, other port): is it a new target, or a new execution context of the main session with its own `frameId`? Record | record only |
| X-4 | A CDP click at the box of `#xo` plus the centre of `#c` raises `window.hit` to 1 in the frame (read through its session) | record only |
| X-5 | `mouseWheel` over `#xo` with a tall body set through its session: its `scrollY` changes | record only |

Record every result in `docs/SDK-FACTS.md` under a new heading `## Built-in browser (slice 138)`, add-only, one bullet per id, as slices 112 and 120 did.
An F check that fails does not stop this slice (B1 to B8 change no behaviour): record the failure, and set the `docs/slices/STATUS.md` row of every slice in its
"Needed by" column to `blocked (probe <id>: <what failed>)`. The X checks never block anything.

### B1. One file per tool (`src/main/browser/toolset/`)

Move, do not rewrite: every string, number and CDP call stays as it is today.

| New file | Holds (from `src/main/browser/tools.ts` at dd2ae2c) |
|---|---|
| `toolset/types.ts` | `BrowserResult` (`:9-14`), `BrowserHandlers` (`:16`), the new `BrowserTool` and `ToolContext` (Interfaces), `TEXT_CUT`, `message`, `fail`, `sleep`, `cut` (`:36`, `:62-64`, `:75`) |
| `toolset/shared.ts` | `frames(page)` (`:73`), `press(page, type, params)` (`:100`), `CLICK_PAUSE_MS`, and `clickAt(page, pages, x, y)`: lines `:136-143` of `click` (two frames, the pointer on a shown page, three mouse events, the 100 ms pause) |
| `toolset/load.ts` | `loadOutcome(page, result)`: today's `loadResult` (`:67-71`) wrapped as in Interfaces; `signIn` is always `false` here |
| `toolset/navigate.ts`, `goBack.ts`, `goForward.ts`, `reload.ts` | `:103-116`, each `(await loadOutcome(page, await page.load(...))).result` |
| `toolset/screenshot.ts` | `:117-124` |
| `toolset/readPage.ts` | `READ_PAGE_SCRIPT` (`:45-60`) and `:125-131` |
| `toolset/click.ts` | `:132-145`: the bounds check, then `clickAt`, then `Clicked at (x, y).` |
| `toolset/type.ts` | `TYPE_MAX`, `:146-151` |
| `toolset/pressKey.ts` | `KEYS` (`:19-34`), `:152-160` |
| `toolset/scroll.ts` | `SCROLL_MAX`, `:161-169` |
| `toolset/runJavascript.ts` | `:170-175` |
| `toolset/readConsole.ts` | `:176`, with `queued: false` |
| `toolset/waitFor.ts` | `export const waitFor: BrowserTool \| null = null` (slice 140 fills it) |
| `toolset/readTable.ts` | `export const readTable: BrowserTool \| null = null` (slice 142 fills it) |
| `toolset/effects.ts` | `withEffects` of Interfaces: `return action()` (slice 142 fills it) |
| `toolset/index.ts` | B2 |

Each tool file exports one `BrowserTool` constant named in camelCase after its tool (`navigate`, `goBack`, `readPage`, ...). Its `description` is the text of
`DESCRIPTIONS` in `src/main/browser/server.ts:44-57` and its `schema` the zod shape of `server.ts:79-90`, both unchanged. `kind` is `'read'` for `screenshot`,
`read_page`, `read_console` and `'action'` for the other nine. `effects: true` is set on `click`, `type` and `press_key` only.

`src/main/browser/tools.ts` becomes exactly:

```ts
/** Slice 138: the tools live in `toolset/`, one file each. This file stays so older imports keep working. */
export * from './toolset/index'
```

### B2. `toolset/index.ts`

1. `BROWSER_TOOL_LIST: BrowserTool[]`: the non-null ones of, in this order, `navigate, goBack, goForward, reload, screenshot, readPage, click, type, pressKey, scroll,
   runJavascript, readConsole, waitFor, readTable`.
2. `browserTools(pages, sessionId): BrowserHandlers`: for every name in `[...BROWSER_READ_TOOLS, ...BROWSER_ACTION_TOOLS]` a handler. A name with a tool in
   `BROWSER_TOOL_LIST` gets today's `run` (`tools.ts:79-97`) around `tool.handle(page, args, { pages, sessionId })`: `ensure`, then
   `tool.queued === false ? act() : pages.act(page, act)` where `act` is `() => tool.effects ? withEffects(page, args, () => tool.handle(...)) : tool.handle(...)`,
   the catch, the notes. A name without a tool (the two placeholders) gets `async () => fail('This tool is not available yet.')`.
3. It re-exports `BrowserResult`, `BrowserHandlers`, `BrowserTool`, `ToolContext`, `KEYS` and `READ_PAGE_SCRIPT`.

### B3. The server (`src/main/browser/server.ts`)

`DESCRIPTIONS` and the twelve `tool(...)` lines go. `tools:` becomes
`BROWSER_TOOL_LIST.map((t) => tool(t.name, t.description, t.schema, async (args) => asContent(await handlers[t.name as keyof BrowserHandlers](args)), t.kind === 'read' ? read : act))`.
It gains `registeredBrowserTools(kind: 'read' | 'action'): string[]`: the `name`s of `BROWSER_TOOL_LIST` with that `kind`. Nothing else in the file changes
(instructions, `asContent`, the reveal wrapper, `browserHandlersOf`).

### B4. The name lists (`src/shared/browser.ts`, `src/main/sessions/manager.ts`)

1. `BROWSER_READ_TOOLS = ['screenshot', 'read_page', 'read_console', 'wait_for', 'read_table'] as const`, with the comment
   `// 138: the full set of names; wait_for (140) and read_table (142) are registered when their slice lands.` `BROWSER_ACTION_TOOLS` is unchanged.
2. `manager.ts:2242` uses `registeredBrowserTools('read').map(browserToolName)` and `:2261` `registeredBrowserTools('action').map(browserToolName)`; the import of
   the two constants from `shared/browser` goes when unused. So a session is offered and allowed exactly the registered tools: twelve after this slice.

### B5. The dev fake SDK (`src/main/sessions/devFakeSdk.ts`)

Before the `browse` rule at `:508`: a message matching `/\bbrowser call (\w+)(?: (\{.*\}))?\s*$/is` calls `handlers[<tool>](JSON.parse(<json> ?? '{}'))` the way the
existing steps do (tool use, tool result, `Called (fake).`). No browser tools: `This run has no browser tools (fake).` as today. An unknown tool name:
`Unknown browser tool (fake).` JSON that does not parse: `Bad JSON (fake).` The two existing verbs stay.

### B6. Tests are split the same way

`tests/browserTools.test.ts` is removed (`git rm`); every `describe` moves, assertions untouched, to:

| New file | The `describe` blocks of `tests/browserTools.test.ts` (dd2ae2c) |
|---|---|
| `tests/fakes/browserToolKit.ts` | `REZOOM_FRAMES`, `onlyTheFrameWait`, `setup()` (`:10-21`), exported |
| `tests/browserToolNavigate.test.ts` | `navigate (T15, T16)` with back, forward and reload (`:23-89`) |
| `tests/browserToolClick.test.ts` | `click (T17)` and `the pointer (T12, T13, T14)` except T14 (`:102-166`) |
| `tests/browserToolScreenshot.test.ts` | T14 and `screenshot (T18, T7)` (`:168-205`) |
| `tests/browserToolReadPage.test.ts` | `read_page (T19)` (`:207-259`) |
| `tests/browserToolType.test.ts` | `type (T20)` |
| `tests/browserToolPressKey.test.ts` | `press_key (T21)` |
| `tests/browserToolScroll.test.ts` | `scroll (T22)` |
| `tests/browserToolRunJavascript.test.ts` | `run_javascript (T23)` |
| `tests/browserToolReadConsole.test.ts` | `read_console (T24)` |
| `tests/browserToolset.test.ts` | `a session without a browser`, `notes (B4.1)`, `shared zoom and the queue in the tools (T55, T56)`, and the new tests below |

## Interfaces

```ts
// src/main/browser/toolset/types.ts
export interface ToolContext { pages: BrowserPages; sessionId: SessionId }
export interface BrowserTool {
  /** The name the model sees, e.g. 'read_page'. */
  name: string
  kind: 'read' | 'action'
  description: string
  schema: z.ZodRawShape
  /** false: the tool skips the queue and the re-zoom (decision 1297). */
  queued?: false
  /** true: the call is wrapped in `withEffects` (slice 142). */
  effects?: true
  handle(page: Page, input: Record<string, unknown>, ctx: ToolContext): Promise<BrowserResult>
}

// src/main/browser/toolset/load.ts
export interface LoadOutcome { result: BrowserResult; loaded: boolean; signIn: boolean }
export function loadOutcome(page: Page, result: LoadResult): Promise<LoadOutcome>   // loaded: result.kind === 'loaded'; signIn: false until slice 139

// src/main/browser/toolset/effects.ts
export function withEffects(page: Page, input: Record<string, unknown>, action: () => Promise<BrowserResult>): Promise<BrowserResult>

// src/main/browser/toolset/shared.ts
export function frames(page: Page): Promise<unknown>
export function press(page: Page, type: string, params: Record<string, unknown>): Promise<void>
export function clickAt(page: Page, pages: BrowserPages, x: number, y: number): Promise<void>

// src/main/browser/server.ts
export function registeredBrowserTools(kind: 'read' | 'action'): string[]
```

### Contracts for slices 139 to 143 (nothing in this slice implements them; they are fixed here so the four slices agree)

- **C1, the registry.** `read_page` (139) stores, on the TOP window of the page, `window[Symbol.for('claunes.read')] = { elements: Element[], labels: string[],
  frames: Element[], grids: Element[] }`, a new object at every read. Element number `n` of the read is `elements[n - 1]` with its label `labels[n - 1]`; frame `n`
  is `frames[n - 1]` (an `iframe` or `frame` element, readable or not); grid `n` is `grids[n - 1]`. Elements of same-site frames are in the same arrays (same-site
  objects can be held across frames). 140 reads `frames`, 141 reads `elements` and `labels`, 142 reads `grids`, `elements` and `labels`.
- **C2, a label** is `<role> "<name>"` plus ` in row "<row>"` when the element has a row, exactly as `read_page` prints it without its number, state and place.
- **C3, page coordinates** of an element in a frame: the centre of its `getBoundingClientRect()` in its own document, plus, for every frame element up the
  `ownerDocument.defaultView.frameElement` chain, that element's `getBoundingClientRect().left + clientLeft` and `.top + clientTop`; rounded at the end.
- **C4, a smoke that needs numbers without slice 139** seeds the registry through `run_javascript`: `SEED` =
  `(() => { const d = document.getElementById('app').contentDocument; const els = [d.getElementById('new'), d.getElementById('cov'), d.getElementById('qty'), ...d.querySelectorAll('tbody input')]; window[Symbol.for('claunes.read')] = { elements: els, labels: els.map((e, i) => 'element ' + (i + 1)), frames: [...document.querySelectorAll('iframe')], grids: [d.querySelector('table')] }; return els.length })()`
  (13 on the fixture once its rows exist: 1 New, 2 Covered, 3 Quantity, 4 to 13 the checkboxes of USER.A to USER.J).

## Decisions

Followed: 80, 1270-1297, 1315-1316, 1369-1380. Asked of waldo on 2026-12-03 (issue #20); P1-P21 are decisions 1591-1611 in `DECISIONS.md`, in order. Each row names the slice that builds it.

| P | Choice | waldo's answer | Slice |
|---|---|---|---|
| P1 | How the model points at an element | By its number from the last `read_page`; raw x/y stays. A new `read_page` replaces the numbers. | 139, 141 |
| P2 | Extras in the first round | `type` on an element, `run_javascript` in a frame and `waitFor` on `navigate` are all in. | 140, 141 |
| P3 | Sign-in detection | A visible password field, or a known host: `login.microsoftonline.com`, `login.live.com`, `login.windows.net`, `accounts.google.com`, `github.com/login`. | 139 |
| P4 | Waiting | A new tool `wait_for`, read-only, never asks (revises 1276: thirteen tools; follows 1277). `text` or `gone`, a poll every 200 ms, default 10 s, 1 to 30 s; a timeout is an answer, not an error. | 140 |
| P5 | The `read_page` answer | The layout of slice 139 B3: `Sign-in:` line always, dialogs first, frames, text per frame, numbered elements with state and row, numbered grids; 300 elements and 20,000 characters, each with a line saying what was left out. | 139 |
| P6 | An element that is covered | The click is refused and the answer names what covers it. | 141 |
| P7 | Scroll | The wheel turns over an element, over a point, or over the middle of the page `(640, height / 2)`; the answer names what scrolled, where it is and whether it is at an end. | 141 |
| P8 | `run_javascript` scope | Console mode (CDP `replMode`): names can be declared again, the last expression is the answer, a promise is awaited. | 140 |
| P9 | Wording | Every string of the slices' Behaviour sections as approved in the question previews (sign-in, `wait_for`, element numbers, `run_javascript` in a frame). | 139-141 |
| P10 | Server instructions | One sentence added (revises the wording of 1288): slice 143 B1. | 143 |
| P11 | Tool descriptions | The seven texts of slices 139 to 141 as approved. | 139-141 |
| P12 | Small rules of the first round | Eleven: `wait_for` skips the queue and the re-zoom like `read_console` (revises 1297: two tools skip, eleven use both); exact-text matching, 1 to 200 characters; `waitFor` waits inside `navigate`'s turn and is skipped on a sign-in page or a load still running; a dialog's elements are listed under it only, text cut at 500, at most 5; frames 5 deep, at most 20, grids at most 20; the row label is the first non-empty cell, cut at 40; `type` on an element clicks it first; scroll over an element after it was brought into view, element with x/y is an error; the four end texts and the text for a frame that is not readable; `could not be brought into view` and `Give an element or x and y.`; the `timeoutMs` and `Give text or gone.` errors. | 139-141 |
| P13 | Frames of another site | Read and act in them, over their own CDP session. A later slice (number 144 reserved), specced when 139 to 142 have landed; the X checks of B0 feed it. | later |
| P14 | Action results | After `click`, `type` and `press_key`: a new address, a dialog that opened or closed, and checked or value before and after; at most 1 s of settling. | 142 |
| P15 | `read_table` | A tool (fourteenth, read-only, never asks) that answers tab-separated text: 200 rows, 20,000 characters, cells cut at 80. | 142 |
| P16 | Dialog buttons in an action result | Coordinates only, no numbers. | 142 |
| P17 | Small rules of the second round | Cells: a checkbox is true or false, a field its value, else text; `Column <position>` without a header; `only the drawn rows`; `Checked` and `Value` for an element number, the focused field's value for `type` without one and for `press_key`; 100 ms looks until two are equal, at most 1 s; action results see dialogs of the page and its same-site frames. (The rules about frames of another site belong to P13.) | 142 |
| P18 | GitHub issue #20 | The landing PR of slice 143 says `Closes #20`; nothing is posted on the issue before. | 143 |
| P19 | The cut | waldo, 2026-12-03: "as many in parallel as possible". A foundation slice (138), then 139, 140, 141 and 142 in parallel on disjoint files, then 143. This replaces the earlier answer "three parts in a row". | 138-143 |
| P20 | New names before their tool exists | `BROWSER_READ_TOOLS` holds `wait_for` and `read_table` from this slice on; a session is offered only the registered tools (B4). Follows from P19; no behaviour changes. | 138 |
| P21 | The dev fake SDK | One generic verb `browser call <tool> <json>` (B5) so no later slice edits `devFakeSdk.ts`. Follows from P19. | 138 |

## Tests (Red first)

- `tests/browserToolset.test.ts` T1: `BROWSER_TOOL_LIST.map((t) => t.name)` equals the twelve names of B2.1 in order; every `description` equals the text of `DESCRIPTIONS` copied into the test from `server.ts:44-57` at dd2ae2c; `kind` is `read` for exactly `screenshot`, `read_page`, `read_console`; `effects` is true for exactly `click`, `type`, `press_key`; `queued` is false for exactly `read_console`.
- T2: `browserTools(kit.pages, 's1')` has a handler for all fourteen names; `wait_for({})` and `read_table({})` answer `{ text: 'This tool is not available yet.', isError: true }` and send nothing to the view.
- T3: with `vi.mock('../src/main/browser/toolset/effects')` whose `withEffects` records its `input` and calls `action`, `click { x: 5, y: 5 }` records once and `scroll { dy: 1 }` records nothing.
- T4: `loadOutcome(page, { kind: 'loaded', url: 'https://a/', title: 'A' })` resolves `{ result: { text: 'Opened https://a/\nTitle: A' }, loaded: true, signIn: false }`; `failed` gives `loaded: false` and the error text; `timeout` gives `loaded: false`.
- `tests/browserServer.test.ts` (edit, T30): `registeredBrowserTools('read')` is `['screenshot', 'read_page', 'read_console']`, `('action')` the nine; the handlers' keys equal `[...BROWSER_READ_TOOLS, ...BROWSER_ACTION_TOOLS]` sorted (fourteen).
- `tests/browserShared.test.ts` (edit, `:68`): `BROWSER_READ_TOOLS` is the five names of B4.1.
- `tests/browserManager.test.ts` (edit): `READ_NAMES` and `ACTION_NAMES` come from `registeredBrowserTools`; one new test T5: the launch's `allowedTools` holds `mcp__claunes-browser__read_page` and not `mcp__claunes-browser__wait_for`.
- The moved tests of B6: all green, assertions unchanged (`git diff --stat` shows `tests/browserTools.test.ts` deleted and the per-tool files added).

**Mutation (named `M-effects`):** in `toolset/index.ts`, call `tool.handle` directly for a tool with `effects: true`. T3 must fail.

## Smoke

```
scripts/build-app-copy.sh --adhoc
python3 -m http.server 8765 --bind 127.0.0.1 --directory scripts/fixtures/browser-frames &
CLAUNES_HOME="$(mktemp -d)" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_APP="<that bundle>" scripts/smoke.sh 9333
```

Profile `Test-Browser`, a session in a scratch folder, read with `node scripts/read-window.mjs 9333`:

1. `browse http://127.0.0.1:8765/`: the tool cards `claunes-browser: navigate` and `claunes-browser: read_page`, the result holds `Title: Frame fixture` and `button "Shell button"`, then `Browsed (fake).`
2. `browser call run_javascript {"code":"document.title"}`: the result `"Frame fixture"`, then `Called (fake).`
3. `browser call wait_for {}`: the result `This tool is not available yet.`
4. `browser call nope {}`: `Unknown browser tool (fake).`

Stop only the smoke's own pid and the http server it started.

### Manual steps for waldo

None.

## Files

Owned and edited: the frontmatter. `docs/SDK-FACTS.md`: the B0 results, add-only. `README.md`: one line in the browser paragraph ("the tools live in
`src/main/browser/toolset/`, one file each").

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; B0 ran and every id is recorded in SDK-FACTS (and a failed F check set the STATUS row of its slices to
blocked); the smoke passed; `M-effects` made T3 fail and was reverted; README and the STATUS row updated; `claunes-reviewer` returned LAND; landed with
`Slice 138:` in the title.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; B0 is step 1 and records what 139 to 142 build on.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
