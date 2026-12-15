import { describe, expect, it } from 'vitest'
import { applyZoom, centred, clampZoom, detailLevel, initialZoom, panBy, wheelFactor, zoomAt, zoomLabel } from '../src/renderer/src/brain/lenses/planets/zoom'

describe('brain zoom (slice 105a B2, B3.1)', () => {
  it('clampZoom keeps z in 1..6 and the offset inside the zoomed brain', () => {
    expect(clampZoom({ z: 8, ox: 5, oy: 5 }, 1000, 600)).toEqual({ z: 6, ox: 0, oy: 0 })
    expect(clampZoom({ z: 0.5, ox: -10, oy: 0 }, 1000, 600)).toEqual({ z: 1, ox: 0, oy: 0 })
    expect(clampZoom({ z: 2, ox: -1500, oy: -700 }, 1000, 600)).toEqual({ z: 2, ox: -1000, oy: -600 })
  })
  it('zoomAt keeps the point (250,150) under the pointer', () => {
    expect(zoomAt(initialZoom, 2, 250, 150, 1000, 600)).toEqual({ z: 2, ox: -250, oy: -150 })
  })
  it('zooming out ends at the fit', () => {
    expect(zoomAt({ z: 2, ox: -250, oy: -150 }, 0.5, 400, 400, 1000, 600)).toEqual({ z: 1, ox: 0, oy: 0 })
  })
  it('panBy moves and clamps; at 100% it does nothing', () => {
    expect(panBy({ z: 2, ox: -500, oy: -300 }, 100, -50, 1000, 600)).toEqual({ z: 2, ox: -400, oy: -350 })
    expect(panBy(initialZoom, 30, 30, 1000, 600)).toEqual(initialZoom)
  })
  it('centred zooms around the middle', () => {
    expect(centred(2, 1000, 600)).toEqual({ z: 2, ox: -500, oy: -300 })
  })
  it('wheelFactor is exp(-deltaY * 0.01)', () => {
    expect(wheelFactor(-100)).toBeCloseTo(Math.E, 10)
    expect(wheelFactor(0)).toBe(1)
  })
  it('detailLevel steps at 1.5, 2.5 and 4', () => {
    const levels = [1, 1.49, 1.5, 2.49, 2.5, 3.99, 4, 6].map(detailLevel)
    expect(levels).toEqual([0, 0, 1, 1, 2, 2, 3, 3])
  })
  it('zoomLabel rounds the percent', () => {
    expect(zoomLabel(1)).toBe('100%')
    expect(zoomLabel(1.5625)).toBe('156%')
  })
  it('applyZoom is one affine step; f and d stay', () => {
    expect(applyZoom({ x: 10, y: 20, s: 1, f: 0.5, d: 3 }, { z: 2, ox: -5, oy: -6 })).toEqual({ x: 15, y: 34, s: 2, f: 0.5, d: 3 })
  })
})
