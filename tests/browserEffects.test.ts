import { describe, expect, it } from 'vitest'
import { SETTLE_STEPS, SETTLE_STEP_MS, effectLines, snapshotScript, type Snapshot } from '../src/main/browser/settle'
import { withEffects } from '../src/main/browser/toolset/effects'
import { setup } from './fakes/browserToolKit'
import { FakeNode, makeDoc } from './fakes/fakeDom'

// Slice 142b: what a click, a typed text or a key did (B3 the snapshot, B4 withEffects).

const empty: Snapshot = { dialogs: [], target: null, focus: null, invalid: [] }
const focusOf = (id: number, value: string | null): NonNullable<Snapshot['focus']> => ({ id, label: '', checked: null, value })
const dialog = (text: string, buttons: Snapshot['dialogs'][number]['buttons'] = []): Snapshot['dialogs'][number] => ({ key: `|dialog|${text}`, text, buttons })
const snap = (over: Partial<Snapshot> = {}): Snapshot => ({ ...empty, ...over })
const MARK = "Symbol.for('claunes.read')"

/** Scripts the snapshot evaluates of a view, in order; the last one repeats. Everything else is answered as unscripted. */
function scriptSnapshots(view: { answers: Map<string, unknown>; sent: Array<{ method: string; params: Record<string, unknown> }> }, snapshots: Array<Snapshot | null>): { calls: () => number } {
  let i = 0
  view.answers.set('Runtime.evaluate', (params: Record<string, unknown>) => {
    if (!String(params['expression']).includes('claunes-snapshot')) return { result: {} }
    const value = snapshots[Math.min(i, snapshots.length - 1)]
    i += 1
    return value === null ? { result: {} } : { result: { value } }
  })
  return { calls: () => i }
}

const snapshotEvaluates = (view: { sent: Array<{ method: string; params: Record<string, unknown> }> }) =>
  view.sent.filter((s) => s.method === 'Runtime.evaluate' && String(s.params['expression']).includes('claunes-snapshot'))

describe('snapshotScript (T8)', () => {
  it('compiles with and without an element number and reads the registry', () => {
    expect(() => new Function('return ' + snapshotScript(null))).not.toThrow()
    const withElement = snapshotScript(12)
    expect(() => new Function('return ' + withElement)).not.toThrow()
    expect(withElement).toContain('12')
    expect(withElement).toContain(MARK)
  })

  it('the constants of B3 and B4', () => {
    expect(SETTLE_STEP_MS).toBe(100)
    expect(SETTLE_STEPS).toBe(10)
  })
})

// A tiny DOM, enough to run snapshotScript (the repo has no jsdom): no dialogs, no frames, an active element and a registry.
const field = (type: string | undefined, value: string): FakeNode =>
  Object.assign(new FakeNode('input', type === undefined ? {} : { type }, '', { value }), { isConnected: true })
function runSnapshot(element: number | null, active: FakeNode | null, elements: FakeNode[] = []): Snapshot {
  const doc = Object.assign(makeDoc(...elements, ...(active && !elements.includes(active) ? [active] : [])), { activeElement: active })
  const win = { [Symbol.for('claunes.read')]: { elements, labels: [], frames: [], grids: [] } }
  return new Function('document', 'window', 'return ' + snapshotScript(element))(doc, win) as Snapshot
}

describe('snapshotScript never reads a password (review FIX 1)', () => {
  it('the focus and the target of a password field give null, whatever the case of its type', () => {
    for (const type of ['password', 'PASSWORD', 'Password']) {
      const pw = field(type, 'hunter2')
      expect(runSnapshot(null, pw).focus?.value ?? null).toBeNull()
      expect(JSON.stringify(runSnapshot(null, pw))).not.toContain('hunter2')
      expect(runSnapshot(1, pw, [pw]).target).toEqual({ checked: null, value: null })
    }
  })

  it('a text field still gives its value, so the Value lines keep working', () => {
    const text = field('text', '100')
    expect(runSnapshot(null, text).focus?.value).toBe('100')
    expect(runSnapshot(1, text, [text]).target).toEqual({ checked: null, value: '100' })
  })

  it('so a Tab away from a password field cannot print it', () => {
    const pw = field('password', 'hunter2')
    const button = field('submit', '')
    const lines = effectLines(runSnapshot(null, pw), runSnapshot(null, button), null, 'u', 'u')
    expect(lines.join('\n')).not.toContain('hunter2')
    expect(JSON.stringify(runSnapshot(null, pw))).not.toContain('hunter2')
  })
})

describe('effectLines (T9 to T11)', () => {
  it('T9: nothing changed gives no line; a new address gives only the address line', () => {
    expect(effectLines(empty, empty, null, 'https://a/', 'https://a/')).toEqual([])
    const opened = snap({ dialogs: [dialog('hello')] })
    expect(effectLines(empty, opened, null, 'https://a/', 'https://b/')).toEqual(['Address: https://b/'])
  })

  it('T10: a dialog opened, closed, two closed, closed and opened', () => {
    const ok = dialog('The field ...', [{ label: 'button "OK"', x: 411, y: 537 }])
    expect(effectLines(empty, snap({ dialogs: [ok] }), null, 'u', 'u')).toEqual(['Dialog opened: "The field ..."', '  button "OK" at (411, 537)'])
    expect(effectLines(snap({ dialogs: [ok] }), empty, null, 'u', 'u')).toEqual(['Dialog closed.'])
    expect(effectLines(snap({ dialogs: [ok, dialog('other')] }), empty, null, 'u', 'u')).toEqual(['Dialog closed.'])
    expect(effectLines(snap({ dialogs: [dialog('old')] }), snap({ dialogs: [ok] }), null, 'u', 'u')).toEqual([
      'Dialog closed.',
      'Dialog opened: "The field ..."',
      '  button "OK" at (411, 537)'
    ])
    expect(effectLines(snap({ dialogs: [ok] }), snap({ dialogs: [ok] }), null, 'u', 'u')).toEqual([])
  })

  it('T11: checked, value, the cut at 80, the focus without an element, no lines without a later snapshot', () => {
    const t = (checked: string | null, value: string | null): Snapshot => snap({ target: { checked, value } })
    expect(effectLines(t('true', null), t('false', null), 12, 'u', 'u')).toEqual(['Checked: true -> false'])
    expect(effectLines(t(null, '100'), t(null, '150'), 12, 'u', 'u')).toEqual(['Value: "100" -> "150"'])
    const long = 'x'.repeat(100)
    expect(effectLines(t(null, long), t(null, 'y'), 12, 'u', 'u')).toEqual([`Value: "${'x'.repeat(80)}" -> "y"`])
    expect(effectLines(snap({ focus: focusOf(1, '100') }), snap({ focus: focusOf(1, '1007') }), null, 'u', 'u')).toEqual(['Value: "100" -> "1007"'])
    expect(effectLines(snap({ focus: focusOf(1, '100') }), snap({ focus: focusOf(1, '1007') }), 12, 'u', 'u')).toEqual([])
    expect(effectLines(t('true', null), null, 12, 'u', 'u')).toEqual([])
    expect(effectLines(empty, null, null, 'u', 'v')).toEqual(['Address: v'])
  })
})

describe('withEffects (T12 to T14)', () => {
  const sleeper = () => {
    const calls: number[] = []
    return { calls, sleep: async (ms: number) => void calls.push(ms) }
  }

  it('T12: an unscripted snapshot returns the result of the action at once, without waiting', async () => {
    const { pages } = await setup()
    const page = await pages.ensure('s1')
    const s = sleeper()
    expect(await withEffects(page, {}, async () => ({ text: 'Clicked at (1, 1).' }), s)).toEqual({ text: 'Clicked at (1, 1).' })
    expect(s.calls).toEqual([])
  })

  it('T13: before, the action, two settle steps; the lines of effectLines follow the text', async () => {
    const { pages, view } = await setup()
    const page = await pages.ensure('s1')
    const s0 = snap()
    const s1 = snap({ dialogs: [dialog('Hi', [{ label: 'button "OK"', x: 1, y: 2 }])] })
    scriptSnapshots(view, [s0, s1, s1])
    const s = sleeper()
    let ranAfter = -1
    const result = await withEffects(
      page,
      {},
      async () => {
        ranAfter = snapshotEvaluates(view).length
        return { text: 'Clicked at (1, 1).' }
      },
      s
    )
    expect(ranAfter).toBe(1)
    expect(s.calls).toEqual([100, 100])
    expect(snapshotEvaluates(view)).toHaveLength(3)
    expect(result).toEqual({ text: ['Clicked at (1, 1).', ...effectLines(s0, s1, null, view.url(), view.url())].join('\n') })
  })

  it('T14: a page that keeps changing is read ten times and the last one counts; an error result comes back unchanged', async () => {
    const { pages, view } = await setup()
    const page = await pages.ensure('s1')
    const changing: Snapshot[] = [snap(), ...Array.from({ length: 10 }, (_, i) => snap({ focus: focusOf(1, String(i)) }))]
    scriptSnapshots(view, changing)
    const s = sleeper()
    const result = await withEffects(page, {}, async () => ({ text: 'Typed 1 characters.' }), s)
    expect(s.calls).toEqual(Array(10).fill(100))
    expect(snapshotEvaluates(view)).toHaveLength(11)
    expect(result.text).toBe(['Typed 1 characters.', ...effectLines(changing[0]!, changing[10]!, null, view.url(), view.url())].join('\n'))

    const again = await setup()
    const page2 = await again.pages.ensure('s1')
    scriptSnapshots(again.view, [snap()])
    const s2 = sleeper()
    const failed = { text: 'Unknown key.', isError: true }
    expect(await withEffects(page2, {}, async () => failed, s2)).toEqual(failed)
    expect(snapshotEvaluates(again.view)).toHaveLength(1)
    expect(s2.calls).toEqual([])
  })

  it('an element number of the input is passed to the snapshot script', async () => {
    const { pages, view } = await setup()
    const page = await pages.ensure('s1')
    scriptSnapshots(view, [snap()])
    await withEffects(page, { element: 12 }, async () => ({ text: 'x' }), sleeper())
    expect(String(snapshotEvaluates(view)[0]!.params['expression'])).toContain('const ELEMENT = 12')
    const none = await setup()
    const page2 = await none.pages.ensure('s1')
    scriptSnapshots(none.view, [snap()])
    await withEffects(page2, { element: 0 }, async () => ({ text: 'x' }), sleeper())
    expect(String(snapshotEvaluates(none.view)[0]!.params['expression'])).toContain('const ELEMENT = null')
  })
})

describe('through the toolset (T15)', () => {
  it('click answers its own line, the lines of what happened, and the notes of the page last; scroll sends no snapshot', async () => {
    const { pages, view, tools } = await setup()
    const page = await pages.ensure('s1')
    const open = snap({ dialogs: [dialog('The field No. of table Sales Line', [{ label: 'button "OK"', x: 411, y: 537 }])] })
    scriptSnapshots(view, [snap(), open, open])
    page.note('Something happened.')
    const result = await tools.click({ x: 5, y: 5 })
    expect(result.text).toBe('Clicked at (5, 5).\nDialog opened: "The field No. of table Sales Line"\n  button "OK" at (411, 537)\n\nNote: Something happened.')
    expect(result.isError).toBeUndefined()

    const other = await setup()
    scriptSnapshots(other.view, [snap(), open, open])
    await other.tools.scroll({ dy: 1 })
    expect(snapshotEvaluates(other.view)).toHaveLength(0)
  })
})
