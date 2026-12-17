---
slice: 165
title: Seasonal decorations
parts: 165a, 165b, 165c, 165d
depends:
notWith:
owns.165a: src/shared/seasonal.ts, src/renderer/src/seasonal/runtime.ts, src/renderer/src/seasonal/SeasonMark.tsx, src/renderer/src/seasonal/SeasonEdge.tsx, src/renderer/src/seasonal/SeasonGreeting.tsx, src/renderer/src/seasonal/SeasonalCard.tsx, src/renderer/src/seasonal/seasonal.css, src/renderer/src/seasonal/canvas.ts, src/renderer/src/seasonal/packs/index.ts, src/renderer/src/seasonal/packs/christmas.tsx, tests/seasonalCalendar.test.ts, tests/seasonalSettings.test.ts, tests/seasonalRuntime.test.ts, tests/seasonalUi.test.ts, tests/seasonalChristmas.test.ts, docs/slices/165-seasonal-mockup.html
edits.165a: src/shared/contracts.ts, src/main/appSettings/store.ts, src/main/appSettings/validate.ts, src/main/index.ts, src/renderer/src/main.tsx, src/renderer/src/shell/Layout.tsx, src/renderer/src/shell/Home.tsx, src/renderer/src/shell/SettingsScreen.tsx, src/renderer/src/theme/ThemeBackdrop.tsx, src/renderer/src/theme/motion.css, docs/user/themes.md, docs/user/settings.md, CHANGELOG.md
owns.165b: src/renderer/src/seasonal/packs/newyear.tsx, tests/seasonalNewYear.test.ts
edits.165b: src/renderer/src/seasonal/packs/index.ts, docs/user/themes.md, CHANGELOG.md
owns.165c: src/main/seasonal/**, resources/seasonal/**, scripts/build-seasonal-icons.sh, scripts/probe-dock-icon.mjs, tests/seasonalDock.test.ts
edits.165c: src/main/index.ts, src/main/ipc/settings.ts, electron-builder.yml, docs/user/themes.md
owns.165d: src/renderer/src/seasonal/packs/sinterklaas.tsx, src/renderer/src/seasonal/packs/easter.tsx, src/renderer/src/seasonal/packs/halloween.tsx, tests/seasonalOtherPacks.test.ts
edits.165d: src/renderer/src/seasonal/packs/index.ts, src/main/seasonal/dockPacks.ts, resources/seasonal/**, docs/user/themes.md, CHANGELOG.md
---

# Slice 165: Seasonal decorations

`queued`, released by waldo 2026-12-11 (P1-P27 = decisions 1868-1894). Depends on: nothing open (themes 37, 55, 58 are done). Decisions: 207, 214, 216, 219, 226, 230, 580 stand; P1-P27
below add to them. Owns: see the frontmatter. Four parts, run in order 165a, 165b, 165c, 165d. Target: 0.27.0 before 25 Dec 2026; per P23 the
release goes out with 165a-165c if 165d is not landed by about 20 Dec.

Art reference: [165-seasonal-mockup.html](165-seasonal-mockup.html), the mockup waldo approved on 2026-12-11 (open it in a browser). Its SVG
shapes, sizes and colours are the art of this slice; where this spec gives a number, the spec wins.

## Goal

Claunes decorates itself for the holidays without the user doing anything: a small object on a Claunes mark in the sidebar, fairy lights or a
spider thread on the sidebar edge, snow (or sparkles, blossoms, pepernoten) behind the content, packed snow on the message box, a pack symbol
instead of the streaming dot, a greeting on Home and a seasonal Dock icon. Five packs: Christmas, New Year, Sinterklaas, Easter, Halloween. On
by default; one main switch and one switch per holiday in a new Settings card.

Out of scope: a "Christmas" theme in the theme list (P1); a Windows taskbar icon (P13); the user's name in the greeting (P10); a permanent
Claunes mark outside a pack (P9); a preview button for packs outside their dates (waldo, 2026-12-11: mockup only); decorations on the tool
dots (P2); snow caps on other surfaces than the message box (waldo, 2026-12-11); any network call or downloaded asset (decision 216).

## Verified against the code (2026-12-11, commit 3c39e7e)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The sidebar logo shows only in the iFacto theme; elsewhere `.sidebar-logo` is `display: none`. The iFacto strip is right-aligned flex. | `src/renderer/src/theme/ifacto/ifacto.css:13-15`; `src/renderer/src/shell/Layout.tsx:61-63` | The packs bring their own mark (P9); in iFacto the object sits on the iFacto logo. |
| The drag strip is 38 px high and a drag region. | `src/renderer/src/styles.css:65-69` | The mark and object have `pointer-events: none` and fit in 38 px. |
| The chat has no "Working..." spinner: a streaming answer ends in a 7 px pulsing accent dot; a running tool row has a pulsing dot. | `src/renderer/src/chat/chat.css:231-241` (streaming dot), `:351-354` (tool dot) | P2: only the streaming dot becomes the pack symbol. |
| The streaming dot is suppressed after `pre`, `.md-code` and `.thinking`. | `src/renderer/src/chat/chat.css:242-246` | Those three keep `content: none` during a pack too. |
| `.chat .composer` is `position: relative` and has no `::before` or `::after`. | `src/renderer/src/chat/chat.css:865-867`; `grep -n "composer::" chat.css` (no hit) | The snow cap is `.chat .composer::before`. |
| Every renderer CSS file is scanned for colour literals (hex, `%23` hex, `rgb()`, `hsl()`, `white`, `black`, ...); any hit fails test 8. | `tests/themeCss.test.ts:5-9, 57, 113-116` | No colour in `seasonal.css` or in the CSS edits: colours live in TSX attributes, canvas code, or CSS variables set from TypeScript. |
| Theme backdrops mount through `ThemeBackdrop` in the sidebar, empty places, a running chat and the panel; canvas opacity 30 %, sidebar 25 %. | `src/renderer/src/theme/ThemeBackdrop.tsx:11, 31-44`; `src/renderer/src/theme/motion.css:61-67` (decision 580) | P4, P5: a pack backdrop replaces the recipe's in the same hosts at the same strengths. |
| `startCanvasBackdrop(canvas, host, spec)` runs a `CanvasBackdropSpec` (`frameMs`, `stillSteps`, `init`, `step`, `draw(ctx, state, w, h, palette)`), throttled, paused by the motion gate, one still frame when motion is off. | `src/renderer/src/theme/backdrops/canvasLoop.ts:11-17, 23-99` | Pack backdrops are `CanvasBackdropSpec`s; nothing new for motion. |
| `.sidebar > :not(.theme-backdrop)` gets `position: relative; z-index: 1`. | `src/renderer/src/theme/motion.css:37-40` | The edge must be excluded there, or it paints over the sidebar rows. |
| The motion gate sets `html[data-motion='on'|'off']` and is off until main answers. | `src/renderer/src/theme/motion.ts:35-45` | Every seasonal animation sits under `html[data-motion='on']` (decision 214). |
| `AppSettings` lives in `contracts.ts`; defaults, load and save in `store.ts`; changes validated key by key in `validate.ts` (unknown key throws). | `src/shared/contracts.ts:668-693`; `src/main/appSettings/store.ts:10, 44-66`; `src/main/appSettings/validate.ts:25-65` | Two new keys, P20. |
| `settings.update` applies the side effects of each key, then emits `settings:changed`. | `src/main/ipc/settings.ts:20-44` | 165c adds one line there for the Dock icon. |
| Main passes the test copy and the theme to the page on its URL query. | `src/main/index.ts:96-103` | The smoke date `seasonDate` travels the same way (P24). |
| Home has three headings: "Welcome" (no account), "Welcome" (no profile), "Pick a session". | `src/renderer/src/shell/Home.tsx:16, 33, 51` | The greeting goes above each (P11). |
| Settings lists `<ThemeCard />` at line 164, then the Diagnostics section. | `src/renderer/src/shell/SettingsScreen.tsx:162-166` | `<SeasonalCard />` goes right after `<ThemeCard />` (P17). |
| The Dock is touched only for the badge (`app.dock?.setBadge`). Nothing calls `app.dock.setIcon`; SDK-FACTS records nothing about it. | `src/main/overview/runtime.ts:93`; `grep -rn "setIcon\|dock" docs/SDK-FACTS.md` (no hit) | 165c step 1 is a probe. |
| `resources/icon.svg` holds the mark: a 824 px rounded square, gradient `#2b2a33` to `#15141a`, arcs `#d97757`, `#3f8f8b`, `#4f7cac`; `scripts/build-icon.sh` renders it with `rsvg-convert`. | `resources/icon.svg`; `scripts/build-icon.sh:9-23` | The mark component copies these paths; the Dock PNGs are rendered the same way. |
| Packaged resources come from `extraResources`; `helpPaths` picks dev or packaged folders. | `electron-builder.yml:22-30`; `src/main/help/paths.ts:4-11` | `resources/seasonal/*.png` ship as `seasonal/`; `seasonalIconDir` copies the `helpPaths` pattern. |
| Parts of one slice always run in order: part k waits for part k-1. | `scripts/lib/sliceQueue.mjs:245, 408` | P22's "165b and 165c in parallel" is not expressible in one spec; the order is a, b, c, d (see P22). |
| Components are tested with `renderToStaticMarkup`. | `tests/alwaysAllowedCard.test.ts:2` | `tests/seasonalUi.test.ts` does the same. |

## Behaviour

### B1. The calendar (`src/shared/seasonal.ts`, 165a)

1. Five packs, ids and windows in the user's local time, both ends inclusive:

   | id | Window | Greeting days (P12) | Greeting |
   |---|---|---|---|
   | `easter` | Good Friday to Easter Monday (Easter Sunday - 2 to + 1) | every day of the window | `Happy Easter` |
   | `halloween` | 31 Oct | 31 Oct | `Happy Halloween` |
   | `sinterklaas` | 5 Dec to 6 Dec | both days | `Happy Sinterklaas` |
   | `christmas` | 1 Dec to 6 Jan (wraps the year) | 24, 25, 26 Dec only | `Merry Christmas` |
   | `newyear` | 31 Dec to 1 Jan (wraps the year) | both days | `Happy New Year` |

   `SEASONAL_PACK_IDS` holds them in that order (calendar order, P18).
2. `easterSunday(year)` is the anonymous Gregorian algorithm (Western Easter). It returns a local `Date` at 00:00.
3. `activePack(date, settings, available)`: `null` when `settings.seasonalDecorations` is false. Otherwise the candidates are the ids in
   `available`, not in `settings.seasonalPacksOff`, whose window holds `date`. The shortest window wins (in days: halloween 1, sinterklaas 2,
   newyear 2, easter 4, christmas 37); a tie goes to the earlier id in `SEASONAL_PACK_IDS`. No candidate: `null`. So a switched-off pack falls
   through to the next one that matches (P15): Sinterklaas off on 6 Dec gives `christmas`.
4. `isGreetingDay(id, date)`: the greeting days of the table.
5. `packDates(id, today)`: the grey date label of the Settings card. `1 Dec - 6 Jan`, `31 Dec - 1 Jan`, `5 - 6 Dec`, `31 Oct`; Easter is the
   next window that has not ended on `today`, written `26 - 29 Mar 2027` (two months: `31 Mar - 3 Apr 2028`; short English month names).
6. `nextLocalMidnight(date)`: the next local 00:00:00.000 after `date`.
7. `seasonDateFromSearch(search)`: the `seasonDate` query value as a local date when it is `YYYY-MM-DD` and `testCopy=1` is also in the
   query; otherwise `null` (P24).

### B2. Settings (165a)

1. `AppSettings` gains `seasonalDecorations: boolean` (default `true`) and `seasonalPacksOff: SeasonalPackId[]` (default `[]`): on by default
   (P19), and a new pack in a later version starts on.
2. `validate.ts`: `seasonalDecorations` must be a boolean, else `seasonalDecorations must be true or false`. `seasonalPacksOff` must be an
   array of known ids without duplicates, else `seasonalPacksOff must be a list of seasonal pack ids`.
3. `store.ts`: load reads both (a non-boolean gives `true`; unknown or duplicate ids are dropped, not an error); save writes both.

### B3. The renderer runtime (`src/renderer/src/seasonal/runtime.ts`, 165a)

1. `createSeasonRuntime(deps)` works like `createMotionGate`: off (`none`) until the first settings answer, then
   `activePack(deps.now(), settings, availablePacks())`. It sets `document.documentElement.dataset.season` to the id or `none`, and on
   `<html>` the CSS variables `--season-symbol` (the pack's mask URL) and `--season-snow` (B8), removed on `none`.
2. It recomputes on `settings:changed`, on window `focus`, and on a `setTimeout` to `nextLocalMidnight(now) + 1000 ms`, re-armed after each
   run (P6). With a `seasonDate` from the URL (B1.7), `now()` returns that date at 12:00 and no timer is armed.
3. `currentSeason(): SeasonalPackId | null` and `onSeasonChange(cb): () => void` for React (`useSyncExternalStore`). Started once from
   `src/renderer/src/main.tsx`, next to the motion gate.
4. `availablePacks()` is the list of ids with art in `packs/index.ts` (`SEASON_ART`). A pack without art does not exist for the app: not
   shown, not listed in Settings, never active. 165a registers `christmas`; 165b `newyear`; 165d the other three.

### B4. Pack art (`src/renderer/src/seasonal/packs/*.tsx`)

```ts
export interface PackArt {
  /** The object on the mark, an inline SVG positioned against the 22 px mark (mockup values). */
  MarkObject: () => React.JSX.Element
  /** The sidebar edge: lights with their bulb colours, the spider thread, or nothing. */
  edge: { kind: 'lights'; colors: string[] } | { kind: 'thread' } | null
  backdrop: CanvasBackdropSpec<unknown>
  /** A data URL of an SVG without any colour (a mask), 24 x 24. */
  symbolMask: string
  /** The symbol's motion: CSS animation name in seasonal.css. */
  symbolMotion: 'season-spin' | 'season-pulse' | 'season-wobble' | 'season-bob'
  snowCap: boolean
}
```

| Pack | Object (mockup) | Edge | Backdrop | Symbol, motion | Snow cap |
|---|---|---|---|---|---|
| christmas (165a) | Santa hat `#b8323a` with `#f4f1ea` trim, rotated 18 deg | lights `#f3e6c4`, `#3f8f8b`, `#4f7cac`, `#d97757` | snow | snowflake, `season-spin` 2.4 s | yes |
| newyear (165b) | party hat `#4f7cac`, stripes `#f4f1ea`, pompom `#f3e6c4` (P14: no gold) | lights `#f3e6c4`, `var(--accent)`, `#f3e6c4`, `#4f7cac` | sparkles | four-point sparkle, `season-pulse` 1.6 s | no |
| sinterklaas (165d) | mitre `#b8323a` with `#e9c46a` cross and band | none | pepernoten | staff, `season-wobble` 1.2 s | no |
| easter (165d) | egg `#a8d5c2` with `#f4b6c2` and `#f4f1ea` waves, left of the mark | none | blossoms | egg outline, `season-wobble` 1.2 s | no |
| halloween (165d) | pumpkin `#d9772b` / `#e8873a`, stem `#5b7a3a`, left of the mark | thread | none | spider, `season-bob` 4 s | no |

The Santa hat and the mitre are objects, not status signals; decision 219 holds because no light, dot or symbol uses the error red or warning
yellow (the mitre's `#e9c46a` trim sits in the logo strip, away from any status line).

### B5. The mark (`SeasonMark.tsx`, 165a; P9)

1. Rendered in `Layout.tsx` inside `.drag-strip`, after `<IfactoLogo>`, only while `currentSeason()` is not `null`.
2. A 22 x 22 px Claunes mark (`icon.svg`'s rounded square and three arcs, colours as attributes in the TSX) with the pack's `MarkObject` over
   it; the strip is laid out like the iFacto strip (flex, right-aligned, 12 px right padding) while a season is active.
3. In the iFacto theme (`html[data-theme='ifacto']`) the Claunes mark is hidden and the object is positioned against the right end of the
   iFacto logo, so the strip never shows two logos.
4. `pointer-events: none`, `aria-hidden="true"`.

### B6. The edge (`SeasonEdge.tsx`, 165a)

1. A direct child of `.sidebar`, after `<ThemeBackdrop place="sidebar" />`, class `season-edge`, absolute, `top: 38px`, `right: 0`, `bottom: 0`,
   `width: 14px`, `z-index: 0`, `pointer-events: none`, `aria-hidden`. `motion.css`'s `.sidebar > :not(.theme-backdrop)` becomes
   `.sidebar > :not(.theme-backdrop):not(.season-edge)`, so rows and their text paint over it (decision 226).
2. Lights: a wavy wire in `var(--muted)` at 50 % opacity and one bulb every 28 px of the sidebar height (count `floor(height / 28)`, measured
   with a `ResizeObserver`), bulb colours cycling through `colors`, a 2.4 px core and a 4.5 px halo at 25 % opacity. Under
   `html[data-motion='on']` each bulb runs `season-twinkle` (2.6 s, opacity 1 to 0.35), delay `(i * 0.37) % 2.6 s`; otherwise static.
3. Thread: a 0.8 px `var(--muted)` line from the top of the edge, 78 px long, at `right: 6px`, with a 7 px spider at its end; under motion the
   spider runs `season-bob` (4 s, 10 px down and back).

### B7. Backdrops (`ThemeBackdrop.tsx` edit, `src/renderer/src/seasonal/canvas.ts`, 165a)

1. `ThemeBackdrop` reads `currentSeason()`; when a pack is active and its `backdrop` is not `null`, it mounts the pack's spec through
   `startCanvasBackdrop` in the same `.theme-backdrop` wrapper and place, instead of the recipe's backdrop (P4, P5). With no pack (or Halloween,
   which has none) the recipe's backdrop shows as today.
2. The specs (`canvas.ts`), all `frameMs: 66`, `stillSteps: 0`, a fresh `random` per init:
   - snow: `min(60, round(w * h / 9000))` flakes, radius 1 to 2.8 px, alpha 0.25 to 0.6, fall 0.35 to 0.8 px per step, side drift
     `sin(t / 30 + phase) * 0.25` px; a flake below the bottom restarts above the top at a new x.
   - sparkles: `min(24, round(w * h / 20000))` four-point stars, size 2 to 6 px, alpha `0.5 + 0.5 * sin(step / 8 + phase)` times 0.55; they
     do not move.
   - blossoms: `min(16, round(w * h / 18000))` petals (ellipse 3.5 x 2 px), colour `#f4b6c2`, alpha 0.35 to 0.65, fall 0.3 to 0.55 px, drift
     and slow turn.
   - pepernoten: `min(14, round(w * h / 20000))` dots, radius 2.2 to 3.2 px, colour `#a06e46`, alpha 0.35 to 0.6, fall 0.5 to 0.9 px.
   - Snow and sparkles use `#f4f1ea` and `#f3e6c4` when `palette.bg` has relative luminance at most 0.5, and `palette.text` otherwise, so they
     show in light themes.

### B8. The snow cap (`seasonal.css`, 165a)

`html[data-season='christmas'] .chat .composer::before`: `content: ''`, absolute, `left: 10px`, `right: 10px`, `top: -4px`, `height: 6px`,
`background: var(--season-snow)`, `opacity: 0.55`, a `-webkit-mask` with the mockup's wave path as an SVG data URL without any colour,
`pointer-events: none`. The runtime sets `--season-snow` to `#f4f1ea` on a palette with `bg` luminance at most 0.5, else `#d9e2ec`.

### B9. The streaming symbol (`seasonal.css`, 165a; P2)

`html:not([data-season='none']) .chat .assistant.streaming > :last-child::after`: 12 x 12 px, `border-radius: 0`, `background:
var(--c-accent)`, `-webkit-mask: var(--season-symbol) center / contain no-repeat`, `animation: none`. Under `html[data-motion='on']` it runs
the pack's `symbolMotion` (a class on `<html>`: `data-season-motion`). The three suppressions of chat.css:242-246 stay. The tool dots do not
change.

### B10. The greeting (`SeasonGreeting.tsx`, 165a; P10, P11, P12)

On a greeting day of the active pack, `<p className="season-greeting">Merry Christmas</p>` (the string of B1.1) right above each of the three
`<h1>` in `Home.tsx`; accent colour, 13 px, weight 600, 4 px below. Nothing on other days; the heading and its help line never change.

### B11. The Settings card (`SeasonalCard.tsx`, 165a; P16-P18)

1. A `<section className="card" aria-label="Seasonal decorations">` right after `<ThemeCard />` in `SettingsScreen.tsx`.
2. Literal strings: title `Seasonal decorations`; checkbox `Show seasonal decorations`; help `Small touches for the holidays: a hat on the
   logo, snow or sparkles behind the chat, a greeting on Home. Moving parts follow Theme animations.`
3. One checkbox per id in `availablePacks()`, in `SEASONAL_PACK_IDS` order: label `Christmas`, `New Year`, `Sinterklaas`, `Easter`,
   `Halloween`, followed by `packDates(id, today)` in `muted`. Checked = not in `seasonalPacksOff`.
4. Main checkbox off: the holiday checkboxes are disabled (greyed) and keep their state.
5. A change calls `window.claunes.settings.update(...)`; a failure shows `Could not save: <message>` under the card, the pattern of
   `ThemeCard.tsx:167`.

### B12. The Dock icon (`src/main/seasonal/`, 165c; P8, P13)

1. macOS only (`process.platform === 'darwin'`); nothing on Windows or Linux.
2. `startSeasonalDock(deps)` from `src/main/index.ts` after `app.whenReady()`: `activePack(new Date(), appSettings(), DOCK_PACKS)`, where
   `DOCK_PACKS` (`src/main/seasonal/dockPacks.ts`) lists the ids with a PNG (165c: `christmas`, `newyear`; 165d adds the other three). It
   recomputes on the same three moments as B3.2 (focus = app `browser-window-focus`; `refreshSeasonalDock()` called once in
   `settings.ts`' `update` after `setAppSettings`).
3. On a change it calls `app.dock.setIcon(join(seasonalIconDir(...), '<id>.png'))`. Going back to no pack: `default.png` (the normal mark),
   but only when this run set a seasonal icon before; a run that never had a pack never calls `setIcon`.
4. `seasonalIconDir({ isPackaged, resourcesPath, mainDir })`: packaged `join(resourcesPath, 'seasonal')`, else
   `resolve(mainDir, '../../resources/seasonal')`.
5. `resources/seasonal/<id>.svg` (the mockup's Dock row: the full 1024 mark plus the object) and `default.svg` (a copy of `icon.svg`) are the
   sources; `scripts/build-seasonal-icons.sh` renders each to a 1024 px PNG with `rsvg-convert`; the PNGs are committed.
   `electron-builder.yml` gets `- from: resources/seasonal`, `to: seasonal`, `filter: ["*.png"]`.
6. A test copy (`CLAUNES_TEST_COPY=1`) with a `seasonDate` uses that date here too (main reads it from the same env var it puts on the URL,
   B1.7 / P24).

## Interfaces

```ts
// src/shared/seasonal.ts (165a)
export type SeasonalPackId = 'easter' | 'halloween' | 'sinterklaas' | 'christmas' | 'newyear'
export const SEASONAL_PACK_IDS: readonly SeasonalPackId[] // calendar order, B1.1
export const PACK_LABELS: Record<SeasonalPackId, string> // 'Easter', 'Halloween', 'Sinterklaas', 'Christmas', 'New Year'
export const PACK_GREETINGS: Record<SeasonalPackId, string>
export function easterSunday(year: number): Date
export function packWindow(id: SeasonalPackId, date: Date): { start: Date; end: Date } | null // the window holding date, or null
export function activePack(date: Date, settings: Pick<AppSettings, 'seasonalDecorations' | 'seasonalPacksOff'>, available: readonly SeasonalPackId[]): SeasonalPackId | null
export function isGreetingDay(id: SeasonalPackId, date: Date): boolean
export function packDates(id: SeasonalPackId, today: Date): string
export function nextLocalMidnight(date: Date): Date
export function seasonDateFromSearch(search: string): Date | null

// src/shared/contracts.ts (add-only, 165a), inside AppSettings
  /** Slice 165 (P19): holiday decorations. Default true. */
  seasonalDecorations: boolean
  /** Slice 165 (P16): the packs switched off. Default []. */
  seasonalPacksOff: SeasonalPackId[]

// src/renderer/src/seasonal/runtime.ts (165a)
export interface SeasonRuntimeDeps {
  root: { dataset: Record<string, string | undefined>; style: { setProperty(n: string, v: string): void; removeProperty(n: string): void } }
  now(): Date
  fixedDate: Date | null
  available(): readonly SeasonalPackId[]
  getSettings(): Promise<Pick<AppSettings, 'seasonalDecorations' | 'seasonalPacksOff'>>
  onSettingsChanged(l: (s: Pick<AppSettings, 'seasonalDecorations' | 'seasonalPacksOff'>) => void): () => void
  onFocus(l: () => void): void
  setTimer(cb: () => void, ms: number): unknown
  clearTimer(handle: unknown): void
  isLightPalette(): boolean
}
export function createSeasonRuntime(deps: SeasonRuntimeDeps): { start(): void; current(): SeasonalPackId | null; onChange(cb: (id: SeasonalPackId | null) => void): () => void }
export function currentSeason(): SeasonalPackId | null
export function onSeasonChange(cb: () => void): () => void

// src/main/seasonal/dockIcon.ts (165c)
export interface SeasonalDockDeps {
  platform: NodeJS.Platform
  now(): Date
  settings(): Pick<AppSettings, 'seasonalDecorations' | 'seasonalPacksOff'>
  setIcon(path: string): void
  iconDir: string
  setTimer(cb: () => void, ms: number): unknown
  clearTimer(handle: unknown): void
}
export function startSeasonalDock(deps: SeasonalDockDeps): { refresh(): void; stop(): void }
export function seasonalIconDir(input: { isPackaged: boolean; resourcesPath: string; mainDir: string }): string
```

## Decisions

Numbered decisions this follows: 207 (one app-wide setting file), 214 (motion gate: setting, Reduce motion, focus), 216 (nothing fetched), 219
(errors red, warnings yellow in every theme), 226 (contrast floor: decorations stay under text), 230 (first frame from the URL), 580
(backdrop strength 30 % / 25 %).

Asked of waldo on 2026-12-11 (P1-P27 = decisions 1868-1894):

- P1. Approach: a seasonal layer on top of every theme, not a separate theme.
- P2. The pack symbol replaces only the streaming dot; tool dots stay plain.
- P3. Packs: Christmas, New Year, Sinterklaas, Easter, Halloween, all in this slice.
- P4. A pack's backdrop replaces the theme's backdrop while the pack is active; the theme's comes back after.
- P5. The pack backdrop runs in the same places and strengths as the theme backdrops (decision 580).
- P6. Switching: a timer to the next local midnight plus a recheck on window focus.
- P7. Christmas runs 1 Dec - 6 Jan with hat and lights, snowfall, packed snow on the message box, snowflake symbol, greeting 24-26 Dec and a
  Dock icon.
- P8. Every pack gets a Dock icon (mockup row).
- P9. A Claunes mark appears in the sidebar strip only while a pack is active; in the iFacto theme the object sits on the iFacto logo.
- P10. The greeting has no name.
- P11. The greeting is a line above the Home heading; the heading stays.
- P12. Greeting days: every day of New Year, Sinterklaas, Easter and Halloween; Christmas 24-26 Dec.
- P13. The seasonal Dock icon is Mac only.
- P14. New Year uses champagne white, the accent and blue; no gold near warning yellow.
- P15. A switched-off short pack falls through to the next pack that matches (Christmas on 5-6 Dec with Sinterklaas off).
- P16. One main switch plus one switch per holiday.
- P17. The switches are a new "Seasonal decorations" card right after the Theme card.
- P18. The holidays are listed in calendar order: Easter, Halloween, Sinterklaas, Christmas, New Year.
- P19. Seasonal decorations are on by default and can be switched off (waldo: "enabled by default though").
- P20. Card wording as in B11.2; switched-off main box greys out the holiday boxes, which keep their state.
- P21. The shorter, more specific pack wins on overlap (Sinterklaas and New Year over Christmas).
- P22. Four parts: a engine + Christmas, b New Year, c Dock icons, d Sinterklaas + Easter + Halloween. waldo chose b and c in parallel; the
  queue runs a slice's parts in order (`sliceQueue.mjs:245`), so they run a, b, c, d.
- P23. Release 0.27.0 with 165a-165c if 165d is not landed by about 20 Dec; 165d then ships in the next version.
- P24. A test copy takes a fixed date from `CLAUNES_SEASON_DATE` (passed as `seasonDate` on the URL) so smokes can show any pack.
- P25. Guide: a "Seasonal decorations" section in `docs/user/themes.md` and one line in `docs/user/settings.md`.
- P26. Changelog: a short line naming the packs, growing per part so a release never names a pack it does not contain (see User guide and changelog).
- P27. Easter follows the Western (Gregorian) date.

## Tests (Red first)

165a:
- `tests/seasonalCalendar.test.ts`: `easterSunday(2024|2025|2026|2027|2028)` gives 31 Mar, 20 Apr, 5 Apr, 28 Mar, 16 Apr.
- `tests/seasonalCalendar.test.ts`: `activePack` with all five available and nothing off: 30 Nov null; 1 Dec christmas; 5 Dec sinterklaas; 6 Dec sinterklaas; 7 Dec christmas; 31 Dec newyear; 1 Jan newyear; 2 Jan christmas; 6 Jan christmas; 7 Jan null; 26 Mar 2027 easter; 29 Mar 2027 easter; 30 Mar 2027 null; 31 Oct halloween.
- `tests/seasonalCalendar.test.ts`: `activePack(6 Dec, { seasonalDecorations: true, seasonalPacksOff: ['sinterklaas'] }, all)` is christmas; with `seasonalDecorations: false` every date gives null; with `available = ['christmas']` 31 Dec gives christmas.
- `tests/seasonalCalendar.test.ts`: `isGreetingDay('christmas', 23 Dec)` false, 24/25/26 Dec true, 27 Dec false; `isGreetingDay('newyear', 31 Dec)` true.
- `tests/seasonalCalendar.test.ts`: `packDates('easter', 11 Dec 2026)` is `26 - 29 Mar 2027`; `packDates('christmas', any)` is `1 Dec - 6 Jan`; `packDates('easter', 1 Apr 2028)` is `14 - 17 Apr 2028`.
- `tests/seasonalCalendar.test.ts`: `nextLocalMidnight(2026-12-31 23:59:30)` is 2027-01-01 00:00:00.000 local.
- `tests/seasonalCalendar.test.ts`: `seasonDateFromSearch('?testCopy=1&seasonDate=2026-12-25')` is 25 Dec 2026; without `testCopy=1` null; `seasonDate=2026-13-01` null.
- `tests/seasonalSettings.test.ts`: `parseSettingsChanges({ seasonalDecorations: 'yes' })` throws `seasonalDecorations must be true or false`; `{ seasonalPacksOff: ['easter', 'easter'] }` and `['bogus']` throw `seasonalPacksOff must be a list of seasonal pack ids`; `['easter']` passes.
- `tests/seasonalSettings.test.ts`: `loadAppSettings` on a temp file without the keys gives `true` and `[]`; with `seasonalPacksOff: ['easter', 'bogus', 'easter']` gives `['easter']`; save then load round-trips both.
- `tests/seasonalRuntime.test.ts`: fake deps, before `getSettings` resolves `dataset.season` is `none`; after it resolves on 25 Dec it is `christmas` and `--season-symbol` is set.
- `tests/seasonalRuntime.test.ts`: fake timer: on 30 Dec 23:59:00 the runtime arms 61 000 ms; firing it with `now` = 31 Dec 00:00:01 switches `christmas` to `newyear` (both available) and re-arms (31 Dec is already New Year, so the Christmas to New Year switch happens at midnight of 30 to 31 Dec).
- `tests/seasonalRuntime.test.ts`: a `settings:changed` with `seasonalDecorations: false` sets `none` and removes `--season-symbol` and `--season-snow`; `fixedDate` set: no timer armed.
- `tests/seasonalUi.test.ts`: `renderToStaticMarkup(SeasonalCard)` with settings on and `available = ['christmas']` contains the three literal strings of B11.2 and `Christmas` with `1 Dec - 6 Jan`, and no `Easter`.
- `tests/seasonalUi.test.ts`: the card with `seasonalDecorations: false` renders the Christmas checkbox `disabled` and still `checked`.
- `tests/seasonalUi.test.ts`: `SeasonGreeting` on 25 Dec renders `Merry Christmas`; on 20 Dec renders nothing.
- `tests/seasonalChristmas.test.ts`: snow spec: `init(1000, 900, seeded)` gives 60 flakes; one `step` moves every flake down; a flake at y > height restarts at y < 0.
- `tests/seasonalChristmas.test.ts`: `christmas.symbolMask` and every pack's mask contain no `#`, `rgb`, `hsl`, `white` or `black` (masks carry no colour).
- `tests/themeCss.test.ts` (existing, unchanged) stays green with `seasonal.css` in the tree.

165b:
- `tests/seasonalNewYear.test.ts`: `SEASON_ART.newyear.edge` colours contain no `#e9c46a` and no `#e3b341`; sparkles `init(1000, 1000, seeded)` gives 24 stars and a `step` leaves their x and y unchanged.

165c:
- `tests/seasonalDock.test.ts`: platform `win32`: `startSeasonalDock` never calls `setIcon` and arms no timer.
- `tests/seasonalDock.test.ts`: darwin on 20 Nov: no `setIcon` call at all; `refresh()` after `now` becomes 1 Dec calls `setIcon('<dir>/christmas.png')` once; a second `refresh()` on the same day does not call it again.
- `tests/seasonalDock.test.ts`: after christmas, settings `seasonalDecorations: false` and `refresh()` calls `setIcon('<dir>/default.png')`.
- `tests/seasonalDock.test.ts`: `seasonalIconDir({ isPackaged: true, resourcesPath: '/R', mainDir: '/M' })` is `/R/seasonal`; unpackaged is `resolve('/M', '../../resources/seasonal')`.
- `tests/seasonalDock.test.ts`: every id in `DOCK_PACKS` plus `default` has a `resources/seasonal/<id>.png` in the repo, 1024 x 1024 (read the PNG header).

165d:
- 165d note: the streaming symbol of a pack with `symbolMotion: 'season-bob'` (Halloween) uses the 3 px keyframe `season-bob-symbol` in `seasonal.css` (the 10 px `season-bob` is for the spider on the edge); 165a already defines both.
- `tests/seasonalOtherPacks.test.ts`: `availablePacks()` is `['easter', 'halloween', 'sinterklaas', 'christmas', 'newyear']`; `SEASON_ART.halloween.backdrop` is null and its edge is `thread`; `DOCK_PACKS` holds all five.

Mutation (165a): in `activePack`, pick the longest window instead of the shortest. `tests/seasonalCalendar.test.ts` "5 Dec sinterklaas" and
"31 Dec newyear" must fail.

## Smoke

Per part, on a test copy (`scripts/smoke.sh` sets the scratch `CLAUNES_HOME`, `--user-data-dir` and `CLAUNES_TEST_COPY=1`), fake SDK, a
`Test-Season` profile:

1. `CLAUNES_HOME=$(mktemp -d) CLAUNES_SEASON_DATE=2026-12-25 scripts/smoke.sh`: screenshot. Expect the yellow test-copy banner, the mark with
   the Santa hat top right of the sidebar, lights on the sidebar edge under the rows, snow behind Home, `Merry Christmas` above the heading.
   Start a fake-SDK chat that streams: the streaming dot is a snowflake; the message box has the snow cap.
2. Same with `2026-12-20`: decorations, no greeting. With `2026-11-20`: nothing seasonal, the strip empty as before.
3. Settings > Seasonal decorations: untick `Show seasonal decorations`: everything disappears without a restart; tick it again: back.
4. Switch the theme to The Matrix with 2026-12-25: snow instead of rain. Switch the theme to iFacto: the hat sits on the iFacto logo, one logo.
5. Settings > Theme animations off: snow and lights stand still, the snowflake does not turn.
6. 165b: `2026-12-31`: party hat, champagne lights, sparkles, `Happy New Year`. 165c: `2026-12-25` on the Mac: the Dock icon of the test copy
   wears the hat; untick the main box: the normal icon is back. 165d: `2027-03-27`, `2027-10-31`, `2027-12-05`: egg, pumpkin with thread,
   mitre.

Stop only the test copy's own pid. Never the app at `CLAUNES_AGENTS_APP`.

Manual steps for waldo: after 165c, look at the Dock of a test copy built with `scripts/build-app-copy.sh --adhoc` and started with
`CLAUNES_SEASON_DATE=2026-12-25` (the probe can set the icon but not see it).

## Probe (165c, step 1)

`scripts/probe-dock-icon.mjs`, run as `npx electron scripts/probe-dock-icon.mjs --user-data-dir=$(mktemp -d)`: on macOS calls
`app.dock.setIcon` with `resources/seasonal/christmas.png` and then `default.png`, prints whether each call threw, and quits itself. The
result goes into `docs/SDK-FACTS.md` as one bullet with date, Electron 45.2.3 and the command. A throw stops 165c and goes to waldo.

## User guide and changelog

- `docs/user/themes.md` (165a): a new section `### Seasonal decorations` at the end of `## How to use it`, before `## Limits` (`tests/userGuide.test.ts` allows exactly the four `##` headings): what shows (mark with object, edge, backdrop
  replacing the theme's, snow on the message box, symbol while Claude writes, greeting on the holidays), the table of packs and dates of the
  packs that exist, that it is on by default and switched off in Settings > Seasonal decorations, that moving parts follow Theme animations,
  macOS Reduce motion and a window in the background. 165b and 165d add their rows to the `###` section's table; 165c adds one sentence on the Dock icon (Mac only).
- `docs/user/settings.md` (165a): after the Theme line: `- **Seasonal decorations**: holiday touches, on by default; switch them all off or
  one holiday at a time. See the page on themes.`
- `CHANGELOG.md` under `## Unreleased` (P26, amended by decision 1898): the final line, written by 165d, is `- New: seasonal decorations for Christmas, New Year, Sinterklaas, Easter and Halloween, from snow and a Santa hat to a pumpkin. On by default; turn them off in Settings > Seasonal decorations.` It is 192 characters because `tests/changelog.test.ts` allows 200. Until 165d lands, 165a-165c carry shorter lines naming only the packs in their release (so a release never names a pack it does not contain).

## Files

Owned per part: see the frontmatter. One-concern edits to other slices' files:

- `src/shared/contracts.ts`: the two `AppSettings` fields (add-only).
- `src/main/appSettings/store.ts`: default, load and save of the two keys. `validate.ts`: their two branches.
- `src/main/index.ts`: 165a puts `seasonDate` on the URL query for a test copy with `CLAUNES_SEASON_DATE`; 165c calls `startSeasonalDock`.
- `src/main/ipc/settings.ts` (165c): one `refreshSeasonalDock()` call in `update`.
- `src/renderer/src/main.tsx`: start the season runtime next to the motion gate.
- `src/renderer/src/shell/Layout.tsx`: `<SeasonMark />` in the strip, `<SeasonEdge />` after the sidebar backdrop.
- `src/renderer/src/shell/Home.tsx`: `<SeasonGreeting />` above each `<h1>`.
- `src/renderer/src/shell/SettingsScreen.tsx`: `<SeasonalCard />` after `<ThemeCard />`.
- `src/renderer/src/theme/ThemeBackdrop.tsx`: the pack backdrop instead of the recipe's (B7.1).
- `src/renderer/src/theme/motion.css`: `:not(.season-edge)` in the sidebar selector (B6.1).
- `electron-builder.yml` (165c): the `resources/seasonal` extra resource.

## Done when

Each part: its tests and the full `npm test`, `npm run typecheck`, `npm run build` green; its smoke steps done with screenshots in the
report; `STATUS.md` row `done`; README table row updated by the last part; `claunes-reviewer` returns LAND; landed on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
