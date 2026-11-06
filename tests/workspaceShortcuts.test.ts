import { describe, expect, it } from 'vitest'
import { matchShortcut } from '../src/renderer/src/overview/shortcuts'
import { matchTabShortcut } from '../src/renderer/src/workspace/tabShortcuts'

type Mods = { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }
const k = (key: string, mods: Partial<Mods> = {}) => ({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods })

describe('matchTabShortcut (T17, decision 99 P6)', () => {
  it('Ctrl+Tab and Cmd+Shift+] go to the next tab', () => {
    expect(matchTabShortcut(k('Tab', { ctrlKey: true }))).toEqual({ type: 'next-tab' })
    expect(matchTabShortcut(k(']', { metaKey: true, shiftKey: true }))).toEqual({ type: 'next-tab' })
    expect(matchTabShortcut(k('}', { metaKey: true, shiftKey: true }))).toEqual({ type: 'next-tab' })
  })
  it('Ctrl+Shift+Tab and Cmd+Shift+[ go to the previous tab', () => {
    expect(matchTabShortcut(k('Tab', { ctrlKey: true, shiftKey: true }))).toEqual({ type: 'prev-tab' })
    expect(matchTabShortcut(k('[', { metaKey: true, shiftKey: true }))).toEqual({ type: 'prev-tab' })
    expect(matchTabShortcut(k('{', { metaKey: true, shiftKey: true }))).toEqual({ type: 'prev-tab' })
  })
  it('Cmd+T opens a new tab, Cmd+Shift+D toggles the split', () => {
    expect(matchTabShortcut(k('t', { metaKey: true }))).toEqual({ type: 'new-tab' })
    expect(matchTabShortcut(k('T', { metaKey: true }))).toEqual({ type: 'new-tab' })
    expect(matchTabShortcut(k('d', { metaKey: true, shiftKey: true }))).toEqual({ type: 'toggle-split' })
    expect(matchTabShortcut(k('D', { metaKey: true, shiftKey: true }))).toEqual({ type: 'toggle-split' })
  })
  it('Cmd+Alt+arrows focus a pane', () => {
    expect(matchTabShortcut(k('ArrowLeft', { metaKey: true, altKey: true }))).toEqual({ type: 'focus-pane', pane: 0 })
    expect(matchTabShortcut(k('ArrowRight', { metaKey: true, altKey: true }))).toEqual({ type: 'focus-pane', pane: 1 })
  })
  it('plain keys and near misses give null', () => {
    expect(matchTabShortcut(k('Tab'))).toBeNull()
    expect(matchTabShortcut(k('t'))).toBeNull()
    expect(matchTabShortcut(k('Tab', { metaKey: true }))).toBeNull()
    expect(matchTabShortcut(k('d', { metaKey: true }))).toBeNull()
    expect(matchTabShortcut(k('t', { metaKey: true, shiftKey: true }))).toBeNull()
    expect(matchTabShortcut(k('Tab', { ctrlKey: true, altKey: true }))).toBeNull()
    expect(matchTabShortcut(k('Tab', { ctrlKey: true, metaKey: true }))).toBeNull()
    expect(matchTabShortcut(k('ArrowLeft', { metaKey: true, altKey: true, shiftKey: true }))).toBeNull()
    expect(matchTabShortcut(k('ArrowLeft', { metaKey: true }))).toBeNull()
    expect(matchTabShortcut(k(']', { metaKey: true, shiftKey: true, altKey: true }))).toBeNull()
  })
  it('never overlaps with the slice 08 shortcuts', () => {
    const keys = [
      ...'123456789kn.'.split('').map((c) => k(c, { metaKey: true })),
      k('Tab', { ctrlKey: true }),
      k('Tab', { ctrlKey: true, shiftKey: true }),
      k(']', { metaKey: true, shiftKey: true }),
      k('[', { metaKey: true, shiftKey: true }),
      k('t', { metaKey: true }),
      k('d', { metaKey: true, shiftKey: true }),
      k('ArrowLeft', { metaKey: true, altKey: true }),
      k('ArrowRight', { metaKey: true, altKey: true })
    ]
    for (const key of keys) expect(matchShortcut(key) === null || matchTabShortcut(key) === null).toBe(true)
  })
})
