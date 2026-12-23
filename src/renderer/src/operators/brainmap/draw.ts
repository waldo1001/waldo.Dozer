import type { Palette } from '../../../../shared/themes'
import type { BrainZoom } from '../../brain/zoom'
import { MAP_H, MAP_W, radiusOf, shortTitle, strengthOf, type MapNode } from './layout'

/** Slice 211c (B8.3): where the map space lands on a canvas of `w` x `h` pixels, and the drawing itself. */
export interface MapView {
  w: number
  h: number
  zoom: BrainZoom
}

/** The map space fitted into the canvas, centred, then the zoom of the screen (`zoom.ts`). */
export function project(node: { x: number; y: number }, view: MapView): { x: number; y: number } {
  const s = Math.min(view.w / MAP_W, view.h / MAP_H)
  const bx = (view.w - MAP_W * s) / 2 + s * node.x
  const by = (view.h - MAP_H * s) / 2 + s * node.y
  return { x: view.zoom.ox + view.zoom.z * bx, y: view.zoom.oy + view.zoom.z * by }
}

/** The nodes in canvas pixels, for drawing and for the hit test. */
export function projected(nodes: readonly MapNode[], view: MapView): MapNode[] {
  return nodes.map((n) => ({ ...n, ...project(n, view) }))
}

export function drawMap(ctx: CanvasRenderingContext2D, nodes: readonly MapNode[], edges: readonly [string, string][], view: MapView, palette: Palette, dpr: number, now: number): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, view.w, view.h)
  const at = new Map(projected(nodes, view).map((n) => [n.file, n]))
  ctx.lineWidth = 1
  ctx.strokeStyle = palette.muted
  ctx.globalAlpha = 0.6
  ctx.beginPath()
  for (const [a, b] of edges) {
    const p = at.get(a)
    const q = at.get(b)
    if (!p || !q) continue
    ctx.moveTo(p.x, p.y)
    ctx.lineTo(q.x, q.y)
  }
  ctx.stroke()
  ctx.font = `11px ${palette.fontUi}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  for (const n of at.values()) {
    const r = radiusOf(n.chars)
    ctx.globalAlpha = strengthOf(n.changedAt, now)
    ctx.fillStyle = palette.accent
    ctx.beginPath()
    ctx.arc(n.x, n.y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = palette.text
    ctx.fillText(shortTitle(n.title), n.x, n.y + r + 4)
  }
  ctx.globalAlpha = 1
}
