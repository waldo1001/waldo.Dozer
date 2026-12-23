import type { MapGraph } from './graph'

/** Slice 211c (B8.2, B8.3): the deterministic layout of the Brainmap and the pure helpers of its drawing. */
export const MAP_W = 1000
export const MAP_H = 600
export const MAP_MARGIN = 30
const CENTRE = { x: MAP_W / 2, y: MAP_H / 2 }
const R_LINKED = 180
const R_ALONE = 270
const ROUNDS = 200
const MIN_GAP = 60
const EDGE_LEN = 120
const EDGE_PULL = 0.1
const HOME_PULL = 0.01

export interface MapNode {
  file: string
  title: string
  chars: number
  changedAt: string
  x: number
  y: number
}

/** Dot radius in pixels: 6 for an empty note up to 16 for 20,000 characters. */
export function radiusOf(chars: number): number {
  return 6 + 10 * Math.sqrt(Math.min(20000, Math.max(0, chars)) / 20000)
}

/** The title under a dot: at most 24 characters, cut with an ellipsis. */
export function shortTitle(title: string): string {
  const chars = [...title]
  return chars.length <= 24 ? title : `${chars.slice(0, 23).join('')}…`
}

const byTitle = (a: { title: string; file: string }, b: { title: string; file: string }): number =>
  a.title < b.title ? -1 : a.title > b.title ? 1 : a.file < b.file ? -1 : a.file > b.file ? 1 : 0

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/**
 * Positions in a 1000 x 600 space, the same for the same input. Notes with an edge start on a circle of radius 180 around the centre, in title
 * order, notes without one on a circle of radius 270; then 200 rounds of: nodes closer than 60 push apart, each edge pulls its ends toward 120,
 * every node is pulled 1% toward its start, and positions stay inside the margin. `seed` turns the start circles by that many radians.
 */
export function layoutOf(graph: MapGraph, seed = 0): MapNode[] {
  const linked = new Set(graph.edges.flat())
  const sorted = [...graph.nodes].sort(byTitle)
  const ring = (nodes: typeof sorted, radius: number): void => {
    nodes.forEach((n, i) => {
      const a = seed + (2 * Math.PI * i) / nodes.length
      start.set(n.file, { x: CENTRE.x + radius * Math.cos(a), y: CENTRE.y + radius * Math.sin(a) })
    })
  }
  const start = new Map<string, { x: number; y: number }>()
  ring(sorted.filter((n) => linked.has(n.file)), R_LINKED)
  ring(sorted.filter((n) => !linked.has(n.file)), R_ALONE)

  const pos = sorted.map((n) => ({ ...start.get(n.file)! }))
  const index = new Map(sorted.map((n, i) => [n.file, i]))
  const edges = graph.edges.map(([a, b]) => [index.get(a)!, index.get(b)!] as const)
  for (let round = 0; round < ROUNDS; round++) {
    for (let i = 0; i < pos.length; i++) {
      for (let j = i + 1; j < pos.length; j++) {
        const a = pos[i]!
        const b = pos[j]!
        let dx = b.x - a.x
        let dy = b.y - a.y
        let d = Math.hypot(dx, dy)
        if (d >= MIN_GAP) continue
        if (d === 0) {
          // Same spot: part them along a direction that depends on the pair only.
          const angle = (i * 31 + j * 17) % 360
          dx = Math.cos((angle * Math.PI) / 180)
          dy = Math.sin((angle * Math.PI) / 180)
          d = 1
        }
        const push = (MIN_GAP - Math.min(d, MIN_GAP)) / 2
        a.x -= (dx / d) * push
        a.y -= (dy / d) * push
        b.x += (dx / d) * push
        b.y += (dy / d) * push
      }
    }
    for (const [i, j] of edges) {
      const a = pos[i]!
      const b = pos[j]!
      const dx = b.x - a.x
      const dy = b.y - a.y
      const d = Math.hypot(dx, dy)
      if (d === 0) continue
      const pull = (d - EDGE_LEN) * EDGE_PULL
      a.x += (dx / d) * pull
      a.y += (dy / d) * pull
      b.x -= (dx / d) * pull
      b.y -= (dy / d) * pull
    }
    sorted.forEach((n, i) => {
      const p = pos[i]!
      const s = start.get(n.file)!
      p.x = clamp(p.x + (s.x - p.x) * HOME_PULL, MAP_MARGIN, MAP_W - MAP_MARGIN)
      p.y = clamp(p.y + (s.y - p.y) * HOME_PULL, MAP_MARGIN, MAP_H - MAP_MARGIN)
    })
  }
  return sorted.map((n, i) => ({ ...n, x: pos[i]!.x, y: pos[i]!.y }))
}

/** The node whose dot holds the point (`slack` pixels of margin for a finger or a small dot); the nearest when several do. The nodes and the point share one coordinate system. */
export function nodeAt(nodes: readonly MapNode[], x: number, y: number, slack = 0): MapNode | null {
  let best: MapNode | null = null
  let bestD = Infinity
  for (const n of nodes) {
    const d = Math.hypot(n.x - x, n.y - y)
    if (d <= radiusOf(n.chars) + slack && d < bestD) {
      best = n
      bestD = d
    }
  }
  return best
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** B8.3: full strength for a note changed in the last 7 days, else 55%. A date that cannot be read counts as old. */
export function strengthOf(changedAt: string, now: number): number {
  const t = Date.parse(changedAt)
  return Number.isNaN(t) || now - t > WEEK_MS ? 0.55 : 1
}
