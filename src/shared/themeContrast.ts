/**
 * Slice 58b (B23, decisions 226, 513-538): the contrast math and the 39 colour pairs of a palette, moved out of `tests/themeContrast.test.ts`
 * so the theme editor can check an accent override against the same floors. Pure; imported by the renderer and the tests.
 */
import { applyRecipe, type ThemeRecipe } from './themeRecipe'
import { resolvePalette, type Palette } from './themes'

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb

/** color-mix(in srgb, a p%, b): a straight mix of the sRGB channels. */
export const mix = (a: string, p: number, b: string): string => {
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

/** WCAG contrast ratio of two `#rrggbb` colours. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** The 39 pairs a palette must keep (decision 226): label, foreground, background. Same order as the test always had. */
export function contrastPairs(p: Palette): [label: string, fg: string, bg: string][] {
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

/** A base that follows macOS resolves to two palettes (P5): the accent must pass on both. */
const FOLLOWS_MACOS: readonly string[] = ['system', 'claude', 'high-contrast']

export type AccentCheck = { ok: true; lowest: number } | { ok: false; label: string; ratio: number; floor: number }

/**
 * P5, P6: every pair of `contrastPairs` on `applyRecipe(palette, recipe)` for each palette the base resolves to; the floor is 7 on
 * `high-contrast`, else 4.5. The first failing pair (in palette order, then pair order) is returned; otherwise the lowest ratio.
 */
export function checkAccent(recipe: ThemeRecipe): AccentCheck {
  const floor = recipe.base === 'high-contrast' ? 7 : 4.5
  const palettes = (FOLLOWS_MACOS.includes(recipe.base) ? [false, true] : [false]).map((dark) => applyRecipe(resolvePalette(recipe.base, dark), recipe))
  let lowest = Infinity
  for (const palette of palettes) {
    for (const [label, fg, bg] of contrastPairs(palette)) {
      const ratio = contrast(fg, bg)
      if (ratio < floor) return { ok: false, label, ratio, floor }
      lowest = Math.min(lowest, ratio)
    }
  }
  return { ok: true, lowest }
}
