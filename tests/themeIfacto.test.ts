import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PALETTES, isThemeId, resolvePalette, windowBackground } from '../src/shared/themes'

/** Slice 55 (decisions 473-484): the iFacto theme. */
const SRC = join(__dirname, '..', 'src', 'renderer', 'src')
const DIR = join(SRC, 'theme', 'ifacto')
const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')
const blocks = (css: string): { selector: string; body: string }[] =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] as string).trim(), body: m[2] as string }))
const css = (): string => strip(readFileSync(join(DIR, 'ifacto.css'), 'utf8'))

describe('iFacto theme (slice 55)', () => {
  it('1. resolvePalette gives PALETTES.ifacto in both modes, with the B2 values in order', () => {
    expect(resolvePalette('ifacto', false)).toBe(PALETTES.ifacto)
    expect(resolvePalette('ifacto', true)).toBe(PALETTES.ifacto)
    const p = PALETTES.ifacto
    expect(p.scheme).toBe('dark')
    expect([p.bg, p.sidebarBg, p.surface, p.text, p.muted, p.ok, p.failed, p.warn, p.accent, p.toolSkill, p.toolMcp]).toEqual(
      ['#040404', '#101213', '#212427', '#fbfbfc', '#969696', '#3baf5a', '#f0837a', '#ffc107', '#3baf5a', '#ffac2e', '#0dcaf0']
    )
    expect([p.code.keyword, p.code.title, p.code.literal, p.code.string, p.code.builtin, p.code.comment, p.code.name]).toEqual(
      ['#3baf5a', '#7fd497', '#ffac2e', '#a8e0b5', '#0dcaf0', '#969696', '#ffd166']
    )
    expect(p.ansi).toEqual(
      '#212427 #f0837a #3baf5a #ffc107 #4ea8de #c792ea #0dcaf0 #e6e6e6 #6c757d #f4a59c #58bb73 #ffd54f #7cc4f0 #ddb3f5 #5cdcf5 #fbfbfc'.split(' ')
    )
  })

  it('2. fonts: Poppins for the UI, monospace for code, inherit for the assistant', () => {
    const p = PALETTES.ifacto
    expect(p.fontUi).toBe('"Poppins", -apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", sans-serif')
    expect(p.fontMono).toBe('ui-monospace, SFMono-Regular, Menlo, "Cascadia Mono", Consolas, monospace')
    expect(p.fontAssistant).toBe('inherit')
  })

  it('3. first frame is #040404 and the id is valid', () => {
    expect(windowBackground('ifacto', false)).toBe('#040404')
    expect(isThemeId('ifacto')).toBe(true)
  })

  it('4. ifacto.css: five Poppins @font-face blocks, each file exists and is a TrueType font', () => {
    const faces = blocks(css()).filter((b) => b.selector === '@font-face')
    expect(faces).toHaveLength(5)
    const got = faces.map((b) => [
      /font-family:\s*'Poppins'/.test(b.body),
      /font-style:\s*(\w+)/.exec(b.body)?.[1],
      /font-weight:\s*(\d+)/.exec(b.body)?.[1],
      /url\('\.\/fonts\/([^']+)'\)/.exec(b.body)?.[1]
    ])
    expect(got).toEqual([
      [true, 'normal', '400', 'Poppins-Regular.ttf'],
      [true, 'italic', '400', 'Poppins-Italic.ttf'],
      [true, 'normal', '500', 'Poppins-Medium.ttf'],
      [true, 'normal', '600', 'Poppins-SemiBold.ttf'],
      [true, 'normal', '700', 'Poppins-Bold.ttf']
    ])
    for (const f of got) {
      const path = join(DIR, 'fonts', f[3] as string)
      expect(existsSync(path), path).toBe(true)
      expect([...readFileSync(path).subarray(0, 4)]).toEqual([0x00, 0x01, 0x00, 0x00])
    }
  })

  it('5. ifacto.css: every other rule is scoped to the theme, pill buttons, no shadow or animation', () => {
    const text = css()
    for (const b of blocks(text)) {
      if (b.selector === '@font-face' || b.selector === '.sidebar-logo' || b.selector === '.theme-logo') continue
      const pills = b.selector.startsWith("html[data-fx-corners='pills']") && /\.button/.test(b.selector)
      expect(pills || b.selector.startsWith("html[data-theme='ifacto']"), b.selector).toBe(true)
    }
    // The button rules follow the corner effect (58a); the logo rules stay on the iFacto theme.
    expect(blocks(text).filter((b) => /\.button/.test(b.selector)).every((b) => b.selector.startsWith("html[data-fx-corners='pills']"))).toBe(true)
    expect(blocks(text).filter((b) => /logo/.test(b.selector) && b.selector.startsWith('html')).every((b) => b.selector.startsWith("html[data-theme='ifacto']"))).toBe(true)
    // 58c (B14): both button rules list the pills and the round corner effect.
    const buttons = blocks(text).filter((b) => /\.button/.test(b.selector))
    expect(buttons).toHaveLength(2)
    for (const b of buttons) {
      const parts = b.selector.split(',').map((x) => x.trim())
      expect(parts.some((x) => x.startsWith("html[data-fx-corners='pills']")), b.selector).toBe(true)
      expect(parts.some((x) => x.startsWith("html[data-fx-corners='round']")), b.selector).toBe(true)
    }
    const button = buttons.find((b) => !/:hover/.test(b.selector))
    expect(button?.body).toContain('border-radius: 999px')
    expect(button?.body).toContain('font-weight: 500')
    expect(text).not.toMatch(/shadow|animation|@keyframes/)
  })

  it('6. fonts/ holds the five TTFs and OFL.txt at the pinned byte counts', () => {
    const sizes: Record<string, number> = {
      'Poppins-Regular.ttf': 160316,
      'Poppins-Italic.ttf': 184544,
      'Poppins-Medium.ttf': 158576,
      'Poppins-SemiBold.ttf': 157312,
      'Poppins-Bold.ttf': 155996,
      'OFL.txt': 4385
    }
    for (const [name, size] of Object.entries(sizes)) expect(statSync(join(DIR, 'fonts', name)).size, name).toBe(size)
  })

  it('7. the logo is byte-exact (sha256) and holds no script', () => {
    const bytes = readFileSync(join(DIR, 'ifacto-logo.svg'))
    expect(createHash('sha256').update(bytes).digest('hex')).toBe('d503ca21b220488280411fab72ee7cb87f2f0e97e9da3b9367dbc4e96e8804a6')
    const text = bytes.toString('utf8')
    expect(text).not.toContain('<script')
    expect(text).not.toMatch(/\son[a-z]+=/i)
  })

  it('8. NOTICE.md carries both literal lines', () => {
    const notice = readFileSync(join(DIR, 'NOTICE.md'), 'utf8')
    expect(notice).toContain('The iFacto name and logo are trademarks of iFacto, not covered by the MIT licence.')
    expect(notice).toContain('Poppins: SIL Open Font License 1.1, see fonts/OFL.txt.')
  })

  it('9. runtime imports the css and the sidebar drag strip holds the logo', () => {
    expect(readFileSync(join(SRC, 'theme', 'runtime.ts'), 'utf8')).toContain("import './ifacto/ifacto.css'")
    const layout = readFileSync(join(SRC, 'shell', 'Layout.tsx'), 'utf8')
    expect(layout).toMatch(/<aside className="sidebar">[\s\S]*?<div className="drag-strip">\s*<IfactoLogo className="sidebar-logo" alt="" \/>\s*(?:<SeasonMark \/>\s*)?<\/div>[\s\S]*?<\/aside>/)
  })
})
