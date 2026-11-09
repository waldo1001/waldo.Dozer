import { describe, expect, it } from 'vitest'
import { MAX_CUSTOM_THEMES, firstFreeName, nameTaken, parseCustomTheme, themeQuery, type CustomTheme } from '../src/shared/customThemes'
import { BUILTIN_RECIPES, parseRecipe, recipeFromSearch } from '../src/shared/themeRecipe'

const valid = (over: Partial<CustomTheme> = {}): CustomTheme => ({
  id: 'a1b2c3d4e5f60718',
  name: 'My nord',
  created: '2026-11-09T10:00:00.000Z',
  recipe: { ...BUILTIN_RECIPES.nord, accent: '#ff79c6', fontUi: 'avenir-next' },
  ...over
})

describe('parseCustomTheme (slice 58b B10)', () => {
  it('accepts a valid entry and returns it unchanged', () => {
    expect(parseCustomTheme(valid())).toEqual(valid())
    expect(MAX_CUSTOM_THEMES).toBe(20)
  })

  it('returns null for a bad id, a 41-character or blank name, a bad date and a bad recipe', () => {
    expect(parseCustomTheme(valid({ id: 'ABC' }))).toBeNull()
    expect(parseCustomTheme(valid({ id: 'abcdefg' }))).toBeNull() // 7 characters
    expect(parseCustomTheme(valid({ name: 'x'.repeat(41) }))).toBeNull()
    expect(parseCustomTheme(valid({ name: 'x'.repeat(40) }))).not.toBeNull()
    expect(parseCustomTheme(valid({ name: '   ' }))).toBeNull()
    expect(parseCustomTheme(valid({ created: 'x' }))).toBeNull()
    expect(parseCustomTheme({ ...valid(), recipe: { ...valid().recipe, glow: 'bright' } })).toBeNull()
    expect(parseCustomTheme({ ...valid(), recipe: { ...valid().recipe, extra: 1 } })).toBeNull()
    expect(parseCustomTheme(null)).toBeNull()
    expect(parseCustomTheme('x')).toBeNull()
    expect(parseCustomTheme([])).toBeNull()
  })
})

describe('firstFreeName (slice 58b B22)', () => {
  it('copy: "<name> (custom)", then "(custom 2)", "(custom 3)"', () => {
    const taken = (name: string): CustomTheme => valid({ name })
    expect(firstFreeName('Nord', [], 'copy')).toBe('Nord (custom)')
    expect(firstFreeName('Nord', [taken('Nord (custom)')], 'copy')).toBe('Nord (custom 2)')
    expect(firstFreeName('Nord', [taken('nord (custom)'), taken('Nord (custom 2)')], 'copy')).toBe('Nord (custom 3)')
  })

  it('new: "My theme", then "My theme 2"', () => {
    expect(firstFreeName('My theme', [], 'new')).toBe('My theme')
    expect(firstFreeName('My theme', [valid({ name: 'My theme' })], 'new')).toBe('My theme 2')
  })

  it('a long base is cut so the whole name is 40 characters and still differs per number', () => {
    const base = 'b'.repeat(39)
    const first = firstFreeName(base, [], 'copy')
    expect(first).toHaveLength(40)
    expect(first.endsWith(' (custom)')).toBe(true)
    const second = firstFreeName(base, [valid({ name: first })], 'copy')
    expect(second).toHaveLength(40)
    expect(second).not.toBe(first)
    expect(second.endsWith(' (custom 2)')).toBe(true)
  })
})

describe('nameTaken (slice 58b B23)', () => {
  it('a built-in name is taken, case-insensitive and trimmed', () => {
    expect(nameTaken('  nord ', [])).toBe(true)
    expect(nameTaken("terminal from the 80's", [])).toBe(true)
    expect(nameTaken('Mine', [])).toBe(false)
  })

  it('a custom name is taken unless it is the theme being edited', () => {
    const mine = valid({ id: 'mine0000mine', name: 'Mine' })
    expect(nameTaken(' mine', [mine])).toBe(true)
    expect(nameTaken(' mine', [mine], 'mine0000mine')).toBe(false)
    expect(nameTaken('nord', [mine], 'mine0000mine')).toBe(true) // the built-in still counts
  })
})

describe('themeQuery (slice 58b B19)', () => {
  it('without a selected custom theme it is the theme only', () => {
    expect(themeQuery({ theme: 'dark', customTheme: null, customThemes: [valid()] })).toEqual({ theme: 'dark' })
  })

  it('with a selected custom theme it adds the recipe as JSON', () => {
    const t = valid()
    const q = themeQuery({ theme: 'nord', customTheme: t.id, customThemes: [t] })
    expect(Object.keys(q).sort()).toEqual(['recipe', 'theme'])
    expect(q['theme']).toBe('nord')
    expect(JSON.parse(q['recipe'] as string)).toEqual(t.recipe)
  })

  it('an id that names no entry gives the theme only', () => {
    expect(themeQuery({ theme: 'nord', customTheme: 'gone00000000', customThemes: [] })).toEqual({ theme: 'nord' })
  })
})

describe('recipeFromSearch (slice 58b B19)', () => {
  it('reads the recipe of the page address and gives null for anything else', () => {
    const r = { ...BUILTIN_RECIPES.dracula, accent: '#123456' }
    expect(recipeFromSearch('?recipe=' + encodeURIComponent(JSON.stringify(r)))).toEqual(r)
    expect(recipeFromSearch('?theme=dark')).toBeNull()
    expect(recipeFromSearch('?recipe=%7Bnot-json')).toBeNull()
    expect(recipeFromSearch('?recipe=' + encodeURIComponent(JSON.stringify({ ...r, glow: 'bright' })))).toBeNull()
    expect(parseRecipe(r)).toEqual(r)
  })
})
