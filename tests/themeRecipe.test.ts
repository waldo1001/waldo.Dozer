import { describe, expect, it } from 'vitest'
import { BUILTIN_RECIPES, MONO_FONTS, UI_FONTS, applyRecipe, fxAttributes, parseRecipe, type ThemeRecipe } from '../src/shared/themeRecipe'
import { THEMES, resolvePalette, type ThemeId } from '../src/shared/themes'

/** Slice 58a: every theme is a recipe; built-in recipes are pixel-neutral. */
const DEFAULTS: ThemeRecipe = {
  base: 'system',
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

describe('themeRecipe (slice 58a)', () => {
  it('1. a built-in recipe applied to its own palette changes nothing, for every theme and both macOS modes', () => {
    for (const { id } of THEMES) {
      for (const dark of [false, true]) {
        const recipe = BUILTIN_RECIPES[id]
        expect(applyRecipe(resolvePalette(recipe.base, dark), recipe), `${id} dark=${dark}`).toEqual(resolvePalette(id, dark))
      }
    }
  })

  it('2. accent and same: accent replaced, fontAssistant inherit, the input untouched', () => {
    const input = Object.freeze({ ...resolvePalette('claude', false) })
    expect(input.fontAssistant).toContain('Georgia')
    const out = applyRecipe(input, { ...BUILTIN_RECIPES.claude, accent: '#123456', fontAssistant: 'same' })
    expect(out.accent).toBe('#123456')
    expect(out.fontAssistant).toBe('inherit')
    expect(input.accent).toBe(resolvePalette('claude', false).accent)
    expect(input.fontAssistant).toContain('Georgia')
    expect(out).not.toBe(input)
  })

  it('3. fxAttributes of the 80s recipe', () => {
    expect(fxAttributes(BUILTIN_RECIPES['terminal-80s'])).toEqual({
      fxGlow: 'soft',
      fxGlass: 'off',
      fxScanlines: 'on',
      fxGrain: 'off',
      fxVignette: 'off',
      fxNeon: 'off',
      fxSweep: 'on',
      fxCorners: 'default'
    })
  })

  it('4. BUILTIN_RECIPES has the keys of THEMES and differs from the defaults exactly as B3 lists', () => {
    expect(Object.keys(BUILTIN_RECIPES).sort()).toEqual(THEMES.map((t) => t.id).sort())
    for (const { id } of THEMES) {
      expect(BUILTIN_RECIPES[id], id).toEqual({ ...DEFAULTS, base: id, ...DIFFERENCES[id] })
    }
  })

  it('5. font lists: ids and names in the order of B6, the existing constants as stacks', () => {
    expect(UI_FONTS.map((f) => [f.id, f.name])).toEqual([
      ['system', 'System'],
      ['sf-rounded', 'SF Rounded'],
      ['avenir-next', 'Avenir Next'],
      ['helvetica-neue', 'Helvetica Neue'],
      ['gill-sans', 'Gill Sans'],
      ['futura', 'Futura'],
      ['optima', 'Optima'],
      ['poppins', 'Poppins'],
      ['georgia', 'Georgia'],
      ['new-york', 'New York'],
      ['iowan', 'Iowan Old Style'],
      ['baskerville', 'Baskerville'],
      ['palatino', 'Palatino'],
      ['didot', 'Didot'],
      ['american-typewriter', 'American Typewriter'],
      ['chalkboard', 'Chalkboard SE'],
      ['copperplate', 'Copperplate'],
      ['sf-mono', 'SF Mono'],
      ['menlo', 'Menlo'],
      ['andale', 'Andale Mono']
    ])
    expect(MONO_FONTS.map((f) => [f.id, f.name])).toEqual([
      ['sf-mono', 'SF Mono'],
      ['menlo', 'Menlo'],
      ['monaco', 'Monaco'],
      ['andale', 'Andale Mono'],
      ['courier-new', 'Courier New']
    ])
    const ui = (id: string) => UI_FONTS.find((f) => f.id === id)?.stack
    expect(ui('system')).toBe('-apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", sans-serif')
    expect(ui('sf-mono')).toBe('ui-monospace, SFMono-Regular, Menlo, "Cascadia Mono", Consolas, monospace')
    expect(ui('menlo')).toBe('Menlo, "Cascadia Mono", Consolas, monospace')
    expect(ui('andale')).toBe('"Andale Mono", Menlo, "Cascadia Mono", Consolas, monospace')
    expect(ui('georgia')).toBe('Georgia, "Times New Roman", serif')
    expect(ui('poppins')).toBe('"Poppins", -apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", sans-serif')
    expect(ui('sf-rounded')).toBe('ui-rounded, "SF Pro Rounded", -apple-system, sans-serif')
    expect(ui('new-york')).toBe('ui-serif, "New York", Georgia, serif')
    const mono = (id: string) => MONO_FONTS.find((f) => f.id === id)?.stack
    expect(mono('sf-mono')).toBe(ui('sf-mono'))
    expect(mono('menlo')).toBe(ui('menlo'))
    expect(mono('andale')).toBe(ui('andale'))
    expect(mono('monaco')).toBe('Monaco, Menlo, monospace')
    expect(mono('courier-new')).toBe('"Courier New", Menlo, monospace')
  })

  it('6. parseRecipe accepts every built-in recipe and refuses a missing key, an extra key and bad values', () => {
    for (const { id } of THEMES) expect(parseRecipe(BUILTIN_RECIPES[id]), id).toEqual(BUILTIN_RECIPES[id])
    const good = BUILTIN_RECIPES.nord
    const { accent: _accent, ...missing } = good
    expect(parseRecipe(missing)).toBeNull()
    expect(parseRecipe({ ...good, extra: 1 })).toBeNull()
    expect(parseRecipe({ ...good, accent: '#12345' })).toBeNull()
    expect(parseRecipe({ ...good, accent: '#ABCDEF' })).toBeNull()
    expect(parseRecipe({ ...good, accent: '#abcdef' })).toEqual({ ...good, accent: '#abcdef' })
    expect(parseRecipe({ ...good, base: 'nope' })).toBeNull()
    expect(parseRecipe({ ...good, glow: 'bright' })).toBeNull()
    expect(parseRecipe({ ...good, fontUi: 'comic' })).toBeNull()
    expect(parseRecipe({ ...good, fontAssistant: 'same' })).toEqual(good)
    expect(parseRecipe({ ...good, grain: 'yes' })).toBeNull()
    expect(parseRecipe(null)).toBeNull()
    expect(parseRecipe('x')).toBeNull()
    expect(parseRecipe([])).toBeNull()
  })
})
