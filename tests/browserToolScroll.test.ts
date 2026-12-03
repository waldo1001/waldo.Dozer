import { describe, expect, it } from 'vitest'
import { onlyTheFrameWait, setup } from './fakes/browserToolKit'

// Slice 112a B4, moved in slice 138 (B6): scroll.

describe('scroll (T22)', () => {
  it('more than 5,000 either way is an error', async () => {
    const { view, tools } = await setup()
    const start = view.sent.length
    expect(await tools.scroll({ dy: 6000 })).toEqual({ text: 'Scroll by at most 5,000 pixels.', isError: true })
    expect(await tools.scroll({ dy: 0, dx: -5001 })).toEqual({ text: 'Scroll by at most 5,000 pixels.', isError: true })
    expect(onlyTheFrameWait(view, start)).toBe(true) // nothing of its own: only the frame wait of `act`
  })
  it('wheels at the middle of the page, waits two frames and reports where the page is', async () => {
    const { view, tools } = await setup()
    view.evaluate('scrollY', { x: 0, y: 600 })
    const result = await tools.scroll({ dy: 600 })
    expect(view.sentTo('Input.dispatchMouseEvent')).toEqual([{ type: 'mouseWheel', x: 640, y: 400, deltaX: 0, deltaY: 600 }])
    expect(result).toEqual({ text: 'Scrolled. The page is at (0, 600).' })
    const methods = view.sent.map((s) => s.method)
    expect(methods.slice(-3)).toEqual(['Input.dispatchMouseEvent', 'Runtime.evaluate', 'Runtime.evaluate'])
  })
})
