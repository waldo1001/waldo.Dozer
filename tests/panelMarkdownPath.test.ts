import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Markdown } from '../src/renderer/src/chat/Markdown'
import { OpenPathContext } from '../src/renderer/src/chat/openPath'

function html(text: string, withContext = true): string {
  const md = createElement(Markdown, { text })
  return renderToStaticMarkup(withContext ? createElement(OpenPathContext.Provider, { value: () => undefined }, md) : md)
}

describe('paths in chat markdown (17b)', () => {
  it('an inline code path is clickable with the context', () => {
    const out = html('see `src/a.ts:12` now')
    expect(out).toContain('class="md-path"')
    expect(out).toContain('role="button"')
    expect(out).toContain('src/a.ts:12')
  })
  it('without the context the code is plain', () => {
    const out = html('see `src/a.ts:12` now', false)
    expect(out).not.toContain('md-path')
    expect(out).toContain('<code>src/a.ts:12</code>')
  })
  it('a word in code is plain even with the context', () => {
    expect(html('use `foo` here')).not.toContain('md-path')
  })
  it('a fenced block is never a path, even when its text looks like one', () => {
    expect(html('```\nsrc/a.ts\n```')).not.toContain('md-path')
    expect(html('```ts\nsrc/a.ts\n```')).not.toContain('md-path')
  })
  it('a relative link is a clickable path, an http link keeps target _blank', () => {
    const rel = html('[doc](./docs/l.md)')
    expect(rel).toContain('md-path')
    const web = html('[site](https://example.com/x)')
    expect(web).toContain('target="_blank"')
    expect(web).not.toContain('md-path')
  })
  it('an anchor link stays inert', () => {
    expect(html('[top](#top)')).not.toContain('md-path')
  })
})
