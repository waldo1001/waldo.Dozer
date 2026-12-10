import { describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import { ignoresMenuFor, installReloadKey } from '../src/main/platform/reloadKey'

const ctrlR = { type: 'keyDown', key: 'r', control: true, shift: false, alt: false, meta: false } as const

describe('reloadKey (slice 157b)', () => {
  it('ignores the menu for Ctrl+R on win32, upper case too', () => {
    expect(ignoresMenuFor(ctrlR, 'win32')).toBe(true)
    expect(ignoresMenuFor({ ...ctrlR, key: 'R' }, 'win32')).toBe(true)
  })

  it('does not ignore the menu elsewhere, with Shift, on keyUp or for another key', () => {
    expect(ignoresMenuFor(ctrlR, 'darwin')).toBe(false)
    expect(ignoresMenuFor(ctrlR, 'linux')).toBe(false)
    expect(ignoresMenuFor({ ...ctrlR, shift: true }, 'win32')).toBe(false)
    expect(ignoresMenuFor({ ...ctrlR, alt: true }, 'win32')).toBe(false)
    expect(ignoresMenuFor({ ...ctrlR, meta: true }, 'win32')).toBe(false)
    expect(ignoresMenuFor({ ...ctrlR, control: false }, 'win32')).toBe(false)
    expect(ignoresMenuFor({ ...ctrlR, type: 'keyUp' }, 'win32')).toBe(false)
    expect(ignoresMenuFor({ ...ctrlR, key: 't' }, 'win32')).toBe(false)
  })

  it('installReloadKey registers one before-input-event listener that toggles the menu shortcuts and never prevents the event', () => {
    const setIgnoreMenuShortcuts = vi.fn()
    const on = vi.fn()
    const window = { webContents: { on, setIgnoreMenuShortcuts } } as unknown as BrowserWindow
    const real = process.platform
    Object.defineProperty(process, 'platform', { value: 'win32' })
    try {
      installReloadKey(window)
      expect(on).toHaveBeenCalledTimes(1)
      expect(on.mock.calls[0]![0]).toBe('before-input-event')
      const listener = on.mock.calls[0]![1] as (e: { preventDefault(): void }, input: unknown) => void
      const event = { preventDefault: vi.fn() }
      listener(event, ctrlR)
      expect(setIgnoreMenuShortcuts).toHaveBeenLastCalledWith(true)
      listener(event, { ...ctrlR, key: 't' })
      expect(setIgnoreMenuShortcuts).toHaveBeenLastCalledWith(false)
      expect(event.preventDefault).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(process, 'platform', { value: real })
    }
  })
})
