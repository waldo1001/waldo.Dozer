import { describe, expect, it } from 'vitest'
import { cleanCopyHtml, type CopyNode } from '../src/renderer/src/copy/cleanCopy'

const M = '<meta charset="utf-8">'
const NBSP = ' '
const EM_SPACE = ' '
const txt = (text: string): CopyNode => ({ kind: 'text', text })
const el = (tag: string, attrs: Record<string, string>, classes: string[], ...children: CopyNode[]): CopyNode => ({
  kind: 'element',
  tag,
  attrs,
  classes,
  children
})
const one = (...nodes: CopyNode[]): string => cleanCopyHtml([{ ancestors: [], contents: nodes }])
const range = (ancestors: CopyNode[], ...contents: CopyNode[]): string => cleanCopyHtml([{ ancestors, contents }])
const p = (...c: CopyNode[]): CopyNode => el('p', {}, [], ...c)

describe('clean copy: visible whitespace and hidden ancestors (slice 41)', () => {
  it('T1 a whitespace-only strong between words keeps the space', () => {
    expect(one(p(txt('x'), el('strong', {}, [], txt(' ')), txt('y')))).toBe(`${M}<p>x y</p>`)
  })

  it('T2 the same holds for b, em, i, del, s, code and a', () => {
    for (const tag of ['b', 'em', 'i', 'del', 's', 'code']) {
      expect(one(p(txt('x'), el(tag, {}, [], txt(' ')), txt('y')))).toBe(`${M}<p>x y</p>`)
    }
    expect(one(p(txt('x'), el('a', { href: 'https://x.test' }, [], txt(' ')), txt('y')))).toBe(`${M}<p>x y</p>`)
  })

  it('T3 a p holding only a blank or empty inline element writes nothing', () => {
    expect(one(p(el('strong', {}, [], txt(' '))))).toBe(M)
    expect(one(p(el('strong', {}, [])))).toBe(M)
  })

  it('T4 a p with a non-breaking space stays', () => {
    expect(one(p(txt(NBSP)))).toBe(`${M}<p>${NBSP}</p>`)
  })

  it('T5 a p with an em space stays', () => {
    expect(one(p(txt(EM_SPACE)))).toBe(`${M}<p>${EM_SPACE}</p>`)
  })

  it('T6 a strong with a non-breaking space stays', () => {
    expect(one(p(el('strong', {}, [], txt(NBSP))))).toBe(`${M}<p><strong>${NBSP}</strong></p>`)
  })

  it('T7 a whitespace-only pre, with or without code, writes nothing', () => {
    expect(one(el('pre', {}, [], txt(' \n')))).toBe(M)
    expect(one(el('pre', {}, [], el('code', {}, [], txt(' \n'))))).toBe(M)
  })

  it('T8 an ol around an empty li writes nothing', () => {
    expect(one(p(txt('a')), el('ol', {}, [], txt('\n'), el('li', {}, [])))).toBe(`${M}<p>a</p>`)
  })

  it('T9 an empty li in the middle of a list goes', () => {
    const li = (...c: CopyNode[]): CopyNode => el('li', {}, [], ...c)
    expect(one(el('ol', {}, [], li(txt('one')), li(), li(txt('three'))))).toBe(`${M}<ol><li>one</li><li>three</li></ol>`)
  })

  it('T10 contents of a non-breaking space stay; contents of space and newline go', () => {
    expect(one(txt(NBSP))).toBe(`${M}${NBSP}`)
    expect(one(txt(' \n'))).toBe(M)
  })

  it('T11 a range under a hidden ancestor writes nothing', () => {
    const ancestors = [el('div', { hidden: '' }, []), el('pre', {}, []), el('code', {}, [])]
    expect(range(ancestors, txt('x'))).toBe(M)
  })

  it('T12 a range directly in a closed details keeps only summary children', () => {
    const d = [el('details', {}, [])]
    expect(range(d, el('summary', {}, [], txt('s')), p(txt('b')))).toBe(`${M}s`)
    expect(range(d, txt('b'))).toBe(M)
  })

  it('T13 a range inside the summary of a closed details is written', () => {
    expect(range([el('details', {}, []), el('summary', {}, [])], txt('s'))).toBe(`${M}s`)
  })

  it('T14 a range in the body of a closed details writes nothing', () => {
    expect(range([el('details', {}, []), p()], txt('b'))).toBe(M)
  })

  it('T15 an open details changes nothing', () => {
    const d = [el('details', { open: '' }, [])]
    expect(range(d, el('summary', {}, [], txt('s')), p(txt('b')))).toBe(`${M}s<p>b</p>`)
  })
})
