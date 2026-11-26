---
slice: 120
title: Browser fills the frame, visible pointer
parts: 120a, 120b
depends: 112
owns.120a: scripts/probe-browser-fit.mjs, tests/browserFit.test.ts
edits.120a: src/shared/browser.ts, src/main/browser/pages.ts, src/main/browser/electronHost.ts, src/main/browser/tools.ts, src/main/browser/server.ts, tests/browserShared.test.ts, tests/browserPages.test.ts, tests/browserTools.test.ts, tests/browserServer.test.ts, tests/fakes/fakeBrowserHost.ts, docs/SDK-FACTS.md, docs/slices/STATUS.md, README.md
owns.120b: src/main/browser/pointer.ts, tests/browserPointer.test.ts
edits.120b: src/main/browser/tools.ts, src/main/browser/pages.ts, src/main/browser/instance.ts, tests/browserTools.test.ts, docs/slices/STATUS.md, README.md
---

# Slice 120: Browser fills the frame, visible pointer

`queued`, released by waldo 2026-11-26. Depends on: 112 (done, released in 0.16.0). Decisions: 1270-1297, 1315-1316 (slice 112) stand; P1-P12 below add to them and revise 1270's fixed
1280x800 page. Owns: see the frontmatter. Parts 120a, then 120b; never in parallel (both edit `tools.ts` and `pages.ts`).

## Goal

The built-in browser uses the whole frame of the Browser tab and of its own window: the page is always 1280 CSS px wide, zoomed to the frame's width, and its height
follows the frame (400 to 1600). Screenshots show the whole page edge to edge (today, shown in the panel, the PNG holds the page shrunk into its top left and black
elsewhere). And waldo sees where the model clicks: a pointer in the theme's accent colour glides to the point and pulses on the click.

Out of scope, by name: a pointer for scroll, type or press_key (P5); a pointer for waldo's own clicks; a layout width other than 1280; resizing the browser window
to the page; a setting to switch the pointer off; showing the pointer in the model's screenshots.

## Verified against the code (2026-11-26, 22ce0e4)

| Fact | Where | Consequence |
|---|---|---|
| `fitPage` returns the largest 16:10 box in the frame, `zoom = w / 1280`, null under 320 px | `src/shared/browser.ts:37-42`, constants `:7-9` | 120a replaces its rule (B1). |
| A parked page is placed at `{ 0, 0, 1280, 800 }`, zoom 1 | `src/main/browser/pages.ts:27`, `:196`, `:394`, `:423`, `:433` | B2: parked at the page's last height. |
| `setBounds` multiplies the rect by the host zoom, calls `fitPage`, parks on null (`too-narrow`) | `src/main/browser/pages.ts:385-405` | B1 plugs into the same place. |
| The parking window is a hidden `BrowserWindow` of 1280x800 | `src/main/browser/electronHost.ts:200` | B2: made 1280x1600. Probe P-2. |
| `ElectronView.place` sets bounds, then `setZoomFactor(zoom)` | `src/main/browser/electronHost.ts:155-163` | Unchanged. |
| The browser window is 1280x872 with min 360x300; its surface fills it below the toolbar | `src/main/browser/window.ts:79-80` | No change: B1 fills whatever the surface offers. |
| The screenshot clips 1280x800 with `scale = zoom / devicePixelRatio` | `src/main/browser/tools.ts:116-122` | Wrong when shown in the panel on waldo's Mac (observed 2026-11-26 in 0.16.0: the page sat in the top left ~700x524 of the PNG, the rest black). Probe P-1 decides the formula. |
| The click refuses coordinates outside 1280x800 | `src/main/browser/tools.ts:131-134` | B3: the page's current height. |
| The model's texts name `1280x800` | `src/main/browser/server.ts:22`, `:24`, `:44`, `:46` | B3: new texts. |
| The zoom never goes under 0.25 | `docs/SDK-FACTS.md` (probe 2b one-off) | B1: zoom < 0.25 is too narrow. |
| The renderer's palette is `applyRecipe(resolvePalette(recipe.base, dark), recipe)`; the recipe of a built-in theme is `BUILTIN_RECIPES[id]`, of a custom one its `recipe` | `src/renderer/src/theme/runtime.ts:46`; `src/shared/themeRecipe.ts:2`, `:109`; `src/shared/themes.ts:209`; settings `theme`, `customThemes`, `customTheme` at `src/shared/contracts.ts:644-657` | 120b computes the pointer colours in main from the settings, so no new IPC is needed (P7 said "the renderer tells main"; main computing the same colours is the same outcome). |
| `nativeTheme.shouldUseDarkColors` is how main knows macOS dark mode | `src/main/ipc/settings.ts:12` | Same for the pointer. |
| A CDP `Runtime.evaluate` runs regardless of the page's CSP | not recorded | Probe P-3. |

## Behaviour

### B0. Step 1 of 120a: probe (before any product code)

`scripts/probe-browser-fit.mjs`, run as `npx electron scripts/probe-browser-fit.mjs --user-data-dir=$(mktemp -d)`; pages only from its own server on 127.0.0.1;
one VISIBLE window of 800x600 on the main display for at most 10 s (needed: the bug shows only in a shown window on a Retina display), then everything closes.

- **P-1 screenshot.** A view showing a 1280-wide test page with a coloured border of 4 px on all four edges, in two placements: (i) shown in the visible window at
  bounds 640x500, zoom 0.5 (page 1280x1000); (ii) in a hidden window at 1280x1000, zoom 1. For each placement try, in order: S1 `Page.captureScreenshot` with
  `clip { 0, 0, 1280, 1000, scale: zoom / dpr }` (today's formula), S2 the same with `scale: 1 / dpr`, S3 with `scale: 1`, S4 `webContents.capturePage()` then
  `nativeImage.resize({ width: 1280, height: 1000 })`. Record for each the PNG size and whether all four borders are at its four edges. The formula of B4 is the first
  S that passes in BOTH placements.
- **P-2 parking.** A hidden window of 1280x1600 with a view at bounds 1280x1600, zoom 1: `innerHeight` is 1600 and the chosen S gives a 1280x1600 PNG with all borders.
- **P-3 pointer.** A page served with `Content-Security-Policy: default-src 'none'; script-src 'none'`: a `Runtime.evaluate` that attaches an element with a
  closed shadow root to `document.documentElement` succeeds; a CDP click at the element's spot reaches the page underneath (the element has `pointer-events: none`).

Record every result in `docs/SDK-FACTS.md` under "Built-in browser (slice 120)", add-only. If no S passes P-1, or P-2 or P-3 fails: STATUS `blocked (probe P-<n>:
<what>)`, report, and code nothing.

### B1. The fit (120a, `src/shared/browser.ts`)

`PAGE_WIDTH = 1280`, `PAGE_MIN_HEIGHT = 400`, `PAGE_MAX_HEIGHT = 1600`, `PAGE_DEFAULT_HEIGHT = 800`, `ZOOM_MIN = 0.25`. `PAGE_HEIGHT` and `PAGE_MIN_WIDTH` are removed.
`fitPage(width, height)` (frame size in device-independent px) returns `{ width, height, zoom, pageHeight } | null`:

1. `zoom = width / 1280`, `pageHeight = height / zoom`.
2. `pageHeight > 1600` (P3): `pageHeight = 1600`; view `width x round(1600 * zoom)`; the strip below stays empty.
3. `pageHeight < 400` (P4): `zoom = height / 400`, `pageHeight = 400`; view `round(1280 * zoom) x height`; the strip at the right stays empty.
4. else: `pageHeight = round(pageHeight)`, view `width x height`.
5. `zoom < 0.25`: null (the tab shows the too-narrow text as today, P2). The view is drawn at the top left of the frame.

### B2. Pages (120a, `src/main/browser/pages.ts`, `electronHost.ts`)

1. `Page` gains `pageHeight: number = PAGE_DEFAULT_HEIGHT`. `setBounds` uses `fitPage` and, when shown, sets `page.pageHeight = fit.pageHeight`.
2. Parked = bounds `{ 0, 0, 1280, page.pageHeight }`, zoom 1 (P6: the last shown height; 800 before the page was ever shown). Every `PARKED` use becomes `parked(page)`.
3. The parking window is created 1280x1600 (`electronHost.ts:200`).
4. A change of `pageHeight` publishes `browser:state` (nothing new in `BrowserState`; the renderer needs nothing).

### B3. The model's texts (120a, `server.ts`, `tools.ts`; P10)

- Instructions (both, session and chat): `one page of 1280x800` becomes `one page 1280 CSS px wide; its height follows the user's panel or window (400 to 1600)`.
- `screenshot` description: `Take a screenshot of the page: a PNG 1280 px wide, as high as the page.`; result text `Screenshot of <url> (1280x<h>).`
- `click` description: `Click at a point of the page, in CSS pixels from its top left (x 0 to 1279, y 0 to the page height minus 1; read_page and screenshot give the height).`;
  out of range: `Coordinates must be inside the 1280x<h> page.`
- `read_page` result starts with `Size: 1280x<h>` on its own line, before `URL:`.

`<h>` is `page.pageHeight` at the moment of the call.

### B4. Screenshot (120a, `tools.ts`)

The capture of the formula P-1 chose, for `1280 x page.pageHeight`. The PNG is `1280 x pageHeight` in every placement.

### B5. The pointer (120b, `src/main/browser/pointer.ts`, `tools.ts`)

1. Only `click` shows it (P5), and only when `page.placement` is `'panel'` or `'window'`; a parked page gets no pointer and no wait.
2. In `click`, after the two-frame wait and before the mouse events: `Runtime.evaluate { expression: pointerScript(x, y, colors), awaitPromise: true }`; an error is
   ignored (the click goes on).
3. `pointerScript(x: number, y: number, colors: { fill: string; outline: string }): string` returns a self-contained expression that:
   - finds its host under `window[Symbol.for('claunes.pointer')]` or makes one: a `<div>` appended to `document.documentElement`, `position: fixed; left: 0; top: 0;
     width: 0; height: 0; z-index: 2147483647; pointer-events: none`, with a closed shadow root holding the arrow and the ring;
   - the arrow (P8) is an inline SVG mouse arrow of 20x20 CSS px, tip at its top left, fill `colors.fill`, stroke `colors.outline` 1.5 px;
   - when the arrow is shown, it moves from its spot to `(x, y)` with a CSS transform transition of 300 ms ease-out; when not shown (first click, or faded), it appears
     at `(x, y)` and waits 300 ms (P11);
   - resolves after those 300 ms; then plays the pulse: a ring of 12 px at the tip growing to 36 px and fading to 0 over 400 ms, border 2 px `colors.fill`;
   - 2,000 ms after the click (P9) the arrow fades out over 300 ms and the host is removed; a new click before that cancels the fade.
   Colours go into the script with `JSON.stringify`; `x` and `y` are numbers checked by `click` before.
4. `screenshot`, before capturing, evaluates `REMOVE_POINTER = "window[Symbol.for('claunes.pointer')]?.remove(); delete window[Symbol.for('claunes.pointer')]"`
   (errors ignored), so the model never sees it.
5. Colours (P7): `pointerColors(settings: Pick<AppSettings, 'theme' | 'customThemes' | 'customTheme'>, dark: boolean): { fill: string; outline: string }` in
   `pointer.ts`: the recipe is the custom theme's when `customTheme` names one in `customThemes`, else `BUILTIN_RECIPES[theme]` (an unknown theme reads as `system`);
   `palette = applyRecipe(resolvePalette(recipe.base, dark), recipe)`; `fill = palette.accent`, `outline = palette.text`. `BrowserPagesDeps` gains
   `pointerColors(): { fill: string; outline: string }`, wired in `instance.ts` to `pointerColors(appSettings(), nativeTheme.shouldUseDarkColors)`; it is read at
   every click, so a theme change shows at the next click.

## Interfaces

```ts
// src/shared/browser.ts (120a)
export const PAGE_WIDTH = 1280, PAGE_MIN_HEIGHT = 400, PAGE_MAX_HEIGHT = 1600, PAGE_DEFAULT_HEIGHT = 800, ZOOM_MIN = 0.25
export function fitPage(width: number, height: number): { width: number; height: number; zoom: number; pageHeight: number } | null
// src/main/browser/pages.ts (120a): Page.pageHeight: number; (120b) BrowserPagesDeps.pointerColors(): { fill: string; outline: string }
// src/main/browser/pointer.ts (120b)
export const POINTER_GLIDE_MS = 300, POINTER_PULSE_MS = 400, POINTER_LINGER_MS = 2000, POINTER_FADE_MS = 300
export const REMOVE_POINTER: string
export function pointerScript(x: number, y: number, colors: { fill: string; outline: string }): string
export function pointerColors(settings: Pick<AppSettings, 'theme' | 'customThemes' | 'customTheme'>, dark: boolean): { fill: string; outline: string }
```

## Decisions

Followed: 80, 1270-1297, 1315-1316. Revised: 1270 (the fixed 1280x800 page). Asked of waldo on 2026-11-26; P1-P12 are decisions 1369-1380 in `DECISIONS.md`, in order:

| P | Choice | waldo's answer |
|---|---|---|
| P1 | How the page fills the frame | Always 1280 CSS px wide, zoomed to the frame width; the height follows the frame. |
| P2 | Frame narrower than 320 px | Keep the too-narrow text. |
| P3 | Page taller than 1600 | Full width, 1600 high, the strip below stays empty. |
| P4 | Page lower than 400 | Zoom by height, 1280x400, the strip at the right stays empty. |
| P5 | Which actions show the pointer | Click only. |
| P6 | Size of a parked page | The last shown size (1280x800 before it was ever shown). |
| P7 | Pointer colour | The theme's accent with a thin outline in its text colour; follows a theme change. |
| P8 | Pointer look | A mouse arrow that glides to the point, then a pulse ring at the tip. |
| P9 | After the click | Stays 2 s, then fades out. |
| P10 | How the model learns the size | In every result: instructions, `Size:` line of read_page, screenshot text, click error. |
| P11 | Timing | Glide 300 ms, then click; no wait for a parked page. |
| P12 | Parts | Two: 120a scaling and the screenshot, 120b the pointer. |

## Tests (Red first)

120a:

- `tests/browserFit.test.ts` T1: `fitPage(640, 500)` is `{ width: 640, height: 500, zoom: 0.5, pageHeight: 1000 }`; `fitPage(1280, 800)` is `{ 1280, 800, 1, 800 }`.
- T2: `fitPage(320, 1000)` is `{ width: 320, height: 400, zoom: 0.25, pageHeight: 1600 }` (taller than 1600: full width, 1600 high).
- T3: `fitPage(1600, 300)` is `{ width: 960, height: 300, zoom: 0.75, pageHeight: 400 }` (lower than 400: zoom by height).
- T4: `fitPage(319, 900)` is null; `fitPage(2000, 99)` is null (zoom by height under 0.25); `fitPage(NaN, 500)` is null.
- `tests/browserShared.test.ts` (edit): the old 16:10 cases of T2 replaced by T1-T4's import check (the constants exist, `PAGE_HEIGHT` is gone).
- `tests/browserPages.test.ts` (edit) T5: `setBounds(id, 'panel', { x: 10, y: 50, width: 640, height: 500 })` with host zoom 1 places `main 10,50 640x500 zoom 0.5` and the page's `pageHeight` is 1000; a later `setBounds(id, 'panel', null)` places `parking 1280x1000 zoom 1`.
- T6: a page never shown parks at `1280x800`; a `pageHeight` change publishes one `browser:state`.
- `tests/browserTools.test.ts` (edit) T7: with `pageHeight` 1000, `click { x: 10, y: 999 }` sends mouse events and `y: 1000` returns `Coordinates must be inside the 1280x1000 page.`; `screenshot` answers `Screenshot of <url> (1280x1000).` and sends the capture of the chosen formula for 1280x1000; `read_page` starts with `Size: 1280x1000`.
- `tests/browserServer.test.ts` (edit) T8: the instructions hold `one page 1280 CSS px wide` and not `1280x800`.

**Mutation 120a (named `M-tall`):** in `fitPage`, drop the clamp at 1600. T2 must fail.

120b:

- `tests/browserPointer.test.ts` T9: `pointerColors({ theme: 'dark', customThemes: [], customTheme: null }, false)` equals `{ fill: resolvePalette('dark', false).accent, outline: ... .text }`; with a custom theme whose recipe sets `accent: '#ff00aa'` selected, `fill` is `#ff00aa`; an unknown theme gives the `system` colours.
- T10: `pointerScript(10, 20, { fill: '#123456', outline: '"x' })` contains `JSON.stringify('#123456')` and `JSON.stringify('"x')` literally and the numbers `10` and `20`, and evaluates without a syntax error (`new Function` over it).
- T11 (a fake DOM object built in the test, no jsdom): running the script twice against a stub `document`/`window` creates one host, sets `pointer-events: none` and the z-index `2147483647`.
- `tests/browserTools.test.ts` (edit) T12: a page with `placement: 'panel'` and `click { x: 5, y: 5 }` sends, in order, the re-zoom `place`, the two-frame evaluate, an evaluate whose expression starts with the pointer script's first line, then the three mouse events; a parked page sends no pointer evaluate.
- T13: a pointer evaluate that rejects still lets the click send its three mouse events and answer `Clicked at (5, 5).`
- T14: `screenshot` sends an evaluate of `REMOVE_POINTER` before the capture.

**Mutation 120b (named `M-pointer`):** in `click`, skip the pointer evaluate when shown. T12 must fail.

## Smoke

Test copy, fake SDK, scratch `CLAUNES_HOME`, profile `Test-Browser`, pages only from `python3 -m http.server 8765 --bind 127.0.0.1`, as slice 112.

- 120a: panel set to 500 wide (`claunes.panel`, as the 112b smoke); `browse http://127.0.0.1:8765/`: `node scripts/eval-window.mjs <port> 'innerWidth+"x"+innerHeight' 8765` is `1280x<h>` with `<h>` = the panel's surface height / (500 / 1280), clamped to 400..1600; `browser.state` exists; after `Open in window`, the same reads 1280 x the window surface's height / (its width / 1280). The dev fake SDK has no screenshot verb: the screenshot is covered by T7 and by M1; the smoke checks sizes only.
- 120b: with the tab shown, `browser click 100 100` on a page: while the click runs, `eval-window ... 'Boolean(window[Symbol.for("claunes.pointer")])' 8765` answers `true`; 3 s later `false`.

### Manual steps for waldo

- M1: in the installed app, ask a session to open waldo.be and take a screenshot: the model describes the whole page, and the PNG (in the tool result) has no black area.
- M2: resize the panel and the browser window: the page fills the width and follows the height; under 320 px wide the too-narrow text shows.
- M3: ask the session to click a post title: the accent-coloured arrow glides to it, pulses, the post opens; switch the theme: the next click uses the new colour.

## Files

Owned and edited: the frontmatter. One-concern edits: `docs/SDK-FACTS.md` (120a): B0 results. `README.md`: one line per part in the browser paragraph.

## Done when

Per part: `npm test`, `npm run typecheck`, `npm run build` pass; its smoke passed; its named mutation made its named test fail and was reverted; README and its STATUS
row updated; `claunes-reviewer` returned LAND; landed with `Slice 120a:` (b) in the title. 120a also: B0 ran and is recorded.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and limits it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; each mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing builds on Electron behaviour SDK-FACTS does not record; B0 (P-1, P-2, P-3) is step 1 of 120a.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
