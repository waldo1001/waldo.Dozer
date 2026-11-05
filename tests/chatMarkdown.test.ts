import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Markdown } from '../src/renderer/src/chat/Markdown'

function html(text: string): string {
  return renderToStaticMarkup(createElement(Markdown, { text }))
}

describe('Markdown', () => {
  it('renders basic markdown and GFM tables', () => {
    const out = html('# Title\n\n**bold** and `code`\n\n| a | b |\n|---|---|\n| 1 | 2 |')
    expect(out).toContain('<h1>Title</h1>')
    expect(out).toContain('<strong>bold</strong>')
    expect(out).toContain('<table>')
  })

  it('highlights fenced code with classes only (no inline style, so the CSP holds)', () => {
    const out = html('```ts\nconst x: number = 1\n```')
    expect(out).toContain('hljs')
    expect(out).toContain('hljs-keyword')
    expect(out).not.toContain('style=')
  })

  it('never lets raw HTML through', () => {
    const out = html('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n<div onclick="x()">hi</div>')
    expect(out).not.toContain('<script')
    expect(out).not.toContain('<img')
    expect(out).not.toContain('<div')
    // shown as inert text instead
    expect(out).toContain('&lt;script&gt;')
    expect(out).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('neutralizes javascript: links and never auto-navigates', () => {
    const out = html('[click](javascript:alert(1))')
    expect(out).not.toContain('javascript:')
  })

  it('does not load remote images', () => {
    const out = html('![logo](https://example.com/logo.png)')
    expect(out).not.toContain('<img')
    expect(out).toContain('logo')
  })

  it('marks http(s) links for the main process to open externally (target blank, rel, no inline handler)', () => {
    const out = html('[docs](https://example.com)')
    expect(out).toContain('href="https://example.com"')
    expect(out).toContain('target="_blank"')
    expect(out).toContain('rel="noreferrer noopener"')
    expect(out).not.toContain('onclick')
  })

  it('gives other link kinds no target, so a click can never open a window', () => {
    const out = html('[mail](mailto:a@b.c) and [here](#top)')
    expect(out).not.toContain('target=')
  })
})
