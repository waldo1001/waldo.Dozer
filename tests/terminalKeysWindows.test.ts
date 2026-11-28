import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: {} }))
vi.mock('@xterm/xterm', () => ({ Terminal: class {} }))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class {} }))
vi.mock('@xterm/xterm/css/xterm.css', () => ({}))

import { terminalKeyGoesToShell, terminalKeyHandler } from '../src/renderer/src/terminal/TerminalView'

const k = (key: string, mods: { ctrlKey?: boolean; shiftKey?: boolean; metaKey?: boolean; code?: string } = {}) => ({
  key,
  code: mods.code ?? '',
  ctrlKey: mods.ctrlKey ?? false,
  shiftKey: mods.shiftKey ?? false,
  altKey: false,
  metaKey: mods.metaKey ?? false
})

describe('terminal keys on Windows (slice 119a, B3, P3)', () => {
  it('app-only Ctrl combos go to the app', () => {
    for (const e of [
      k('3', { ctrlKey: true }),
      k('Tab', { ctrlKey: true }),
      k('Tab', { ctrlKey: true, shiftKey: true }),
      k('N', { ctrlKey: true, shiftKey: true }),
      k('B', { ctrlKey: true, shiftKey: true }),
      k('D', { ctrlKey: true, shiftKey: true }),
      k('{', { ctrlKey: true, shiftKey: true, code: 'BracketLeft' }),
      k('}', { ctrlKey: true, shiftKey: true, code: 'BracketRight' }),
      k('\\', { ctrlKey: true })
    ])
      expect(terminalKeyGoesToShell(e, false, true), e.key).toBe(false)
  })
  it('the other Ctrl keys go to the shell', () => {
    for (const e of [k('k', { ctrlKey: true }), k('n', { ctrlKey: true }), k('t', { ctrlKey: true }), k('.', { ctrlKey: true }), k('A', { ctrlKey: true, shiftKey: true }), k('a')])
      expect(terminalKeyGoesToShell(e, false, true), e.key).toBe(true)
  })
  it('Ctrl+C copies a selection, else interrupts; Ctrl+V pastes', () => {
    expect(terminalKeyGoesToShell(k('c', { ctrlKey: true }), true, true)).toBe('copy')
    expect(terminalKeyGoesToShell(k('c', { ctrlKey: true }), false, true)).toBe(true)
    expect(terminalKeyGoesToShell(k('v', { ctrlKey: true }), false, true)).toBe(false)
  })
  it('the Mac keeps today\'s rule', () => {
    expect(terminalKeyGoesToShell(k('k', { metaKey: true }), false, false)).toBe(false)
    expect(terminalKeyGoesToShell(k('k', { ctrlKey: true }), false, false)).toBe(true)
  })
})

describe('the attached handler (slice 119a, fix 1)', () => {
  const term = (selection = false) => ({ hasSelection: () => selection, getSelection: () => 'sel', clearSelection: vi.fn() })
  const ev = (key: string, mods: { ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean; metaKey?: boolean; type?: string } = {}) => {
    const stop = vi.fn()
    const prevent = vi.fn()
    return { e: { ...k(key, mods), altKey: mods.altKey ?? false, type: mods.type ?? 'keydown', stopPropagation: stop, preventDefault: prevent } as unknown as KeyboardEvent, stop, prevent }
  }
  it('on Windows a Ctrl key kept by the shell does not reach the window shortcuts', () => {
    for (const [key, mods] of [['.', { ctrlKey: true }], ['A', { ctrlKey: true, shiftKey: true }], ['ArrowLeft', { ctrlKey: true, altKey: true }], ['k', { ctrlKey: true }]] as const) {
      const { e, stop, prevent } = ev(key, mods)
      expect(terminalKeyHandler(term(), true, vi.fn())(e), key).toBe(true)
      expect(stop, key).toHaveBeenCalledOnce()
      expect(prevent, key).not.toHaveBeenCalled()
    }
  })
  it('on Windows an app key still bubbles, a plain key is left alone, keyup is left alone', () => {
    const a = ev('3', { ctrlKey: true })
    expect(terminalKeyHandler(term(), true, vi.fn())(a.e)).toBe(false)
    expect(a.stop).not.toHaveBeenCalled()
    const b = ev('a')
    terminalKeyHandler(term(), true, vi.fn())(b.e)
    expect(b.stop).not.toHaveBeenCalled()
    const c = ev('.', { ctrlKey: true, type: 'keyup' })
    terminalKeyHandler(term(), true, vi.fn())(c.e)
    expect(c.stop).not.toHaveBeenCalled()
  })
  it('Ctrl+C with a selection copies and clears', () => {
    const t = term(true)
    const write = vi.fn()
    expect(terminalKeyHandler(t, true, write)(ev('c', { ctrlKey: true }).e)).toBe(false)
    expect(write).toHaveBeenCalledWith('sel')
    expect(t.clearSelection).toHaveBeenCalledOnce()
  })
  it('on the Mac the handler never stops propagation', () => {
    for (const [key, mods] of [['k', { ctrlKey: true }], ['.', { ctrlKey: true }], ['k', { metaKey: true }]] as const) {
      const { e, stop } = ev(key, mods)
      terminalKeyHandler(term(), false, vi.fn())(e)
      expect(stop, key).not.toHaveBeenCalled()
    }
  })
})
