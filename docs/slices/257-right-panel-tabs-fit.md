---
slice: 257
title: Right panel tabs that fit
depends: 255
notWith:
owns.257: src/renderer/src/lib/keepInSight.ts, tests/panelTabsFit.test.ts
edits.257: src/renderer/src/panel/panel.css, src/renderer/src/panel/RightPanel.tsx, src/renderer/src/browser/BrowserTabStrip.tsx, docs/user/right-panel.md, docs/SDK-FACTS.md, docs/DEVELOPMENT.md
---

# Slice 257: Right panel tabs that fit

`queued`. Depends on: 255; may run beside 256. Decisions: 1900, 2778, 2779 and 2790 to 2793 (P1 to P4 below). Owns: `src/renderer/src/lib/keepInSight.ts`, `tests/panelTabsFit.test.ts`.

## Goal

The five tabs of the right panel (Overview, Files, Terminal, Browser, Schedules) fit at the panel's default width, with `Schedules (3)` on one line, and the scrollbar at the
bottom of the session view is gone at every width. In a panel that is too narrow for them, the tab row scrolls sideways and keeps the active tab in sight.

Out of scope, by name: the panel's widths (1900: minimum 260, default 340); the order, names, counts and dots of the tabs; the browser tab strip's look; a second row.

## Verified against the code (2026-12-31, 1bd65cf)

"one-off" = a probe the spec session ran on 2026-12-31 (Electron 45.2.3, macOS arm64, hidden window, the real `styles.css`, `panel.css` and `browser.css`, five tab buttons in
a `.panel` inside a `.detail-body` of 940 px). It is not in the repo. "system font" = `-apple-system`, "wide font" = Menlo, which one theme uses for its interface.

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The tab row is a flex row without `overflow`; a tab has 10 px of space on both sides | `src/renderer/src/panel/panel.css:22-36`, `.panel-tabs`, `.panel-tab` | B1. |
| The panel is 340 px by default and 260 px at least | `src/renderer/src/panel/panelState.ts:5-6` | Both widths are checked. |
| `.detail-body` has `overflow-y: auto`, so anything that sticks out sideways gives it a horizontal scrollbar | `src/renderer/src/styles.css:131` | Fixed at the source: the row no longer sticks out. |
| At 340 px the last tab ends 7 px outside the panel with the system font, 43 px with the wide font; at 260 px 87 and 123 px | one-off: `.detail-body` 947, 983, 1027 and 1063 px of content in 940 | The bug shows at the default width, in every window. |
| `Schedules (3)` breaks onto two lines and makes the row 50 px high instead of 32 | one-off, count 3 | `white-space: nowrap`. |
| With the rules of B1, `.detail-body` is 940 of 940 in all 20 cases (two fonts, 260 and 340 px, no count, 3, 12, and 12 with one and two dots) and the row stays 32 px high | one-off, case `fix` | B1 is enough for the scrollbar. |
| With them, at 340 px and the system font, the row does not scroll without a count or with 3; with 12 it scrolls 1 px of empty edge; with 12 and one dot 13 px, with two dots 25 px | one-off: `scrollWidth` 340, 340, 341, 353, 365 | "Fits" is checked with a count and without a dot. |
| `scrollIntoView({ block: 'nearest', inline: 'nearest' })` on the last tab brings it in sight and leaves `.detail-body` at `scrollLeft` 0; it can stop less than 1 px short | one-off, `lastInside`, `detailSL 0` | B2; checks allow 1 px. |
| Slice 255 has `scrollShownIntoView(root)` and `keepShownInView(root, Observer)` in `BrowserTabStrip.tsx`, bound to `.browser-tabitem.shown` | branch `feat/loop-255`, `src/renderer/src/browser/BrowserTabStrip.tsx:46-60` | B2 moves the shared part to `lib` and keeps both functions. |
| `BrowserTabStrip.tsx` imports `../lib/api`; `tests/panelFrame.test.ts` renders `RightPanel` without mocking it | both files, imports | `RightPanel` imports from `lib/keepInSight.ts`, not from the browser folder. |
| The tab row is drawn only with more than one tab | `RightPanel.tsx`, `{tabs.length > 1 && (` | The effect depends on that. |
| Tests render static markup and run no effects | header of `tests/browserTabStrip.test.ts` | The rules live in plain functions; the wiring is checked in the smoke. |

## Behaviour

### B1. The tab row (`src/renderer/src/panel/panel.css`)

1. `.panel-tabs` also gets `overflow-x: auto; overflow-y: hidden; scrollbar-width: none;`, and `flex: none;` (added at review).
2. `.panel-tab`: `padding: 4px 6px` (was `4px 10px`), and also `flex: none; white-space: nowrap;`.
3. Nothing else in the file changes.

### B2. The active tab in sight

1. New `src/renderer/src/lib/keepInSight.ts`: `scrollIntoSight(root, selector)` calls `scrollIntoView({ block: 'nearest', inline: 'nearest' })` on the first match in `root`, and does
   nothing without a root or a match. `keepInSight(root, selector, Observer)` observes `root`, calls `scrollIntoSight` in the callback when `root.clientWidth > 0`, and returns a
   function that disconnects; with `root` null it makes no observer and returns a function that does nothing.
2. `BrowserTabStrip.tsx`: `scrollShownIntoView(root)` and `keepShownInView(root, Observer)` keep their names and signatures and call the two functions with
   `'.browser-tabitem.shown'`. Behaviour and tests of 255 do not change.
3. `RightPanel.tsx`: a ref on `div.panel-tabs`, and two effects with the selector `'.panel-tab.active'`:
   - `scrollIntoSight` on `[shown, schedulesCount, browserDot, schedulesDot, tabs.length]` (another active tab, a label that got wider, or a tab that appears; `tabs.length` added at review);
   - `keepInSight` on `[tabs.length > 1]` (the row appears, or the panel gets another width).
4. In between, a scroll by hand is left alone.

## Interfaces

```ts
// src/renderer/src/lib/keepInSight.ts
/** 257 (B2.1): scrolls the first match of `selector` in `root` into sight, as little as possible. */
export function scrollIntoSight(root: HTMLElement | null, selector: string): void
/** 257 (B2.1): does that every time `root` gets a size; returns the clean-up. */
export function keepInSight(root: HTMLElement | null, selector: string, Observer?: typeof ResizeObserver): () => void
```

The default of `Observer` is `ResizeObserver`, read when the function is called (Node has none). `src/shared/contracts.ts` does not change.

## Decisions

Follows 1900, 2778 and 2779. New, asked of waldo on 2026-12-31 and released as 2790 to 2793 (P1 to P4):

| P | Question | Answer |
|---|---|---|
| P1 | How the tabs of the right panel fit | Tighter, then scroll: 6 px beside each label instead of 10, so all five fit at 340 px with the system font, also with a count. When it is still too narrow the row scrolls sideways without a scrollbar and keeps the active tab in sight. Accepted: at 260 px or with a wide theme font, Schedules and its dot can be out of sight until you scroll. |
| P2 | Changelog | The line under "User guide and changelog". |
| P3 | Guide | One line under `## Limits` of the page on the right panel. |
| P4 | The cut | One part, after 255, beside 256 when the loop has room. |

## Tests (Red first)

`tests/panelTabsFit.test.ts` (new; no DOM; the fake observer and fake root as in `keepShownInView (slice 255)` of `tests/browserTabStrip.test.ts`):
- T1: `scrollIntoSight(root, '.panel-tab.active')` calls `scrollIntoView` of that element once with `{ block: 'nearest', inline: 'nearest' }`.
- T2: `scrollIntoSight(null, '.x')` and a root whose `querySelector` answers null do not throw.
- T3: `keepInSight(root, '.panel-tab.active', Fake)` observes the root once; its callback with `clientWidth: 340` scrolls, with `clientWidth: 0` it does not.
- T4: the returned function disconnects once; `keepInSight(null, '.x', Fake)` makes no observer and returns a function that does not throw.
- T5: `panel.css` read as text: the block of `.panel-tabs {` has `overflow-x: auto`, `overflow-y: hidden` and `scrollbar-width: none`.
- T6: the block of `.panel-tab {` has `flex: none`, `white-space: nowrap` and `padding: 4px 6px`.
- T7: `RightPanel` with the five tabs, `schedulesCount: 3` and `tab: 'schedules'` in `renderToStaticMarkup`: exactly one element has the class `panel-tab active`, with the text `Schedules (3)` (the selector of B2.3 has one match).

`tests/panelFrame.test.ts` and `tests/browserTabStrip.test.ts` stay green unchanged.

**Mutation (required):** remove `white-space: nowrap` from `.panel-tab`: T6 must fail.

## Smoke

`npm test`, `npm run typecheck`, `npm run build`, then a test copy as in the Smoke section of `254-browser-tabs.md` (scratch folders, no real account, `Test-*` profiles, the fake SDK, a
port of the loop; stop only the smoke's own pid). Set `DOZER_HOME` on the launch command itself. A hidden test copy runs no frames, so switch on CDP
`Emulation.setFocusEmulationEnabled` on the debugging connection before steps 3 to 5 (slice 255).

1. A session with the built-in browser, the panel open at 340 px: `.detail-body` has `scrollWidth === clientWidth`, `.panel-tabs` has `scrollWidth === clientWidth`, and its height is the same with and without schedules. Look at a screenshot.
2. Three schedules in the space: `Schedules (3)` on one line, all five labels fully inside the panel.
3. The panel at 260 px with Overview active: `.detail-body` still has no overflow. Make Schedules active (`click()` on its button through `eval-window`): its box lies inside the panel, within 1 px.
4. The panel at 600 px, Schedules active, narrowed to 260 px: the same check.
5. At 260 px, `scrollLeft = 0` on `.panel-tabs` by hand, wait a second: it stays 0.
6. The theme with the Menlo interface font, 340 px: steps 1 (only `.detail-body`) and 3.
7. The browser tab strip still brings its shown tab in sight (step 4 of slice 255).

Report the numbers of 1, 3, 4 and 6.

Manual steps for waldo: none.

## User guide and changelog

`docs/user/right-panel.md`, under `## Limits`, after the line `The panel hides itself when the window is too narrow for chat plus panel.`:

```
- In a narrow panel the tabs do not all fit; scroll the row sideways or make the panel wider.
```

`CHANGELOG.md`, under `## Unreleased`:

```
- The tabs of the right panel fit at its normal width again, without a scrollbar at the bottom of the window.
```

## Files

**257**, one part. Owned: `src/renderer/src/lib/keepInSight.ts`, `tests/panelTabsFit.test.ts`. Edited: `src/renderer/src/panel/panel.css` (B1), `src/renderer/src/panel/RightPanel.tsx`
(B2.3), `src/renderer/src/browser/BrowserTabStrip.tsx` (B2.2), `docs/user/right-panel.md`, `docs/SDK-FACTS.md` (one line beside the `ResizeObserver` line of slice 255: the row
measurements), `docs/DEVELOPMENT.md` (one paragraph). Shared: the `STATUS.md` row, and one line in `CHANGELOG.md`. That line is not in the frontmatter, so that 256 can run beside
this slice (P4); on a rebase conflict there, keep both lines.

## Done when

README rules, `STATUS.md` row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (The layout was probed by the spec session; the coder records it.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
