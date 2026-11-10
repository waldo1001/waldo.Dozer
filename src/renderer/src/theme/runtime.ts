import './effects.css'
import './fx.css'
import './motion.css'
import './ifacto/ifacto.css'
import { BUILTIN_RECIPES, applyRecipe, fxAttributes, recipeFromSearch, type ThemeRecipe } from '../../../shared/themeRecipe'
import type { AppSettings } from '../../../shared/contracts'
import { startMotionGate } from './motion'
import { DEFAULT_THEME, PALETTES, isThemeId, paletteVars, resolvePalette, themeFromSearch, type Palette, type ThemeId } from '../../../shared/themes'

type Selection = Pick<AppSettings, 'theme' | 'customTheme' | 'customThemes'>

/** Slice 37 B8. What the runtime touches, so a test can fake it. */
export interface ThemeRuntimeDeps {
  root: { style: { colorScheme: string; setProperty(name: string, value: string): void }; dataset: Record<string, string | undefined> }
  matchMedia(query: string): { matches: boolean; addEventListener(type: 'change', listener: (event: { matches: boolean }) => void): void }
  /** The theme main put on the URL, so the first paint is already right. */
  themeFromUrl: string | undefined
  /** Slice 58b B19: the recipe main put on the URL for a custom theme, so fonts and effects are right from the first frame. */
  recipeFromUrl: ThemeRecipe | null
  getSettings(): Promise<Selection>
  onSettingsChanged(listener: (settings: Selection) => void): () => void
}

export interface ThemeRuntime {
  start(): void
  currentPalette(): Palette
  /** The theme id now in force; `'custom'` for a custom theme or a preview. */
  currentTheme(): ThemeId | 'custom'
  /** Slice 58a B7: the recipe now in force (colours, fonts, effects, backdrop). */
  currentRecipe(): ThemeRecipe
  /** Slice 58b B20: show `recipe` in this window only (the editor's draft); `null` ends the preview and the selection applies again. */
  preview(recipe: ThemeRecipe | null): void
  onThemeChange(cb: (palette: Palette) => void): () => void
}

export function createThemeRuntime(deps: ThemeRuntimeDeps): ThemeRuntime {
  const media = deps.matchMedia('(prefers-color-scheme: dark)')
  const urlTheme: ThemeId = isThemeId(deps.themeFromUrl) ? deps.themeFromUrl : DEFAULT_THEME
  // What is selected: a built-in id or a custom recipe. Until main answers, the page address decides (B19).
  let selected: { theme: ThemeId | 'custom'; recipe: ThemeRecipe } = deps.recipeFromUrl
    ? { theme: 'custom', recipe: deps.recipeFromUrl }
    : { theme: urlTheme, recipe: BUILTIN_RECIPES[urlTheme] }
  let previewing: ThemeRecipe | null = null
  let theme: ThemeId | 'custom' = selected.theme
  let recipe: ThemeRecipe = selected.recipe
  let palette: Palette = applyRecipe(resolvePalette(recipe.base, media.matches), recipe)
  let started = false
  const listeners = new Set<(palette: Palette) => void>()

  function select(settings: Selection): void {
    const custom = settings.customTheme === null ? undefined : settings.customThemes.find((t) => t.id === settings.customTheme)
    if (custom) selected = { theme: 'custom', recipe: custom.recipe }
    else {
      const id: ThemeId = isThemeId(settings.theme) ? settings.theme : DEFAULT_THEME
      selected = { theme: id, recipe: BUILTIN_RECIPES[id] }
    }
  }

  function apply(): void {
    const nextTheme = previewing ? 'custom' : selected.theme
    // Keep the same object while the value is the same: React reads the recipe as a store snapshot.
    const candidate = previewing ?? selected.recipe
    const nextRecipe = JSON.stringify(candidate) === JSON.stringify(recipe) ? recipe : candidate
    const next = applyRecipe(resolvePalette(nextRecipe.base, media.matches), nextRecipe)
    for (const [name, value] of Object.entries(paletteVars(next))) deps.root.style.setProperty(name, value)
    deps.root.style.colorScheme = next.scheme
    deps.root.dataset['theme'] = nextTheme
    for (const [name, value] of Object.entries(fxAttributes(nextRecipe))) deps.root.dataset[name] = value
    // Compare by value (B7): the base only picks the palette, which is compared itself. A recipe-only change (an effect, the backdrop) notifies too.
    const samePalette = JSON.stringify(next) === JSON.stringify(palette)
    const sameRecipe = JSON.stringify({ ...nextRecipe, base: '' }) === JSON.stringify({ ...recipe, base: '' })
    theme = nextTheme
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
          select(settings)
          apply()
        })
        void deps
          .getSettings()
          .then((settings) => {
            select(settings)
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
    preview(next) {
      previewing = next
      apply()
    },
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
    recipeFromUrl: recipeFromSearch(window.location.search),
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

/** Slice 58b B20: the editor's draft, shown in this window only; `null` ends it. */
export function previewTheme(recipe: ThemeRecipe | null): void {
  instance?.preview(recipe)
}

export function onThemeChange(cb: (palette: Palette) => void): () => void {
  return instance?.onThemeChange(cb) ?? (() => undefined)
}
