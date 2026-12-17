import { describe, expect, it, vi } from 'vitest'
import { createNavKeyHandler, isTerminalTarget } from '../src/renderer/src/navigation/navKeys'

// Slice 161, T1 to T7: Alt+Left and Alt+Right in a Terminal tab stay with the shell on Windows.

const ev = (key: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({
  key,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...mods
})

const terminalEl = { closest: (s: string) => (s === '.xterm' ? {} : null) } as unknown as EventTarget
const outsideEl = { closest: () => null } as unknown as EventTarget

function setup(windows: boolean) {
  const go = vi.fn()
  const handler = createNavKeyHandler({
    windows,
    nav: () => ({ canStep: () => true, go }),
    doc: () => ({ querySelector: () => null })
  })
  const preventDefault = vi.fn()
  const fire = (key: string, mods: Parameters<typeof ev>[1], target: EventTarget | null) => handler({ ...ev(key, mods), target, preventDefault })
  return { go, preventDefault, fire }
}

describe('isTerminalTarget', () => {
  it('T1 true inside .xterm, false outside, for null and for a plain object', () => {
    expect(isTerminalTarget(terminalEl)).toBe(true)
    expect(isTerminalTarget(outsideEl)).toBe(false)
    expect(isTerminalTarget(null)).toBe(false)
    expect(isTerminalTarget({} as unknown as EventTarget)).toBe(false)
  })
})

describe('createNavKeyHandler in a terminal', () => {
  it('T2 Windows: Alt+Left with the terminal target does nothing', () => {
    const t = setup(true)
    t.fire('ArrowLeft', { altKey: true }, terminalEl)
    expect(t.go).not.toHaveBeenCalled()
    expect(t.preventDefault).not.toHaveBeenCalled()
  })

  it('T3 Windows: Alt+Right with the terminal target does nothing', () => {
    const t = setup(true)
    t.fire('ArrowRight', { altKey: true }, terminalEl)
    expect(t.go).not.toHaveBeenCalled()
    expect(t.preventDefault).not.toHaveBeenCalled()
  })

  it('T4 Windows: Alt+Left with the outside target goes back', () => {
    const t = setup(true)
    t.fire('ArrowLeft', { altKey: true }, outsideEl)
    expect(t.go).toHaveBeenCalledTimes(1)
    expect(t.go).toHaveBeenCalledWith('back')
    expect(t.preventDefault).toHaveBeenCalledTimes(1)
  })

  it('T5 Windows: Ctrl+[ with the terminal target still goes back (xterm stops it before)', () => {
    const t = setup(true)
    t.fire('[', { ctrlKey: true }, terminalEl)
    expect(t.go).toHaveBeenCalledTimes(1)
    expect(t.go).toHaveBeenCalledWith('back')
  })

  it('T6 Mac: Cmd+[ with the terminal target goes back', () => {
    const t = setup(false)
    t.fire('[', { metaKey: true }, terminalEl)
    expect(t.go).toHaveBeenCalledTimes(1)
    expect(t.go).toHaveBeenCalledWith('back')
    expect(t.preventDefault).toHaveBeenCalledTimes(1)
  })

  it('T7 Mac: Alt+Left with the terminal target is not a nav key', () => {
    const t = setup(false)
    t.fire('ArrowLeft', { altKey: true }, terminalEl)
    expect(t.go).not.toHaveBeenCalled()
  })
})
