import type { SessionId } from '../../../shared/contracts'
import { DESIGN_H, DESIGN_W, reap, SHRINK_S, type LayoutModel, type Projected } from './layout'
import { doneFade, sparkKey } from './model'
import { applyZoom, initialZoom, type BrainZoom } from './zoom'

/**
 * Slice 97b B6: the prototype's `frame` (docs/slices/97-agent-brain/Main.dc.html) on one 2D canvas: projection (2D or 3D),
 * lobes, limit arcs, synapses, sparks, neurons per state. The DOM buttons are positioned by the caller from the result.
 */

export interface FrameView {
  /** Stage size in CSS pixels. */
  width: number
  height: number
  dpr: number
  light: boolean
  is3d: boolean
  needsOnly: boolean
  hoverId: SessionId | null
  /** True while a card or a panel is open or the user drags: the orbit stops. */
  paused: boolean
  /** The angle the user dragged to (3D). */
  base: number
  fontUi: string
  fontMono: string
  /** Links whose wait is active (`sparkKey`): they spark continuously. */
  waiting: ReadonlySet<string>
  /** Reads seen lately: one spark each from reader to target. `at` is on the clock of `now`. */
  reads: ReadonlyArray<{ readerId: SessionId; targetId: SessionId; at: number }>
  /** The app background, for the ring around the unread dot. */
  bg?: string
  /** Epoch ms for the Done fade; the real clock when absent. */
  wallMs?: number
  /** Slice 105a: the zoom after the projection; absent = `{ z: 1, ox: 0, oy: 0 }`. */
  zoom?: BrainZoom
}

export interface ScreenPoint {
  x: number
  y: number
  r: number
  d: number
}

const TAU = 6.2832
/** How long one spark takes from the reader to the target. */
const SPARK_TRAVEL_S = 1.15

/** The prototype `A()`: the alpha is clamped and printed with 3 decimals; a tiny float in exponent notation would make a gradient throw. */
export function alphaColor(prefix: string, a: number): string {
  const v = Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 0
  return prefix + v.toFixed(3) + ')'
}

/** Hotfix 105: at most this many satellites per neuron; the rest is a `+N` beside it. */
export const SATELLITE_MAX = 8

/**
 * Hotfix 105: one satellite per running task, evenly round the neuron just outside its rays (`1.55 r`), orbiting slowly.
 * Offsets from the neuron centre in screen pixels; `more` is the count past `SATELLITE_MAX`.
 */
export function satellites(tasks: number, r: number, t: number, ph: number): { dots: Array<{ dx: number; dy: number }>; more: number } {
  const n = Math.max(0, Math.min(SATELLITE_MAX, Math.floor(tasks)))
  const orbit = r * 1.9 + 6
  const dots: Array<{ dx: number; dy: number }> = []
  for (let k = 0; k < n; k++) {
    const ang = ph + t * 0.9 + (k * Math.PI * 2) / n
    dots.push({ dx: Math.cos(ang) * orbit, dy: Math.sin(ang) * orbit })
  }
  return { dots, more: Math.max(0, Math.floor(tasks) - n) }
}

/** `#RRGGBB` as the `rgba(r,g,b,` prefix `alphaColor` completes. */
export function hexPrefix(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},`
}

const RT_DARK = { claude: 'rgba(238,136,98,', codex: 'rgba(52,201,166,', copilot: 'rgba(172,142,255,' }
const RT_LIGHT = { claude: 'rgba(201,84,44,', codex: 'rgba(10,140,114,', copilot: 'rgba(112,80,214,' }
const GREY = 'rgba(138,147,166,'

export function drawFrame(ctx: CanvasRenderingContext2D, M: LayoutModel, view: FrameView, now: number): Record<string, ScreenPoint> {
  const W = view.width
  const H = view.height
  const { light, is3d } = view
  const anim = M.anim
  const t = now / 1000
  if (anim.t0 === null) {
    anim.t0 = t
    anim.lt = t
  }
  const dt = Math.min(0.05, Math.max(0, t - anim.lt))
  anim.lt = t
  anim.el = t - anim.t0
  const el = anim.el
  const wallMs = view.wallMs ?? Date.now()

  const kx = W / DESIGN_W
  const ky = H / DESIGN_H
  const ks = Math.min(kx, ky)
  if (!view.paused) anim.spin += dt
  const th = is3d ? view.base + anim.spin * 0.16 : 0
  const c = Math.cos(th)
  const s = Math.sin(th)
  const cp = Math.cos(0.24)
  const sp = Math.sin(0.24)
  const zoom = view.zoom ?? initialZoom
  const P0 = (x: number, y: number, z: number): Projected => {
    if (!is3d) return { x: x * kx, y: y * ky, s: 1, f: 1, d: 0 }
    const X0 = x - 500
    const Y0 = y - 300
    const X = X0 * c + z * s
    const Z = -X0 * s + z * c
    const Y = Y0 * cp - Z * sp
    const Z2 = Y0 * sp + Z * cp
    const sc = 1600 / (1600 + Z2)
    return { x: W / 2 + X * sc * kx * 0.92, y: H / 2 + Y * sc * ky * 0.92, s: sc, f: Math.max(0.4, Math.min(1, 1 - Z2 / 1100)), d: Z2 }
  }
  const P = (x: number, y: number, z: number): Projected => applyZoom(P0(x, y, z), zoom)

  const e1 = 1 - Math.exp(-dt * 3.2)
  const e2 = 1 - Math.exp(-dt * 6)
  anim.dimK += ((view.needsOnly ? 1 : 0) - anim.dimK) * e2
  const dimK = anim.dimK

  for (const n of M.nodes) {
    const p = n.parent !== null ? M.by[n.parent] : undefined
    if (el < n.born) {
      n.grow = 0
      if (p) {
        n.x = p.x
        n.y = p.y
      }
    } else {
      n.grow += (1 - n.grow) * e1
      n.x += (n.tx - n.x) * e1
      n.y += (n.ty - n.y) * e1
    }
    const tv = view.needsOnly && !n.needsMe ? 0.13 : 1
    n.vis += (tv - n.vis) * e2
    n.p = P(n.x, n.y, n.z)
  }
  for (const a of M.accs) {
    a.cx += (a.cxT - a.cx) * e1
    a.cy += (a.cyT - a.cy) * e1
    a.R += (a.RT - a.R) * e1
    a.p = P(a.cx, a.cy, a.z)
  }

  const ink = 'rgba(' + (light ? '28,32,44' : '232,236,245') + ','
  const RT = light ? RT_LIGHT : RT_DARK
  const AMB = light ? 'rgba(224,132,0,' : 'rgba(255,184,46,'
  const RED = light ? 'rgba(214,40,40,' : 'rgba(255,84,84,'
  const BLUE = light ? '#1E6EEB' : '#54A0FF'
  const bg = view.bg ?? (light ? '#F3F4F7' : '#0B0D13')
  const add = light ? 'source-over' : 'lighter'
  const A = alphaColor
  const blob = (x: number, y: number, r: number, pre: string, a: number): void => {
    if (!(r > 0.5) || !(a > 0.004)) return
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, A(pre, a))
    g.addColorStop(1, A(pre, 0))
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, r, 0, TAU)
    ctx.fill()
  }

  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0)
  ctx.clearRect(0, 0, W, H)
  ctx.globalAlpha = 1
  ctx.lineCap = 'round'
  ctx.setLineDash([])

  // Lobes: one soft region per account, intensity = usage against its limits
  ctx.globalCompositeOperation = add
  for (const a of M.accs) {
    // Slice 169b: a lobe without a hue (Spaces lens) is a neutral soft region at the same radius and dimming.
    const neutral = a.hue === null
    const al = (neutral ? 0.05 : 0.04 + 0.22 * a.intensity) * (1 - 0.7 * dimK)
    const pre = neutral ? (light ? 'rgba(0,0,0,' : 'rgba(255,255,255,') : 'hsla(' + a.hue + ',' + (light ? '70%,52%,' : '75%,62%,')
    blob(a.p.x, a.p.y, a.R * ks * a.p.s * 1.35, pre, al * a.p.f)
    for (const n of M.nodes) {
      if (n.acc !== a.id || n.grow < 0.05) continue
      blob(n.p.x, n.p.y, (n.r + (M.big ? 30 : 46)) * ks * n.p.s, pre, al * 0.4 * n.p.f * n.grow)
    }
  }

  // Limits at the lobe edge: outer-edge arcs for the first and second usage window
  ctx.globalCompositeOperation = 'source-over'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  for (const a of M.accs) {
    const lp = a.p
    const rx = (is3d ? a.R * ks * 1.1 : a.R * kx) * lp.s + 8
    const ry = (is3d ? a.R * ks * 1.1 : a.R * ky) * lp.s + 8
    const fa = lp.f * (1 - 0.6 * dimK)
    const a0 = -2.25
    const a1 = -0.89
    const hueFill = a.hue === null ? '' : 'hsla(' + a.hue + ',' + (light ? '75%,42%,' : '85%,72%,')
    const arc = (off: number, frac: number, w: number, alpha: number): void => {
      ctx.lineWidth = w
      ctx.strokeStyle = A(ink, 0.13 * fa)
      ctx.beginPath()
      ctx.ellipse(lp.x, lp.y, rx + off, ry + off, 0, a0, a1)
      ctx.stroke()
      ctx.strokeStyle = A(hueFill, alpha * fa)
      ctx.beginPath()
      ctx.ellipse(lp.x, lp.y, rx + off, ry + off, 0, a0, a0 + (a1 - a0) * Math.max(0.02, Math.min(1, frac)))
      ctx.stroke()
    }
    if (a.hue !== null && a.arcs[0] !== undefined) arc(0, a.arcs[0], 2.5, 0.95)
    if (a.hue !== null && a.arcs[1] !== undefined) arc(6, a.arcs[1], 1.5, 0.6)
    const ty = Math.max(18, lp.y - ry - 30)
    ctx.fillStyle = A(ink, 0.88 * fa)
    ctx.font = `600 12px ${view.fontUi}`
    ctx.fillText(a.name, lp.x, ty)
    ctx.fillStyle = A(ink, 0.68 * fa)
    ctx.font = `500 11px ${view.fontUi}`
    ctx.fillText(a.line2, lp.x, ty + 15)
  }

  const ctrl = (p0: Projected, p1: Projected, k: number): { x: number; y: number } => ({ x: (p0.x + p1.x) / 2 - (p1.y - p0.y) * k, y: (p0.y + p1.y) / 2 + (p1.x - p0.x) * k })

  // Nesting: thick synapses, parent to child
  for (const n of M.nodes) {
    if (n.parent === null || n.grow < 0.03) continue
    const p = M.by[n.parent]
    if (!p) continue
    const q = ctrl(p.p, n.p, 0.12)
    const al = Math.min(p.vis, n.vis) * Math.min(p.p.f, n.p.f) * Math.min(1, n.grow * 1.5)
    if (Math.hypot(n.p.x - p.p.x, n.p.y - p.p.y) < 1) continue
    const g = ctx.createLinearGradient(p.p.x, p.p.y, n.p.x, n.p.y)
    g.addColorStop(0, A(RT[p.rt], 0.66 * al))
    g.addColorStop(1, A(RT[n.rt], 0.36 * al))
    ctx.strokeStyle = g
    ctx.lineWidth = Math.max(2.2, (M.big ? 3.2 : 4.6) * ks * ((p.p.s + n.p.s) / 2))
    ctx.beginPath()
    ctx.moveTo(p.p.x, p.p.y)
    ctx.quadraticCurveTo(q.x, q.y, n.p.x, n.p.y)
    ctx.stroke()
  }

  // Watching: thin synapses reader to target, dotted across accounts, with a travelling spark
  for (const l of M.links) {
    const a = M.by[l.a]
    const b = M.by[l.b]
    if (!a || !b || a.grow < 0.5 || b.grow < 0.5) continue
    const q = ctrl(a.p, b.p, l.i % 2 ? 0.2 : -0.2)
    const al = Math.min(a.vis, b.vis) * Math.min(a.p.f, b.p.f)
    ctx.globalCompositeOperation = 'source-over'
    ctx.lineWidth = 1
    ctx.strokeStyle = A(ink, 0.36 * al)
    ctx.setLineDash(l.cross ? [2, 5] : [])
    ctx.beginPath()
    ctx.moveTo(a.p.x, a.p.y)
    ctx.quadraticCurveTo(q.x, q.y, b.p.x, b.p.y)
    ctx.stroke()
    ctx.setLineDash([])
    // Sparks: while a wait is active at the prototype's period, plus one per recent read.
    const travel: number[] = []
    if (view.waiting.has(sparkKey(l.a, l.b))) {
      const per = 2.8 + (l.i % 3) * 0.9
      travel.push(((el + l.i * 0.83) % per) / SPARK_TRAVEL_S)
    }
    for (const r of view.reads) if (r.readerId === l.a && r.targetId === l.b) travel.push((now - r.at) / 1000 / SPARK_TRAVEL_S)
    for (const u0 of travel) {
      if (!(u0 >= 0 && u0 < 1)) continue
      const u = u0 * u0 * (3 - 2 * u0)
      for (let k = 5; k >= 0; k--) {
        const v = Math.max(0, u - k * 0.035)
        const w = 1 - v
        const x = w * w * a.p.x + 2 * w * v * q.x + v * v * b.p.x
        const y = w * w * a.p.y + 2 * w * v * q.y + v * v * b.p.y
        if (k === 0) {
          ctx.globalCompositeOperation = add
          blob(x, y, 10, RT[a.rt], 0.85 * al)
          ctx.globalCompositeOperation = 'source-over'
          ctx.fillStyle = A(light ? RT[a.rt] : ink, al)
          ctx.beginPath()
          ctx.arc(x, y, 2.4, 0, TAU)
          ctx.fill()
        } else {
          ctx.fillStyle = A(RT[a.rt], (0.5 - k * 0.08) * al)
          ctx.beginPath()
          ctx.arc(x, y, 1.6, 0, TAU)
          ctx.fill()
        }
      }
    }
  }

  // Neurons, far to near
  const order = is3d ? M.nodes.slice().sort((m, n) => n.p.d - m.p.d) : M.nodes
  const scr: Record<string, ScreenPoint> = {}
  for (const n of order) {
    const p = n.p
    const shrink = n.removedAt === null ? 1 : Math.max(0, 1 - (el - n.removedAt) / SHRINK_S)
    const r = n.r * ks * p.s * (0.25 + 0.75 * n.grow) * shrink
    scr[n.id] = { x: p.x, y: p.y, r, d: p.d }
    if (n.grow < 0.03 || shrink <= 0.01) continue
    const a = n.vis * p.f * Math.min(1, n.grow * 1.4) * shrink
    const col = RT[n.rt]
    const st = n.look
    let core = 1
    let hollow = false
    let ring: string | null = null
    let ringA = 1
    ctx.globalCompositeOperation = add
    if (st === 'working') {
      const pu = 0.5 + 0.5 * Math.sin(t * 2.1 + n.ph)
      blob(p.x, p.y, r * (2.7 + 0.5 * pu), col, 0.32 * (0.75 + 0.25 * pu) * a)
    } else if (st === 'waiting') {
      const tb = 0.5 + 0.5 * Math.sin(t * 3.4)
      blob(p.x, p.y, r * (4.4 + 0.9 * tb) + 14, AMB, (light ? 0.5 : 0.62) * (0.7 + 0.3 * tb) * a)
      ctx.globalCompositeOperation = 'source-over'
      for (let k = 0; k < 2; k++) {
        const q = (t * 0.62 + k * 0.5) % 1
        ctx.lineWidth = 2
        ctx.strokeStyle = A(AMB, (1 - q) * 0.85 * a)
        ctx.beginPath()
        ctx.arc(p.x, p.y, r * (1.25 + 2.4 * q) + 2, 0, TAU)
        ctx.stroke()
      }
      ring = AMB
    } else if (st === 'idle') {
      core = 0.42
    } else if (st === 'interrupted') {
      core = 0.42
      ring = GREY
      ringA = 0.9
    } else if (st === 'done') {
      core = n.doneAt === null ? 0.2 : doneFade(n.doneAt, wallMs)
      hollow = true
    } else if (st === 'error') {
      const fl = Math.sin(t * 31 + n.ph) * Math.sin(t * 17.3 + n.ph * 2) > -0.2 ? 1 : 0.25
      blob(p.x, p.y, r * 3, RED, 0.42 * fl * a)
      core = 0.35 + 0.6 * fl
      ring = RED
      ringA = fl
    }
    ctx.globalCompositeOperation = 'source-over'
    ctx.lineWidth = Math.max(1, r * 0.12)
    ctx.strokeStyle = A(col, 0.5 * core * a)
    ctx.beginPath()
    const den = n.den
    for (let k = 0; k < den; k++) {
      const ang = n.ph + (k * TAU) / den + 0.4 * Math.sin(k * 1.7 + n.ph)
      ctx.moveTo(p.x + Math.cos(ang) * r * 0.9, p.y + Math.sin(ang) * r * 0.9)
      ctx.lineTo(p.x + Math.cos(ang) * r * 1.55, p.y + Math.sin(ang) * r * 1.55)
    }
    ctx.stroke()
    if (n.ring) {
      // Slice 169b: the account of the Spaces lens, a circle just outside the core.
      ctx.lineWidth = 2
      ctx.strokeStyle = A(hexPrefix(n.ring[light ? 'light' : 'dark']), 0.9 * a)
      ctx.beginPath()
      ctx.arc(p.x, p.y, r + 3.5, 0, TAU)
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, TAU)
    if (hollow) {
      ctx.fillStyle = A(col, 0.22 * core * a)
      ctx.fill()
      ctx.lineWidth = 1.6
      ctx.strokeStyle = A(col, core * a)
      ctx.stroke()
    } else {
      ctx.fillStyle = A(col, core * a)
      ctx.fill()
      blob(p.x - r * 0.3, p.y - r * 0.32, r * 0.75, 'rgba(255,255,255,', 0.38 * core * a)
    }
    if (ring) {
      ctx.lineWidth = 2.4
      ctx.strokeStyle = A(ring, ringA * a)
      ctx.beginPath()
      ctx.arc(p.x, p.y, r + 2.5, 0, TAU)
      ctx.stroke()
    }
    if (n.tasks > 0) {
      const sat = satellites(n.tasks, r, t, n.ph)
      const dr = Math.max(2, r * 0.16)
      for (const d of sat.dots) {
        ctx.globalCompositeOperation = add
        blob(p.x + d.dx, p.y + d.dy, dr * 3.2, col, 0.5 * a)
        ctx.globalCompositeOperation = 'source-over'
        ctx.fillStyle = A(light ? col : ink, 0.95 * a)
        ctx.beginPath()
        ctx.arc(p.x + d.dx, p.y + d.dy, dr, 0, TAU)
        ctx.fill()
      }
      if (sat.more > 0) {
        ctx.fillStyle = A(ink, 0.8 * a)
        ctx.font = `600 10px ${view.fontUi}`
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        ctx.fillText(`+${sat.more}`, p.x + r * 1.9 + 10, p.y + r * 1.9)
        ctx.textAlign = 'center'
        ctx.textBaseline = 'alphabetic'
      }
    }
    if (view.hoverId === n.id) {
      ctx.lineWidth = 1.5
      ctx.strokeStyle = A(ink, 0.9)
      ctx.beginPath()
      ctx.arc(p.x, p.y, r + 7, 0, TAU)
      ctx.stroke()
    }
    if (n.unread) {
      ctx.globalAlpha = Math.max(0, Math.min(1, a))
      ctx.beginPath()
      ctx.arc(p.x + r * 0.74, p.y - r * 0.74, Math.max(3.4, r * 0.3), 0, TAU)
      ctx.fillStyle = BLUE
      ctx.fill()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = bg
      ctx.stroke()
      ctx.globalAlpha = 1
    }
  }
  reap(M, el)
  return scr
}
