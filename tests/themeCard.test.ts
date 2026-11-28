import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ThemeCardView } from '../src/renderer/src/theme/ThemeCard'
import { THEMES } from '../src/shared/themes'
import { BUILTIN_RECIPES } from '../src/shared/themeRecipe'
import type { CustomTheme } from '../src/shared/customThemes'

const view = (props: Partial<Parameters<typeof ThemeCardView>[0]> = {}): string =>
  renderToStaticMarkup(createElement(ThemeCardView, { theme: 'dark', systemDark: true, ready: true, error: null, animations: true, onSelect: () => {}, onAnimations: () => {}, ...props }))
const esc = (s: string): string => s.replace(/'/g, '&#x27;')
const count = (s: string, needle: string): number => s.split(needle).length - 1

describe('ThemeCardView (slice 37a B11-B13)', () => {
  it('16. tiles in THEMES order, one pressed, Follows macOS once, heading and description', () => {
    const out = view()
    expect(count(out, 'class="theme-tile"')).toBe(THEMES.length)
    expect(count(out, 'aria-pressed="true"')).toBe(1)
    expect(count(out, 'aria-pressed="false"')).toBe(THEMES.length - 1)
    expect(count(out, 'Follows macOS')).toBe(1)
    expect(out).toContain('Applies to the whole app, at once.')
    const at = THEMES.map((t) => out.indexOf(t.id === 'ifacto' ? 'aria-label="iFacto"' : `>${esc(t.name)}`))
    expect(at.every((n) => n > 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    // The selected tile is the Dark one and carries the check.
    expect(out).toMatch(/aria-pressed="true"[^>]*>[\s\S]*?Dark[\s\S]*?✓/)
  })

  it('16b. the ifacto tile shows the logo instead of its name, and the check follows the logo', () => {
    const tile = (out: string): string => out.slice(out.indexOf('aria-label="iFacto"'), out.indexOf('</button>', out.indexOf('aria-label="iFacto"')))
    const plain = tile(view())
    expect(plain).toContain('class="theme-logo"')
    expect(plain).toContain('<img')
    expect(plain).not.toContain('>iFacto<')
    expect(plain).not.toContain('✓')
    const picked = view({ theme: 'ifacto' })
    expect(count(picked, '✓')).toBe(1)
    const t = tile(picked)
    expect(t.indexOf('✓')).toBeGreaterThan(t.indexOf('<img'))
  })

  it('17. disabled until main answered, and the failure line shows under the grid', () => {
    expect(count(view({ ready: false }), 'disabled=""')).toBe(THEMES.length * 2 + 2) // the tiles, their pencils, New theme and the animations checkbox
    expect(count(view(), 'disabled=""')).toBe(0)
    expect(view({ error: 'boom' })).toContain('Could not save the theme: boom')
  })

  it('18. a tile draws its own palette through inline variables', () => {
    const out = view({ systemDark: false })
    expect(out).toContain('--t-bg:#faf9f5') // Claude in a light macOS
    expect(out).toContain('--t-bg:#f7f8fa') // System in a light macOS
  })

  it('19. 37b: 14 tiles, and the tile of matrix carries its fontUi and bg', () => {
    const out = view()
    expect(count(out, 'class="theme-tile"')).toBe(THEMES.length)
    expect(THEMES.length).toBe(14)
    const matrix = out.slice(out.indexOf('>The Matrix') - 600, out.indexOf('>The Matrix'))
    expect(matrix).toContain('--t-bg:#000a03')
    expect(matrix).toContain('--t-font:Menlo, &quot;Cascadia Mono&quot;, Consolas, monospace')
    expect(matrix).toContain('--t-accent:#00ff66')
  })

  it('20. 37c: the Theme animations checkbox with its description, checked from the setting, disabled until ready', () => {
    const out = view()
    expect(out).toContain('Theme animations')
    expect(out).toContain('Moving backgrounds and the sweep, in the built-in and your own themes. They also stop when macOS Reduce motion is on or the window is not focused.')
    expect(out).toMatch(/<input type="checkbox"[^>]*checked=""/)
    expect(view({ animations: false })).not.toMatch(/<input type="checkbox"[^>]*checked=""/)
    expect(view({ ready: false })).toMatch(/<input type="checkbox"[^>]*disabled=""/)
    // The checkbox sits after the grid and before the error line.
    expect(out.indexOf('Theme animations')).toBeGreaterThan(out.lastIndexOf('theme-tile'))
  })
})

const mine = (n: number, name: string, over: Partial<CustomTheme['recipe']> = {}): CustomTheme => ({
  id: `theme${String(n).padStart(8, '0')}`,
  name,
  created: '2026-11-09T10:00:00.000Z',
  recipe: { ...BUILTIN_RECIPES.nord, accent: '#ff79c6', fontUi: 'avenir-next', ...over }
})
const LIMIT_TITLE = 'At most 20 custom themes; delete one first'

describe('ThemeCardView custom themes (slice 58b B21, B25)', () => {
  it('24. custom tiles follow the built-ins in order, then New theme; each tile has a pencil', () => {
    const out = view({ customThemes: [mine(1, 'First'), mine(2, 'Second')], customTheme: null })
    expect(count(out, 'class="theme-tile"')).toBe(THEMES.length + 2)
    const at = (needle: string): number => out.indexOf(needle)
    expect(at('>Terminal from tomorrow')).toBeGreaterThan(0)
    expect(at('>First')).toBeGreaterThan(at('>Terminal from tomorrow'))
    expect(at('>Second')).toBeGreaterThan(at('>First'))
    expect(at('New theme')).toBeGreaterThan(at('>Second'))
    // a custom tile draws its base palette, accent and font through the inline variables
    const first = out.slice(at('>First') - 600, at('>First'))
    expect(first).toContain('--t-bg:#2e3440')
    expect(first).toContain('--t-accent:#ff79c6')
    expect(first).toContain('--t-font:&quot;Avenir Next&quot;')
    // pencils: one per tile, not on New theme
    expect(count(out, 'class="theme-edit"')).toBe(THEMES.length + 2)
    expect(out).toContain('aria-label="Customise First"')
    expect(out).toContain('aria-label="Customise Second"')
    expect(out).toContain('aria-label="Customise Nord"')
    expect(out).toContain('title="Customise"')
    expect(count(out, 'class="theme-tile-wrap"')).toBe(THEMES.length + 2)
    expect(out).toContain('✎')
    expect(out).not.toContain(LIMIT_TITLE)
  })

  it('25. the selected custom theme is pressed and no built-in is', () => {
    const out = view({ customThemes: [mine(1, 'First'), mine(2, 'Second')], customTheme: mine(2, 'Second').id })
    expect(count(out, 'aria-pressed="true"')).toBe(1)
    expect(out).toMatch(/aria-pressed="true"[^>]*>[\s\S]*?Second[\s\S]*?✓/)
  })

  it('26. with 20 custom themes New theme and the pencils of the built-in tiles are disabled with the title; custom pencils are not', () => {
    const twenty = Array.from({ length: 20 }, (_, i) => mine(i + 1, `Theme ${i + 1}`))
    const out = view({ customThemes: twenty, customTheme: null })
    expect(count(out, LIMIT_TITLE)).toBe(THEMES.length + 1)
    const pencil = out.slice(out.indexOf('aria-label="Customise Nord"') - 200, out.indexOf('aria-label="Customise Nord"') + 200)
    expect(pencil).toContain('disabled=""')
    const custom = out.slice(out.indexOf('aria-label="Customise Theme 3"') - 200, out.indexOf('aria-label="Customise Theme 3"') + 200)
    expect(custom).not.toContain('disabled=""')
    expect(view({ customThemes: twenty.slice(0, 19) })).not.toContain(LIMIT_TITLE)
  })

  it('27. an open editor renders between the tiles and the Theme animations checkbox', () => {
    const out = view({ editor: createElement('div', { className: 'theme-editor' }, 'EDITOR') })
    expect(out.indexOf('EDITOR')).toBeGreaterThan(out.lastIndexOf('theme-tile'))
    expect(out.indexOf('EDITOR')).toBeLessThan(out.indexOf('Theme animations'))
  })
})
