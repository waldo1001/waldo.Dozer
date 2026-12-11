import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SEASON_ART, availablePacks } from '../src/renderer/src/seasonal/packs'
import { blossomsSpec, pepernotenSpec } from '../src/renderer/src/seasonal/canvas'
import { DOCK_PACKS } from '../src/main/seasonal/dockPacks'
import { SEASONAL_PACK_IDS } from '../src/shared/seasonal'

// Slice 165d: Sinterklaas, Easter and Halloween complete the five packs.
describe('the other three packs (slice 165d)', () => {
  it('availablePacks() holds all five in calendar order, and DOCK_PACKS too', () => {
    expect(availablePacks()).toEqual(['easter', 'halloween', 'sinterklaas', 'christmas', 'newyear'])
    expect([...DOCK_PACKS].sort()).toEqual([...SEASONAL_PACK_IDS].sort())
  })

  it('halloween: no backdrop (the theme keeps its own), the spider thread on the edge, the bobbing spider', () => {
    const art = SEASON_ART.halloween
    expect(art?.backdrop).toBeNull()
    expect(art?.edge).toEqual({ kind: 'thread' })
    expect(art?.symbolMotion).toBe('season-bob')
    expect(art?.snowCap).toBe(false)
  })

  it('sinterklaas: pepernoten backdrop, no edge, wobbling staff, no snow cap', () => {
    const art = SEASON_ART.sinterklaas
    expect(art?.backdrop).toBe(pepernotenSpec)
    expect(art?.edge).toBeNull()
    expect(art?.symbolMotion).toBe('season-wobble')
    expect(art?.snowCap).toBe(false)
  })

  it('easter: blossoms backdrop, no edge, wobbling egg, no snow cap', () => {
    const art = SEASON_ART.easter
    expect(art?.backdrop).toBe(blossomsSpec)
    expect(art?.edge).toBeNull()
    expect(art?.symbolMotion).toBe('season-wobble')
    expect(art?.snowCap).toBe(false)
  })

  it('the mark objects use the mockup colours', () => {
    const html = (id: 'sinterklaas' | 'easter' | 'halloween'): string => {
      const art = SEASON_ART[id]
      if (!art) throw new Error(`no art for ${id}`)
      return renderToStaticMarkup(createElement(art.MarkObject)).toLowerCase()
    }
    expect(html('sinterklaas')).toContain('#b8323a')
    expect(html('sinterklaas')).toContain('#e9c46a')
    expect(html('easter')).toContain('#a8d5c2')
    expect(html('easter')).toContain('#f4b6c2')
    expect(html('halloween')).toContain('#d9772b')
    expect(html('halloween')).toContain('#5b7a3a')
  })

  it('every mark object stays inside the 38 px strip: its box top is at or below -9 against the mark (at 10 px) and its bottom above 38', () => {
    for (const id of ['sinterklaas', 'easter', 'halloween'] as const) {
      const art = SEASON_ART[id]
      if (!art) throw new Error(`no art for ${id}`)
      const html = renderToStaticMarkup(createElement(art.MarkObject))
      const top = Number(/top:(-?\d+(?:\.\d+)?)px/.exec(html)?.[1])
      const height = Number(/height:(\d+(?:\.\d+)?)px/.exec(html)?.[1])
      expect(top + 10).toBeGreaterThanOrEqual(0)
      expect(top + 10 + height).toBeLessThanOrEqual(38)
    }
  })

  it('symbol masks are data URLs without any colour', () => {
    for (const id of ['sinterklaas', 'easter', 'halloween'] as const) {
      const mask = decodeURIComponent(SEASON_ART[id]?.symbolMask ?? '').toLowerCase()
      expect(mask.startsWith('data:image/svg+xml,')).toBe(true)
      expect(mask).not.toMatch(/#|rgb|hsl|white|black/)
    }
  })
})
