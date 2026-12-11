import type { Palette } from '../../../shared/themes'
import type { CanvasBackdropSpec } from '../theme/backdrops/canvasLoop'

/**
 * Slice 165a B7: the backdrops of the holiday packs, run by `startCanvasBackdrop` like the theme backdrops. All `frameMs: 66`, `stillSteps: 0`
 * (the first state is painted once while moving effects are off). The colours here are art, like the mark's: they are TypeScript, not CSS.
 */
type Random = () => number
type Tint = Pick<Palette, 'bg' | 'text'>

const between = (random: Random, low: number, high: number): number => low + random() * (high - low)

/** Relative luminance (WCAG) of a `#rgb` or `#rrggbb` colour; null for anything else. */
export function luminance(colour: string): number | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour.trim())?.[1]
  if (!hex) return null
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(full.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** True when the palette's background is dark (luminance at most 0.5); an unreadable colour counts as dark. */
export function isDarkBackground(bg: string): boolean {
  return (luminance(bg) ?? 0) <= 0.5
}

/** Snow and sparkles are champagne on a dark background and the theme's text colour on a light one, so they show on both. */
export function snowColour(palette: Tint, kind: 'snow' | 'sparkles'): string {
  if (!isDarkBackground(palette.bg)) return palette.text
  return kind === 'snow' ? '#f4f1ea' : '#f3e6c4'
}

function withAlpha(ctx: CanvasRenderingContext2D, alpha: number, paint: () => void): void {
  ctx.globalAlpha = alpha
  paint()
  ctx.globalAlpha = 1
}

// ---- snow ----

export interface Flake {
  x: number
  y: number
  r: number
  alpha: number
  fall: number
  phase: number
}
export interface SnowState {
  t: number
  flakes: Flake[]
}

export const snowSpec: CanvasBackdropSpec<SnowState> = {
  frameMs: 66,
  stillSteps: 0,
  init(w, h, random) {
    const count = Math.min(60, Math.round((w * h) / 9000))
    return {
      t: 0,
      flakes: Array.from({ length: count }, () => ({
        x: random() * w,
        y: random() * h,
        r: between(random, 1, 2.8),
        alpha: between(random, 0.25, 0.6),
        fall: between(random, 0.35, 0.8),
        phase: random() * Math.PI * 2
      }))
    }
  },
  step(state, w, h, random) {
    const t = state.t + 1
    return {
      t,
      flakes: state.flakes.map((f) => {
        const y = f.y + f.fall
        if (y > h) return { ...f, x: random() * w, y: -f.r }
        return { ...f, y, x: f.x + Math.sin(t / 30 + f.phase) * 0.25 }
      })
    }
  },
  draw(ctx, state, w, h, palette) {
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = snowColour(palette, 'snow')
    for (const f of state.flakes) {
      withAlpha(ctx, f.alpha, () => {
        ctx.beginPath()
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
        ctx.fill()
      })
    }
  }
}

// ---- sparkles ----

export interface Star {
  x: number
  y: number
  size: number
  phase: number
}
export interface SparkleState {
  t: number
  stars: Star[]
}

/** A four-point star: the mockup's eight-corner path. */
function fourPoint(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.beginPath()
  ctx.moveTo(x, y - s)
  ctx.lineTo(x + s * 0.25, y - s * 0.25)
  ctx.lineTo(x + s, y)
  ctx.lineTo(x + s * 0.25, y + s * 0.25)
  ctx.lineTo(x, y + s)
  ctx.lineTo(x - s * 0.25, y + s * 0.25)
  ctx.lineTo(x - s, y)
  ctx.lineTo(x - s * 0.25, y - s * 0.25)
  ctx.closePath()
  ctx.fill()
}

export const sparklesSpec: CanvasBackdropSpec<SparkleState> = {
  frameMs: 66,
  stillSteps: 0,
  init(w, h, random) {
    const count = Math.min(24, Math.round((w * h) / 20000))
    return { t: 0, stars: Array.from({ length: count }, () => ({ x: random() * w, y: random() * h, size: between(random, 2, 6), phase: random() * Math.PI * 2 })) }
  },
  // The stars do not move; only the clock for their twinkle does.
  step: (state) => ({ t: state.t + 1, stars: state.stars }),
  draw(ctx, state, w, h, palette) {
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = snowColour(palette, 'sparkles')
    for (const s of state.stars) withAlpha(ctx, (0.5 + 0.5 * Math.sin(state.t / 8 + s.phase)) * 0.55, () => fourPoint(ctx, s.x, s.y, s.size))
  }
}

// ---- blossoms ----

export interface Petal {
  x: number
  y: number
  alpha: number
  fall: number
  angle: number
  turn: number
  phase: number
}
export interface BlossomState {
  t: number
  petals: Petal[]
}

export const blossomsSpec: CanvasBackdropSpec<BlossomState> = {
  frameMs: 66,
  stillSteps: 0,
  init(w, h, random) {
    const count = Math.min(16, Math.round((w * h) / 18000))
    return {
      t: 0,
      petals: Array.from({ length: count }, () => ({
        x: random() * w,
        y: random() * h,
        alpha: between(random, 0.35, 0.65),
        fall: between(random, 0.3, 0.55),
        angle: random() * Math.PI * 2,
        turn: between(random, 0.004, 0.012),
        phase: random() * Math.PI * 2
      }))
    }
  },
  step(state, w, h, random) {
    const t = state.t + 1
    return {
      t,
      petals: state.petals.map((p) => {
        const y = p.y + p.fall
        if (y > h) return { ...p, x: random() * w, y: -4 }
        return { ...p, y, x: p.x + Math.sin(t / 22 + p.phase) * 0.35, angle: p.angle + p.turn }
      })
    }
  },
  draw(ctx, state, w, h) {
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = '#f4b6c2'
    for (const p of state.petals) {
      withAlpha(ctx, p.alpha, () => {
        ctx.beginPath()
        ctx.ellipse(p.x, p.y, 3.5, 2, p.angle, 0, Math.PI * 2)
        ctx.fill()
      })
    }
  }
}

// ---- pepernoten ----

export interface Nut {
  x: number
  y: number
  r: number
  alpha: number
  fall: number
}
export interface NutState {
  nuts: Nut[]
}

export const pepernotenSpec: CanvasBackdropSpec<NutState> = {
  frameMs: 66,
  stillSteps: 0,
  init(w, h, random) {
    const count = Math.min(14, Math.round((w * h) / 20000))
    return {
      nuts: Array.from({ length: count }, () => ({ x: random() * w, y: random() * h, r: between(random, 2.2, 3.2), alpha: between(random, 0.35, 0.6), fall: between(random, 0.5, 0.9) }))
    }
  },
  step(state, w, h, random) {
    return { nuts: state.nuts.map((n) => (n.y + n.fall > h ? { ...n, x: random() * w, y: -n.r } : { ...n, y: n.y + n.fall })) }
  },
  draw(ctx, state, w, h) {
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = '#a06e46'
    for (const n of state.nuts) {
      withAlpha(ctx, n.alpha, () => {
        ctx.beginPath()
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2)
        ctx.fill()
      })
    }
  }
}

/** A data URL of an SVG that carries no colour: used as a CSS mask, where only its shape counts. `body` may use `currentColor` and no other paint. */
export function svgMaskUrl(viewBox: string, body: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="24" height="24">${body}</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
