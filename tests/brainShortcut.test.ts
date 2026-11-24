import { describe, expect, it } from 'vitest'
import { matchShortcut } from '../src/renderer/src/overview/shortcuts'
import { toggleBrainRoute } from '../src/renderer/src/brain/route'

const key = (k: string, extra: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key: k, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, ...extra })

describe('Cmd+Shift+B (slice 97b B5.3)', () => {
  it('Cmd+Shift+B gives brain, with key b or B', () => {
    expect(matchShortcut(key('b', { shiftKey: true }))).toEqual({ type: 'brain' })
    expect(matchShortcut(key('B', { shiftKey: true }))).toEqual({ type: 'brain' })
  })
  it('Cmd+B alone gives null', () => {
    expect(matchShortcut(key('b'))).toBeNull()
  })
  it('Cmd+Ctrl+Shift+B, Cmd+Alt+Shift+B and Shift+B without Cmd give null', () => {
    expect(matchShortcut(key('b', { shiftKey: true, ctrlKey: true }))).toBeNull()
    expect(matchShortcut(key('b', { shiftKey: true, altKey: true }))).toBeNull()
    expect(matchShortcut(key('b', { shiftKey: true, metaKey: false }))).toBeNull()
  })
  it('Cmd+Shift+N is still new-chat', () => {
    expect(matchShortcut(key('n', { shiftKey: true }))).toEqual({ type: 'new-chat' })
  })
})

describe('toggleBrainRoute (B5.3)', () => {
  it('opens the brain and remembers the route it came from', () => {
    const settings = { kind: 'settings' }
    expect(toggleBrainRoute(settings, null)).toEqual({ route: { kind: 'brain' }, previous: settings })
  })
  it('on the brain, goes back to the remembered route; home when there is none', () => {
    const session = { kind: 'session', sessionId: 's1' }
    expect(toggleBrainRoute({ kind: 'brain' }, session)).toEqual({ route: session, previous: null })
    expect(toggleBrainRoute({ kind: 'brain' }, null)).toEqual({ route: { kind: 'home' }, previous: null })
  })
  it('twice returns to the previous screen', () => {
    const archive = { kind: 'archive' }
    const first = toggleBrainRoute(archive, null)
    expect(toggleBrainRoute(first.route, first.previous).route).toEqual(archive)
  })
})
