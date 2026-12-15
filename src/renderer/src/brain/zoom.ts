/**
 * Slice 105a B2, B3.1: the zoom of the Agents screen. One affine step after the projection: `x' = ox + z*x`, `y' = oy + z*y`,
 * `s' = s*z`. Pure, so the numbers are tested without a DOM.
 */

export interface BrainZoom {
  z: number
  ox: number
  oy: number
}

export const ZOOM_MIN = 1
export const ZOOM_MAX = 6
/** The `+` and `−` buttons (P13). */
export const ZOOM_STEP = 1.25
/** Wheel and pinch: `exp(-deltaY * WHEEL_K)` (P13). */
export const WHEEL_K = 0.01
/** A drag under this many px is still a click (P17). */
export const DRAG_CLICK_PX = 4
export const DETAIL_TITLE = 1.5
export const DETAIL_META = 2.5
export const DETAIL_TEXT = 4

export const initialZoom: BrainZoom = { z: 1, ox: 0, oy: 0 }

/** `+ 0` turns a `-0` into `0`, so equality checks and CSS strings stay clean. */
const norm = (n: number): number => n + 0

/** `z` into 1..6 and, in 2D, the offset so the zoomed brain still covers the stage: `ox` in `[w*(1-z), 0]`, `oy` in `[h*(1-z), 0]`. */
export function clampZoom(v: BrainZoom, w: number, h: number): BrainZoom {
  const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.z))
  return { z, ox: norm(Math.min(0, Math.max(w * (1 - z), v.ox))), oy: norm(Math.min(0, Math.max(h * (1 - z), v.oy))) }
}

/** 3D: always centred, no pan (P9). */
export function centred(z: number, w: number, h: number): BrainZoom {
  const zz = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z))
  return { z: zz, ox: norm((w / 2) * (1 - zz)), oy: norm((h / 2) * (1 - zz)) }
}

/** Zoom by `factor` keeping the base point under `(px, py)` fixed: `b = (p - o) / z`, `o' = p - z' * b`. */
export function zoomAt(v: BrainZoom, factor: number, px: number, py: number, w: number, h: number): BrainZoom {
  const z2 = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.z * factor))
  const bx = (px - v.ox) / v.z
  const by = (py - v.oy) / v.z
  return clampZoom({ z: z2, ox: px - z2 * bx, oy: py - z2 * by }, w, h)
}

export function panBy(v: BrainZoom, dx: number, dy: number, w: number, h: number): BrainZoom {
  return clampZoom({ z: v.z, ox: v.ox + dx, oy: v.oy + dy }, w, h)
}

export function wheelFactor(deltaY: number): number {
  return Math.exp(-deltaY * WHEEL_K)
}

/** P3: 0 below 1.5, 1 from 1.5, 2 from 2.5, 3 from 4. */
export function detailLevel(z: number): 0 | 1 | 2 | 3 {
  if (z >= DETAIL_TEXT) return 3
  if (z >= DETAIL_META) return 2
  if (z >= DETAIL_TITLE) return 1
  return 0
}

export function zoomLabel(z: number): string {
  return `${Math.round(z * 100)}%`
}

export function applyZoom<T extends { x: number; y: number; s: number }>(p: T, v: BrainZoom): T {
  return { ...p, x: v.ox + v.z * p.x, y: v.oy + v.z * p.y, s: p.s * v.z }
}
