import { describe, expect, it } from 'vitest'
import { matchShortcut } from '../src/renderer/src/overview/shortcuts'

const key = (k: string, extra: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key: k, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, ...extra })

describe('matchShortcut (decision 26)', () => {
  it('Cmd+1..9 follow the Needs me order', () => {
    expect(matchShortcut(key('1'))).toEqual({ type: 'needs-me', index: 0 })
    expect(matchShortcut(key('9'))).toEqual({ type: 'needs-me', index: 8 })
    expect(matchShortcut(key('0'))).toBeNull()
  })
  it('Cmd+K opens the switcher, Cmd+. stops, Cmd+N starts a session', () => {
    expect(matchShortcut(key('k'))).toEqual({ type: 'switcher' })
    expect(matchShortcut(key('K'))).toEqual({ type: 'switcher' })
    expect(matchShortcut(key('.'))).toEqual({ type: 'stop' })
    expect(matchShortcut(key('n'))).toEqual({ type: 'new-session' })
  })
  it('ignores plain keys and combinations with other modifiers', () => {
    expect(matchShortcut(key('k', { metaKey: false }))).toBeNull()
    expect(matchShortcut(key('1', { metaKey: false }))).toBeNull()
    expect(matchShortcut(key('k', { shiftKey: true }))).toBeNull()
    expect(matchShortcut(key('1', { altKey: true }))).toBeNull()
    expect(matchShortcut(key('1', { ctrlKey: true }))).toBeNull()
  })
})
