import { describe, expect, it } from 'vitest'
import { PALETTES, THEMES, isThemeId, paletteVars, resolvePalette, terminalTheme, windowBackground } from '../src/shared/themes'

describe('theme registry (slice 37a/37b B1, B2, B6, B7, B10, B9)', () => {
  it('1. THEMES: the ids and names of B1 (all 14), in order', () => {
    expect(THEMES.map((t) => [t.id, t.name])).toEqual([
      ['system', 'System'],
      ['light', 'Light'],
      ['dark', 'Dark'],
      ['claude', 'Claude'],
      ['ifacto', 'iFacto'],
      ['high-contrast', 'High contrast'],
      ['night-shift', 'Night shift'],
      ['solarized-light', 'Solarized Light'],
      ['solarized-dark', 'Solarized Dark'],
      ['nord', 'Nord'],
      ['dracula', 'Dracula'],
      ['matrix', 'The Matrix'],
      ['terminal-80s', 'Terminal from the 80\'s'],
      ['terminal-tomorrow', 'Terminal from tomorrow']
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

  it('7. 37b: high-contrast follows the flag, every fixed theme resolves to its own palette, there are 15 palettes', () => {
    expect(resolvePalette('high-contrast', true)).toBe(PALETTES.highContrastDark)
    expect(resolvePalette('high-contrast', false)).toBe(PALETTES.highContrastLight)
    const fixed: [string, keyof typeof PALETTES][] = [
      ['night-shift', 'nightShift'],
      ['solarized-light', 'solarizedLight'],
      ['solarized-dark', 'solarizedDark'],
      ['nord', 'nord'],
      ['dracula', 'dracula'],
      ['matrix', 'matrix'],
      ['terminal-80s', 'eighties'],
      ['terminal-tomorrow', 'tomorrow']
    ]
    for (const [id, key] of fixed) {
      expect(resolvePalette(id, true), id).toBe(PALETTES[key])
      expect(resolvePalette(id, false), id).toBe(PALETTES[key])
    }
    expect(Object.keys(PALETTES)).toHaveLength(15)
    expect(THEMES.map((t) => t.id).every((id) => isThemeId(id))).toBe(true)
    expect(isThemeId('matrix')).toBe(true)
  })

  it('8. 37b fonts (B6): Matrix starts with Menlo, the 80s with "Andale Mono", Claude replies with Georgia', () => {
    expect(resolvePalette('matrix', false).fontUi).toMatch(/^Menlo/)
    expect(resolvePalette('terminal-80s', false).fontUi).toMatch(/^"Andale Mono"/)
    expect(resolvePalette('claude', false).fontAssistant).toMatch(/^Georgia/)
    expect(resolvePalette('terminal-tomorrow', false).fontUi).toBe('ui-monospace, SFMono-Regular, Menlo, "Cascadia Mono", Consolas, monospace')
    // Monospace interface in the three character themes; everything else keeps the system UI font and an inherited reply font.
    for (const key of ['matrix', 'eighties', 'tomorrow'] as const) expect(PALETTES[key].fontAssistant, key).toBe('inherit')
    expect(PALETTES.matrix.fontMono).toBe(PALETTES.matrix.fontUi)
    expect(PALETTES.eighties.fontMono).toBe(PALETTES.eighties.fontUi)
    expect(PALETTES.tomorrow.fontMono).toBe(PALETTES.tomorrow.fontUi)
    expect(PALETTES.nord.fontUi).toBe(PALETTES.light.fontUi)
    expect(PALETTES.nord.fontAssistant).toBe('inherit')
  })

  it('9. 37b status colours (P15): failed of matrix and eighties has red as its largest channel', () => {
    for (const key of ['matrix', 'eighties'] as const) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(PALETTES[key].failed.slice(i, i + 2), 16)) as [number, number, number]
      expect(r, key).toBeGreaterThan(g)
      expect(r, key).toBeGreaterThan(b)
    }
  })

  it('10. 37b values copied from the tables (spot checks)', () => {
    expect(PALETTES.matrix.bg).toBe('#000a03')
    expect(PALETTES.matrix.accent).toBe('#00ff66')
    expect(PALETTES.eighties.text).toBe('#ffb000')
    expect(PALETTES.tomorrow.accent).toBe('#3de0ff')
    expect(PALETTES.highContrastDark.muted).toBe('#d0d0d0')
    expect(PALETTES.nord.code.keyword).toBe('#81a1c1')
    expect(PALETTES.dracula.ansi[15]).toBe('#ffffff')
    expect(PALETTES.solarizedDark.ansi).toEqual(PALETTES.solarizedLight.ansi)
  })
})
