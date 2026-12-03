import { describe, expect, it } from 'vitest'
import { LABEL_HELPERS } from '../src/main/browser/label'
import { FakeNode, makeDoc } from './fakes/fakeDom'

// Slice 147a (L1 to L6): the helpers that name, value, row-label and read the text of an element, run on the tiny fake DOM.

interface Helpers {
  nameOf(el: FakeNode, max: number): string
  valueOf(el: FakeNode): string | null
  rowOf(el: FakeNode, name: string): string
  messageOf(el: FakeNode): string
  textOf(el: FakeNode): string
  isInert(el: FakeNode): boolean
  isAriaHidden(el: FakeNode): boolean
}
const helpers = (): Helpers => new Function(`return (() => { ${LABEL_HELPERS}; return { nameOf, valueOf, rowOf, messageOf, textOf, isInert, isAriaHidden } })()`)() as Helpers
const h = helpers()
const inDoc = (...nodes: FakeNode[]): FakeNode[] => {
  makeDoc(...nodes)
  return nodes
}

describe('LABEL_HELPERS', () => {
  it('L1: compiles inside an IIFE and declares the helpers', () => {
    expect(() => helpers()).not.toThrow()
    for (const f of Object.values(helpers())) expect(typeof f).toBe('function')
  })

  it('L2 nameOf: aria-labelledby first, then aria-label, label, text, button value, placeholder, title, name', () => {
    const h2 = new FakeNode('div', { id: 'h2' }, 'Register Time')
    const c1 = new FakeNode('div', { id: 'c1', role: 'checkbox', 'aria-label': '(Blank)', 'aria-labelledby': 'h2 c1' })
    const gone = new FakeNode('div', { role: 'checkbox', 'aria-label': 'Own', 'aria-labelledby': 'nope h2' })
    const plain = new FakeNode('div', { role: 'checkbox', 'aria-label': 'Own' })
    const box = new FakeNode('input', { type: 'checkbox', value: 'on' })
    const submit = new FakeNode('input', { type: 'submit', value: 'Save' })
    const qty = new FakeNode('input', { value: '3', placeholder: 'Qty' })
    const email = new FakeNode('input', {}, '', { labels: [new FakeNode('label', {}, 'Email')] })
    const long = new FakeNode('div', { 'aria-label': 'x'.repeat(400) })
    const select = new FakeNode('select', { title: 'Pick' }, 'a\nb')
    inDoc(h2, c1, gone, plain, box, submit, qty, email, long, select)
    expect(h.nameOf(c1, 80)).toBe('Register Time (Blank)')
    expect(h.nameOf(gone, 80)).toBe('Register Time')
    expect(h.nameOf(plain, 80)).toBe('Own')
    expect(h.nameOf(box, 80)).toBe('')
    expect(h.nameOf(submit, 80)).toBe('Save')
    expect(h.nameOf(qty, 80)).toBe('Qty')
    expect(h.nameOf(email, 80)).toBe('Email')
    expect(h.nameOf(long, 80)).toHaveLength(80)
    expect(h.nameOf(long, 300)).toHaveLength(300)
    expect(h.nameOf(select, 80)).toBe('Pick')
  })

  it('L3 valueOf: the value of a field, null for anything else and for a password', () => {
    const text = new FakeNode('input', { value: '3' })
    const empty = new FakeNode('input')
    const pass = new FakeNode('input', { type: 'password', value: 'secret' })
    const box = new FakeNode('input', { type: 'checkbox' })
    const select = new FakeNode('select', {}, '', { options: [new FakeNode('option', {}, 'One'), new FakeNode('option', {}, 'Two')], selectedIndex: 1 })
    const none = new FakeNode('select', {}, '', { options: [], selectedIndex: -1 })
    const button = new FakeNode('button', {}, 'Go')
    const long = new FakeNode('input', { value: 'y'.repeat(100) })
    inDoc(text, empty, pass, box, select, none, button, long)
    expect(h.valueOf(text)).toBe('3')
    expect(h.valueOf(empty)).toBe('')
    expect(h.valueOf(pass)).toBeNull()
    expect(h.valueOf(box)).toBeNull()
    expect(h.valueOf(select)).toBe('Two')
    expect(h.valueOf(none)).toBe('')
    expect(h.valueOf(button)).toBeNull()
    expect(h.valueOf(long)).toHaveLength(80)
  })

  it('L4 rowOf: the first cell with text, field values read, nothing in a header or when it equals the name', () => {
    const headBtn = new FakeNode('button', {}, 'User ID')
    const head = new FakeNode('tr').add(new FakeNode('th').add(headBtn))
    const edit = new FakeNode('input', { value: 'Item' })
    const target = new FakeNode('button', {}, 'Go')
    const editing = new FakeNode('tr').add(new FakeNode('td').add(edit), new FakeNode('td', {}, '20001430B').add(target))
    const same = new FakeNode('tr').add(new FakeNode('td').add(new FakeNode('span', {}, 'USER.A')))
    const sameBtn = new FakeNode('button', {}, 'USER.A')
    same.add(new FakeNode('td').add(sameBtn))
    const ends = new FakeNode('tr').add(new FakeNode('td', {}, 'USER.A'))
    const endsBtn = new FakeNode('button', {}, 'User ID USER.A')
    ends.add(new FakeNode('td').add(endsBtn))
    const amounts = new FakeNode('tr').add(new FakeNode('td', {}, '3'))
    // The spec's own example `Line Amount 3` in row `3` ends with ' 3' and so contradicts A4 (P1 of the report): `Line 3 Amount` contains the label without ending with it.
    const amountBtn = new FakeNode('button', {}, 'Line 3 Amount')
    amounts.add(new FakeNode('td').add(amountBtn))
    const lone = new FakeNode('button', {}, 'Lone')
    inDoc(head, editing, same, ends, amounts, lone)
    expect(h.rowOf(headBtn, 'User ID')).toBe('')
    expect(h.rowOf(target, 'Go')).toBe('Item')
    expect(h.rowOf(sameBtn, 'USER.A')).toBe('')
    expect(h.rowOf(endsBtn, 'User ID USER.A')).toBe('')
    expect(h.rowOf(amountBtn, 'Line 3 Amount')).toBe('3')
    expect(h.rowOf(lone, 'Lone')).toBe('')
  })

  it('L5 messageOf: aria-errormessage, else aria-describedby, else nothing', () => {
    const e1 = new FakeNode('div', { id: 'e1' }, 'Enter a valid email address.')
    const d1 = new FakeNode('div', { id: 'd1' }, 'Described.')
    const a = new FakeNode('input', { 'aria-errormessage': 'e1', 'aria-describedby': 'd1' })
    const b = new FakeNode('input', { 'aria-describedby': 'd1' })
    const c = new FakeNode('input')
    inDoc(e1, d1, a, b, c)
    expect(h.messageOf(a)).toBe('Enter a valid email address.')
    expect(h.messageOf(b)).toBe('Described.')
    expect(h.messageOf(c)).toBe('')
  })

  it('L6 textOf: the whole text without an inert part, else the text outside the inert parts', () => {
    const plain = new FakeNode('body').add(new FakeNode('p', {}, 'One'), new FakeNode('p', {}, 'Two'))
    inDoc(plain)
    expect(h.textOf(plain)).toBe('One\nTwo')
    const c = new FakeNode('div').add('C1', new FakeNode('span', { inert: '' }, 'C2'))
    const body = new FakeNode('body').add(
      new FakeNode('div', {}, 'A'),
      new FakeNode('div', { inert: '' }, 'B'),
      new FakeNode('script', {}, 'var x'),
      new FakeNode('div', {}, 'hidden', { display: 'none' }),
      c
    )
    inDoc(body)
    expect(h.textOf(body)).toBe('A\nC1')
  })

  it('isInert and isAriaHidden look at the element and its ancestors', () => {
    const inner = new FakeNode('button')
    const outer = new FakeNode('div', { inert: '' }).add(inner)
    const hidden = new FakeNode('div', { 'aria-hidden': 'true' }).add(new FakeNode('input'))
    const free = new FakeNode('button')
    inDoc(outer, hidden, free)
    expect(h.isInert(inner)).toBe(true)
    expect(h.isInert(free)).toBe(false)
    expect(h.isAriaHidden(hidden.children[0]!)).toBe(true)
    expect(h.isAriaHidden(free)).toBe(false)
  })
})
