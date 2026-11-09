import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..', 'src', 'renderer', 'src', 'theme')
const raw = readFileSync(join(ROOT, 'fx.css'), 'utf8')
const css = raw.replace(/\/\*[\s\S]*?\*\//g, '')
const blocks = (text: string): { selector: string; body: string }[] =>
  [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] as string).trim(), body: m[2] as string }))
const rules = blocks(css)
/** Selectors of a rule: split on commas outside parentheses and brackets. */
const topLevel = (selector: string): string[] => {
  const out: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i] as string
    if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (c === ',' && depth === 0) {
      out.push(selector.slice(start, i))
      start = i + 1
    }
  }
  out.push(selector.slice(start))
  return out.map((x) => x.replace(/\s+/g, ' ').trim())
}
const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()
const find = (selector: string) => rules.find((r) => squash(r.selector) === selector)
const has = (selector: string, declaration: string): void => {
  const rule = find(selector)
  expect(rule, selector).toBeDefined()
  expect(squash(rule?.body ?? ''), selector).toContain(declaration)
}

const GRAIN_URL =
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)'/%3E%3C/svg%3E")`

describe('fx.css (slice 58c B13-B15)', () => {
  it('1. grain: #root::after, fixed, pointer-events none, z 8999, overlay at 0.06, the 160px noise tile', () => {
    const sel = "html[data-fx-grain='on'] #root::after"
    for (const d of ["content: ''", 'position: fixed', 'inset: 0', 'pointer-events: none', 'z-index: 8999', 'opacity: 0.06', 'mix-blend-mode: overlay', 'background-size: 160px 160px', `background-image: ${GRAIN_URL}`]) has(sel, d)
  })

  it('2. vignette: #root::before, fixed, pointer-events none, z 8998, the 55% radial gradient to 30% black', () => {
    const sel = "html[data-fx-vignette='on'] #root::before"
    for (const d of ["content: ''", 'position: fixed', 'inset: 0', 'pointer-events: none', 'z-index: 8998', 'background: radial-gradient(ellipse at center, transparent 55%, color-mix(in srgb, black 30%, transparent) 100%)']) has(sel, d)
  })

  it('3. sharp corners: square buttons, cards, chips, tiles, composer, inputs and selects', () => {
    has(
      "html[data-fx-corners='sharp'] :is(.button, .card, .chip, .theme-tile, .chat .composer, input:not([type='checkbox']):not([type='color']), select)",
      'border-radius: 0'
    )
  })

  it('4. round corners: 16px cards, tiles, inputs and selects (the pill buttons live in ifacto.css)', () => {
    has("html[data-fx-corners='round'] :is(.card, .theme-tile, input:not([type='checkbox']):not([type='color']), select)", 'border-radius: 16px')
  })

  it('5. neon: cards get an accent border and glow; the focused composer a stronger one', () => {
    const card = "html[data-fx-neon='on'] .card"
    has(card, 'border-color: color-mix(in srgb, var(--accent) 60%, transparent)')
    has(card, 'box-shadow: 0 0 8px color-mix(in srgb, var(--accent) 35%, transparent)')
    const composer = "html[data-fx-neon='on'] .chat .composer:focus-within"
    has(composer, 'border-color: var(--accent)')
    has(composer, 'box-shadow: 0 0 10px color-mix(in srgb, var(--accent) 45%, transparent)')
  })

  it('6. every selector starts with html[data-fx-', () => {
    expect(rules.length).toBeGreaterThanOrEqual(6)
    for (const r of rules) for (const s of topLevel(r.selector)) expect(s.startsWith('html[data-fx-'), s).toBe(true)
  })

  it('7. no text-shadow, animation, transition or @keyframes', () => {
    expect(css).not.toMatch(/text-shadow/)
    expect(css).not.toMatch(/animation/)
    expect(css).not.toMatch(/transition/)
    expect(css).not.toMatch(/@keyframes/)
  })

  it('8. no selector names .chat except the composer (focus ring, sharp corner): no effect on chat text, decision 231', () => {
    const chat = [...css.matchAll(/\.chat(?:\s+[^\s,){]+)?/g)].map((m) => squash(m[0]))
    expect(chat.length).toBeGreaterThan(0)
    for (const s of chat) expect(['.chat .composer', '.chat .composer:focus-within'], s).toContain(s)
  })

  it('9. runtime.ts imports ./fx.css after ./effects.css', () => {
    const runtime = readFileSync(join(ROOT, 'runtime.ts'), 'utf8')
    const at = (name: string): number => runtime.indexOf(`import '${name}'`)
    expect(at('./effects.css')).toBeGreaterThanOrEqual(0)
    expect(at('./fx.css')).toBeGreaterThan(at('./effects.css'))
  })
})
