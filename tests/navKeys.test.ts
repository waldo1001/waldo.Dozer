import { describe, expect, it } from 'vitest'
import { dialogOpen, isTextTarget, matchNavKey } from '../src/renderer/src/navigation/navKeys'
import { matchTabShortcut } from '../src/renderer/src/workspace/tabShortcuts'

// Slice 158a, K1 to K7: the keys for Back and Forward.

const ev = (key: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({
  key,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...mods
})

describe('matchNavKey', () => {
  it('K1 Cmd+[ and Cmd+] work in and out of a text field', () => {
    for (const inText of [true, false]) {
      expect(matchNavKey(ev('[', { metaKey: true }), false, inText)).toBe('back')
      expect(matchNavKey(ev(']', { metaKey: true }), false, inText)).toBe('forward')
    }
  })

  it('K2 Cmd+Left and Cmd+Right only outside a text field', () => {
    expect(matchNavKey(ev('ArrowLeft', { metaKey: true }), false, false)).toBe('back')
    expect(matchNavKey(ev('ArrowRight', { metaKey: true }), false, false)).toBe('forward')
    expect(matchNavKey(ev('ArrowLeft', { metaKey: true }), false, true)).toBeNull()
    expect(matchNavKey(ev('ArrowRight', { metaKey: true }), false, true)).toBeNull()
  })

  it('K3 Windows: Alt+Left always, Ctrl+[ too, Ctrl+Left is a word jump', () => {
    expect(matchNavKey(ev('ArrowLeft', { altKey: true }), true, true)).toBe('back')
    expect(matchNavKey(ev('ArrowRight', { altKey: true }), true, true)).toBe('forward')
    expect(matchNavKey(ev('[', { ctrlKey: true }), true, true)).toBe('back')
    expect(matchNavKey(ev(']', { ctrlKey: true }), true, false)).toBe('forward')
    expect(matchNavKey(ev('ArrowLeft', { ctrlKey: true }), true, false)).toBeNull()
  })

  it('K4 Cmd+Shift+[ is the previous tab, not Back', () => {
    const e = ev('[', { metaKey: true, shiftKey: true })
    expect(matchNavKey(e, false, false)).toBeNull()
    expect(matchTabShortcut(e, false)).toEqual({ type: 'prev-tab' })
  })

  it('K5 Cmd+Alt+Left keeps focusing the pane', () => {
    const e = ev('ArrowLeft', { metaKey: true, altKey: true })
    expect(matchNavKey(e, false, false)).toBeNull()
    expect(matchTabShortcut(e, false)).toEqual({ type: 'focus-pane', pane: 0 })
  })

  it('other keys, a bare bracket and the wrong platform modifier are not matched', () => {
    expect(matchNavKey(ev('['), false, false)).toBeNull()
    expect(matchNavKey(ev('[', { ctrlKey: true }), false, false)).toBeNull()
    expect(matchNavKey(ev('[', { metaKey: true, ctrlKey: true }), false, false)).toBeNull()
    expect(matchNavKey(ev('ArrowLeft', { altKey: true }), false, false)).toBeNull()
    expect(matchNavKey(ev('[', { metaKey: true }), true, false)).toBeNull()
    expect(matchNavKey(ev('[', { ctrlKey: true, shiftKey: true }), true, false)).toBeNull()
    expect(matchNavKey(ev('x', { metaKey: true }), false, false)).toBeNull()
  })
})

describe('isTextTarget (K6)', () => {
  it('a text field is one; a button, a checkbox and a plain element are not', () => {
    expect(isTextTarget({ tagName: 'TEXTAREA' } as never)).toBe(true)
    expect(isTextTarget({ tagName: 'SELECT' } as never)).toBe(true)
    expect(isTextTarget({ tagName: 'INPUT', type: 'text' } as never)).toBe(true)
    expect(isTextTarget({ tagName: 'INPUT', type: 'search' } as never)).toBe(true)
    expect(isTextTarget({ tagName: 'INPUT', type: 'checkbox' } as never)).toBe(false)
    expect(isTextTarget({ tagName: 'INPUT', type: 'button' } as never)).toBe(false)
    expect(isTextTarget({ tagName: 'DIV', isContentEditable: true } as never)).toBe(true)
    expect(isTextTarget({ tagName: 'BUTTON' } as never)).toBe(false)
    expect(isTextTarget(null)).toBe(false)
  })
})

describe('dialogOpen (K7)', () => {
  const docWith = (...present: string[]) => ({ querySelector: (sel: string) => (present.some((p) => sel.includes(p)) ? {} : null) }) as unknown as Document
  it('an overlay or a sheet backdrop is a dialog; an empty page is not', () => {
    expect(dialogOpen(docWith('.ov-overlay'))).toBe(true)
    expect(dialogOpen(docWith('.sheet-backdrop'))).toBe(true)
    expect(dialogOpen(docWith('[role="dialog"]'))).toBe(true)
    expect(dialogOpen(docWith('[role="alertdialog"]'))).toBe(true)
    expect(dialogOpen(docWith())).toBe(false)
  })
  it('asks for the two classes and the two dialog roles (decision 1843, as decision 1812 does)', () => {
    let asked = ''
    dialogOpen({ querySelector: (sel: string) => ((asked = sel), null) } as unknown as Document)
    expect(asked).toBe('.ov-overlay, .sheet-backdrop, [role="dialog"], [role="alertdialog"]')
  })
})
