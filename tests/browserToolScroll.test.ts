import { describe, expect, it } from 'vitest'
import { CHAIN_AFTER_SCRIPT, chainScript, locateScript, scrollReport } from '../src/main/browser/elements'
import { scroll as scrollTool } from '../src/main/browser/toolset/scroll'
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
})

describe('scroll over a point (T10, T11)', () => {
  const grid = { what: 'region "grid scroller" (frame 1)', left: 0, top: 0, maxLeft: 5281, maxTop: 21 }
  const page = { what: 'the page', left: 0, top: 0, maxLeft: 0, maxTop: 1600 }

  it('T10: the middle of the page: chain script, the wheel, two frames, the after script, then the report', async () => {
    const { pages, view, tools } = await setup()
    expect(pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })).toBe('shown') // a page of 1280x1000
    const before = [grid, page]
    const after = [{ left: 0, top: 0, maxLeft: 5281, maxTop: 21 }, { left: 0, top: 600, maxLeft: 0, maxTop: 1600 }]
    view.evaluate(chainScript(640, 500), { closed: false, entries: before })
    view.evaluate(CHAIN_AFTER_SCRIPT, after)
    const start = view.sent.length
    const result = await tools.scroll({ dy: 600 })
    expect(result).toEqual({ text: scrollReport(before, after, 0, 600, 640, 500, false) })
    expect(result.text).toBe('Scrolled the page to (0, 600) of (0, 1600).')
    const sent = view.sent.slice(start)
    expect(sent.map((s) => s.method)).toEqual(['Runtime.evaluate', 'Runtime.evaluate', 'Input.dispatchMouseEvent', 'Runtime.evaluate', 'Runtime.evaluate'])
    expect(sent[1]!.params).toMatchObject({ expression: chainScript(640, 500), returnByValue: true })
    expect(sent[2]!.params).toEqual({ type: 'mouseWheel', x: 640, y: 500, deltaX: 0, deltaY: 600 })
    expect(sent[4]!.params).toMatchObject({ expression: CHAIN_AFTER_SCRIPT, returnByValue: true })
  })

  it('T11: an element, both, a bad point, the limit, and chain evaluates that reject', async () => {
    const { view, tools } = await setup()
    view.evaluate(locateScript(12, false), { kind: 'ok', x: 436, y: 342, label: 'x' })
    await tools.scroll({ dy: 0, dx: 3000, element: 12 })
    expect(view.sent.some((s) => s.params['expression'] === locateScript(12, false))).toBe(true)
    expect(view.sentTo('Input.dispatchMouseEvent')).toEqual([{ type: 'mouseWheel', x: 436, y: 342, deltaX: 3000, deltaY: 0 }])
    expect(await tools.scroll({ dy: 1, element: 1, y: 5 })).toEqual({ text: 'Give an element or x and y, not both.', isError: true })
    expect(await tools.scroll({ dy: 1, x: 5 })).toEqual({ text: 'Coordinates must be inside the 1280x800 page.', isError: true })
    expect(await tools.scroll({ dy: 1, x: 1280, y: 5 })).toEqual({ text: 'Coordinates must be inside the 1280x800 page.', isError: true })
    expect(await tools.scroll({ dy: 5001 })).toEqual({ text: 'Scroll by at most 5,000 pixels.', isError: true })
    view.answers.set('Runtime.evaluate', (params: Record<string, unknown>) => {
      if (String(params['expression']).includes('claunes.scroll')) throw new Error('boom')
      return { result: {} }
    })
    expect(await tools.scroll({ dy: 600 })).toEqual({ text: 'Nothing scrolled at (640, 400).' })
    expect(scrollTool.description).toBe(
      'Turn the mouse wheel by dy pixels (down is positive), and dx sideways, over an element by its number, over a point (x, y), or over the middle of the page. The answer names what scrolled and where it is now.'
    )
  })
})
