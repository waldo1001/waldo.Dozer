import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..', 'src', 'renderer', 'src')
const cssFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? cssFiles(join(dir, e.name)) : e.name.endsWith('.css') ? [join(dir, e.name)] : []))
const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')
const FILES = cssFiles(ROOT).map((f) => ({ file: f.slice(ROOT.length + 1), css: strip(readFileSync(f, 'utf8')) }))
const blocks = (css: string): { selector: string; body: string }[] =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] as string).trim(), body: m[2] as string }))
const file = (name: string) => FILES.find((f) => f.file === name)?.css ?? ''

describe('theme CSS (slice 37a B5, B6)', () => {
  it('7. walks real files', () => {
    expect(FILES.length).toBeGreaterThan(10)
    expect(FILES.map((f) => f.file)).toContain('panel/panel.css')
  })

  it('8. no colour outside the allowlist', () => {
    const offenders: string[] = []
    for (const { file: name, css } of FILES) {
      for (const { selector, body } of blocks(css)) {
        for (const m of body.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\(([^)]*)\)|hsla?\(/g)) {
          const text = m[0]
          const lower = text.toLowerCase()
          if (selector.includes('.test-copy-banner')) continue
          if (selector.includes('.profile-icon') && lower === '#fff') continue
          if (lower === '#000') continue
          if (/^rgba\(\s*0,\s*0,\s*0,/.test(lower)) continue
          offenders.push(`${name}: ${selector.replace(/\s+/g, ' ')} { ${text} }`)
        }
      }
    }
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
