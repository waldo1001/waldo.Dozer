import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SpacesQuickPick } from '../src/renderer/src/spaces/SpacesQuickPick'
import type { Space } from '../src/shared/contracts'

const ROOT = join(__dirname, '../src/renderer/src')
const strip = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const src = (path: string): string => strip(readFileSync(join(ROOT, path), 'utf8'))

function space(name: string, over: Partial<Space> = {}): Space {
  return { path: `/w/${name}`, name, lastActivityAt: '', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false, ...over }
}

describe('SpacesQuickPick (slice 157)', () => {
  it('renders a listbox of options, the active one marked, one star for a favorite', () => {
    const html = renderToStaticMarkup(SpacesQuickPick({ rows: [space('a', { favorite: true }), space('b')], active: 1, onHover: () => undefined, onPick: () => undefined }))
    expect(html).toContain('role="listbox"')
    expect(html).toContain('aria-label="Matching spaces"')
    expect(html.match(/role="option"/g)).toHaveLength(2)
    expect(html).toContain('sp-pick-row active')
    expect(html.match(/sp-pick-star/g)).toHaveLength(1)
    expect(html.indexOf('sp-pick-row active')).toBeGreaterThan(html.indexOf('sp-pick-star'))
  })

  it('a row shows the name and the star only (P12): no title', () => {
    const html = renderToStaticMarkup(SpacesQuickPick({ rows: [space('a')], active: null, onHover: () => undefined, onPick: () => undefined }))
    expect(html).not.toContain('title=')
  })

  it('no rows: one note', () => {
    const html = renderToStaticMarkup(SpacesQuickPick({ rows: [], active: null, onHover: () => undefined, onPick: () => undefined }))
    expect(html).toContain('No space matches.')
    expect(html).not.toContain('role="option"')
  })
})

describe('SpacesSection wiring (slice 157)', () => {
  const section = src('spaces/SpacesSection.tsx')

  it('the tree reads `applied`, not the field text', () => {
    expect(section).toMatch(/splitFavorites\(spaces, applied\)/)
    expect(section).toMatch(/visibleSpaces\(others, \{ query: applied,/)
    expect(section).toMatch(/foldFavorites\(favorites, \{[^}]*query: applied/)
    expect(section).not.toMatch(/splitFavorites\(spaces, text\)/)
  })

  it('a pick opens the New session dialog like the + button', () => {
    expect(section).toContain('openNewSession(preselectProfileOf(')
  })
})
