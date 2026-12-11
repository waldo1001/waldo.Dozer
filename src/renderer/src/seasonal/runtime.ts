import type { AppSettings } from '../../../shared/contracts'
import { PACK_GREETINGS, activePack, isGreetingDay, nextLocalMidnight, seasonDateFromSearch, type SeasonalPackId } from '../../../shared/seasonal'
import { currentPalette, onThemeChange } from '../theme/runtime'
import { isDarkBackground } from './canvas'
import { SEASON_ART, availablePacks } from './packs'

type SeasonSettings = Pick<AppSettings, 'seasonalDecorations' | 'seasonalPacksOff'>

/** Slice 165a B3: what the runtime touches, so a test can fake it (like the motion gate's deps). */
export interface SeasonRuntimeDeps {
  root: { dataset: Record<string, string | undefined>; style: { setProperty(n: string, v: string): void; removeProperty(n: string): void } }
  now(): Date
  fixedDate: Date | null
  available(): readonly SeasonalPackId[]
  getSettings(): Promise<SeasonSettings>
  onSettingsChanged(l: (s: SeasonSettings) => void): () => void
  onFocus(l: () => void): void
  setTimer(cb: () => void, ms: number): unknown
  clearTimer(handle: unknown): void
  isLightPalette(): boolean
  /** Optional: the theme changed, so the snow cap colour may need to flip. */
  onPaletteChange?(l: () => void): void
}

export interface SeasonRuntime {
  start(): void
  current(): SeasonalPackId | null
  /** The greeting of the day (B10), or null: it changes at midnight inside one pack (24 Dec), so React reads it too. */
  greeting(): string | null
  onChange(cb: (id: SeasonalPackId | null) => void): () => void
}

/** The colour of the packed snow on the message box (B8): champagne on a dark theme, a cold blue-grey on a light one. */
const SNOW_ON_DARK = '#f4f1ea'
const SNOW_ON_LIGHT = '#d9e2ec'
const MARGIN_MS = 1000

/** Off (`none`) until the first settings answer: a person who switched the decorations off never sees one at startup. */
export function createSeasonRuntime(deps: SeasonRuntimeDeps): SeasonRuntime {
  let settings: SeasonSettings | null = null
  let id: SeasonalPackId | null = null
  let greeting: string | null = null
  let timer: unknown = null
  const listeners = new Set<(id: SeasonalPackId | null) => void>()

  function today(): Date {
    if (deps.fixedDate) return new Date(deps.fixedDate.getFullYear(), deps.fixedDate.getMonth(), deps.fixedDate.getDate(), 12, 0, 0, 0)
    return deps.now()
  }

  function publish(next: SeasonalPackId | null, date: Date): void {
    const art = next ? SEASON_ART[next] : undefined
    deps.root.dataset['season'] = next ?? 'none'
    if (next && art) {
      deps.root.style.setProperty('--season-symbol', `url("${art.symbolMask}")`)
      deps.root.style.setProperty('--season-snow', deps.isLightPalette() ? SNOW_ON_LIGHT : SNOW_ON_DARK)
      deps.root.dataset['seasonMotion'] = art.symbolMotion
    } else {
      deps.root.style.removeProperty('--season-symbol')
      deps.root.style.removeProperty('--season-snow')
      delete deps.root.dataset['seasonMotion']
    }
    const nextGreeting = next && isGreetingDay(next, date) ? PACK_GREETINGS[next] : null
    const changed = next !== id || nextGreeting !== greeting
    id = next
    greeting = nextGreeting
    if (changed) for (const cb of [...listeners]) cb(next)
  }

  function recompute(): void {
    if (settings === null) return
    const date = today()
    publish(activePack(date, settings, deps.available()), date)
    if (timer !== null) deps.clearTimer(timer)
    timer = null
    if (deps.fixedDate === null) timer = deps.setTimer(recompute, nextLocalMidnight(date).getTime() + MARGIN_MS - date.getTime())
  }

  return {
    start() {
      deps.root.dataset['season'] = 'none'
      try {
        deps.onSettingsChanged((s) => {
          settings = s
          recompute()
        })
        deps.onFocus(recompute)
        deps.onPaletteChange?.(() => {
          if (id !== null) publish(id, today())
        })
        void deps
          .getSettings()
          .then((s) => {
            settings = s
            recompute()
          })
          .catch(() => undefined)
      } catch {
        console.warn('Season runtime: could not reach the main process; no decorations.')
      }
    },
    current: () => id,
    greeting: () => greeting,
    onChange(cb) {
      listeners.add(cb)
      return () => void listeners.delete(cb)
    }
  }
}

let instance: SeasonRuntime | undefined

/** Called by `main.tsx` right after the theme runtime (it reads the palette). */
export function startSeasonRuntime(): void {
  instance = createSeasonRuntime({
    root: document.documentElement,
    now: () => new Date(),
    fixedDate: seasonDateFromSearch(window.location.search),
    available: availablePacks,
    getSettings: () => window.claunes.settings.get(),
    onSettingsChanged: (cb) => window.claunes.on('settings:changed', cb),
    onFocus: (cb) => window.addEventListener('focus', cb),
    setTimer: (cb, ms) => window.setTimeout(cb, ms),
    clearTimer: (handle) => window.clearTimeout(handle as number),
    isLightPalette: () => !isDarkBackground(currentPalette().bg),
    onPaletteChange: (cb) => void onThemeChange(cb)
  })
  instance.start()
}

export function currentSeason(): SeasonalPackId | null {
  return instance?.current() ?? null
}

/** The greeting line of today (B10), or null. */
export function currentGreeting(): string | null {
  return instance?.greeting() ?? null
}

export function onSeasonChange(cb: () => void): () => void {
  return instance?.onChange(() => cb()) ?? (() => undefined)
}
