import { describe, expect, it, vi } from 'vitest'
import type { AppSettings } from '../src/shared/contracts'
import { createThemeRuntime } from '../src/renderer/src/theme/runtime'
import type { ThemeId } from '../src/shared/themes'

function harness(opts: { dark: boolean; theme?: ThemeId; stored?: ThemeId }) {
  const vars: Record<string, string> = {}
  const root = { style: { colorScheme: '', setProperty: (k: string, v: string) => void (vars[k] = v) }, dataset: {} as Record<string, string> }
  const listeners: ((e: { matches: boolean }) => void)[] = []
  const media = { matches: opts.dark, addEventListener: (_t: 'change', cb: (e: { matches: boolean }) => void) => void listeners.push(cb) }
  const settingsListeners: ((s: AppSettings) => void)[] = []
  const runtime = createThemeRuntime({
    root,
    matchMedia: () => media,
    themeFromUrl: opts.theme,
    getSettings: async () => ({ usageMeter: true, theme: opts.stored ?? opts.theme ?? 'system', keepAwake: true }),
    onSettingsChanged: (cb) => {
      settingsListeners.push(cb)
      return () => undefined
    }
  })
  return {
    vars, root, runtime,
    fireMedia: (matches: boolean) => {
      media.matches = matches
      listeners.forEach((l) => l({ matches }))
    },
    fireSettings: (theme: ThemeId) => settingsListeners.forEach((l) => l({ usageMeter: true, theme, themeAnimations: true, keepAwake: true, autoUpdate: true, diffLayout: 'unified' }))
  }
}

describe('theme runtime (slice 37a B8)', () => {
  it('12. applies claude with dark on: variables, colorScheme and data-theme', () => {
    const h = harness({ dark: true, theme: 'claude' })
    h.runtime.start()
    expect(h.vars['--bg']).toBe('#262522')
    expect(h.root.style.colorScheme).toBe('dark')
    expect(h.root.dataset['theme']).toBe('claude')
    expect(h.runtime.currentPalette().scheme).toBe('dark')
  })

  it('13. system follows macOS and notifies once; a fixed theme ignores the same event', () => {
    const sys = harness({ dark: true, theme: 'system' })
    sys.runtime.start()
    expect(sys.vars['--bg']).toBe('#1e2024')
    let calls = 0
    sys.runtime.onThemeChange(() => void calls++)
    sys.fireMedia(false)
    expect(sys.vars['--bg']).toBe('#f7f8fa')
    expect(calls).toBe(1)

    const fixed = harness({ dark: true, theme: 'dark' })
    fixed.runtime.start()
    let fixedCalls = 0
    fixed.runtime.onThemeChange(() => void fixedCalls++)
    fixed.fireMedia(false)
    expect(fixedCalls).toBe(0)
    expect(fixed.vars['--bg']).toBe('#1e2024')
  })

  it('14. a setting that does not change the palette fires nothing; one that does fires once; unsubscribe works', () => {
    const h = harness({ dark: false, theme: 'light' })
    h.runtime.start()
    let calls = 0
    const off = h.runtime.onThemeChange(() => void calls++)
    h.fireSettings('light')
    h.fireSettings('system') // light in a light macOS: same palette values
    expect(calls).toBe(0)
    h.fireSettings('dark')
    expect(calls).toBe(1)
    expect(h.root.dataset['theme']).toBe('dark')
    off()
    h.fireSettings('claude')
    expect(calls).toBe(1)
  })

  it('15. the stored setting wins over the URL once main has answered; an unknown id reads as system', async () => {
    const h = harness({ dark: false, theme: 'claude', stored: 'dark' })
    h.runtime.start()
    await new Promise((r) => setTimeout(r, 0))
    expect(h.root.dataset['theme']).toBe('dark')
    // An id this version does not know, in the URL and in the stored setting, reads as system.
    const bad = harness({ dark: true, theme: 'nope' as ThemeId, stored: 'nope' as ThemeId })
    bad.runtime.start()
    expect(bad.root.dataset['theme']).toBe('system')
    await new Promise((r) => setTimeout(r, 0))
    expect(bad.root.dataset['theme']).toBe('system')
    expect(bad.vars['--bg']).toBe('#1e2024')
    bad.fireSettings('nope' as ThemeId)
    expect(bad.root.dataset['theme']).toBe('system')
  })

  it('17. terminal-tomorrow sets the effect attributes and the recipe backdrop', () => {
    const h = harness({ dark: true, theme: 'terminal-tomorrow' })
    h.runtime.start()
    expect(h.root.dataset['fxGlow']).toBe('wide')
    expect(h.root.dataset['fxGlass']).toBe('on')
    expect(h.root.dataset['fxCorners']).toBe('default')
    expect(h.root.dataset['fxSweep']).toBe('off')
    expect(h.runtime.currentRecipe().backdrop).toBe('grid')
    h.fireSettings('terminal-80s')
    expect(h.root.dataset['fxGlow']).toBe('soft')
    expect(h.root.dataset['fxScanlines']).toBe('on')
    expect(h.root.dataset['fxSweep']).toBe('on')
    expect(h.runtime.currentRecipe().backdrop).toBe('none')
  })

  it('18. a recipe change alone notifies listeners (matrix to dark: palette and recipe both change; dark to dark nothing)', () => {
    const h = harness({ dark: true, theme: 'dark' })
    h.runtime.start()
    let calls = 0
    h.runtime.onThemeChange(() => void calls++)
    h.fireSettings('dark')
    expect(calls).toBe(0)
    h.fireSettings('matrix')
    expect(calls).toBe(1)
    expect(h.vars['--font-ui']).toBe('Menlo, monospace')
  })

  it('16. a bridge that throws keeps the applied palette, start() does not throw, one warning without content', () => {
    const vars: Record<string, string> = {}
    const root = { style: { colorScheme: '', setProperty: (k: string, v: string) => void (vars[k] = v) }, dataset: {} as Record<string, string> }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const runtime = createThemeRuntime({
        root,
        matchMedia: () => ({ matches: true, addEventListener: () => undefined }),
        themeFromUrl: 'claude',
        getSettings: () => {
          throw new Error('window.claunes is undefined')
        },
        onSettingsChanged: () => {
          throw new Error('window.claunes is undefined')
        }
      })
      expect(() => runtime.start()).not.toThrow()
      expect(vars['--bg']).toBe('#262522')
      expect(root.style.colorScheme).toBe('dark')
      expect(root.dataset['theme']).toBe('claude')
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]?.[0])).not.toContain('undefined')
    } finally {
      warn.mockRestore()
    }
  })
})
