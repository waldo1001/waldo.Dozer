---
slice: 255
title: Tab strip follow-up
depends: 254c
notWith:
owns.255: src/renderer/src/browser/tabNotice.ts, tests/browserTabNotice.test.ts
edits.255: src/main/browser/pages.ts, src/renderer/src/browser/BrowserTabStrip.tsx, src/renderer/src/browser/BrowserTab.tsx, src/renderer/src/browser/BrowserWindowApp.tsx, tests/browserTabs.test.ts, tests/browserTabStrip.test.ts, docs/SDK-FACTS.md, docs/DEVELOPMENT.md
---

# Slice 255: Tab strip follow-up

`queued`. Depends on: 254c. Decisions: 1284, 2762, 2764, 2768, 2771 and 2777 to 2782 (P1 to P6 below). Owns: `src/renderer/src/browser/tabNotice.ts`, `tests/browserTabNotice.test.ts`.

## Goal

The two texts that say a session has 8 tabs go away by themselves once there are fewer, whoever closed one. The active tab stays in sight in the tab strip when waldo comes
back to the Browser tab and when the panel or the browser window gets narrower.

Out of scope, by name: the wording of any text; the `Dismiss` button (it stays); the hidden scrollbar and the pinned `+` (254b); the limit of 8 (2764); the notes Claude gets;
address errors of the toolbar; the rare case of P5.

## Verified against the code (2026-12-31)

Renderer files read at 7c3b474 (`origin/main`), `src/main` and tests at 7ce4828 (branch of 254c, not landed yet). Line numbers may have moved: find the function by name.
"one-off" = a probe the spec session ran on 2026-12-31 (Electron 45.2.3, macOS arm64, hidden window, scratch `--user-data-dir`, the real `browser.css`, 8 tab items). It is not in
the repo.

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The red line after a refused `+` is renderer state, cleared only when a strip call of the same view resolves | `BrowserTab.tsx`, `LocalBrowserTab`: `useState<string \| null>`; `BrowserWindowApp.tsx`, `BrowserWindowApp`; `BrowserTabStrip.tsx`, `resolved` | B1 clears it from the state both views already get. |
| With 8 tabs and the red line, `close_tab` left 7 tabs and the line stayed | smoke of 254c | The bug is real. |
| The bar's flag `record.limitHint` is only ever set to false by `dismissTabLimitHint` | `grep -n limitHint src/main/browser/pages.ts`: the record literal in `launch`, `state`, `setLimitHint` | B2 clears it in main. |
| Every way a tab leaves a session that stays open goes through `removeTab` | `pages.ts`: `closeTab`, `gone`, `closed` of the view and `startAdopted` call it; `close(sessionId)` drops the whole record | One line in `removeTab` covers waldo, Claude, a page and a crash. |
| The limit counts tabs that are still starting | `pages.ts`, `launch` and `tabAsked`: `record.list.length + record.starting >= TAB_LIMIT` | The flag can be set with 7 tabs in the list; a start that then fails must clear it too (B2.2). |
| `start` lowers `record.starting` in its `finally` | `pages.ts`, end of `start` | B2.2 goes right after it. |
| The strip scrolls only when the id of the shown tab changes | `BrowserTabStrip.tsx`: `useEffect(() => scrollShownIntoView(box.current), [shownId])` | B3 adds the size. |
| The Browser pane stays mounted under `hidden`, which is `display: none` | `RightPanel.tsx`, `<div className="panel-pane" hidden={shown !== 'browser'}>`; `panel.css`, `.panel-pane[hidden]` | An effect that ran while hidden had nothing to scroll. |
| Closing the whole panel unmounts it | `SessionView.tsx`: `hasPanel && panel.visible && (<RightPanel` | Coming back from there mounts the strip again, which already scrolls. |
| Without a change the shown tab is out of sight after coming back (`scrollLeft` 0) and after narrowing from 900 to 339 px | one-off, cases `return` and `narrow` with no observer: `visible: false` | Both bugs are reproduced; the second was not reported before. |
| One `ResizeObserver` on `.browser-tabstrip-wrap` fires when the pane comes back from `display: none` and when it gets narrower; scrolling in it brings the shown tab clear of the pinned `+` | one-off, the same cases with the observer: `visible: true`, `scrollLeft` 369 and 201 | One mechanism for P2 and P3, no new prop. |
| It also fires once when the pane gets hidden (size 0) and not when the strip is scrolled by hand | one-off: `hiddenCalls: 1`; case `hand scroll`: 0 calls and `scrollLeft` stays 0 | B3.2 skips width 0; a hand scroll is left alone. |
| `ResizeObserver` is used in the renderer already | `BrowserSurface.tsx`, `SpaceWorkspace.tsx`, `RightPanel.tsx` | No new pattern. |
| The repo has no DOM library: tests render static markup, which runs no effects | header of `tests/browserTabStrip.test.ts` | The rules live in plain functions that take what they need; the wiring is checked in the smoke. |

## Behaviour

### B1. The red line (`src/renderer/src/browser/tabNotice.ts`)

1. `noticeOutdated(previous, current)` is true when `current < previous && current < TAB_LIMIT` (`TAB_LIMIT` from `src/shared/browser.ts`). Both numbers are the length of
   `state.tabs` (0 when absent).
2. `useTabNotice(count)` holds the notice (`useState<string | null>(null)`) and the previous count (`useRef(count)`), and returns `[notice, setNotice]`. In an effect on
   `[count]`: when `noticeOutdated(previous.current, count)`, `setNotice(null)`; then `previous.current = count`.
3. `LocalBrowserTab` and `BrowserWindowApp` use `const [notice, setNotice] = useTabNotice(state.tabs?.length ?? 0)` instead of their own `useState`. Nothing else in them
   changes; the strip keeps calling `onNotice` as in 254 B2.5.
4. The rule does not look at the text: another refusal of `+` (`The browser is not available for this session.`) is cleared by it too.

### B2. The bar (`src/main/browser/pages.ts`)

1. `removeTab`: set `record.limitHint = false` before its `publishLater` call. One publish carries both changes.
2. `start`, in the `finally`, after `record.starting -= 1`: when `this.tabs.get(sessionId) === record && record.list.length + record.starting < TAB_LIMIT`, call
   `this.setLimitHint(sessionId, false)`. A tab that came up as the eighth changes nothing; `setLimitHint` publishes only when the flag was set.
3. `flagTabLimit` and `dismissTabLimitHint` stay as they are. A page that asks again at 8 tabs sets the flag again.

### B3. The active tab in sight (`src/renderer/src/browser/BrowserTabStrip.tsx`)

1. The effect on `[shownId]` stays.
2. `keepShownInView(root, Observer = ResizeObserver)`: with `root` null it returns a function that does nothing. Otherwise it makes one observer on `root` whose callback calls
   `scrollShownIntoView(root)` when `root.clientWidth > 0`, and returns a function that calls `disconnect()`.
3. `BrowserTabStrip` runs it once: `useEffect(() => keepShownInView(box.current), [])`. `box` is the `div.browser-tabstrip-wrap`, in the panel and in the window.
4. So the strip scrolls to the active tab every time the pane comes into view (P2) and every time its width changes (P3), and leaves a scroll by hand alone in between.

## Interfaces

```ts
// src/renderer/src/browser/tabNotice.ts
/** 255 (B1.1): fewer tabs than before and below the limit: what `+` was refused for is over. */
export function noticeOutdated(previous: number, current: number): boolean
/** 255 (B1.2): the notice of the tab strip of one view; it clears itself when a tab closed, whoever closed it. */
export function useTabNotice(count: number): [string | null, (message: string | null) => void]

// src/renderer/src/browser/BrowserTabStrip.tsx
/** 255 (B3.2): scrolls to the shown tab whenever the strip gets a size: back from a hidden pane, or resized. */
export function keepShownInView(root: HTMLElement | null, Observer?: typeof ResizeObserver): () => void
```

The default of `Observer` is `ResizeObserver`, read when the function is called (Node has none). `src/shared/contracts.ts` does not change.

## Decisions

Follows 1284, 2762, 2764, 2768 and 2771. New, asked of waldo on 2026-12-31 and released as 2777 to 2782 (P1 to P6):

| P | Question | Answer |
|---|---|---|
| P1 | When the two limit texts disappear | Both, by themselves, as soon as the session has fewer than 8 tabs, whoever closed one, in the panel and in the window. The bar keeps its `Dismiss` button. |
| P2 | Scrolling on return to the Browser tab | Always to the active tab, every time the Browser tab comes into view; a scroll position set by hand is lost when the active tab was out of sight there. |
| P3 | Narrowing the panel or the window | Included: the strip also brings the active tab into view when its width changes. |
| P4 | Changelog | No line: tabs are not released yet. If they are released before this slice lands, the line of "User guide and changelog" goes under `## Unreleased`. |
| P5 | `+` pressed while an eighth tab starts, and that start fails | Accepted: the red line stays until the next click in the strip. The bar clears (B2.2). |
| P6 | The cut | One part, after 254c. |

## Tests (Red first)

`tests/browserTabNotice.test.ts` (new, pure):
- T1: `noticeOutdated(8, 7)` and `noticeOutdated(8, 0)` are true.
- T2: `noticeOutdated(8, 8)`, `noticeOutdated(7, 8)`, `noticeOutdated(7, 7)`, `noticeOutdated(0, 0)` and `noticeOutdated(0, 1)` are false (seven tabs with an eighth starting must not lose the line at once).
- T3: a component that calls `useTabNotice(8)` inside `renderToStaticMarkup` gets `null` as notice and a function.

`tests/browserTabs.test.ts` (new describe `the limit bar goes away (slice 255)`; `tabs(n)` as it is, `states` from the kit):
- T4: `tabs(8)`, `flagTabLimit('s1')`, `closeTab('s1', 3, 'claude')`: `state('s1').tabLimitHint` is false. The same with `'user'` and with `'page'`.
- T5: the same with a tab that ends by itself: `(kit.pages.tabsOf('s1')[2]!.view as FakeView).close()`: `tabLimitHint` is false and 7 tabs are left.
- T6: fake timers, `tabs(8)`, `flagTabLimit('s1')`, advance 500 ms, note `states('s1').length`, `closeTab('s1', 3, 'user')`, advance 500 ms: exactly one state more, with 7 tabs and `tabLimitHint: false`.
- T7: `tabs(7)`; `kit.host.onViewMade = (view) => void view.answers.set('Page.enable', () => { throw new Error('boom') })`; `const eighth = kit.pages.openTab('s1', 'user')`; `flagTabLimit('s1')`; `await expect(eighth).rejects.toThrow('boom')`: `tabLimitHint` is false.
- T8: as T7 without the failing answer: after `await eighth` there are 8 tabs and `tabLimitHint` is still true.
- T9: `tabs(8)`, flag, close one (false), `openTab` again, `flagTabLimit('s1')`: true again.

`tests/browserTabStrip.test.ts` (new describe `keepShownInView (slice 255)`, with a fake observer class that records `observe` and `disconnect` and keeps its callback, and a fake root `{ clientWidth, querySelector }`):
- T10: it observes the root once; a callback with `clientWidth: 339` calls `scrollIntoView({ block: 'nearest', inline: 'nearest' })` on `.browser-tabitem.shown`.
- T11: a callback with `clientWidth: 0` scrolls nothing; a later one with 339 does.
- T12: the returned function calls `disconnect` once; `keepShownInView(null, Fake)` makes no observer and returns a function that does not throw.

T23 of `tests/browserTabsIpc.test.ts` and T44 of `tests/browserTabPopups.test.ts` stay green unchanged.

**Mutation (required):** in `removeTab`, leave out `record.limitHint = false`: T4 must fail.

## Smoke

`npm test`, `npm run typecheck`, `npm run build`, then a test copy as in the Smoke section of `254-browser-tabs.md` (scratch folders, no real account, `Test-*` profiles, the
fake SDK, a port of the loop; stop only the smoke's own pid and the http server it started). Set `DOZER_HOME` on the launch command itself. The browser views are page targets on
the debugging port too: pick the main window by "its URL has `index.html` and lacks `view=browser`".

1. Eight tabs with `+`, the ninth click: the red line `This session has 8 tabs, the most it can have. Close one first.` is there. `browser call close_tab {"tab":2}`: the line is gone within a second.
2. Back to eight tabs, `Open in window`, the ninth `+` in the window: the line shows there. `browser call close_tab {"tab":3}`: gone in the window; `Back to panel`: not in the panel either.
3. Eight tabs and a page that asks for a ninth (`window.open` from `scripts/fixtures/browser-tabs/opener.html`, clicked with the `click` tool): the bar `A page wanted to open a new tab, but this session already has 8. Close one first.` shows. Close a tab with its `x`: the bar is gone. Ask again at eight and press `Dismiss`: gone too.
4. Eight tabs, the first shown, the panel at 339 px. Show the Overview tab of the panel, `browser call switch_tab` to the last tab, back to the Browser tab: the shown item lies fully inside the strip and is not under `+` (`getBoundingClientRect` of `.browser-tabitem.shown`, `.browser-tabstrip` and the `New tab` button).
5. Widen the panel to 900 px (or the most the window allows), show the sixth tab, narrow it to 339 px: the same check.
6. Scroll the strip by hand (`scrollLeft = 0`), wait a second: it stays there.
7. The browser window with eight tabs, the last one shown, made narrower: the same check as in 4.

Report the numbers of 4, 5 and 7, and look at one screenshot with eight tabs.

Manual steps for waldo: none.

## User guide and changelog

Nothing visible to the user. (The tab strip is not in a released version, P4.)

Only when `CHANGELOG.md` already has the line `The built-in browser has tabs: ...` under a version heading at landing, add under `## Unreleased`:

```
- The browser tab strip keeps the active tab in sight, and the message about 8 tabs goes away once you have fewer.
```

## Files

**255**, one part. Owned: `src/renderer/src/browser/tabNotice.ts`, `tests/browserTabNotice.test.ts`. Edited: `src/main/browser/pages.ts` (B2 only),
`src/renderer/src/browser/BrowserTabStrip.tsx` (B3), `src/renderer/src/browser/BrowserTab.tsx` and `src/renderer/src/browser/BrowserWindowApp.tsx` (the one line of B1.3 and its
imports), `tests/browserTabs.test.ts`, `tests/browserTabStrip.test.ts` (new cases only), `docs/SDK-FACTS.md` (one line under `## Built-in browser (slice 254)`: the
`ResizeObserver` fact of the table above), `docs/DEVELOPMENT.md` (one paragraph). Shared: the `STATUS.md` row; `CHANGELOG.md` only in the case of P4.

## Done when

README rules, `STATUS.md` row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (The `ResizeObserver` fact was probed by the spec session; the coder records it.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
