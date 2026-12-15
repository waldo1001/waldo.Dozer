import type { AccountId, SessionId } from '../../../../../shared/contracts'
import type { Palette } from '../../../../../shared/themes'
import { sparkKey, type BrainNeuron } from '../../model'
import { agentState, type AgentState } from '../agentState'
import { headRoom, makeProjector, nameOf, nameRank, placeNames, placePlanets, type Grouping, type NameBox, type NameItem, type Placed, type PlaceView, type PlanetSystem, type Projector, type Star } from './planets'
import { TAG_MAX_LINES, TAG_MAX_W, tagLines, wrapText, type DetailLevel } from './tags'

/** The star of a system with its name and the number of its sessions. */
export interface StarView extends Star {
  name: string
  count: number
}

export interface SceneInput {
  systems: readonly PlanetSystem[]
  neurons: readonly BrainNeuron[]
  links: readonly { readerId: SessionId; targetId: SessionId }[]
  grouping: Grouping
  palette: Palette
  /** The colour slot (0-7) of each account. */
  accountSlot: ReadonlyMap<AccountId, number>
  /** By system id. */
  stars: ReadonlyMap<string, StarView>
  view: PlaceView
  level: DetailLevel
  needsOnly: boolean
  hoveredId: SessionId | null
  waiting: ReadonlySet<string>
  /** One spark each, `at` in ms on the clock of `performance.now()`. */
  reads: readonly { readerId: SessionId; targetId: SessionId; at: number }[]
  /** How long each held session waits, in ms. */
  ages: ReadonlyMap<SessionId, number>
  /** The width of a text in the font of the names. */
  measure(text: string): number
  now: number
}

export interface SceneStar {
  systemId: string
  x: number
  y: number
  /** The radius of the disc. */
  r: number
  scale: number
  view: StarView
  /** Dimmed (Needs me only and nothing of this system waits). */
  alpha: number
}

export interface SceneHead {
  systemId: string
  x: number
  y: number
  align: 'left' | 'center'
  name: string
  sub: string
}

export interface SceneCard {
  x: number
  y: number
  w: number
  h: number
  full: boolean
  hidden: boolean
}

export interface SceneName {
  x: number
  y: number
  align: 'center' | 'left' | 'right'
  lines: string[]
}

export interface SceneLink {
  a: Placed
  b: Placed
  /** `sparkKey` of a read; empty for a parent link. */
  key: string
  kind: 'read' | 'parent'
}

export interface PlanetScene {
  width: number
  height: number
  is3d: boolean
  grouping: Grouping
  needsOnly: boolean
  hoveredId: SessionId | null
  level: DetailLevel
  palette: Palette
  systems: readonly PlanetSystem[]
  project: Projector
  placed: Placed[]
  byId: Map<SessionId, Placed>
  neurons: Map<SessionId, BrainNeuron>
  states: Map<SessionId, AgentState>
  stars: SceneStar[]
  heads: SceneHead[]
  cards: Map<SessionId, SceneCard>
  names: Map<SessionId, SceneName>
  links: SceneLink[]
  waiting: ReadonlySet<string>
  reads: readonly { readerId: SessionId; targetId: SessionId; at: number }[]
  accountSlot: ReadonlyMap<AccountId, number>
  /** The seconds the planets have been moving; the moons turn with it, so they stand still when the rest does. */
  orbitT: number
  now: number
}

/** The colour of the account of a session (a mark, never text). */
export function accountOf(scene: Pick<PlanetScene, 'palette' | 'accountSlot'>, n: Pick<BrainNeuron, 'accountId'>): string {
  return scene.palette.agents.accounts[scene.accountSlot.get(n.accountId) ?? 0]!
}

const overlaps = (b: NameBox, q: NameBox): boolean => b[0] < q[2] && q[0] < b[2] && b[1] < q[3] && q[1] < b[3]

/**
 * Slice 178 B1-B7: everything one picture needs, worked out once per frame: where the planets, stars, cards and names are, and which
 * links join them. Pure; `paintPlanets` draws it and the lens moves its buttons and cards to it.
 */
export function buildScene(input: SceneInput): PlanetScene {
  const { systems, view, hoveredId, level } = input
  const project = makeProjector(systems, view)
  const placed = placePlanets(systems, view)
  const byId = new Map(placed.map((p) => [p.id, p]))
  const neurons = new Map(input.neurons.map((n) => [n.id, n]))
  const states = new Map(input.neurons.map((n) => [n.id, agentState(n)]))
  const sysOf = new Map(systems.map((g) => [g.id, g]))

  const stars: SceneStar[] = []
  const heads: SceneHead[] = []
  const taken: NameBox[] = []
  for (const g of systems) {
    const star = input.stars.get(g.id)
    if (!star) continue
    const o = project(g, 0, 0)
    const hasHeld = g.held.length > 0
    stars.push({ systemId: g.id, x: o.x, y: o.y, r: (g.rx < 200 ? 22 : 29) * Math.sqrt(o.s), scale: o.s, view: star, alpha: input.needsOnly && !hasHeld ? 0.35 : 1 })
    taken.push([o.x - 34, o.y - 34, o.x + 34, o.y + 34])
    if (view.is3d) {
      const x = o.x
      const y = o.y - g.rx * 0.74 * 0.46 * o.s - 12
      const w = Math.max(40, star.sub.length * 3.6)
      heads.push({ systemId: g.id, x, y, align: 'center', name: star.name, sub: star.sub })
      taken.push([x - w, y - 34, x + w, y + 5])
    } else {
      const top = g.cy - g.ry - headRoom(g) + 22
      const x = view.zoom.ox + view.zoom.z * (g.cx - g.cellW / 2 + 24)
      const y = view.zoom.oy + view.zoom.z * top
      heads.push({ systemId: g.id, x, y, align: 'left', name: star.name, sub: star.sub })
      taken.push([x - 4, y - 20, x + Math.max(70, (star.sub.length + 8) * 7), y + 24])
    }
  }

  // The cards of the held sessions come before the names; in 3D a card that covers something hides.
  const cards = new Map<SessionId, SceneCard>()
  for (const g of systems) {
    for (const n of g.held) {
      const p = byId.get(n.id)
      if (!p) continue
      const full = g.fullCards
      const w = full ? 190 : 150
      const h = full ? 90 : 28
      const x = p.x + p.r + (full ? 14 : 12)
      const y = p.y - h / 2
      const box: NameBox = [x, y, x + w, y + h]
      const hidden = view.is3d && taken.some((q) => overlaps(box, q))
      cards.set(n.id, { x, y, w, h, full, hidden })
      if (!hidden) taken.push(box)
    }
  }
  for (const p of placed) taken.push([p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r])

  // The names: every session without a card, the big ones first among equals.
  const byTokens = [...input.neurons].sort((a, b) => (b.tokens ?? 0) - (a.tokens ?? 0))
  const items: NameItem[] = []
  const lines = new Map<SessionId, string[]>()
  for (const n of byTokens) {
    const p = byId.get(n.id)
    if (!p || (cards.has(n.id) && !cards.get(n.id)!.hidden)) continue
    const state = states.get(n.id)!
    const quietMin = n.quietSince === null ? 0 : Math.max(0, Math.floor((input.now - n.quietSince) / 60_000))
    const waitMin = Math.max(0, Math.floor((input.ages.get(n.id) ?? 0) / 60_000))
    const raw = tagLines(n, Math.max(1, level) as DetailLevel, nameOf(n, state, quietMin, waitMin))
    // The title stays on one line; the meta, the kind and the text wrap at 240 px (at most 4 lines for the text), so a name always fits somewhere.
    const text = [raw[0]!, ...(raw[1] === undefined ? [] : wrapText(raw[1], TAG_MAX_W, 2, input.measure)), ...(raw[2] === undefined ? [] : [raw[2]!]), ...(raw[3] === undefined ? [] : wrapText(raw[3], TAG_MAX_W, TAG_MAX_LINES, input.measure))]
    lines.set(n.id, text)
    const extra = state === 'working' && n.tasks > 0 ? 8 : state === 'quiet' ? 4 : 0
    items.push({ id: n.id, x: p.x, y: p.y, r: p.r + extra, width: Math.max(...text.map((l) => input.measure(l))), lines: text.length, rank: nameRank(state), hovered: hoveredId === n.id })
  }
  const spots = placeNames(items, taken, view.width, view.height)
  const names = new Map<SessionId, SceneName>()
  for (const [id, spot] of spots) names.set(id, { ...spot, lines: lines.get(id)! })

  // Links: who reads whom, and a session with its parent when it does not circle it.
  const links: SceneLink[] = []
  for (const l of input.links) {
    const a = byId.get(l.readerId)
    const b = byId.get(l.targetId)
    if (a && b) links.push({ a, b, key: sparkKey(l.readerId, l.targetId), kind: 'read' })
  }
  for (const n of input.neurons) {
    const a = byId.get(n.id)
    const b = n.parentId === null ? undefined : byId.get(n.parentId)
    if (a && b && a.hostId === null && sysOf.has(a.systemId)) links.push({ a, b, key: '', kind: 'parent' })
  }

  return {
    width: view.width,
    height: view.height,
    is3d: view.is3d,
    grouping: input.grouping,
    needsOnly: input.needsOnly,
    hoveredId,
    level,
    palette: input.palette,
    systems,
    project,
    placed,
    byId,
    neurons,
    states,
    stars,
    heads,
    cards,
    names,
    links,
    waiting: input.waiting,
    reads: input.reads,
    accountSlot: input.accountSlot,
    orbitT: view.orbitT,
    now: input.now
  }
}
