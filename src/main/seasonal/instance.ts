import { app } from 'electron'
import { basename } from 'node:path'
import { appSettings } from '../appSettings/instance'
import { log } from '../platform/log'
import { seasonalIconDir, startSeasonalDock } from './dockIcon'

let dock: { refresh(): void; stop(): void } | undefined

/** B12.6: a test copy (CLAUNES_TEST_COPY=1) with CLAUNES_SEASON_DATE=YYYY-MM-DD uses that date (noon), like the page does. */
function seasonNow(): Date {
  const fixed = process.env['CLAUNES_TEST_COPY'] === '1' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(process.env['CLAUNES_SEASON_DATE'] ?? '') : null
  return fixed ? new Date(Number(fixed[1]), Number(fixed[2]) - 1, Number(fixed[3]), 12, 0, 0, 0) : new Date()
}

/** Slice 165c B12: from `src/main/index.ts` after `app.whenReady()`. Calling it twice is a no-op. Mac only: elsewhere nothing starts. */
export function startSeasonalDockIcon(): void {
  if (dock) return
  dock = startSeasonalDock({
    platform: process.platform,
    now: seasonNow,
    settings: appSettings,
    setIcon: (path) => {
      app.dock?.setIcon(path)
      log('info', 'seasonal', 'dock icon set', { file: basename(path) })
    },
    iconDir: seasonalIconDir({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, mainDir: __dirname }),
    setTimer: (cb, ms) => {
      const timer = setTimeout(cb, ms)
      timer.unref?.()
      return timer
    },
    clearTimer: (handle) => clearTimeout(handle as NodeJS.Timeout)
  })
  // B12.2: a focus of any window recomputes too (the Mac may have slept over midnight).
  app.on('browser-window-focus', () => dock?.refresh())
}

/** B12.2: called by `settings.update` after the settings changed. Before startSeasonalDockIcon it does nothing. */
export function refreshSeasonalDock(): void {
  dock?.refresh()
}
