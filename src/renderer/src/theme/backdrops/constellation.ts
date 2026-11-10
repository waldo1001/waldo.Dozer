import type { CanvasBackdropSpec } from './canvasLoop'

/** Slice 58d B27: a point and its velocity in pixels per frame (the speed, `hypot(vx, vy)`, is at most 0.3). */
export interface Point {
  x: number
  y: number
  vx: number
  vy: number
}

const MAX_POINTS = 80
const MAX_SPEED = 0.3
const LINK = 120

export function pointCount(width: number, height: number): number {
  return Math.min(MAX_POINTS, Math.round((width * height) / 12000))
}

export function seedPoints(count: number, width: number, height: number, random: () => number): Point[] {
  return Array.from({ length: count }, () => {
    const x = random() * width
    const y = random() * height
    const angle = random() * Math.PI * 2
    const speed = random() * MAX_SPEED
    return { x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed }
  })
}

/** Moves every point by its velocity; a point that would leave 0..w or 0..h stays on the edge and turns around. Pure; the input is not changed. */
export function stepPoints(points: readonly Point[], width: number, height: number): Point[] {
  return points.map((p) => {
    let { x, y, vx, vy } = p
    x += vx
    y += vy
    if (x < 0 || x > width) {
      x = x < 0 ? 0 : width
      vx = -vx
    }
    if (y < 0 || y > height) {
      y = y < 0 ? 0 : height
      vy = -vy
    }
    return { x, y, vx, vy }
  })
}

export const constellationSpec: CanvasBackdropSpec<Point[]> = {
  frameMs: 66,
  stillSteps: 0,
  init: (w, h, random) => seedPoints(pointCount(w, h), w, h, random),
  step: (points, w, h) => stepPoints(points, w, h),
  draw(ctx, points, w, h, palette) {
    ctx.clearRect(0, 0, w, h)
    ctx.strokeStyle = palette.accent
    ctx.lineWidth = 1
    for (let i = 0; i < points.length; i++) {
      const a = points[i] as Point
      for (let j = i + 1; j < points.length; j++) {
        const b = points[j] as Point
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        if (d >= LINK) continue
        ctx.globalAlpha = (1 - d / LINK) * 0.6
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
      }
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = palette.text
    for (const p of points) ctx.fillRect(p.x - 1, p.y - 1, 2, 2)
  }
}
