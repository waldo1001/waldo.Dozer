import { describe, expect, it } from 'vitest'
import { locateScript } from '../src/main/browser/elements'
import { type as typeTool } from '../src/main/browser/toolset/type'
import { onlyTheFrameWait, setup } from './fakes/browserToolKit'

// Slice 112a B4, moved in slice 138 (B6): type.

describe('type (T20)', () => {
  it('over 10,000 characters is an error and sends nothing', async () => {
    const { view, tools } = await setup()
    const start = view.sent.length
    expect(await tools.type({ text: 'a'.repeat(10_001) })).toEqual({ text: 'Text is longer than 10,000 characters.', isError: true })
    expect(onlyTheFrameWait(view, start)).toBe(true) // nothing of its own: only the frame wait of `act`
  })
  it('inserts the text', async () => {
    const { view, tools } = await setup()
    expect(await tools.type({ text: 'abc' })).toEqual({ text: 'Typed 3 characters.' })
    expect(view.sentTo('Input.insertText')).toEqual([{ text: 'abc' }])
    expect(await tools.type({ text: 'a'.repeat(10_000) })).toEqual({ text: 'Typed 10000 characters.' })
  })
})

describe('type into an element (T12)', () => {
  it('T12: clicks the element, then inserts the text; a locate error inserts nothing; over 10,000 is refused first; the description', async () => {
    const { view, tools } = await setup()
    view.evaluate(locateScript(3, true), { kind: 'ok', x: 200, y: 80, label: 'textbox "Quantity"' })
    expect(await tools.type({ text: 'abc', element: 3 })).toEqual({ text: 'Typed 3 characters into textbox "Quantity".' })
    expect(view.sent.filter((s) => s.method === 'Input.dispatchMouseEvent' || s.method === 'Input.insertText').map((s) => s.params['type'] ?? s.method)).toEqual(['mouseMoved', 'mousePressed', 'mouseReleased', 'Input.insertText'])
    expect(view.sentTo('Input.dispatchMouseEvent').map((p) => p['type'])).toEqual(['mouseMoved', 'mousePressed', 'mouseReleased'])
    expect(view.sentTo('Input.dispatchMouseEvent')[0]).toMatchObject({ x: 200, y: 80 })
    expect(view.sentTo('Input.insertText')).toEqual([{ text: 'abc' }])
    const inserted = view.sentTo('Input.insertText').length
    view.evaluate(locateScript(4, true), { kind: 'gone' })
    expect(await tools.type({ text: 'x', element: 4 })).toEqual({ text: 'Element 4 is no longer on the page. Read the page again.', isError: true })
    expect(view.sentTo('Input.insertText')).toHaveLength(inserted)
    const start = view.sent.length
    expect(await tools.type({ text: 'a'.repeat(10_001), element: 3 })).toEqual({ text: 'Text is longer than 10,000 characters.', isError: true })
    expect(onlyTheFrameWait(view, start)).toBe(true)
    expect(typeTool.description).toBe('Type text into the field that has the focus, or into the element with this number from the last read_page (it is clicked first).')
  })
})
