import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { UserText } from '../src/renderer/src/chat/UserText'
import { OpenPathContext } from '../src/renderer/src/chat/openPath'
import { RunScriptContext } from '../src/renderer/src/chat/runScript'
import { cleanCopyHtml, type CopyNode } from '../src/renderer/src/copy/cleanCopy'

const html = (text: string): string => renderToStaticMarkup(createElement(UserText, { text }))

describe('UserText (slice 43a)', () => {
  it('T21 inline code becomes <code>, no backtick left', () => {
    const out = html('run `npm test` now')
    expect(out).toContain('class="user-text"')
    expect(out).toContain('<code>npm test</code>')
    expect(out).not.toContain('`')
  })

  it('T22 everything but backticks stays literal, with its newline', () => {
    const out = html('# a\n*b*')
    expect(out).toContain('# a\n*b*')
    expect(out).not.toContain('<h1')
    expect(out).not.toContain('<em')
  })

  it('T23 HTML is escaped', () => {
    const out = html('<b>x</b>')
    expect(out).not.toContain('<b>')
    expect(out).toContain('&lt;b&gt;')
  })

  it('T24 a fenced block gets colours and Copy, never Run', () => {
    const out = html('```ts\nconst a = 1\n```')
    expect(out).toContain('class="user-code"')
    expect(out).toContain('hljs-keyword')
    expect(out).toContain('md-copy')
    expect(out).not.toContain('md-run')
  })

  it('T25 a Run provider around it changes nothing', () => {
    const out = renderToStaticMarkup(
      createElement(
        RunScriptContext.Provider,
        { value: async () => ({ ok: true as const }) },
        createElement(UserText, { text: '```sh\nnpm test\n```' })
      )
    )
    expect(out).toContain('md-copy')
    expect(out).not.toContain('md-run')
  })

  it('T26 paths in inline code are not clickable', () => {
    const out = renderToStaticMarkup(
      createElement(OpenPathContext.Provider, { value: () => undefined }, createElement(UserText, { text: '`src/a.ts`' }))
    )
    expect(out).toContain('<code>src/a.ts</code>')
    expect(out).not.toContain('md-path')
  })

  it('T26b paths inside a block are not clickable either', () => {
    const out = renderToStaticMarkup(
      createElement(OpenPathContext.Provider, { value: () => undefined }, createElement(UserText, { text: '```\nsrc/a.ts\n```' }))
    )
    expect(out).not.toContain('md-path')
  })

  it('T27 clean copy keeps code and pre, drops the button', () => {
    const txt = (text: string): CopyNode => ({ kind: 'text', text })
    const el = (tag: string, classes: string[], ...children: CopyNode[]): CopyNode => ({ kind: 'element', tag, attrs: {}, classes, children })
    const tree = el(
      'div',
      ['user-text'],
      txt('run '),
      el('code', [], txt('x')),
      el('div', ['user-code'], el('div', ['md-code'], el('pre', [], el('code', [], txt('y'))), el('div', ['md-actions'], el('button', [], txt('Copy')))))
    )
    const out = cleanCopyHtml([{ ancestors: [], contents: [tree] }])
    expect(out).toContain('<code>x</code>')
    expect(out).toContain('<pre>')
    expect(out).not.toContain('<button')
    expect(out).not.toContain('Copy')
  })

  it('B10 an unclosed block runs to the end', () => {
    const out = html('```\nx')
    expect(out).toContain('user-code')
  })
})
