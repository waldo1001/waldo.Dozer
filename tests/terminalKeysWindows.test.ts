import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: {} }))
vi.mock('@xterm/xterm', () => ({ Terminal: class {} }))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class {} }))
vi.mock('@xterm/xterm/css/xterm.css', () => ({}))

import { terminalKeyGoesToShell } from '../src/renderer/src/terminal/TerminalView'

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
