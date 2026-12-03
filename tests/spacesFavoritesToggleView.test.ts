import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// `lib/api` reads `window` when imported; the markup is static, so no call is ever made.
vi.mock('../src/renderer/src/lib/api', () => ({ api: { sessions: {}, files: {}, on: () => () => undefined } }))

import { FavoritesToggle } from '../src/renderer/src/spaces/FavoritesToggle'

const ROOT = join(__dirname, '../src/renderer/src')
const strip = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const src = (path: string): string => strip(readFileSync(join(ROOT, path), 'utf8'))
const render = (folded: boolean, count: number, onToggle = vi.fn()): string => renderToStaticMarkup(createElement(FavoritesToggle, { folded, count, onToggle }))

describe('FavoritesToggle', () => {
  it('open: caret down, plain label, no title', () => {
    const html = render(false, 0)
    expect(html).toContain('class="sp-done-toggle sp-fav-toggle"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('▾')
    expect(html).toContain('Favorites')
    expect(html).not.toContain('title=')
  })

  it('folded with a count', () => {
    const html = render(true, 5)
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('▸')
    expect(html).toContain('Favorites (5)')
    expect(html).toContain('title="5 favorites folded"')
  })

  it('folded with 0 hidden: plain label, no title', () => {
    const html = render(true, 0)
    expect(html).toContain('Favorites')
    expect(html).not.toContain('(')
    expect(html).not.toContain('title=')
  })

  it('render calls nothing', () => {
    const fn = vi.fn()
    render(true, 2, fn)
    expect(fn).not.toHaveBeenCalled()
  })
})

describe('SpacesSection wiring', () => {
  const section = src('spaces/SpacesSection.tsx')

  it('uses the fold and the toggle, not the plain label', () => {
    expect(section).toContain('foldFavorites(favorites,')
    expect(section).toContain('fold.shown.map(renderBlock)')
    expect(section).toContain('<FavoritesToggle')
    expect(section).toContain('FAVORITES_FOLD_KEY')
    expect(section).not.toContain('favorites.map(renderBlock)')
    expect(section).not.toContain('className="sp-group-label"')
  })

  it('the rows sit between the toggle and the rule, which keeps its condition', () => {
    const toggle = section.indexOf('<FavoritesToggle')
    const rule = section.indexOf('sp-fav-rule')
    expect(toggle).toBeGreaterThan(-1)
    expect(rule).toBeGreaterThan(toggle)
    expect(section.slice(toggle, rule)).toContain('fold.shown.map')
    expect(section.slice(toggle, rule)).toMatch(/\{shown\.length > 0 &&/)
  })
})
