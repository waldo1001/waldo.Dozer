import { describe, expect, it } from 'vitest'
import { onlyTheFrameWait, setup } from './fakes/browserToolKit'

// Slice 112a B4, moved in slice 138 (B6): press_key.

describe('press_key (T21)', () => {
  it('Enter is a keyDown with the code, the virtual key and a carriage return, then a keyUp without the text', async () => {
    const { view, tools } = await setup()
    expect(await tools.press_key({ key: 'Enter' })).toEqual({ text: 'Pressed Enter.' })
    expect(view.sentTo('Input.dispatchKeyEvent')).toEqual([
      { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
      { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }
    ])
  })
  it('Space has the key " " and the text of one space; ArrowDown has no text', async () => {
    const { view, tools } = await setup()
    await tools.press_key({ key: 'Space' })
    await tools.press_key({ key: 'ArrowDown' })
    const sent = view.sentTo('Input.dispatchKeyEvent')
    expect(sent[0]).toEqual({ type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' })
    expect(sent[1]).toEqual({ type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
    expect(sent[2]).toEqual({ type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 })
  })
  it('an unknown key lists the known ones and sends nothing', async () => {
    const { view, tools } = await setup()
    const start = view.sent.length
    const result = await tools.press_key({ key: 'F5' })
    expect(result.isError).toBe(true)
    expect(result.text.startsWith('Unknown key. Use one of: Enter, Tab,')).toBe(true)
    expect(result.text.endsWith('PageDown, Space.')).toBe(true)
    expect(onlyTheFrameWait(view, start)).toBe(true) // nothing of its own: only the frame wait of `act`
  })
})
