import { describe, expect, it } from 'vitest'
import { matchShortcut } from '../src/renderer/src/overview/shortcuts'
import { matchTabShortcut } from '../src/renderer/src/workspace/tabShortcuts'

const key = (k: string, extra: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key: k, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, ...extra })

describe('matchShortcut new chat (B12, P9)', () => {
  it('Cmd+Shift+N gives new-chat, also with key N', () => {
    expect(matchShortcut(key('n', { shiftKey: true }))).toEqual({ type: 'new-chat' })
    expect(matchShortcut(key('N', { shiftKey: true }))).toEqual({ type: 'new-chat' })
  })
  it('Cmd+N still gives new-session', () => {
    expect(matchShortcut(key('n'))).toEqual({ type: 'new-session' })
  })
  it('Cmd+Ctrl+Shift+N, Cmd+Alt+Shift+N and Shift+N without Cmd give null; the tab shortcuts never claim it', () => {
    expect(matchShortcut(key('n', { shiftKey: true, ctrlKey: true }))).toBeNull()
    expect(matchShortcut(key('n', { shiftKey: true, altKey: true }))).toBeNull()
    expect(matchShortcut(key('n', { shiftKey: true, metaKey: false }))).toBeNull()
    expect(matchTabShortcut(key('n', { shiftKey: true }))).toBeNull()
  })
  it('other Shift combinations stay refused', () => {
    expect(matchShortcut(key('k', { shiftKey: true }))).toBeNull()
    expect(matchShortcut(key('1', { shiftKey: true }))).toBeNull()
  })
})
