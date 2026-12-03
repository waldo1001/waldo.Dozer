---
slice: 140
title: Browser wait_for and console-mode scripts
parts: 140a, 140b
depends: 138
owns.140a: src/main/browser/wait.ts, src/main/browser/toolset/waitFor.ts, src/main/browser/toolset/navigate.ts, tests/browserWaitFor.test.ts, tests/browserToolNavigate.test.ts
edits.140a: docs/slices/STATUS.md, README.md
owns.140b: src/main/browser/evaluate.ts, src/main/browser/toolset/runJavascript.ts, tests/browserEvaluate.test.ts, tests/browserToolRunJavascript.test.ts
edits.140b: src/main/browser/host.ts, src/main/browser/electronHost.ts, tests/fakes/fakeBrowserHost.ts, docs/slices/STATUS.md, README.md
---

# Slice 140: Browser wait_for and console-mode scripts

`queued`, released by waldo 2026-12-03. Depends on: 138 (the toolset, the fixture, probe checks F-6, F-7, F-9). Decisions: P2, P4, P8, P9, P11, P12 of `138-browser-toolset-foundation.md`
(decisions 1591-1611). Parts 140a, then 140b. Runs in parallel with 139, 141 and 142: it touches none of their files. Issue #20, root causes RC2 and RC5.

## Goal

The model can wait for a page that draws after it loaded: a new tool `wait_for`, and `waitFor` on `navigate` (140a). `run_javascript` behaves like the DevTools
console, so a second `const d = ...` no longer fails, and it can run inside a frame of the same site (140b).

Out of scope, by name: reading or clicking in frames (139, 141); a frame of another site in `run_javascript` (it answers `Frame <n> is not readable.`, P13); waiting
for anything but text; the server instructions (143).

## Verified against the code (2026-12-03, dd2ae2c, and slice 138's spec)

| Fact | Where | Consequence |
|---|---|---|
| A load resolves on `did-stop-loading`, a main-frame failure or 30 s | `src/main/browser/pages.ts:117-141`, `LOAD_TIMEOUT_MS` `:14` | An app that draws later is not there yet (reproduced 2026-12-03: 0 rows at the end of the load, rows 1.4 s later). 140a. |
| `run_javascript` sends `Runtime.evaluate { expression: code, awaitPromise: true, returnByValue: true, userGesture: true, timeout: 10_000 }` | `src/main/browser/tools.ts:170-175`; after 138 `toolset/runJavascript.ts` | The page's global scope keeps `const`: the second `const d` threw `Identifier 'd' has already been declared` (reproduced in the installed 0.20.1). 140b. |
| `read_console` runs with `queued: false`: no queue, no re-zoom | `tools.ts:176`, `:89`; 138 `BrowserTool.queued` | `wait_for` does the same (P12 rule 1). |
| A tool call is capped at 60,000 ms by the server; a call waits at most 20,000 ms for its jar | `src/main/browser/server.ts:19`; `pages.ts:18` | `navigate` with `waitFor` stays under 35 s inside its turn (B2). |
| `PageView.send(method, params)` is the only CDP door; a command that does not answer rejects after 45 s | `src/main/browser/host.ts:8`; `electronHost.ts:9`, `:102-118` | A promise that never settles ends as today, through that rejection. |
| The debugger's `message` event is handled in one place and only for console messages | `src/main/browser/electronHost.ts:77-79` | 140b adds the execution contexts there. |
| `FakeView.send` answers scripted values by method; `evaluate(match, value)` scripts an evaluate | `tests/fakes/fakeBrowserHost.ts:49`, `:73-81`, `:83-95` | The tests script `Runtime.evaluate`, `Runtime.awaitPromise`, `Runtime.callFunctionOn`, `DOM.describeNode`. |
| `waitFor.ts` exports `null`; `navigate.ts` and `runJavascript.ts` hold today's handlers; `loadOutcome` returns `{ result, loaded, signIn }`; the registry C1 holds `frames` | `docs/slices/138-browser-toolset-foundation.md` B1, Interfaces, Contracts | Filled and used here. `signIn` is false until 139 lands; the code must not depend on which lands first. |
| `replMode`, the two steps, the timeout, the frame's context | SDK-FACTS "Built-in browser (slice 138)", F-6a to F-6e, F-7, F-9 | Step 0 of each part: read those bullets. F-9 failed: 140a is blocked. F-6 or F-7 failed: 140b is blocked. F-6e says whether a timeout resolves or rejects; B4.4 covers both. |

## Behaviour

### B1. Waiting (140a, `src/main/browser/wait.ts`)

1. `waitScript(text)`: an IIFE that returns true when `clean(body.innerText).includes(clean(<text>))` holds for the top document or any same-site frame
   document, walking `iframe, frame` to depth 5 with `contentDocument` in a `try`; `clean` makes every whitespace run one space and trims. The text enters the
   script through `JSON.stringify`. Case matters.
2. `waitForText(page, want, timeoutMs, deps)`: `start = deps.now()`; loop: `present` is `true` only when
   `page.view.send('Runtime.evaluate', { expression: waitScript(t), returnByValue: true })` resolves with `result.value === true` (a rejection or an exception is
   `false`); `met = 'text' in want ? present : !present`; met: return `{ met: true, ms: deps.now() - start }`; else when `deps.now() - start >= timeoutMs`:
   return `{ met: false, ms: timeoutMs }`; else `await deps.sleep(200)`. Default `deps`: `Date.now` and a `setTimeout` sleep.
3. `waitLine(want, outcome)`, `<s>` = `Number((outcome.ms / 1000).toFixed(1))`:

| want | met | Line |
|---|---|---|
| text | yes | `Found "<text>" after <s> s.` |
| text | no | `Not found after <s> s: "<text>".` |
| gone | yes | `"<gone>" is gone after <s> s.` |
| gone | no | `Still there after <s> s: "<gone>".` |

### B2. `wait_for` (140a, `toolset/waitFor.ts`)

`name: 'wait_for'`, `kind: 'read'`, `queued: false`, schema `{ text: z.string().min(1).max(200).optional(), gone: z.string().min(1).max(200).optional(),
timeoutMs: z.number().optional() }`, description (P11): `Wait until a text is on the page (text) or no longer on it (gone), in the page and its frames. timeoutMs
is 10,000 by default, at most 30,000.`

A value counts when it is a string whose trimmed length is 1 to 200. In this order: both count: `fail('Give text or gone, not both.')`; neither:
`fail('Give text or gone.')`; `timeoutMs` present and not a finite number from 1,000 to 30,000: `fail('timeoutMs must be between 1,000 and 30,000.')`; else
`{ text: waitLine(want, await waitForText(page, want, timeoutMs ?? 10_000)) }`. A timeout is not an error.

From this part on `BROWSER_TOOL_LIST` has thirteen tools (138 B2.1 takes every non-null one), so the session manager allows `mcp__claunes-browser__wait_for`
without asking (138 B4.2, decision 1277).

### B3. `navigate` with `waitFor` (140a, `toolset/navigate.ts`)

Schema `{ url: z.string(), waitFor: z.string().min(1).max(200).optional() }`, description (P11): `Open an http or https address in the browser of this session and
wait until it has loaded. An address without a scheme gets https://. waitFor: text that must be on the page before the answer comes (at most 10 s).`

`started = Date.now()` first; the address check and the load as today, through `loadOutcome`. Then, only when `outcome.loaded`, not `outcome.signIn`, and
`waitFor` counts (B2's rule): `budget = Math.min(10_000, 35_000 - (Date.now() - started))`; `budget < 200`: the line is `Not found after 0 s: "<waitFor>".`;
else `waitLine({ text }, await waitForText(page, { text }, budget))`. The result is the load's text, `\n`, the line. This wait runs inside `navigate`'s own
turn (P12 rule 3). `go_back`, `go_forward` and `reload` get no `waitFor`.

### B4. Console mode (140b, `src/main/browser/evaluate.ts`)

`evaluateCode(view, code, contextId?)`:

1. `a = await view.send('Runtime.evaluate', { expression: code, replMode: true, returnByValue: false, userGesture: true, timeout: 10_000, ...(contextId !== undefined ? { contextId } : {}) })`.
2. `a.exceptionDetails`: `{ ok: false, text: String(a.exceptionDetails.exception?.description ?? a.exceptionDetails.text ?? 'The script failed.') }` (today's text).
3. No `a.result.objectId`: `{ ok: true, value: a.result?.value }`.
4. Else `b` = for `a.result.subtype === 'promise'`: `Runtime.awaitPromise { promiseObjectId: objectId, returnByValue: true }`; otherwise
   `Runtime.callFunctionOn { objectId, functionDeclaration: 'function () { return this }', returnByValue: true }`. Then, best effort (errors ignored),
   `Runtime.releaseObject { objectId }`. `b.exceptionDetails`: the error of step 2 from `b`; else `{ ok: true, value: b.result?.value }`.
   A `send` that rejects (the 10 s limit when F-6e says it rejects, or the 45 s of a promise that never settles) is not caught here: 138's `run` turns it into an
   error result, as today.

### B5. `run_javascript` (140b, `toolset/runJavascript.ts`)

Schema `{ code: z.string(), frame: z.number().optional() }`, description (P11): `Run JavaScript in the page, or in the frame with this number from the last
read_page, and return the value of its last expression as JSON. A promise is awaited. Works like the DevTools console: await is allowed and names can be
declared again.`

Without `frame`: `evaluateCode(page.view, code)`. With `frame` (anything not `undefined`): `frameContext(page.view, frame)` first:

1. `frame` is not an integer of at least 1: `fail('There is no frame <frame>. Read the page first.')`.
2. Top-level evaluate with `returnByValue: true` of
   `(() => { const r = window[Symbol.for('claunes.read')]; const f = r && r.frames[<n - 1>]; if (!f || !f.isConnected) return 'none'; let d = null; try { d = f.contentDocument } catch (e) {} return d ? 'ok' : 'closed' })()`.
   `none` (or anything but `ok`/`closed`): the text of step 1. `closed`: `fail('Frame <n> is not readable.')`.
3. Top-level evaluate with `returnByValue: false` of `window[Symbol.for('claunes.read')].frames[<n - 1>]` gives an `objectId`;
   `DOM.describeNode { objectId }` gives `node.frameId`; `Runtime.releaseObject` best effort; `contextId = page.view.contextOf(frameId)`. No `objectId`, no
   `frameId` or a `null` context: `fail('Frame <n> is not readable.')`.
4. `evaluateCode(page.view, code, contextId)`.

The answer is unchanged: ok gives `cut(String(JSON.stringify(value)))` (so `undefined` gives `undefined`), not ok gives `fail(text)`.

### B6. Execution contexts (140b, `host.ts`, `electronHost.ts`, the fake)

`PageView` gains `contextOf(frameId: string): number | null`. `ElectronView` keeps `private readonly contexts = new Map<string, number>()` and, in the
existing `message` listener (`electronHost.ts:77`): `Runtime.executionContextCreated` with `params.context.auxData?.isDefault === true` and a string
`auxData.frameId` sets `frameId -> context.id`; `Runtime.executionContextDestroyed` deletes every entry whose value is `params.executionContextId`;
`Runtime.executionContextsCleared` clears the map. `FakeView` gains `readonly contexts = new Map<string, number>()` and the same method.

## Interfaces

```ts
// src/main/browser/wait.ts (140a)
export const WAIT_POLL_MS = 200, WAIT_DEFAULT_MS = 10_000, WAIT_MIN_MS = 1_000, WAIT_MAX_MS = 30_000, WAIT_TEXT_MAX = 200, NAVIGATE_WAIT_MS = 10_000, NAVIGATE_BUDGET_MS = 35_000
export type Want = { text: string } | { gone: string }
export function waitScript(text: string): string
export function waitForText(page: Page, want: Want, timeoutMs: number, deps?: { now(): number; sleep(ms: number): Promise<void> }): Promise<{ met: boolean; ms: number }>
export function waitLine(want: Want, outcome: { met: boolean; ms: number }): string
// src/main/browser/evaluate.ts (140b)
export type Evaluated = { ok: true; value: unknown } | { ok: false; text: string }
export function evaluateCode(view: PageView, code: string, contextId?: number): Promise<Evaluated>
export function frameContext(view: PageView, frame: unknown): Promise<{ kind: 'ok'; contextId: number } | { kind: 'error'; text: string }>
// src/main/browser/host.ts (140b), added to PageView
contextOf(frameId: string): number | null
```

## Decisions

P2 (waitFor on navigate, run_javascript in a frame), P4, P8, P9, P11 and rules 1, 2, 3 and 11 of P12 in `138-browser-toolset-foundation.md`. Nothing new was
left open. `NAVIGATE_BUDGET_MS` is not a choice: 20 s queue + 35 s stays under the server's 60 s (verification table).

## Tests (Red first)

140a, with `vi.useFakeTimers()` where a wait runs:

- `tests/browserWaitFor.test.ts` T1: `waitScript('a"b\n')` compiles (`new Function('return ' + s)`) and contains `JSON.stringify('a"b\n')`.
- T2: `waitLine` gives the four lines of B1.3 for `{ text: 'User ID' }`/`{ gone: 'Working' }`, met after 1,400 ms (`1.4 s`) and not met at 10,000 ms (`10 s`).
- T3: `wait_for { text: 'X' }` with the evaluate answering false, false, true: after advancing 400 ms the result is `{ text: 'Found "X" after 0.4 s.' }` and three evaluates of `waitScript('X')` were sent.
- T4: `wait_for { gone: 'X' }` with the evaluate answering true then false: `"X" is gone after 0.2 s.`; an evaluate that rejects counts as gone.
- T5: `wait_for { text: 'X', timeoutMs: 1000 }` never true: after 1,000 ms `{ text: 'Not found after 1 s: "X".' }` with no `isError`; `{ gone: 'X' }` always true: `Still there after 10 s: "X".` after 10,000 ms.
- T6: `{}` gives `Give text or gone.`; `{ text: 'a', gone: 'b' }` gives `Give text or gone, not both.`; `{ text: 'a', timeoutMs: 999 }` and `30001` and `NaN` give `timeoutMs must be between 1,000 and 30,000.`; `{ text: '   ' }` gives `Give text or gone.`; all `isError`, nothing sent.
- T7: while another session's action of the same jar holds the turn (as T55 does in `tests/browserToolset.test.ts`), `wait_for { text: 'X' }` answering true resolves at once and the view's log holds no `place`.
- T8: `BROWSER_TOOL_LIST` holds `wait_for` with `kind: 'read'`, `queued: false` and the description of B2; `registeredBrowserTools('read')` holds `wait_for`.
- `tests/browserToolNavigate.test.ts` (edit) T9: `navigate { url: 'example.com', waitFor: 'Ready' }` loaded, the wait evaluate true on the second poll: `Opened https://example.com/\nTitle: Example\nFound "Ready" after 0.2 s.`
- T10: with `vi.mock` of `toolset/load` returning `signIn: true` no wait evaluate is sent and the text is the load's; a `failed` and a `timeout` load send none either; `waitFor: ''` sends none.
- T11: a load that took 34,900 ms (mocked `loadOutcome` advancing the clock) gives `Not found after 0 s: "Ready".` and no wait evaluate.
- T12: the tool's description equals the text of B3; every existing navigate test stays green.

**Mutation 140a (named `M-gone`):** in `waitForText`, use `met = present` for both wants. T4 must fail.

140b:

- `tests/browserEvaluate.test.ts` T13: `evaluateCode(view, '1 + 1')` with `Runtime.evaluate` answering `{ result: { type: 'number', value: 2 } }` sends exactly `{ expression: '1 + 1', replMode: true, returnByValue: false, userGesture: true, timeout: 10000 }` and gives `{ ok: true, value: 2 }`; no second command.
- T14: answer `{ result: { type: 'object', subtype: 'promise', objectId: 'p1' } }`, `Runtime.awaitPromise` answering `{ result: { value: 'late' } }`: sends `awaitPromise { promiseObjectId: 'p1', returnByValue: true }`, then `releaseObject { objectId: 'p1' }`, gives `late`; `awaitPromise` answering `exceptionDetails` with `exception.description: 'Error: boom'` gives `{ ok: false, text: 'Error: boom' }`.
- T15: answer `{ result: { type: 'object', objectId: 'o1' } }`, `callFunctionOn` answering `{ result: { value: { a: [1, 2] } } }`: sends `callFunctionOn` with `objectId: 'o1'`, `returnByValue: true`, gives the object; a rejecting `releaseObject` changes nothing.
- T16: `exceptionDetails` in step 1 without `exception` gives its `text`; with neither, `The script failed.`; `contextId: 7` is passed through when given.
- T17: `frameContext(view, 0)`, `1.5`, `'1'` give `There is no frame <value>. Read the page first.`; the check evaluate answering `none` the same with the number; `closed` gives `Frame 2 is not readable.`
- T18: check `ok`, the reference evaluate answering `{ result: { objectId: 'f1' } }`, `DOM.describeNode` answering `{ node: { frameId: 'F' } }`, `view.contexts.set('F', 7)`: `{ kind: 'ok', contextId: 7 }`; without the map entry: `Frame 1 is not readable.`
- `tests/browserToolRunJavascript.test.ts` (edit) T19: `run_javascript { code: 'const d = 1; d' }` twice with the evaluate answering `{ result: { value: 1 } }` gives `1` both times and both expressions sent are exactly `const d = 1; d`; the existing T23 cases (cut at 20,000, exception, `undefined`) hold with the new parameters.
- T20: `run_javascript { code: 'document.title', frame: 1 }` with the answers of T18 sends the last `Runtime.evaluate` with `contextId: 7`; the description equals the text of B5.

**Mutation 140b (named `M-repl`):** in `evaluateCode`, leave `replMode: true` out. T13 must fail.

## Smoke

The build, server and launch lines of slice 138's Smoke. Results are read with `node scripts/read-window.mjs 9333`.

140a:

1. `browser call navigate {"url":"http://127.0.0.1:8765/","waitFor":"USER.J"}`: the result's third line matches `Found "USER.J" after 1.[0-9] s.` or `after 2`.
2. `browser call wait_for {"text":"No such text","timeoutMs":1000}`: `Not found after 1 s: "No such text".`
3. `browser call wait_for {"gone":"USER.J","timeoutMs":1000}`: `Still there after 1 s: "USER.J".`

140b:

4. `browser call run_javascript {"code":"const d = 1; d"}` twice: `1` both times.
5. `browser call run_javascript {"code":"new Promise((r) => setTimeout(() => r('late'), 50))"}`: `"late"`.
6. Seed the registry with `SEED` of 138 contract C4 (`browser call run_javascript {"code":"<SEED>"}` answers `13`), then
   `browser call run_javascript {"code":"document.title","frame":1}`: `"Inner app"`; `"frame":2`: `Frame 2 is not readable.`; `"frame":9`: `There is no frame 9. Read the page first.`

### Manual steps for waldo

None.

## Files

Owned and edited: the frontmatter (`toolset/waitFor.ts`, `navigate.ts`, `runJavascript.ts` and the two per-tool tests were created by 138 and pass to this
slice). `README.md`: one line per part in the browser paragraph.

## Done when

Per part: `npm test`, `npm run typecheck`, `npm run build` pass; its smoke passed; its named mutation made its named test fail and was reverted; README and its
STATUS row updated; `claunes-reviewer` returned LAND; landed with `Slice 140a:` (b) in the title, the PR body naming issue #20 without closing it.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; each mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs Electron behaviour that `docs/SDK-FACTS.md` does not record after slice 138 (F-6, F-7, F-9).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
