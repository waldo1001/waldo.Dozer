import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DOCK_PACKS } from '../src/main/seasonal/dockPacks'
import { seasonalIconDir, startSeasonalDock, type SeasonalDockDeps } from '../src/main/seasonal/dockIcon'

const icon = (id: string): string => join('/icons', `${id}.png`) // join: the code joins with the platform separator

// Slice 165c B12: the seasonal Dock icon (Mac only), on a fake clock, fake settings, fake setIcon and fake timers.
function harness(platform: NodeJS.Platform, start: Date) {
  const state = {
    now: start,
    settings: { seasonalDecorations: true, seasonalPacksOff: [] } as ReturnType<SeasonalDockDeps['settings']>,
    icons: [] as string[],
    timers: [] as Array<{ cb: () => void; ms: number; cleared: boolean }>
  }
  const deps: SeasonalDockDeps = {
    platform,
    now: () => state.now,
    settings: () => state.settings,
    setIcon: (path) => state.icons.push(path),
    iconDir: '/icons',
    setTimer: (cb, ms) => {
      const timer = { cb, ms, cleared: false }
      state.timers.push(timer)
      return timer
    },
    clearTimer: (handle) => {
      ;(handle as { cleared: boolean }).cleared = true
    }
  }
  return { state, deps }
}

describe('seasonal Dock icon (slice 165c B12)', () => {
  it('win32 never sets an icon and arms no timer', () => {
    const { state, deps } = harness('win32', new Date(2026, 11, 25, 12))
    const dock = startSeasonalDock(deps)
    dock.refresh()
    dock.stop()
    expect(state.icons).toEqual([])
    expect(state.timers).toEqual([])
  })

  it('darwin on 20 Nov sets nothing; on 1 Dec it sets christmas once, not again the same day', () => {
    const { state, deps } = harness('darwin', new Date(2026, 10, 20, 12))
    const dock = startSeasonalDock(deps)
    dock.refresh()
    expect(state.icons).toEqual([])
    state.now = new Date(2026, 11, 1, 12)
    dock.refresh()
    expect(state.icons).toEqual([icon('christmas')])
    state.now = new Date(2026, 11, 1, 18)
    dock.refresh()
    expect(state.icons).toEqual([icon('christmas')])
    dock.stop()
  })

  it('switching the decorations off after christmas sets default.png', () => {
    const { state, deps } = harness('darwin', new Date(2026, 11, 25, 12))
    const dock = startSeasonalDock(deps)
    expect(state.icons).toEqual([icon('christmas')])
    state.settings = { seasonalDecorations: false, seasonalPacksOff: [] }
    dock.refresh()
    expect(state.icons).toEqual([icon('christmas'), icon('default')])
    dock.refresh()
    expect(state.icons).toHaveLength(2)
    dock.stop()
  })

  it('a run that never had a pack never sets default.png', () => {
    const { state, deps } = harness('darwin', new Date(2026, 10, 20, 12))
    const dock = startSeasonalDock(deps)
    state.settings = { seasonalDecorations: false, seasonalPacksOff: [] }
    dock.refresh()
    expect(state.icons).toEqual([])
    dock.stop()
  })

  it('the new year pack uses its own icon and the timer fires at the next local midnight', () => {
    const { state, deps } = harness('darwin', new Date(2026, 11, 31, 20))
    const dock = startSeasonalDock(deps)
    expect(state.icons).toEqual([icon('newyear')])
    const timer = state.timers.at(-1)!
    expect(timer.ms).toBeGreaterThanOrEqual(4 * 3600 * 1000)
    expect(timer.ms).toBeLessThanOrEqual(4 * 3600 * 1000 + 5000)
    state.now = new Date(2027, 0, 2, 0, 0, 1)
    timer.cb()
    expect(state.icons).toEqual([icon('newyear'), icon('christmas')])
    dock.stop()
    expect(state.timers.at(-1)!.cleared).toBe(true)
  })

  it('seasonalIconDir: packaged resources/seasonal, unpackaged the repo folder', () => {
    expect(seasonalIconDir({ isPackaged: true, resourcesPath: '/R', mainDir: '/M' })).toBe(join('/R', 'seasonal'))
    expect(seasonalIconDir({ isPackaged: false, resourcesPath: '/R', mainDir: '/M' })).toBe(resolve('/M', '../../resources/seasonal'))
  })

  it('every DOCK_PACKS id and default has a 1024 x 1024 PNG in the repo', () => {
    for (const id of [...DOCK_PACKS, 'default']) {
      const png = readFileSync(join(__dirname, '..', 'resources', 'seasonal', `${id}.png`))
      expect(png.subarray(1, 4).toString('latin1')).toBe('PNG')
      expect(png.readUInt32BE(16)).toBe(1024)
      expect(png.readUInt32BE(20)).toBe(1024)
    }
  })
})
