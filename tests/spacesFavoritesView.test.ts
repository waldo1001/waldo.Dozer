import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// `lib/api` reads `window` when imported; the markup is static, so no call is ever made.
vi.mock('../src/renderer/src/lib/api', () => ({ api: { sessions: {}, files: {}, on: () => () => undefined } }))

import { FavoriteStar } from '../src/renderer/src/spaces/FavoriteStar'

const ROOT = join(__dirname, '../src/renderer/src')
const strip = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const src = (path: string): string => strip(readFileSync(join(ROOT, path), 'utf8'))

describe('FavoriteStar', () => {
  it('renders the star button and calls nothing on render', () => {
    const fn = vi.fn()
    const html = renderToStaticMarkup(createElement(FavoriteStar, { name: 'alpha', onRemove: fn }))
    expect(html).toContain('type="button"')
    expect(html).toContain('class="sp-star"')
    expect(html).toContain('aria-label="Remove alpha from favorites"')
    expect(html).toContain('title="Remove from favorites"')
    expect(html).toContain('>★</button>')
    expect(fn).not.toHaveBeenCalled()
  })

  it('the click handler stops propagation before onRemove', () => {
    const source = src('spaces/FavoriteStar.tsx')
    const stop = source.indexOf('stopPropagation()')
    expect(stop).toBeGreaterThan(-1)
    expect(source.lastIndexOf('onRemove()')).toBeGreaterThan(stop)
  })
})

describe('SpacesSection wiring', () => {
  const section = src('spaces/SpacesSection.tsx')

  it('the favorite menu item comes first in sp-menu', () => {
    const menu = section.indexOf('className="sp-menu"')
    expect(menu).toBeGreaterThan(-1)
    const label = section.indexOf('favoriteMenuLabel(', menu)
    expect(label).toBeGreaterThan(menu)
    expect(label).toBeLessThan(section.indexOf('<CopyPathItem', menu))
  })

  it('the star sits between the caret and the name, guarded by space.favorite', () => {
    const expand = section.indexOf('className="sp-expand"')
    const star = section.indexOf('<FavoriteStar')
    const name = section.indexOf('className="sp-name"')
    expect(expand).toBeGreaterThan(-1)
    expect(star).toBeGreaterThan(expand)
    expect(name).toBeGreaterThan(star)
    expect(section.slice(expand, star)).toContain('space.favorite')
  })

  it('splits the favorites off and shows the group', () => {
    expect(section).toContain('splitFavorites(spaces, applied)')
    expect(section).not.toContain('sessionFilter')
    expect(section).toContain('visibleSpaces(others,')
    expect(section).toContain('<FavoritesToggle')
    expect(section).toContain('sp-fav-rule')
    expect(section).toMatch(/favorites\.length === 0[^\n]*shown\.length === 0|shown\.length === 0[^\n]*favorites\.length === 0/)
  })
})

describe('spaces.css', () => {
  const css = readFileSync(join(ROOT, 'spaces/spaces.css'), 'utf8')
  it('styles the star, the label and the rule', () => {
    expect(css).toMatch(/\.sp-star[^{]*\{[^}]*var\(--accent\)/)
    expect(css).toContain('.sp-group-label')
    expect(css).toContain('.sp-fav-rule')
  })
})
