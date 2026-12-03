import { z } from 'zod'
import { fail, type BrowserTool } from './types'

/** B4.3: a key and what CDP needs to press it. `text` is sent on keyDown only. */
export const KEYS: Record<string, { key?: string; code: string; windowsVirtualKeyCode: number; text?: string }> = {
  Enter: { code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Tab: { code: 'Tab', windowsVirtualKeyCode: 9 },
  Escape: { code: 'Escape', windowsVirtualKeyCode: 27 },
  Backspace: { code: 'Backspace', windowsVirtualKeyCode: 8 },
  Delete: { code: 'Delete', windowsVirtualKeyCode: 46 },
  ArrowUp: { code: 'ArrowUp', windowsVirtualKeyCode: 38 },
  ArrowDown: { code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  ArrowLeft: { code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
  ArrowRight: { code: 'ArrowRight', windowsVirtualKeyCode: 39 },
  Home: { code: 'Home', windowsVirtualKeyCode: 36 },
  End: { code: 'End', windowsVirtualKeyCode: 35 },
  PageUp: { code: 'PageUp', windowsVirtualKeyCode: 33 },
  PageDown: { code: 'PageDown', windowsVirtualKeyCode: 34 },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' }
}

export const pressKey: BrowserTool = {
  name: 'press_key',
  kind: 'action',
  description: 'Press one key: Enter, Tab, Escape, Backspace, Delete, an arrow, Home, End, PageUp, PageDown or Space.',
  schema: { key: z.string() },
  effects: true,
  async handle(page, input) {
    const name = typeof input['key'] === 'string' ? input['key'] : ''
    const spec = Object.hasOwn(KEYS, name) ? KEYS[name] : undefined
    if (!spec) return fail(`Unknown key. Use one of: ${Object.keys(KEYS).join(', ')}.`)
    const base = { key: spec.key ?? name, code: spec.code, windowsVirtualKeyCode: spec.windowsVirtualKeyCode }
    await page.view.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(spec.text !== undefined ? { text: spec.text } : {}) })
    await page.view.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
    return { text: `Pressed ${name}.` }
  }
}
