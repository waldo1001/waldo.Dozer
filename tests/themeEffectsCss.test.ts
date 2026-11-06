import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..', 'src', 'renderer', 'src', 'theme')
const css = readFileSync(join(ROOT, 'effects.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const blocks = (text: string): { selector: string; body: string }[] =>
  [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] as string).trim(), body: m[2] as string }))
const rules = blocks(css)
const GLOW_TARGETS = ['.screen h1', '.home h1', '.card h3', '.sidebar', '.button.primary']
const withShadow = (theme: string) => rules.filter((r) => r.selector.includes(`data-theme='${theme}'`) && /text-shadow/.test(r.body))
/** The one allowed `text-shadow: none`: the test-copy banner, which inherits the sidebar glow and must keep reading plainly (spec: out of scope). */
const isBannerReset = (r: { selector: string; body: string }): boolean =>
  /text-shadow:\s*none\s*;?\s*$/.test(r.body.trim()) && r.selector.split(',').every((s) => /^html\[data-theme='[a-z0-9-]+'\] \.test-copy-banner$/.test(s.trim()))
/** The glow rules of a theme: every text-shadow rule except the banner reset, which is recognised only by its exact shape. */
const glowRules = (theme: string) => withShadow(theme).filter((r) => !isBannerReset(r))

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

  it('4. matrix and terminal-80s: the 6px / 60 % glow on every B14 target', () => {
    for (const theme of ['matrix', 'terminal-80s']) {
      const selectors = glowRules(theme).flatMap((r) => r.selector.split(','))
      for (const target of GLOW_TARGETS) expect(selectors.some((s) => s.includes(`data-theme='${theme}'`) && s.trim().endsWith(target)), `${theme} ${target}`).toBe(true)
      expect(glowRules(theme).every((r) => /text-shadow:\s*0 0 6px color-mix\(in srgb, var\(--accent\) 60%, transparent\)/.test(r.body)), theme).toBe(true)
    }
  })

  it('5. terminal-tomorrow: 8px / 45 % glow, glass cards, no backdrop-filter', () => {
    const glow = glowRules('terminal-tomorrow')
    const selectors = glow.flatMap((r) => r.selector.split(','))
    for (const target of GLOW_TARGETS) expect(selectors.some((s) => s.trim().endsWith(target)), target).toBe(true)
    expect(glow.every((r) => /text-shadow:\s*0 0 8px color-mix\(in srgb, var\(--accent\) 45%, transparent\)/.test(r.body))).toBe(true)
    const glass = rules.find((r) => r.selector.includes("data-theme='terminal-tomorrow'") && r.selector.trim().endsWith('.card') && /background/.test(r.body))
    expect(glass?.body).toMatch(/background:\s*color-mix\(in srgb, var\(--surface\) 70%, transparent\)/)
    expect(glass?.body).toMatch(/border-color:\s*color-mix\(in srgb, var\(--accent\) 25%, transparent\)/)
    expect(css).not.toMatch(/backdrop-filter/)
  })

  it('6. terminal-80s scanlines: body::after, fixed, whole window, pointer-events none, z-index 9000', () => {
    const rule = rules.find((r) => r.selector.includes("data-theme='terminal-80s'") && r.selector.includes('body::after'))
    expect(rule?.body).toMatch(/position:\s*fixed/)
    expect(rule?.body).toMatch(/inset:\s*0/)
    expect(rule?.body).toMatch(/pointer-events:\s*none/)
    expect(rule?.body).toMatch(/z-index:\s*9000/)
    expect(rule?.body).toContain('repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.1) 0 1px, transparent 1px 3px)')
  })

  it('6b. the test-copy banner keeps no glow in the three character themes, and no other rule hides one with none', () => {
    for (const theme of ['matrix', 'terminal-80s', 'terminal-tomorrow']) {
      const resets = withShadow(theme).filter(isBannerReset)
      expect(resets.length, theme).toBe(1)
      expect(resets[0]?.selector, theme).toBe(`html[data-theme='${theme}'] .test-copy-banner`)
    }
    // Any other `text-shadow: none` would silence a glow on another selector: only the banner may.
    const nones = rules.filter((r) => /text-shadow:\s*none/.test(r.body))
    expect(nones.every(isBannerReset)).toBe(true)
    expect(nones).toHaveLength(3)
  })

  it('7. every rule is scoped by html[data-theme=...]', () => {
    for (const r of rules) for (const s of r.selector.split(',')) expect(s.trim(), s).toMatch(/^html\[data-theme='[a-z0-9-]+'\]/)
  })

  it('8. runtime.ts imports effects.css (the B5 sheet is loaded at app start)', () => {
    expect(readFileSync(join(ROOT, 'runtime.ts'), 'utf8')).toMatch(/import ['"]\.\/effects\.css['"]/)
  })
})
