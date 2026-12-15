import { DONE_CORE_START, doneFade, type BrainNeuron } from '../../model'
import type { AgentState } from '../agentState'
import { accountOf, type PlanetScene, type SceneStar } from './scene'
import { MOON_LAP_S, type Placed } from './planets'

export type { PlanetScene } from './scene'

const TAU = Math.PI * 2
/** 46 degrees of tail behind a working planet (P9: one length, it only says that it works). */
const TAIL = (46 * Math.PI) / 180
/** One spark from the reader to its target takes this many seconds. */
export const SPARK_S = 1.15

const hash = (n: number): number => {
  const h = Math.sin(n * 12.9898 + 4.1) * 43758.5453
  return h - Math.floor(h)
}
const hashOf = (s: string): number => {
  let n = 0
  for (let i = 0; i < s.length; i++) n = (n * 31 + s.charCodeAt(i)) % 9973
  return n
}

const channels = (hex: string): [number, number, number] => {
  const h = hex.startsWith('#') ? hex.slice(1) : '888888'
  const full = h.length === 3 ? h.replace(/./g, (c) => c + c) : h.padEnd(6, '8')
  const n = parseInt(full.slice(0, 6), 16)
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [136, 136, 136]
}
/** `rgba(r,g,b,a)` with a plain decimal alpha, never an exponent. */
export function rgba(hex: string, alpha = 1): string {
  const [r, g, b] = channels(hex)
  const a = Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 0
  return `rgba(${r},${g},${b},${a.toFixed(3)})`
}
/** `a` mixed `k` of the way to `b`, with `alpha`. */
function blend(a: string, b: string, k: number, alpha = 1): string {
  const p = channels(a)
  const q = channels(b)
  const m = p.map((v, i) => Math.round(v + (q[i]! - v) * k))
  return `rgba(${m[0]},${m[1]},${m[2]},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`
}

/** The tokens of the theme in one place, as `#rrggbb`. */
function tokens(scene: PlanetScene): { bg: string; text: string; muted: string; ok: string; failed: string; needs: string; needsFill: string; needsInk: string; accent: string; shade: string; light: string } {
  const p = scene.palette
  const dark = p.scheme === 'dark'
  return { bg: p.bg, text: p.text, muted: p.muted, ok: p.ok, failed: p.failed, needs: p.agents.needs, needsFill: p.agents.needsFill, needsInk: p.agents.needsInk, accent: p.accent, shade: dark ? p.bg : p.text, light: dark ? p.text : p.bg }
}

/** One planet's surface: lit on the side of its star; Claude smooth, Codex two bands, Copilot a ring. */
function ball(c: CanvasRenderingContext2D, k: ReturnType<typeof tokens>, x: number, y: number, r: number, rt: string, runtime: BrainNeuron['runtime'], lx: number, ly: number, a: number): void {
  const g = c.createRadialGradient(x + lx * r * 0.5, y + ly * r * 0.5, r * 0.1, x, y, r * 1.15)
  g.addColorStop(0, blend(rt, k.light, 0.35, a))
  g.addColorStop(0.5, blend(rt, k.light, 0, a))
  g.addColorStop(1, blend(rt, k.shade, 0.62, a))
  c.fillStyle = rgba(k.bg)
  c.beginPath()
  c.arc(x, y, r, 0, TAU)
  c.fill()
  c.fillStyle = g
  c.fill()
  if (runtime === 'codex') {
    c.save()
    c.clip()
    c.strokeStyle = blend(rt, k.shade, 0.5, 0.75 * a)
    c.lineWidth = r * 0.2
    for (const band of [-0.38, 0.3]) {
      c.beginPath()
      c.ellipse(x, y + band * r - r * 0.12, r * 1.1, r * 0.3, 0, 0, Math.PI)
      c.stroke()
    }
    c.restore()
  }
  if (runtime === 'copilot') {
    c.strokeStyle = blend(rt, k.light, 0.3, a)
    c.lineWidth = Math.max(2, r * 0.17)
    c.beginPath()
    c.ellipse(x, y, r * 1.65, r * 0.5, -0.35, -0.5, Math.PI + 0.5)
    c.stroke()
  }
}

/** The glyph of a held state at a planet's top right: a diamond (needs you), a cross (failed) or stripes (out of usage). */
function glyph(c: CanvasRenderingContext2D, k: ReturnType<typeof tokens>, x: number, y: number, r: number, state: AgentState, t: number, moving: boolean, ph: number): void {
  const circle = (q: number): void => {
    c.beginPath()
    c.arc(x, y, q, 0, TAU)
  }
  if (state === 'waiting') {
    const R = r * 1.3
    const q = moving ? (t * 0.5 + ph) % 1 : 0.35
    const diamond = (d: number): void => {
      c.beginPath()
      c.moveTo(x, y - d)
      c.lineTo(x + d, y)
      c.lineTo(x, y + d)
      c.lineTo(x - d, y)
      c.closePath()
    }
    diamond(R * (1.15 + q))
    c.lineWidth = 2.5
    c.strokeStyle = rgba(k.needs, 0.8 * (1 - q))
    c.stroke()
    diamond(R)
    c.fillStyle = rgba(k.needsFill)
    c.fill()
    c.lineWidth = 2
    c.strokeStyle = rgba(k.needs)
    c.stroke()
    c.fillStyle = rgba(k.needsInk)
    c.font = `700 ${Math.round(r * 1.25)}px sans-serif`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText('!', x, y + 1)
    c.textBaseline = 'alphabetic'
  } else if (state === 'error') {
    c.fillStyle = rgba(k.failed)
    c.beginPath()
    c.rect(x - r, y - r, r * 2, r * 2)
    c.fill()
    c.strokeStyle = rgba(k.bg)
    c.lineWidth = Math.max(2.5, r * 0.2)
    const d = r * 0.45
    c.beginPath()
    c.moveTo(x - d, y - d)
    c.lineTo(x + d, y + d)
    c.moveTo(x + d, y - d)
    c.lineTo(x - d, y + d)
    c.stroke()
  } else if (state === 'limit') {
    c.save()
    circle(r)
    c.fillStyle = rgba(k.bg)
    c.fill()
    c.clip()
    c.lineWidth = 2.5
    c.strokeStyle = rgba(k.muted)
    c.beginPath()
    for (let j = -r * 2; j < r * 2; j += 7) {
      c.moveTo(x + j, y + r)
      c.lineTo(x + j + r * 2, y - r)
    }
    c.stroke()
    c.restore()
    circle(r)
    c.lineWidth = 2
    c.strokeStyle = rgba(k.muted)
    c.stroke()
  }
}

function paintStar(c: CanvasRenderingContext2D, scene: PlanetScene, k: ReturnType<typeof tokens>, star: SceneStar, t: number, moving: boolean, font: string): void {
  const sys = scene.systems.find((g) => g.id === star.systemId)
  const byAccount = scene.grouping === 'account'
  const slot = byAccount && sys?.accountId != null ? scene.accountSlot.get(sys.accountId) : undefined
  const tok = byAccount && sys?.accountId != null ? scene.palette.agents.accounts[slot ?? 0]! : k.muted
  const { x, y, r: sr } = star
  const { pct, hot, out } = star.view
  const known = pct !== null
  const halo = sr * (out ? 1.7 : 2.5 + (hot && moving ? 0.25 * Math.sin(t * 1.6) : 0))
  c.globalAlpha = star.alpha
  const b = c.createRadialGradient(x, y, sr * 0.8, x, y, halo)
  b.addColorStop(0, rgba(tok, !known ? 0.14 : out ? 0.16 : hot ? 0.62 : 0.4))
  b.addColorStop(1, rgba(tok, 0))
  c.fillStyle = b
  c.beginPath()
  c.arc(x, y, halo, 0, TAU)
  c.fill()
  if (hot) {
    c.strokeStyle = rgba(tok)
    c.lineWidth = 3
    c.beginPath()
    for (let j = 0; j < 12; j++) {
      const a = j * 0.5236 + 0.2
      const u = sr + 12
      const v = u + 5 + 6 * (0.5 + 0.5 * Math.sin(j * 2.4 + (moving ? t * 2.2 : 0)))
      c.moveTo(x + Math.cos(a) * u, y + Math.sin(a) * u)
      c.lineTo(x + Math.cos(a) * v, y + Math.sin(a) * v)
    }
    c.stroke()
  }
  c.beginPath()
  c.arc(x, y, sr + 6, 0, TAU)
  c.fillStyle = rgba(k.bg)
  c.fill()
  if (known) {
    c.lineWidth = 7
    c.strokeStyle = rgba(k.text, 0.16)
    c.beginPath()
    c.arc(x, y, sr + 2, 0, TAU)
    c.stroke()
    c.lineCap = 'butt'
    if (out) c.setLineDash([3, 4])
    c.strokeStyle = rgba(tok)
    c.beginPath()
    c.arc(x, y, sr + 2, -Math.PI / 2, -Math.PI / 2 + (TAU * pct) / 100)
    c.stroke()
    c.setLineDash([])
    c.lineCap = 'round'
  } else if (!byAccount) {
    c.lineWidth = 2
    c.strokeStyle = rgba(k.text, 0.55)
    c.beginPath()
    c.arc(x, y, sr + 2, 0, TAU)
    c.stroke()
  }
  c.globalAlpha = 1
  c.font = `700 ${Math.round(sr * (out ? 0.56 : 0.66))}px ${font}`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = rgba(out ? k.muted : k.text)
  c.fillText(known ? `${pct}%` : byAccount ? '?' : String(star.view.count), x, y + 1)
  c.textBaseline = 'alphabetic'
}

/**
 * Slice 178 B4, B5, B6: draws one built scene on a canvas of `scene.width` by `scene.height` (the caller set the pixel ratio). `moving`
 * says motion is on: pulses, rays, sparks and the moons run; with it off everything stands where `scene` put it.
 */
export function paintPlanets(c: CanvasRenderingContext2D, scene: PlanetScene, t: number, moving: boolean): void {
  const k = tokens(scene)
  const ui = scene.palette.fontUi
  const W = scene.width
  const H = scene.height
  c.clearRect(0, 0, W, H)
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.setLineDash([])
  c.globalAlpha = 1
  const text = (s: string, x: number, y: number, font: string, color: string, alpha = 1, align: CanvasTextAlign = 'center'): void => {
    c.font = `${font} ${ui}`
    c.textAlign = align
    c.globalAlpha = alpha
    c.lineWidth = 4
    c.strokeStyle = rgba(k.bg, 0.85)
    c.strokeText(s, x, y)
    c.fillStyle = color
    c.fillText(s, x, y)
    c.globalAlpha = 1
  }

  // The sky: fixed faint stars.
  for (let i = 0; i < 90; i++) {
    c.fillStyle = rgba(k.text, 0.1 + 0.2 * hash(i + 7))
    c.beginPath()
    c.arc(hash(i) * W, hash(i + 300) * H, 0.6 + hash(i + 90) * 0.8, 0, TAU)
    c.fill()
  }

  const starOf = new Map(scene.stars.map((s) => [s.systemId, s]))
  const hot = (id: string): boolean => scene.hoveredId === id
  const alphaOf = (p: Placed): number => {
    const n = scene.neurons.get(p.id)!
    const state = scene.states.get(p.id)!
    let a = scene.needsOnly && !p.held ? 0.18 : 1
    if (state === 'done' && n.doneAt !== null) a *= Math.max(0, doneFade(n.doneAt, scene.now) / DONE_CORE_START)
    return a
  }

  // The orbits, and the dotted line from a star to each held planet.
  for (const g of scene.systems) {
    const fade = scene.needsOnly && g.held.length === 0 ? 0.35 : 1
    for (const lane of [0.56, 0.8, 1]) {
      c.beginPath()
      for (let j = 0; j <= 64; j++) {
        const p = scene.project(g, Math.cos(j * 0.0982) * g.rx * lane, Math.sin(j * 0.0982) * g.rx * lane)
        if (j) c.lineTo(p.x, p.y)
        else c.moveTo(p.x, p.y)
      }
      c.lineWidth = 1
      c.strokeStyle = rgba(k.text, 0.17 * fade)
      c.stroke()
    }
    const star = starOf.get(g.id)
    for (const n of g.held) {
      const p = scene.byId.get(n.id)
      if (!p || !star) continue
      if (p.stem) {
        c.beginPath()
        c.moveTo(p.stem.x, p.stem.y)
        c.lineTo(p.x, p.y)
        c.lineWidth = 2
        c.strokeStyle = rgba(k.text, 0.35)
        c.stroke()
        c.beginPath()
        c.ellipse(p.stem.x, p.stem.y, 9, 4, 0, 0, TAU)
        c.stroke()
      }
      const state = scene.states.get(n.id)!
      const fromX = star.x + (p.x - star.x) * 0.42
      const fromY = star.y + (p.y - star.y) * 0.42
      const len = Math.hypot(p.x - fromX, p.y - fromY) || 1
      const e = (p.r + 8) / len
      c.beginPath()
      c.moveTo(fromX, fromY)
      c.lineTo(p.x + (fromX - p.x) * e, p.y + (fromY - p.y) * e)
      c.setLineDash([1, 6])
      c.lineWidth = 2.5
      c.strokeStyle = rgba(state === 'error' ? k.failed : state === 'limit' ? k.muted : k.needs, 0.9)
      c.stroke()
      c.setLineDash([])
    }
  }

  // The links: 1.5 px dots, 2.5 px and brighter when an end is hovered; one spark per read, and sparks again and again while a wait runs.
  const curve = (a: Placed, b: Placed, u: number): { x: number; y: number } => {
    const cx = (a.x + b.x) / 2 - (b.y - a.y) * 0.16
    const cy = (a.y + b.y) / 2 + (b.x - a.x) * 0.16
    const v = 1 - u
    return { x: v * v * a.x + 2 * v * u * cx + u * u * b.x, y: v * v * a.y + 2 * v * u * cy + u * u * b.y }
  }
  for (const l of scene.links) {
    const lit = hot(l.a.id) || hot(l.b.id)
    c.beginPath()
    c.moveTo(l.a.x, l.a.y)
    c.quadraticCurveTo((l.a.x + l.b.x) / 2 - (l.b.y - l.a.y) * 0.16, (l.a.y + l.b.y) / 2 + (l.b.x - l.a.x) * 0.16, l.b.x, l.b.y)
    c.lineWidth = lit ? 2.5 : 1.5
    c.setLineDash([2, 6])
    c.strokeStyle = rgba(k.text, lit ? 0.9 : 0.26)
    c.globalAlpha = Math.min(alphaOf(l.a), alphaOf(l.b))
    c.stroke()
    c.globalAlpha = 1
    c.setLineDash([])
  }
  if (moving) {
    const spark = (a: Placed, b: Placed, u: number): void => {
      const p = curve(a, b, Math.max(0, Math.min(1, u)))
      c.beginPath()
      c.arc(p.x, p.y, 4, 0, TAU)
      c.fillStyle = rgba(k.text, 0.95)
      c.fill()
    }
    for (const l of scene.links) if (l.kind === 'read' && scene.waiting.has(l.key)) spark(l.a, l.b, (t % SPARK_S) / SPARK_S)
    for (const r of scene.reads) {
      const a = scene.byId.get(r.readerId)
      const b = scene.byId.get(r.targetId)
      const u = (t * 1000 - r.at) / (SPARK_S * 1000)
      if (a && b && u >= 0 && u <= 1) spark(a, b, u)
    }
  }

  // The stars and the planets, far ones first.
  type Node = { depth: number; draw: () => void }
  const nodes: Node[] = []
  for (const star of scene.stars) nodes.push({ depth: scene.project(scene.systems.find((g) => g.id === star.systemId)!, 0, 0).d, draw: () => paintStar(c, scene, k, star, t, moving, ui) })
  for (const p of scene.placed) {
    const n = scene.neurons.get(p.id)!
    const state = scene.states.get(p.id)!
    const star = starOf.get(p.systemId)
    nodes.push({ depth: p.depth, draw: () => paintPlanet(c, scene, k, p, n, state, star, t, moving, alphaOf(p), hot(p.id)) })
  }
  nodes.sort((a, b) => a.depth - b.depth).forEach((node) => node.draw())

  // The names of the systems, then those of the planets.
  for (const h of scene.heads) {
    const star = scene.stars.find((s) => s.systemId === h.systemId)
    const lit = star?.view.pct !== null && star?.view.hot === true
    const alpha = star?.alpha ?? 1
    if (h.align === 'center') {
      text(h.name, h.x, h.y - 18, '700 17px', rgba(k.text), alpha)
      text(h.sub, h.x, h.y, '600 13px', rgba(lit ? k.text : k.muted), alpha)
    } else {
      text(h.name, h.x, h.y, '700 20px', rgba(k.text), alpha, 'left')
      text(h.sub, h.x, h.y + 19, '600 13px', rgba(lit ? k.text : k.muted), alpha, 'left')
    }
  }
  for (const [id, name] of scene.names) {
    const p = scene.byId.get(id)
    const state = scene.states.get(id)
    if (!p || !state) continue
    const dim = alphaOf(p) < 1 ? 0.35 : 1
    const quietish = state === 'idle' || state === 'done' || state === 'stopped'
    name.lines.forEach((line, i) => text(line, name.x, name.y + i * 14, i === 0 ? '600 12px' : '400 11px', rgba(i === 0 && !quietish ? k.text : k.muted), dim, name.align))
  }
}

function paintPlanet(
  c: CanvasRenderingContext2D,
  scene: PlanetScene,
  k: ReturnType<typeof tokens>,
  p: Placed,
  n: BrainNeuron,
  state: AgentState,
  star: SceneStar | undefined,
  t: number,
  moving: boolean,
  alpha: number,
  hovered: boolean
): void {
  const rt = scene.palette.agents.rt[n.runtime]
  const { x, y, r } = p
  const circ = (q: number): void => {
    c.beginPath()
    c.arc(x, y, q, 0, TAU)
  }
  const ox = star?.x ?? x
  const oy = star?.y ?? y
  const L = Math.hypot(ox - x, oy - y) || 1
  const lx = (ox - x) / L
  const ly = (oy - y) / L
  const ph = (hashOf(p.id) % 100) / 100
  c.globalAlpha = alpha
  const g = scene.systems.find((s) => s.id === p.systemId)
  if (state === 'working' && p.moves && p.orbit === 'inner' && g) {
    const N = 16
    const A: [number, number][] = []
    const B: [number, number][] = []
    for (let j = 0; j <= N; j++) {
      const u = p.angle - (TAIL * j) / N
      const q = scene.project(g, Math.cos(u) * p.ground, Math.sin(u) * p.ground)
      const v = scene.project(g, Math.cos(u - 0.01) * p.ground, Math.sin(u - 0.01) * p.ground)
      const m = Math.hypot(v.x - q.x, v.y - q.y) || 1
      const hw = r * 0.82 * (1 - j / N)
      A.push([q.x - ((v.y - q.y) / m) * hw, q.y + ((v.x - q.x) / m) * hw])
      B.unshift([q.x + ((v.y - q.y) / m) * hw, q.y - ((v.x - q.x) / m) * hw])
    }
    const e = A[N]!
    const f = c.createLinearGradient(x, y, e[0], e[1])
    f.addColorStop(0, rgba(rt, 0.6))
    f.addColorStop(1, rgba(rt, 0.06))
    c.beginPath()
    ;[...A, ...B].forEach((q, j) => (j ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])))
    c.closePath()
    c.fillStyle = f
    c.fill()
  }
  if (p.hostId !== null) {
    const host = scene.byId.get(p.hostId)
    if (host) {
      c.beginPath()
      c.ellipse(host.x, host.y, p.ground, p.ground * 0.62, 0, 0, TAU)
      c.lineWidth = 1.5
      c.strokeStyle = rgba(rt, 0.5)
      c.stroke()
    }
  }
  if (state === 'waiting') {
    const b = c.createRadialGradient(x, y, r, x, y, r * 2.6)
    b.addColorStop(0, rgba(k.needsFill, 0.55))
    b.addColorStop(1, rgba(k.needsFill, 0))
    c.fillStyle = b
    circ(r * 2.6)
    c.fill()
    const q = moving ? (t * 0.5 + ph) % 1 : 0.4
    circ(r + 5 + 20 * q)
    c.lineWidth = 2.5
    c.strokeStyle = rgba(k.needs, 1 - q)
    c.stroke()
  }
  if (state === 'done') {
    circ(r)
    c.fillStyle = rgba(k.bg)
    c.fill()
    c.lineWidth = 2
    c.strokeStyle = rgba(rt, 0.75)
    c.stroke()
    c.beginPath()
    c.moveTo(x - r * 0.4, y)
    c.lineTo(x - r * 0.1, y + r * 0.32)
    c.lineTo(x + r * 0.45, y - r * 0.32)
    c.strokeStyle = rgba(k.muted)
    c.stroke()
  } else if (state === 'limit') {
    circ(r)
    c.fillStyle = rgba(k.bg)
    c.fill()
    c.save()
    c.clip()
    c.beginPath()
    for (let j = -2 * r; j < 2 * r; j += 7) {
      c.moveTo(x + j, y + r)
      c.lineTo(x + j + 2 * r, y - r)
    }
    c.lineWidth = 2.5
    c.strokeStyle = rgba(rt, 0.7)
    c.stroke()
    c.restore()
    circ(r)
    c.lineWidth = 2
    c.strokeStyle = rgba(rt)
    c.stroke()
  } else {
    ball(c, k, x, y, r, rt, n.runtime, lx, ly, state === 'idle' || state === 'stopped' ? 0.42 : state === 'quiet' ? 0.6 : 1)
  }
  if (state === 'stopped') {
    c.fillStyle = rgba(k.text, 0.85)
    c.fillRect(x - 3, y - 3, 6, 6)
  }
  if (state === 'quiet') {
    circ(r + 6)
    c.setLineDash([5, 6])
    c.lineWidth = 2
    c.strokeStyle = rgba(k.text, 0.8)
    c.stroke()
    c.setLineDash([])
  }
  if (state === 'waiting' || state === 'error') {
    circ(r + 3)
    c.lineWidth = 3
    c.strokeStyle = rgba(state === 'error' ? k.failed : k.needs)
    c.stroke()
  }
  if (state === 'error') {
    const crack: [number, number][] = [[-0.1, -1], [0.16, -0.45], [-0.16, -0.05], [0.14, 0.4], [-0.06, 1]]
    c.beginPath()
    crack.forEach(([u, v], j) => (j ? c.lineTo(x + u * r, y + v * r) : c.moveTo(x + u * r, y + v * r)))
    c.lineWidth = Math.max(3, r * 0.2)
    c.strokeStyle = rgba(k.bg)
    c.stroke()
  }
  if (scene.grouping === 'space') {
    circ(r + (p.held && state !== 'limit' ? 8 : 4))
    c.lineWidth = 2.5
    c.strokeStyle = rgba(accountOf(scene, n))
    c.stroke()
  }
  const moons = state === 'working' ? Math.min(8, n.tasks) : 0
  for (let j = 0; j < moons; j++) {
    const a = ph * TAU + (moving ? (t * TAU) / MOON_LAP_S : 0) + (j * TAU) / moons
    c.beginPath()
    c.arc(x + Math.cos(a) * (r + 10), y + Math.sin(a) * (r + 10) * 0.8, 3, 0, TAU)
    c.fillStyle = rgba(k.text)
    c.fill()
  }
  if (n.unread) {
    c.beginPath()
    c.arc(x + r * 0.8, y - r * 0.8, 5, 0, TAU)
    c.fillStyle = rgba(k.accent)
    c.fill()
    c.lineWidth = 2
    c.strokeStyle = rgba(k.bg)
    c.stroke()
  }
  if (p.held) glyph(c, k, x + r * 0.85, y - r * 0.85, r < 14 ? 6 : 8, state, t, moving, ph)
  if (hovered) {
    circ(r + 11)
    c.lineWidth = 2
    c.strokeStyle = rgba(k.text)
    c.stroke()
  }
  c.globalAlpha = 1
}

