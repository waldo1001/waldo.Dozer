import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { headToggle } from '../src/renderer/src/spaces/headToggle'
import { SpacesHeadToggle } from '../src/renderer/src/spaces/SpacesHeadToggle'

const base = { folded: false, query: '', showAll: false, more: 0, collapsible: true }
const src = (rel: string): string => readFileSync(join(__dirname, '..', 'src/renderer/src', rel), 'utf8')

describe('headToggle (slice 61 B1)', () => {
  it('offers Show all (n) while spaces are hidden', () => {
    expect(headToggle({ ...base, more: 12 })).toEqual({ label: 'Show all (12)', showAll: true })
  })
  it('offers Show fewer once everything is shown', () => {
    expect(headToggle({ ...base, showAll: true })).toEqual({ label: 'Show fewer', showAll: false })
  })
  it('is null while the section is folded', () => {
    expect(headToggle({ ...base, folded: true, more: 12 })).toBeNull()
    expect(headToggle({ ...base, folded: true, showAll: true })).toBeNull()
  })
  it('is null when nothing can be hidden', () => {
    expect(headToggle({ ...base, showAll: true, collapsible: false })).toBeNull()
    expect(headToggle({ ...base, collapsible: false })).toBeNull()
  })
  it('is null under a name query, also with nothing hidden', () => {
    expect(headToggle({ ...base, showAll: true, query: 'x', more: 0 })).toBeNull()
  })
  it('is null under a name query', () => {
    expect(headToggle({ ...base, query: '  ab ', showAll: true })).toBeNull()
  })
})

describe('SpacesHeadToggle (slice 61 B2)', () => {
  it('renders the accent link', () => {
    const html = renderToStaticMarkup(createElement(SpacesHeadToggle, { toggle: { label: 'Show all (3)', showAll: true }, onToggle: () => {} }))
    expect(html).toContain('class="sp-head-link"')
    expect(html).toContain('Show all (3)')
  })
  it('renders nothing for null', () => {
    expect(renderToStaticMarkup(createElement(SpacesHeadToggle, { toggle: null, onToggle: () => {} }))).toBe('')
  })
})

describe('slice 61 sources', () => {
  it('SpacesSection pins the head and puts the toggle before the New session button', () => {
    const s = src('spaces/SpacesSection.tsx')
    expect(s).toContain('className="section-head sp-sticky-head"')
    const actions = s.indexOf('className="sp-head-actions"')
    const toggle = s.indexOf('<SpacesHeadToggle')
    const icon = s.indexOf('aria-label="New session"')
    expect(actions).toBeGreaterThan(-1)
    expect(toggle).toBeGreaterThan(actions)
    expect(icon).toBeGreaterThan(toggle)
    expect(s).not.toContain('Show fewer')
    expect(s).not.toContain('({more} more)')
  })
  it('spaces.css pins .sp-sticky-head with the sidebar colour', () => {
    const css = src('spaces/spaces.css')
    const rule = /\.sp-sticky-head\s*\{([^}]*)\}/.exec(css)
    expect(rule).not.toBeNull()
    expect(rule![1]).toContain('position: sticky')
    expect(rule![1]).toContain('top: 0')
    expect(rule![1]).toContain('background: var(--sidebar-bg)')
  })
  it('ChatsSection stays unpinned', () => {
    expect(src('chats/ChatsSection.tsx')).not.toContain('sp-sticky-head')
  })
})
