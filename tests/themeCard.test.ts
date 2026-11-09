import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ThemeCardView } from '../src/renderer/src/theme/ThemeCard'
import { THEMES } from '../src/shared/themes'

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
    expect(count(view({ ready: false }), 'disabled=""')).toBe(THEMES.length + 1) // the tiles and the animations checkbox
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
    expect(matrix).toContain('--t-font:Menlo, monospace')
    expect(matrix).toContain('--t-accent:#00ff66')
  })

  it('20. 37c: the Theme animations checkbox with its description, checked from the setting, disabled until ready', () => {
    const out = view()
    expect(out).toContain('Theme animations')
    expect(out).toContain("Moving effects of The Matrix, Terminal from the 80&#x27;s and Terminal from tomorrow. They also stop when macOS Reduce motion is on or the window is not focused.")
    expect(out).toMatch(/<input type="checkbox"[^>]*checked=""/)
    expect(view({ animations: false })).not.toMatch(/<input type="checkbox"[^>]*checked=""/)
    expect(view({ ready: false })).toMatch(/<input type="checkbox"[^>]*disabled=""/)
    // The checkbox sits after the grid and before the error line.
    expect(out.indexOf('Theme animations')).toBeGreaterThan(out.lastIndexOf('theme-tile'))
  })
})
