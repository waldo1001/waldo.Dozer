import { describe, expect, it } from 'vitest'
import { pointerScript } from '../src/main/browser/pointer'
import { locateScript } from '../src/main/browser/elements'
import { click as clickTool } from '../src/main/browser/toolset/click'
import { isSnapshotEvaluate, onlyTheFrameWait, REZOOM_FRAMES, setup } from './fakes/browserToolKit'

// Slice 112a B4 and 120b, moved in slice 138 (B6): click and the pointer.

describe('click (T17)', () => {
  it('waits two frames, moves, presses and releases at the coordinates', async () => {
    const { view, tools } = await setup()
    const start = view.sent.length
    const result = await tools.click({ x: 100, y: 60 })
    expect(result).toEqual({ text: 'Clicked at (100, 60).' })
    const sent = view.sent.slice(start).filter((s) => !isSnapshotEvaluate(s))
    // The first two are the frame waits of `act` (B10.3) and of the click itself (B4.5).
    expect(sent.map((s) => s.method)).toEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent'])
    expect(sent[1]!.params).toMatchObject({ expression: 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))', awaitPromise: true })
    expect(sent.slice(2).map((s) => s.params)).toEqual([
      { type: 'mouseMoved', x: 100, y: 60 },
      { type: 'mousePressed', x: 100, y: 60, button: 'left', clickCount: 1 },
      { type: 'mouseReleased', x: 100, y: 60, button: 'left', clickCount: 1 }
    ])
  })

  it('T7: a point outside 1280 x the page height is an error and sends nothing; the last row of the page clicks', async () => {
    const { pages, view, tools } = await setup()
    expect(pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })).toBe('shown') // a page of 1280x1000
    const start = view.sent.length
    for (const [x, y] of [[1280, 0], [0, 1000], [-1, 0], [0, -1], [Infinity, 1]] as const) {
      expect(await tools.click({ x, y })).toEqual({ text: 'Coordinates must be inside the 1280x1000 page.', isError: true })
    }
    expect(onlyTheFrameWait(view, start)).toBe(true) // nothing of its own: only the frame wait of `act`
    expect(await tools.click({ x: 1279, y: 999 })).toEqual({ text: 'Clicked at (1279, 999).' })
    expect(await tools.click({ x: 10, y: 999 })).toEqual({ text: 'Clicked at (10, 999).' })
  })

  it('a page never shown is 1280x800 for the click', async () => {
    const { tools } = await setup()
    expect(await tools.click({ x: 0, y: 800 })).toEqual({ text: 'Coordinates must be inside the 1280x800 page.', isError: true })
  })
})

describe('the pointer (T12, T13, T14)', () => {
  const evals = (view: { sent: Array<{ method: string; params: Record<string, unknown> }> }, start: number) =>
    view.sent.slice(start).filter((s) => s.method === 'Runtime.evaluate' && !isSnapshotEvaluate(s)).map((s) => String(s.params['expression']))

  it('T12: a shown page gets the pointer evaluate after the two frames and before the three mouse events; a parked page none', async () => {
    const { pages, view, tools } = await setup()
    expect(pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })).toBe('shown')
    const start = view.sent.length
    expect(await tools.click({ x: 5, y: 5 })).toEqual({ text: 'Clicked at (5, 5).' })
    const sent = view.sent.slice(start).filter((s) => !isSnapshotEvaluate(s))
    expect(sent.map((s) => s.method)).toEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Runtime.evaluate', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent'])
    expect(sent[2]!.params['expression']).toBe(pointerScript(5, 5, { fill: '#112233', outline: '#445566' }))
    expect(sent[2]!.params).toMatchObject({ awaitPromise: true })
    pages.setBounds('s1', 'panel', null)
    const parkedStart = view.sent.length
    await tools.click({ x: 5, y: 5 })
    expect(view.sent.slice(parkedStart).filter((s) => !isSnapshotEvaluate(s)).map((s) => s.method)).toEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent'])
  })

  it('T13: a pointer evaluate that rejects still lets the click go', async () => {
    const { pages, view, tools } = await setup()
    pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })
    view.answers.set('Runtime.evaluate', (params: Record<string, unknown>) => {
      if (String(params['expression']).includes('claunes.pointer')) throw new Error('boom')
      return { result: {} }
    })
    const start = view.sent.length
    expect(await tools.click({ x: 5, y: 5 })).toEqual({ text: 'Clicked at (5, 5).' })
    expect(view.sent.slice(start).filter((s) => s.method === 'Input.dispatchMouseEvent')).toHaveLength(3)
  })
})

describe('click on an element (T8, T9)', () => {
  it('T8: locate, the two frames, the pointer, then the three mouse events at the point', async () => {
    const { pages, view, tools } = await setup()
    expect(pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })).toBe('shown')
    const label = 'checkbox "Register Time" in row "USER.J"'
    view.evaluate(locateScript(12, true), { kind: 'ok', x: 436, y: 342, label })
    const start = view.sent.length
    expect(await tools.click({ element: 12 })).toEqual({ text: `Clicked ${label} at (436, 342).` })
    const sent = view.sent.slice(start).filter((s) => !isSnapshotEvaluate(s))
    expect(sent.map((s) => s.method)).toEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Runtime.evaluate', 'Runtime.evaluate', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent'])
    expect(sent[0]!.params['expression']).toBe(REZOOM_FRAMES)
    expect(sent[1]!.params['expression']).toBe(locateScript(12, true))
    expect(sent[2]!.params['expression']).toBe(REZOOM_FRAMES)
    expect(sent[3]!.params['expression']).toBe(pointerScript(436, 342, { fill: '#112233', outline: '#445566' }))
    expect(sent.slice(4).map((s) => s.params)).toEqual([
      { type: 'mouseMoved', x: 436, y: 342 },
      { type: 'mousePressed', x: 436, y: 342, button: 'left', clickCount: 1 },
      { type: 'mouseReleased', x: 436, y: 342, button: 'left', clickCount: 1 }
    ])
  })

  it('T9: covered refuses without a mouse event; neither and both are errors; the description and effects', async () => {
    const { view, tools } = await setup()
    view.evaluate(locateScript(12, true), { kind: 'covered', by: 'dialog "Confirm"' })
    expect(await tools.click({ element: 12 })).toEqual({ text: 'Element 12 is covered by dialog "Confirm". Close it or click by coordinates.', isError: true })
    expect(view.sentTo('Input.dispatchMouseEvent')).toEqual([])
    expect(await tools.click({})).toEqual({ text: 'Give an element or x and y.', isError: true })
    expect(await tools.click({ element: 1, x: 5 })).toEqual({ text: 'Give an element or x and y, not both.', isError: true })
    expect(clickTool.description).toBe(
      'Click an element by its number from the last read_page (it is brought into view first), or a point of the page in CSS pixels from its top left (x 0 to 1279, y 0 to the page height minus 1).'
    )
    expect(clickTool.effects).toBe(true)
  })
})
