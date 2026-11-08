import './effects.css'
import './motion.css'
import './ifacto/ifacto.css'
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
  /** The theme id now in force (37c: the backdrop needs the id, not only the palette). */
  currentTheme(): ThemeId
  onThemeChange(cb: (palette: Palette) => void): () => void
}

export function createThemeRuntime(deps: ThemeRuntimeDeps): ThemeRuntime {
  const media = deps.matchMedia('(prefers-color-scheme: dark)')
  let theme: ThemeId = isThemeId(deps.themeFromUrl) ? deps.themeFromUrl : DEFAULT_THEME
  let palette: Palette = resolvePalette(theme, media.matches)
  let started = false
  const listeners = new Set<(palette: Palette) => void>()

  function apply(): void {
    const next = resolvePalette(theme, media.matches)
    for (const [name, value] of Object.entries(paletteVars(next))) deps.root.style.setProperty(name, value)
    deps.root.style.colorScheme = next.scheme
    deps.root.dataset['theme'] = theme
    if (next === palette) return
    palette = next
    if (started) for (const cb of [...listeners]) cb(next)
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

export function currentTheme(): ThemeId {
  return instance?.currentTheme() ?? DEFAULT_THEME
}

export function onThemeChange(cb: (palette: Palette) => void): () => void {
  return instance?.onThemeChange(cb) ?? (() => undefined)
}
