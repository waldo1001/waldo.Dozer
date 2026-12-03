import { describe, expect, it } from 'vitest'
import { FakeNode, runRead, runReadFull } from './fakes/fakeDom'

// Slice 147a (R1 to R6): READ_PAGE_SCRIPT on a page that keeps an earlier page behind the one in use.

const button = (name: string, top = 0) => new FakeNode('button', {}, name, { rect: { left: 0, top, width: 100, height: 20 } })

describe('READ_PAGE_SCRIPT on the page in use', () => {
  it('R1: an inert part gets no numbers, no grids and no text, and is counted', () => {
    const behind = new FakeNode('div', { inert: '' }, 'BEHIND TEXT').add(
      button('Behind 1'),
      button('Behind 2'),
      new FakeNode('table', { 'aria-label': 'Behind grid' }).add(new FakeNode('tr').add(new FakeNode('td', {}, 'B.ROW')))
    )
    const value = runRead([behind, button('Front')])
    expect(value.elements.map((e) => e.name)).toEqual(['Front'])
    expect(value.total).toBe(1)
    expect(value.inert).toBe(2)
    expect(value.grids).toEqual([])
    expect(value.texts.map((t) => t.text).join('\n')).not.toContain('BEHIND TEXT')
  })

  it('R2: an aria-hidden input inside a checkbox role is left out without a note', () => {
    const box = new FakeNode('div', { role: 'checkbox', 'aria-checked': 'false' }).add(new FakeNode('input', { type: 'checkbox', 'aria-hidden': 'true' }))
    const value = runRead([box])
    expect(value.elements).toHaveLength(1)
    expect(value.elements[0]).toMatchObject({ role: 'checkbox', state: 'unchecked' })
    expect(value.total).toBe(1)
    expect(value.inert).toBe(0)
  })

  it('R3: an inert iframe is not listed', () => {
    expect(runRead([new FakeNode('iframe', { inert: '' })]).frames).toEqual([])
  })

  it('R4: above 300 the ones in view come first, the list stays in page order', () => {
    const body = Array.from({ length: 310 }, (_, i) => button(`B${i + 1}`, i < 290 ? 2000 : 10))
    const value = runRead(body)
    expect(value.total).toBe(310)
    expect(value.elements).toHaveLength(300)
    const names = value.elements.map((e) => e.name)
    for (let i = 291; i <= 310; i++) expect(names).toContain(`B${i}`)
    expect(value.elements.map((e) => e.n)).toEqual(Array.from({ length: 300 }, (_, i) => i + 1))
    const order = names.map((n) => Number(n.slice(1)))
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('R5: an invalid field is numbered before the cap, named with its message, and only 20 count', () => {
    const tip = new FakeNode('div', { id: 'tip' }, 'Not a number.')
    const head = new FakeNode('div', { id: 'h' }, 'Quantity')
    const bad = new FakeNode('input', { 'aria-invalid': 'true', 'aria-labelledby': 'h tip', value: 'abc' }, '', { rect: { left: 0, top: 3000, width: 100, height: 20 } })
    const value = runRead([head, tip, ...Array.from({ length: 309 }, (_, i) => button(`B${i + 1}`, 10)), bad])
    expect(value.total).toBe(310)
    expect(value.elements).toHaveLength(300)
    const found = value.elements.find((e) => e.invalid)
    expect(found).toBeTruthy()
    expect(found!.name).toBe('Quantity Not a number.')
    expect(found!.value).toBe('abc')
    const many = runRead(Array.from({ length: 21 }, (_, i) => new FakeNode('input', { 'aria-invalid': 'true', 'aria-label': `F${i + 1}` })))
    expect(many.elements.filter((e) => e.invalid)).toHaveLength(20)
    expect(many.elements[20]).toMatchObject({ name: 'F21', invalid: false })
  })

  it('R6: the registry label keeps the role, the name and the row, without the value', () => {
    const head = new FakeNode('th', { id: 'h3' }, 'Quantity')
    const row = new FakeNode('tr').add(new FakeNode('td', {}, 'USER.A'), new FakeNode('td').add(new FakeNode('input', { value: '3', 'aria-labelledby': 'h3' })))
    const { registry } = runReadFull([new FakeNode('table').add(new FakeNode('tr').add(head), row)])
    expect(registry.labels).toEqual(['input "Quantity" in row "USER.A"'])
  })
})
