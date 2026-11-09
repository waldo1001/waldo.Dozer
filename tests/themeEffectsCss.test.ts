import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..', 'src', 'renderer', 'src', 'theme')
const css = readFileSync(join(ROOT, 'effects.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const blocks = (text: string): { selector: string; body: string }[] =>
  [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] as string).trim(), body: m[2] as string }))
const rules = blocks(css)
const GLOW_TARGETS = ['.screen h1', '.home h1', '.card h3', '.sidebar', '.button.primary']
const withShadow = (glow: string) => rules.filter((r) => r.selector.includes(`data-fx-glow='${glow}'`) && /text-shadow/.test(r.body))
/** The one allowed `text-shadow: none`: the test-copy banner, which inherits the sidebar glow and must keep reading plainly (spec: out of scope). */
const isBannerReset = (r: { selector: string; body: string }): boolean =>
  /text-shadow:\s*none\s*;?\s*$/.test(r.body.trim()) && r.selector.split(',').every((s) => /^html\[data-fx-glow='[a-z]+'\] \.test-copy-banner$/.test(s.trim()))
/** The glow rules of a theme: every text-shadow rule except the banner reset, which is recognised only by its exact shape. */
const glowRules = (glow: string) => withShadow(glow).filter((r) => !isBannerReset(r))

describe('theme effects CSS (slice 37b B14)', () => {
  it('1. effects.css exists and holds rules', () => {
    expect(rules.length).toBeGreaterThan(3)
  })

  it('2. no selector with text-shadow contains .chat', () => {
    const shadowed = rules.filter((r) => /text-shadow/.test(r.body))
    expect(shadowed.length).toBeGreaterThan(0)
    expect(shadowed.filter((r) => r.selector.includes('.chat')).map((r) => r.selector)).toEqual([])
  })

  it('3. no animation and no @keyframes (motion is slice 37c)', () => {
    expect(css).not.toMatch(/animation/)
    expect(css).not.toMatch(/@keyframes/)
    expect(css).not.toMatch(/transition/)
  })

  it('4. glow soft (matrix and 80s today): the 6px / 60 % glow on every B14 target', () => {
    const selectors = glowRules('soft').flatMap((r) => r.selector.split(','))
    for (const target of GLOW_TARGETS) expect(selectors.some((s) => s.includes("data-fx-glow='soft'") && s.trim().endsWith(target)), target).toBe(true)
    expect(glowRules('soft').every((r) => /text-shadow:\s*0 0 6px color-mix\(in srgb, var\(--accent\) 60%, transparent\)/.test(r.body))).toBe(true)
  })

  it('5. glow wide (tomorrow today): 8px / 45 % glow; glass cards; no backdrop-filter', () => {
    const glow = glowRules('wide')
    const selectors = glow.flatMap((r) => r.selector.split(','))
    for (const target of GLOW_TARGETS) expect(selectors.some((s) => s.trim().endsWith(target)), target).toBe(true)
    expect(glow.every((r) => /text-shadow:\s*0 0 8px color-mix\(in srgb, var\(--accent\) 45%, transparent\)/.test(r.body))).toBe(true)
    const glass = rules.find((r) => r.selector.includes("data-fx-glass='on'") && r.selector.trim().endsWith('.card') && /background/.test(r.body))
    expect(glass?.body).toMatch(/background:\s*color-mix\(in srgb, var\(--surface\) 70%, transparent\)/)
    expect(glass?.body).toMatch(/border-color:\s*color-mix\(in srgb, var\(--accent\) 25%, transparent\)/)
    expect(css).not.toMatch(/backdrop-filter/)
  })

  it('6. scanlines: body::after, fixed, whole window, pointer-events none, z-index 9000', () => {
    const rule = rules.find((r) => r.selector.includes("data-fx-scanlines='on'") && r.selector.includes('body::after'))
    expect(rule?.body).toMatch(/position:\s*fixed/)
    expect(rule?.body).toMatch(/inset:\s*0/)
    expect(rule?.body).toMatch(/pointer-events:\s*none/)
    expect(rule?.body).toMatch(/z-index:\s*9000/)
    expect(rule?.body).toContain('repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.1) 0 1px, transparent 1px 3px)')
  })

  it('6b. the test-copy banner keeps no glow with either glow, and no other rule hides one with none', () => {
    const resets = rules.filter(isBannerReset)
    expect(resets.map((r) => r.selector.split(',').map((s) => s.trim()))).toEqual([
      ["html[data-fx-glow='soft'] .test-copy-banner", "html[data-fx-glow='wide'] .test-copy-banner"]
    ])
    // Any other `text-shadow: none` would silence a glow on another selector: only the banner may.
    const nones = rules.filter((r) => /text-shadow:\s*none/.test(r.body))
    expect(nones.every(isBannerReset)).toBe(true)
    expect(nones).toHaveLength(1)
  })

  it('7. every rule is scoped by html[data-fx-...] and none by a theme id', () => {
    for (const r of rules) for (const s of r.selector.split(',')) expect(s.trim(), s).toMatch(/^html\[data-fx-[a-z]+='[a-z]+'\]/)
    expect(css).not.toContain('data-theme')
  })

  it('8. runtime.ts imports effects.css (the B5 sheet is loaded at app start)', () => {
    expect(readFileSync(join(ROOT, 'runtime.ts'), 'utf8')).toMatch(/import ['"]\.\/effects\.css['"]/)
  })
})
