import type { Account, AccountId, SessionId, SessionSummary, Space } from '../../../../../shared/contracts'
import type { BrainNeuron } from '../../model'
import { agentState, type AgentState } from '../agentState'
import { accountIndex } from '../colors'
import { clock } from '../format'
import { foldGroup, groupOf, orderGroups } from '../groups'
import type { QuotaCard } from '../quota/quota'
import type { BrainZoom } from './zoom'

/** Slice 178 B1: what the systems are grouped by. */
export type Grouping = 'account' | 'space'

/** One star: an account or a space, with its planets. */
export interface PlanetSystem {
  id: string
  label: string
  accountId: AccountId | null
  cx: number
  cy: number
  rx: number
  ry: number
  /** The width of the cell of the system (all cells of a screen are as wide). */
  cellW: number
  members: BrainNeuron[]
  /** The members that wait for you, the longest wait first. */
  held: BrainNeuron[]
  /** Cards of 190 by 90 fit; otherwise lines of 150 by 28. */
  fullCards: boolean
}

/** B1: one system per group that has a session. `ages` is how long each held session waits, in ms. */
export function layoutSystems(input: {
  neurons: readonly BrainNeuron[]
  groups: readonly { id: string; label: string; accountId: AccountId | null }[]
  groupOfId: ReadonlyMap<SessionId, string>
  ages: ReadonlyMap<SessionId, number>
  width: number
  height: number
}): PlanetSystem[] {
  const { neurons, groups, groupOfId, ages, width, height } = input
  const used = groups.map((group) => ({ group, members: neurons.filter((n) => groupOfId.get(n.id) === group.id) })).filter((g) => g.members.length > 0)
  const count = used.length
  if (count === 0) return []
  const cols = count < 2 ? 1 : count <= 4 ? 2 : count <= 6 ? 3 : 4
  const rows = Math.ceil(count / cols)
  const rowH = height / rows
  const cell = width / cols
  return used.map(({ group, members }, i) => {
    const row = Math.floor(i / cols)
    const inRow = Math.min(cols, count - row * cols)
    const cx = (width - inRow * cell) / 2 + cell * (i - row * cols + 0.5)
    const held = members.filter((n) => orbitOf(agentState(n)) === 'held').sort((a, b) => (ages.get(b.id) ?? 0) - (ages.get(a.id) ?? 0))
    const cap = Math.max(1, Math.floor(cell / 272))
    const rx = Math.min(268, 0.39 * cell)
    const ry = Math.min(104, 0.4 * rx)
    const head = rx < 200 ? 62 : 40
    const block = head + ry * 2 + (held.length > 0 ? 112 : 24)
    const y0 = row * rowH + Math.max(0, (rowH - block) / 2)
    return { id: group.id, label: group.label, accountId: group.accountId, cx, cy: y0 + head + ry, rx, ry, cellW: cell, members, held, fullCards: held.length <= cap }
  })
}

/** The space between the top of a system and the middle of its star: the room above the orbits for the name. */
export const headRoom = (s: Pick<PlanetSystem, 'rx'>): number => (s.rx < 200 ? 62 : 40)

export type Orbit = 'inner' | 'middle' | 'outer'

/** B2: the place of a planet is its state. */
export function orbitOf(state: AgentState): Orbit | 'held' {
  switch (state) {
    case 'working':
      return 'inner'
    case 'quiet':
    case 'idle':
    case 'stopped':
      return 'middle'
    case 'done':
      return 'outer'
    default:
      return 'held'
  }
}

/** B4: `8 + 14 * sqrt(min(1, tokens / maxTokens))` px; unknown tokens are the smallest; 0.8 times in a small system. */
export function planetRadius(tokens: number | null, maxTokens: number, small: boolean): number {
  const t = typeof tokens === 'number' && Number.isFinite(tokens) && tokens > 0 ? tokens : 0
  const share = Math.sqrt(Math.min(1, t / Math.max(1, maxTokens)))
  return (8 + 14 * share) * (small ? 0.8 : 1)
}

export interface Placed {
  id: SessionId
  x: number
  y: number
  r: number
  depth: number
  held: boolean
  moves: boolean
  /** The planet this one circles; null when it is on an orbit of its own. */
  hostId: SessionId | null
  systemId: string
  orbit: Orbit | 'held' | 'nested'
  /** The place on its orbit (radians) and the ground radius of that orbit; 0 for held and nested ones. */
  angle: number
  ground: number
  /** The foot of the stem of a held planet in 3D; else null. */
  stem: { x: number; y: number } | null
}

export interface PlaceView {
  is3d: boolean
  /** 3D: the turn of the picture in radians (0.42 plus a drag plus the slow turn). */
  angle: number
  /** The seconds the working planets have been moving. */
  orbitT: number
  zoom: BrainZoom
  width: number
  height: number
}

/** B3: one lap in 140 s, a nested session round its parent in 60 s, a moon in 8 s. */
export const LAP_S = 140
export const NESTED_LAP_S = 60
export const MOON_LAP_S = 8
/** In 3D the picture turns once in 2 minutes. */
export const TURN_S = 120

const TAU = Math.PI * 2
const LANE: Record<Orbit, number> = { inner: 0.56, middle: 0.8, outer: 1 }
/** The 3D tilt. */
const TILT = 0.46

export interface Projected {
  x: number
  y: number
  s: number
  d: number
}
/** The ground point (x across, q depth, up) of a system to the screen. */
export type Projector = (g: PlanetSystem, x: number, q: number, up?: number) => Projected

/** B3, B7: the projection of the ground of a system to the screen: flat in 2D, turned and in perspective in 3D, then one zoom step. */
export function makeProjector(systems: readonly PlanetSystem[], view: PlaceView): Projector {
  const { width: W, height: H, zoom: zm } = view
  const rowsMid = systems.length === 0 ? 0 : systems.reduce((n, g) => n + g.cy, 0) / systems.length
  const cs = Math.cos(view.angle)
  const sn = Math.sin(view.angle)
  return (g, x, q, up = 0) => {
    if (!view.is3d) return { x: zm.ox + zm.z * (g.cx + x), y: zm.oy + zm.z * (g.cy + (q * g.ry) / g.rx - up), s: zm.z, d: g.cy + q }
    const X0 = (g.cx - W / 2) * 0.8 + x * 0.74
    const Q0 = (g.cy - rowsMid) * 1.7 + q * 0.74
    const X = X0 * cs - Q0 * sn
    const Q = X0 * sn + Q0 * cs
    const s = 3600 / (3600 - Q)
    return { x: zm.ox + zm.z * (W / 2 + X * s), y: zm.oy + zm.z * (H / 2 - 16 + (Q * TILT - up) * s), s: s * zm.z, d: Q }
  }
}

/** The drawn radius of a planet of ground radius `r` at projected scale `s`. */
const drawn = (r: number, s: number, is3d: boolean): number => r * (is3d ? Math.max(0.6, s) : Math.sqrt(s))

/**
 * B2, B3, B4: where every session is. Inner, middle and outer orbit planets are spread evenly in model order; only inner ones and the
 * sessions nested in them move. A nested session circles its parent when both are in the system and neither is held; the held sessions
 * stand in a row below the orbits, the longest wait first.
 */
export function placePlanets(systems: readonly PlanetSystem[], view: PlaceView): Placed[] {
  const project = makeProjector(systems, view)
  const maxTokens = Math.max(1, ...systems.flatMap((g) => g.members.map((n) => (typeof n.tokens === 'number' && Number.isFinite(n.tokens) ? n.tokens : 0))))
  const out: Placed[] = []
  systems.forEach((g, gi) => {
    const small = g.rx < 200
    const r0 = (n: BrainNeuron): number => planetRadius(n.tokens, maxTokens, small)
    const byId = new Map(g.members.map((n) => [n.id, n]))
    const isHeld = (n: BrainNeuron): boolean => orbitOf(agentState(n)) === 'held'
    // The planet a nested session circles: its nearest ancestor in the system that is not held and has no host of its own.
    const hostOf = (n: BrainNeuron): BrainNeuron | null => {
      if (isHeld(n)) return null
      const seen = new Set<string>([n.id])
      let parent = n.parentId === null ? undefined : byId.get(n.parentId)
      let top: BrainNeuron | null = null
      while (parent && !seen.has(parent.id) && !isHeld(parent)) {
        seen.add(parent.id)
        top = parent
        parent = parent.parentId === null ? undefined : byId.get(parent.parentId)
      }
      // A loop of parents (never in real data) leaves every one of them on an orbit of its own.
      return parent && seen.has(parent.id) ? null : top
    }
    const lanes: Record<Orbit, BrainNeuron[]> = { inner: [], middle: [], outer: [] }
    const nested = new Map<string, BrainNeuron[]>()
    for (const n of g.members) {
      const state = orbitOf(agentState(n))
      if (state === 'held') continue
      const host = hostOf(n)
      if (host) nested.set(host.id, [...(nested.get(host.id) ?? []), n])
      else lanes[state].push(n)
    }
    const put = (n: BrainNeuron, p: Projected, r: number, extra: Pick<Placed, 'held' | 'moves' | 'hostId' | 'orbit' | 'angle' | 'ground' | 'stem'>): Placed => {
      const placed: Placed = { id: n.id, x: p.x, y: p.y, r: drawn(r, p.s, view.is3d), depth: p.d, systemId: g.id, ...extra }
      out.push(placed)
      return placed
    }
    for (const orbit of ['inner', 'middle', 'outer'] as const) {
      const list = lanes[orbit]
      const base = orbit === 'inner' ? 0.35 + gi * 0.9 : orbit === 'middle' ? 3.5 + gi * 0.5 : 5.5 - gi * 0.4
      list.forEach((n, i) => {
        const moves = orbit === 'inner'
        const angle = base + (i * TAU) / Math.max(list.length, 1) + (moves ? (view.orbitT * TAU) / LAP_S : 0)
        const ground = g.rx * LANE[orbit]
        const p = project(g, Math.cos(angle) * ground, Math.sin(angle) * ground)
        const host = put(n, p, r0(n), { held: false, moves, hostId: null, orbit, angle, ground, stem: null })
        ;(nested.get(n.id) ?? []).forEach((child, j) => {
          const b = 2.2 + j * 2 + (moves ? (view.orbitT * TAU) / NESTED_LAP_S : 0)
          const q = (r0(n) + r0(child) + 24) * Math.sqrt(p.s)
          const cp: Projected = { x: p.x + Math.cos(b) * q, y: p.y + Math.sin(b) * q * 0.62, s: p.s, d: p.d + Math.sin(b) * 5 }
          put(child, cp, r0(child), { held: false, moves, hostId: host.id, orbit: 'nested', angle: b, ground: q, stem: null })
        })
      })
    }
    g.held.forEach((n, j) => {
      const full = g.fullCards
      const w = full ? 268 : 190
      const per = full ? g.held.length : Math.max(1, Math.min(2, Math.floor(g.cellW / 196)))
      const row = Math.floor(j / per)
      const inRow = Math.min(per, g.held.length - row * per)
      const x = ((j % per) - (inRow - 1) / 2) * w - w / 2 + 26
      const below = g.ry + (full ? 62 : 32 + row * 34)
      const r = full ? Math.max(17, r0(n)) : 11
      if (!view.is3d) {
        const p = project(g, x, (below * g.rx) / g.ry)
        put(n, p, r, { held: true, moves: false, hostId: null, orbit: 'held', angle: 0, ground: 0, stem: null })
        return
      }
      const cs = Math.cos(view.angle)
      const sn = Math.sin(view.angle)
      const v = (x - 10) / 0.74
      const f = g.rx * 1.12 + (full ? 90 : 40 + row * 100)
      const foot = project(g, v * cs + f * sn, f * cs - v * sn)
      const up: Projected = { ...foot, y: foot.y - 30 * foot.s }
      put(n, up, r, { held: true, moves: false, hostId: null, orbit: 'held', angle: 0, ground: 0, stem: { x: foot.x, y: foot.y } })
    })
  })
  return out
}

export interface NameItem {
  id: SessionId
  x: number
  y: number
  /** The radius of the planet with what is round it (a ring, moons): the name keeps this far away. */
  r: number
  /** The width of the text. */
  width: number
  /** Lines of text, 1 when absent. */
  lines?: number
  /** Order of placing: held 0, quiet 1, working 2, done 3, idle and stopped 4. */
  rank: number
  hovered: boolean
}
export type NameBox = [number, number, number, number]

/**
 * B6: the place of every name: below, above, right or left of its planet, the first that is inside the picture and covers nothing
 * (`taken` and the names placed before it). Hovered first, then by `rank` (ties keep the order given). None free: the hovered one is
 * placed below anyway, the others get no name.
 */
export function placeNames(items: readonly NameItem[], taken: readonly NameBox[], width: number, height: number): Map<SessionId, { x: number; y: number; align: 'center' | 'left' | 'right' }> {
  const used: NameBox[] = [...taken]
  const hits = (b: NameBox): boolean => used.some((q) => b[0] < q[2] && q[0] < b[2] && b[1] < q[3] && q[1] < b[3])
  const out = new Map<SessionId, { x: number; y: number; align: 'center' | 'left' | 'right' }>()
  const order = items.map((item, i) => ({ item, i })).sort((a, b) => Number(b.item.hovered) - Number(a.item.hovered) || a.item.rank - b.item.rank || a.i - b.i)
  for (const { item } of order) {
    const w = item.width / 2 + 3
    const off = item.r + 17
    const spots: { x: number; y: number; align: 'center' | 'left' | 'right' }[] = [
      { x: item.x, y: item.y + off, align: 'center' },
      { x: item.x, y: item.y - off + 9, align: 'center' },
      { x: item.x + off + 1, y: item.y + 4, align: 'left' },
      { x: item.x - off - 1, y: item.y + 4, align: 'right' }
    ]
    const extra = ((item.lines ?? 1) - 1) * 14
    const box = (s: (typeof spots)[number]): NameBox => {
      const l = s.align === 'center' ? s.x - w : s.align === 'left' ? s.x : s.x - 2 * w
      return [l, s.y - 12, l + 2 * w, s.y + 4 + extra]
    }
    let at = spots.findIndex((s) => {
      const b = box(s)
      return b[0] > 4 && b[2] < width - 4 && b[1] > 2 && b[3] < height - 2 && !hits(b)
    })
    if (at < 0) {
      if (!item.hovered) continue
      at = 0
    }
    used.push(box(spots[at]!))
    out.set(item.id, spots[at]!)
  }
  return out
}

/** The rank of a state in the order of placing the names. */
export function nameRank(state: AgentState): number {
  switch (state) {
    case 'waiting':
    case 'error':
    case 'limit':
      return 0
    case 'quiet':
      return 1
    case 'working':
      return 2
    case 'done':
      return 3
    default:
      return 4
  }
}

/** B4: the name of a planet: `, quiet <n> min` when quiet, `, stopped` when stopped, `, <n> min` while it waits. */
export function nameOf(n: BrainNeuron, state: AgentState, quietMin: number, waitMin: number): string {
  if (state === 'quiet') return `${n.title}, quiet ${quietMin} min`
  if (state === 'stopped') return `${n.title}, stopped`
  if (orbitOf(state) === 'held') return `${n.title}, ${waitMin} min`
  return n.title
}

export interface PlanetGroup {
  id: string
  label: string
  accountId: AccountId | null
}

/**
 * B1: the groups of the sessions. By account: the live accounts in `accountIndex` order, a session of an account that is not (or no longer)
 * one last under its own name. By space: `orderGroups` (the spaces in the sidebar order, then Other spaces and Chats).
 */
export function planetGroups(input: {
  grouping: Grouping
  neurons: readonly BrainNeuron[]
  accounts: readonly Account[]
  summaries: readonly Pick<SessionSummary, 'id' | 'projectPath'>[]
  spaces: readonly Space[]
  chatFolder: string
}): { groups: PlanetGroup[]; groupOfId: Map<SessionId, string> } {
  const { grouping, neurons, accounts, summaries, spaces, chatFolder } = input
  const groupOfId = new Map<SessionId, string>()
  if (grouping === 'account') {
    const index = accountIndex(accounts)
    const known = [...index.keys()].filter((id) => neurons.some((n) => n.accountId === id))
    const labels = new Map(neurons.map((n) => [n.accountId, n.accountLabel]))
    const groups: PlanetGroup[] = known.map((id) => ({ id, label: labels.get(id) ?? id, accountId: id }))
    const strangers = [...new Set(neurons.filter((n) => !index.has(n.accountId)).map((n) => n.accountId))]
    for (const id of strangers) groups.push({ id, label: labels.get(id) ?? 'Unknown account', accountId: null })
    for (const n of neurons) groupOfId.set(n.id, n.accountId)
    return { groups, groupOfId }
  }
  const pathOf = new Map(summaries.map((s) => [s.id, s.projectPath]))
  const raw = new Map(neurons.map((n) => [n.id, groupOf({ projectPath: pathOf.get(n.id) ?? '' }, spaces, chatFolder)]))
  const ordered = orderGroups(new Set(raw.values()), spaces)
  const kept = new Set(ordered.map((g) => g.id))
  for (const n of neurons) groupOfId.set(n.id, foldGroup(raw.get(n.id)!, kept))
  return { groups: ordered.map((g) => ({ id: g.id, label: g.label, accountId: null })), groupOfId }
}

export interface Star {
  /** The used percent 0-100, or null without figures. */
  pct: number | null
  /** The limit is reached before the reset: rays. */
  hot: boolean
  /** Used up: a dashed ring. */
  out: boolean
  /** The second line under the name. */
  sub: string
}

/**
 * B5: the star of a system. By account (`card` and `runtime` given): `<runtime>, full at HH:MM`, `used up, back HH:MM`, `enough until HH:MM`,
 * `Not enough data yet`, or `usage unknown` without figures. By space (`runtime` null): the number of sessions.
 */
export function starOf(input: { card: Pick<QuotaCard, 'percent' | 'hitAt' | 'resetsAt' | 'projection'> | undefined; runtime: string | null; count: number }): Star {
  const { card, runtime, count } = input
  if (runtime === null) return { pct: null, hot: false, out: false, sub: count === 1 ? '1 session' : `${count} sessions` }
  if (!card) return { pct: null, hot: false, out: false, sub: `${runtime}, usage unknown` }
  const pct = Math.max(0, Math.min(100, Math.round(card.percent)))
  const out = card.percent >= 100
  const hot = !out && card.hitAt !== null && (card.resetsAt === null || card.hitAt < card.resetsAt)
  let sub: string
  if (out) sub = card.resetsAt !== null ? `${runtime}, used up, back ${clock(card.resetsAt)}` : `${runtime}, used up`
  else if (hot) sub = `${runtime}, full at ${clock(card.hitAt!)}`
  else if (card.projection !== null && card.resetsAt !== null) sub = `${runtime}, enough until ${clock(card.resetsAt)}`
  else sub = `${runtime}, Not enough data yet`
  return { pct, hot, out, sub }
}
