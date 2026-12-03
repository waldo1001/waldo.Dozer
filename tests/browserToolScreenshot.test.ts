import { describe, expect, it } from 'vitest'
import { REMOVE_POINTER } from '../src/main/browser/pointer'
import { setup } from './fakes/browserToolKit'

// Slice 112a B4 and 120b, moved in slice 138 (B6): screenshot and T14 (the pointer is removed before a capture).

describe('the pointer (T14)', () => {
  const evals = (view: { sent: Array<{ method: string; params: Record<string, unknown> }> }, start: number) =>
    view.sent.slice(start).filter((s) => s.method === 'Runtime.evaluate').map((s) => String(s.params['expression']))

  it('T14: screenshot removes the pointer before it captures', async () => {
    const { pages, view, tools } = await setup()
    pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })
    const start = view.sent.length
    await tools.screenshot({})
    expect(evals(view, start)).toContain(REMOVE_POINTER)
    expect(view.captures).toHaveLength(1)
  })
})

describe('screenshot (T18, T7)', () => {
  it('T7: captures 1280 x the page height (the view resized, not a CDP clip) and returns the picture then a line', async () => {
    const { pages, view, tools } = await setup()
    expect(pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })).toBe('shown') // zoom 0.5, a page of 1280x1000
    view.captureData = 'QUJD'
    const result = await tools.screenshot({})
    expect(view.captures).toEqual([{ width: 1280, height: 1000 }])
    expect(view.sentTo('Page.captureScreenshot')).toEqual([])
    expect(result.image).toBe('QUJD')
    expect(result.text).toBe('Screenshot of about:blank (1280x1000).')
    expect(result.isError).toBeUndefined()
  })

  it('a page parked at its last height is captured at that height; one never shown at 800', async () => {
    const { pages, view, tools } = await setup()
    await tools.screenshot({})
    pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })
    pages.setBounds('s1', 'panel', null)
    await tools.screenshot({})
    expect(view.captures).toEqual([{ width: 1280, height: 800 }, { width: 1280, height: 1000 }])
  })

  it('a capture that gives nothing is an error result', async () => {
    const { view, tools } = await setup()
    view.captureData = null
    expect(await tools.screenshot({})).toEqual({ text: 'The screenshot failed.', isError: true })
  })
})
