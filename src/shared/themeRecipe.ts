/**
 * Slice 58a (decisions 513-538): every theme is a recipe: a base palette plus fonts and effect switches.
 * The built-in themes are recipes too and must look exactly as before (`applyRecipe(resolvePalette(id), BUILTIN_RECIPES[id])` equals the palette).
 * Pure; imported by main and the renderer.
 */
import { FONT_ANDALE, FONT_MENLO, FONT_MONO, FONT_POPPINS, FONT_SERIF, FONT_UI, THEMES, isThemeId, type Palette, type ThemeId } from './themes'

export type UiFontId =
  | 'system' | 'sf-rounded' | 'avenir-next' | 'helvetica-neue' | 'gill-sans' | 'futura' | 'optima' | 'poppins' | 'georgia'
  | 'new-york' | 'iowan' | 'baskerville' | 'palatino' | 'didot' | 'american-typewriter' | 'chalkboard' | 'copperplate' | 'sf-mono' | 'menlo' | 'andale'
export type MonoFontId = 'sf-mono' | 'menlo' | 'monaco' | 'andale' | 'courier-new'
export type GlowFx = 'off' | 'soft' | 'wide'
export type CornerFx = 'sharp' | 'default' | 'pills' | 'round'
export type BackdropId = 'none' | 'rain' | 'grid' | 'aurora' | 'starfield' | 'constellation' | 'life'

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

/** B6: interface and reply fonts, in the order the editor shows them. */
export const UI_FONTS: readonly { id: UiFontId; name: string; stack: string }[] = [
  { id: 'system', name: 'System', stack: FONT_UI },
  { id: 'sf-rounded', name: 'SF Rounded', stack: 'ui-rounded, "SF Pro Rounded", -apple-system, sans-serif' },
  { id: 'avenir-next', name: 'Avenir Next', stack: '"Avenir Next", -apple-system, sans-serif' },
  { id: 'helvetica-neue', name: 'Helvetica Neue', stack: '"Helvetica Neue", Helvetica, sans-serif' },
  { id: 'gill-sans', name: 'Gill Sans', stack: '"Gill Sans", -apple-system, sans-serif' },
  { id: 'futura', name: 'Futura', stack: 'Futura, -apple-system, sans-serif' },
  { id: 'optima', name: 'Optima', stack: 'Optima, -apple-system, sans-serif' },
  { id: 'poppins', name: 'Poppins', stack: FONT_POPPINS },
  { id: 'georgia', name: 'Georgia', stack: FONT_SERIF },
  { id: 'new-york', name: 'New York', stack: 'ui-serif, "New York", Georgia, serif' },
  { id: 'iowan', name: 'Iowan Old Style', stack: '"Iowan Old Style", Georgia, serif' },
  { id: 'baskerville', name: 'Baskerville', stack: 'Baskerville, Georgia, serif' },
  { id: 'palatino', name: 'Palatino', stack: 'Palatino, Georgia, serif' },
  { id: 'didot', name: 'Didot', stack: 'Didot, Georgia, serif' },
  { id: 'american-typewriter', name: 'American Typewriter', stack: '"American Typewriter", Menlo, monospace' },
  { id: 'chalkboard', name: 'Chalkboard SE', stack: '"Chalkboard SE", -apple-system, sans-serif' },
  { id: 'copperplate', name: 'Copperplate', stack: 'Copperplate, -apple-system, sans-serif' },
  { id: 'sf-mono', name: 'SF Mono', stack: FONT_MONO },
  { id: 'menlo', name: 'Menlo', stack: FONT_MENLO },
  { id: 'andale', name: 'Andale Mono', stack: FONT_ANDALE }
]

/**
 * B8 (probe of 2026-11-09, `scripts/probe-theme-fonts.mjs`, docs/SDK-FACTS.md "macOS fonts in Chromium"): Chromium of Electron 45 resolves neither `ui-rounded` nor
 * `ui-serif` nor "SF Pro Rounded" nor "New York", so these two would show the fallback under the name of another font. They stay in `UI_FONTS` (a stored
 * recipe, the type and the 58a tests still know them) but the editor does not offer them.
 */
export const MISSING_UI_FONTS: readonly UiFontId[] = ['sf-rounded', 'new-york']

/** What the editor offers for the interface and reply fonts: `UI_FONTS` without the MISSING ones, in B6 order. */
export const EDITOR_UI_FONTS: readonly { id: UiFontId; name: string; stack: string }[] = UI_FONTS.filter((f) => !MISSING_UI_FONTS.includes(f.id))

/** B6: code and terminal fonts. */
export const MONO_FONTS: readonly { id: MonoFontId; name: string; stack: string }[] = [
  { id: 'sf-mono', name: 'SF Mono', stack: FONT_MONO },
  { id: 'menlo', name: 'Menlo', stack: FONT_MENLO },
  { id: 'monaco', name: 'Monaco', stack: 'Monaco, Menlo, monospace' },
  { id: 'andale', name: 'Andale Mono', stack: FONT_ANDALE },
  { id: 'courier-new', name: 'Courier New', stack: '"Courier New", Menlo, monospace' }
]

const DEFAULT_RECIPE: Omit<ThemeRecipe, 'base'> = {
  accent: null,
  fontUi: 'system',
  fontAssistant: 'same',
  fontMono: 'sf-mono',
  glow: 'off',
  glass: false,
  scanlines: false,
  grain: false,
  vignette: false,
  neon: false,
  corners: 'default',
  backdrop: 'none',
  sweep: false
}

const DIFFERENCES: Partial<Record<ThemeId, Partial<ThemeRecipe>>> = {
  claude: { fontAssistant: 'georgia' },
  ifacto: { fontUi: 'poppins', corners: 'pills' },
  matrix: { fontUi: 'menlo', fontMono: 'menlo', glow: 'soft', backdrop: 'rain' },
  'terminal-80s': { fontUi: 'andale', fontMono: 'andale', glow: 'soft', scanlines: true, sweep: true },
  'terminal-tomorrow': { fontUi: 'sf-mono', glow: 'wide', glass: true, backdrop: 'grid' }
}

/** B3: one recipe per built-in theme; `base` is its own id. */
export const BUILTIN_RECIPES: Readonly<Record<ThemeId, ThemeRecipe>> = Object.fromEntries(
  THEMES.map(({ id }) => [id, Object.freeze({ ...DEFAULT_RECIPE, base: id, ...DIFFERENCES[id] })])
) as Record<ThemeId, ThemeRecipe>

const uiStack = (id: UiFontId): string => (UI_FONTS.find((f) => f.id === id) ?? UI_FONTS[0]!).stack
const monoStack = (id: MonoFontId): string => (MONO_FONTS.find((f) => f.id === id) ?? MONO_FONTS[0]!).stack

/** B2: a new palette with the recipe's accent and fonts; the input is not changed. */
export function applyRecipe(palette: Palette, recipe: ThemeRecipe): Palette {
  return {
    ...palette,
    accent: recipe.accent ?? palette.accent,
    fontUi: uiStack(recipe.fontUi),
    fontMono: monoStack(recipe.fontMono),
    fontAssistant: recipe.fontAssistant === 'same' ? 'inherit' : uiStack(recipe.fontAssistant)
  }
}

const onOff = (value: boolean): 'on' | 'off' => (value ? 'on' : 'off')

/** B4: the `dataset` keys the runtime writes next to `data-theme` (the DOM gets `data-fx-glow` and so on). Always all eight. */
export function fxAttributes(
  recipe: ThemeRecipe
): Record<'fxGlow' | 'fxGlass' | 'fxScanlines' | 'fxGrain' | 'fxVignette' | 'fxNeon' | 'fxSweep' | 'fxCorners', string> {
  return {
    fxGlow: recipe.glow,
    fxGlass: onOff(recipe.glass),
    fxScanlines: onOff(recipe.scanlines),
    fxGrain: onOff(recipe.grain),
    fxVignette: onOff(recipe.vignette),
    fxNeon: onOff(recipe.neon),
    fxSweep: onOff(recipe.sweep),
    fxCorners: recipe.corners
  }
}

const KEYS = ['base', 'accent', 'fontUi', 'fontAssistant', 'fontMono', 'glow', 'glass', 'scanlines', 'grain', 'vignette', 'neon', 'corners', 'backdrop', 'sweep'] as const
const GLOWS: readonly string[] = ['off', 'soft', 'wide']
const CORNERS: readonly string[] = ['sharp', 'default', 'pills', 'round']
const BACKDROPS: readonly string[] = ['none', 'rain', 'grid', 'aurora', 'starfield', 'constellation', 'life']

/** B10: every key of `ThemeRecipe`, each with a value of its union, and no other key; anything else gives null. */
export function parseRecipe(raw: unknown): ThemeRecipe | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const keys = Object.keys(r)
  if (keys.length !== KEYS.length || !KEYS.every((k) => k in r)) return null
  const uiIds = UI_FONTS.map((f) => f.id as string)
  const monoIds = MONO_FONTS.map((f) => f.id as string)
  const isBool = (v: unknown): v is boolean => typeof v === 'boolean'
  if (!isThemeId(r['base'])) return null
  if (r['accent'] !== null && !(typeof r['accent'] === 'string' && /^#[0-9a-f]{6}$/.test(r['accent']))) return null
  if (typeof r['fontUi'] !== 'string' || !uiIds.includes(r['fontUi'])) return null
  if (typeof r['fontAssistant'] !== 'string' || !(r['fontAssistant'] === 'same' || uiIds.includes(r['fontAssistant']))) return null
  if (typeof r['fontMono'] !== 'string' || !monoIds.includes(r['fontMono'])) return null
  if (typeof r['glow'] !== 'string' || !GLOWS.includes(r['glow'])) return null
  if (typeof r['corners'] !== 'string' || !CORNERS.includes(r['corners'])) return null
  if (typeof r['backdrop'] !== 'string' || !BACKDROPS.includes(r['backdrop'])) return null
  if (![r['glass'], r['scanlines'], r['grain'], r['vignette'], r['neon'], r['sweep']].every(isBool)) return null
  return {
    base: r['base'],
    accent: r['accent'] as string | null,
    fontUi: r['fontUi'] as UiFontId,
    fontAssistant: r['fontAssistant'] as UiFontId | 'same',
    fontMono: r['fontMono'] as MonoFontId,
    glow: r['glow'] as GlowFx,
    glass: r['glass'] as boolean,
    scanlines: r['scanlines'] as boolean,
    grain: r['grain'] as boolean,
    vignette: r['vignette'] as boolean,
    neon: r['neon'] as boolean,
    corners: r['corners'] as CornerFx,
    backdrop: r['backdrop'] as BackdropId,
    sweep: r['sweep'] as boolean
  }
}

/** B19: the recipe main put on the page address for a custom theme (`recipe=<json>`), or null when it is missing or invalid. */
export function recipeFromSearch(search: string): ThemeRecipe | null {
  try {
    const value = new URLSearchParams(search).get('recipe')
    return value === null ? null : parseRecipe(JSON.parse(value))
  } catch {
    return null
  }
}
