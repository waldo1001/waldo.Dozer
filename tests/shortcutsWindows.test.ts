import { describe, expect, it } from 'vitest'
import { matchShortcut, type KeyLike } from '../src/renderer/src/overview/shortcuts'
import { matchTabShortcut } from '../src/renderer/src/workspace/tabShortcuts'
import { matchPanelShortcut } from '../src/renderer/src/panel/panelState'

const key = (k: string, mods: Partial<Omit<KeyLike, 'key'>> = {}): KeyLike => ({ key: k, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods })
const ctrl = (k: string, mods: Partial<Omit<KeyLike, 'key'>> = {}): KeyLike => key(k, { ctrlKey: true, ...mods })

describe('app shortcuts on Windows (slice 119a, B1)', () => {
  it('Ctrl does what Cmd does', () => {
    expect(matchShortcut(ctrl('k'), true)).toEqual({ type: 'switcher' })
    expect(matchShortcut(ctrl('3'), true)).toEqual({ type: 'needs-me', index: 2 })
    expect(matchShortcut(ctrl('N', { shiftKey: true }), true)).toEqual({ type: 'new-chat' })
    expect(matchShortcut(ctrl('B', { shiftKey: true }), true)).toEqual({ type: 'brain' })
    expect(matchShortcut(ctrl('.'), true)).toEqual({ type: 'stop' })
    expect(matchShortcut(ctrl('n'), true)).toEqual({ type: 'new-session' })
  })
  it('Cmd does nothing on Windows', () => {
    expect(matchShortcut(key('k', { metaKey: true }), true)).toBeNull()
  })
  it('the Mac keeps Cmd and ignores Ctrl', () => {
    expect(matchShortcut(key('k', { metaKey: true }), false)).toEqual({ type: 'switcher' })
    expect(matchShortcut(ctrl('k'), false)).toBeNull()
  })
  it('the panel toggle is Ctrl+\\ on Windows', () => {
    expect(matchPanelShortcut({ ...ctrl('\\'), altKey: false, shiftKey: false }, true)).toBe(true)
    expect(matchPanelShortcut({ ...key('\\', { metaKey: true }) }, true)).toBe(false)
    expect(matchPanelShortcut({ ...key('\\', { metaKey: true }) }, false)).toBe(true)
  })
})

describe('tab shortcuts on Windows (slice 119a, B1)', () => {
  it('maps Ctrl combos', () => {
    expect(matchTabShortcut(ctrl('Tab'), true)).toEqual({ type: 'next-tab' })
    expect(matchTabShortcut(ctrl('Tab', { shiftKey: true }), true)).toEqual({ type: 'prev-tab' })
    expect(matchTabShortcut(ctrl('t'), true)).toEqual({ type: 'new-tab' })
    expect(matchTabShortcut(ctrl('D', { shiftKey: true }), true)).toEqual({ type: 'toggle-split' })
    expect(matchTabShortcut(ctrl('ArrowLeft', { altKey: true }), true)).toEqual({ type: 'focus-pane', pane: 0 })
    expect(matchTabShortcut(ctrl(']', { shiftKey: true }), true)).toEqual({ type: 'next-tab' })
  })
  it('Cmd does nothing on Windows', () => {
    expect(matchTabShortcut(key('t', { metaKey: true }), true)).toBeNull()
  })
})

describe('the two tables never both match (slice 119a, B1)', () => {
  const keys = ['1', '5', '9', 'k', 'n', 'N', 'b', 'B', 'd', 'D', 't', '.', '[', ']', '{', '}', 'Tab', 'ArrowLeft', 'ArrowRight', '\\', 'a']
  for (const windows of [false, true]) {
    it(`for every combo, windows=${windows}`, () => {
      for (const k of keys)
        for (let m = 0; m < 16; m++) {
          const e = key(k, { metaKey: !!(m & 1), ctrlKey: !!(m & 2), shiftKey: !!(m & 4), altKey: !!(m & 8) })
          expect(matchShortcut(e, windows) !== null && matchTabShortcut(e, windows) !== null, `${k} ${m}`).toBe(false)
        }
    })
  }
})
