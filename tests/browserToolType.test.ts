import { describe, expect, it } from 'vitest'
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
