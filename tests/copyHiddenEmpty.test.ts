import { describe, expect, it } from 'vitest'
import { cleanCopyHtml, EMPTY_CLEAN_COPY, type CopyNode } from '../src/renderer/src/copy/cleanCopy'

const M = '<meta charset="utf-8">'
const txt = (text: string): CopyNode => ({ kind: 'text', text })
const el = (tag: string, attrs: Record<string, string>, classes: string[], ...children: CopyNode[]): CopyNode => ({
  kind: 'element',
  tag,
  attrs,
  classes,
  children
})
const one = (...nodes: CopyNode[]): string => cleanCopyHtml([{ ancestors: [], contents: nodes }])

describe('clean copy: hidden and empty content (slice 39)', () => {
  it('T1 a hidden element writes nothing, with its content', () => {
    expect(one(el('div', { hidden: '' }, [], el('p', {}, [], txt('x'))), el('p', {}, [], txt('y')))).toBe(`${M}<p>y</p>`)
  })

  it('T2 hidden with any value writes nothing', () => {
    expect(one(el('span', { hidden: 'until-found' }, [], txt('x')), txt('y'))).toBe(`${M}y`)
  })

  it('T3 a closed details writes only its summary text', () => {
    const d = el('details', {}, [], el('summary', {}, [], txt('s')), el('p', {}, [], txt('b')))
    expect(one(d)).toBe(`${M}s`)
  })

  it('T4 an open details writes all its children', () => {
    const d = el('details', { open: '' }, [], el('summary', {}, [], txt('s')), el('p', {}, [], txt('b')))
    expect(one(d)).toBe(`${M}s<p>b</p>`)
  })

  it('T5 an ol around an empty li writes nothing', () => {
    expect(one(el('p', {}, [], txt('a')), el('ol', {}, [], txt('\n'), el('li', {}, [])))).toBe(`${M}<p>a</p>`)
  })

  it('T6 an empty or whitespace-only pre writes nothing', () => {
    expect(one(el('p', {}, [], txt('a')), el('pre', {}, []))).toBe(`${M}<p>a</p>`)
    expect(one(el('p', {}, [], txt('a')), el('pre', {}, [], txt(' \n')))).toBe(`${M}<p>a</p>`)
  })

  it('T7 a code block leaves no empty div from .md-actions', () => {
    const block = el(
      'div',
      {},
      ['md-code'],
      el('pre', {}, [], txt('x')),
      el('div', {}, ['md-actions'], el('button', {}, [], txt('Copy')))
    )
    expect(one(block)).toBe(`${M}<div><pre>x</pre></div>`)
  })

  it('T8 a p holding only br stays; hr stays', () => {
    expect(one(el('p', {}, [], el('br', {}, [])))).toBe(`${M}<p><br></p>`)
    expect(one(el('hr', {}, []))).toBe(`${M}<hr>`)
  })

  it('T9 an empty td stays so the columns hold', () => {
    const t = el('table', {}, [], el('tbody', {}, [], el('tr', {}, [], el('td', {}, [], txt('a')), el('td', {}, []))))
    expect(one(t).match(/<td style=/g)).toHaveLength(2)
  })

  it('T10 a range with ancestors and no contents writes no shells', () => {
    const ul = el('ul', {}, []), li = el('li', {}, [])
    expect(cleanCopyHtml([{ ancestors: [ul, li], contents: [] }])).toBe(M)
    const table = el('table', {}, []), tbody = el('tbody', {}, []), tr = el('tr', {}, [])
    expect(cleanCopyHtml([{ ancestors: [table, tbody, tr], contents: [] }])).toBe(M)
  })

  it('T11 an img alone or whitespace text alone leaves exactly the meta', () => {
    expect(one(el('img', {}, []))).toBe(M)
    expect(one(txt('  \n'))).toBe(M)
  })

  it('T12 an empty strong writes nothing; EMPTY_CLEAN_COPY is the meta', () => {
    expect(one(el('p', {}, [], el('strong', {}, [])))).toBe(M)
    expect(EMPTY_CLEAN_COPY).toBe(M)
  })
})
