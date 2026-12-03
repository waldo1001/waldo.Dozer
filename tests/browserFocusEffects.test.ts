import { describe, expect, it } from 'vitest'
import { effectLines, snapshotScript, type Snapshot } from '../src/main/browser/settle'
import { withEffects } from '../src/main/browser/toolset/effects'
import { setup } from './fakes/browserToolKit'
import { FakeNode, makeDoc } from './fakes/fakeDom'

// Slice 147b (F1 to F7): the field that has the focus and the fields that became invalid, in the answer of click, type and press_key.

type Focus = NonNullable<Snapshot['focus']>
const focus = (id: number, over: Partial<Focus> = {}): Focus => ({ id, label: '', checked: null, value: null, ...over })
const snap = (over: Partial<Snapshot> = {}): Snapshot => ({ dialogs: [], target: null, focus: null, invalid: [], ...over })
const target = (checked: string | null, value: string | null = null): Snapshot['target'] => ({ checked, value })
const dialog = (text: string): Snapshot['dialogs'][number] => ({ key: `|dialog|${text}`, text, buttons: [] })

describe('snapshotScript with a point (F1)', () => {
  it('compiles with and without a mark; the mark finds the element under the point; both keep the ids of the page', () => {
    const marking = snapshotScript(null, { x: 5, y: 6 }, true)
    const reading = snapshotScript(null, { x: 5, y: 6 }, false)
    expect(() => new Function('return ' + marking)).not.toThrow()
    expect(() => new Function('return ' + reading)).not.toThrow()
    expect(marking).toContain("Symbol.for('claunes.point')")
    expect(marking).toContain('elementFromPoint')
    expect(marking).toContain("Symbol.for('claunes.ids')")
    expect(reading).toContain("Symbol.for('claunes.ids')")
    expect(() => new Function('return ' + snapshotScript(null))).not.toThrow()
    expect(() => snapshotScript(null, { x: Number.NaN, y: 1 }, true)).toThrow()
  })
})

describe('effectLines without an element number (F2)', () => {
  it('the same field changed: a Value line; another field: one Focus line and no Value line', () => {
    expect(effectLines(snap({ focus: focus(1, { value: '3' }) }), snap({ focus: focus(1, { value: 'abc' }) }), null, 'u', 'u')).toEqual(['Value: "3" -> "abc"'])
    const label = 'textbox "Quantity" value "3" in row "Item"'
    expect(effectLines(snap({ focus: focus(1, { value: 'Item' }) }), snap({ focus: focus(2, { label, value: '3' }) }), null, 'u', 'u')).toEqual([`Focus: ${label}`])
    expect(effectLines(snap(), snap({ focus: focus(2, { label }) }), null, 'u', 'u')).toEqual([`Focus: ${label}`])
  })

  it('no focus after, or nothing changed: no line; the same checked box changing is a Checked line', () => {
    expect(effectLines(snap({ focus: focus(1, { value: '3' }) }), snap(), null, 'u', 'u')).toEqual([])
    expect(effectLines(snap({ focus: focus(1, { value: '3' }) }), snap({ focus: focus(1, { value: '3' }) }), null, 'u', 'u')).toEqual([])
    expect(effectLines(snap({ focus: focus(1, { checked: 'false' }) }), snap({ focus: focus(1, { checked: 'true' }) }), null, 'u', 'u')).toEqual(['Checked: false -> true'])
  })

  it('a value is cut at 80', () => {
    expect(effectLines(snap({ focus: focus(1, { value: 'x'.repeat(100) }) }), snap({ focus: focus(1, { value: 'y' }) }), null, 'u', 'u')).toEqual([`Value: "${'x'.repeat(80)}" -> "y"`])
  })
})

describe('effectLines for a click by x/y (F3, F4)', () => {
  it('F3: the element under the point changed and the focus moved', () => {
    const label = 'checkbox "Register Time (Blank)" in row "USER.A" [checked]'
    expect(effectLines(snap({ target: target('false'), focus: focus(1) }), snap({ target: target('true'), focus: focus(2, { label }) }), null, 'u', 'u', true)).toEqual([
      'Checked: false -> true',
      `Focus: ${label}`
    ])
  })

  it('F3: a Checked line of the target and a Checked change of the same focus give one line', () => {
    expect(effectLines(snap({ target: target('false'), focus: focus(1, { checked: 'false' }) }), snap({ target: target('true'), focus: focus(1, { checked: 'true' }) }), null, 'u', 'u', true)).toEqual([
      'Checked: false -> true'
    ])
  })

  it('F4: with an element number there is no Focus line', () => {
    expect(effectLines(snap({ focus: focus(1) }), snap({ focus: focus(2, { label: 'x' }) }), 12, 'u', 'u')).toEqual([])
  })
})

describe('effectLines for invalid fields (F5, F6)', () => {
  it('F5: only the fields that became invalid, at most 5', () => {
    expect(effectLines(snap({ invalid: [{ id: 7, label: 'L7' }] }), snap({ invalid: [{ id: 7, label: 'L7' }, { id: 8, label: 'L8' }] }), null, 'u', 'u')).toEqual(['Invalid: L8'])
    const seven = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, label: `L${i + 1}` }))
    expect(effectLines(snap(), snap({ invalid: seven }), null, 'u', 'u')).toEqual(['Invalid: L1', 'Invalid: L2', 'Invalid: L3', 'Invalid: L4', 'Invalid: L5'])
  })

  it('F5: the order is dialog, value, focus, invalid', () => {
    const lines = effectLines(
      snap({ target: target(null, '1'), focus: focus(1) }),
      snap({ dialogs: [dialog('Hi')], target: target(null, '2'), focus: focus(3, { label: 'F' }), invalid: [{ id: 9, label: 'L9' }] }),
      null,
      'u',
      'u',
      true
    )
    expect(lines).toEqual(['Dialog opened: "Hi"', 'Value: "1" -> "2"', 'Focus: F', 'Invalid: L9'])
  })

  it('F6: a changed address stands alone', () => {
    expect(effectLines(snap(), snap({ focus: focus(2, { label: 'F' }), invalid: [{ id: 9, label: 'L9' }] }), null, 'https://a/', 'https://b/')).toEqual(['Address: https://b/'])
  })
})

describe('withEffects hands the point to the snapshot (F7)', () => {
  const evaluates = (view: { sent: Array<{ method: string; params: Record<string, unknown> }> }): string[] =>
    view.sent.filter((s) => s.method === 'Runtime.evaluate' && String(s.params['expression']).includes('claunes-snapshot')).map((s) => String(s.params['expression']))
  const quiet = { sleep: async () => undefined }

  it('click by x/y marks before the action and only reads after it', async () => {
    const { pages, view } = await setup()
    const page = await pages.ensure('s1')
    view.answers.set('Runtime.evaluate', () => ({ result: { value: snap() } }))
    await withEffects(page, { x: 5, y: 6 }, async () => ({ text: 'Clicked at (5, 6).' }), quiet)
    const seen = evaluates(view)
    expect(seen[0]).toBe(snapshotScript(null, { x: 5, y: 6 }, true))
    expect(seen.length).toBeGreaterThan(1)
    for (const later of seen.slice(1)) expect(later).toBe(snapshotScript(null, { x: 5, y: 6 }, false))
  })

  it('press_key sends no point; an element number sends the number and no point', async () => {
    const { pages, view } = await setup()
    const page = await pages.ensure('s1')
    view.answers.set('Runtime.evaluate', () => ({ result: { value: snap() } }))
    await withEffects(page, { key: 'Tab' }, async () => ({ text: 'Pressed Tab.' }), quiet)
    expect(evaluates(view)[0]).toBe(snapshotScript(null, null, true))
    const other = await setup()
    const page2 = await other.pages.ensure('s1')
    other.view.answers.set('Runtime.evaluate', () => ({ result: { value: snap() } }))
    await withEffects(page2, { element: 3 }, async () => ({ text: 'Clicked.' }), quiet)
    expect(evaluates(other.view)[0]).toBe(snapshotScript(3, null, true))
  })

  it('a snapshot answer without invalid is accepted', async () => {
    const { pages, view } = await setup()
    const page = await pages.ensure('s1')
    const old = { dialogs: [], target: null, focus: null }
    const moved = { dialogs: [], target: null, focus: focus(2, { label: 'button "After"' }) }
    let i = 0
    view.answers.set('Runtime.evaluate', () => ({ result: { value: i++ === 0 ? old : moved } }))
    const result = await withEffects(page, { key: 'Tab' }, async () => ({ text: 'Pressed Tab.' }), quiet)
    expect(result.text).toBe('Pressed Tab.\nFocus: button "After"')
  })
})

// A tiny DOM to run the script: the repo has no jsdom. The real DOM is proven in the smoke.
const live = (node: FakeNode): FakeNode => Object.assign(node, { isConnected: true })
function runSnapshot(body: FakeNode[], active: FakeNode | null, win: Record<symbol, unknown> = {}): Snapshot {
  const doc = makeDoc(...body) as unknown as Record<string, unknown>
  doc['activeElement'] = active
  return new Function('document', 'window', 'return ' + snapshotScript(null))(doc, win) as Snapshot
}

describe('the snapshot reads the focus and the invalid fields', () => {
  it('a field has an id the page keeps, a label with its value and row, and a body or nothing gives null', () => {
    const win: Record<symbol, unknown> = {}
    const head = new FakeNode('div', { id: 'h' }, 'Quantity')
    const input = live(new FakeNode('input', { 'aria-labelledby': 'h' }, '', { value: '3' }))
    const row = new FakeNode('tr').add(new FakeNode('td').add(new FakeNode('input', {}, '', { value: 'Item' })), new FakeNode('td').add(input))
    const first = runSnapshot([head, new FakeNode('table').add(row)], input, win)
    expect(first.focus).toEqual({ id: 1, label: 'input "Quantity" value "3" in row "Item"', checked: null, value: '3' })
    expect(runSnapshot([head, new FakeNode('table').add(row)], input, win).focus!.id).toBe(1)
    expect(runSnapshot([], null).focus).toBeNull()
    expect(runSnapshot([], new FakeNode('body')).focus).toBeNull()
  })

  it('a password field has a label without its value', () => {
    const pw = live(new FakeNode('input', { type: 'password', 'aria-label': 'Password' }, '', { value: 'hunter2' }))
    const seen = runSnapshot([pw], pw).focus!
    expect(seen.label).toBe('input "Password"')
    expect(seen.value).toBeNull()
    expect(JSON.stringify(seen)).not.toContain('hunter2')
  })

  it('a field marked invalid is listed with its message; an inert one is not; at most 20', () => {
    const tip = new FakeNode('div', { id: 'tip' }, 'Not a number.')
    const head = new FakeNode('div', { id: 'h' }, 'Quantity')
    const bad = new FakeNode('input', { 'aria-invalid': 'true', 'aria-labelledby': 'h tip', 'aria-errormessage': 'tip' }, '', { value: 'abc' })
    const behind = new FakeNode('div', { inert: '' }).add(new FakeNode('input', { 'aria-invalid': 'true', 'aria-label': 'Behind' }))
    const seen = runSnapshot([head, tip, bad, behind], null).invalid
    expect(seen).toEqual([{ id: 1, label: 'input "Quantity Not a number." value "abc": Not a number.' }])
    const many = Array.from({ length: 25 }, (_, i) => new FakeNode('input', { 'aria-invalid': 'true', 'aria-label': `F${i + 1}` }))
    expect(runSnapshot(many, null).invalid).toHaveLength(20)
  })
})
