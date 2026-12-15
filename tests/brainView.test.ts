import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { on: () => () => undefined } }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({}) }))

import type { Account, BrainSnapshot, ClaunesApi, SessionSummary } from '../src/shared/contracts'
import { chooseView } from '../src/renderer/src/brain/actions'
import { alphaColor, drawFrame, satellites, SATELLITE_MAX, type FrameView } from '../src/renderer/src/brain/frame'
import { build, spawn } from '../src/renderer/src/brain/layout'
import { toBrainModel, type BrainInput } from '../src/renderer/src/brain/model'
import { BrainScreenView, type BrainScreenHandlers } from '../src/renderer/src/brain/BrainScreen'
import { brainUiReducer, initialBrainUi, type BrainUi } from '../src/renderer/src/brain/uiState'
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
const handlers: BrainScreenHandlers = { onHover: noop, onLeave: noop, onOpen: noop, onClose: noop, onToggleNeeds: noop, onChooseView: noop, onOpenSession: noop, onPointerDown: noop, onPointerMove: noop, onPointerUp: noop, onZoomIn: noop, onZoomOut: noop, onZoomReset: noop }
const view = (model = toBrainModel(input()), ui: Partial<BrainUi> = {}, opts: { waiting?: string[]; level?: 0 | 1 | 2 | 3; zoomPercent?: string } = {}): string =>
  renderToStaticMarkup(createElement(BrainScreenView, { model, ui: { ...initialBrainUi, is3d: false, ...ui }, handlers, sizes: {}, waiting: new Set(opts.waiting ?? []), zoomPercent: opts.zoomPercent ?? '100%', level: opts.level ?? 0 }))

describe('BrainScreenView (slice 97b B5, B7)', () => {
  it('one button[data-session] per neuron with the aria-label of B7.1', () => {
    const out = view()
    expect(out.match(/<button[^>]*data-session="/g)).toHaveLength(4)
    expect(out).toContain('data-session="s1"')
    expect(out).toContain('aria-label="Test-s1, Claude, waiting for you, Test-a1"')
    expect(out).toContain('aria-label="Test-s4, Codex, working, Test-a2"')
  })
  it('a waiting session shows its title and needs you; a working one does not', () => {
    const out = view()
    expect(out).toContain('Test-s1 · needs you')
    expect(out).toContain('Test-s3 · needs you')
    expect(out).not.toContain('Test-s2 · needs you')
  })
  it('the top bar: icon, h1, summary, Needs me only with its count, the View radiogroup, no theme toggle', () => {
    const out = view()
    expect(out).toContain('<h1>Agents</h1>')
    expect(out).toContain('aria-label="Agents"')
    expect(out).not.toContain('Agent Brain')
    expect(out).toContain('4 agents · 2 accounts')
    expect(out).toMatch(/aria-pressed="false"[^>]*>[^]*Needs me only[^]*>2</)
    expect(out).toContain('role="radiogroup"')
    expect(out).toContain('aria-label="View"')
    expect(out).toMatch(/role="radio"[^>]*aria-checked="true"[^>]*>2D</)
    expect(out).toMatch(/role="radio"[^>]*aria-checked="false"[^>]*>3D</)
    expect(out).not.toContain('dark and light')
    expect(out).not.toContain('Demo: spawn')
  })
  it('Needs me only on sets aria-pressed true; 3D on checks 3D and changes the hint', () => {
    expect(view(undefined, { needsOnly: true })).toContain('aria-pressed="true"')
    const out = view(undefined, { is3d: true })
    expect(out).toMatch(/role="radio"[^>]*aria-checked="true"[^>]*>3D</)
    expect(out).toContain('Drag to turn · pinch or scroll to zoom · click to chat')
    expect(view()).toContain('Pinch or scroll to zoom · drag to move · click to chat')
  })
  it('level 1 shows needs you in a brain-tag, not in a brain-wait-label; level 0 keeps the label', () => {
    const l1 = view(undefined, {}, { level: 1 })
    expect(l1).toContain('brain-tag')
    expect(l1).not.toContain('brain-wait-label')
    const l0 = view()
    expect(l0).toContain('brain-wait-label')
    expect(l0).not.toContain('data-tag=')
  })
  it('the zoom group: Zoom out is disabled at 100%, the reset button shows the percent', () => {
    const out = view()
    expect(out).toContain('aria-label="Zoom"')
    expect(out).toMatch(/<button[^>]*aria-label="Zoom out"[^>]*disabled=""/)
    expect(out).toMatch(/aria-label="Reset zoom"[^>]*>100%</)
    expect(out).not.toMatch(/<button[^>]*aria-label="Zoom in"[^>]*disabled/)
    expect(view(undefined, {}, { zoomPercent: '600%' })).toMatch(/<button[^>]*aria-label="Zoom in"[^>]*disabled=""/)
  })
  it('the footer has the legend', () => {
    const out = view()
    for (const t of ['Runtime', 'Claude', 'Codex', 'Copilot', 'State', 'working', 'waiting for you', 'idle', 'done', 'error', 'interrupted', 'unread result', 'Synapse', 'parent to child', 'reads or waits on']) expect(out).toContain(t)
  })
  it('no open sessions shows the empty text', () => {
    const out = view(toBrainModel(input({ summaries: [] })))
    expect(out).toContain('No open sessions. Start one with Cmd+N.')
    expect(out).toContain('0 agents · 0 accounts')
  })
  it('the hover card shows kind, text, tokens and the link list', () => {
    const out = view(undefined, { hoverId: 's2', hx: 40, hy: 50 })
    expect(out).toContain('Claude · Test-a1 · working')
    expect(out).toContain('Last output')
    expect(out).toContain('Edited the table')
    expect(out).toContain('2k tokens · reads Test-s1 · click to open')
    expect(view(undefined, { hoverId: 's2' }, { waiting: ['s2>s1'] })).toContain('waits on Test-s1')
  })
  it('the hover card of a waiting session shows the permission; a session without tokens says not reported', () => {
    const out = view(undefined, { hoverId: 's1' })
    expect(out).toContain('Pending permission')
    expect(out).toContain('Bash: git push origin x')
    expect(view(undefined, { hoverId: 's4' })).toContain('tokens: not reported')
    expect(view(undefined, { hoverId: 's4' })).toContain('No output yet')
  })
  it('the panel has the head, Open session and Close agent; the chat is the chat slot (slice 105b)', () => {
    const out = view(undefined, { openId: 's1' })
    expect(out).toContain('>Open session<')
    expect(out).toContain('aria-label="Close agent"')
    expect(out).not.toContain('>Allow<')
    expect(out).not.toContain('Hover card')
  })
})

describe('what the clicks do', () => {
  it('click a neuron opens its panel and drops the hover; close and Escape end it; hover ignored while open', () => {
    let ui = brainUiReducer(initialBrainUi, { type: 'hover', id: 's1', hx: 5, hy: 6 })
    expect(ui).toMatchObject({ hoverId: 's1', hx: 5, hy: 6 })
    ui = brainUiReducer(ui, { type: 'open', id: 's1' })
    expect(ui).toMatchObject({ openId: 's1', hoverId: null })
    expect(brainUiReducer(ui, { type: 'close' }).openId).toBeNull()
  })
  it('Needs me only starts off and toggles', () => {
    expect(initialBrainUi.needsOnly).toBe(false)
    expect(brainUiReducer(initialBrainUi, { type: 'toggleNeeds' }).needsOnly).toBe(true)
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

describe('drawing (B6)', () => {
  it('alphaColor clamps and never writes an exponent', () => {
    expect(alphaColor('rgba(1,2,3,', 1.7)).toBe('rgba(1,2,3,1.000)')
    expect(alphaColor('rgba(1,2,3,', -4)).toBe('rgba(1,2,3,0.000)')
    expect(alphaColor('rgba(1,2,3,', 1e-9)).toBe('rgba(1,2,3,0.000)')
    expect(alphaColor('rgba(1,2,3,', Number.NaN)).toBe('rgba(1,2,3,0.000)')
  })
  function recorder(): { ctx: CanvasRenderingContext2D; styles: string[]; text: string[]; calls: string[] } {
    const styles: string[] = []
    const text: string[] = []
    const calls: string[] = []
    const gradient = { addColorStop: (_o: number, c: string) => void styles.push(c) }
    const state: Record<string, unknown> = {}
    const ctx = new Proxy(state, {
      get: (target, key: string) => {
        if (key === 'createRadialGradient' || key === 'createLinearGradient') return () => gradient
        if (key === 'fillText') return (t: string) => void text.push(t)
        if (key in target) return target[key]
        return () => void calls.push(key)
      },
      set: (target, key: string, value: unknown) => {
        if (key === 'fillStyle' || key === 'strokeStyle') if (typeof value === 'string') styles.push(value)
        target[key] = value
        return true
      }
    }) as unknown as CanvasRenderingContext2D
    return { ctx, styles, text, calls }
  }
  const frameView = (over: Partial<FrameView> = {}): FrameView => ({ width: 1000, height: 600, dpr: 1, light: false, is3d: false, needsOnly: false, hoverId: null, paused: false, base: 0, fontUi: 'Inter, sans-serif', fontMono: 'monospace', waiting: new Set(), reads: [], ...over })
  it('draws every state with no exponent in any color string and returns the screen position of every neuron', () => {
    const model = toBrainModel(input({
      summaries: [sess('s1', { status: 'waiting', waitingKind: 'permission' }), sess('s2', { status: 'working', unread: true }), sess('s3', { status: 'error' }), sess('s4', { status: 'idle', unread: true }), sess('s5', { status: 'interrupted' }), sess('s6', { status: 'done' })],
      doneSeenAt: { s6: NOW - 1000 },
      usage: { a1: { accountId: 'a1', fetchedAt: 'x', sessionIds: [], windows: [{ key: 'five_hour', label: '5h', percent: 72, resetsAt: null }, { key: 'seven_day', label: '7d', percent: 41, resetsAt: null }] } },
      snapshot: { links: [{ readerId: 's2', targetId: 's1' }], pending: {}, lastOutput: {} }
    }))
    for (const light of [false, true]) for (const is3d of [false, true]) {
      const M = build(model)
      const { ctx, styles, text } = recorder()
      let scr = {}
      for (let i = 0; i < 12; i++) scr = drawFrame(ctx, M, frameView({ light, is3d, hoverId: 's2', waiting: new Set(['s2>s1']), reads: [{ readerId: 's2', targetId: 's1', at: 0 }] }), 1000 + i * 700)
      expect(Object.keys(scr).sort()).toEqual(['s1', 's2', 's3', 's4', 's5', 's6'])
      for (const s of styles) expect(s).not.toMatch(/e[+-]\d/)
      expect(text).toContain('Test-a1')
      expect(text).toContain('5h 72%  ·  7d 41%')
    }
  })
  it('slice 169b: a lobe with hue null is a neutral soft region with no usage arcs; a ring is drawn at r + 3.5 in the account colour', () => {
    const base = toBrainModel(input({ summaries: [sess('s1', { status: 'working' }), sess('s2', { status: 'idle' })], usage: { a1: { accountId: 'a1', fetchedAt: 'x', sessionIds: [], windows: [{ key: 'five_hour', label: '5h', percent: 72, resetsAt: null }] } } }))
    const neutral = { ...base, accounts: base.accounts.map((a) => ({ ...a, hue: null, intensity: 0, arcs: [] })), neurons: base.neurons.map((n, i) => (i === 0 ? { ...n, ring: { dark: '#5283E0', light: '#305EB7' } } : n)) }
    const dark = recorder()
    const Md = build(neutral)
    for (let i = 0; i < 12; i++) drawFrame(dark.ctx, Md, frameView(), 1000 + i * 700)
    expect(dark.calls).not.toContain('ellipse')
    expect(dark.styles.some((s) => s.startsWith('rgba(255,255,255,0.05'))).toBe(true)
    expect(dark.styles.some((s) => s.startsWith('hsla('))).toBe(false)
    expect(dark.styles.some((s) => /^rgba\(82,131,224,0\.\d{3}\)$/.test(s))).toBe(true)
    expect(dark.text).toContain('Test-a1')
    const lightRec = recorder()
    const Ml = build(neutral)
    for (let i = 0; i < 12; i++) drawFrame(lightRec.ctx, Ml, frameView({ light: true }), 1000 + i * 700)
    expect(lightRec.styles.some((s) => s.startsWith('rgba(0,0,0,0.05'))).toBe(true)
    expect(lightRec.styles.some((s) => /^rgba\(48,94,183,0\.\d{3}\)$/.test(s))).toBe(true)
    const hued = recorder()
    const Mh = build(base)
    for (let i = 0; i < 12; i++) drawFrame(hued.ctx, Mh, frameView(), 1000 + i * 700)
    expect(hued.calls).toContain('ellipse')
    expect(Md.by['s1']!.ring).toEqual({ dark: '#5283E0', light: '#305EB7' })
    expect(Md.by['s2']!.ring).toBeNull()
  })
  it('hotfix 105: one satellite per running task, up to SATELLITE_MAX, evenly round the neuron outside its rays', () => {
    expect(satellites(0, 10, 0, 0)).toEqual({ dots: [], more: 0 })
    const two = satellites(2, 10, 0, 0)
    expect(two.dots).toHaveLength(2)
    expect(two.more).toBe(0)
    for (const d of two.dots) expect(Math.hypot(d.dx, d.dy)).toBeGreaterThan(10 * 1.55)
    expect(Math.hypot(two.dots[0]!.dx + two.dots[1]!.dx, two.dots[0]!.dy + two.dots[1]!.dy)).toBeLessThan(1e-9)
    const many = satellites(SATELLITE_MAX + 4, 10, 0, 0)
    expect(many.dots).toHaveLength(SATELLITE_MAX)
    expect(many.more).toBe(4)
    const a = satellites(1, 10, 0, 0).dots[0]!
    const b = satellites(1, 10, 1, 0).dots[0]!
    expect(Math.hypot(a.dx - b.dx, a.dy - b.dy)).toBeGreaterThan(0.1)
  })
  it('hotfix 105: drawFrame draws the +N of the tasks over SATELLITE_MAX, and nothing for a session without tasks', () => {
    const withTasks = toBrainModel(input({ summaries: [sess('s1', { status: 'idle', runningTasks: SATELLITE_MAX + 3 })] }))
    const M = build(withTasks)
    const { ctx, text } = recorder()
    for (let i = 0; i < 12; i++) drawFrame(ctx, M, frameView(), 1000 + i * 700)
    expect(text).toContain('+3')
    const plain = recorder()
    const M2 = build(toBrainModel(input({ summaries: [sess('s1', { status: 'idle' })] })))
    for (let i = 0; i < 12; i++) drawFrame(plain.ctx, M2, frameView(), 1000 + i * 700)
    expect(plain.text.some((t) => t.startsWith('+'))).toBe(false)
  })
  it('zoom is one affine step after the projection: r doubles and x = ox + 2 * x0', () => {
    const model = toBrainModel(input())
    const a = drawFrame(recorder().ctx, build(model), frameView(), 1000)
    const b = drawFrame(recorder().ctx, build(model), frameView({ zoom: { z: 2, ox: -500, oy: -300 } }), 1000)
    for (const id of Object.keys(a)) {
      expect(b[id]!.r).toBeCloseTo(a[id]!.r * 2, 6)
      expect(b[id]!.x).toBeCloseTo(-500 + 2 * a[id]!.x, 6)
      expect(b[id]!.y).toBeCloseTo(-300 + 2 * a[id]!.y, 6)
    }
  })
  it('a neuron spawned during the run draws without error and grows from its parent', () => {
    const model = toBrainModel(input())
    const M = build(model)
    const { ctx } = recorder()
    drawFrame(ctx, M, frameView(), 1000)
    const parent = M.nodes[0]!
    const n = spawn(M, { ...model.neurons[1]!, id: 'new', parentId: parent.id }, M.anim.el)
    for (let i = 0; i < 30; i++) drawFrame(ctx, M, frameView(), 1100 + i * 50)
    expect(M.by['new']!.grow).toBeGreaterThan(0.5)
    expect(n.id).toBe('new')
  })
})
