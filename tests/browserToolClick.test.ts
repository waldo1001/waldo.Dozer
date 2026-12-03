import { describe, expect, it } from 'vitest'
import { pointerScript } from '../src/main/browser/pointer'
import { onlyTheFrameWait, setup } from './fakes/browserToolKit'

// Slice 112a B4 and 120b, moved in slice 138 (B6): click and the pointer.

describe('click (T17)', () => {
  it('waits two frames, moves, presses and releases at the coordinates', async () => {
    const { view, tools } = await setup()
    const start = view.sent.length
    const result = await tools.click({ x: 100, y: 60 })
    expect(result).toEqual({ text: 'Clicked at (100, 60).' })
    const sent = view.sent.slice(start)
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
    view.sent.slice(start).filter((s) => s.method === 'Runtime.evaluate').map((s) => String(s.params['expression']))

  it('T12: a shown page gets the pointer evaluate after the two frames and before the three mouse events; a parked page none', async () => {
    const { pages, view, tools } = await setup()
    expect(pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })).toBe('shown')
    const start = view.sent.length
    expect(await tools.click({ x: 5, y: 5 })).toEqual({ text: 'Clicked at (5, 5).' })
    const sent = view.sent.slice(start)
    expect(sent.map((s) => s.method)).toEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Runtime.evaluate', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent'])
    expect(sent[2]!.params['expression']).toBe(pointerScript(5, 5, { fill: '#112233', outline: '#445566' }))
    expect(sent[2]!.params).toMatchObject({ awaitPromise: true })
    pages.setBounds('s1', 'panel', null)
    const parkedStart = view.sent.length
    await tools.click({ x: 5, y: 5 })
    expect(view.sent.slice(parkedStart).map((s) => s.method)).toEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent'])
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
