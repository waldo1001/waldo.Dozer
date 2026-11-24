import { describe, expect, it } from 'vitest'
import { matchShortcut } from '../src/renderer/src/overview/shortcuts'
import { lastNonBrainRoute, toggleBrainRoute } from '../src/renderer/src/brain/route'
import type { Route } from '../src/renderer/src/shell/store'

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

describe('toggleBrainRoute and lastNonBrainRoute (B5.3)', () => {
  const settings = { kind: 'settings' }
  const archive = { kind: 'archive' }
  const session = { kind: 'session', sessionId: 's1' }
  it('opens the brain from any route', () => {
    expect(toggleBrainRoute(settings, settings)).toEqual({ kind: 'brain' })
  })
  it('on the brain, goes back to the last route that was not the brain; home when there is none', () => {
    expect(toggleBrainRoute({ kind: 'brain' }, session)).toEqual(session)
    expect(toggleBrainRoute({ kind: 'brain' }, null)).toEqual({ kind: 'home' })
  })
  it('lastNonBrainRoute follows every route but the brain', () => {
    expect(lastNonBrainRoute(null, settings)).toBe(settings)
    expect(lastNonBrainRoute(settings, { kind: 'brain' })).toBe(settings)
    expect(lastNonBrainRoute(settings, archive)).toBe(archive)
    expect(lastNonBrainRoute(null, { kind: 'brain' })).toBeNull()
  })
  it('opened from the sidebar row, then Cmd+Shift+B returns to the screen before it', () => {
    let last: Route | null = null
    for (const route of [archive, { kind: 'brain' }]) last = lastNonBrainRoute(last, route)
    expect(toggleBrainRoute({ kind: 'brain' }, last)).toEqual(archive)
  })
  it('a route remembered earlier never wins over a newer one', () => {
    let last: Route | null = null
    const walk = (route: Route): void => {
      last = lastNonBrainRoute(last, route)
    }
    walk(settings)
    walk({ kind: 'brain' })
    expect(toggleBrainRoute({ kind: 'brain' }, last)).toEqual(settings)
    walk(settings)
    walk(session)
    walk({ kind: 'brain' })
    expect(toggleBrainRoute({ kind: 'brain' }, last)).toEqual(session)
  })
  it('twice returns to the previous screen', () => {
    const last = lastNonBrainRoute(null, archive)
    const brain = toggleBrainRoute(archive, last)
    expect(brain).toEqual({ kind: 'brain' })
    expect(toggleBrainRoute(brain, lastNonBrainRoute(last, brain))).toEqual(archive)
  })
})
