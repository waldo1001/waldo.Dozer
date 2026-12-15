import { describe, expect, it } from 'vitest'
import type { Account } from '../src/shared/contracts'
import type { BrainNeuron } from '../src/renderer/src/brain/model'
import { initialZoom } from '../src/renderer/src/brain/lenses/planets/zoom'
import { layoutSystems, orbitOf, placeNames, placePlanets, planetGroups, planetRadius, starOf, type PlanetSystem } from '../src/renderer/src/brain/lenses/planets/planets'
import { paintPlanets } from '../src/renderer/src/brain/lenses/planets/paint'
import { buildScene } from '../src/renderer/src/brain/lenses/planets/scene'
import { tagLines, wrapText } from '../src/renderer/src/brain/lenses/planets/tags'
import { PALETTES } from '../src/shared/themes'
import type { AgentState } from '../src/renderer/src/brain/lenses/agentState'

const neuron = (id: string, over: Partial<BrainNeuron> = {}): BrainNeuron => ({
  id,
  title: `Test-${id}`,
  runtime: 'claude',
  accountId: 'a1',
  accountLabel: 'Test-a1',
  look: 'working',
  needsMe: false,
  unread: false,
  tasks: 0,
  tokens: 10_000,
  r: 10,
  parentId: null,
  doneAt: null,
  kind: 'Last output',
  text: 'did a thing',
  requestId: null,
  whole: null,
  quietSince: null,
  stateWords: 'working',
  aria: `Test-${id}, Claude, working, Test-a1`,
  ...over
})
const waiting = (id: string, over: Partial<BrainNeuron> = {}): BrainNeuron => neuron(id, { look: 'waiting', needsMe: true, kind: 'Pending permission', requestId: `req-${id}`, ...over })
const group = (id: string): { id: string; label: string; accountId: string | null } => ({ id, label: `Test-${id}`, accountId: id })
const oneGroup = (neurons: BrainNeuron[], width = 1280, height = 700, ages = new Map<string, number>()): PlanetSystem[] =>
  layoutSystems({ neurons, groups: [group('a1')], groupOfId: new Map(neurons.map((n) => [n.id, 'a1'])), ages, width, height })
const view = (orbitT: number, over: Partial<Parameters<typeof placePlanets>[1]> = {}): Parameters<typeof placePlanets>[1] => ({ is3d: false, angle: 0, orbitT, zoom: initialZoom, width: 1280, height: 700, ...over })

describe('orbitOf (slice 178 B2)', () => {
  it('working is inner, quiet, idle and stopped are middle, done is outer, the three that wait for you are held', () => {
    const want: Record<AgentState, 'inner' | 'middle' | 'outer' | 'held'> = { working: 'inner', quiet: 'middle', idle: 'middle', stopped: 'middle', done: 'outer', waiting: 'held', error: 'held', limit: 'held' }
    for (const [state, orbit] of Object.entries(want)) expect(orbitOf(state as AgentState)).toBe(orbit)
  })
})

describe('layoutSystems (B1)', () => {
  const systems = (count: number, width = 1280, height = 700): PlanetSystem[] => {
    const neurons = Array.from({ length: count }, (_, i) => neuron(`s${i}`))
    return layoutSystems({ neurons, groups: neurons.map((n) => group(n.id)), groupOfId: new Map(neurons.map((n) => [n.id, n.id])), ages: new Map(), width, height })
  }
  it('1, 4, 5 and 7 systems give 1, 2, 3 and 4 columns', () => {
    // The first row is full: its systems are the columns.
    for (const [count, columns] of [[1, 1], [4, 2], [5, 3], [7, 4]] as const) {
      const list = systems(count)
      expect(list.filter((s) => s.cy === list[0]!.cy)).toHaveLength(columns)
    }
  })
  it('in 1280 x 700 no two systems overlap, for every count from 1 to 8', () => {
    for (let count = 1; count <= 8; count++) {
      const list = systems(count)
      expect(list).toHaveLength(count)
      for (const a of list) for (const b of list) {
        if (a === b) continue
        const apart = a.cx + a.rx <= b.cx - b.rx || b.cx + b.rx <= a.cx - a.rx || a.cy + a.ry <= b.cy - b.ry || b.cy + b.ry <= a.cy - a.ry
        expect(apart, `${a.id} and ${b.id} of ${count}`).toBe(true)
      }
    }
  })
  it('the outer orbit is min(268, 0.39 * cell) wide and 0.4 of that tall, at most 104', () => {
    const [one] = systems(1)
    expect(one!.rx).toBe(268)
    expect(one!.ry).toBe(104)
    const [small] = systems(7)
    expect(small!.rx).toBeCloseTo(0.39 * 320, 6)
    expect(small!.ry).toBeCloseTo(0.4 * small!.rx, 6)
  })
  it('a short last row is centred', () => {
    const list = systems(5)
    const last = list.slice(3)
    expect(last).toHaveLength(2)
    expect((last[0]!.cx + last[1]!.cx) / 2).toBeCloseTo(640, 6)
  })
  it('held sessions are in the system, the longest wait first; fullCards is false when 3 are held in a 400 px cell', () => {
    const list = [waiting('w1'), waiting('w2'), waiting('w3'), neuron('s1')]
    const ages = new Map([['w1', 60_000], ['w2', 900_000], ['w3', 300_000]])
    const [sys] = oneGroup(list, 400, 700, ages)
    expect(sys!.held.map((n) => n.id)).toEqual(['w2', 'w3', 'w1'])
    expect(sys!.members).toHaveLength(4)
    expect(sys!.cellW).toBe(400)
    expect(sys!.fullCards).toBe(false)
    expect(oneGroup([waiting('w1'), waiting('w2')], 1280, 700, ages)[0]!.fullCards).toBe(true)
  })
  it('a group without sessions is not a system', () => {
    const neurons = [neuron('s1')]
    const out = layoutSystems({ neurons, groups: [group('a1'), group('a2')], groupOfId: new Map([['s1', 'a1']]), ages: new Map(), width: 1280, height: 700 })
    expect(out.map((s) => s.id)).toEqual(['a1'])
  })
})

describe('planetRadius (B4)', () => {
  it('unknown tokens are the smallest (8), the biggest 22, small systems 0.8 of it', () => {
    expect(planetRadius(null, 100_000, false)).toBe(8)
    expect(planetRadius(100_000, 100_000, false)).toBe(22)
    expect(planetRadius(100_000, 100_000, true)).toBeCloseTo(17.6, 10)
    expect(planetRadius(25_000, 100_000, false)).toBeCloseTo(8 + 14 * 0.5, 10)
  })
})

describe('placePlanets (B2, B3)', () => {
  const mixed = (): BrainNeuron[] => [
    neuron('work', { look: 'working' }),
    neuron('quiet', { look: 'working', quietSince: 1 }),
    neuron('idle', { look: 'idle' }),
    neuron('done', { look: 'done', doneAt: 1 }),
    waiting('held')
  ]
  const at = (list: ReturnType<typeof placePlanets>, id: string): { x: number; y: number } => list.find((p) => p.id === id)!
  it('at orbitT 0 and 10 working planets moved; quiet, idle, done and held ones did not', () => {
    const systems = oneGroup(mixed())
    const a = placePlanets(systems, view(0))
    const b = placePlanets(systems, view(10))
    const moved = (id: string): number => Math.hypot(at(a, id).x - at(b, id).x, at(a, id).y - at(b, id).y)
    expect(moved('work')).toBeGreaterThan(20)
    for (const id of ['quiet', 'idle', 'done', 'held']) expect(moved(id), id).toBe(0)
    expect(a.find((p) => p.id === 'work')!.moves).toBe(true)
    for (const id of ['quiet', 'idle', 'done', 'held']) expect(a.find((p) => p.id === id)!.moves).toBe(false)
  })
  it('with orbitT fixed, the places of the others do not depend on it', () => {
    const systems = oneGroup(mixed())
    expect(placePlanets(systems, view(3)).find((p) => p.id === 'quiet')).toEqual(placePlanets(systems, view(300)).find((p) => p.id === 'quiet'))
  })
  it('two planets on the inner orbit keep the same angle between them at every orbitT', () => {
    const systems = oneGroup([neuron('w1'), neuron('w2')])
    const sys = systems[0]!
    const angle = (list: ReturnType<typeof placePlanets>, id: string): number => {
      const p = at(list, id)
      return Math.atan2((p.y - sys.cy) / sys.ry, (p.x - sys.cx) / sys.rx)
    }
    const between = (t: number): number => {
      const list = placePlanets(systems, view(t))
      let d = angle(list, 'w2') - angle(list, 'w1')
      while (d < 0) d += 2 * Math.PI
      return d % (2 * Math.PI)
    }
    const first = between(0)
    expect(first).toBeCloseTo(Math.PI, 6)
    for (const t of [1, 7.5, 33, 140, 1000]) expect(between(t)).toBeCloseTo(first, 6)
  })
  it('one lap of the inner orbit takes 140 seconds', () => {
    const systems = oneGroup([neuron('w1')])
    const a = placePlanets(systems, view(0))[0]!
    const b = placePlanets(systems, view(140))[0]!
    expect(b.x).toBeCloseTo(a.x, 6)
    expect(b.y).toBeCloseTo(a.y, 6)
  })
  it('held planets lie below the orbits, the longest wait first, left to right', () => {
    const list = [waiting('w1'), waiting('w2'), waiting('w3')]
    const systems = oneGroup(list, 1280, 700, new Map([['w1', 1], ['w2', 3], ['w3', 2]]))
    const sys = systems[0]!
    const placed = placePlanets(systems, view(0))
    const held = sys.held.map((n) => at(placed, n.id))
    expect(sys.held.map((n) => n.id)).toEqual(['w2', 'w3', 'w1'])
    for (const p of held) expect(p.y).toBeGreaterThan(sys.cy + sys.ry)
    expect(held[0]!.x).toBeLessThan(held[1]!.x)
    expect(held[1]!.x).toBeLessThan(held[2]!.x)
    expect(placed.every((p) => p.held)).toBe(true)
  })
  it('a nested session circles a parent that works; with a held parent it is on its own orbit', () => {
    const normal = oneGroup([neuron('p'), neuron('c', { parentId: 'p', look: 'idle' })])
    const child = placePlanets(normal, view(0)).find((p) => p.id === 'c')!
    expect(child.hostId).toBe('p')
    const heldParent = oneGroup([waiting('p'), neuron('c', { parentId: 'p', look: 'idle' })])
    const own = placePlanets(heldParent, view(0)).find((p) => p.id === 'c')!
    expect(own.hostId).toBeNull()
    expect(own.held).toBe(false)
  })
  it('a nested session of a working planet moves with it; of a quiet one it stands', () => {
    const run = (parent: BrainNeuron): boolean => {
      const systems = oneGroup([parent, neuron('c', { parentId: parent.id, look: 'idle' })])
      return placePlanets(systems, view(0)).find((p) => p.id === 'c')!.moves
    }
    expect(run(neuron('p'))).toBe(true)
    expect(run(neuron('p', { quietSince: 1 }))).toBe(false)
  })
  it('in 3D the held planets float on a stem and the zoom scales the picture', () => {
    const systems = oneGroup([waiting('w1'), neuron('s1')])
    const flat = placePlanets(systems, view(0))
    const three = placePlanets(systems, view(0, { is3d: true, angle: 0.42 }))
    expect(three.find((p) => p.id === 'w1')!.stem).not.toBeNull()
    expect(flat.find((p) => p.id === 'w1')!.stem).toBeNull()
    const zoomed = placePlanets(systems, view(0, { zoom: { z: 2, ox: -640, oy: -350 } }))
    const a = flat.find((p) => p.id === 's1')!
    const b = zoomed.find((p) => p.id === 's1')!
    expect(b.x).toBeCloseTo(-640 + 2 * a.x, 6)
  })
})

describe('placeNames (B6)', () => {
  const item = (id: string, x: number, y: number, over: Partial<Parameters<typeof placeNames>[0][number]> = {}) => ({ id, x, y, r: 12, width: 80, rank: 2, hovered: false, ...over })
  const box = (p: { x: number; y: number; align: 'center' | 'left' | 'right' }, width: number): [number, number, number, number] => {
    const l = p.align === 'center' ? p.x - width / 2 : p.align === 'left' ? p.x : p.x - width
    return [l, p.y - 12, l + width, p.y + 4]
  }
  it('two close planets get places that do not overlap', () => {
    const out = placeNames([item('a', 300, 300), item('b', 330, 300)], [], 1280, 700)
    expect([...out.keys()].sort()).toEqual(['a', 'b'])
    const a = box(out.get('a')!, 80)
    const b = box(out.get('b')!, 80)
    expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]).toBe(false)
  })
  it('with no room only the hovered one gets a name', () => {
    const out = placeNames([item('a', 20, 20), item('b', 40, 20, { hovered: true }), item('c', 30, 30)], [], 60, 40)
    expect([...out.keys()]).toEqual(['b'])
  })
  it('the order of placing is hovered, then rank; the first takes the first free place, below', () => {
    const out = placeNames([item('late', 300, 300, { rank: 4 }), item('early', 300, 300, { rank: 0 })], [], 1280, 700)
    expect(out.get('early')).toEqual({ x: 300, y: 329, align: 'center' })
    expect(out.get('late')).not.toEqual(out.get('early'))
  })
  it('a place that is taken by a card or a heading is not used', () => {
    const out = placeNames([item('a', 300, 300)], [[200, 310, 400, 340]], 1280, 700)
    expect(out.get('a')!.y).not.toBe(329)
  })
})

describe('planetGroups and starOf (B1, B5)', () => {
  const acc = (id: string, createdAt: string): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt, deletedAt: null })
  it('by account: in account order, an unknown account last; by space: one group per space, chats and other last', () => {
    const neurons = [neuron('s1', { accountId: 'a2' }), neuron('s2', { accountId: 'a1' }), neuron('s3', { accountId: 'gone' })]
    const accounts = [acc('a1', '2026-01-01T00:00:00.000Z'), acc('a2', '2026-01-02T00:00:00.000Z')]
    const byAccount = planetGroups({ grouping: 'account', neurons, accounts, summaries: [], spaces: [], chatFolder: '/chat' })
    expect(byAccount.groups.map((g) => g.id)).toEqual(['a1', 'a2', 'gone'])
    expect(byAccount.groups[2]!.accountId).toBeNull()
    expect(byAccount.groupOfId.get('s1')).toBe('a2')
    const summaries = [{ id: 's1', projectPath: '/r/a' }, { id: 's2', projectPath: '/chat' }, { id: 's3', projectPath: '/r/zzz' }] as never
    const spaces = [{ path: '/r/a', name: 'a', hidden: false }] as never
    const bySpace = planetGroups({ grouping: 'space', neurons, accounts, summaries, spaces, chatFolder: '/chat' })
    expect(bySpace.groups.map((g) => g.id)).toEqual(['space:/r/a', 'other', 'chats'])
    expect(bySpace.groups.every((g) => g.accountId === null)).toBe(true)
    expect(bySpace.groupOfId.get('s2')).toBe('chats')
  })
  it('the star text of an account: full at, used up, enough until, not enough data, usage unknown', () => {
    const card = (over: object) => ({ percent: 40, hitAt: null, resetsAt: Date.parse('2026-12-15T15:30:00'), warn: false, status: 'at this rate: ~50% at reset', projection: {}, ...over }) as never
    expect(starOf({ card: card({ percent: 80, hitAt: Date.parse('2026-12-15T14:10:00'), warn: true }), runtime: 'Claude', count: 2 })).toMatchObject({ pct: 80, hot: true, out: false, sub: 'Claude, full at 14:10' })
    expect(starOf({ card: card({ percent: 100 }), runtime: 'Codex', count: 2 })).toMatchObject({ pct: 100, out: true, sub: 'Codex, used up, back 15:30' })
    expect(starOf({ card: card({}), runtime: 'Claude', count: 2 })).toMatchObject({ pct: 40, hot: false, out: false, sub: 'Claude, enough until 15:30' })
    expect(starOf({ card: card({ projection: null, status: 'Not enough data yet' }), runtime: 'Claude', count: 2 })).toMatchObject({ sub: 'Claude, Not enough data yet' })
    expect(starOf({ card: undefined, runtime: 'Copilot', count: 2 })).toMatchObject({ pct: null, sub: 'Copilot, usage unknown' })
    expect(starOf({ card: undefined, runtime: null, count: 1 })).toMatchObject({ pct: null, sub: '1 session' })
    expect(starOf({ card: undefined, runtime: null, count: 3 }).sub).toBe('3 sessions')
  })
})

describe('tagLines (slice 105a B3, moved here)', () => {
  it('level 0 has no lines; 1 is the name; 2 adds meta and tokens; 3 adds kind and text', () => {
    const n = neuron('s1', { tokens: 18_400, stateWords: 'working' })
    expect(tagLines(n, 0, 'x')).toEqual([])
    expect(tagLines(n, 1, 'Test-s1, quiet 12 min')).toEqual(['Test-s1, quiet 12 min'])
    expect(tagLines(n, 2, 'Test-s1')[1]).toBe('Claude · Test-a1 · working · 18k tokens')
    expect(tagLines(n, 3, 'Test-s1').slice(-2)).toEqual(['Last output', 'did a thing'])
  })
})

describe('wrapText and long names at 400% zoom', () => {
  const m = (s: string): number => s.length * 7
  it('wraps at the width, cuts at the line limit with an ellipsis, and cuts a word that is wider than a line', () => {
    expect(wrapText('one two three four', 69, 4, m)).toEqual(['one two', 'three', 'four'])
    const long = wrapText('aaa bbb '.repeat(40), 120, 4, m)
    expect(long).toHaveLength(4)
    expect(long[3]!.endsWith('…')).toBe(true)
    for (const l of long) expect(m(l)).toBeLessThanOrEqual(120)
    expect(wrapText('x'.repeat(100), 70, 2, m).every((l) => m(l) <= 70)).toBe(true)
    expect(wrapText('', 70, 4, m)).toEqual([])
  })
  it('a planet with a long last output still gets its name at level 3 (a line that was wider than the picture left it without one)', () => {
    const lone = [neuron('w', { look: 'idle', text: 'word '.repeat(200) })]
    const scene = buildScene({
      systems: oneGroup(lone, 940, 600),
      neurons: lone,
      links: [],
      grouping: 'account',
      palette: PALETTES.dark,
      accountSlot: new Map([['a1', 0]]),
      stars: new Map([['a1', { pct: null, hot: false, out: false, sub: 'x', name: 'Test-a1', count: 1 }]]),
      view: { is3d: false, angle: 0, orbitT: 0, zoom: initialZoom, width: 940, height: 600 },
      level: 3,
      needsOnly: false,
      hoveredId: null,
      waiting: new Set(),
      reads: [],
      ages: new Map(),
      measure: (s) => s.length * 7,
      now: 0
    })
    const name = scene.names.get('w')!
    expect(name).toBeDefined()
    expect(name.lines.length).toBeLessThanOrEqual(1 + 2 + 1 + 4)
    for (const l of name.lines.slice(1)) expect(l.length * 7).toBeLessThanOrEqual(240)
  })
})

describe('paintPlanets (B4, B5)', () => {
  function recorder(): { ctx: CanvasRenderingContext2D; styles: string[]; text: string[]; calls: string[]; arcs: number[][] } {
    const arcs: number[][] = []
    const styles: string[] = []
    const text: string[] = []
    const calls: string[] = []
    const gradient = { addColorStop: (_o: number, c: string) => void styles.push(c) }
    const state: Record<string, unknown> = {}
    const ctx = new Proxy(state, {
      get: (target, key: string) => {
        if (key === 'createRadialGradient' || key === 'createLinearGradient') return () => gradient
        if (key === 'fillText' || key === 'strokeText') return (t: string) => void text.push(t)
        if (key === 'arc') return (x: number, y: number, r: number) => void arcs.push([x, y, r])
        if (key === 'measureText') return (t: string) => ({ width: t.length * 7 })
        if (key in target) return target[key]
        return () => void calls.push(key)
      },
      set: (target, key: string, value: unknown) => {
        if ((key === 'fillStyle' || key === 'strokeStyle') && typeof value === 'string') styles.push(value)
        target[key] = value
        return true
      }
    }) as unknown as CanvasRenderingContext2D
    return { ctx, styles, text, calls, arcs }
  }
  const all = [
    neuron('w', { look: 'working', tasks: 3, unread: true }),
    neuron('q', { look: 'working', quietSince: 1 }),
    neuron('i', { look: 'idle', runtime: 'codex', parentId: 'w' }),
    neuron('x', { look: 'interrupted', runtime: 'copilot' }),
    neuron('d', { look: 'done', doneAt: 1 }),
    waiting('p'),
    neuron('e', { look: 'error', needsMe: true, kind: 'Last output' }),
    neuron('l', { look: 'waiting', needsMe: true, kind: 'Out of usage' })
  ]
  it('draws every state, 2D and 3D, light and dark, with no exponent in any colour, and writes the star text and the names', () => {
    for (const palette of [PALETTES.dark, PALETTES.light]) for (const is3d of [false, true]) for (const grouping of ['account', 'space'] as const) {
      const systems = oneGroup(all, 1280, 700, new Map([['p', 5], ['e', 4], ['l', 3]]))
      const scene = buildScene({
        systems,
        neurons: all,
        links: [{ readerId: 'w', targetId: 'p' }],
        grouping,
        palette,
        accountSlot: new Map([['a1', 0]]),
        stars: new Map([['a1', { pct: 64, hot: true, out: false, sub: 'Claude, full at 14:10', name: 'Test-a1', count: 8, runtime: 'claude' as const }]]),
        view: { is3d, angle: 0.42, orbitT: 12, zoom: initialZoom, width: 1280, height: 700 },
        level: 0,
        needsOnly: false,
        hoveredId: 'w',
        waiting: new Set(['w>p']),
        reads: [{ readerId: 'w', targetId: 'p', at: 1000 }],
        ages: new Map([['p', 5 * 60_000]]),
        measure: (s) => s.length * 7,
        now: 12 * 60_000 + 1
      })
      const r = recorder()
      for (const moving of [true, false]) paintPlanets(r.ctx, scene, 1.2, moving)
      for (const s of r.styles) expect(s).not.toMatch(/e[+-]\d/)
      expect(r.text).toContain('64%')
      expect(r.text).toContain('Test-a1')
      expect(r.text.some((t) => t.includes('quiet 12 min'))).toBe(true)
      expect(scene.placed.map((p) => p.id).sort()).toEqual(all.map((n) => n.id).sort())
    }
  })
  it('a star without figures shows a question mark and no ring; by space it shows the number of sessions', () => {
    const systems = oneGroup([neuron('w')])
    const base = {
      systems,
      neurons: [neuron('w')],
      links: [],
      palette: PALETTES.dark,
      accountSlot: new Map([['a1', 0]]),
      stars: new Map([['a1', { pct: null, hot: false, out: false, sub: 'Claude, usage unknown', name: 'Test-a1', count: 1, runtime: 'claude' as const }]]),
      view: { is3d: false, angle: 0, orbitT: 0, zoom: initialZoom, width: 1280, height: 700 },
      level: 0 as const,
      needsOnly: false,
      hoveredId: null,
      waiting: new Set<string>(),
      reads: [],
      ages: new Map<string, number>(),
      measure: (s: string) => s.length * 7,
      now: 0
    }
    const byAccount = recorder()
    paintPlanets(byAccount.ctx, buildScene({ ...base, grouping: 'account' }), 0, false)
    expect(byAccount.text).toContain('?')
    const bySpace = recorder()
    paintPlanets(bySpace.ctx, buildScene({ ...base, grouping: 'space' }), 0, false)
    expect(bySpace.text).toContain('1')
    expect(bySpace.text).not.toContain('?')
  })
  it('the moons turn with orbitT: the same orbitT at another time leaves them where they were, another orbitT moves them', () => {
    const worker = [neuron('w', { look: 'working', tasks: 3 })]
    const moons = (orbitT: number, t: number): number[][] => {
      const scene = buildScene({
        systems: oneGroup(worker),
        neurons: worker,
        links: [],
        grouping: 'account',
        palette: PALETTES.dark,
        accountSlot: new Map([['a1', 0]]),
        stars: new Map([['a1', { pct: null, hot: false, out: false, sub: 'x', name: 'Test-a1', count: 1 }]]),
        view: { is3d: false, angle: 0, orbitT, zoom: initialZoom, width: 1280, height: 700 },
        level: 0,
        needsOnly: false,
        hoveredId: 'w',
        waiting: new Set(),
        reads: [],
        ages: new Map(),
        measure: (s) => s.length * 7,
        now: 0
      })
      const r = recorder()
      paintPlanets(r.ctx, scene, t, true)
      return r.arcs.filter((a) => a[2] === 3)
    }
    expect(moons(4, 10)).toHaveLength(3)
    expect(moons(4, 10)).toEqual(moons(4, 99.5))
    expect(moons(4, 10)).not.toEqual(moons(5, 10))
  })
})
