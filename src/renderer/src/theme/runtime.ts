import './effects.css'
import './motion.css'
import './ifacto/ifacto.css'
import { BUILTIN_RECIPES, applyRecipe, fxAttributes, type ThemeRecipe } from '../../../shared/themeRecipe'
import type { AppSettings } from '../../../shared/contracts'
import { startMotionGate } from './motion'
import { DEFAULT_THEME, PALETTES, isThemeId, paletteVars, resolvePalette, themeFromSearch, type Palette, type ThemeId } from '../../../shared/themes'

/** Slice 37 B8. What the runtime touches, so a test can fake it. */
export interface ThemeRuntimeDeps {
  root: { style: { colorScheme: string; setProperty(name: string, value: string): void }; dataset: Record<string, string | undefined> }
  matchMedia(query: string): { matches: boolean; addEventListener(type: 'change', listener: (event: { matches: boolean }) => void): void }
  /** The theme main put on the URL, so the first paint is already right. */
  themeFromUrl: string | undefined
  getSettings(): Promise<Pick<AppSettings, 'theme'>>
  onSettingsChanged(listener: (settings: Pick<AppSettings, 'theme'>) => void): () => void
}

export interface ThemeRuntime {
  start(): void
  currentPalette(): Palette
  /** The theme id now in force; `'custom'` once 58b selects a custom theme (58a: always a built-in id). */
  currentTheme(): ThemeId | 'custom'
  /** Slice 58a B7: the recipe now in force (colours, fonts, effects, backdrop). */
  currentRecipe(): ThemeRecipe
  onThemeChange(cb: (palette: Palette) => void): () => void
}

export function createThemeRuntime(deps: ThemeRuntimeDeps): ThemeRuntime {
  const media = deps.matchMedia('(prefers-color-scheme: dark)')
  let theme: ThemeId = isThemeId(deps.themeFromUrl) ? deps.themeFromUrl : DEFAULT_THEME
  let recipe: ThemeRecipe = BUILTIN_RECIPES[theme]
  let palette: Palette = applyRecipe(resolvePalette(recipe.base, media.matches), recipe)
  let started = false
  const listeners = new Set<(palette: Palette) => void>()

  function apply(): void {
    const nextRecipe = BUILTIN_RECIPES[theme]
    const next = applyRecipe(resolvePalette(nextRecipe.base, media.matches), nextRecipe)
    for (const [name, value] of Object.entries(paletteVars(next))) deps.root.style.setProperty(name, value)
    deps.root.style.colorScheme = next.scheme
    deps.root.dataset['theme'] = theme
    for (const [name, value] of Object.entries(fxAttributes(nextRecipe))) deps.root.dataset[name] = value
    // Compare by value (B7): the base only picks the palette, which is compared itself.
    const samePalette = JSON.stringify(next) === JSON.stringify(palette)
    const sameRecipe = JSON.stringify({ ...nextRecipe, base: '' }) === JSON.stringify({ ...recipe, base: '' })
    recipe = nextRecipe
    if (samePalette && sameRecipe) return
    if (!samePalette) palette = next
    if (started) for (const cb of [...listeners]) cb(palette)
  }

  return {
    start() {
      apply()
      started = true
      // Without the bridge (or when it fails) the palette applied above stays and React still mounts: one warning, no content.
      try {
        media.addEventListener('change', () => apply())
        deps.onSettingsChanged((settings) => {
          theme = isThemeId(settings.theme) ? settings.theme : DEFAULT_THEME
          apply()
        })
        void deps
          .getSettings()
          .then((settings) => {
            theme = isThemeId(settings.theme) ? settings.theme : DEFAULT_THEME
            apply()
          })
          .catch(() => undefined)
      } catch {
        console.warn('Theme runtime: could not reach the main process; the theme from the page address stays.')
      }
    },
    currentPalette: () => palette,
    currentTheme: () => theme,
    currentRecipe: () => recipe,
    onThemeChange(cb) {
      listeners.add(cb)
      return () => void listeners.delete(cb)
    }
  }
}

let instance: ThemeRuntime | undefined

/** Called in `main.tsx` before `createRoot`. `window.claunes` exists by then (`lib/api.ts` sets it when `App` is imported). */
export function startThemeRuntime(): void {
  instance = createThemeRuntime({
    root: document.documentElement,
    matchMedia: (query) => window.matchMedia(query),
    themeFromUrl: themeFromSearch(window.location.search),
    getSettings: () => window.claunes.settings.get(),
    onSettingsChanged: (cb) => window.claunes.on('settings:changed', cb)
  })
  instance.start()
  startMotionGate()
}

export function currentPalette(): Palette {
  return instance?.currentPalette() ?? PALETTES.light
}

export function currentTheme(): ThemeId | 'custom' {
  return instance?.currentTheme() ?? DEFAULT_THEME
}

export function currentRecipe(): ThemeRecipe {
  return instance?.currentRecipe() ?? BUILTIN_RECIPES[DEFAULT_THEME]
}

export function onThemeChange(cb: (palette: Palette) => void): () => void {
  return instance?.onThemeChange(cb) ?? (() => undefined)
}
