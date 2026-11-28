import { describe, expect, it, vi } from 'vitest'
import type { AppSettings } from '../src/shared/contracts'
import { createThemeRuntime } from '../src/renderer/src/theme/runtime'
import type { ThemeId } from '../src/shared/themes'
import { BUILTIN_RECIPES, recipeFromSearch, type ThemeRecipe } from '../src/shared/themeRecipe'
import type { CustomTheme } from '../src/shared/customThemes'

type Selection = Pick<AppSettings, 'theme' | 'customTheme' | 'customThemes'>
const custom = (recipe: ThemeRecipe, id = 'custom000001'): CustomTheme => ({ id, name: 'Mine', created: '2026-11-09T10:00:00.000Z', recipe })

function harness(opts: { dark: boolean; theme?: ThemeId; stored?: ThemeId; recipe?: ThemeRecipe | null; storedCustom?: CustomTheme; hold?: boolean }) {
  const vars: Record<string, string> = {}
  const root = { style: { colorScheme: '', setProperty: (k: string, v: string) => void (vars[k] = v) }, dataset: {} as Record<string, string> }
  const listeners: ((e: { matches: boolean }) => void)[] = []
  const media = { matches: opts.dark, addEventListener: (_t: 'change', cb: (e: { matches: boolean }) => void) => void listeners.push(cb) }
  const settingsListeners: ((s: Selection) => void)[] = []
  let answer: (s: Selection) => void = () => undefined
  const selection = (): Selection => ({ theme: opts.stored ?? opts.theme ?? 'system', customTheme: opts.storedCustom?.id ?? null, customThemes: opts.storedCustom ? [opts.storedCustom] : [] })
  const runtime = createThemeRuntime({
    root,
    matchMedia: () => media,
    themeFromUrl: opts.theme,
    recipeFromUrl: opts.recipe ?? null,
    getSettings: () => (opts.hold ? new Promise<Selection>((resolve) => (answer = resolve)) : Promise.resolve(selection())),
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
    fireSettings: (theme: ThemeId, picked?: CustomTheme) =>
      settingsListeners.forEach((l) => l({ theme: picked ? picked.recipe.base : theme, customTheme: picked?.id ?? null, customThemes: picked ? [picked] : [] })),
    answerMain: () => answer(selection())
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

  it('18. dark to dark notifies nothing; dark to matrix changes palette and recipe and notifies once', () => {
    const h = harness({ dark: true, theme: 'dark' })
    h.runtime.start()
    let calls = 0
    h.runtime.onThemeChange(() => void calls++)
    h.fireSettings('dark')
    expect(calls).toBe(0)
    h.fireSettings('matrix')
    expect(calls).toBe(1)
    expect(h.vars['--font-ui']).toBe('Menlo, "Cascadia Mono", Consolas, monospace')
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
        recipeFromUrl: null,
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

describe('custom themes in the runtime (slice 58b B19, B20)', () => {
  const mine: ThemeRecipe = { ...BUILTIN_RECIPES.nord, accent: '#ff79c6', fontUi: 'avenir-next', glow: 'soft' }

  it('19. a selected custom theme: data-theme custom, currentTheme custom, its accent, fonts and attributes', () => {
    const h = harness({ dark: true, theme: 'dark' })
    h.runtime.start()
    h.fireSettings('nord', custom(mine))
    expect(h.root.dataset['theme']).toBe('custom')
    expect(h.runtime.currentTheme()).toBe('custom')
    expect(h.vars['--accent']).toBe('#ff79c6')
    expect(h.vars['--bg']).toBe('#2e3440')
    expect(h.vars['--font-ui']).toMatch(/^"Avenir Next"/)
    expect(h.root.dataset['fxGlow']).toBe('soft')
    expect(h.runtime.currentRecipe()).toEqual(mine)
    // back to a built-in
    h.fireSettings('light')
    expect(h.root.dataset['theme']).toBe('light')
    expect(h.runtime.currentTheme()).toBe('light')
  })

  it('20. the recipe of the page address is applied before main answers; main\'s answer then wins', async () => {
    const recipe = recipeFromSearch('?theme=nord&recipe=' + encodeURIComponent(JSON.stringify(mine)))
    const h = harness({ dark: false, theme: 'nord', recipe, hold: true })
    h.runtime.start()
    expect(h.root.dataset['theme']).toBe('custom')
    expect(h.vars['--font-ui']).toMatch(/^"Avenir Next"/)
    expect(h.vars['--accent']).toBe('#ff79c6')
    expect(h.root.dataset['fxGlow']).toBe('soft')
    expect(h.runtime.currentTheme()).toBe('custom')
    h.answerMain() // no custom theme stored: the built-in nord
    await new Promise((r) => setTimeout(r, 0))
    expect(h.root.dataset['theme']).toBe('nord')
    expect(h.vars['--font-ui']).not.toMatch(/Avenir/)
  })

  it('21. preview(recipe) applies it in this window only, preview(null) restores the selection', () => {
    const h = harness({ dark: true, theme: 'dark' })
    h.runtime.start()
    const r2: ThemeRecipe = { ...BUILTIN_RECIPES.dracula, accent: '#123456', fontUi: 'futura' }
    h.runtime.preview(r2)
    expect(h.root.dataset['theme']).toBe('custom')
    expect(h.runtime.currentTheme()).toBe('custom')
    expect(h.vars['--accent']).toBe('#123456')
    expect(h.vars['--font-ui']).toMatch(/^Futura/)
    // a selection arriving during the preview does not end it
    h.fireSettings('light')
    expect(h.root.dataset['theme']).toBe('custom')
    h.runtime.preview(null)
    expect(h.root.dataset['theme']).toBe('light')
    expect(h.runtime.currentTheme()).toBe('light')
    expect(h.vars['--accent']).not.toBe('#123456')
  })

  it('22. a recipe-only change (same palette) notifies listeners; a base-only change does not', () => {
    const h = harness({ dark: true, theme: 'dark' })
    h.runtime.start()
    let calls = 0
    h.runtime.onThemeChange(() => void calls++)
    const palettesBefore = h.runtime.currentPalette()
    h.runtime.preview({ ...BUILTIN_RECIPES.dark, glow: 'soft' }) // same colours and fonts, one effect more
    expect(h.runtime.currentPalette()).toEqual(palettesBefore)
    expect(calls).toBe(1)
    expect(h.runtime.currentRecipe().glow).toBe('soft')
    h.runtime.preview({ ...BUILTIN_RECIPES.dark, glow: 'soft', base: 'system' }) // system in a dark macOS is the same palette: base only
    expect(calls).toBe(1)
    h.runtime.preview({ ...BUILTIN_RECIPES.dark, glow: 'soft' })
    expect(calls).toBe(1)
    h.runtime.preview(null)
    expect(calls).toBe(2)
    expect(h.runtime.currentRecipe().glow).toBe('off')
  })

  it('23. the recipe object stays the same while its value does (useSyncExternalStore needs a stable snapshot)', () => {
    const h = harness({ dark: true, theme: 'dark' })
    h.runtime.start()
    h.runtime.preview({ ...mine })
    const first = h.runtime.currentRecipe()
    h.runtime.preview({ ...mine })
    expect(h.runtime.currentRecipe()).toBe(first)
  })
})
