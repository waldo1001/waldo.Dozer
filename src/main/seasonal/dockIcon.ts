import { join, resolve } from 'node:path'
import type { AppSettings } from '../../shared/contracts'
import { activePack, nextLocalMidnight, type SeasonalPackId } from '../../shared/seasonal'
import { DOCK_PACKS } from './dockPacks'

/** Slice 165c B12: what the Dock icon touches, so a test can fake it. */
export interface SeasonalDockDeps {
  platform: NodeJS.Platform
  now(): Date
  settings(): Pick<AppSettings, 'seasonalDecorations' | 'seasonalPacksOff'>
  setIcon(path: string): void
  iconDir: string
  setTimer(cb: () => void, ms: number): unknown
  clearTimer(handle: unknown): void
}

/** The same one second past midnight as the renderer runtime (B3.2). */
const MARGIN_MS = 1000

/** B12.4: the folder of the Dock PNGs, in the packaged app and in a development run. */
export function seasonalIconDir(input: { isPackaged: boolean; resourcesPath: string; mainDir: string }): string {
  return input.isPackaged ? join(input.resourcesPath, 'seasonal') : resolve(input.mainDir, '../../resources/seasonal')
}

/**
 * B12: Mac only. Sets the Dock icon of the active pack and recomputes at each local midnight and on `refresh()` (window focus, a settings change).
 * Going back to no pack sets default.png, but only when this run set a seasonal icon before: a run without a pack never calls setIcon.
 */
export function startSeasonalDock(deps: SeasonalDockDeps): { refresh(): void; stop(): void } {
  if (deps.platform !== 'darwin') return { refresh: () => undefined, stop: () => undefined }
  let shown: SeasonalPackId | null = null
  let timer: unknown = null
  let stopped = false

  function recompute(): void {
    if (stopped) return
    const date = deps.now()
    const next = activePack(date, deps.settings(), DOCK_PACKS)
    if (next !== shown) {
      if (next !== null) deps.setIcon(join(deps.iconDir, `${next}.png`))
      else deps.setIcon(join(deps.iconDir, 'default.png'))
      shown = next
    }
    if (timer !== null) deps.clearTimer(timer)
    timer = deps.setTimer(recompute, nextLocalMidnight(date).getTime() + MARGIN_MS - date.getTime())
  }

  recompute()
  return {
    refresh: recompute,
    stop() {
      stopped = true
      if (timer !== null) deps.clearTimer(timer)
    }
  }
}
