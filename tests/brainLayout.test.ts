import { describe, expect, it } from 'vitest'
import { build, lobes, relax, spawn, syncLayout, type LayoutModel } from '../src/renderer/src/brain/layout'
import { radiusFor, type BrainAccount, type BrainModelInput, type BrainNeuron, type Look, type Runtime } from '../src/renderer/src/brain/model'

// The prototype's 6-agent data (docs/slices/97-agent-brain/Main.dc.html, data(false)).
const PROTO: Array<[string, string, Runtime, string, Look, number, string | null]> = [
  ['loop', 'dev-loop', 'claude', 'A', 'working', 310, null],
  ['97a', 'coder 97a', 'claude', 'A', 'working', 188, 'loop'],
  ['97b', 'coder 97b', 'claude', 'A', 'waiting', 142, 'loop'],
  ['rev', 'reviewer', 'claude', 'A', 'working', 96, 'loop'],
  ['retro', 'retro session', 'claude', 'B', 'idle', 64, null],
  ['cdx', 'Codex review', 'codex', 'B', 'working', 120, null]
]
const account = (id: string, hue: number): BrainAccount => ({ id, label: `Test-${id}`, line1: `Test-${id}`, line2: 'usage unknown', hue, intensity: 0, arcs: [] })
const neuron = (id: string, title: string, runtime: Runtime, accountId: string, look: Look, tokens: number, parentId: string | null, max: number, big = false): BrainNeuron => ({
  id, title, runtime, accountId, look, needsMe: look === 'waiting', unread: false, tasks: 0, tokens, parentId, doneAt: null, kind: 'Last output', text: 'x', requestId: null, whole: null, quietSince: null, stateWords: look, accountLabel: `Test-${accountId}`, aria: title, r: radiusFor(tokens, max, big)
})
const proto = (): BrainModelInput => ({
  big: false,
  maxTokens: 310,
  needsCount: 1,
  accounts: [account('A', 222), account('B', 332)],
  neurons: PROTO.map((p) => neuron(p[0], p[1], p[2], p[3], p[4], p[5], p[6], 310)),
  links: [{ readerId: 'rev', targetId: '97b', cross: false }, { readerId: 'cdx', targetId: '97a', cross: true }]
})
const snapshot = (M: LayoutModel): Record<string, [number, number]> => Object.fromEntries(M.nodes.map((n) => [n.id, [n.tx, n.ty]]))

describe('layout (slice 97b B6.8)', () => {
  it('after build and relax(500) no two neurons of one account are closer than r1 + r2 + padIn - 1; all stay in the box', () => {
    const M = build(proto())
    relax(M, 500)
    const padIn = M.big ? 22 : 40
    for (const a of M.nodes) {
      expect(a.tx).toBeGreaterThanOrEqual(50)
      expect(a.tx).toBeLessThanOrEqual(950)
      expect(a.ty).toBeGreaterThanOrEqual(95)
      expect(a.ty).toBeLessThanOrEqual(540)
      for (const b of M.nodes) {
        if (a.id >= b.id || a.acc !== b.acc) continue
        expect(Math.hypot(a.tx - b.tx, a.ty - b.ty)).toBeGreaterThanOrEqual(a.r + b.r + padIn - 1)
      }
    }
  })
  it('build settles at once: the drawn position equals the target and the lobes are placed', () => {
    const M = build(proto())
    for (const n of M.nodes) expect([n.x, n.y]).toEqual([n.tx, n.ty])
    expect(M.accs).toHaveLength(2)
    for (const a of M.accs) {
      expect(a.R).toBeGreaterThan(0)
      expect([a.cx, a.cy]).toEqual([a.cxT, a.cyT])
    }
  })
  it('the lobe centres are the prototype lists for 2 accounts', () => {
    const M = build({ ...proto(), neurons: [], links: [] })
    expect(M.accs.map((a) => [a.hx, a.hy])).toEqual([[300, 305], [715, 305]])
  })
  it('more than 4 accounts sit on a circle of radius 220 around (500, 300)', () => {
    const accounts = Array.from({ length: 6 }, (_, i) => account(`X${i}`, 0))
    const M = build({ ...proto(), accounts, neurons: [], links: [] })
    for (const a of M.accs) expect(Math.hypot(a.hx - 500, a.hy - 300)).toBeCloseTo(220, 5)
  })
  it('a neuron added to a settled brain and relax(140) moves no existing neuron more than 40 design units', () => {
    const M = build(proto())
    const before = snapshot(M)
    spawn(M, neuron('new', 'coder 97c', 'claude', 'A', 'working', 60, 'loop', 310), 0)
    for (const n of M.nodes) {
      if (n.id === 'new') continue
      const [x, y] = before[n.id]!
      expect(Math.hypot(n.tx - x, n.ty - y)).toBeLessThanOrEqual(40)
    }
    expect(M.nodes).toHaveLength(7)
  })
  it('a new neuron starts at its parent and grows from there', () => {
    const M = build(proto())
    const parent = M.by['loop']!
    const n = spawn(M, neuron('new', 'coder', 'claude', 'A', 'working', 60, 'loop', 310), 12)
    expect([n.x, n.y]).toEqual([parent.x, parent.y])
    expect(n.grow).toBe(0)
    expect(n.born).toBe(12)
  })
  it('lobes(M, false) moves only the targets', () => {
    const M = build(proto())
    const cx = M.accs[0]!.cx
    M.by['loop']!.tx += 100
    lobes(M, false)
    expect(M.accs[0]!.cx).toBe(cx)
    expect(M.accs[0]!.cxT).not.toBe(cx)
  })
})

describe('syncLayout (B6.5)', () => {
  it('adds new neurons, marks removed ones to shrink for 400 ms, then drops them', () => {
    const M = build(proto())
    const next = proto()
    next.neurons = next.neurons.filter((n) => n.id !== 'retro').concat(neuron('n1', 'new', 'claude', 'B', 'working', 50, null, 310))
    syncLayout(M, next, 10)
    expect(M.by['n1']).toBeDefined()
    expect(M.by['retro']!.removedAt).toBe(10)
    syncLayout(M, next, 10.3)
    expect(M.by['retro']).toBeDefined()
    syncLayout(M, next, 10.41)
    expect(M.by['retro']).toBeUndefined()
    expect(M.nodes.map((n) => n.id)).not.toContain('retro')
  })
  it('updates what drawing needs on an existing neuron without moving it', () => {
    const M = build(proto())
    const before = snapshot(M)['97b']!
    const next = proto()
    next.neurons = next.neurons.map((n) => (n.id === '97b' ? { ...n, look: 'working' as const, needsMe: false, unread: true } : n))
    syncLayout(M, next, 5)
    const n = M.by['97b']!
    expect([n.look, n.needsMe, n.unread]).toEqual(['working', false, true])
    expect([n.tx, n.ty]).toEqual(before)
  })
  it('a lobe whose neurons are all gone leaves, and a new account gets a lobe', () => {
    const M = build(proto())
    const next = proto()
    next.neurons = next.neurons.filter((n) => n.accountId !== 'B').concat(neuron('c1', 'c', 'codex', 'C', 'working', 5, null, 310))
    next.accounts = [account('A', 222), account('C', 84)]
    syncLayout(M, next, 3)
    syncLayout(M, next, 4)
    expect(M.accs.map((a) => a.id)).toEqual(['A', 'C'])
  })
})
