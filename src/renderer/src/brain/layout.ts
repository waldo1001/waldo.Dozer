import type { AccountId, SessionId } from '../../../shared/contracts'
import { type BrainAccount, type BrainModelInput, type BrainNeuron, type Look, type Runtime } from './model'

/**
 * Slice 97b B6.8: the prototype's `build`, `relax`, `lobes` and `spawn` in a fixed 1000 x 600 design space
 * (docs/slices/97-agent-brain/Main.dc.html). Pure: no DOM, no clock; the callers pass the time they use.
 */

export const DESIGN_W = 1000
export const DESIGN_H = 600
/** B6.5: a removed neuron shrinks over 400 ms. */
export const SHRINK_S = 0.4

export interface Projected {
  x: number
  y: number
  s: number
  f: number
  d: number
}

export interface LNode {
  id: SessionId
  title: string
  rt: Runtime
  acc: AccountId
  look: Look
  needsMe: boolean
  unread: boolean
  /** Hotfix 105: running tasks, drawn as satellites. */
  tasks: number
  doneAt: number | null
  /** Slice 169b: the account ring of the Spaces lens. */
  ring: { dark: string; light: string } | null
  r: number
  parent: SessionId | null
  ph: number
  z: number
  den: number
  depth: number
  tx: number
  ty: number
  x: number
  y: number
  grow: number
  vis: number
  born: number
  /** Seconds on the layout clock when it began to shrink; null while it stays. */
  removedAt: number | null
  p: Projected
}

export interface LAcc {
  id: AccountId
  name: string
  line2: string
  hue: number | null
  intensity: number
  arcs: number[]
  hx: number
  hy: number
  z: number
  n: number
  cx: number
  cy: number
  R: number
  cxT: number
  cyT: number
  RT: number
  p: Projected
}

export interface LLink {
  a: SessionId
  b: SessionId
  cross: boolean
  i: number
}

export interface Anim {
  /** Seconds since the screen opened (the layout clock). */
  el: number
  t0: number | null
  lt: number
  dimK: number
  spin: number
}

export interface LayoutModel {
  big: boolean
  acc: Record<AccountId, LAcc>
  accs: LAcc[]
  nodes: LNode[]
  by: Record<SessionId, LNode>
  links: LLink[]
  spawned: number
  anim: Anim
}

const ZS = [-60, 60, -30, 45]

/** Prototype lists for 2 and 4 accounts; the lists for 1 and 3 are mine (P-note); more than 4 sit on a circle of radius 220. */
export function centres(count: number): Array<[number, number]> {
  if (count <= 1) return [[500, 305]]
  if (count === 2) return [[300, 305], [715, 305]]
  if (count === 3) return [[250, 330], [750, 330], [500, 170]]
  if (count === 4) return [[235, 305], [480, 170], [765, 295], [530, 455]]
  return Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count
    return [500 + 220 * Math.cos(angle), 300 + 220 * Math.sin(angle)] as [number, number]
  })
}

const ORIGIN: Projected = { x: 0, y: 0, s: 1, f: 1, d: 0 }

function newAcc(a: BrainAccount, hx: number, hy: number, z: number): LAcc {
  return { id: a.id, name: a.line1, line2: a.line2, hue: a.hue, intensity: a.intensity, arcs: a.arcs, hx, hy, z, n: 0, cx: hx, cy: hy, R: 0, cxT: hx, cyT: hy, RT: 0, p: { ...ORIGIN } }
}

function depthOf(M: LayoutModel, n: Pick<LNode, 'parent'>): number {
  let depth = 0
  let at = n.parent
  const seen = new Set<string>()
  while (at !== null && M.by[at] && !seen.has(at)) {
    seen.add(at)
    depth++
    at = M.by[at]!.parent
  }
  return depth
}

/** Prototype `addNode`. */
function addNode(M: LayoutModel, n: BrainNeuron, i: number): LNode {
  const a = M.acc[n.accountId]!
  const k = a.n++
  const h = Math.sin((i + 1) * 12.9898) * 43758.5453
  const fr = h - Math.floor(h)
  const node: LNode = {
    id: n.id,
    title: n.title,
    rt: n.runtime,
    acc: n.accountId,
    look: n.look,
    needsMe: n.needsMe,
    unread: n.unread,
    tasks: n.tasks,
    doneAt: n.doneAt,
    ring: n.ring ?? null,
    r: n.r,
    parent: n.parentId,
    ph: fr * 6.283,
    z: a.z + (fr - 0.5) * 2 * (M.big ? 85 : 75),
    den: 3 + (i % 3),
    depth: 0,
    tx: a.hx + Math.cos(k * 2.399) * (12 + 9 * k),
    ty: a.hy + Math.sin(k * 2.399) * (12 + 9 * k),
    x: 0,
    y: 0,
    grow: 0,
    vis: 1,
    born: 0,
    removedAt: null,
    p: { ...ORIGIN }
  }
  node.x = node.tx
  node.y = node.ty
  M.nodes.push(node)
  M.by[node.id] = node
  node.depth = depthOf(M, node)
  node.born = node.depth === 0 ? 0.15 + k * 0.05 : 0.5 + node.depth * 0.55 + k * 0.09
  return node
}

function placeAccounts(M: LayoutModel, accounts: BrainAccount[]): boolean {
  const list = centres(accounts.length)
  let moved = false
  accounts.forEach((a, i) => {
    const [hx, hy] = list[i]!
    const known = M.acc[a.id]
    if (!known) {
      const o = newAcc(a, hx, hy, ZS[i % ZS.length]!)
      M.acc[a.id] = o
      M.accs.push(o)
      moved = true
      return
    }
    known.name = a.line1
    known.line2 = a.line2
    known.hue = a.hue
    known.intensity = a.intensity
    known.arcs = a.arcs
    if (known.hx !== hx || known.hy !== hy) moved = true
    known.hx = hx
    known.hy = hy
  })
  M.accs.sort((x, y) => accounts.findIndex((a) => a.id === x.id) - accounts.findIndex((a) => a.id === y.id))
  return moved
}

function setLinks(M: LayoutModel, model: BrainModelInput): void {
  M.links = model.links.map((l, i) => ({ a: l.readerId, b: l.targetId, cross: l.cross, i }))
}

/** Prototype `build`: nodes from the model, 500 iterations of `relax`, positions snapped, lobes placed. */
export function build(model: BrainModelInput): LayoutModel {
  const M: LayoutModel = { big: model.big, acc: {}, accs: [], nodes: [], by: {}, links: [], spawned: 0, anim: { el: 0, t0: null, lt: 0, dimK: 0, spin: 0 } }
  placeAccounts(M, model.accounts)
  model.neurons.forEach((n, i) => {
    if (M.acc[n.accountId]) addNode(M, n, i)
  })
  setLinks(M, model)
  relax(M, 500)
  for (const n of M.nodes) {
    n.x = n.tx
    n.y = n.ty
  }
  lobes(M, true)
  return M
}

/** Prototype `relax`: settle-once layout; pull to the account centre, push overlaps apart, parent-child springs, clamp. */
export function relax(M: LayoutModel, iterations: number): void {
  const N = M.nodes
  const rest = M.big ? 30 : 58
  const padIn = M.big ? 22 : 40
  const padOut = M.big ? 64 : 110
  for (let k = 0; k < iterations; k++) {
    for (let i = 0; i < N.length; i++) {
      const n = N[i]!
      const a = M.acc[n.acc]
      if (!a) continue
      n.tx += (a.hx - n.tx) * 0.012
      n.ty += (a.hy - n.ty) * 0.012
    }
    for (let i = 0; i < N.length; i++) {
      for (let j = i + 1; j < N.length; j++) {
        const a = N[i]!
        const b = N[j]!
        let dx = b.tx - a.tx
        let dy = b.ty - a.ty
        const d = Math.hypot(dx, dy) || 0.01
        const min = a.r + b.r + (a.acc === b.acc ? padIn : padOut)
        if (d < min) {
          const p = ((min - d) / d) * 0.5
          dx *= p
          dy *= p
          a.tx -= dx
          a.ty -= dy
          b.tx += dx
          b.ty += dy
        }
      }
    }
    for (let i = 0; i < N.length; i++) {
      const n = N[i]!
      if (n.parent == null) continue
      const p = M.by[n.parent]
      if (!p) continue
      const dx = n.tx - p.tx
      const dy = n.ty - p.ty
      const d = Math.hypot(dx, dy) || 0.01
      const f = ((d - (p.r + n.r + rest)) / d) * 0.06
      n.tx -= dx * f
      n.ty -= dy * f
      p.tx += dx * f * 0.3
      p.ty += dy * f * 0.3
    }
    for (let i = 0; i < N.length; i++) {
      const n = N[i]!
      n.tx = Math.max(50, Math.min(950, n.tx))
      n.ty = Math.max(95, Math.min(540, n.ty))
    }
  }
}

/** Prototype `lobes`: centre and radius of each account from its members' settled positions. */
export function lobes(M: LayoutModel, snap: boolean): void {
  M.accs.forEach((a) => {
    const mem = M.nodes.filter((n) => n.acc === a.id)
    if (!mem.length) return
    let cx = 0
    let cy = 0
    mem.forEach((n) => {
      cx += n.tx
      cy += n.ty
    })
    cx /= mem.length
    cy /= mem.length
    let R = 0
    mem.forEach((n) => {
      R = Math.max(R, Math.hypot(n.tx - cx, n.ty - cy) + n.r)
    })
    a.cxT = cx
    a.cyT = cy
    a.RT = R + (M.big ? 28 : 42)
    if (snap) {
      a.cx = a.cxT
      a.cy = a.cyT
      a.R = a.RT
    }
  })
}

/** Prototype `spawn`: the new neuron starts at its parent, a short `relax` so the rest barely moves. `bornAt` is on the layout clock. */
export function spawn(M: LayoutModel, n: BrainNeuron, bornAt: number): LNode {
  const node = addNode(M, n, M.nodes.length)
  const p = node.parent !== null ? M.by[node.parent] : undefined
  if (p) {
    const k = M.spawned++
    const ang = 0.9 + k * 1.7
    node.tx = p.tx + Math.cos(ang) * (p.r + node.r + 30)
    node.ty = p.ty + Math.sin(ang) * (p.r + node.r + 30)
    node.x = p.x
    node.y = p.y
  }
  node.born = bornAt
  relax(M, 140)
  lobes(M, false)
  return node
}

/** Drops the neurons whose shrink is over, then relaxes a little (B6.5). Called by `syncLayout` and by every drawn frame. */
export function reap(M: LayoutModel, now: number): boolean {
  const gone = M.nodes.filter((n) => n.removedAt !== null && now - n.removedAt >= SHRINK_S)
  if (!gone.length) return false
  const ids = new Set(gone.map((n) => n.id))
  M.nodes = M.nodes.filter((n) => !ids.has(n.id))
  for (const id of ids) delete M.by[id]
  for (const n of M.nodes) if (n.parent !== null && !M.by[n.parent]) n.parent = null
  for (const a of M.accs.filter((x) => !M.nodes.some((n) => n.acc === x.id))) {
    M.accs = M.accs.filter((x) => x !== a)
    delete M.acc[a.id]
  }
  relax(M, 140)
  lobes(M, false)
  return true
}

/**
 * Brings a settled layout to a new model without moving what stays: new neurons grow out of their parent, vanished ones
 * shrink for 400 ms and are dropped by `reap`, the rest only changes what it looks like. `now` is on the layout clock.
 */
export function syncLayout(M: LayoutModel, model: BrainModelInput, now: number): void {
  let changed = false
  if (M.big !== model.big) {
    M.big = model.big
    changed = true
  }
  if (placeAccounts(M, model.accounts)) changed = true
  const wanted = new Set(model.neurons.map((n) => n.id))
  for (const n of model.neurons) {
    const node = M.by[n.id]
    if (!node) {
      if (!M.acc[n.accountId]) continue
      spawn(M, n, now)
      continue
    }
    node.title = n.title
    node.rt = n.runtime
    node.look = n.look
    node.needsMe = n.needsMe
    node.unread = n.unread
    node.tasks = n.tasks
    node.doneAt = n.doneAt
    node.ring = n.ring ?? null
    if (node.acc !== n.accountId && M.acc[n.accountId]) {
      // Spaces lens: a session whose space changed moves to its new lobe.
      node.acc = n.accountId
      changed = true
    }
    node.r = n.r
    node.parent = n.parentId
    node.removedAt = null
  }
  for (const node of M.nodes) if (!wanted.has(node.id) && node.removedAt === null) node.removedAt = now
  setLinks(M, model)
  // A lobe the model no longer lists and no neuron holds any more (Spaces lens: its last session moved to another group) goes, as `reap` does.
  const listed = new Set(model.accounts.map((a) => a.id))
  const stale = M.accs.filter((a) => !listed.has(a.id) && !M.nodes.some((n) => n.acc === a.id))
  if (stale.length) {
    M.accs = M.accs.filter((a) => !stale.includes(a))
    for (const a of stale) delete M.acc[a.id]
    changed = true
  }
  if (changed) {
    relax(M, 140)
    lobes(M, false)
  }
  reap(M, now)
}
