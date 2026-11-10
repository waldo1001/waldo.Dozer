import type { CanvasBackdropSpec } from './canvasLoop'

/** Slice 58d B27: a star at depth z (0.02 near .. 1 far) and a direction x, y in -1..1. */
export interface Star {
  x: number
  y: number
  z: number
}

const Z_MIN = 0.02
const Z_STEP = 0.004
const MAX_STARS = 400

export function starCount(width: number, height: number): number {
  return Math.min(MAX_STARS, Math.round((width * height) / 5000))
}

export function seedStars(count: number, random: () => number): Star[] {
  return Array.from({ length: count }, () => ({ x: random() * 2 - 1, y: random() * 2 - 1, z: Z_MIN + random() * (1 - Z_MIN) }))
}

/** Every star comes one step closer (z - 0.004). One that reaches z <= 0.02 restarts at z = 1 with a new x and y. Pure; the input is not changed. */
export function stepStars(stars: readonly Star[], random: () => number): Star[] {
  return stars.map((s) => {
    const z = s.z - Z_STEP
    return z <= Z_MIN ? { x: random() * 2 - 1, y: random() * 2 - 1, z: 1 } : { x: s.x, y: s.y, z }
  })
}

export const starfieldSpec: CanvasBackdropSpec<Star[]> = {
  frameMs: 66,
  stillSteps: 0,
  init: (w, h, random) => seedStars(starCount(w, h), random),
  step: (stars, _w, _h, random) => stepStars(stars, random),
  draw(ctx, stars, w, h, palette) {
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = palette.text
    for (const s of stars) {
      const px = w / 2 + (s.x / s.z) * (w / 2)
      const py = h / 2 + (s.y / s.z) * (h / 2)
      if (px < 0 || px > w || py < 0 || py > h) continue
      ctx.beginPath()
      ctx.arc(px, py, (1 - s.z) * 1.5 + 0.5, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}
