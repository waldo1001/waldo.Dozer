---
slice: 58
title: Custom themes
parts: 58a, 58b, 58c, 58d
depends: 55
owns.58a: src/shared/themeRecipe.ts, tests/themeRecipe.test.ts
edits.58a: src/shared/themes.ts, src/renderer/src/theme/runtime.ts, src/renderer/src/theme/effects.css, src/renderer/src/theme/motion.css, src/renderer/src/theme/ThemeBackdrop.tsx, src/renderer/src/theme/ifacto/ifacto.css, tests/themeEffectsCss.test.ts, tests/themeBackdrop.test.ts, tests/themeRuntime.test.ts, tests/themeIfacto.test.ts, README.md
owns.58b: src/shared/customThemes.ts, src/shared/themeContrast.ts, src/renderer/src/theme/ThemeEditor.tsx, src/renderer/src/theme/editor.css, tests/customThemes.test.ts, tests/themeEditor.test.ts, scripts/probe-theme-fonts.mjs
edits.58b: src/shared/contracts.ts, src/shared/themeRecipe.ts, src/main/appSettings/store.ts, src/main/appSettings/validate.ts, src/main/ipc/settings.ts, src/main/index.ts, src/main/git/diffWindow.ts, tests/diffWindow.test.ts, src/renderer/src/theme/runtime.ts, src/renderer/src/theme/ThemeCard.tsx, src/renderer/src/theme/theme.css, tests/themeContrast.test.ts, tests/themeCard.test.ts, tests/themeRuntime.test.ts, tests/appSettings.test.ts, README.md
owns.58c: src/renderer/src/theme/fx.css, tests/themeFxCss.test.ts
edits.58c: src/renderer/src/theme/runtime.ts, src/renderer/src/theme/ThemeEditor.tsx, src/renderer/src/theme/ifacto/ifacto.css, tests/themeEditor.test.ts, tests/themeIfacto.test.ts, README.md
owns.58d: src/renderer/src/theme/backdrops/**, tests/themeBackdrops.test.ts
edits.58d: src/renderer/src/theme/ThemeBackdrop.tsx, src/renderer/src/theme/matrixRain.ts, src/renderer/src/theme/motion.css, src/renderer/src/theme/ThemeEditor.tsx, src/shared/themeRecipe.ts, tests/themeBackdrop.test.ts, tests/themeMatrixRain.test.ts, tests/themeEditor.test.ts, README.md
---

# Slice 58: Custom themes

**Released by waldo 2026-11-09 (decisions 513-538, P1-P26 in order).** `now`. Depends on: 55 (iFacto theme, done; it edited `themes.ts`, `runtime.ts`, `ThemeCard.tsx` and adds `theme/ifacto/ifacto.css`, all of which this slice
changes), and through it 37. Decisions: 205-237, 250-252 (theme engine), 473-484 (iFacto), P1-P26 below. Owns: see the frontmatter.

## Goal

waldo composes his own themes on the Settings theme card: pick the colours of any built-in theme, optionally a different accent, three fonts from a
fixed macOS list, a set of static effects, one background animation and the 80s sweep. He can save up to 20 named themes, edit, copy and delete them.
The slice also adds four static effects (film grain, vignette, corner styles, neon outlines) and four background animations (aurora, starfield,
constellation, Game of Life) that every custom theme can use.

Out of scope: per-colour editing beyond the accent (P1), bundled or user-installed fonts beyond the list in B6 (P3), export and import (P16), the iFacto
logo in custom themes (P10), effect strength levels (P11), changing how any built-in theme looks (P8: 58a must be pixel-neutral), a theme entry in
Cmd+K or the menu (decision 218), per-profile themes (decision 207).

## Verified against the code (2026-11-09, 67e174c = origin/main, slices 55 and 57 landed)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A palette carries colours and three fonts (`fontUi`, `fontMono`, `fontAssistant`) | `src/shared/themes.ts:22-41` | Recipes take over the fonts; `applyRecipe` writes them into the palette so every consumer of `Palette` keeps working |
| Font stacks in use: `FONT_UI`, `FONT_MONO`, `FONT_POPPINS`, `FONT_SERIF`, `FONT_MENLO`, `FONT_ANDALE` | `src/shared/themes.ts:43-48` | The font ids of B6 map to these exact strings for the built-in recipes |
| Matrix: Menlo UI+mono; 80s: Andale UI+mono; Tomorrow: `FONT_MONO` UI; Claude: Georgia replies; iFacto: Poppins UI | `src/shared/themes.ts:85,92,100,150,157,164` | Built-in recipes in B3 |
| `resolvePalette(id, dark)`: system, claude and high-contrast follow the flag, the rest are fixed | `src/shared/themes.ts:209-240` | A recipe's `base` is a built-in `ThemeId` and resolves with this function |
| `paletteVars` sets 21 CSS variables including the 3 fonts | `src/shared/themes.ts:243-267` | Unchanged; called on the palette after `applyRecipe` |
| Runtime applies vars, `colorScheme` and `data-theme=<id>`; exposes `currentPalette`, `currentTheme`, `onThemeChange` | `src/renderer/src/theme/runtime.ts:1-3, 26-41, 89-99` | 58a adds the `data-fx-*` attributes and `currentRecipe()`; 58b adds custom selection and preview |
| Effects are hard-wired by `html[data-theme='matrix' | 'terminal-80s' | 'terminal-tomorrow']` | `src/renderer/src/theme/effects.css:7-56` | 58a rewrites every selector onto `data-fx-*` attributes, same declarations |
| The sweep is `html[data-theme='terminal-80s'][data-motion='on'] body::before`, z-index 9001; scanlines `body::after` z-index 9000 | `src/renderer/src/theme/motion.css:73-92`, `effects.css:38-45` | Sweep moves to `data-fx-sweep`; grain and vignette use `#root::after` / `#root::before` (B13) so they never collide |
| The backdrop is chosen by theme id: matrix → rain canvas, terminal-tomorrow → grid | `src/renderer/src/theme/ThemeBackdrop.tsx:20-27` | 58a chooses by `recipe.backdrop`; 58d adds four more |
| Backdrop places: sidebar (`Layout.tsx:59`), empty (`Home.tsx:15,32,50`, `SpaceWorkspace.tsx:180`, `MessageList.tsx:106`) | `grep -rn "ThemeBackdrop place" src/renderer/src` | New animations reuse these places and opacities (P22) |
| Rain: 66 ms frames via rAF, still frame of 40 steps when motion is off, ResizeObserver + mount-time sizing, colours from `currentPalette()` | `src/renderer/src/theme/matrixRain.ts:12-106` | 58d extracts the loop into `backdrops/canvasLoop.ts` and reuses it |
| Motion gate: `data-motion` on/off from setting, focus, visibility, Reduce motion | `src/renderer/src/theme/motion.ts:11-103` | All new animation rules sit under `html[data-motion='on']` |
| `tests/themeEffectsCss.test.ts` test 7 requires every selector to start with `html[data-theme=` | `tests/themeEffectsCss.test.ts:75-77` | 58a changes it to `html[data-fx-` |
| `tests/themeBackdrop.test.ts` tests 8-10 pass a theme id to `ThemeBackdropFor` | `tests/themeBackdrop.test.ts:28-55` | 58a passes a backdrop id instead |
| `tests/themeCss.test.ts` forbids hex/rgb/hsl/`white`/`black` except black inside `color-mix`, in `box-shadow`, or translucent `rgba(0,0,0,a)` in a linear gradient; `%23` + 3 hex digits counts as a colour | `tests/themeCss.test.ts:37-102` | Vignette uses `color-mix(in srgb, black 30%, transparent)`; the grain SVG holds no colour and its filter id is `noise` |
| CSP `img-src 'self' data:` | `src/renderer/index.html:5` (cited in spec 55's table) | The grain texture can be a `data:` SVG |
| Settings: `AppSettings { usageMeter, theme, themeAnimations, keepAwake, autoUpdate, diffLayout }` | `src/shared/contracts.ts:460-473` | Add-only: `customTheme` and `customThemes` are new fields; `theme` keeps its type |
| Load: missing or wrongly typed key → default; save keeps unknown keys, temp file then rename | `src/main/appSettings/store.ts:25-44` | Same pattern for the two new keys; a bad custom theme is dropped on load, never throws |
| `parseSettingsChanges` throws `Unknown setting: <key>` for any other key | `src/main/appSettings/validate.ts:4-31` | Two new branches |
| `settings.update` merges, saves, applies window backgrounds, emits `settings:changed` | `src/main/ipc/settings.ts:17-31` | Cross-check `customTheme` against the merged list here (B18) |
| First frame: `backgroundColor: windowBackground(theme, dark)`; URL query `{ testCopy?, theme }` | `src/main/index.ts:53, 68` | `theme` holds the custom theme's base, so the bg is already right; 58b adds `recipe=<json>` to the query for the fonts and effects (decision 230) |
| Slice 57's diff windows load the same renderer with `{ testCopy?, theme, view: 'diff', space }` and `windowBackground(theme, dark)` | `src/main/git/diffWindow.ts:37, 58-65, 80` | They get the same `recipe` query through one helper, `themeQuery` (B19) |
| The preload is frozen; settings reach the renderer through `settings.get/update` and `settings:changed` | `src/renderer/src/theme/ThemeCard.tsx:73-110`, CLAUDE.md | No new IPC; the editor uses `settings.update` |
| Theme card: tiles from `THEMES`, `aria-pressed`, `disabled` until ready, inline `--t-*` vars | `src/renderer/src/theme/ThemeCard.tsx:20-66`; the iFacto tile shows its logo with `aria-label` | Custom tiles use the same markup; a pencil sits beside each tile (B21) |
| `ThemeCard` is mounted by `SettingsScreen` and unmounts when Settings is left | `src/renderer/src/shell/SettingsScreen.tsx:115` | Ending the preview on unmount covers "leave Settings" (P13) |
| Contrast math and the 39 pairs live only in the test | `tests/themeContrast.test.ts:4-45` | 58b moves them into `src/shared/themeContrast.ts`; the test imports them |
| `.button` 8px, `.card` 12px, `input/select` 8px, `.chip` 999px, `.chat .composer` 18px | `src/renderer/src/styles.css` (`.card`, `.button`, `input:not(...)` rules); `grep -n border-radius`; `src/renderer/src/chat/chat.css:622-628` | Corner styles in B14 |
| `html[data-theme='ifacto'] .button { border-radius: 999px; font-weight: 500; }` + primary hover `color-mix(in srgb, var(--accent) 85%, var(--text))`; the sidebar logo shows only under `html[data-theme='ifacto']` | `src/renderer/src/theme/ifacto/ifacto.css:8-13` | 58a moves the two button rules to `data-fx-corners='pills'`; the logo rules stay on `data-theme='ifacto'`, and a custom theme gets `data-theme='custom'`, so it never shows the logo (P10) |
| In-app confirmations are inline `role="alertdialog"` blocks, no `window.confirm` | `src/renderer/src/overview/QuitDialog.tsx:29`, `accounts/ExtensionSheets.tsx:261`; `grep -rn "confirm(" src/renderer/src` empty | Delete confirms inline (B24) |
| Font files on this Mac (macOS 26): Avenir Next, Futura, Optima, Gill Sans, Didot, Baskerville, Iowan Old Style, Palatino, American Typewriter, Chalkboard SE, Copperplate, Monaco, Courier New, Andale Mono, Georgia, Helvetica Neue, Menlo, New York, SF Rounded | `ls /System/Library/Fonts /System/Library/Fonts/Supplemental` | The files are there. Whether Chromium resolves `ui-rounded` and `ui-serif` is not recorded: probe step 1 of 58b |
| Slice 55 is `done` | `docs/slices/STATUS.md` on origin/main | 58a can start once released |

## Behaviour

### 58a. The engine: every theme is a recipe (P8; no visual change)

B1. `src/shared/themeRecipe.ts` (new) holds the types of the Interfaces section, `UI_FONTS`, `MONO_FONTS`, `BUILTIN_RECIPES`, `applyRecipe`,
`fxAttributes` and `parseRecipe`. Pure; imported by main and the renderer.

B2. `applyRecipe(palette, recipe)` returns a new palette: `accent` replaced when `recipe.accent` is not null; `fontUi` = the stack of `recipe.fontUi`;
`fontMono` = the stack of `recipe.fontMono`; `fontAssistant` = `'inherit'` when `recipe.fontAssistant === 'same'`, else the stack of that id. The input is not changed.

B3. `BUILTIN_RECIPES: Record<ThemeId, ThemeRecipe>`. Every entry has `base` = its own id, `accent: null`, and the defaults `fontUi: 'system'`,
`fontAssistant: 'same'`, `fontMono: 'sf-mono'`, `glow: 'off'`, all booleans `false`, `corners: 'default'`, `backdrop: 'none'`, except:

| Id | Differs from the defaults |
|---|---|
| `claude` | `fontAssistant: 'georgia'` |
| `ifacto` | `fontUi: 'poppins'`, `corners: 'pills'` |
| `matrix` | `fontUi: 'menlo'`, `fontMono: 'menlo'`, `glow: 'soft'`, `backdrop: 'rain'` |
| `terminal-80s` | `fontUi: 'andale'`, `fontMono: 'andale'`, `glow: 'soft'`, `scanlines: true`, `sweep: true` |
| `terminal-tomorrow` | `fontUi: 'sf-mono'`, `glow: 'wide'`, `glass: true`, `backdrop: 'grid'` |

Pixel-neutral rule (tested): for every `ThemeId` and both values of `dark`, `applyRecipe(resolvePalette(id, dark), BUILTIN_RECIPES[id])` deep-equals
`resolvePalette(id, dark)`.

B4. `fxAttributes(recipe)` returns exactly these keys, always all of them: `fxGlow` = `off|soft|wide`, `fxGlass`, `fxScanlines`, `fxGrain`, `fxVignette`,
`fxNeon`, `fxSweep` = `on|off`, `fxCorners` = `sharp|default|pills|round`. The runtime writes them into `root.dataset` (so the DOM gets `data-fx-glow`
etc.) on every apply, next to `data-theme`.

B5. CSS moves from theme ids to attributes, declarations unchanged:
- `effects.css`: the matrix and 80s glow blocks become one block `html[data-fx-glow='soft'] <each B14-of-37 target>`; Tomorrow's glow becomes
  `html[data-fx-glow='wide'] ...`; glass cards `html[data-fx-glass='on'] .card`; scanlines `html[data-fx-scanlines='on'] body::after`; the three test-copy
  banner rules become `html[data-fx-glow='soft'] .test-copy-banner, html[data-fx-glow='wide'] .test-copy-banner { text-shadow: none; }`.
- `motion.css`: the sweep selector becomes `html[data-fx-sweep='on'][data-motion='on'] body::before`.
- `theme/ifacto/ifacto.css`: the two `html[data-theme='ifacto'] .button...` rules become `html[data-fx-corners='pills'] .button...`. The logo rules keep
  `data-theme='ifacto'`.
- `ThemeBackdropFor({ backdrop, place })` takes a `BackdropId` instead of a theme id: `rain` → the rain canvas, `grid` → the grid, anything else → `null`.
  `ThemeBackdrop` reads `currentRecipe().backdrop` through `useSyncExternalStore(onThemeChange, ...)`.

B6. The font lists (P9). Ids, names shown in the editor, and the stack written to CSS. Built-in stacks are the existing constants, verbatim.

`UI_FONTS` (interface and replies), in this order:

| Id | Name | Stack |
|---|---|---|
| `system` | System | `FONT_UI` |
| `sf-rounded` | SF Rounded | `ui-rounded, "SF Pro Rounded", -apple-system, sans-serif` |
| `avenir-next` | Avenir Next | `"Avenir Next", -apple-system, sans-serif` |
| `helvetica-neue` | Helvetica Neue | `"Helvetica Neue", Helvetica, sans-serif` |
| `gill-sans` | Gill Sans | `"Gill Sans", -apple-system, sans-serif` |
| `futura` | Futura | `Futura, -apple-system, sans-serif` |
| `optima` | Optima | `Optima, -apple-system, sans-serif` |
| `poppins` | Poppins | the `FONT_POPPINS` constant of spec 55 B2 |
| `georgia` | Georgia | `FONT_SERIF` |
| `new-york` | New York | `ui-serif, "New York", Georgia, serif` |
| `iowan` | Iowan Old Style | `"Iowan Old Style", Georgia, serif` |
| `baskerville` | Baskerville | `Baskerville, Georgia, serif` |
| `palatino` | Palatino | `Palatino, Georgia, serif` |
| `didot` | Didot | `Didot, Georgia, serif` |
| `american-typewriter` | American Typewriter | `"American Typewriter", Menlo, monospace` |
| `chalkboard` | Chalkboard SE | `"Chalkboard SE", -apple-system, sans-serif` |
| `copperplate` | Copperplate | `Copperplate, -apple-system, sans-serif` |
| `sf-mono` | SF Mono | `FONT_MONO` |
| `menlo` | Menlo | `FONT_MENLO` |
| `andale` | Andale Mono | `FONT_ANDALE` |

`MONO_FONTS` (code and terminal), in this order: `sf-mono` SF Mono `FONT_MONO`; `menlo` Menlo `FONT_MENLO`; `monaco` Monaco `Monaco, Menlo, monospace`;
`andale` Andale Mono `FONT_ANDALE`; `courier-new` Courier New `"Courier New", Menlo, monospace`.

`sf-mono` is in the UI list because Terminal from tomorrow uses `FONT_MONO` as its interface font (P26).

B7. Runtime (58a part): `currentTheme()` returns `ThemeId | 'custom'` (58a: always a `ThemeId`). New: `currentRecipe(): ThemeRecipe`. `apply()` computes
`recipe = BUILTIN_RECIPES[theme]`, `palette = applyRecipe(resolvePalette(recipe.base, dark), recipe)`, writes vars, `colorScheme`, `data-theme`, and
`fxAttributes`. Listeners fire when the palette or the recipe changes (compare by value, `JSON.stringify`).

### 58b. Storage, the editor and custom tiles

B8. Probe first: `scripts/probe-theme-fonts.mjs` runs inside a test copy (via `scripts/eval-window.mjs`), and for every font of B6 compares
`ctx.measureText('mmmmmmmmmmlli')` of `12px <stack-without-fallback>, monospace` with `12px monospace`, and the same with `serif`. A font whose width
equals both fallbacks is missing. It prints one line per id: `<id> ok` or `<id> MISSING`. Record the result in `docs/SDK-FACTS.md` (section "macOS fonts in
Chromium"). A MISSING font is reported to waldo and left out of the list; the coder never swaps in a different font.

B9. Stored shape (P2, P15). `app-settings.json` gets `customThemes: CustomTheme[]` (default `[]`) and `customTheme: string | null` (default `null`).
When `customTheme` is not null, it names the selected custom theme and `theme` holds that theme's `recipe.base`. So the first frame's colour (decision
230) and an older app version both fall back to the base.

B10. `parseCustomTheme(raw): CustomTheme | null` in `src/shared/customThemes.ts`. Valid only when: `id` matches `^[a-z0-9]{8,32}$`; `name` is a string
whose trimmed length is 1-40; `created` is an ISO date string (`!Number.isNaN(Date.parse(x))`); `recipe` passes `parseRecipe`. `parseRecipe` requires every
key of `ThemeRecipe` with a value from its union (`base` through `isThemeId`, `accent` null or `^#[0-9a-f]{6}$`), and no other key. Unknown keys and wrong
values give `null`. The `ifacto` logo cannot be expressed in a recipe at all (P10).

B11. Load (`store.ts`): `customThemes` = the valid entries of the stored array, in stored order, at most the first 20 (P14); entries with a duplicate `id`
or a duplicate name (case-insensitive, trimmed) after the first are dropped. `customTheme` = the stored string if it is an id in that list, else `null`.
Never throws.

B12. Validate (`validate.ts`): `customThemes` must be an array of at most 20 entries, each `parseCustomTheme` not null, unique ids, unique names
(case-insensitive, trimmed, also against every `THEMES` name), else throw:
- `customThemes must be a list of at most 20 themes`
- `Invalid custom theme at position <n>` (1-based)
- `Two custom themes share the name "<name>"`
- `The name "<name>" belongs to a built-in theme`

`customTheme` must be `null` or a string, else `customTheme must be a theme id or null`.

B18. Cross-check in `settings.update` (`src/main/ipc/settings.ts`), after merging: when `next.customTheme` is not null and no entry of `next.customThemes`
has that id, throw `Unknown custom theme: <id>`; nothing is saved. When it is found, `next.theme` is set to its `recipe.base` before saving, whatever the
caller sent.

B19. URL: `themeQuery(settings): Record<string, string>` in `src/shared/customThemes.ts` returns `{ theme }`, plus `recipe=<JSON.stringify(recipe)>` when `customTheme` is set (URLSearchParams encodes it). `src/main/index.ts:68` and `src/main/git/diffWindow.ts:80` spread it into their query instead of `theme`; `DiffWindowDeps.theme()` becomes `themeQuery(): Record<string, string>` and `backgroundColor` uses its `theme`.
`recipeFromSearch(search)` in `themeRecipe.ts` returns `parseRecipe(JSON.parse(value))` or `null` on any failure. The runtime starts with that recipe and
`data-theme='custom'` until main answers, so fonts and effects are right from the first frame.

B20. Runtime (58b part). `ThemeRuntimeDeps.getSettings` and `onSettingsChanged` carry `Pick<AppSettings, 'theme' | 'customTheme' | 'customThemes'>`.
Selection: custom when `customTheme` names an entry, else the built-in `theme`. For a custom theme: `recipe` = its recipe, `data-theme='custom'`,
`currentTheme()` returns `'custom'`. New method `preview(recipe: ThemeRecipe | null)`: when not null it overrides the selection in this window only
(`data-theme='custom'`); `null` ends the preview and the selection applies again. Exported as `previewTheme(recipe)` next to `currentRecipe()`.

B21. Theme card (`ThemeCard.tsx`, `theme.css`). After the built-in tiles: one tile per custom theme, in `customThemes` order (oldest first, P15), then a
`New theme` tile. A custom tile looks like a built-in tile (its palette via `applyRecipe(resolvePalette(base, systemDark), recipe)`, its `fontUi`), name
= the theme's name, `aria-pressed` when it is selected. Each tile (built-in and custom, not `New theme`) sits in a `div.theme-tile-wrap` (position
relative) together with a pencil button: `button.theme-edit`, `aria-label="Customise <name>"`, `title="Customise"`, text `✎`, top right 6px, opacity 0,
opacity 1 on `.theme-tile-wrap:hover` and `:focus-within`. Clicking a tile selects it (built-in: `{ theme: id, customTheme: null }`; custom:
`{ customTheme: id }`). At 20 custom themes, `New theme` and the pencils of built-in tiles are `disabled` with `title="At most 20 custom themes; delete one
first"` (P14). The `New theme` tile shows `+` and `New theme` in the current theme's colours.

B22. Editor (`ThemeEditor.tsx`, `editor.css`), rendered inside the card below the tiles and above the Theme animations checkbox, one at a time:
- Opened by a built-in pencil: draft = `BUILTIN_RECIPES[id]`, name = the first free of `<name> (custom)`, `<name> (custom 2)`, `<name> (custom 3)`, ...
  cut to 40 characters; Save creates a new custom theme. Heading `New theme`.
- Opened by a custom pencil: draft = its recipe and name; Save replaces it in place (same `id`, same `created`). Heading `Edit theme`.
- Opened by `New theme`: draft = `currentRecipe()`, name = the first free of `My theme`, `My theme 2`, ... Heading `New theme`.
- Opening another editor while one is open replaces the draft without asking (P13).

Controls, in this order, each a `<label>` with the text shown:
1. `Name`: text input, `maxLength` 40.
2. `Colours`: select of every `THEMES` entry by name; sets `base`.
3. `Accent`: a radio group of swatches: first `Theme's own` (null), then the distinct accents of every palette in `PALETTES` declaration order, then a
   `<input type="color">` labelled `Pick…`. A swatch is a 20px circle with `title` = the hex value.
4. `Interface font`, `Reply font` (first option `Same as interface`), `Code and terminal font`: selects from B6, each option styled in its own stack.
5. `Glow`: select `Off`, `Soft`, `Wide`.
6. Checkboxes `Glass cards`, `Scanlines`.
7. `Corners`: select; 58b offers `Default` and `Pill buttons`; 58c adds `Sharp` and `Round` (order: Sharp, Default, Pill buttons, Round).
8. `Background animation`: select `None`, `Matrix rain`, `Drifting grid` (58d adds `Aurora`, `Starfield`, `Constellation`, `Game of Life`, in that order).
9. Checkbox `Sweep`.
10. Status line (see B23), then buttons `Save` (primary), `Cancel`, and for an existing custom theme `Delete` (destructive), right-aligned.

Every change calls `previewTheme(draft)` at once (P4: the whole window previews). `Cancel`, a successful `Save`, the card unmounting (leaving Settings)
and the window closing all end the preview: `previewTheme(null)` (P13, no dialog).

B23. Checks before Save, in this order; the first failure is the status line (`role="status"`, class `theme-editor-status`) and `Save` is disabled:
- empty name after trim: `Give the theme a name`
- name taken (case-insensitive, trimmed, against every `THEMES` name and every other custom theme): `A theme with this name already exists`
- accent contrast (P5, P6; `checkAccent` in `themeContrast.ts`): every pair of `contrastPairs` on `applyRecipe(palette, recipe)` for each palette the base
  resolves to (both `dark` values when the base is `system`, `claude` or `high-contrast`, else one), floor `7` when the base is `high-contrast`, else
  `4.5`. Failure: `Too little contrast: <pair label> is <ratio, 1 decimal>:1, needs <floor>:1` (first failing pair in `contrastPairs` order).

With no failure the line reads `Contrast OK (lowest <ratio, 1 decimal>:1)`. Only pairs that involve the accent can fail, because the base palettes
already pass (`tests/themeContrast.test.ts`).

`Save` sends one `settings.update({ customThemes: <new list>, customTheme: <id> })` (P12: saving selects it). A new theme gets `id` = 16 lowercase hex
characters from `crypto.getRandomValues` and `created` = `new Date().toISOString()`, and is appended. A failure shows `Could not save the theme:
<message>` in the status line, and the editor stays open.

B24. Delete (P7). `Delete` shows an inline `div.theme-editor-confirm role="alertdialog" aria-label="Delete theme"` with the text `Delete "<name>"? This cannot
be undone.` and buttons `Delete` (destructive) and `Keep`. `Delete` sends `settings.update({ customThemes: <list without it> })`, plus `customTheme:
null, theme: 'system'` when it was selected. The editor closes. This is a real removal from `app-settings.json`: a theme is a few lines of settings, not
data (P7, a stated exception to "no hard deletes").

B25. The Theme animations description (`ThemeCard.tsx`) becomes: `Moving backgrounds and the sweep, in the built-in and your own themes. They also stop
when macOS Reduce motion is on or the window is not focused.`

### 58c. New static effects (P11: fixed strengths) — `src/renderer/src/theme/fx.css`, imported in `runtime.ts` after `effects.css`

B13. Grain and vignette, both `pointer-events: none`, `position: fixed`, `inset: 0`, `content: ''`:
- `html[data-fx-grain='on'] #root::after { z-index: 8999; opacity: 0.06; mix-blend-mode: overlay; background-size: 160px 160px; background-image:
  url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)'/%3E%3C/svg%3E"); }`
- `html[data-fx-vignette='on'] #root::before { z-index: 8998; background: radial-gradient(ellipse at center, transparent 55%, color-mix(in srgb, black 30%, transparent) 100%); }`

B14. Corners:
- `html[data-fx-corners='sharp'] :is(.button, .card, .chip, .theme-tile, .chat .composer, input:not([type='checkbox']):not([type='color']), select) { border-radius: 0; }`
- Round: `html[data-fx-corners='round']` gets the same two button rules as pills (58c adds `, html[data-fx-corners='round'] .button...` to both selectors in
  `ifacto.css`), plus `html[data-fx-corners='round'] :is(.card, .theme-tile, input:not([type='checkbox']):not([type='color']), select) { border-radius: 16px; }`.

B15. Neon outlines:
- `html[data-fx-neon='on'] .card { border-color: color-mix(in srgb, var(--accent) 60%, transparent); box-shadow: 0 0 8px color-mix(in srgb, var(--accent) 35%, transparent); }`
- `html[data-fx-neon='on'] .chat .composer:focus-within { border-color: var(--accent); box-shadow: 0 0 10px color-mix(in srgb, var(--accent) 45%, transparent); }`

No rule in `fx.css` sets `text-shadow`, `animation` or `@keyframes`; no selector names `.chat` except the composer rule above (no effect on chat text, decision 231).

B16. The editor gains `Film grain`, `Vignette`, `Neon outlines` checkboxes after `Scanlines`, and `Sharp`, `Round` in `Corners`.

### 58d. New background animations (P17-P21; rules as decision 221, 228, 233, 214 — P22)

B26. `backdrops/canvasLoop.ts`: `startCanvasBackdrop(canvas, host, spec)` holds the loop that `startRain` has today (rAF, `frameMs` throttle, ResizeObserver
plus sizing at mount, devicePixelRatio, `onMotionChange`, a still frame of `stillSteps` steps when motion is off, teardown). `startRain` is rewritten on it
with the same constants; `tests/themeMatrixRain.test.ts` still passes unchanged.

B27. Each animation draws with `currentPalette()` colours read per frame, and its pure step function is exported for tests:

| Id | Editor name | How | Numbers |
|---|---|---|---|
| `aurora` | Aurora | CSS only, in `backdrops/aurora.css`: `.theme-aurora` with three `radial-gradient`s of `color-mix(in srgb, var(--accent|--tool-skill|--tool-mcp) 30%, transparent)`, `background-size: 200% 200%`; `html[data-motion='on'] .theme-aurora { animation: theme-aurora-drift 60s ease-in-out infinite alternate; }` moving `background-position` from `0% 0%` to `100% 100%` | Still frame (motion off): position `50% 50%` |
| `starfield` | Starfield | canvas; stars `{x, y, z}` in −1..1, z in 0.02..1; `stepStars(stars, random)` lowers z by 0.004, a star at z ≤ 0.02 restarts at z = 1 with new x, y; drawn at `(x/z, y/z)` scaled to half the canvas, radius `(1 − z) * 1.5 + 0.5` px, colour `text` | count `min(400, round(w*h/5000))`, `frameMs` 66, `stillSteps` 0 |
| `constellation` | Constellation | canvas; points with velocity ≤ 0.3 px per frame, `stepPoints(points, w, h)` bounces at the edges; a line between two points closer than 120 px, `globalAlpha = (1 − d/120) * 0.6`, colour `accent`; points 2 px in `text` | count `min(80, round(w*h/12000))`, `frameMs` 66, `stillSteps` 0 |
| `life` | Game of Life | canvas; cells of 10 px on a torus; `stepLife(grid, cols, rows)` = Conway B3/S23; `seedLife(cols, rows, random)` fills 25 %; reseed when the population is below 3 % of cells or the grid is unchanged for 20 generations; live cells in `accent` | `frameMs` 250 (4 generations/s), `stillSteps` 40 |

B28. `ThemeBackdropFor` maps `aurora` → `<div className="theme-aurora" />`, `starfield`, `constellation`, `life` → their canvas component. Opacity comes from the
existing `.theme-backdrop[data-place=...] canvas` rules (18 % sidebar, 35 % empty); `backdrops/aurora.css` gives `.theme-backdrop[data-place='sidebar']
.theme-aurora { opacity: 0.18; }` and `[data-place='empty'] ... { opacity: 0.35; }`.

B29. `BackdropId` gains the four ids in 58d (`themeRecipe.ts`); `parseRecipe` accepts them from then on. Before 58d lands, a stored recipe with one of
them cannot exist, because the editor never offers them.

## Interfaces

```ts
// src/shared/themeRecipe.ts (58a; BackdropId widened in 58d)
export type UiFontId = 'system' | 'sf-rounded' | 'avenir-next' | 'helvetica-neue' | 'gill-sans' | 'futura' | 'optima' | 'poppins' | 'georgia'
  | 'new-york' | 'iowan' | 'baskerville' | 'palatino' | 'didot' | 'american-typewriter' | 'chalkboard' | 'copperplate' | 'sf-mono' | 'menlo' | 'andale'
export type MonoFontId = 'sf-mono' | 'menlo' | 'monaco' | 'andale' | 'courier-new'
export type GlowFx = 'off' | 'soft' | 'wide'
export type CornerFx = 'sharp' | 'default' | 'pills' | 'round'
export type BackdropId = 'none' | 'rain' | 'grid' // 58d: | 'aurora' | 'starfield' | 'constellation' | 'life'
export interface ThemeRecipe {
  base: ThemeId
  accent: string | null
  fontUi: UiFontId
  fontAssistant: UiFontId | 'same'
  fontMono: MonoFontId
  glow: GlowFx
  glass: boolean
  scanlines: boolean
  grain: boolean
  vignette: boolean
  neon: boolean
  corners: CornerFx
  backdrop: BackdropId
  sweep: boolean
}
export const UI_FONTS: readonly { id: UiFontId; name: string; stack: string }[]
export const MONO_FONTS: readonly { id: MonoFontId; name: string; stack: string }[]
export const BUILTIN_RECIPES: Readonly<Record<ThemeId, ThemeRecipe>>
export function applyRecipe(palette: Palette, recipe: ThemeRecipe): Palette
export function fxAttributes(recipe: ThemeRecipe): Record<'fxGlow' | 'fxGlass' | 'fxScanlines' | 'fxGrain' | 'fxVignette' | 'fxNeon' | 'fxSweep' | 'fxCorners', string>
export function parseRecipe(raw: unknown): ThemeRecipe | null
export function recipeFromSearch(search: string): ThemeRecipe | null // 58b

// src/shared/customThemes.ts (58b)
export const MAX_CUSTOM_THEMES = 20
export interface CustomTheme { id: string; name: string; created: string; recipe: ThemeRecipe }
export function parseCustomTheme(raw: unknown): CustomTheme | null
export function nameTaken(name: string, customs: readonly CustomTheme[], exceptId?: string): boolean
export function firstFreeName(base: string, customs: readonly CustomTheme[], pattern: 'copy' | 'new'): string // B22
export function themeQuery(settings: Pick<AppSettings, 'theme' | 'customTheme' | 'customThemes'>): Record<string, string> // B19

// src/shared/themeContrast.ts (58b; moved from tests/themeContrast.test.ts, same math)
export function contrast(a: string, b: string): number
export function contrastPairs(p: Palette): [label: string, fg: string, bg: string][]
export function checkAccent(recipe: ThemeRecipe): { ok: true; lowest: number } | { ok: false; label: string; ratio: number; floor: number }

// src/shared/contracts.ts (58b, add-only) — AppSettings gains:
/** Slice 58: the user's own themes, oldest first, at most 20. Default []. */
customThemes: CustomTheme[]
/** Slice 58: the id of the selected custom theme, or null when a built-in theme is selected. Default null. */
customTheme: string | null

// src/renderer/src/theme/runtime.ts
export function currentTheme(): ThemeId | 'custom'
export function currentRecipe(): ThemeRecipe // 58a
export function previewTheme(recipe: ThemeRecipe | null): void // 58b

// src/renderer/src/theme/backdrops/canvasLoop.ts (58d)
export interface CanvasBackdropSpec<S> {
  frameMs: number
  stillSteps: number
  init(width: number, height: number, random: () => number): S
  step(state: S, width: number, height: number, random: () => number): S
  draw(ctx: CanvasRenderingContext2D, state: S, width: number, height: number, palette: Palette): void
}
export function startCanvasBackdrop<S>(canvas: HTMLCanvasElement, host: HTMLElement, spec: CanvasBackdropSpec<S>): () => void
```

## Decisions

Followed: 205-237 and 250-252 (themes), 473-484 (iFacto), 104 (app settings), 118 (number), 230 (no startup flash; B9, B19), 219 (status colours fixed:
the accent override never touches `ok`, `failed`, `warn`), 226 (contrast floor; B23), 227 (profile colours unchanged).

Asked of waldo, 2026-11-09 (numbers at release):

- **P1 Colours:** a custom theme takes one built-in palette as its base and may override only the accent.
- **P2 How many:** several, named, each a tile.
- **P3 New fonts:** macOS fonts only; decision 216 holds (Poppins of 55 is already in the app).
- **P4 Where:** inside the Settings theme card; the whole window previews while editing; no new screen.
- **P5 Day and night:** a base that follows macOS (System, Claude, High contrast) keeps following it; an accent must pass on both palettes.
- **P6 Accent source:** swatches of the built-in accents plus a native colour picker, checked live against decision 226; a failing colour disables Save.
- **P7 Delete:** with an inline confirmation, then truly removed from `app-settings.json`; a selected theme falls back to System. A stated exception to "no
  hard deletes": a theme is settings, not data.
- **P8 Engine:** built-in themes become recipes of the same parts (`data-fx-*` attributes); they must look exactly as today.
- **P9 Fonts:** three slots (interface, Claude's replies with `Same as interface`, code and terminal), from the list in B6.
- **P10 iFacto parts:** Poppins and pill buttons may be reused; the iFacto logo stays with the iFacto theme (decision 480).
- **P11 Strength:** fixed: each effect on or off; glow Off, Soft (today's Matrix and 80s), Wide (today's Tomorrow).
- **P12 Save:** saving makes the theme the app theme.
- **P13 Unsaved:** leaving Settings or closing the window discards the draft and ends the preview without asking; only the editing window previews.
- **P14 Limit:** 20 custom themes.
- **P15 Order:** after the built-in tiles, oldest first, then the `New theme` tile.
- **P16 Share:** export and import are out of scope.
- **P17 New animations:** Aurora, Starfield, Constellation, Game of Life.
- **P18 New static effects:** film grain, vignette, corner style, neon outlines.
- **P19 Combine:** one background animation, plus the sweep as its own switch.
- **P20 Start:** a pencil on every tile (`Customise`) and a `New theme` tile; a built-in pencil makes a copy named `<name> (custom)`.
- **P21 Names:** trimmed, 1-40 characters, unique against built-in and custom names, case-insensitive; `A theme with this name already exists`.
- **P22 Animation rules:** the new animations follow decisions 221, 228, 214 and 233 (sidebar 18 %, empty areas 35 %, at most 15 fps, a still frame when
  motion is off, ≤ 5 % of a core measured by waldo).
- **P23 Customise UI:** a pencil icon on the tile, shown on hover and keyboard focus.
- **P24 Parts:** four: 58a engine, 58b storage and editor, 58c static effects, 58d animations.
- **P25 Corners:** Sharp, Default, Pill buttons (iFacto exactly), Round (pill buttons plus 16px cards and inputs).
- **P26 Details:** as written in this spec (wording, ids, font stacks, the `sf-mono` interface entry, effect values, animation numbers, the URL recipe,
  the add-only settings fields, the inline delete confirmation, the Theme animations text).

## Tests (Red first)

58a:
- `tests/themeRecipe.test.ts`: for every `ThemeId` × `dark` in `{false, true}`: `applyRecipe(resolvePalette(id, dark), BUILTIN_RECIPES[id])` `toEqual` `resolvePalette(id, dark)`.
- `tests/themeRecipe.test.ts`: `applyRecipe` with `accent: '#123456'`, `fontAssistant: 'same'` returns accent `#123456`, `fontAssistant` `'inherit'`, and leaves the input object unchanged (`Object.freeze` it).
- `tests/themeRecipe.test.ts`: `fxAttributes(BUILTIN_RECIPES['terminal-80s'])` equals `{ fxGlow: 'soft', fxGlass: 'off', fxScanlines: 'on', fxGrain: 'off', fxVignette: 'off', fxNeon: 'off', fxSweep: 'on', fxCorners: 'default' }`.
- `tests/themeRecipe.test.ts`: `BUILTIN_RECIPES` has exactly the keys of `THEMES`, and the five rows of B3 differ from the defaults exactly as listed.
- `tests/themeRecipe.test.ts`: `UI_FONTS` and `MONO_FONTS` ids and names in the order of B6; `sf-mono`, `menlo`, `andale`, `georgia`, `system` stacks are the existing constants.
- `tests/themeRecipe.test.ts`: `parseRecipe` accepts every built-in recipe; returns null for a missing key, an extra key, `accent: '#12345'`, `base: 'nope'`, `glow: 'bright'`.
- `tests/themeEffectsCss.test.ts` (edited test 7): every selector of `effects.css` starts with `html[data-fx-`; test 4/5 find the glow rules under `data-fx-glow='soft'` / `'wide'`.
- `tests/themeBackdrop.test.ts` (edited 8-10): `ThemeBackdropFor({ backdrop: 'rain' })` → canvas; `'grid'` → grid; `'none'` → null. New: the sweep rule selector is `html[data-fx-sweep='on'][data-motion='on'] body::before`.
- `tests/themeRuntime.test.ts`: applying `terminal-tomorrow` sets `dataset.fxGlow = 'wide'`, `fxGlass = 'on'`, `fxCorners = 'default'` on the fake root; `currentRecipe().backdrop` is `'grid'`.
- `tests/themeIfacto.test.ts` (edited): the `.button` rules start with `html[data-fx-corners='pills']`; the logo rules still start with `html[data-theme='ifacto']`.

58b:
- `tests/customThemes.test.ts`: `parseCustomTheme` accepts a valid entry; null for `id: 'ABC'`, a 41-character name, a blank name, `created: 'x'`, a bad recipe.
- `tests/customThemes.test.ts`: `firstFreeName('Nord', [<'Nord (custom)'>], 'copy')` is `Nord (custom 2)`; `firstFreeName('My theme', [], 'new')` is `My theme`; a 39-character base is cut to 40 in total.
- `tests/customThemes.test.ts`: `nameTaken('  nord ', [])` true (built-in, case-insensitive, trimmed); false with `exceptId` for its own name.
- `tests/appSettings.test.ts`: temp `CLAUNES_HOME`; a file with 22 valid themes, one invalid, one duplicate name, `customTheme` pointing at the invalid one → load gives the first 20 valid unique ones and `customTheme: null`.
- `tests/appSettings.test.ts`: `parseSettingsChanges({ customThemes: <21 entries> })` throws `customThemes must be a list of at most 20 themes`; two entries named `A` and `a` throw `Two custom themes share the name "a"`; a name `Dracula` throws `The name "Dracula" belongs to a built-in theme`.
- `tests/appSettings.test.ts`: the settings update handler with `{ customTheme: 'missing' }` throws `Unknown custom theme: missing` and the file is unchanged; with a valid id and `theme: 'light'`, the saved `theme` is the recipe's base.
- `tests/appSettings.test.ts`: save then load keeps an unknown top-level key and both new keys.
- `tests/customThemes.test.ts`: `themeQuery` with `customTheme: null` is `{ theme }` only; with a selected custom theme it adds `recipe` whose `JSON.parse` equals the recipe.
- `tests/diffWindow.test.ts` (edited): a fake `themeQuery` returning `{ theme: 'nord', recipe: '{...}' }` reaches the loaded query next to `view` and `space`, and `backgroundColor` is the `nord` bg.
- `tests/themeContrast.test.ts`: imports `contrast` and `contrastPairs` from `src/shared/themeContrast.ts`; all existing assertions unchanged.
- `tests/themeContrast.test.ts`: `checkAccent({ ...BUILTIN_RECIPES.light, accent: '#ffff00' })` is not ok, label starts with `accent on`, floor 4.5; `checkAccent({ ...BUILTIN_RECIPES.claude, accent: <passes light, fails dark> })` is not ok; on `high-contrast` the floor is 7.
- `tests/themeRuntime.test.ts`: settings with `customTheme` → `data-theme='custom'`, `currentTheme()` `'custom'`, accent var = the custom accent; `recipeFromSearch('?recipe=' + encodeURIComponent(JSON.stringify(r)))` is applied before main answers; `preview(r2)` applies r2, `preview(null)` restores.
- `tests/themeCard.test.ts`: `renderToStaticMarkup` with two custom themes: their tiles come after the 14 built-ins in order, then `New theme`; every tile has a `button.theme-edit` with `aria-label="Customise <name>"`; with 20 customs, `New theme` and the built-in pencils are `disabled` with the B21 title.
- `tests/themeEditor.test.ts`: the view with a name already taken shows `A theme with this name already exists` and a disabled Save; with a failing accent shows `Too little contrast: ...`; with a valid draft shows `Contrast OK (lowest `; the controls appear in the order of B22.
- `tests/themeEditor.test.ts`: the save handler builds `{ customThemes: [...old, new], customTheme: new.id }` with a 16-hex id; delete of the selected theme builds `{ customThemes: <without>, customTheme: null, theme: 'system' }`.

58c:
- `tests/themeFxCss.test.ts`: `fx.css` holds the grain, vignette, sharp, round and neon rules with the exact values of B13-B15; every selector starts with `html[data-fx-`; no `text-shadow`, `animation`, `@keyframes`; no selector names `.chat` except `.chat .composer:focus-within`.
- `tests/themeFxCss.test.ts`: `runtime.ts` imports `./fx.css` after `./effects.css`; `tests/themeCss.test.ts` (unchanged) passes over `fx.css`.
- `tests/themeIfacto.test.ts` (edited): both button rules list `html[data-fx-corners='pills']` and `html[data-fx-corners='round']`.
- `tests/themeEditor.test.ts`: `Film grain`, `Vignette`, `Neon outlines` checkboxes after `Scanlines`; `Corners` options in the order Sharp, Default, Pill buttons, Round.

58d:
- `tests/themeBackdrops.test.ts`: `stepStars` lowers z by 0.004 and restarts a star at z ≤ 0.02 at z = 1; input unchanged.
- `tests/themeBackdrops.test.ts`: `stepPoints` keeps every point inside `0..w`, `0..h` and flips the velocity at an edge.
- `tests/themeBackdrops.test.ts`: `stepLife` on a blinker returns the rotated blinker; a glider on a 6×6 torus returns to its shape after 24 steps (shifted); `seedLife` with a fixed random fills 25 % ± 1 cell.
- `tests/themeBackdrops.test.ts`: the reseed rule: population below 3 % → reseeded; 20 unchanged generations → reseeded.
- `tests/themeBackdrops.test.ts`: `aurora.css` animation rules all sit under `html[data-motion='on']` and the duration is `60s`; opacities 0.18 and 0.35.
- `tests/themeBackdrop.test.ts`: `ThemeBackdropFor` with `aurora` → `.theme-aurora`; `starfield`, `constellation`, `life` → a canvas.
- `tests/themeMatrixRain.test.ts`: unchanged and green on the `canvasLoop` version.
- `tests/themeEditor.test.ts`: `Background animation` options in the order of B22 item 8 plus the four new ones.

**Mutation (58a):** in `applyRecipe`, drop the `fontAssistant` mapping (keep the palette's own value). `tests/themeRecipe.test.ts` "accent and same"
fails (`fontAssistant` stays `Georgia...` for a Claude base with `same`). Named per part as well: 58b: remove the `high-contrast` floor of 7 in
`checkAccent` → the high-contrast test fails; 58c: change the vignette `55%` to `65%` → `themeFxCss` fails; 58d: make `stepLife` survive on 4
neighbours → the blinker test fails.

## Smoke

Each part, after `npm test`, `npm run typecheck`, `npm run build`:

```
S=$(mktemp -d) && CLAUNES_HOME=$S/home CLAUNES_FAKE_SDK=1 scripts/smoke.sh
```

- 58a: in the test copy, set each of the 14 built-in themes through `settings.update` (via `scripts/eval-window.mjs`) and read
  `getComputedStyle(document.documentElement)` vars and `document.documentElement.dataset`: vars equal the values before the change (record the 58a-base
  output first on the old build, then diff: empty diff), `data-fx-*` as B3/B4.
- 58b: run `scripts/probe-theme-fonts.mjs` against the test copy (B8) and record it. Then create a custom theme with base `nord`, accent `#ff79c6`,
  `fontUi: 'avenir-next'` via `settings.update`; restart with `SMOKE_RESTART=<pid>`; read the URL (`location.search` has `recipe=`), `data-theme='custom'`
  and `--font-ui` starting with `"Avenir Next"` before any IPC answer (eval at first load). `app-settings.json` in `$S/home` has both new keys.
- 58c: set a recipe with grain, vignette, neon, `corners: 'sharp'`; `getComputedStyle(document.querySelector('#root'), '::after').zIndex` is `8999`;
  `.button` border-radius `0px`.
- 58d: set `backdrop: 'life'` and others; the sidebar holds `.theme-backdrop canvas`; with `themeAnimations: false` no rAF is scheduled (the frame
  counter stays still over 2 s).

Never touches `~/.claude`, a real account, `/Applications` or the running app.

### Manual steps for waldo (not blocking)

- M1 (58b): edit a theme in a visible test copy; check the live preview, Cancel, leaving Settings, and the pencil on hover.
- M2 (58c, 58d): look at grain, vignette, neon, Round and Sharp on a few bases; measure each new animation with Activity Monitor on a visible test copy
  over 60 s, ≤ 5 % of one core (decision 233); over budget comes back as a fix.

## Files

- 58a owns `src/shared/themeRecipe.ts`, `tests/themeRecipe.test.ts`; edits `themes.ts` (nothing removed; at most an export of the font constants),
  `runtime.ts`, `effects.css`, `motion.css` (sweep selector), `ThemeBackdrop.tsx`, `theme/ifacto/ifacto.css` (two selectors), and the four tests named
  in the frontmatter.
- 58b owns `src/shared/{customThemes,themeContrast}.ts`, `src/renderer/src/theme/{ThemeEditor.tsx,editor.css}`, `tests/{customThemes,themeEditor}.test.ts`,
  `scripts/probe-theme-fonts.mjs`; edits `contracts.ts` (two fields, add-only), `themeRecipe.ts` (`recipeFromSearch`, and dropping a MISSING font of B8),
  `store.ts`, `validate.ts`, `ipc/settings.ts` (B18), `index.ts` and `git/diffWindow.ts` (B19 query), `runtime.ts`, `ThemeCard.tsx`, `theme.css`, the tests named, `docs/SDK-FACTS.md` (B8).
- 58c owns `src/renderer/src/theme/fx.css`, `tests/themeFxCss.test.ts`; edits `runtime.ts` (one import), `ThemeEditor.tsx` (B16), `ifacto.css` (B14).
- 58d owns `src/renderer/src/theme/backdrops/**` (`canvasLoop.ts`, `starfield.ts`, `constellation.ts`, `life.ts`, `aurora.css`), `tests/themeBackdrops.test.ts`;
  edits `ThemeBackdrop.tsx`, `matrixRain.ts` (onto `canvasLoop`), `motion.css` (none expected; listed in case the grid moves), `ThemeEditor.tsx`,
  `themeRecipe.ts` (`BackdropId`), the tests named.
- Every part: its `STATUS.md` row, README (the theme section names custom themes and the new effects), `docs/slices/README.md` row.

Parts run in order a → b → c → d; never two at once (shared `runtime.ts`, `ThemeEditor.tsx`, `themeRecipe.ts`).

## Done when

Per part: tests and typecheck and build pass, smoke as above, README updated, `STATUS.md` row `done`, `claunes-reviewer` returns LAND, then landed on
main with `Slice 58x: <title>` in the commit title.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (B8 font probe is step 1 of 58b)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
