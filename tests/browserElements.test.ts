import { describe, expect, it } from 'vitest'
import { CHAIN_AFTER_SCRIPT, chainScript, locate, locateScript, scrollReport, type ScrollEntry, type ScrollSpot } from '../src/main/browser/elements'
import { setup } from './fakes/browserToolKit'

// Slice 141 (B1, B5): finding an element by its number, and the scroll chain with its report.

const compiles = (script: string): void => {
  expect(() => new Function('return ' + script)).not.toThrow()
}

describe('the scripts (T1)', () => {
  it('T1: each compiles; locateScript holds the registry, scrollIntoView and the number; chainScript the scroll key and the point', () => {
    compiles(locateScript(12, true))
    compiles(locateScript(12, false))
    compiles(chainScript(400, 250))
    compiles(CHAIN_AFTER_SCRIPT)
    const located = locateScript(12, true)
    expect(located).toContain("Symbol.for('claunes.read')")
    expect(located).toContain('scrollIntoView')
    expect(located).toContain('12')
    const chain = chainScript(400, 250)
    expect(chain).toContain("Symbol.for('claunes.scroll')")
    expect(chain).toContain('400')
    expect(chain).toContain('250')
  })
})

describe('locate (T2, T3)', () => {
  it('T2: an ok answer gives the point and the label, from one awaited evaluate', async () => {
    const { pages, view } = await setup()
    const page = await pages.ensure('s1')
    const label = 'checkbox "Register Time" in row "USER.J"'
    view.evaluate(locateScript(12, true), { kind: 'ok', x: 436, y: 342, label })
    const start = view.sent.length
    expect(await locate(page, 12, true)).toEqual({ ok: true, x: 436, y: 342, label })
    const sent = view.sent.slice(start)
    expect(sent).toHaveLength(1)
    expect(sent[0]!.method).toBe('Runtime.evaluate')
    expect(sent[0]!.params).toMatchObject({ expression: locateScript(12, true), awaitPromise: true, returnByValue: true })
  })

  it('T3: none, gone, outside and covered give their texts; an exception is none; a bad number sends nothing', async () => {
    const { pages, view } = await setup()
    const page = await pages.ensure('s1')
    const script = locateScript(12, true)
    const answers: Array<[unknown, string]> = [
      [{ kind: 'none' }, 'There is no element 12. Read the page first.'],
      [{ kind: 'gone' }, 'Element 12 is no longer on the page. Read the page again.'],
      [{ kind: 'outside' }, 'Element 12 could not be brought into view.'],
      [{ kind: 'covered', by: 'dialog "Confirm"' }, 'Element 12 is covered by dialog "Confirm". Close it or click by coordinates.']
    ]
    for (const [value, text] of answers) {
      view.answers.set('Runtime.evaluate', { result: { value } })
      expect(await locate(page, 12, true)).toEqual({ ok: false, text })
    }
    view.answers.set('Runtime.evaluate', () => {
      throw new Error('boom')
    })
    expect(await locate(page, 12, true)).toEqual({ ok: false, text: 'There is no element 12. Read the page first.' })
    view.answers.set('Runtime.evaluate', { exceptionDetails: { text: 'x' } })
    expect(await locate(page, 12, true)).toEqual({ ok: false, text: 'There is no element 12. Read the page first.' })
    expect(script).toContain('12')
    for (const value of [{ kind: 'ok', label: 'x' }, { kind: 'ok', x: '4', y: 5, label: 'x' }, { kind: 'ok', x: 4, y: Number.NaN, label: 'x' }]) {
      view.answers.set('Runtime.evaluate', { result: { value } })
      expect(await locate(page, 12, true)).toEqual({ ok: false, text: 'There is no element 12. Read the page first.' })
    }
    view.answers.delete('Runtime.evaluate')
    const start = view.sent.length
    for (const value of [0, 1.5, '3'] as const) {
      expect(await locate(page, value, true)).toEqual({ ok: false, text: `There is no element ${value}. Read the page first.` })
    }
    expect(view.sent.length).toBe(start)
  })
})

describe('scrollReport (T4 to T7)', () => {
  const grid = (over: Partial<ScrollEntry> = {}): ScrollEntry => ({ what: 'region "grid scroller" (frame 1)', left: 0, top: 0, maxLeft: 5281, maxTop: 21, ...over })
  const page = (over: Partial<ScrollEntry> = {}): ScrollEntry => ({ what: 'the page', left: 0, top: 0, maxLeft: 0, maxTop: 1600, ...over })
  const spot = (e: ScrollEntry): ScrollSpot => ({ left: e.left, top: e.top, maxLeft: e.maxLeft, maxTop: e.maxTop })

  it('T4: the first entry that moved is named with its new place', () => {
    const before = [grid(), page()]
    const after = [spot(grid({ left: 3000 })), spot(page())]
    expect(scrollReport(before, after, 3000, 0, 640, 400, false)).toBe('Scrolled region "grid scroller" (frame 1) to (3000, 0) of (5281, 21).')
  })

  it('T5: at the right end, and an entry already at its end gives the same sentence', () => {
    const before = [grid(), page()]
    const after = [spot(grid({ left: 5281 })), spot(page())]
    expect(scrollReport(before, after, 3000, 0, 640, 400, false)).toBe('Scrolled region "grid scroller" (frame 1) to (5281, 0) of (5281, 21). At the right end.')
    const atEnd = [grid({ left: 5281 }), page()]
    expect(scrollReport(atEnd, atEnd.map(spot), 3000, 0, 640, 400, false)).toBe('Scrolled region "grid scroller" (frame 1) to (5281, 0) of (5281, 21). At the right end.')
  })

  it('T6: the page, and the end notes in their order', () => {
    const before = [grid(), page()]
    expect(scrollReport(before, [spot(grid()), spot(page({ top: 600 }))], 0, 600, 640, 400, false)).toBe('Scrolled the page to (0, 600) of (0, 1600).')
    const down = [grid(), page({ top: 800 })]
    expect(scrollReport(down, [spot(grid()), spot(page({ top: 0 }))], 0, -600, 640, 400, false)).toBe('Scrolled the page to (0, 0) of (0, 1600). At the top.')
    expect(scrollReport(before, [spot(grid({ top: 21 })), spot(page({ top: 1600 }))], -1, 5000, 640, 400, false)).toBe('Scrolled region "grid scroller" (frame 1) to (0, 21) of (5281, 21). At the left end. At the bottom.')
    expect(scrollReport([page()], [spot(page({ top: 1600 }))], -1, 5000, 640, 400, false)).toBe('Scrolled the page to (0, 1600) of (0, 1600). At the left end. At the bottom.')
  })

  it('T7: nothing scrolls on that axis, a frame that is not readable, and a null after entry is skipped', () => {
    const still = [grid({ maxLeft: 0, maxTop: 0 }), page({ maxTop: 0 })]
    expect(scrollReport(still, still.map(spot), 0, 600, 640, 400, false)).toBe('Nothing scrolled at (640, 400).')
    expect(scrollReport(still, still.map(spot), 0, 600, 640, 400, true)).toBe('The wheel turned over a frame that is not readable.')
    const before = [grid(), page()]
    expect(scrollReport(before, [null, spot(page({ top: 600 }))], 0, 600, 640, 400, false)).toBe('Scrolled the page to (0, 600) of (0, 1600).')
  })
})
