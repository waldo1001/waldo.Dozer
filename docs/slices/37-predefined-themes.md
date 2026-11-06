---
slice: 37
title: Predefined themes
parts: 37a, 37b, 37c
depends: 33, 35
owns.37a: src/shared/themes.ts, src/renderer/src/theme/runtime.ts, src/renderer/src/theme/ThemeCard.tsx, src/renderer/src/theme/theme.css, tests/themeRegistry.test.ts, tests/themeContrast.test.ts, tests/themeCss.test.ts, tests/themeRuntime.test.ts, tests/themeCard.test.ts
edits.37a: src/shared/contracts.ts, src/main/appSettings/store.ts, src/main/appSettings/validate.ts, src/main/ipc/settings.ts, src/main/index.ts, src/renderer/src/main.tsx, src/renderer/src/shell/SettingsScreen.tsx, src/renderer/src/styles.css, src/renderer/src/chat/chat.css, src/renderer/src/chat/highlight.css, src/renderer/src/chat/pickers/pickers.css, src/renderer/src/overview/overview.css, src/renderer/src/handover/handover.css, src/renderer/src/panel/panel.css, src/renderer/src/panel/overview/Tasks.css, src/renderer/src/panel/overview/Connectors.css, src/renderer/src/panel/overview/Context.css, src/renderer/src/terminal/TerminalView.tsx, tests/appSettings.test.ts, tests/chatTranscriptEmphasis.test.ts, README.md, docs/slices/STATUS.md, docs/slices/README.md
owns.37b: src/renderer/src/theme/effects.css, tests/themeEffectsCss.test.ts
edits.37b: src/shared/themes.ts, src/renderer/src/theme/runtime.ts, tests/appSettings.test.ts, tests/themeRegistry.test.ts, tests/themeContrast.test.ts, tests/themeCard.test.ts, README.md, docs/slices/STATUS.md, docs/slices/README.md
owns.37c: src/renderer/src/theme/motion.ts, src/renderer/src/theme/matrixRain.ts, src/renderer/src/theme/ThemeBackdrop.tsx, src/renderer/src/theme/motion.css, tests/themeMotion.test.ts, tests/themeMatrixRain.test.ts, tests/themeBackdrop.test.ts
edits.37c: src/shared/contracts.ts, src/main/appSettings/store.ts, src/main/appSettings/validate.ts, src/renderer/src/theme/runtime.ts, src/renderer/src/theme/ThemeCard.tsx, src/renderer/src/shell/Layout.tsx, src/renderer/src/shell/Home.tsx, src/renderer/src/workspace/SpaceWorkspace.tsx, src/renderer/src/chat/MessageList.tsx, tests/appSettings.test.ts, tests/themeCard.test.ts, README.md, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 37: Predefined themes

**Released by waldo 2026-11-06 (decisions 205-237, P1-P33 in order; amended the same day: 250-252, P34-P36).** Before starting, re-run the "Verified against the code" list if the code moved.

`now`. Depends on: 33, 35 (both done). Decisions: 5, 43, 67, 86, 194 (refined by 237), 205-237 (P1-P33 below) and 250-252 (P34-P36, the right panel, amended after slice 17). Owns: see the frontmatter. No new IPC; the preload stays frozen.

## Goal

waldo picks one of 13 themes on the Settings screen and the whole app changes at once, with no restart: colours, fonts, the terminal, code highlighting and, for the three character themes, static and moving effects. The default is `System`, which follows macOS.

Out of scope: per-profile or per-pane themes, user-made themes or a theme editor, bundled or web fonts, a theme entry in Cmd+K or the macOS menu, theming the profile colours, the yellow test-copy banner.

**Visible on update:** today's warm look becomes the Claude theme. `System` shows neutral Light or Dark, so the app turns neutral grey and blue after the update until waldo picks Claude (P9).

## Verified against the code (2026-11-06, c327fa9; re-check if the code moved)

| Fact | Where | Consequence |
|---|---|---|
| Colours are CSS variables on `:root`, with a dark set under `prefers-color-scheme` | `src/renderer/src/styles.css:1-28` | Replaced by variables the runtime sets |
| `color-scheme: light dark` | `styles.css:2` | Removed; each palette sets its own |
| The right panel (slice 17, read at e98ebb4) has fixed colours: `#b3261e`, a `.fp-code` highlight set with a dark media block, connector dots, fixed mono fonts | `panel/panel.css:104,130,182,191,229-276`; `panel/overview/Tasks.css:70`; `Connectors.css:53-62`; `Context.css:24,35,38`; `overview/overview.css:90` | Mapped in B5 and B6 (P34-P36). The panel background is `var(--bg)` (`panel.css:8`), so B4's pairs on `bg` cover it |
| `panel/overview/contextColors.ts` holds fixed hex values | TypeScript, outside `tests/themeCss.test.ts` | Stays: data colours, not theme colours (P35) |
| Highlighting has a light set and a `prefers-color-scheme: dark` set | `src/renderer/src/chat/highlight.css:3-83`, `:85-167` | Rewritten on variables, one set |
| Chat accent is fixed | `src/renderer/src/chat/chat.css:8` | Becomes `var(--accent)` |
| Slice 35's tints are fixed hues over `--c-bg` | `chat.css:13-14` (decision 194) | Hues become per-palette tokens |
| Fixed white or status colours in rules | `styles.css:437,445`; `chat.css:533,553,605`; `overview/overview.css:19-20,126-127,204,235,238-240`; `handover/handover.css:6,18` | Mapped in B5 |
| Fixed fallbacks in `var()` | `chat.css:3-7`; `chat/pickers/pickers.css:4,6,19,20,27,28`; `overview.css:6,350` | Removed |
| Allowed fixed colours: test banner, profile icon, shadows, scrims, hover darkening | `styles.css:101-102,251,440,560,573`; `spaces/spaces.css:94`; `workspace/workspace.css:116`; `overview.css:249,261` | Stay, on the test's allowlist |
| Fonts are fixed in rules | `styles.css:41,56,589,611`; `chat.css:12` | Become variables |
| Assistant text has its own class | `chat.css:89` `.chat .assistant` | Claude's serif goes here |
| The terminal reads colours once, at mount, with fixed selection colour | `src/renderer/src/terminal/TerminalView.tsx:47-59` | Reads the palette and updates live |
| xterm's `options` and its `theme` and `fontFamily` are settable | `node_modules/@xterm/xterm/typings/xterm.d.ts:123,285,899` | `term.options.theme = ...` |
| App settings exist: file, validation, `settings.get`, `settings.update`, `settings:changed` | `src/main/appSettings/store.ts:7-36`, `validate.ts`, `src/main/ipc/settings.ts:8-16`, `contracts.ts:407` | No new IPC. `saveAppSettings` and `loadAppSettings` name each key, so each new key is added there |
| A stored key the version does not know is kept | `store.ts:31` | Downgrades keep the theme |
| Main sets no window background and passes `testCopy` on the renderer URL | `src/main/index.ts:34-47,62-66`; `src/shared/testCopy.ts` | The theme travels the same way |
| Electron has `backgroundColor`, `setBackgroundColor`, `nativeTheme.shouldUseDarkColors` and `nativeTheme` `updated` | `node_modules/electron/electron.d.ts:3684,10734,10767` | Used for the first frame (P26) |
| CSP allows same-origin assets and inline styles, no web fonts | `src/renderer/index.html:5` | Canvas and `setProperty` work; macOS fonts only |
| A hidden window runs no `requestAnimationFrame` | `docs/SDK-FACTS.md`, PT-6 | Test copies cannot measure the animation: M1 is waldo's |
| Georgia, Menlo and Andale Mono are installed; one Hiragino W3 font in `/System/Library/Fonts` | `ls /System/Library/Fonts`, `.../Supplemental` | Fonts in B6; 37c step 1 proves the katakana draw |
| The three empty places | `shell/Home.tsx:46-49` (`.home`); `workspace/SpaceWorkspace.tsx:168` (`.ov-empty`, `No live session in`); `chat/MessageList.tsx:94` (`.chat-empty`, inside `.chat-scroll`) | Backdrop mounts there |
| The sidebar is the `.sidebar` aside | `shell/Layout.tsx:55`; `styles.css:91` | Backdrop mounts there |
| A sidebar menu extends outside the sidebar | `spaces/spaces.css:94` | The clip goes on the backdrop, never on `.sidebar` |
| Tests run in Node; views test through `renderToStaticMarkup` | `vitest.config.mts:12`; `tests/usageSectionView.test.ts:3-4` | Pure functions and CSS text tests |
| `window.claunes` is the API in the page | `src/renderer/src/lib/api.ts:14` | Used in smoke |
| Every palette below passes | scratch script: all 14 palettes, all pairs of B4, plus the pairs of B5 | The coder's contrast test passes on these values. `#c96442` on `#faf9f5` is 3.70:1, `#ad4b29` is 5.22:1 |

## Behaviour

### The list (P1, P2, P25; `src/shared/themes.ts`)

B1. `THEMES`, in this order, with these exact names and ids. "Follows macOS" means two palettes behind one entry.

| Id | Name | Palette | Part |
|---|---|---|---|
| `system` | System | `light` or `dark`, follows macOS | a |
| `light` | Light | `light` | a |
| `dark` | Dark | `dark` | a |
| `claude` | Claude | `claudeLight` or `claudeDark`, follows macOS | a |
| `high-contrast` | High contrast | `highContrastLight` or `highContrastDark`, follows macOS | b |
| `night-shift` | Night shift | `nightShift` | b |
| `solarized-light` | Solarized Light | `solarizedLight` | b |
| `solarized-dark` | Solarized Dark | `solarizedDark` | b |
| `nord` | Nord | `nord` | b |
| `dracula` | Dracula | `dracula` | b |
| `matrix` | The Matrix | `matrix` | b |
| `terminal-80s` | Terminal from the 80's | `eighties` | b |
| `terminal-tomorrow` | Terminal from tomorrow | `tomorrow` | b |

B2. `resolvePalette(id, dark)` returns the palette. An unknown id resolves as `system`.

### Setting (P3; `store.ts`, `validate.ts`)

B3. `AppSettings.theme: ThemeId`, default `'system'`. A missing or unknown stored value reads as `'system'`, never throws. `parseSettingsChanges` throws `Unknown theme: <value>` for an unknown or non-string value. `saveAppSettings` writes the key. 37b's ids are valid only from 37b on; a stored 37b id read by 37a reads as `system`, and the file keeps nothing else different.

### Palettes (P5, P6, P7, P21, P22, P32)

B4. Every value is in the tables at the end of this spec; copy them exactly. Contrast floor: 4.5:1, and 7:1 for both high-contrast palettes. `tests/themeContrast.test.ts` computes WCAG contrast (sRGB, and `color-mix` as a straight mix of the sRGB channels) for:
- `text` on `bg`, `sidebarBg`, `surface`, the bubble (`accent` 18 % over `bg`), the tints (`toolSkill` and `toolMcp` 16 % over `bg`), the warning background (`warn` 12 % over `bg`).
- `muted` on `bg`, `sidebarBg`, `surface` and both tints.
- `ok`, `failed`, `warn`, `accent` on `bg`, `sidebarBg`, `surface`; `warn` on the warning background.
- `bg` as text on `accent`, `failed` and `warn`.
- `text` on `ok` 18 %, `failed` 18 % and `warn` 16 % over `bg`; `muted` on `warn` 16 % over `bg`.
- Each code token on `bg`.

Terminal ANSI colours are not contrast-tested: ANSI black on a dark background is meant that way.

B5. CSS (`var()` fallbacks with colours are removed everywhere). `tests/themeCss.test.ts` reads every `.css` under `src/renderer/src`, skips comments, and fails on any `#hex`, `rgb(`, `rgba(` or `hsl(` except, by selector or value: the two colours of `.test-copy-banner`, `color: #fff` in `.profile-icon` (P23), `#000` and `rgba(0, 0, 0,` in shadows, scrims and the hover mix.

| Where | Today | Becomes |
|---|---|---|
| `styles.css:1-28` | `:root` colours and media block | `:root` keeps only `--line`, `--hover`, `--selected`, `--warn-bg`, which are mixes |
| `chat.css:3-8` | fallbacks; `#c96442` | `var(--text)`, `var(--bg)`, `var(--muted)`, `var(--ok)`, `var(--failed)`, `var(--accent)` |
| `chat.css:13-14` | `#8b6fd6`, `#2f9c95` | `var(--tool-skill)`, `var(--tool-mcp)`; the 16 % mix stays |
| `styles.css:437,445`; `chat.css:537,628`; `overview.css:127,235,240` | `#fff` | `var(--bg)` |
| `chat.css:576` | `#9a6a12` | `var(--warn)` |
| `overview.css:19-20` | `#e0a31a`, `#2b2a27` | `var(--warn)`, `var(--bg)` |
| `overview.css:126,238,239` | `#b3402a` | `var(--failed)` |
| `overview.css:204` | `#b3402a` in a mix | `var(--failed)` in the mix |
| `handover.css:6,18` | `#c98a1a` in a mix | `var(--warn)` in the mix |
| `highlight.css` | two sets | one set, no media block: keyword rule `var(--code-keyword)`, title `--code-title`, attr-literal rule and `.hljs-section` `--code-literal`, string `--code-string`, built-in and `.hljs-bullet` `--code-builtin`, comment `--code-comment`, name `--code-name`; subst, emphasis, strong `var(--text)`; addition: `color: var(--text)`, background `ok` 18 % over `--bg`; deletion the same with `failed` |
| `panel.css:104,182`; `panel/overview/Tasks.css:70`; `panel/overview/Context.css:24,35,38` | `#b3261e` | `var(--failed)` |
| `panel.css:229-276` | `.fp-code .hljs-*`, a light set and a media block | one set, no media block: comment, quote `var(--code-comment)`; keyword, doctag, type, selector-tag `var(--code-keyword)`; string, regexp, attr, attribute `var(--code-string)`; number, literal `var(--code-literal)`; built_in `var(--code-builtin)`, split out of today's shared rule; title, section, name `var(--code-title)` |
| `panel/overview/Connectors.css:53-62` | status dots | `.connected` `var(--ok)`, `.failed` `var(--failed)`, `.needs-auth` `var(--warn)`, `.pending` `var(--accent)` |

Status colours stay red and yellow in every theme (P15): Matrix and 80s keep `#ff5c5c` for `failed`, and yellow for `warn`.

### Fonts (P12, P18, P19)

B6. `styles.css:41` uses `var(--font-ui)`; `styles.css:56,589,611`, `chat.css:12` and `panel/panel.css:130,191` use `var(--font-mono)`; `overview/overview.css:90` becomes `font: 11px var(--font-mono)`; `.chat .assistant` gets `font-family: var(--font-assistant)`. Code inside a reply stays mono (`chat.css:45,151`).

| Palettes | `fontUi` | `fontMono` | `fontAssistant` |
|---|---|---|---|
| All not named below | `-apple-system, BlinkMacSystemFont, sans-serif` | `ui-monospace, SFMono-Regular, Menlo, monospace` | `inherit` |
| `claudeLight`, `claudeDark` | as above | as above | `Georgia, "Times New Roman", serif` |
| `matrix` | `Menlo, monospace` | same | `inherit` |
| `eighties` | `"Andale Mono", Menlo, monospace` | same | `inherit` |
| `tomorrow` | `ui-monospace, SFMono-Regular, Menlo, monospace` | same | `inherit` |

### Applying (P3, P16, P26; `src/renderer/src/theme/runtime.ts`)

B7. `paletteVars(palette)` (`src/shared/themes.ts`) returns the map `--bg`, `--sidebar-bg`, `--surface`, `--text`, `--muted`, `--ok`, `--failed`, `--warn`, `--accent`, `--tool-skill`, `--tool-mcp`, `--code-*`, `--font-ui`, `--font-mono`, `--font-assistant`.

B8. `startThemeRuntime()` is called in `main.tsx` before `createRoot`. It reads `theme` from the URL, applies it, then calls `api.settings.get()`, listens to `settings:changed` and to `matchMedia('(prefers-color-scheme: dark)')` `change`. Apply sets each variable with `style.setProperty` on `documentElement`, `style.colorScheme = palette.scheme`, `data-theme=<theme id>`. `currentPalette()` and `onThemeChange(cb)` (returns unsubscribe) serve the terminal and the card. A setting that does not change the palette fires nothing.

B9. First frame (`src/main/index.ts`): `createWindow` passes `backgroundColor: windowBackground(appSettings().theme, nativeTheme.shouldUseDarkColors)` and adds `theme=<id>` to the renderer URL beside `testCopy`, for `loadURL` and `loadFile` alike. `ipc/settings.ts` `update` and `nativeTheme` `updated` call `setBackgroundColor` on all windows with the new value. `styles.css` sets no colour before the runtime has run, so the window background shows until then.

B10. Terminal (`TerminalView.tsx`): `terminalTheme(palette)` (`src/shared/themes.ts`) gives `background: bg`, `foreground: text`, `cursor: accent`, `selectionBackground: accent + '59'`, and the 16 ANSI colours under xterm's names. The mount uses it and `fontFamily: palette.fontMono`; `onThemeChange` sets `term.options.theme` and `term.options.fontFamily` and refits, and unsubscribes in the cleanup. `cssVar` is removed.

### The Settings card (P14, P30; `theme/ThemeCard.tsx`, `theme/theme.css`)

B11. First card on `SettingsScreen`, before Diagnostics. Heading `Theme`; description `Applies to the whole app, at once.` A grid, `repeat(auto-fill, minmax(150px, 1fr))`, one tile per `THEMES` entry in order.

B12. A tile is a `button.theme-tile` with `aria-pressed`, disabled until main has answered. It is static: a sidebar strip in `sidebarBg`, the rest `bg`, the name in that palette's `text` and `fontUi`, and an accent dot, all through inline CSS variables. Follow-macOS entries draw the palette in force now. `System` has a second line `Follows macOS` in `muted`. The selected tile has a 2 px outline in the current `accent` and `✓` after the name. No effects, glow or canvas inside a tile.

B13. A click calls `api.settings.update({ theme })` and applies from the answer. Failure shows `Could not save the theme: <message>` under the grid, and the theme stays as it was. It follows `settings:changed`.

### Static effects (P4, P13, P27; `theme/effects.css`, 37b)

B14. All by `html[data-theme=...]`. No glow on anything inside `.chat`.
- `matrix` and `terminal-80s`: `text-shadow: 0 0 6px color-mix(in srgb, var(--accent) 60%, transparent)` on `.screen h1`, `.home h1`, `.card h3`, `.sidebar`, `.button.primary`.
- `terminal-tomorrow`: the same at `0 0 8px` with 45 %, plus "glass" on `.card`: background `color-mix(in srgb, var(--surface) 70%, transparent)` and border `color-mix(in srgb, var(--accent) 25%, transparent)`. No `backdrop-filter`.
- `terminal-80s` scanlines: `body::after`, `position: fixed; inset: 0; pointer-events: none; z-index: 9000`, `repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.1) 0 1px, transparent 1px 3px)`. They cover the whole window, chat included.

### Motion (P4, P8, P10, P11, P13, P17, P24, P29, P31; 37c)

B15. `AppSettings.themeAnimations: boolean`, default `true`; `themeAnimations must be true or false`. `ThemeCard` gets `<label><input type="checkbox"> Theme animations</label>` under the grid, with the description `Moving effects of The Matrix, Terminal from the 80's and Terminal from tomorrow. They also stop when macOS Reduce motion is on or the window is not focused.`

B16. `motionAllowed({ enabled, reducedMotion, focused, visible })` (`theme/motion.ts`): true only when `enabled` and `focused` and `visible` and not `reducedMotion`. `startMotionGate()` watches the setting, `matchMedia('(prefers-reduced-motion: reduce)')`, window `focus` and `blur` and `visibilitychange`, and sets `data-motion="on"` or `"off"` on `documentElement`.

B17. `ThemeBackdrop` renders `null` except on `matrix` (rain canvas) and `terminal-tomorrow` (grid). Root: `div.theme-backdrop` with `aria-hidden`, `position: absolute; inset: 0; overflow: hidden; pointer-events: none`. It mounts as the first child of:
- `.sidebar` (`Layout.tsx`), prop `place="sidebar"`, with `.sidebar { position: relative }` and `.sidebar > :not(.theme-backdrop) { position: relative; z-index: 1 }`. Never `overflow: hidden` on `.sidebar`: its menus reach outside it.
- `.home` (`Home.tsx`, all three stages), `place="empty"`, `.home { position: relative }`.
- The no-session body in `SpaceWorkspace.tsx`: a wrapper `div.theme-backdrop-host` around `.ov-empty`, `position: relative; height: 100%`, `place="empty"`.
- `.chat-scroll` in `MessageList.tsx` only while `view.items.length === 0`, `place="empty"`, `.chat-scroll { position: relative }`. It unmounts with the first item.

Never under chat text, and not on Settings, Archive, profile or account screens.

B18. Rain (`theme/matrixRain.ts`): one canvas per backdrop, at `devicePixelRatio`, resized through `ResizeObserver`. 15 frames a second: `requestAnimationFrame`, and a frame draws only when 66 ms have passed. Pure `stepRain(columns, rows, random)` moves each column one row and restarts it past the bottom with chance 0.025. Columns are 14 px wide. Each frame fills the canvas with the palette's `bg` at alpha 0.12, then draws one glyph per column in `accent`, font `14px "Hiragino Sans", Menlo, monospace`. Glyphs: U+FF66 to U+FF9D plus `0-9`. CSS opacity: `place="sidebar"` 0.18, `place="empty"` 0.35. Motion off: no frames are scheduled. A backdrop that mounts with motion off draws 40 steps once and stays still; one running keeps its last frame. The canvas is torn down on unmount or theme change.

B19. Grid (`theme/motion.css`): `.theme-grid` is `inset: -48px 0 0`, lines `color-mix(in srgb, var(--accent) 8%, transparent)` every 48 px by two `linear-gradient`s. `@keyframes` move it with `transform: translateY(48px)`, 40 s, linear, infinite, running only under `html[data-motion='on']`. Opacity 1; the lines are already faint.

B20. 80s sweep (`theme/motion.css`): `html[data-theme='terminal-80s'][data-motion='on'] body::before`, `position: fixed; left: 0; right: 0; top: 0; height: 120px; pointer-events: none; z-index: 9001`, `linear-gradient(transparent, color-mix(in srgb, var(--accent) 5%, transparent), transparent)`; it animates `transform` from `translateY(-120px)` to `translateY(100vh)`, 14 s, linear, infinite. No flicker anywhere.

## Interfaces

```ts
// src/shared/themes.ts (pure; imported by main and renderer)
export type ThemeId = 'system' | 'light' | 'dark' | 'claude' /* 37b adds the rest of B1 */
export interface Palette {
  scheme: 'light' | 'dark'
  bg: string; sidebarBg: string; surface: string; text: string; muted: string
  ok: string; failed: string; warn: string; accent: string; toolSkill: string; toolMcp: string
  code: { keyword: string; title: string; literal: string; string: string; builtin: string; comment: string; name: string }
  ansi: readonly string[] // 16
  fontUi: string; fontMono: string; fontAssistant: string
}
export const THEMES: readonly { id: ThemeId; name: string }[]
export const DEFAULT_THEME: ThemeId // 'system'
export function isThemeId(value: unknown): value is ThemeId
export function resolvePalette(id: string, dark: boolean): Palette
export function paletteVars(palette: Palette): Record<string, string>
export function terminalTheme(palette: Palette): Record<string, string>
export function windowBackground(id: string, dark: boolean): string

// src/shared/contracts.ts, add-only: import ThemeId from './themes'
export interface AppSettings {
  usageMeter: boolean
  theme: ThemeId            // 37a
  themeAnimations: boolean  // 37c
}

// src/renderer/src/theme/runtime.ts
export function startThemeRuntime(): void
export function currentPalette(): Palette
export function onThemeChange(cb: (palette: Palette) => void): () => void

// src/renderer/src/theme/ThemeBackdrop.tsx (37c)
export function ThemeBackdrop(props: { place: 'sidebar' | 'empty' }): React.JSX.Element | null

// src/renderer/src/theme/matrixRain.ts (37c)
export function stepRain(columns: number[], rows: number, random: () => number): number[]
export const RAIN_GLYPHS: string
```

## Decisions

Follows decisions 43, 67, 86 and the safety rules. Refines 194: the Skill and MCP tint hues move from `chat.css` to the palettes (still no Settings control per colour).

| P | Choice | waldo's answer |
|---|---|---|
| P1 | Themes beyond his six | High contrast, Night shift, Solarized Light and Dark, Nord, Dracula |
| P2 | `System` | Stays, and is the default |
| P3 | Scope | Whole app, one setting |
| P4 | Depth | Colours, fonts, static effects and animated effects |
| P5 | 80s colour | Amber on black |
| P6 | Light, Dark and Claude | Light and Dark neutral with a blue accent; Claude takes the warm palette and a serif |
| P7 | Claude | Follows macOS, one entry |
| P8 | Matrix rain | Sidebar and empty areas, never under chat text |
| P9 | What `System` shows | Neutral Light or Dark; the look changes on update |
| P10 | Turning motion off | Checkbox, on by default, plus macOS Reduce motion and an unfocused window |
| P11 | 80s motion | Slow scanline sweep, no flicker |
| P12 | Fonts | macOS fonts only |
| P13 | Terminal from tomorrow | Cyan glass on navy with a drifting grid |
| P14 | Picker | Settings card only |
| P15 | Status colours | Red and yellow in every theme |
| P16 | Terminal and code | Full colour set per palette, live |
| P17 | Empty areas | Home, a space without a live session, a chat before its first message |
| P18 | Monospace interface | The Matrix, 80s, Tomorrow |
| P19 | Serif reach | Claude's replies only |
| P20 | Order | After 33 and 35 |
| P21 | High contrast | Follows macOS, one entry |
| P22 | Contrast | Tested: 4.5:1, 7:1 for High contrast; published palettes adjusted where they fall short |
| P23 | Profile colours | Unchanged in every theme |
| P24 | Rain strength | 15 fps, 18 % in the sidebar, 35 % on empty screens |
| P25 | List | Everyday first, characters last, his names |
| P26 | Startup flash | Fully prevented, including a small main edit |
| P27 | Effects and chat text | No glow on chat text; faint 80s scanlines over the whole window |
| P28 | Parts | Three |
| P29 | CPU check | waldo measures: at most 5 % of one core over 60 s, not blocking |
| P30 | Tile | Static mini preview |
| P31 | Rain glyphs | Half-width katakana and digits |
| P32 | Claude light accent | `#ad4b29`, not `#c96442` |
| P33 | The details this spec fixes without a separate question (card first on Settings, all wording, palette hex values, `bg` as the text on filled buttons, sweep and grid timing, scanline strength, 40-step still rain) | Accepted as written |
| P34 | The right panel of slice 17, found after release: theme it in 37a, allowlist it, or a separate slice? | Theme it in 37a: its four CSS files join `edits.37a`, mapped in B5 and B6, no allowlist (P3 says the whole app) |
| P35 | Panel colour mapping | As in B5 and B6: `.fp-code` on the `--code-*` tokens, one set; `panel/overview/contextColors.ts` stays fixed as data colours |
| P36 | The `pending` connector dot, `#6d9eeb` today; no blue token exists: `--accent` or `--muted`? | `var(--accent)`: it stays visibly distinct and follows the theme |

## Tests (Red first)

**37a**
- `tests/themeRegistry.test.ts`: import `THEMES`; ids and names equal B1's rows of this part, in order.
- `tests/themeRegistry.test.ts`: `resolvePalette('system', false)` and `('system', true)` deep-equal `light` and `dark`; `('claude', true)` is `claudeDark`; `('nope', true)` is `dark`.
- `tests/themeRegistry.test.ts`: every palette has 16 hex ANSI values, and `paletteVars` has every key of B7.
- `tests/themeRegistry.test.ts`: `terminalTheme(claudeDark).selectionBackground` is `#e08a6859`; `.brightWhite` is the 16th ANSI value.
- `tests/themeRegistry.test.ts`: `windowBackground('light', true)` is `#f7f8fa`; `windowBackground('system', true)` is `#1e2024`.
- `tests/themeContrast.test.ts`: for each palette and each pair of B4, contrast is at least its floor; the message names palette, pair and value.
- `tests/themeCss.test.ts`: walk `src/renderer/src/**/*.css`; no colour outside the allowlist of B5.
- `tests/themeCss.test.ts`: no `.css` under `src/renderer/src` contains `prefers-color-scheme`.
- `tests/themeCss.test.ts`: read `panel/panel.css` and `panel/overview/Connectors.css`: the `.fp-code .hljs-built_in` rule holds `var(--code-builtin)`, `.fp-code .hljs-number` holds `var(--code-literal)`, and `.cn-dot.pending` holds `var(--accent)`.
- `tests/appSettings.test.ts` (edit): temp file, missing or `{"theme":"nope"}` gives `theme: 'system'`; `{"theme":"dark"}` gives `dark`.
- `tests/appSettings.test.ts`: `saveAppSettings` keeps an unknown key and writes `theme`.
- `tests/appSettings.test.ts`: `parseSettingsChanges({ theme: 'nope' })` throws `Unknown theme: nope`.
- `tests/themeRuntime.test.ts`: fake `documentElement` and `matchMedia`; apply `claude` with dark on: `--bg` is `#262522`, `colorScheme` `dark`, `data-theme` `claude`.
- `tests/themeRuntime.test.ts`: with `system`, firing `change` to light sets `--bg` to `#f7f8fa` and calls `onThemeChange` once; with `dark`, the same event calls nothing.
- `tests/themeCard.test.ts`: `renderToStaticMarkup` of the card's view with `theme: 'dark'`: tiles in `THEMES` order, one `aria-pressed="true"`, the text `Follows macOS` once.

**Mutation (37a):** in `resolvePalette`, ignore `dark` for `claude`; `tests/themeRegistry.test.ts` must fail on `('claude', true)`.

**37b**
- `tests/themeRegistry.test.ts`: all 13 ids and names in B1's order; `('high-contrast', true)` is `highContrastDark`.
- `tests/themeContrast.test.ts`: the same pairs now over all 14 palettes, floor 7 for both high-contrast ones.
- `tests/themeRegistry.test.ts`: `resolvePalette('matrix', false).fontUi` starts with `Menlo`; `resolvePalette('terminal-80s', false).fontUi` starts with `"Andale Mono"`; `resolvePalette('claude', false).fontAssistant` starts with `Georgia`.
- `tests/themeRegistry.test.ts`: `failed` of `matrix` and `eighties` has red as its largest channel.
- `tests/themeEffectsCss.test.ts`: read `effects.css`; no selector with `text-shadow` contains `.chat`, and it holds no `animation` or `@keyframes`.
- `tests/themeCard.test.ts`: 13 tiles, and the tile of `matrix` carries its `fontUi` and `bg`.

**Mutation (37b):** change `highContrastDark.muted` to `#808080`; `tests/themeContrast.test.ts` must fail naming that palette and `muted`.

**37c**
- `tests/themeMotion.test.ts`: `motionAllowed` over all 16 inputs is true only for enabled, focused, visible, not reduced.
- `tests/themeMatrixRain.test.ts`: `stepRain([0, 9], 10, () => 0.5)` gives `[1, 10]`; `stepRain([10], 10, () => 0.01)` gives `[0]`; `stepRain([10], 10, () => 0.5)` gives `[11]`.
- `tests/themeMatrixRain.test.ts`: every character of `RAIN_GLYPHS` is in U+FF66..U+FF9D or `0-9`, and all ten digits are present.
- `tests/themeBackdrop.test.ts`: `renderToStaticMarkup` with the runtime on `matrix` holds `canvas` and `aria-hidden`; on `terminal-tomorrow` holds `theme-grid`; on `dark` is empty.
- `tests/themeBackdrop.test.ts`: read `motion.css`: every rule with `animation` is under `[data-motion='on']`.
- `tests/themeBackdrop.test.ts`: read `MessageList.tsx`: `ThemeBackdrop` is mounted inside the `view.items.length === 0` condition.
- `tests/appSettings.test.ts`: missing gives `themeAnimations: true`; `parseSettingsChanges({ themeAnimations: 'x' })` throws `themeAnimations must be true or false`.

**Mutation (37c):** remove `reducedMotion` from `motionAllowed`; `tests/themeMotion.test.ts` must fail.

## Smoke

Always a test copy, scratch home, fake SDK where a session is needed. Never the running app.

```
H=/tmp/claunes-37-smoke; mkdir -p "$H"     # Each Bash call is a new shell: export does not carry over.
scripts/build-app-copy.sh --adhoc     # prints the bundle path
CLAUNES_HOME="$H" SMOKE_APP="<printed bundle path>" SMOKE_KEEP=1 scripts/smoke.sh 9341
E() { node scripts/eval-window.mjs 9341 "$1"; }
V='getComputedStyle(document.documentElement)'
```

**37a**
1. `E "$V.getPropertyValue('--bg').trim()"`: `#f7f8fa` or `#1e2024`, according to macOS. `E "document.documentElement.dataset.theme"`: `system`.
2. `E "window.claunes.settings.update({theme:'claude'}).then(()=>$V.getPropertyValue('--accent').trim())"`: `#ad4b29` or `#e08a68`. `<scratch>/app-settings.json` holds `"theme": "claude"`.
3. `E "getComputedStyle(document.querySelector('.test-copy-banner')).backgroundColor"`: `rgb(255, 212, 0)`.
4. Restart: `CLAUNES_HOME="$H" SMOKE_RESTART=<pid> SMOKE_APP="<bundle>" SMOKE_KEEP=1 scripts/smoke.sh 9341`, then `E "location.search"` holds `theme=claude`.
5. `E "window.claunes.settings.update({theme:'nope'}).catch(e=>e.message)"` contains `Unknown theme: nope`.

**37b**
6. `update({theme:'matrix'})`: `E "getComputedStyle(document.body).fontFamily"` starts with `Menlo`. Open the chat fixture (Settings, `Open`): `.chat .assistant` has `text-shadow` `none`.
7. `update({theme:'terminal-80s'})`: `E "getComputedStyle(document.body,'::after').backgroundImage"` holds `repeating-linear-gradient`.
8. `update({theme:'claude'})` on the fixture: `.chat .assistant` has a font family starting with `Georgia`, and `.chat .user-message` does not.

**37c** (the window is hidden, so nothing draws: these check the wiring)
9. 37c step 1: `update({theme:'matrix'})`, then `E "document.fonts.check('14px \"Hiragino Sans\"', 'ｦ')"` is `true`. If false, stop and report: P31 does not hold as written.
10. `E "document.documentElement.dataset.motion"` is `off` in the hidden window. `E "document.querySelectorAll('.sidebar .theme-backdrop canvas').length"` is 1, `.home canvas` is 1.
11. Open the chat fixture: no `.chat-scroll canvas`. With `update({theme:'dark'})`: `E "document.querySelectorAll('.theme-backdrop').length"` is 0.
12. `update({theme:'matrix'})`, open a space's `…` menu in the sidebar: its bounding box is not clipped by `.sidebar` (right edge may exceed the sidebar and `elementFromPoint` there returns the menu).

Stop only this script's pid. Set `CLAUNES_HOME` on the launch command itself: export does not carry over between Bash calls, and a direct launch without a safe home is refused. Restart with `SMOKE_RESTART=<pid>`.

**Manual steps for waldo** (after each landing, not blocking)
- M1 (P29, after 37c): on a visible test copy (`open -n --env CLAUNES_HOME=<scratch> --env CLAUNES_TEST_COPY=1 "<bundle>" --args --user-data-dir=<scratch>/electron-user-data`: a plain `open` passes no environment and is not a test copy; yellow banner showing): The Matrix, Home screen, focused. In Activity Monitor, the Claunes Agents Helper (Renderer) averages at most 5 % of one core over 60 s. Over budget comes back as a fix.
- M2 (after 37c): rain moves, stops when the window loses focus and with macOS Reduce motion, and the checkbox stops rain, grid and sweep.
- M3 (after 37a): flip macOS light and dark with `System` selected: the app, an open terminal and the native window background follow. No light flash when opening with a dark theme.
- M4 (after 37b): look at each theme once and say which palette to change. A hex change is one edit, and the contrast test guards it.

## Files

Owned and edited files are in the frontmatter. Shared-file edits, one concern each:
- `src/shared/contracts.ts`: add `theme` (37a) and `themeAnimations` (37c) to `AppSettings`.
- `src/renderer/src/main.tsx`: one import of `startThemeRuntime`, one call, one import of `theme/theme.css`. 37b imports `effects.css`, and 37c `motion.css`, in `runtime.ts`.
- `src/main/index.ts`: `backgroundColor` and the query in `createWindow`; one `nativeTheme.on('updated', ...)`.
- `src/main/ipc/settings.ts`: `setBackgroundColor` on every window in `update`.
- `README.md`, `docs/slices/STATUS.md`, `docs/slices/README.md`: this slice's text and rows only.

Parts run in the order a, b, c.

## Done when

Per part: `npm test`, `npm run typecheck`, `npm run build` pass; the part's smoke steps pass; the mutation fails its named test; the README says what a user can now do; the `STATUS.md` row is done; `claunes-reviewer` returns `LAND`; landed on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.

## Palette tables

Copy exactly. Computed against B4 by a scratch script on 2026-11-06: all pass. Solarized, Nord and Dracula use their published colours except where the contrast floor needed a change (P22).

### Core tokens, in this order: bg, sidebarBg, surface, text, muted, ok, failed, warn, accent, toolSkill, toolMcp

| Palette | Values |
|---|---|
| `light` | `#f7f8fa` `#eceef2` `#ffffff` `#1f2328` `#59636e` `#177333` `#c62828` `#8a5a00` `#1a62d6` `#8b6fd6` `#2f9c95` |
| `dark` | `#1e2024` `#17191c` `#272a2f` `#e6e8eb` `#a0a6ae` `#5fc77f` `#f0837a` `#e3b341` `#6ea8fe` `#8b6fd6` `#2f9c95` |
| `claudeLight` | `#faf9f5` `#f0eee6` `#ffffff` `#2b2a27` `#625f57` `#2a7247` `#b3402a` `#96540f` `#ad4b29` `#8b6fd6` `#2f9c95` |
| `claudeDark` | `#262522` `#1f1e1c` `#2f2e2a` `#ecebe6` `#a9a69e` `#6fc08f` `#ee8a75` `#e0a15c` `#e08a68` `#a68be0` `#4fbdb5` |
| `highContrastLight` | `#ffffff` `#f2f2f2` `#ffffff` `#000000` `#333333` `#00560f` `#8f0000` `#5c3a00` `#0038a8` `#5a2ca0` `#00615c` |
| `highContrastDark` | `#000000` `#0a0a0a` `#141414` `#ffffff` `#d0d0d0` `#5cff87` `#ff9c9c` `#ffd24d` `#7fb8ff` `#c9a8ff` `#5cf0e6` |
| `nightShift` | `#1a1410` `#140f0b` `#231b15` `#e6d2b8` `#ad9a82` `#a8c070` `#e88a6e` `#e8b860` `#d9925a` `#c29ac9` `#8fbfa8` |
| `solarizedLight` | `#fdf6e3` `#eee8d5` `#fffbf0` `#073642` `#4f646b` `#5f6f00` `#bf2c28` `#856000` `#18669f` `#6c71c4` `#2aa198` |
| `solarizedDark` | `#002b36` `#073642` `#073642` `#c5cfcf` `#a0aeae` `#a4b800` `#f27d77` `#c9a000` `#4fa8e8` `#9a9fe8` `#2aa198` |
| `nord` | `#2e3440` `#272c36` `#3b4252` `#eceff4` `#c0c8d6` `#a3be8c` `#e8a0a7` `#ebcb8b` `#88c0d0` `#b48ead` `#8fbcbb` |
| `dracula` | `#282a36` `#21222c` `#343746` `#f8f8f2` `#b4bcd8` `#50fa7b` `#ff8a8a` `#f1fa8c` `#bd93f9` `#bd93f9` `#8be9fd` |
| `matrix` | `#000a03` `#000f05` `#04170b` `#3dff7a` `#1fb855` `#3dff7a` `#ff5c5c` `#ffd400` `#00ff66` `#7dffb0` `#b4ffcc` |
| `eighties` | `#0d0800` `#120b00` `#1a1100` `#ffb000` `#cc8d00` `#ffc53d` `#ff5c5c` `#ffe14d` `#ffc53d` `#ffd27a` `#ffe0a3` |
| `tomorrow` | `#070b1a` `#0a1024` `#101933` `#d8f3ff` `#8fb4cc` `#4dffc3` `#ff6b8a` `#ffd166` `#3de0ff` `#b08cff` `#3de0ff` |

### Code tokens, in this order: keyword, title, literal, string, builtin, comment, name

| Palette | Values |
|---|---|
| `light` | `#cf222e` `#6639ba` `#0550ae` `#0a3069` `#953800` `#59636e` `#116329` |
| `dark` | `#ff7b72` `#d2a8ff` `#79c0ff` `#a5d6ff` `#ffa657` `#a0a6ae` `#7ee787` |
| `claudeLight` | `#a8421f` `#5e4a9c` `#1d5f8a` `#2f6b3f` `#8a5a00` `#6b6860` `#7a4a14` |
| `claudeDark` | `#e8987a` `#c3b0ee` `#8fc4e8` `#a3d4a8` `#e8bf7a` `#a9a69e` `#d9b48a` |
| `highContrastLight` | `#8f0000` `#4a148c` `#0038a8` `#00560f` `#5c3a00` `#333333` `#00505c` |
| `highContrastDark` | `#ff9c9c` `#c9a8ff` `#7fb8ff` `#5cff87` `#ffd24d` `#d0d0d0` `#5cf0e6` |
| `nightShift` | `#e09a7a` `#d0a8c8` `#d8b878` `#b8c480` `#e0a860` `#ad9a82` `#a0c0a0` |
| `solarizedLight` | `#b02a66` `#5a5fb8` `#1a6fb0` `#1a7a72` `#a8480a` `#586e75` `#5f6f00` |
| `solarizedDark` | `#f070a8` `#9a9fe8` `#4fa8e8` `#2fbfb5` `#ee8040` `#93a1a1` `#a4b800` |
| `nord` | `#81a1c1` `#88c0d0` `#c3a3bd` `#a3be8c` `#dc9a85` `#c0c8d6` `#8fbcbb` |
| `dracula` | `#ff79c6` `#50fa7b` `#bd93f9` `#f1fa8c` `#8be9fd` `#b4bcd8` `#ffb86c` |
| `matrix` | `#a8ffc8` `#7dffb0` `#3dff7a` `#26d962` `#c8ffdc` `#1fb855` `#58f090` |
| `eighties` | `#ffd27a` `#ffe0a3` `#ffb000` `#e09b00` `#ffc53d` `#c08400` `#ffcc66` |
| `tomorrow` | `#c9a0ff` `#3de0ff` `#7fb8ff` `#4dffc3` `#ffd166` `#8fb4cc` `#ff9ce0` |

### Terminal ANSI, in this order: black, red, green, yellow, blue, magenta, cyan, white, then the eight bright ones

| Palette | Values |
|---|---|
| `light` | `#24292f` `#cf222e` `#116329` `#7a5a00` `#0969da` `#8250df` `#1b7c83` `#6e7781` `#57606a` `#a40e26` `#1a7f37` `#633c01` `#218bff` `#a475f9` `#3192aa` `#8c959f` |
| `dark` | `#2b3036` `#ff7b72` `#5fc77f` `#e3b341` `#6ea8fe` `#d2a8ff` `#56d4dd` `#c9d1d9` `#6e7681` `#ffa198` `#7ee787` `#f2cc60` `#a5d6ff` `#e2c5ff` `#7ee0e8` `#ffffff` |
| `claudeLight` | `#2b2a27` `#b3402a` `#2a7247` `#96540f` `#1d5f8a` `#5e4a9c` `#1f7a74` `#8a8780` `#625f57` `#c9533c` `#358a58` `#b06a1a` `#2a78ad` `#7560b8` `#2a958d` `#b8b5ad` |
| `claudeDark` | `#3a3934` `#ee8a75` `#6fc08f` `#e0a15c` `#8fc4e8` `#c3b0ee` `#7fd0c8` `#ecebe6` `#7a776f` `#f4a594` `#8fd4a8` `#ecbc85` `#aed6f0` `#d6c8f4` `#a0e0da` `#ffffff` |
| `highContrastLight` | `#000000` `#8f0000` `#00560f` `#5c3a00` `#0038a8` `#4a148c` `#00505c` `#333333` `#333333` `#a30000` `#006b14` `#704700` `#0047cc` `#5c1aad` `#00616e` `#000000` |
| `highContrastDark` | `#000000` `#ff9c9c` `#5cff87` `#ffd24d` `#7fb8ff` `#c9a8ff` `#5cf0e6` `#ffffff` `#b0b0b0` `#ffb8b8` `#8affaa` `#ffe080` `#a8d0ff` `#dcc4ff` `#8cf6ee` `#ffffff` |
| `nightShift` | `#2a2018` `#e88a6e` `#a8c070` `#e8b860` `#b0a080` `#c29ac9` `#8fbfa8` `#e6d2b8` `#7a6a58` `#f0a488` `#bcd088` `#f0c878` `#c4b498` `#d4b0d8` `#a8d0bc` `#f5e6d0` |
| `solarizedLight` | `#073642` `#dc322f` `#859900` `#b58900` `#268bd2` `#d33682` `#2aa198` `#eee8d5` `#002b36` `#cb4b16` `#586e75` `#657b83` `#839496` `#6c71c4` `#93a1a1` `#fdf6e3` |
| `solarizedDark` | `#073642` `#dc322f` `#859900` `#b58900` `#268bd2` `#d33682` `#2aa198` `#eee8d5` `#002b36` `#cb4b16` `#586e75` `#657b83` `#839496` `#6c71c4` `#93a1a1` `#fdf6e3` |
| `nord` | `#3b4252` `#bf616a` `#a3be8c` `#ebcb8b` `#81a1c1` `#b48ead` `#88c0d0` `#e5e9f0` `#4c566a` `#bf616a` `#a3be8c` `#ebcb8b` `#81a1c1` `#b48ead` `#8fbcbb` `#eceff4` |
| `dracula` | `#21222c` `#ff5555` `#50fa7b` `#f1fa8c` `#bd93f9` `#ff79c6` `#8be9fd` `#f8f8f2` `#6272a4` `#ff6e6e` `#69ff94` `#ffffa5` `#d6acff` `#ff92df` `#a4ffff` `#ffffff` |
| `matrix` | `#00210b` `#ff5c5c` `#3dff7a` `#ffd400` `#26d962` `#7dffb0` `#58f090` `#a8ffc8` `#1fb855` `#ff8080` `#7dffb0` `#ffe14d` `#58f090` `#a8ffc8` `#b4ffcc` `#e0ffe9` |
| `eighties` | `#2a1a00` `#ff5c5c` `#ffb000` `#ffe14d` `#e09b00` `#ffd27a` `#ffc53d` `#ffe0a3` `#cc8d00` `#ff8080` `#ffc53d` `#fff080` `#ffb000` `#ffe0a3` `#ffd27a` `#fff2d6` |
| `tomorrow` | `#101933` `#ff6b8a` `#4dffc3` `#ffd166` `#7fb8ff` `#c9a0ff` `#3de0ff` `#d8f3ff` `#5a7a94` `#ff8fa6` `#80ffd4` `#ffdd8c` `#a8d0ff` `#dcc0ff` `#7fecff` `#ffffff` |
