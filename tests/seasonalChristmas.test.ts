import { describe, expect, it } from 'vitest'
import { SEASON_ART, availablePacks } from '../src/renderer/src/seasonal/packs'
import { blossomsSpec, pepernotenSpec, snowSpec, sparklesSpec, snowColour } from '../src/renderer/src/seasonal/canvas'

// Slice 165a B4, B7: the Christmas pack and the canvas specs.
function seeded(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('christmas pack (slice 165a)', () => {
  it('165a registers only christmas', () => {
    expect(availablePacks()).toContain('christmas')
    expect(SEASON_ART.christmas?.snowCap).toBe(true)
    expect(SEASON_ART.christmas?.edge).toEqual({ kind: 'lights', colors: ['#f3e6c4', '#3f8f8b', '#4f7cac', '#d97757'] })
    expect(SEASON_ART.christmas?.symbolMotion).toBe('season-spin')
  })

  it('snow: 60 flakes on a big area, one step moves every flake down, a flake below the bottom restarts above the top', () => {
    const state = snowSpec.init(1000, 900, () => 0.5)
    expect(state.flakes).toHaveLength(60)
    const next = snowSpec.step(state, 1000, 900, () => 0.5)
    next.flakes.forEach((f, i) => expect(f.y).toBeGreaterThan(state.flakes[i]?.y ?? 0))
    const low = snowSpec.init(1000, 900, seeded(1))
    const first = low.flakes[0]
    if (!first) throw new Error('no flake')
    first.y = 901
    const after = snowSpec.step(low, 1000, 900, seeded(2))
    expect(after.flakes[0]?.y).toBeLessThan(0)
  })

  it('snow count is capped and scales with the area', () => {
    expect(snowSpec.init(300, 300, seeded(3)).flakes).toHaveLength(10)
    expect(snowSpec.frameMs).toBe(66)
    expect(snowSpec.stillSteps).toBe(0)
  })

  it('the other specs size their field as specified', () => {
    expect(sparklesSpec.init(1000, 1000, seeded(4)).stars).toHaveLength(24)
    expect(blossomsSpec.init(1000, 1000, seeded(5)).petals).toHaveLength(16)
    expect(pepernotenSpec.init(1000, 1000, seeded(6)).nuts).toHaveLength(14)
  })

  it('every mask carries no colour', () => {
    for (const art of Object.values(SEASON_ART)) {
      if (!art) continue
      const masks = [art.symbolMask, decodeURIComponent(art.symbolMask)]
      for (const mask of masks) expect(mask).not.toMatch(/#|rgb|hsl|white|black/i)
      expect(art.symbolMask.startsWith('data:image/svg+xml,')).toBe(true)
    }
  })

  it('snowColour is champagne on a dark background and the text colour on a light one', () => {
    expect(snowColour({ bg: '#1e2024', text: '#e6e8eb' }, 'snow')).toBe('#f4f1ea')
    expect(snowColour({ bg: '#1e2024', text: '#e6e8eb' }, 'sparkles')).toBe('#f3e6c4')
    expect(snowColour({ bg: '#f7f8fa', text: '#1f2328' }, 'snow')).toBe('#1f2328')
  })
})
