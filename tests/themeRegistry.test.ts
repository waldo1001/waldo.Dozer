import { describe, expect, it } from 'vitest'
import { PALETTES, THEMES, paletteVars, resolvePalette, terminalTheme, windowBackground } from '../src/shared/themes'

describe('theme registry (slice 37a B1, B2, B7, B10, B9)', () => {
  it('1. THEMES: the ids and names of part 37a, in order', () => {
    expect(THEMES.map((t) => [t.id, t.name])).toEqual([
      ['system', 'System'],
      ['light', 'Light'],
      ['dark', 'Dark'],
      ['claude', 'Claude']
    ])
  })

  it('2. resolvePalette: system follows the flag, claude follows the flag, unknown is dark', () => {
    expect(resolvePalette('system', false)).toEqual(PALETTES.light)
    expect(resolvePalette('system', true)).toEqual(PALETTES.dark)
    expect(resolvePalette('claude', true)).toBe(PALETTES.claudeDark)
    expect(resolvePalette('claude', false)).toBe(PALETTES.claudeLight)
    // The spec says an unknown id resolves as system, so with dark on that is the dark palette.
    expect(resolvePalette('nope', true)).toEqual(PALETTES.dark)
    expect(resolvePalette('nope', false)).toEqual(PALETTES.light)
  })

  it('3. every palette has 16 hex ANSI values and paletteVars has every key of B7', () => {
    const keys = [
      '--bg', '--sidebar-bg', '--surface', '--text', '--muted', '--ok', '--failed', '--warn', '--accent', '--tool-skill', '--tool-mcp',
      '--code-keyword', '--code-title', '--code-literal', '--code-string', '--code-builtin', '--code-comment', '--code-name',
      '--font-ui', '--font-mono', '--font-assistant'
    ]
    for (const [name, palette] of Object.entries(PALETTES)) {
      expect(palette.ansi, name).toHaveLength(16)
      for (const c of palette.ansi) expect(c, name).toMatch(/^#[0-9a-f]{6}$/)
      const vars = paletteVars(palette)
      for (const key of keys) expect(vars[key], `${name} ${key}`).toBeTruthy()
      expect(vars['--bg']).toBe(palette.bg)
      expect(vars['--code-keyword']).toBe(palette.code.keyword)
    }
  })

  it('4. terminalTheme: selection is the accent at 35 %, brightWhite is the 16th ANSI value', () => {
    const t = terminalTheme(PALETTES.claudeDark)
    expect(t['selectionBackground']).toBe('#e08a6859')
    expect(t['brightWhite']).toBe(PALETTES.claudeDark.ansi[15])
    expect(t['black']).toBe(PALETTES.claudeDark.ansi[0])
    expect(t['background']).toBe(PALETTES.claudeDark.bg)
    expect(t['foreground']).toBe(PALETTES.claudeDark.text)
    expect(t['cursor']).toBe(PALETTES.claudeDark.accent)
  })

  it('5. windowBackground: the bg of the palette in force', () => {
    expect(windowBackground('light', true)).toBe('#f7f8fa')
    expect(windowBackground('system', true)).toBe('#1e2024')
    expect(windowBackground('system', false)).toBe('#f7f8fa')
  })

  it('6. the values of the spec are copied: Claude light accent is #ad4b29, Claude replies are serif', () => {
    expect(PALETTES.claudeLight.accent).toBe('#ad4b29')
    expect(PALETTES.claudeLight.fontAssistant).toMatch(/^Georgia/)
    expect(PALETTES.light.fontAssistant).toBe('inherit')
  })
})
