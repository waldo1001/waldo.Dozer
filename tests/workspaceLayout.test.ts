import { describe, expect, it } from 'vitest'
import {
  clampRatio,
  currentSpacePath,
  EMPTY_LAYOUT,
  EMPTY_STATE,
  focusPane,
  focusSession,
  isOnScreen,
  isTab,
  layoutOf,
  MAX_REMEMBERED_SPACES,
  normalizePath,
  openInPane,
  parseWorkspaceState,
  reconcileLayout,
  rememberLayout,
  restoreTarget,
  routeTarget,
  serializeWorkspaceState,
  showInPane,
  showOnState,
  splitVisible,
  stepTab,
  tabMark,
  tabsOf,
  toggleSplit,
  visibleSessions,
  WORKSPACE_STORAGE_KEY,
  type SpaceLayout
} from '../src/renderer/src/workspace/layout'
import { summary } from './overviewHelpers'

const layout = (over: Partial<SpaceLayout> = {}): SpaceLayout => ({ panes: [null, null], split: false, ratio: 0.5, focused: 0, ...over })

describe('normalizePath and isTab (T22)', () => {
  it('strips trailing slashes but keeps the root', () => {
    expect(normalizePath('/w/a/')).toBe('/w/a')
    expect(normalizePath('/w/a//')).toBe('/w/a')
    expect(normalizePath('/')).toBe('/')
  })
  it('is true for a live Claunes session with a folder, false for done, import and no folder', () => {
    expect(isTab(summary({ projectPath: '/w/a' }))).toBe(true)
    expect(isTab(summary({ projectPath: '/w/a', status: 'done' }))).toBe(false)
    expect(isTab(summary({ projectPath: '/w/a', origin: 'import' }))).toBe(false)
    expect(isTab(summary({ projectPath: '' }))).toBe(false)
  })
})

describe('run children are no tabs (slice 167b, B7.4)', () => {
  const list = [
    summary({ id: 'run', projectPath: '/w/a', scheduleId: 'sch1' }),
    summary({ id: 'kid', projectPath: '/w/a', parentSessionId: 'run' }),
    summary({ id: 'proj', projectPath: '/w/a' }),
    summary({ id: 'projkid', projectPath: '/w/a', parentSessionId: 'proj' })
  ]
  it('tabsOf leaves out a run and its child but keeps a project session and its child', () => {
    expect(tabsOf(list, '/w/a').map((s) => s.id)).toEqual(['proj', 'projkid'])
  })
  it('isTab takes the run ids as a second parameter', () => {
    const kid = summary({ id: 'kid', projectPath: '/w/a', parentSessionId: 'run' })
    expect(isTab(kid)).toBe(true)
    expect(isTab(kid, new Set(['run']))).toBe(false)
    expect(isTab(kid, new Set(['other']))).toBe(true)
  })
  it('routeTarget opens a run child full width, a project session child in its space', () => {
    expect(routeTarget({ kind: 'session', sessionId: 'kid' }, list, [])).toEqual({ kind: 'single', sessionId: 'kid' })
    expect(routeTarget({ kind: 'session', sessionId: 'projkid' }, list, [])).toEqual({ kind: 'workspace', path: '/w/a', focus: 'projkid' })
  })
})

describe('tabsOf (T5)', () => {
  it('keeps the live Claunes sessions of one folder, oldest first, then by id', () => {
    const list = [
      summary({ id: 'c', projectPath: '/w/a/', startedAt: '2026-11-05T12:00:00.000Z' }),
      summary({ id: 'b', projectPath: '/w/a', startedAt: '2026-11-05T10:00:00.000Z' }),
      summary({ id: 'a', projectPath: '/w/a', startedAt: '2026-11-05T10:00:00.000Z' }),
      summary({ id: 'x', projectPath: '/w/b' }),
      summary({ id: 'd', projectPath: '/w/a', status: 'done' }),
      summary({ id: 'i', projectPath: '/w/a', origin: 'import' })
    ]
    expect(tabsOf(list, '/w/a').map((s) => s.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('reconcileLayout (T6-T9)', () => {
  it('T6 drops a gone id and fills the left pane with the first tab', () => {
    expect(reconcileLayout(layout({ panes: ['gone', null] }), ['x', 'y']).panes).toEqual(['x', null])
    expect(reconcileLayout(layout({ panes: ['gone', null] }), []).panes).toEqual([null, null])
  })
  it('T7 unsplits with one tab', () => {
    const out = reconcileLayout(layout({ panes: ['x', 'y'], split: true, focused: 1 }), ['x'])
    expect(out.split).toBe(false)
    expect(out.panes[1]).toBeNull()
    expect(out.focused).toBe(0)
  })
  it('T8 the right pane never repeats the left one (R3)', () => {
    expect(reconcileLayout(layout({ panes: ['x', 'x'], split: true }), ['x', 'y', 'z']).panes).toEqual(['x', 'y'])
    const one = reconcileLayout(layout({ panes: ['x', 'x'], split: true }), ['x'])
    expect(one.split).toBe(false)
    expect(one.panes).toEqual(['x', null])
  })
  it('R6 fills an empty pane of a split with the first tab not shown', () => {
    expect(reconcileLayout(layout({ panes: ['y', null], split: true }), ['x', 'y', 'z']).panes).toEqual(['y', 'x'])
    expect(reconcileLayout(layout({ panes: [null, 'y'], split: true }), ['x', 'y']).panes).toEqual(['x', 'y'])
  })
  it('T9 clamps the ratio, fixes focus and returns an unchanged layout by reference', () => {
    expect(reconcileLayout(layout({ ratio: 0.1 }), ['x']).ratio).toBe(0.3)
    expect(reconcileLayout(layout({ ratio: 0.9 }), ['x']).ratio).toBe(0.7)
    expect(reconcileLayout(layout({ ratio: NaN }), ['x']).ratio).toBe(0.5)
    expect(reconcileLayout(layout({ panes: ['x', null], focused: 1 }), ['x']).focused).toBe(0)
    const same = layout({ panes: ['x', 'y'], split: true, focused: 1 })
    expect(reconcileLayout(same, ['x', 'y'])).toBe(same)
  })
  it('clampRatio', () => {
    expect(clampRatio(0.5)).toBe(0.5)
    expect(clampRatio(2)).toBe(0.7)
    expect(clampRatio(-1)).toBe(0.3)
  })
})

describe('focusSession (T10)', () => {
  const split = layout({ panes: ['x', 'y'], split: true, focused: 0 })
  it('an id in the right pane focuses that pane and changes nothing else', () => {
    const out = focusSession(split, 'y', ['x', 'y', 'z'])
    expect(out.focused).toBe(1)
    expect(out.panes).toEqual(['x', 'y'])
  })
  it('an id in no pane replaces the focused pane', () => {
    const out = focusSession(split, 'z', ['x', 'y', 'z'])
    expect(out.panes).toEqual(['z', 'y'])
    expect(out.focused).toBe(0)
  })
  it('is idempotent (returns the same object the second time)', () => {
    const once = focusSession(split, 'z', ['x', 'y', 'z'])
    expect(focusSession(once, 'z', ['x', 'y', 'z'])).toBe(once)
    const right = focusSession(split, 'y', ['x', 'y', 'z'])
    expect(focusSession(right, 'y', ['x', 'y', 'z'])).toBe(right)
  })
  it('an id that is not a tab changes nothing', () => {
    expect(focusSession(split, 'nope', ['x', 'y'])).toBe(split)
  })
})

describe('showInPane and openInPane (T11, T12)', () => {
  it('T11 showing the right pane session on the left gives the right pane another tab', () => {
    const out = showInPane(layout({ panes: ['x', 'y'], split: true, focused: 1 }), 'y', 0, ['x', 'y', 'z'])
    expect(out.panes).toEqual(['y', 'z'])
    expect(out.focused).toBe(0)
  })
  it('with only two tabs the panes swap', () => {
    expect(showInPane(layout({ panes: ['x', 'y'], split: true }), 'y', 0, ['x', 'y']).panes).toEqual(['y', 'x'])
  })
  it('T12 opening on the right turns the split on', () => {
    const out = openInPane(layout({ panes: ['x', null] }), 'y', 1, ['x', 'y'])
    expect(out.split).toBe(true)
    expect(out.panes).toEqual(['x', 'y'])
    expect(out.focused).toBe(1)
  })
  it('T12 with one tab it stays unsplit', () => {
    const out = openInPane(layout({ panes: ['x', null] }), 'x', 1, ['x'])
    expect(out.split).toBe(false)
    expect(out.panes).toEqual(['x', null])
  })
  it('opening on the left of an unsplit layout replaces the left pane', () => {
    expect(openInPane(layout({ panes: ['x', null] }), 'y', 0, ['x', 'y']).panes).toEqual(['y', null])
  })
})

describe('focusPane', () => {
  it('moves focus to a pane that has a session, otherwise changes nothing', () => {
    const split = layout({ panes: ['x', 'y'], split: true })
    expect(focusPane(split, 1).focused).toBe(1)
    expect(focusPane(split, 0)).toBe(split)
    const single = layout({ panes: ['x', null] })
    expect(focusPane(single, 1)).toBe(single)
  })
})

describe('toggleSplit (T13)', () => {
  it('on: the first tab that is not the left one goes right and is focused', () => {
    const out = toggleSplit(layout({ panes: ['x', null] }), ['x', 'y', 'z'])
    expect(out.split).toBe(true)
    expect(out.panes).toEqual(['x', 'y'])
    expect(out.focused).toBe(1)
  })
  it('off: the focused pane session stays on the left', () => {
    const out = toggleSplit(layout({ panes: ['x', 'y'], split: true, focused: 1 }), ['x', 'y'])
    expect(out.split).toBe(false)
    expect(out.panes).toEqual(['y', null])
    expect(out.focused).toBe(0)
  })
  it('on with one tab changes nothing', () => {
    const one = layout({ panes: ['x', null] })
    expect(toggleSplit(one, ['x'])).toBe(one)
  })
})

describe('stepTab (T14)', () => {
  it('wraps around', () => {
    expect(stepTab(layout({ panes: ['z', null] }), ['x', 'y', 'z'], 1).panes[0]).toBe('x')
    expect(stepTab(layout({ panes: ['x', null] }), ['x', 'y', 'z'], -1).panes[0]).toBe('z')
  })
  it('skips the session of the other pane', () => {
    const out = stepTab(layout({ panes: ['x', 'y'], split: true, focused: 0 }), ['x', 'y', 'z'], 1)
    expect(out.panes).toEqual(['z', 'y'])
  })
  it('returns the input with a single candidate', () => {
    const one = layout({ panes: ['x', null] })
    expect(stepTab(one, ['x'], 1)).toBe(one)
    const two = layout({ panes: ['x', 'y'], split: true })
    expect(stepTab(two, ['x', 'y'], 1)).toBe(two)
  })
})

describe('parse, serialize and remember (T15, T16)', () => {
  it('T15 bad input gives the empty state', () => {
    for (const raw of [null, 'garbage', '{"version":2}', '[]', '42', 'null']) expect(parseWorkspaceState(raw)).toEqual(EMPTY_STATE)
  })
  it('T15 repairs an entry field by field', () => {
    const raw = JSON.stringify({ version: 1, spaces: { '/w/a': { ratio: 'a', focused: 5, panes: ['x'], split: 'yes' } }, lastSpace: 7 })
    const state = parseWorkspaceState(raw)
    expect(state.spaces['/w/a']).toEqual({ panes: ['x', null], split: false, ratio: 0.5, focused: 0 })
    expect(state.lastSpace).toBeNull()
  })
  it('T16 keeps 200 spaces, drops the oldest and puts the written path last', () => {
    let state = EMPTY_STATE
    for (let i = 0; i <= MAX_REMEMBERED_SPACES; i++) state = rememberLayout(state, `/w/p${i}`, layout({ panes: [`s${i}`, null] }))
    const keys = Object.keys(state.spaces)
    expect(keys).toHaveLength(200)
    expect(keys).not.toContain('/w/p0')
    expect(keys[keys.length - 1]).toBe('/w/p200')
    expect(state.lastSpace).toBe('/w/p200')
    expect(parseWorkspaceState(serializeWorkspaceState(state))).toEqual(state)
  })
  it('rewriting a path moves it to the end and normalises it', () => {
    let state = rememberLayout(EMPTY_STATE, '/w/a/', layout({ panes: ['a', null] }))
    state = rememberLayout(state, '/w/b', layout({ panes: ['b', null] }))
    state = rememberLayout(state, '/w/a', layout({ panes: ['a2', null] }))
    expect(Object.keys(state.spaces)).toEqual(['/w/b', '/w/a'])
    expect(layoutOf(state, '/w/a/').panes[0]).toBe('a2')
    expect(layoutOf(state, '/w/none')).toBe(EMPTY_LAYOUT)
  })
  it('the storage key is claunes.workspaces', () => {
    expect(WORKSPACE_STORAGE_KEY).toBe('claunes.workspaces')
  })
})

describe('splitVisible and visibleSessions (T18)', () => {
  it('needs the split and 720 px', () => {
    const split = layout({ panes: ['x', 'y'], split: true })
    expect(splitVisible(split, 719)).toBe(false)
    expect(splitVisible(split, 720)).toBe(true)
    expect(splitVisible(layout({ panes: ['x', null] }), 2000)).toBe(false)
  })
  it('lists the rendered panes, left first', () => {
    expect(visibleSessions(layout({ panes: ['x', 'y'], split: true }), 800)).toEqual(['x', 'y'])
    expect(visibleSessions(layout({ panes: ['x', 'y'], split: true, focused: 1 }), 600)).toEqual(['y'])
    expect(visibleSessions(layout(), 800)).toEqual([])
  })
})

describe('currentSpacePath (T19)', () => {
  const list = [summary({ id: 's1', projectPath: '/w/a/' })]
  it('a space route and a session route name their space', () => {
    expect(currentSpacePath({ kind: 'space', path: '/w/a/' }, list)).toBe('/w/a')
    expect(currentSpacePath({ kind: 'session', sessionId: 's1' }, list)).toBe('/w/a')
  })
  it('anything else is null', () => {
    expect(currentSpacePath({ kind: 'session', sessionId: 'nope' }, list)).toBeNull()
    expect(currentSpacePath({ kind: 'home' }, list)).toBeNull()
    expect(currentSpacePath({ kind: 'settings' }, list)).toBeNull()
  })
})

describe('restoreTarget (T20)', () => {
  const list = [summary({ id: 'x', projectPath: '/w/a', startedAt: '2026-11-05T10:00:00.000Z' }), summary({ id: 'y', projectPath: '/w/a', startedAt: '2026-11-05T11:00:00.000Z' })]
  it('the remembered focused pane session when it is a tab', () => {
    const state = rememberLayout(EMPTY_STATE, '/w/a', layout({ panes: ['x', 'y'], split: true, focused: 1 }))
    expect(restoreTarget(state, list)).toBe('y')
  })
  it('else the first tab of the last space', () => {
    const state = rememberLayout(EMPTY_STATE, '/w/a', layout({ panes: ['gone', null] }))
    expect(restoreTarget(state, list)).toBe('x')
  })
  it('null without a last space or tabs', () => {
    expect(restoreTarget(EMPTY_STATE, list)).toBeNull()
    expect(restoreTarget(rememberLayout(EMPTY_STATE, '/w/zzz', layout()), list)).toBeNull()
  })
})

describe('routeTarget (T21)', () => {
  const list = [
    summary({ id: 's1', projectPath: '/w/a/' }),
    summary({ id: 'd1', projectPath: '/w/a', status: 'done' }),
    summary({ id: 'i1', projectPath: '/w/a', origin: 'import' })
  ]
  it('a space route', () => {
    expect(routeTarget({ kind: 'space', path: '/w/a/' }, list, [])).toEqual({ kind: 'workspace', path: '/w/a', focus: null })
  })
  it('a live Claunes session', () => {
    expect(routeTarget({ kind: 'session', sessionId: 's1' }, list, [])).toEqual({ kind: 'workspace', path: '/w/a', focus: 's1' })
  })
  it('a done session opens alone, unless it was on screen a moment ago', () => {
    expect(routeTarget({ kind: 'session', sessionId: 'd1' }, list, [])).toEqual({ kind: 'single', sessionId: 'd1' })
    expect(routeTarget({ kind: 'session', sessionId: 'd1' }, list, ['d1'])).toEqual({ kind: 'workspace', path: '/w/a', focus: 'd1' })
  })
  it('an import and an unknown id', () => {
    expect(routeTarget({ kind: 'session', sessionId: 'i1' }, list, [])).toEqual({ kind: 'single', sessionId: 'i1' })
    expect(routeTarget({ kind: 'session', sessionId: 'nope' }, list, [])).toEqual({ kind: 'missing' })
  })
})

describe('tabMark (round 1: the strip follows what is rendered)', () => {
  const split = layout({ panes: ['x', 'y'], split: true, focused: 0 })
  it('the other pane session is shown only while two panes are rendered', () => {
    expect(tabMark(split, 'x', 800)).toBe('active')
    expect(tabMark(split, 'y', 800)).toBe('shown')
    expect(tabMark(split, 'y', 719)).toBe('plain')
    expect(tabMark(split, 'z', 800)).toBe('plain')
  })
  it('the focused pane session is active also below the split width', () => {
    expect(tabMark(layout({ panes: ['x', 'y'], split: true, focused: 1 }), 'y', 600)).toBe('active')
  })
})

describe('showOnState (round 1: the tab menu follows what is rendered)', () => {
  const split = layout({ panes: ['x', 'y'], split: true, focused: 0 })
  it('is disabled for the pane that already shows the session', () => {
    expect(showOnState(split, 'x', 3, 800, 0).disabled).toBe(true)
    expect(showOnState(split, 'y', 3, 800, 1).disabled).toBe(true)
    expect(showOnState(split, 'z', 3, 800, 0).disabled).toBe(false)
    expect(showOnState(split, 'z', 3, 800, 1).disabled).toBe(false)
  })
  it('the right pane needs two sessions and room for two panes', () => {
    const one = layout({ panes: ['x', null] })
    expect(showOnState(one, 'x', 1, 800, 1)).toEqual({ disabled: true, title: 'Needs two live sessions' })
    expect(showOnState(one, 'y', 2, 719, 1)).toEqual({ disabled: true, title: 'Window too narrow for two panes' })
    expect(showOnState(split, 'z', 3, 719, 1)).toEqual({ disabled: true, title: 'Window too narrow for two panes' })
    expect(showOnState(one, 'y', 2, 800, 1).disabled).toBe(false)
  })
  it('below the split width the left pane is the focused one only', () => {
    expect(showOnState(split, 'x', 3, 600, 0).disabled).toBe(true)
    expect(showOnState(layout({ panes: ['x', 'y'], split: true, focused: 1 }), 'x', 3, 600, 0).disabled).toBe(false)
  })
})

describe('isOnScreen (round 1: where a failed Mark done is reported)', () => {
  it('true for a session of a rendered pane', () => {
    const split = layout({ panes: ['x', 'y'], split: true })
    expect(isOnScreen(split, 'y', 800)).toBe(true)
    expect(isOnScreen(split, 'y', 600)).toBe(false)
    expect(isOnScreen(split, 'x', 600)).toBe(true)
    expect(isOnScreen(split, 'z', 800)).toBe(false)
  })
})
