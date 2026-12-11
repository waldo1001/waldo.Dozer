import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startThemeRuntime } from '../src/renderer/src/theme/runtime'
import { ThemeBackdrop, ThemeBackdropFor } from '../src/renderer/src/theme/ThemeBackdrop'

const SRC = join(__dirname, '..', 'src', 'renderer', 'src')

/** The runtime started on a theme the way main puts it on the page address, with no bridge answer (the page address stays). */
function runtimeOn(theme: string): void {
  const style = { colorScheme: '', setProperty: () => undefined }
  vi.stubGlobal('document', { documentElement: { style, dataset: {} }, hasFocus: () => true, visibilityState: 'visible', addEventListener: () => undefined })
  vi.stubGlobal('window', {
    location: { search: `?theme=${theme}` },
    addEventListener: () => undefined,
    matchMedia: () => ({ matches: true, addEventListener: () => undefined }),
    claunes: { settings: { get: () => new Promise(() => undefined) }, on: () => () => undefined }
  })
  startThemeRuntime()
}
const render = (place: 'sidebar' | 'empty' = 'empty'): string => renderToStaticMarkup(createElement(ThemeBackdrop, { place }))

afterEach(() => vi.unstubAllGlobals())

describe('ThemeBackdrop (slice 37c B17)', () => {
  it('8. matrix: a canvas in an aria-hidden theme-backdrop', () => {
    runtimeOn('matrix')
    const out = render('sidebar')
    expect(out).toContain('<canvas')
    expect(out).toContain('aria-hidden="true"')
    expect(out).toContain('class="theme-backdrop"')
    expect(out).toContain('data-place="sidebar"')
  })

  it('9. terminal-tomorrow: the grid, no canvas', () => {
    runtimeOn('terminal-tomorrow')
    const out = render()
    expect(out).toContain('theme-grid')
    expect(out).not.toContain('<canvas')
  })

  it('10b. ThemeBackdropFor takes a backdrop id: rain is a canvas, grid the grid, none nothing', () => {
    const rain = renderToStaticMarkup(createElement(ThemeBackdropFor, { backdrop: 'rain', place: 'empty' }))
    expect(rain).toContain('<canvas')
    expect(rain).toContain('data-place="empty"')
    const grid = renderToStaticMarkup(createElement(ThemeBackdropFor, { backdrop: 'grid', place: 'sidebar' }))
    expect(grid).toContain('theme-grid')
    expect(grid).not.toContain('<canvas')
    expect(renderToStaticMarkup(createElement(ThemeBackdropFor, { backdrop: 'none', place: 'empty' }))).toBe('')
  })

  it('10c. 58d: aurora is a .theme-aurora div, starfield, constellation and life are canvases', () => {
    const aurora = renderToStaticMarkup(createElement(ThemeBackdropFor, { backdrop: 'aurora', place: 'sidebar' }))
    expect(aurora).toContain('class="theme-aurora"')
    expect(aurora).toContain('aria-hidden="true"')
    expect(aurora).not.toContain('<canvas')
    for (const backdrop of ['starfield', 'constellation', 'life'] as const) {
      const out = renderToStaticMarkup(createElement(ThemeBackdropFor, { backdrop, place: 'empty' }))
      expect(out, backdrop).toContain('<canvas')
      expect(out, backdrop).toContain('data-place="empty"')
      expect(out, backdrop).not.toContain('theme-aurora')
    }
  })

  it('10. dark, claude and the 80s: nothing at all', () => {
    for (const theme of ['dark', 'system', 'claude', 'terminal-80s']) {
      runtimeOn(theme)
      expect(render(), theme).toBe('')
    }
  })
})

describe('motion.css (slice 37c B19, B20)', () => {
  const css = readFileSync(join(SRC, 'theme', 'motion.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] as string).trim(), body: m[2] as string }))

  it('11. every rule with animation sits under html[data-motion=on]', () => {
    const animated = blocks.filter((b) => /animation/.test(b.body))
    expect(animated.length).toBeGreaterThanOrEqual(2)
    for (const b of animated) {
      expect(b.selector.split(',').every((s) => /\[data-motion='on'\]/.test(s)), b.selector).toBe(true)
    }
  })

  it('12. the grid is 48 px lines at 8 % accent, the sweep is 120 px and 14 s', () => {
    const grid = blocks.find((b) => b.selector === '.theme-grid')?.body ?? ''
    expect(grid).toContain('inset: -48px 0 0')
    expect(grid).toContain('48px 48px')
    expect(grid).toContain('color-mix(in srgb, var(--accent) 8%, transparent)')
    const drift = blocks.find((b) => /\.theme-grid$/.test(b.selector) && /animation/.test(b.body))?.body ?? ''
    expect(drift).toMatch(/40s linear infinite/)
    const sweep = blocks.find((b) => b.selector.includes('body::before'))?.body ?? ''
    expect(sweep).toContain('height: 120px')
    expect(sweep).toMatch(/14s linear infinite/)
    expect(sweep).toContain('z-index: 9001')
  })

  it('12b. the sweep rule is keyed on the effect attribute, not on a theme id', () => {
    const sweep = blocks.find((b) => b.selector.includes('body::before'))
    expect(sweep?.selector).toBe("html[data-fx-sweep='on'][data-motion='on'] body::before")
    expect(css).not.toContain('data-theme')
  })

  it('13. the backdrop clips itself, never the sidebar', () => {
    const backdrop = blocks.find((b) => b.selector === '.theme-backdrop')?.body ?? ''
    expect(backdrop).toMatch(/position:\s*absolute/)
    expect(backdrop).toMatch(/overflow:\s*hidden/)
    expect(backdrop).toMatch(/pointer-events:\s*none/)
    for (const b of blocks.filter((x) => x.selector.split(',').some((s) => s.trim() === '.sidebar'))) expect(b.body).not.toMatch(/overflow/)
  })
})

describe('motion.css stacking (slice 37c FIX 1)', () => {
  const css = readFileSync(join(SRC, 'theme', 'motion.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] as string).trim(), body: m[2] as string }))

  it('16. no rule that reaches .chat-scroll, .home or the no-session host carries z-index (the drop hint and popovers must stay above them)', () => {
    const reaching = blocks.filter((b) => /\.chat-scroll|\.home|\.theme-backdrop-host/.test(b.selector))
    expect(reaching.length).toBeGreaterThanOrEqual(2)
    for (const b of reaching) expect(b.body, b.selector).not.toMatch(/z-index/)
  })

  it('17. the spec-mandated sidebar rule keeps position: relative and z-index: 1', () => {
    const rule = blocks.find((b) => b.selector === '.sidebar > :not(.theme-backdrop):not(.season-edge)')
    expect(rule?.body).toMatch(/position:\s*relative/)
    expect(rule?.body).toMatch(/z-index:\s*1/)
  })
})

describe('where the backdrop mounts (slice 37c B17)', () => {
  const read = (...parts: string[]): string => readFileSync(join(SRC, ...parts), 'utf8')

  it('14. MessageList mounts it once, beside the scroller (not in it): empty strength without messages, chat strength with them (212 revised)', () => {
    const src = read('chat', 'MessageList.tsx')
    expect(src).toMatch(/<div className="chat-scroll-host">\s*<ThemeBackdrop place=\{view\.items\.length === 0 \? 'empty' : 'chat'\} \/>\s*<div\s+className="chat-scroll"/)
    expect(src.match(/<ThemeBackdrop/g)).toHaveLength(1)
  })

  it('14b. the rain and the aurora run at 30 % everywhere except the sidebar, which runs at 25 % (decision 580)', () => {
    const motion = read('theme', 'motion.css')
    expect(motion).toMatch(/\.theme-backdrop canvas\s*\{\s*opacity:\s*0\.3;\s*\}/)
    expect(motion).toMatch(/\.theme-backdrop\[data-place='sidebar'\] canvas\s*\{\s*opacity:\s*0\.25;\s*\}/)
    expect(motion).not.toMatch(/data-place='(empty|chat|panel)'\] canvas/)
    const aurora = read('theme', 'backdrops', 'aurora.css')
    expect(aurora).toMatch(/\.theme-backdrop \.theme-aurora\s*\{\s*opacity:\s*0\.3;/)
    expect(aurora).toMatch(/\.theme-backdrop\[data-place='sidebar'\] \.theme-aurora\s*\{\s*opacity:\s*0\.25;/)
  })

  it('14c. the right panel mounts it as its first child; its other children except the resize edge sit above it (decision 579)', () => {
    expect(read('panel', 'RightPanel.tsx')).toMatch(/<aside className="panel"[^>]*>\s*<ThemeBackdrop place="panel" \/>/)
    expect(read('theme', 'motion.css')).toMatch(/\.panel > :not\(\.theme-backdrop\):not\(\.panel-edge\)\s*\{\s*position:\s*relative;\s*\}/)
  })

  it('15. Layout, Home and SpaceWorkspace mount it with their places', () => {
    expect(read('shell', 'Layout.tsx')).toMatch(/<aside className="sidebar">\s*<ThemeBackdrop place="sidebar" \/>/)
    expect(read('shell', 'Home.tsx').match(/<ThemeBackdrop place="empty" \/>/g)).toHaveLength(3)
    const ws = read('workspace', 'SpaceWorkspace.tsx')
    expect(ws).toContain('theme-backdrop-host')
    expect(ws).toContain('<ThemeBackdrop place="empty" />')
  })
})
