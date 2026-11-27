import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Markdown } from '../src/renderer/src/chat/Markdown'
import { DocLinkContext, pathRefOfHref } from '../src/renderer/src/chat/docLink'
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

describe('file links and links inside a previewed file (91b)', () => {
  it('a file:// link is a clickable path with the context', () => {
    expect(html('[R](file:///Users/x/a.md)')).toContain('class="md-path"')
    expect(html('[R](file:///Users/x/a%20b.md)')).toContain('class="md-path"')
  })
  it('a file:// link is inert without the context', () => {
    expect(html('[R](file:///Users/x/a.md)', false)).toContain('md-inert')
  })
  it('a file: href goes to parsePathRef raw: decoded once, not twice (B6.4)', () => {
    expect(pathRefOfHref('file:///Users/x/a%2520b.md')).toEqual({ path: '/Users/x/a%20b.md', line: null })
    expect(pathRefOfHref('file:///Users/x/a%20b.md')).toEqual({ path: '/Users/x/a b.md', line: null })
    expect(pathRefOfHref('./a%2520b.md')).toEqual({ path: './a%20b.md', line: null })
  })
  const docLinks = (text: string): string =>
    renderToStaticMarkup(createElement(DocLinkContext.Provider, { value: { fileDir: '/u/m', open: () => undefined } }, createElement(Markdown, { text })))
  it('a relative link in a previewed file is a path with the DocLinkContext alone', () => {
    expect(docLinks('[W](WHSESCAN.md)')).toContain('md-path')
  })
  it('an anchor in a previewed file stays inert, a web link leaves through the browser', () => {
    expect(docLinks('[t](#top)')).toContain('md-inert')
    expect(docLinks('[h](https://a.b)')).toContain('target="_blank"')
  })
  it('without either context a relative link is inert', () => {
    expect(html('[W](WHSESCAN.md)', false)).toContain('md-inert')
    expect(html('[W](WHSESCAN.md)', false)).not.toContain('md-path')
  })
})

describe('encoded plain path links in the chat (decision 1067 amended)', () => {
  it('a link with %20 in an absolute path is clickable', () => {
    expect(html('[R.md](/Users/x/iFacto%20Troubleshooting/R.md)')).toContain('class="md-path"')
  })
  it('pathRefOfHref decodes the space and reads #L<n> as the line', () => {
    expect(pathRefOfHref('/Users/x/a%20b/README.md#L12')).toEqual({ path: '/Users/x/a b/README.md', line: 12 })
  })
})
