import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// A tiny hook runtime (the repo has no jsdom or hook renderer): enough to mount PlanetsLens, run its effects and run their cleanups.
// It is switched on only inside the frame loop test, so the static markup tests use React as it is.
const h = vi.hoisted(() => {
  const rt = { slots: [] as unknown[], idx: 0, effects: [] as Array<() => unknown> }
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
    on: false,
    useState: <T,>(init: T | (() => T)): [T, (u: T | ((p: T) => T)) => void] => {
      const i = rt.idx++
      if (rt.slots[i] === undefined) rt.slots[i] = { value: typeof init === 'function' ? (init as () => T)() : init }
      const slot = rt.slots[i] as { value: T }
      return [slot.value, (u) => void (slot.value = typeof u === 'function' ? (u as (p: T) => T)(slot.value) : u)]
    },
    useMemo: memo,
    useCallback: <T,>(fn: T, deps: readonly unknown[]): T => memo(() => fn, deps),
    useRef: <T,>(init: T): { current: T } => memo(() => ({ current: init }), []),
    useEffect: (fn: () => unknown, deps?: readonly unknown[]): void => {
      const i = rt.idx++
      const prev = rt.slots[i] as { deps: readonly unknown[] | undefined } | undefined
      if (prev !== undefined && deps !== undefined && same(prev.deps, deps)) return
      rt.slots[i] = { deps }
      rt.effects.push(fn)
    }
  }
})
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  const gate =
    (real: (...a: never[]) => unknown, fake: (...a: never[]) => unknown) =>
    (...a: never[]): unknown =>
      h.on ? fake(...a) : real(...a)
  return {
    ...actual,
    default: actual,
    useState: gate(actual.useState as never, h.useState as never),
    useMemo: gate(actual.useMemo as never, h.useMemo as never),
    useCallback: gate(actual.useCallback as never, h.useCallback as never),
    useRef: gate(actual.useRef as never, h.useRef as never),
    useEffect: gate(actual.useEffect as never, h.useEffect as never)
  }
})

const loops = vi.hoisted(() => ({ made: [] as Array<{ start: () => void; repaint: () => void; stop: () => void }> }))
vi.mock('../src/renderer/src/brain/lenses/frames', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/renderer/src/brain/lenses/frames')>()
  return {
    ...actual,
    createFrameLoop: () => {
      const loop = { start: vi.fn(), repaint: vi.fn(), stop: vi.fn() }
      loops.made.push(loop)
      return loop
    }
  }
})
vi.mock('../src/renderer/src/lib/api', () => ({ api: { on: () => () => undefined, brain: { history: async () => [] }, usage: { samples: async () => [] }, sessions: { answer: async () => undefined } } }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({}) }))

import type { Account, BrainSnapshot, ClaunesApi, SessionSummary } from '../src/shared/contracts'
import { chooseView } from '../src/renderer/src/brain/actions'
import { toBrainModel, type BrainInput } from '../src/renderer/src/brain/model'
import { BrainScreenView, type BrainScreenHandlers } from '../src/renderer/src/brain/BrainScreen'
import type { LensProps } from '../src/renderer/src/brain/lenses/lens'
import { PlanetsLens } from '../src/renderer/src/brain/lenses/planets/PlanetsLens'
import { brainUiReducer, initialBrainUi, type BrainUi } from '../src/renderer/src/brain/uiState'
import { PALETTES } from '../src/shared/themes'
import { summary } from './overviewHelpers'

const NOW = Date.parse('2026-11-24T12:00:00.000Z')
const acc = (id: string, createdAt: string, over: Partial<Account> = {}): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt, deletedAt: null, ...over })
const sess = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => summary({ id, title: `Test-${id}`, accountId: 'a1', startedAt: '2026-11-24T10:00:00.000Z', ...over })
const SNAP: BrainSnapshot = {
  links: [{ readerId: 's2', targetId: 's1' }],
  pending: { s1: { requestId: 'req-1', kind: 'permission', text: 'Bash: git push origin x' }, s3: { requestId: 'req-3', kind: 'question', text: 'A or B?' } },
  lastOutput: { s2: 'Edited the table' }
}
const input = (over: Partial<BrainInput> = {}): BrainInput => ({
  summaries: [sess('s1', { status: 'waiting', waitingKind: 'permission', tokens: 18_400 }), sess('s2', { status: 'working', tokens: 2_000 }), sess('s3', { status: 'waiting', waitingKind: 'question' }), sess('s4', { status: 'working', accountId: 'a2' })],
  accounts: [acc('a1', '2026-01-01T00:00:00.000Z'), acc('a2', '2026-01-02T00:00:00.000Z', { provider: 'codex' })],
  authByAccount: {},
  usage: {},
  snapshot: SNAP,
  doneSeenAt: {},
  now: NOW,
  ...over
})
const noop = (): void => undefined
const handlers: BrainScreenHandlers = { onClose: noop, onToggleNeeds: noop, onChooseView: noop, onOpenSession: noop }
const view = (model = toBrainModel(input()), ui: Partial<BrainUi> = {}, lens: 'planets' | 'timeline' = 'planets'): string =>
  renderToStaticMarkup(createElement(BrainScreenView, { model, ui: { ...initialBrainUi, ...ui }, handlers, waiting: new Set<string>(), lens, ready: ['planets', 'timeline'] }))

describe('BrainScreenView (slice 97b B5, slice 178 B7)', () => {
  it('the top bar: icon, h1, summary, the tabs, the slot of the tab tools and Needs me only with its count on the Planets tab', () => {
    const out = view()
    expect(out).toContain('<h1>Agents</h1>')
    expect(out).toContain('aria-label="Agents"')
    expect(out).toContain('4 agents · 2 accounts')
    expect(out).toMatch(/aria-pressed="false"[^>]*>[^]*Needs me only[^]*>2</)
    expect(out).toContain('role="tablist"')
    expect(out).toContain('brain-tools')
  })
  it('Needs me only on sets aria-pressed true; the Timeline tab has none', () => {
    expect(view(undefined, { needsOnly: true })).toContain('aria-pressed="true"')
    expect(view(undefined, {}, 'timeline')).not.toContain('Needs me only')
  })
  it('there is no canvas stage, legend, hover card or tag on the screen any more', () => {
    const out = view()
    for (const gone of ['data-brain-stage', 'brain-stage', 'brain-card', 'brain-legend', 'brain-neuron', 'brain-tag']) expect(out).not.toContain(gone)
    expect(out).toContain('id="brain-lens-body"')
  })
  it('no open sessions shows 0 agents', () => {
    expect(view(toBrainModel(input({ summaries: [] })))).toContain('0 agents · 0 accounts')
  })
  it('the panel has the head, Open session and Close agent; its dot is the runtime colour of the theme', () => {
    const out = view(undefined, { openId: 's1' })
    expect(out).toContain('>Open session<')
    expect(out).toContain('aria-label="Close agent"')
    expect(out).toContain('background:var(--rt-claude)')
    expect(out).not.toContain('>Allow<')
  })
})

describe('what the clicks do', () => {
  it('click a planet opens its panel; close ends it', () => {
    const ui = brainUiReducer(initialBrainUi, { type: 'open', id: 's1' })
    expect(ui.openId).toBe('s1')
    expect(brainUiReducer(ui, { type: 'close' }).openId).toBeNull()
  })
  it('Needs me only starts off and toggles', () => {
    expect(initialBrainUi.needsOnly).toBe(false)
    expect(brainUiReducer(initialBrainUi, { type: 'toggleNeeds' }).needsOnly).toBe(true)
  })
  it('the hover fields are gone from the state', () => {
    expect(Object.keys(initialBrainUi).sort()).toEqual(['is3d', 'needsOnly', 'openId'])
  })
  it('3D saves brain3d through settings.update', async () => {
    const update = vi.fn(async () => ({}))
    const api = { settings: { update } } as unknown as ClaunesApi
    await chooseView(api, true)
    expect(update).toHaveBeenCalledWith({ brain3d: true })
    await chooseView(api, false)
    expect(update).toHaveBeenLastCalledWith({ brain3d: false })
  })
})

describe('PlanetsLens frame loop (slice 178 B3, slice 176 B6)', () => {
  beforeEach(() => {
    h.rt.slots = []
    h.rt.idx = 0
    h.rt.effects = []
    loops.made.length = 0
  })
  const props = (): LensProps => ({
    model: toBrainModel(input()), summaries: [], accounts: [], profiles: [], authByAccount: {}, spaces: [], chatFolder: '/chat', light: false, palette: PALETTES.dark, needsOnly: false, toolsEl: null,
    planetsGroup: 'account', is3d: false, onChooseView: noop, waiting: new Set(), now: NOW, onOpen: noop, onOpenSession: noop
  })
  it('an unmounted PlanetsLens leaves no frame loop: its stop ran', () => {
    h.on = true
    try {
      h.rt.idx = 0
      PlanetsLens({ ...props(), width: 1280, height: 700 })
      const cleanups = h.rt.effects.splice(0).map((fn) => fn())
      expect(loops.made).toHaveLength(1)
      expect(loops.made[0]!.start).toHaveBeenCalledTimes(1)
      expect(loops.made[0]!.stop).not.toHaveBeenCalled()
      for (const cleanup of cleanups) if (typeof cleanup === 'function') cleanup()
      expect(loops.made[0]!.stop).toHaveBeenCalledTimes(1)
    } finally {
      h.on = false
    }
  })
})
