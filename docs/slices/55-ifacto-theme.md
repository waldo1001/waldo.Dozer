---
slice: 55
title: iFacto theme
parts: 55
depends: 37
owns.55: src/renderer/src/theme/ifacto/**, tests/themeIfacto.test.ts
edits.55: src/shared/themes.ts, src/renderer/src/theme/runtime.ts, src/renderer/src/theme/ThemeCard.tsx, src/renderer/src/shell/Layout.tsx, src/renderer/src/env.d.ts, tests/themeRegistry.test.ts, tests/themeContrast.test.ts, tests/themeCard.test.ts, README.md
---

# Slice 55: iFacto theme

**Released by waldo 2026-11-08 (decisions 473-484, P1-P12 in order).** `now`. Depends on: 37 (the theme engine; all three parts done). Decisions: 205-237 and 250-252 (the theme engine), 473-484 (P1-P12
below). Owns: `src/renderer/src/theme/ifacto/**`, `tests/themeIfacto.test.ts`. Renderer and shared only; no main-process change, no IPC, the preload stays frozen.

## Goal

waldo picks **iFacto** on the Settings theme card and the whole app takes the look of https://www.ifacto.be/nl. That means the near-black background, the brand
green `#3baf5a`, the Poppins font, pill-shaped buttons and the iFacto wordmark at the top of the sidebar. The theme tile shows the wordmark instead
of a name.

Out of scope: a light iFacto palette (P2), 16px card corners, the green card shadow, the site's corner glow backdrop and its 4px focus ring (P4), any
animation, any network call (fonts and logo are files inside the app), changing any other theme, a theme entry in Cmd+K or the menu (decision 218).

**Amends decision 216** for this one theme: Poppins is bundled (P1). No other theme gets a bundled font, and nothing is ever loaded from the web.

## Verified against the code (2026-11-08, c941e5f)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Themes are a pure registry: `ThemeId` union, `PALETTES`, `THEMES` list, `resolvePalette` switch | `src/shared/themes.ts:6-19, 187-202, 204-219, 228-257` | Add `'ifacto'` in all four places |
| `palette(scheme, core, code, ansi, fonts)` builds a palette; fonts default to system UI and `ui-monospace`, `fontAssistant` `inherit` | `src/shared/themes.ts:52-65` | One `palette(...)` call with `{ fontUi: FONT_POPPINS }` |
| Saved setting is validated only through `isThemeId`, which reads `THEMES` | `src/main/appSettings/store.ts:29`; `src/main/appSettings/validate.ts:12`; `src/shared/themes.ts:223-225` | No change in main: `ifacto` becomes valid by being in `THEMES` |
| First frame colour comes from `windowBackground(id)` = palette `bg` | `src/shared/themes.ts:271-273` | `#040404` from the first frame, no main change |
| Runtime sets `data-theme=<id>` on `documentElement` and imports the theme CSS files | `src/renderer/src/theme/runtime.ts:1-2, 34-36` | `ifacto.css` imported there; all rules scope by `html[data-theme='ifacto']` |
| `.button` has `border-radius: 8px`; `.button.primary` uses `var(--accent)` background and `var(--bg)` text; hover mixes 88 % with `#000` | `src/renderer/src/styles.css:398-420` | Primary text is `#040404` on green, as on the site; the theme overrides radius, weight and hover |
| `tests/themeCss.test.ts` walks every `.css` under `src/renderer/src` and fails on any `#hex`, `rgb(`, `rgba(`, `hsl(` outside its allowlist | `tests/themeCss.test.ts:1-12`; spec 37 B5 | `ifacto.css` holds no colour literal; the hover mixes with `var(--text)` |
| Sidebar markup: `aside.sidebar` > `ThemeBackdrop`, `div.drag-strip`, test-copy banner, `Sidebar` | `src/renderer/src/shell/Layout.tsx:57-65` | The logo goes inside the sidebar's `drag-strip` |
| `.drag-strip` is 38px high and `-webkit-app-region: drag` | `src/renderer/src/styles.css:65-69` | An 18px logo fits; it must not take pointer events |
| Sidebar width 200-400px, default 260 | `src/renderer/src/shell/sidebarWidth.ts:1-3` | 63px logo + 12px margin stays clear of the traffic lights at 200px |
| Tile renders `{t.name}` in `.theme-name`, styled by inline `--t-*` vars | `src/renderer/src/theme/ThemeCard.tsx:28-53` | `ifacto` tile renders the logo in `.theme-name` instead of the text |
| `tests/themeCard.test.ts` test 16 finds each tile by `>${name}` and checks order | `tests/themeCard.test.ts:13-20` | For `iFacto` it must look for `aria-label="iFacto"` instead |
| `tests/themeRegistry.test.ts` test 1 lists all 13 ids and names in order | `tests/themeRegistry.test.ts:5-6` | Becomes 14, `ifacto` after `claude` |
| `tests/themeContrast.test.ts` lists all palette keys, and checks 39 pairs per palette over `Object.entries(PALETTES)` | `tests/themeContrast.test.ts:52-64` | Add `ifacto` to the key list; its pairs are then checked at 4.5:1 |
| Proposed palette passes every B4 pair of spec 37; lowest is 5.27:1 | scratch script `/tmp/ifacto-contrast/c.mjs`, 2026-11-08 | Values in P5 can be copied as is |
| Renderer only declares `*.css` modules | `src/renderer/src/env.d.ts:1` | Add a `*.svg` declaration |
| Vitest resolves an `.svg` import to a URL string | scratch test importing `resources/icon.svg`, `npx vitest run`, passed 2026-11-08 | `ThemeCardView` stays testable with `renderToStaticMarkup` |
| CSP is `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:` | `src/renderer/index.html:5` | Fonts (via `default-src 'self'`) and the logo load from the app's own files, the same way the JS and CSS bundles do; smoke step 3 proves the font loads in the packaged app |
| Weights used in the app's CSS: 400, 500, 600, 700 (`bold`), and `font-style: italic` | `grep -rn "font-weight\|italic" src/renderer/src --include='*.css'` | Bundle Regular, Italic, Medium, SemiBold, Bold |
| Site facts: Poppins (Google Fonts, weights 200-700); `--bs-primary:#3baf5a`; body `#040404`, text `#fbfbfc`; `--bs-dark:#212427`; `.btn` `border-radius:40px; font-weight:500`; `.btn-primary` `#3baf5a` with `color:#000`, hover `#58bb73` | `curl https://www.ifacto.be/nl` head and `/build/website/app.a73d9ff0.css`, 2026-11-08 | The palette and button rules below |
| Logo `1-ifacto_horizontal_RGB 1.svg`: 6487 bytes, `viewBox="0 0 217 62"`, fills `#3BAF5A` and `#fff`, no `<script>`, no `on*=` attribute; sha256 `d503ca21b220488280411fab72ee7cb87f2f0e97e9da3b9367dbc4e96e8804a6` | `curl` + `shasum -a 256` + `grep`, 2026-11-08 | Copied byte for byte; the test checks the hash |
| Poppins files at google/fonts commit `8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5`, `ofl/poppins/`: Regular 160316, Italic 184544, Medium 158576, SemiBold 157312, Bold 155996 bytes, `OFL.txt` 4385 | `gh api 'repos/google/fonts/commits?path=ofl/poppins&per_page=1'`; `curl -sIL`, 2026-11-08 | Pinned source for the font files |

## Behaviour

### The list (P6; `src/shared/themes.ts`)

B1. `ThemeId` gains `'ifacto'`. `THEMES` gets `{ id: 'ifacto', name: 'iFacto' }` as the 5th entry, right after `claude` and before `high-contrast`. `PALETTES` gets
the key `ifacto`. `resolvePalette` gets `case 'ifacto': return PALETTES.ifacto` and ignores `dark`, because the theme is dark only (P2).

### Palette (P2, P5, P10, P12; `src/shared/themes.ts`)

B2. A new constant `const FONT_POPPINS = '"Poppins", -apple-system, BlinkMacSystemFont, sans-serif'` and:

```ts
const ifacto = palette(
  'dark',
  ['#040404', '#101213', '#212427', '#fbfbfc', '#969696', '#3baf5a', '#f0837a', '#ffc107', '#3baf5a', '#ffac2e', '#0dcaf0'],
  ['#3baf5a', '#7fd497', '#ffac2e', '#a8e0b5', '#0dcaf0', '#969696', '#ffd166'],
  '#212427 #f0837a #3baf5a #ffc107 #4ea8de #c792ea #0dcaf0 #e6e6e6 #6c757d #f4a59c #58bb73 #ffd54f #7cc4f0 #ddb3f5 #5cdcf5 #fbfbfc',
  { fontUi: FONT_POPPINS }
)
```

The order is the existing `Core`, `Code` and ANSI order. `fontMono` stays `ui-monospace, SFMono-Regular, Menlo, monospace`, so code and the terminal stay monospace. `fontAssistant` stays `inherit`, so Claude's replies are in Poppins too (P10).

### Font files (P1, P10; `src/renderer/src/theme/ifacto/fonts/`)

B3. The coder downloads, during coding and never from the app, these six files from
`https://raw.githubusercontent.com/google/fonts/8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5/ofl/poppins/<file>` into
`src/renderer/src/theme/ifacto/fonts/<file>`: `Poppins-Regular.ttf`, `Poppins-Italic.ttf`, `Poppins-Medium.ttf`, `Poppins-SemiBold.ttf`, `Poppins-Bold.ttf`,
`OFL.txt`. Each byte count must match the table above. The coder writes the sha256 of each into `src/renderer/src/theme/ifacto/NOTICE.md` (B7).

### Logo (P3, P7, P8, P9; `src/renderer/src/theme/ifacto/`)

B4. `ifacto-logo.svg`: a byte-exact copy of `https://www.ifacto.be/uploads/media/logo/01/1-ifacto_horizontal_RGB%201.svg?v=1-0`, sha256
`d503ca21b220488280411fab72ee7cb87f2f0e97e9da3b9367dbc4e96e8804a6`. It is never edited. If the download no longer matches the hash, stop and report it; do not
take another version.

B5. `IfactoLogo.tsx`:

```tsx
import logoUrl from './ifacto-logo.svg'
export function IfactoLogo({ className, alt }: { className: string; alt: string }): React.JSX.Element {
  return <img className={className} src={logoUrl} alt={alt} draggable={false} />
}
```

- **Sidebar** (`src/renderer/src/shell/Layout.tsx`): the sidebar's `<div className="drag-strip" />` (line 59, not the one in `.detail`) becomes
  `<div className="drag-strip"><IfactoLogo className="sidebar-logo" alt="" /></div>`. It is always rendered, and CSS shows it only under the iFacto theme
  (B6), so it needs no theme subscription. `alt=""` because it is decorative there.
- **Tile** (`src/renderer/src/theme/ThemeCard.tsx`, `ThemeCardView`): for `t.id === 'ifacto'` the button gets `aria-label={t.name}`, and inside
  `.theme-name` it renders `<IfactoLogo className="theme-logo" alt="" />` in place of `{t.name}`. The ` ✓` keeps its place after it when selected. Every other tile is unchanged.

### CSS (P4, P9, P12; `src/renderer/src/theme/ifacto/ifacto.css`, imported in `runtime.ts`)

B6. `runtime.ts` adds `import './ifacto/ifacto.css'` after `import './motion.css'`. The file holds exactly these rules (comments allowed), with no colour literal:

```css
@font-face { font-family: 'Poppins'; font-style: normal; font-weight: 400; font-display: block; src: url('./fonts/Poppins-Regular.ttf') format('truetype'); }
@font-face { font-family: 'Poppins'; font-style: italic; font-weight: 400; font-display: block; src: url('./fonts/Poppins-Italic.ttf') format('truetype'); }
@font-face { font-family: 'Poppins'; font-style: normal; font-weight: 500; font-display: block; src: url('./fonts/Poppins-Medium.ttf') format('truetype'); }
@font-face { font-family: 'Poppins'; font-style: normal; font-weight: 600; font-display: block; src: url('./fonts/Poppins-SemiBold.ttf') format('truetype'); }
@font-face { font-family: 'Poppins'; font-style: normal; font-weight: 700; font-display: block; src: url('./fonts/Poppins-Bold.ttf') format('truetype'); }

html[data-theme='ifacto'] .button { border-radius: 999px; font-weight: 500; }
html[data-theme='ifacto'] .button.primary:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 85%, var(--text)); }

.sidebar-logo { display: none; }
html[data-theme='ifacto'] .sidebar > .drag-strip { display: flex; align-items: center; justify-content: flex-end; padding-right: 12px; }
html[data-theme='ifacto'] .sidebar-logo { display: block; height: 18px; width: auto; pointer-events: none; }

.theme-logo { display: block; height: 18px; width: auto; }
```

Button padding and size stay as they are (P12). No `text-shadow`, `box-shadow`, `animation` or `@keyframes` (P4).

### Licence note (P8; `README.md`, `NOTICE.md`)

B7. `src/renderer/src/theme/ifacto/NOTICE.md` holds the source URL and sha256 of the logo and of each font file, plus these two lines, word for word:
`The iFacto name and logo are trademarks of iFacto, not covered by the MIT licence.` and `Poppins: SIL Open Font License 1.1, see fonts/OFL.txt.`
`README.md`'s theme section names the new theme (`iFacto: the look of ifacto.be, with Poppins and the iFacto logo`) and carries the same two lines.
The untracked `LICENSE` file is not touched.

## Interfaces

```ts
// src/shared/themes.ts (add-only)
export type ThemeId = /* existing */ | 'ifacto'
// PALETTES gains: ifacto

// src/renderer/src/theme/ifacto/IfactoLogo.tsx
export function IfactoLogo(props: { className: string; alt: string }): React.JSX.Element

// src/renderer/src/env.d.ts (add)
declare module '*.svg' {
  const url: string
  export default url
}
```

## Decisions

Follows 205-237 and 250-252 (the theme engine), with 216 amended by P1. Waldo's answers of 2026-11-08, numbered 473-484 at release (P1 = 473 ... P12 = 484):

- **P1 Font:** Poppins is bundled in the app (Regular, Italic, Medium, SemiBold, Bold, TTF, with `OFL.txt`) and loaded locally through `@font-face`. It is never fetched from Google. This amends decision 216 for the iFacto theme only.
- **P2 Light/dark:** dark only, one fixed palette like the site. No light iFacto palette.
- **P3 Logo:** shown at the top of the sidebar and on the theme tile. Not on Home.
- **P4 Styling:** pill buttons only. No 16px cards, green card shadow, corner glow backdrop or green focus ring.
- **P5 Palette:** bg `#040404`, sidebarBg `#101213`, surface `#212427`, text `#fbfbfc`, muted `#969696`, ok `#3baf5a`, failed `#f0837a`, warn `#ffc107`, accent `#3baf5a`, toolSkill `#ffac2e`, toolMcp `#0dcaf0`; code keyword `#3baf5a`, title `#7fd497`, literal `#ffac2e`, string `#a8e0b5`, builtin `#0dcaf0`, comment `#969696`, name `#ffd166`.
- **P6 Name and place:** id `ifacto`, name `iFacto`, 5th in the list right after Claude.
- **P7 Tile:** the logo replaces the name, the button keeps `aria-label="iFacto"`, and ` ✓` follows the logo when selected.
- **P8 Trademark:** the logo SVG is committed, with a note in the README and `NOTICE.md` saying it is iFacto's trademark and not covered by the MIT licence.
- **P9 Sidebar logo spot:** inside the existing 38px drag strip, right-aligned with a 12px margin, 18px high. No click action, and the strip stays draggable.
- **P10 Poppins reach:** the whole UI including Claude's replies. Code, the terminal and other monospace text stay `ui-monospace`.
- **P11 Parts:** one part.
- **P12 Details:** the ANSI set in B2; buttons under the theme get a 999px radius and weight 500, and primary hover becomes `color-mix(in srgb, var(--accent) 85%, var(--text))`. Padding is unchanged. The README text is as in B7.

## Tests (Red first)

- `tests/themeIfacto.test.ts`: `resolvePalette('ifacto', false)` and `resolvePalette('ifacto', true)` are both `PALETTES.ifacto`. Its `scheme` is `dark`, and its 11 core values, 7 code values and 16 ANSI values equal B2 in order.
- `tests/themeIfacto.test.ts`: `PALETTES.ifacto.fontUi` is `"Poppins", -apple-system, BlinkMacSystemFont, sans-serif`; `fontMono` is `ui-monospace, SFMono-Regular, Menlo, monospace`; `fontAssistant` is `inherit`.
- `tests/themeIfacto.test.ts`: `windowBackground('ifacto', false)` is `#040404`, and `isThemeId('ifacto')` is true.
- `tests/themeIfacto.test.ts`: read `theme/ifacto/ifacto.css`, strip comments. It has exactly 5 `@font-face` blocks, all `font-family: 'Poppins'`, with (style, weight, file) = (normal, 400, Regular), (italic, 400, Italic), (normal, 500, Medium), (normal, 600, SemiBold), (normal, 700, Bold). Each `url('./fonts/…')` file exists, and its first 4 bytes are `00 01 00 00`.
- `tests/themeIfacto.test.ts`: in `ifacto.css`, every block that is neither `@font-face` nor `.sidebar-logo` nor `.theme-logo` has a selector starting with `html[data-theme='ifacto']`. The `.button` block holds `border-radius: 999px` and `font-weight: 500`, and no block contains `shadow`, `animation` or `@keyframes`.
- `tests/themeIfacto.test.ts`: `fonts/` holds the five TTFs and `OFL.txt` with the byte counts of the verification table.
- `tests/themeIfacto.test.ts`: `ifacto-logo.svg` has sha256 `d503ca21b220488280411fab72ee7cb87f2f0e97e9da3b9367dbc4e96e8804a6`, and it contains neither `<script` nor a match of `/\son[a-z]+=/i`.
- `tests/themeIfacto.test.ts`: `NOTICE.md` contains both literal lines of B7.
- `tests/themeIfacto.test.ts`: read `runtime.ts`; it contains `import './ifacto/ifacto.css'`. Read `shell/Layout.tsx`; it contains `<IfactoLogo className="sidebar-logo" alt="" />` inside the `.sidebar` `drag-strip`.
- `tests/themeRegistry.test.ts` test 1: 14 ids and names, `['ifacto', 'iFacto']` 5th, between `claude` and `high-contrast`.
- `tests/themeContrast.test.ts`: the palette key list includes `ifacto`; `ifacto` gets floor 4.5, and every one of its 39 pairs passes.
- `tests/themeCard.test.ts` test 16: 14 tiles. The order check finds `iFacto` by `aria-label="iFacto"` and the others by `>${name}` as today. New: the `ifacto` tile holds `class="theme-logo"` and an `<img`, and the text `>iFacto<` does not occur. With `theme: 'ifacto'`, ` ✓` appears once, after the logo inside that tile.
- `tests/themeCard.test.ts` test 19: `13 tiles` becomes `14 tiles` (`THEMES.length`); the rest is unchanged.

**Mutation:** remove `case 'ifacto'` from `resolvePalette`, so `ifacto` falls through to System. The first test of `tests/themeIfacto.test.ts` must fail.

## Smoke

Always a test copy, a scratch home, and the fake SDK where a session is needed. Never the running app.

```
H=/tmp/claunes-55-smoke; mkdir -p "$H"     # Each Bash call is a new shell: export does not carry over.
scripts/build-app-copy.sh --adhoc     # prints the bundle path
CLAUNES_HOME="$H" SMOKE_APP="<printed bundle path>" SMOKE_KEEP=1 scripts/smoke.sh 9341
E() { node scripts/eval-window.mjs 9341 "$1"; }
V='getComputedStyle(document.documentElement)'
```

1. `E "window.claunes.settings.update({theme:'ifacto'}).then(()=>[$V.getPropertyValue('--bg').trim(),$V.getPropertyValue('--accent').trim(),document.documentElement.dataset.theme].join(' '))"`: `#040404 #3baf5a ifacto`. `$H/app-settings.json` holds `"theme": "ifacto"`.
2. `E "getComputedStyle(document.body).fontFamily"` starts with `"Poppins"`.
3. `E "document.fonts.ready.then(()=>[document.fonts.check('400 14px Poppins'),document.fonts.check('500 14px Poppins'),document.fonts.check('600 14px Poppins'),document.fonts.check('700 14px Poppins')].join(' '))"`: `true true true true`. Then `E "[...document.fonts].filter(f=>f.family.includes('Poppins')&&f.status==='loaded').length"` is at least 1, which proves the font loads from the packaged `file://` app under the CSP.
4. `E "(()=>{const i=document.querySelector('.sidebar > .drag-strip .sidebar-logo');const r=i.getBoundingClientRect();return [getComputedStyle(i).display,Math.round(r.height),i.complete&&i.naturalWidth>0].join(' ')})()"`: `block 18 true`.
5. `E "getComputedStyle(document.querySelector('.button')).borderRadius"`: `999px`.
6. `E "window.claunes.settings.update({theme:'dark'}).then(()=>getComputedStyle(document.querySelector('.sidebar-logo')).display)"`: `none`. With `dark`, `.button` has border-radius `8px`.
7. Restart: `CLAUNES_HOME="$H" SMOKE_RESTART=<pid> SMOKE_APP="<bundle>" SMOKE_KEEP=1 scripts/smoke.sh 9341` after setting `ifacto` again. `E "location.search"` then holds `theme=ifacto`, and step 1's `--bg` is `#040404` with no light flash.
8. Open Settings: the `iFacto` tile holds an `img.theme-logo` with `naturalWidth > 0`.
9. No network: `E "performance.getEntriesByType('resource').filter(e=>!e.name.startsWith('file:')&&!e.name.startsWith('data:')&&!e.name.startsWith('http://localhost')).map(e=>e.name)"` is `[]`.

Stop only this script's pid. Set `CLAUNES_HOME` on the launch command itself.

**Manual steps for waldo** (after landing, not blocking)
- M1: on a visible test copy (`open -n --env CLAUNES_HOME=<scratch> --env CLAUNES_TEST_COPY=1 "<bundle>" --args --user-data-dir=<scratch>/electron-user-data`, from Terminal; the yellow banner shows), pick iFacto and compare with ifacto.be. Check the logo next to the traffic lights at the narrowest sidebar (200px) and say which value to change. A hex change is one edit, and the contrast test guards it.

## Files

Owned: `src/renderer/src/theme/ifacto/{ifacto.css,IfactoLogo.tsx,ifacto-logo.svg,NOTICE.md}`, `src/renderer/src/theme/ifacto/fonts/{Poppins-Regular,Poppins-Italic,Poppins-Medium,Poppins-SemiBold,Poppins-Bold}.ttf`, `src/renderer/src/theme/ifacto/fonts/OFL.txt`, `tests/themeIfacto.test.ts`.

Edits, one concern each:
- `src/shared/themes.ts`: `'ifacto'` in `ThemeId`, `FONT_POPPINS`, the `ifacto` palette, the `PALETTES` key, the `THEMES` row after `claude`, the `resolvePalette` case.
- `src/renderer/src/theme/runtime.ts`: one import line.
- `src/renderer/src/theme/ThemeCard.tsx`: the `ifacto` tile renders `IfactoLogo` and `aria-label` (B5).
- `src/renderer/src/shell/Layout.tsx`: the sidebar's drag strip holds `IfactoLogo` (B5).
- `src/renderer/src/env.d.ts`: the `*.svg` declaration.
- `tests/themeRegistry.test.ts`, `tests/themeContrast.test.ts`, `tests/themeCard.test.ts`: the 14th theme.
- `README.md`, `docs/slices/STATUS.md`, `docs/slices/README.md`: this slice's text and rows only.

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass. The smoke steps pass, and the mutation fails its named test. The README says what a user can now do. The `STATUS.md` row is done, `claunes-reviewer` returns `LAND`, and the slice is landed on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
