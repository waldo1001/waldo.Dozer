import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { UiIcon, type UiIconName } from '../src/renderer/src/icons/UiIcon'

const NAMES: UiIconName[] = ['unhide', 'remove', 'trash', 'back', 'open', 'reveal', 'source', 'refresh', 'vscode', 'edit', 'done', 'handover', 'panel', 'forward']

describe('UiIcon (slice 93a, B1)', () => {
  it.each(NAMES)('renders %s as a 14px line icon, hidden from assistive tech', (name) => {
    const html = renderToStaticMarkup(createElement(UiIcon, { name }))
    expect(html).toContain('class="ui-icon"')
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('width="14"')
    expect(html).toContain('<path')
  })
  it('adds the spin class only with spin', () => {
    expect(renderToStaticMarkup(createElement(UiIcon, { name: 'refresh', spin: true }))).toContain('class="ui-icon ui-icon-spin"')
    expect(renderToStaticMarkup(createElement(UiIcon, { name: 'refresh' }))).not.toContain('ui-icon-spin')
  })
  it('stops the spin under reduced motion', () => {
    const css = readFileSync(new URL('../src/renderer/src/icons/icons.css', import.meta.url), 'utf8')
    expect(css).toContain('prefers-reduced-motion: reduce')
    expect(css).toContain('animation: none')
  })
})
