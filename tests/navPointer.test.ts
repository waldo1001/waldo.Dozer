import { describe, expect, it, vi } from 'vitest'
import { createNavPointerHandlers, navButtonOf } from '../src/renderer/src/navigation/navPointer'

// Slice 158b, G3: the mouse's side buttons (Windows: renderer mouseup 3 and 4, SDK-FACTS M2).

describe('navButtonOf', () => {
  it('G3 button 3 is back, 4 is forward, anything else is nothing', () => {
    expect(navButtonOf(3)).toBe('back')
    expect(navButtonOf(4)).toBe('forward')
    for (const b of [0, 1, 2, 5]) expect(navButtonOf(b)).toBeNull()
  })
})

describe('createNavPointerHandlers', () => {
  const setup = (canStep = true, dialog = false) => {
    const go = vi.fn()
    let dialogNow = dialog
    const h = createNavPointerHandlers({
      nav: () => ({ canStep: () => canStep, go }),
      doc: () => ({ querySelector: () => (dialogNow ? ({} as Element) : null) })
    })
    const preventDefault = vi.fn()
    return {
      go,
      preventDefault,
      setDialog: (v: boolean) => (dialogNow = v),
      press: (button: number) => h.down({ button, preventDefault }),
      fire: (button: number) => h.up({ button, preventDefault })
    }
  }

  it('G3b button 3 goes back and is consumed, button 4 goes forward', () => {
    const s = setup()
    s.fire(3)
    s.fire(4)
    expect(s.go.mock.calls).toEqual([['back'], ['forward']])
    expect(s.preventDefault).toHaveBeenCalledTimes(2)
  })

  it('G3c a press with nothing to go to is consumed but goes nowhere', () => {
    const s = setup(false)
    s.fire(3)
    expect(s.go).not.toHaveBeenCalled()
    expect(s.preventDefault).toHaveBeenCalledTimes(1)
  })

  it('G3d a dialog open: nothing happens and nothing is consumed; other buttons are ignored', () => {
    const s = setup(true, true)
    s.fire(3)
    expect(s.go).not.toHaveBeenCalled()
    expect(s.preventDefault).not.toHaveBeenCalled()
    const t = setup()
    t.fire(0)
    expect(t.go).not.toHaveBeenCalled()
    expect(t.preventDefault).not.toHaveBeenCalled()
  })

  it('G3e a press that starts under a dialog and closes it does not step on release', () => {
    const s = setup(true, true)
    s.press(3)
    s.setDialog(false) // the press closed the click-away overlay
    s.fire(3)
    expect(s.go).not.toHaveBeenCalled()
    s.press(3) // the next press, no dialog
    s.fire(3)
    expect(s.go.mock.calls).toEqual([['back']])
  })
})
