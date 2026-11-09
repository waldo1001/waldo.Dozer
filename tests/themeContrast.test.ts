import { describe, expect, it } from 'vitest'
import { PALETTES } from '../src/shared/themes'
import { BUILTIN_RECIPES } from '../src/shared/themeRecipe'
import { checkAccent, contrast, contrastPairs } from '../src/shared/themeContrast'

const floorOf = (name: string): number => (name.startsWith('highContrast') ? 7 : 4.5)

describe('theme contrast (slice 37a/37b B4)', () => {
  it('computes WCAG contrast correctly', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrast('#ad4b29', '#faf9f5')).toBeGreaterThan(5.2)
  })

  it('37b: all 15 palettes are covered, 7:1 for both high-contrast ones and 4.5:1 for the rest', () => {
    expect(Object.keys(PALETTES).sort()).toEqual(
      ['light', 'dark', 'claudeLight', 'claudeDark', 'highContrastLight', 'highContrastDark', 'nightShift', 'solarizedLight', 'solarizedDark', 'nord', 'dracula', 'matrix', 'eighties', 'tomorrow', 'ifacto'].sort()
    )
    expect(floorOf('highContrastLight')).toBe(7)
    expect(floorOf('highContrastDark')).toBe(7)
    expect(floorOf('matrix')).toBe(4.5)
    // Every palette has all B4 pairs: 7 + 5 + 12 + 1 + 3 + 4 + 7 = 39.
    for (const [name, palette] of Object.entries(PALETTES)) expect(contrastPairs(palette), name).toHaveLength(39)
  })

  for (const [name, palette] of Object.entries(PALETTES)) {
    it(`every pair of ${name} is at least its floor`, () => {
      const floor = floorOf(name)
      const failures = contrastPairs(palette)
        .map(([label, fg, bg]) => ({ label, value: contrast(fg, bg) }))
        .filter((r) => r.value < floor)
        .map((r) => `${name}: ${r.label} is ${r.value.toFixed(2)}:1, floor ${floor}`)
      expect(failures).toEqual([])
    })
  }
})

describe('checkAccent (slice 58b B23)', () => {
  it('a recipe without an accent passes on every built-in base, with its lowest ratio', () => {
    for (const recipe of Object.values(BUILTIN_RECIPES)) {
      const result = checkAccent(recipe)
      expect(result.ok, recipe.base).toBe(true)
      if (result.ok) expect(result.lowest).toBeGreaterThanOrEqual(recipe.base === 'high-contrast' ? 7 : 4.5)
    }
  })

  it('yellow on light fails with an accent pair and the floor 4.5', () => {
    const result = checkAccent({ ...BUILTIN_RECIPES.light, accent: '#ffff00' })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.label.startsWith('accent on')).toBe(true)
      expect(result.floor).toBe(4.5)
      expect(result.ratio).toBeLessThan(4.5)
    }
  })

  it('an accent that passes the light palette of Claude but fails the dark one is refused (both palettes are checked)', () => {
    expect(checkAccent({ ...BUILTIN_RECIPES.light, accent: '#2a2a7a' }).ok).toBe(true)
    expect(checkAccent({ ...BUILTIN_RECIPES.dark, accent: '#2a2a7a' }).ok).toBe(false)
    const result = checkAccent({ ...BUILTIN_RECIPES.claude, accent: '#2a2a7a' })
    expect(result.ok).toBe(false)
  })

  it('on high-contrast the floor is 7 (and it is reported as such)', () => {
    const result = checkAccent({ ...BUILTIN_RECIPES['high-contrast'], accent: '#686868' })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.floor).toBe(7)
      expect(result.ratio).toBeLessThan(7)
    }
    // the dark palette of the same base is checked too: a dark-theme accent fails on the light high-contrast palette
    expect(checkAccent({ ...BUILTIN_RECIPES['high-contrast'], accent: '#7fb8ff' }).ok).toBe(false)
  })
})
