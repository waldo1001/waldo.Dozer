import { describe, expect, it } from 'vitest'
import { PALETTES, type Palette } from '../src/shared/themes'

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
/** color-mix(in srgb, a p%, b): a straight mix of the sRGB channels. */
const mix = (a: string, p: number, b: string): string => {
  const [x, y] = [rgb(a), rgb(b)]
  return '#' + x.map((c, i) => Math.round(c * p + (y[i] as number) * (1 - p)).toString(16).padStart(2, '0')).join('')
}
const lum = (hex: string): number => {
  const [r, g, b] = rgb(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

const floorOf = (name: string): number => (name.startsWith('highContrast') ? 7 : 4.5)

function pairs(p: Palette): [string, string, string][] {
  const bubble = mix(p.accent, 0.18, p.bg)
  const skill = mix(p.toolSkill, 0.16, p.bg)
  const mcp = mix(p.toolMcp, 0.16, p.bg)
  const warnBg = mix(p.warn, 0.12, p.bg)
  const out: [string, string, string][] = []
  const add = (label: string, fg: string, bg: string): void => void out.push([label, fg, bg])
  const grounds: [string, string][] = [['bg', p.bg], ['sidebarBg', p.sidebarBg], ['surface', p.surface]]
  for (const [n, g] of [...grounds, ['bubble', bubble], ['toolSkill tint', skill], ['toolMcp tint', mcp], ['warn background', warnBg]] as [string, string][]) add(`text on ${n}`, p.text, g)
  for (const [n, g] of [...grounds, ['toolSkill tint', skill], ['toolMcp tint', mcp]] as [string, string][]) add(`muted on ${n}`, p.muted, g)
  for (const key of ['ok', 'failed', 'warn', 'accent'] as const) for (const [n, g] of grounds) add(`${key} on ${n}`, p[key], g)
  add('warn on warn background', p.warn, warnBg)
  for (const key of ['accent', 'failed', 'warn'] as const) add(`bg on ${key}`, p.bg, p[key])
  add('text on ok 18%', p.text, mix(p.ok, 0.18, p.bg))
  add('text on failed 18%', p.text, mix(p.failed, 0.18, p.bg))
  add('text on warn 16%', p.text, mix(p.warn, 0.16, p.bg))
  add('muted on warn 16%', p.muted, mix(p.warn, 0.16, p.bg))
  for (const [k, v] of Object.entries(p.code)) add(`code ${k} on bg`, v, p.bg)
  return out
}

describe('theme contrast (slice 37a/37b B4)', () => {
  it('computes WCAG contrast correctly', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrast('#ad4b29', '#faf9f5')).toBeGreaterThan(5.2)
  })

  it('37b: all 15 palettes are covered, 7:1 for both high-contrast ones and 4.5:1 for the rest', () => {
    expect(Object.keys(PALETTES).sort()).toEqual(
      ['light', 'dark', 'claudeLight', 'claudeDark', 'highContrastLight', 'highContrastDark', 'nightShift', 'solarizedLight', 'solarizedDark', 'nord', 'dracula', 'matrix', 'eighties', 'tomorrow', 'ifacto'].sort()
    )
    expect(floorOf('highContrastLight')).toBe(7)
    expect(floorOf('highContrastDark')).toBe(7)
    expect(floorOf('matrix')).toBe(4.5)
    // Every palette has all B4 pairs: 7 + 5 + 12 + 1 + 3 + 4 + 7 = 39.
    for (const [name, palette] of Object.entries(PALETTES)) expect(pairs(palette), name).toHaveLength(39)
  })

  for (const [name, palette] of Object.entries(PALETTES)) {
    it(`every pair of ${name} is at least its floor`, () => {
      const floor = floorOf(name)
      const failures = pairs(palette)
        .map(([label, fg, bg]) => ({ label, value: contrast(fg, bg) }))
        .filter((r) => r.value < floor)
        .map((r) => `${name}: ${r.label} is ${r.value.toFixed(2)}:1, floor ${floor}`)
      expect(failures).toEqual([])
    })
  }
})
