import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SEASON_ART, availablePacks } from '../src/renderer/src/seasonal/packs'
import { sparklesSpec } from '../src/renderer/src/seasonal/canvas'

// Slice 165b B4: the New Year pack (party hat, champagne lights, sparkles, no gold near warning yellow, P14).
function seeded(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('newyear pack (slice 165b)', () => {
  it('is registered in calendar order (165d added the other three)', () => {
    expect(availablePacks()).toEqual(['easter', 'halloween', 'sinterklaas', 'christmas', 'newyear'])
    expect(SEASON_ART.newyear).toBeDefined()
  })

  it('edge: champagne, accent and blue lights, and no gold or warning yellow (P14)', () => {
    const edge = SEASON_ART.newyear?.edge
    if (!edge || edge.kind !== 'lights') throw new Error('no lights')
    for (const colour of edge.colors) {
      expect(colour.toLowerCase()).not.toBe('#e9c46a')
      expect(colour.toLowerCase()).not.toBe('#e3b341')
    }
    expect(edge).toEqual({ kind: 'lights', colors: ['#f3e6c4', 'var(--accent)', '#f3e6c4', '#4f7cac'] })
  })

  it('the party hat object carries no gold either', () => {
    const art = SEASON_ART.newyear
    if (!art) throw new Error('no art')
    const html = renderToStaticMarkup(createElement(art.MarkObject)).toLowerCase()
    expect(html).toContain('#4f7cac')
    expect(html).toContain('#f3e6c4')
    expect(html).not.toContain('#e9c46a')
    expect(html).not.toContain('#e3b341')
  })

  it('backdrop is the sparkles spec: 24 stars on a big area, a step leaves x and y unchanged', () => {
    const art = SEASON_ART.newyear
    expect(art?.backdrop).toBe(sparklesSpec)
    const state = sparklesSpec.init(1000, 1000, seeded(7))
    expect(state.stars).toHaveLength(24)
    const before = state.stars.map((s) => [s.x, s.y])
    const next = sparklesSpec.step(state, 1000, 1000, seeded(8))
    expect(next.stars.map((s) => [s.x, s.y])).toEqual(before)
  })

  it('symbol, motion and snow cap', () => {
    const art = SEASON_ART.newyear
    expect(art?.symbolMotion).toBe('season-pulse')
    expect(art?.snowCap).toBe(false)
    expect(art?.symbolMask.startsWith('data:image/svg+xml,')).toBe(true)
  })
})
