import { describe, expect, it } from 'vitest'
import { fitPage } from '../src/shared/browser'

// Slice 120a, B1: the page is 1280 CSS px wide, zoomed to the frame's width; its height follows the frame (400 to 1600).

describe('fitPage (T1 to T4)', () => {
  it('T1: the height follows the frame at zoom width / 1280', () => {
    expect(fitPage(640, 500)).toEqual({ width: 640, height: 500, zoom: 0.5, pageHeight: 1000 })
    expect(fitPage(1280, 800)).toEqual({ width: 1280, height: 800, zoom: 1, pageHeight: 800 })
  })
  it('T2: a page taller than 1600 is 1600 high at full width; the strip below stays empty', () => {
    expect(fitPage(320, 1000)).toEqual({ width: 320, height: 400, zoom: 0.25, pageHeight: 1600 })
  })
  it('T3: a page lower than 400 zooms by height: 1280x400, the strip at the right stays empty', () => {
    expect(fitPage(1600, 300)).toEqual({ width: 960, height: 300, zoom: 0.75, pageHeight: 400 })
  })
  it('T4: a zoom under 0.25 (by width or by height) and a frame that is not a number give null', () => {
    expect(fitPage(319, 900)).toBeNull()
    expect(fitPage(2000, 99)).toBeNull()
    expect(fitPage(Number.NaN, 500)).toBeNull()
    expect(fitPage(500, Number.NaN)).toBeNull()
  })
})
