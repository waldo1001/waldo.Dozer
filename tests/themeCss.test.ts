import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..', 'src', 'renderer', 'src')
const cssFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? cssFiles(join(dir, e.name)) : e.name.endsWith('.css') ? [join(dir, e.name)] : []))
const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')
const FILES = cssFiles(ROOT).map((f) => ({ file: f.slice(ROOT.length + 1).replaceAll('\\', '/'), css: strip(readFileSync(f, 'utf8')) }))
const blocks = (css: string): { selector: string; body: string }[] =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] as string).trim(), body: m[2] as string }))
const file = (name: string) => FILES.find((f) => f.file === name)?.css ?? ''

/** Declarations of a rule body, split on `;` outside parentheses and quotes. */
function declarations(body: string): { prop: string; value: string }[] {
  const out: { prop: string; value: string }[] = []
  let depth = 0
  let quote = ''
  let start = 0
  const push = (end: number): void => {
    const text = body.slice(start, end)
    const colon = text.indexOf(':')
    if (colon > 0) out.push({ prop: text.slice(0, colon).trim().toLowerCase(), value: text.slice(colon + 1).trim() })
    start = end + 1
  }
  for (let i = 0; i < body.length; i++) {
    const c = body[i] as string
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '(') depth++
    else if (c === ')') depth--
    else if (c === ';' && depth === 0) push(i)
  }
  push(body.length)
  return out
}

/** Every colour in a value: its text, where it sits, and whether it is inside a `var()` fallback or a `color-mix()`. */
function colourTokens(value: string): { text: string; inFallback: boolean; inMix: boolean; inGradient: boolean; alpha: number | undefined }[] {
  // For each index: the stack of open function names, and for a var(), whether its first comma was seen.
  const info: { fallback: boolean; mix: boolean; gradient: boolean }[] = []
  const stack: { name: string; comma: boolean }[] = []
  for (let i = 0; i < value.length; i++) {
    const c = value[i] as string
    if (c === '(') {
      const name = (/([a-z-]+)$/i.exec(value.slice(0, i))?.[1] ?? '').toLowerCase()
      stack.push({ name, comma: false })
    } else if (c === ')') stack.pop()
    else if (c === ',') {
      const top = stack[stack.length - 1]
      if (top && top.name === 'var') top.comma = true
    }
    info.push({ fallback: stack.some((f) => f.name === 'var' && f.comma), mix: stack.some((f) => f.name === 'color-mix'), gradient: stack.some((f) => /linear-gradient$/.test(f.name)) })
  }
  const found: { text: string; inFallback: boolean; inMix: boolean; inGradient: boolean; alpha: number | undefined }[] = []
  const re = /#[0-9a-f]{3,8}\b|%23[0-9a-f]{3,8}|(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|(?<![\w-])(?:white|black)(?![\w-])/gi
  for (const m of value.matchAll(re)) {
    let text = m[0]
    const open = text.endsWith('(')
    if (open) text = /^(rgba?)\(\s*0\s*,\s*0\s*,\s*0\s*,/i.exec(value.slice(m.index))?.[0] ?? text
    // The alpha of a translucent black: `rgba(0, 0, 0, a)` with a number or a percentage; undefined for anything else.
    const a = /^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*([\d.]+)(%?)\s*\)/i.exec(value.slice(m.index))
    const alpha = a ? Number(a[1]) / (a[2] ? 100 : 1) : undefined
    const at = info[m.index] ?? { fallback: false, mix: false, gradient: false }
    // A function's own open parenthesis is inside it; the token itself sits where its name starts.
    found.push({ text, inFallback: at.fallback, inMix: at.mix, inGradient: at.gradient, alpha })
  }
  return found
}

const isBlack = (t: string): boolean => /^#000$/i.test(t) || /^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,/i.test(t)

/** B5 as a pure function: one string per offending colour. Case-insensitive; no colour outside the allowlist. */
function checkCss(css: string): string[] {
  const offenders: string[] = []
  for (const { selector, body } of blocks(strip(css))) {
    const list = selector.split(',').map((x) => x.replace(/\s+/g, ' ').trim())
    const only = (name: string): boolean => list.length === 1 && list[0] === name
    for (const { prop, value } of declarations(body)) {
      const tokens = colourTokens(value)
      for (const token of tokens) {
        const t = token.text.toLowerCase()
        const where = `${list.join(', ')} { ${prop}: ${value.replace(/\s+/g, ' ')} } -> ${token.text}`
        if (token.inFallback) {
          offenders.push(where)
          continue
        }
        if (only('.test-copy-banner') && ((prop === 'background' && t === '#ffd400') || (prop === 'color' && t === '#1a1a1a'))) continue
        if (only('.profile-icon') && prop === 'color' && t === '#fff') continue
        const black = isBlack(t) || t === 'black'
        if (black) {
          if (prop === 'box-shadow') continue
          if (token.inMix) continue
          // A scrim is translucent (alpha below 1): either the whole background, or a stop of a linear gradient (B14 scanlines).
          const translucent = token.alpha !== undefined && token.alpha < 1
          if (translucent && (prop === 'background' || prop === 'background-color') && /^rgba\([^)]*\)$/i.test(value.trim())) continue
          if (translucent && (prop === 'background' || prop === 'background-image') && token.inGradient) continue
        }
        offenders.push(where)
      }
    }
  }
  return offenders
}

describe('theme CSS (slice 37a B5, B6)', () => {
  it('7. walks real files', () => {
    expect(FILES.length).toBeGreaterThan(10)
    expect(FILES.map((f) => f.file)).toContain('panel/panel.css')
  })

  it('8. no colour outside the allowlist in the real tree', () => {
    const offenders = FILES.flatMap(({ file: name, css }) => checkCss(css).map((o) => `${name}: ${o}`))
    expect(offenders).toEqual([])
  })

  it('9. no CSS file mentions prefers-color-scheme or color-scheme', () => {
    expect(FILES.filter((f) => /prefers-color-scheme|color-scheme/.test(f.css)).map((f) => f.file)).toEqual([])
  })

  it('10. fonts come from variables, not fixed stacks', () => {
    expect(FILES.filter((f) => /ui-monospace|-apple-system|Menlo/.test(f.css) && f.file !== 'theme/theme.css').map((f) => f.file)).toEqual([])
  })

  it('11. panel: .fp-code built_in and number follow their own tokens, the pending dot follows the accent', () => {
    const rule = (name: string, selector: string) => blocks(file(name)).find((b) => b.selector.split(',').map((s) => s.trim()).includes(selector))
    expect(rule('panel/panel.css', '.fp-code .hljs-built_in')?.body).toContain('var(--code-builtin)')
    expect(rule('panel/panel.css', '.fp-code .hljs-number')?.body).toContain('var(--code-literal)')
    expect(rule('panel/panel.css', '.fp-code .hljs-keyword')?.body).toContain('var(--code-keyword)')
    expect(rule('panel/overview/Connectors.css', '.cn-dot.pending')?.body).toContain('var(--accent)')
  })
})

describe('the B5 checker (review round 1)', () => {
  const rejected: [string, string][] = [
    ['black outside shadow, scrim and mix', '.x { color: #000 }'],
    ['a black fallback in var()', '.x { background: var(--bg, #000) }'],
    ['rgba black as a text colour', '.x { color: rgba(0, 0, 0, 0.9) }'],
    ['the banner colour next to another selector', '.test-copy-banner, .sidebar { background: #123456 }'],
    ['the banner selector with a descendant', '.test-copy-banner .inner { color: rgb(1,2,3) }'],
    ['#fff on a descendant of .profile-icon', '.profile-icon .y { color: #fff }'],
    ['the name white', '.x { color: white }'],
    ['a white fallback in var()', '.x { background: var(--bg, white) }'],
    ['oklch()', '.x { color: oklch(50% 0.1 200) }'],
    ['upper-case RGB()', '.x { color: RGB(1,2,3) }'],
    ['a colour escaped in a data URL', '.x { background: url("data:image/svg+xml,%3Csvg fill=\'%23ff0000\'/%3E") }'],
    ['an upper-case hex', '.x { color: #FFAA00 }'],
    ['lab()', '.x { color: lab(50% 40 59) }'],
    ['hwb()', '.x { color: hwb(194 0% 0%) }'],
    ['the name black as a text colour', '.x { color: black }'],
    ['a hex fallback in a mix', '.x { color: color-mix(in srgb, var(--accent, #c96442) 70%, transparent) }'],
    ['solid black as a background', '.x { background: #000 }'],
    ['an opaque rgba black as a whole background', '.x { background: rgba(0,0,0,1) }'],
    ['an opaque RGBA black as a whole background', '.x { background: RGBA(0,0,0,1) }'],
    ['an opaque black in a gradient', '.x { background: repeating-linear-gradient(0deg, rgba(0,0,0,1) 0 1px, transparent 1px 3px) }'],
    ['an opaque black in a gradient on background-image', '.x { background-image: linear-gradient(rgba(0, 0, 0, 1.0), transparent) }'],
    ['translucent black in a gradient on a text colour property', '.x { border-image: linear-gradient(rgba(0, 0, 0, 0.1), transparent) 1 }'],
    ['translucent black in a plain colour property inside a gradient-free value', '.x { border-color: rgba(0, 0, 0, 0.1) }']
  ]
  for (const [name, css] of rejected) {
    it(`rejects ${name}`, () => {
      expect(checkCss(css), css).not.toEqual([])
    })
  }

  const accepted: [string, string][] = [
    ['the two banner colours on the banner alone', '.test-copy-banner { background: #FFD400; color: #1a1a1a; padding: 6px }'],
    ['#fff on .profile-icon alone', '.profile-icon { color: #FFF; font-weight: 600 }'],
    ['black in a shadow', '.x { box-shadow: 0 6px 22px rgba(0, 0, 0, 0.16) }'],
    ['a black scrim background', '.x { background: rgba(0, 0, 0, 0.35) }'],
    ['black in a hover mix', '.x { background: color-mix(in srgb, var(--accent) 88%, #000) }'],
    ['a black mix as a scrim', '.x { background: color-mix(in srgb, #000 35%, transparent) }'],
    ['black in a mix as the name', '.x { background: color-mix(in srgb, var(--accent) 88%, black) }'],
    ['transparent, currentColor and inherit', '.x { background: transparent; border-color: currentColor; color: inherit }'],
    ['variables, with a fallback that is no colour', '.x { color: var(--text); width: var(--sidebar-width, 260px) }'],
    // B14 (37b): the 80s scanlines, literally as the spec writes them.
    ['the B14 scanlines on background', "html[data-theme='terminal-80s'] body::after { position: fixed; inset: 0; pointer-events: none; z-index: 9000; background: repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.1) 0 1px, transparent 1px 3px); }"],
    ['the B14 scanlines on background-image', "html[data-theme='terminal-80s'] body::after { background-image: repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.1) 0 1px, transparent 1px 3px); }"],
    ['a percentage alpha below 1', '.x { background: RGBA(0,0,0,50%) }'],
    // B14, B19, B20: glow, glass, grid and sweep use only mixes and transparent.
    ['the B14 glow', ".sidebar { text-shadow: 0 0 6px color-mix(in srgb, var(--accent) 60%, transparent) }"],
    ['the B14 glass', ".card { background: color-mix(in srgb, var(--surface) 70%, transparent); border-color: color-mix(in srgb, var(--accent) 25%, transparent) }"],
    ['the B19 grid', ".theme-grid { background-image: linear-gradient(color-mix(in srgb, var(--accent) 8%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--accent) 8%, transparent) 1px, transparent 1px) }"],
    ['the B20 sweep', "body::before { background: linear-gradient(transparent, color-mix(in srgb, var(--accent) 5%, transparent), transparent) }"],
    ['a comment that names a colour', '/* #ff0000 white */ .x { color: var(--text) }']
  ]
  for (const [name, css] of accepted) {
    it(`accepts ${name}`, () => {
      expect(checkCss(css), css).toEqual([])
    })
  }
})
