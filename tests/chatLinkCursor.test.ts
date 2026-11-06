import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Markdown } from '../src/renderer/src/chat/Markdown'
import { OpenPathContext } from '../src/renderer/src/chat/openPath'

const css = readFileSync(join(__dirname, '../src/renderer/src/chat/chat.css'), 'utf8')

/** The declaration block of the first rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const start = css.search(new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`, 'm'))
  if (start < 0) throw new Error(`no rule for ${selector}`)
  return css.slice(css.indexOf('{', start), css.indexOf('}', start))
}

function html(text: string, withContext: boolean): string {
  const md = createElement(Markdown, { text })
  return renderToStaticMarkup(withContext ? createElement(OpenPathContext.Provider, { value: () => undefined }, md) : md)
}

describe('link cursor (slice 44)', () => {
  it('1: the assistant link rule sets no cursor and keeps the accent colour', () => {
    const r = rule('.chat .assistant a')
    expect(r).not.toContain('cursor')
    expect(r).toContain('color: var(--c-accent)')
  })
  it('2: the inert link rule shows the arrow', () => {
    expect(rule('a.md-inert')).toContain('cursor: default')
  })
  it('3: the path link rule shows the pointer', () => {
    expect(rule('.chat .md-path')).toContain('cursor: pointer')
  })
  it('4: an http link without context opens externally and is not inert', () => {
    const out = html('[site](https://example.com/x)', false)
    expect(out).toContain('target="_blank"')
    expect(out).not.toContain('md-inert')
  })
  it('5: an http link with context is not inert', () => {
    expect(html('[site](https://example.com/x)', true)).not.toContain('md-inert')
  })
  it('6: a path link with context is a path link', () => {
    const out = html('[doc](./docs/l.md)', true)
    expect(out).toContain('class="md-path"')
    expect(out).not.toContain('md-inert')
  })
  it('7: a path link without context is inert', () => {
    const out = html('[doc](./docs/l.md)', false)
    expect(out).toContain('class="md-inert"')
    expect(out).not.toContain('md-path')
  })
  it('8: a mailto link is inert', () => {
    expect(html('[mail](mailto:a@b.c)', true)).toContain('class="md-inert"')
  })
  it('9: an anchor link is inert', () => {
    expect(html('[top](#top)', true)).toContain('class="md-inert"')
  })
  it('10: a javascript link is inert and the href is dropped', () => {
    const out = html('[x](javascript:alert(1))', false)
    expect(out).toContain('class="md-inert"')
    expect(out).not.toContain('javascript:')
  })
})
