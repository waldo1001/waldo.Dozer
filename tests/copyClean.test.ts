import { describe, expect, it } from 'vitest'
import { cleanCopyHtml, type CopyNode, type CopyRange } from '../src/renderer/src/copy/cleanCopy'

const META = '<meta charset="utf-8">'
const CELL = 'border:1px solid #d0d0d0;padding:4px 8px;text-align:left;vertical-align:top'

const txt = (text: string): CopyNode => ({ kind: 'text', text })
const el = (tag: string, attrs: Record<string, string>, classes: string[], ...children: CopyNode[]): CopyNode => ({
  kind: 'element',
  tag,
  attrs,
  classes,
  children
})
const one = (...contents: CopyNode[]): CopyRange[] => [{ ancestors: [], contents }]

describe('cleanCopyHtml', () => {
  it('T1 writes a plain paragraph', () => {
    expect(cleanCopyHtml(one(el('p', {}, [], txt('a'))))).toBe(`${META}<p>a</p>`)
  })

  it('T2 drops style, class and id', () => {
    const out = cleanCopyHtml(one(el('p', { style: 'background:#333', class: 'x', id: 'y' }, ['x'], txt('a'))))
    expect(out).toBe(`${META}<p>a</p>`)
    expect(out).not.toContain('style=')
    expect(out).not.toContain('class=')
    expect(out).not.toContain('id=')
  })

  it('T3 unwraps highlight spans inside pre > code', () => {
    const out = cleanCopyHtml(one(el('pre', {}, [], el('code', {}, [], el('span', {}, ['hljs-keyword'], txt('const'))))))
    expect(out).toBe(`${META}<pre><code>const</code></pre>`)
  })

  it('T4 drops a button with its content', () => {
    const out = cleanCopyHtml(
      one(el('div', {}, ['md-code'], el('button', {}, [], txt('Run')), el('pre', {}, [], txt('x'))))
    )
    expect(out).not.toContain('Run')
    expect(out).not.toContain('<button')
    expect(out).toContain('<div><pre>')
  })

  it('T5 drops svg, img, script and style with all content', () => {
    const out = cleanCopyHtml(
      one(
        el(
          'p',
          {},
          [],
          el('svg', {}, [], el('path', {}, [], txt('SVGTEXT'))),
          el('img', { src: 'x.png' }, []),
          el('script', {}, [], txt('SCRIPTTEXT')),
          el('style', {}, [], txt('STYLETEXT')),
          txt('ok')
        )
      )
    )
    expect(out).toBe(`${META}<p>ok</p>`)
  })

  it('T6 keeps only href of an http(s) link, escaped', () => {
    const out = cleanCopyHtml(
      one(el('a', { href: 'https://x.test/a?b=1&c=2', target: '_blank', rel: 'noopener', title: 't' }, [], txt('l')))
    )
    expect(out).toBe(`${META}<a href="https://x.test/a?b=1&amp;c=2">l</a>`)
    expect(out).not.toContain('target')
    expect(out).not.toContain('rel=')
    expect(out).not.toContain('title')
  })

  it('T7 unwraps a link that is not external', () => {
    const out = cleanCopyHtml(one(el('a', { href: 'file:///etc/passwd' }, [], txt('f'))))
    expect(out).toBe(`${META}f`)
    expect(out).not.toContain('<a')
  })

  it('T8 gives the table and cells the fixed style', () => {
    const out = cleanCopyHtml(
      one(
        el(
          'table',
          { class: 'x' },
          ['x'],
          el('thead', {}, [], el('tr', {}, [], el('th', {}, [], txt('h')))),
          el('tbody', {}, [], el('tr', {}, [], el('td', {}, [], txt('c'))))
        )
      )
    )
    expect(out).toBe(
      `${META}<table style="border-collapse:collapse"><thead><tr><th style="${CELL}">h</th></tr></thead>` +
        `<tbody><tr><td style="${CELL}">c</td></tr></tbody></table>`
    )
  })

  it('T9 keeps colspan of 1-3 digits and drops data attributes and long spans', () => {
    const kept = cleanCopyHtml(one(el('td', { colspan: '2', 'data-x': '1' }, [], txt('a'))))
    expect(kept).toContain('colspan="2"')
    expect(kept).not.toContain('data-x')
    expect(cleanCopyHtml(one(el('td', { colspan: '9999' }, [], txt('a'))))).not.toContain('colspan')
  })

  it('T10 keeps ol start only as a whole number', () => {
    expect(cleanCopyHtml(one(el('ol', { start: '3' }, [], el('li', {}, [], txt('a')))))).toBe(
      `${META}<ol start="3"><li>a</li></ol>`
    )
    expect(cleanCopyHtml(one(el('ol', { start: '3x' }, [], el('li', {}, [], txt('a')))))).toBe(
      `${META}<ol><li>a</li></ol>`
    )
  })

  it('T11 escapes text', () => {
    expect(cleanCopyHtml(one(txt('a<b & "c"')))).toBe(`${META}a&lt;b &amp; &quot;c&quot;`)
  })

  it('T12 wraps table cells in their ancestor shells', () => {
    const out = cleanCopyHtml([
      {
        ancestors: [el('table', {}, []), el('tbody', {}, []), el('tr', {}, [])],
        contents: [el('td', {}, [], txt('a')), el('td', {}, [], txt('b'))]
      }
    ])
    expect(out).toBe(
      `${META}<table style="border-collapse:collapse"><tbody><tr><td style="${CELL}">a</td><td style="${CELL}">b</td></tr></tbody></table>`
    )
  })

  it('T13 keeps code lines in pre > code, without div or br', () => {
    const out = cleanCopyHtml([
      { ancestors: [el('div', {}, ['md-code']), el('pre', {}, []), el('code', {}, [])], contents: [txt('x\ny')] }
    ])
    expect(out).toBe(`${META}<pre><code>x\ny</code></pre>`)
  })

  it('T14 turns newlines into br inside user-text', () => {
    const out = cleanCopyHtml([{ ancestors: [el('div', {}, ['user-text'])], contents: [txt('a\nb\r\nc')] }])
    expect(out).toBe(`${META}a<br>b<br>c`)
    expect(out).not.toContain('<div>')
  })

  it('T15 keeps newlines of a pre inside thinking-text', () => {
    const out = cleanCopyHtml(one(el('div', {}, ['thinking-text'], el('pre', {}, [], txt('a\nb')))))
    expect(out).toContain('<pre>a\nb</pre>')
    expect(out).not.toContain('<br>')
  })

  it('T16 joins several ranges in order', () => {
    const out = cleanCopyHtml([
      { ancestors: [], contents: [el('p', {}, [], txt('a'))] },
      { ancestors: [], contents: [el('p', {}, [], txt('b'))] }
    ])
    expect(out).toBe(`${META}<p>a</p><p>b</p>`)
  })

  it('T17 writes tag names in lowercase', () => {
    expect(cleanCopyHtml(one(el('H2', {}, [], el('STRONG', {}, [], txt('t')))))).toBe(
      `${META}<h2><strong>t</strong></h2>`
    )
  })
})
