import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { scheduledOf } from '../src/renderer/src/schedules/model'
import { SCHEDULED_OPEN_KEY, groupLabelText, groupOfSelection, parseOpenGroups, scheduledGroups, serializeOpenGroups, spaceKeyOf } from '../src/renderer/src/schedules/groups'
import { ScheduledSection } from '../src/renderer/src/schedules/ScheduledSection'
import { summary } from './overviewHelpers'
import { schedule } from './schedulesHelpers'

// A tiny hook runtime (the repo has no jsdom or hook renderer): enough to run the ScheduledSection container, its state and its effects.
const h = vi.hoisted(() => {
  const rt = { slots: [] as unknown[], idx: 0, effects: [] as Array<() => void>, dirty: false }
  const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean => a !== undefined && b !== undefined && a.length === b.length && a.every((v, i) => Object.is(v, b[i]))
  const memo = <T,>(make: () => T, deps: readonly unknown[]): T => {
    const i = rt.idx++
    const prev = rt.slots[i] as { value: T; deps: readonly unknown[] } | undefined
    if (prev !== undefined && same(prev.deps, deps)) return prev.value
    const slot = { value: make(), deps }
    rt.slots[i] = slot
    return slot.value
  }
  return {
    rt,
    useState: <T,>(init: T | (() => T)): [T, (u: T | ((p: T) => T)) => void] => {
      const i = rt.idx++
      if (rt.slots[i] === undefined) rt.slots[i] = { value: typeof init === 'function' ? (init as () => T)() : init }
      const slot = rt.slots[i] as { value: T }
      return [
        slot.value,
        (u) => {
          const next = typeof u === 'function' ? (u as (p: T) => T)(slot.value) : u
          if (!Object.is(next, slot.value)) {
            slot.value = next
            rt.dirty = true
          }
        }
      ]
    },
    useMemo: memo,
    useCallback: <T,>(fn: T, deps: readonly unknown[]): T => memo(() => fn, deps),
    useRef: <T,>(init: T): { current: T } => memo(() => ({ current: init }), []),
    useEffect: (fn: () => void, deps: readonly unknown[]): void => {
      const i = rt.idx++
      const prev = rt.slots[i] as { deps: readonly unknown[] } | undefined
      if (prev !== undefined && same(prev.deps, deps)) return
      rt.slots[i] = { deps }
      rt.effects.push(fn)
    }
  }
})
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return { ...actual, default: actual, useState: h.useState, useMemo: h.useMemo, useCallback: h.useCallback, useRef: h.useRef, useEffect: h.useEffect }
})
const world = vi.hoisted(() => ({ summaries: [] as unknown[], selectedId: null as string | null, schedules: [] as unknown[] }))
vi.mock('../src/renderer/src/lib/api', () => ({ api: { sessions: { markDone: vi.fn() } } }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({ summaries: world.summaries, selectedId: world.selectedId, selectSession: () => undefined }) }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ state: { route: { kind: 'overview' } }, select: () => undefined, collapsedSections: new Set<string>(), toggleSection: () => undefined }) }))
vi.mock('../src/renderer/src/schedules/useSchedules', () => ({ useSchedules: () => ({ schedules: world.schedules, loaded: true }) }))
const noOperators = vi.hoisted(() => [] as unknown[])
vi.mock('../src/renderer/src/operators/useOperators', () => ({ useOperators: () => ({ operators: noOperators, loaded: true }) }))
vi.mock('../src/renderer/src/sessionLinks/useSessionRowMenu', () => ({ useSessionRowMenu: () => ({ open: () => undefined, element: null }) }))

const groupsOf = (list: ReturnType<typeof schedule>[], runs: ReturnType<typeof summary>[] = []) => scheduledGroups(scheduledOf(list, runs))

describe('scheduled groups (slice 166)', () => {
  it('spaceKeyOf strips trailing separators and cuts a Claude worktree to its repo', () => {
    expect(spaceKeyOf('/Users/w/repo/')).toBe('/Users/w/repo')
    expect(spaceKeyOf('/Users/w/repo/.claude/worktrees/x')).toBe('/Users/w/repo')
    expect(spaceKeyOf('C:\\src\\repo\\.claude\\worktrees\\x')).toBe('C:\\src\\repo')
    expect(spaceKeyOf('/')).toBe('/')
  })

  it('worktree joins repo: one group, key the repo, both entries', () => {
    const groups = groupsOf([schedule({ id: 'a', name: 'A', projectPath: '/a/repo' }), schedule({ id: 'b', name: 'B', projectPath: '/a/repo/.claude/worktrees/w1' })])
    expect(groups).toHaveLength(1)
    expect(groups[0]!.key).toBe('/a/repo')
    expect(groups[0]!.entries.map((e) => e.schedule.id)).toEqual(['a', 'b'])
  })

  it('groups are sorted by label A-Z; entries keep the input order', () => {
    const groups = groupsOf([
      schedule({ id: 'a', name: 'A', projectPath: '/w/zeta' }),
      schedule({ id: 'b', name: 'B', projectPath: '/w/Alpha' }),
      schedule({ id: 'c', name: 'C', projectPath: '/w/beta' }),
      schedule({ id: 'd', name: 'D', projectPath: '/w/Alpha' })
    ])
    expect(groups.map((g) => g.label)).toEqual(['Alpha', 'beta', 'zeta'])
    expect(groups[0]!.entries.map((e) => e.schedule.id)).toEqual(['b', 'd'])
  })

  it('a clash of folder names gets parent/name; a lone name stays', () => {
    const groups = groupsOf([
      schedule({ id: 'a', name: 'A', projectPath: '/x/one/app' }),
      schedule({ id: 'b', name: 'B', projectPath: '/y/two/app' }),
      schedule({ id: 'c', name: 'C', projectPath: '/z/web' })
    ])
    expect(groups.map((g) => g.label).sort()).toEqual(['one/app', 'two/app', 'web'])
  })

  it('openRuns sums the open runs of the entries', () => {
    const list = [schedule({ id: 'a', name: 'A', projectPath: '/w/p' }), schedule({ id: 'b', name: 'B', projectPath: '/w/p' }), schedule({ id: 'c', name: 'C', projectPath: '/w/q' })]
    const runs = [summary({ id: 'r1', scheduleId: 'a' }), summary({ id: 'r2', scheduleId: 'a' }), summary({ id: 'r3', scheduleId: 'b' })]
    const groups = groupsOf(list, runs)
    expect(groups.find((g) => g.key === '/w/p')!.openRuns).toBe(3)
    expect(groups.find((g) => g.key === '/w/q')!.openRuns).toBe(0)
  })

  it('warnings: one line per entry with attention, label first; an empty attention adds nothing', () => {
    const groups = groupsOf([schedule({ id: 'a', name: 'Nightly', attention: 'Folder not found' }), schedule({ id: 'b', name: 'Quiet', attention: '' })])
    expect(groups[0]!.warnings).toEqual(['Nightly: Folder not found'])
  })

  it('parseOpenGroups and serializeOpenGroups', () => {
    expect(SCHEDULED_OPEN_KEY).toBe('dozer.sidebar.scheduledOpen')
    expect(parseOpenGroups(null).size).toBe(0)
    expect(parseOpenGroups('nope').size).toBe(0)
    expect(parseOpenGroups('{"a":1}').size).toBe(0)
    expect([...parseOpenGroups('[1,"a"]')]).toEqual(['a'])
    expect(serializeOpenGroups(new Set(['b', 'a']))).toBe('["a","b"]')
  })

  it('groupOfSelection finds the group by schedule, open run or done run; unknown is null', () => {
    const list = [schedule({ id: 'a', name: 'A', projectPath: '/w/p' }), schedule({ id: 'b', name: 'B', projectPath: '/w/q' })]
    const runs = [summary({ id: 'open1', scheduleId: 'a' }), summary({ id: 'done1', scheduleId: 'b', status: 'done', endedAt: '2026-11-05T11:00:00.000Z' })]
    const groups = groupsOf(list, runs)
    expect(groupOfSelection(groups, null, 'b')).toBe('/w/q')
    expect(groupOfSelection(groups, 'open1', null)).toBe('/w/p')
    expect(groupOfSelection(groups, 'done1', null)).toBe('/w/q')
    expect(groupOfSelection(groups, 'nope', 'nope2')).toBeNull()
    expect(groupOfSelection(groups, null, null)).toBeNull()
  })

  it('groupLabelText', () => {
    expect(groupLabelText('repo', true)).toBe('Collapse repo')
    expect(groupLabelText('repo', false)).toBe('Expand repo')
  })
})

describe('ScheduledSection container: fold and unfold on selection (slice 166, B7 and B8)', () => {
  const store = new Map<string, string>()
  afterEach(() => vi.unstubAllGlobals())
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })
    h.rt.slots = []
    h.rt.effects = []
    h.rt.dirty = false
  })

  /** Renders the container until its state is stable (effects run after each render); returns the props of the view. */
  const render = (): { openGroups: ReadonlySet<string>; onToggleGroup(key: string): void } => {
    for (let round = 0; round < 10; round += 1) {
      h.rt.idx = 0
      h.rt.dirty = false
      const root = ScheduledSection() as ReactElement<{ children: ReactElement<{ openGroups: ReadonlySet<string>; onToggleGroup(key: string): void }>[] }>
      const effects = h.rt.effects.splice(0)
      for (const run of effects) run()
      if (!h.rt.dirty) return root.props.children[0]!.props
    }
    throw new Error('the container does not settle')
  }

  const list = [schedule({ id: 'a', name: 'A', projectPath: '/w/alpha' }), schedule({ id: 'b', name: 'B', projectPath: '/w/beta' })]
  const runs = (): ReturnType<typeof summary>[] => [summary({ id: 'ra', scheduleId: 'a' }), summary({ id: 'rb', scheduleId: 'b' })]

  it('selecting a run of a folded group unfolds it and stores it', () => {
    world.schedules = list
    world.summaries = runs()
    world.selectedId = null
    expect([...render().openGroups]).toEqual([])
    world.selectedId = 'ra'
    expect([...render().openGroups]).toEqual(['/w/alpha'])
    expect(store.get(SCHEDULED_OPEN_KEY)).toBe('["/w/alpha"]')
  })

  it('a group the user folds stays folded when the summaries are replaced with the same selection', () => {
    world.schedules = list
    world.summaries = runs()
    world.selectedId = 'ra'
    render()
    render().onToggleGroup('/w/alpha')
    expect(render().openGroups.has('/w/alpha')).toBe(false)
    // A status tick of any session: new summaries objects, the selection is the same.
    world.summaries = runs()
    expect(render().openGroups.has('/w/alpha')).toBe(false)
    // Selecting a run of another group still unfolds that one.
    world.selectedId = 'rb'
    expect([...render().openGroups]).toEqual(['/w/beta'])
  })
})

describe('scheduledGroups with nameOf (slice 210b, B5.7)', () => {
  it('a group whose nameOf gives a string uses it as its label', () => {
    const entries = scheduledOf([schedule({ id: 'a', name: 'A', projectPath: '/h/tank' }), schedule({ id: 'b', name: 'B', projectPath: '/w/proj' })], [])
    const groups = scheduledGroups(entries, (key) => (key === '/h/tank' ? 'Tank' : null))
    expect(groups.map((g) => g.label).sort()).toEqual(['Tank', 'proj'])
  })
})
