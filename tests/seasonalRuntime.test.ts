import { describe, expect, it } from 'vitest'
import { createSeasonRuntime, type SeasonRuntimeDeps } from '../src/renderer/src/seasonal/runtime'
import type { SeasonalPackId } from '../src/shared/seasonal'

// Slice 165a B3: the renderer runtime, with fake deps like the motion gate's test.
type Settings = { seasonalDecorations: boolean; seasonalPacksOff: SeasonalPackId[] }

function setup(start: Date, over: Partial<SeasonRuntimeDeps> = {}, settings: Settings = { seasonalDecorations: true, seasonalPacksOff: [] }) {
  let now = start
  let resolve: (s: Settings) => void = () => undefined
  const dataset: Record<string, string | undefined> = {}
  const style = new Map<string, string>()
  let changed: (s: Settings) => void = () => undefined
  let focus: () => void = () => undefined
  const timers: { cb: () => void; ms: number; handle: number; cleared: boolean }[] = []
  const deps: SeasonRuntimeDeps = {
    root: { dataset, style: { setProperty: (n, v) => void style.set(n, v), removeProperty: (n) => void style.delete(n) } },
    now: () => now,
    fixedDate: null,
    available: () => ['christmas', 'newyear'],
    getSettings: () => new Promise<Settings>((r) => (resolve = r)),
    onSettingsChanged: (l) => {
      changed = l
      return () => undefined
    },
    onFocus: (l) => {
      focus = l
    },
    setTimer: (cb, ms) => {
      const t = { cb, ms, handle: timers.length + 1, cleared: false }
      timers.push(t)
      return t.handle
    },
    clearTimer: (h) => {
      const t = timers.find((x) => x.handle === h)
      if (t) t.cleared = true
    },
    isLightPalette: () => false,
    ...over
  }
  const runtime = createSeasonRuntime(deps)
  return { runtime, dataset, style, timers, setNow: (d: Date) => (now = d), resolve: () => resolve(settings), changed: (s: Settings) => changed(s), focus: () => focus() }
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

describe('season runtime (slice 165a B3)', () => {
  it('is none until the first settings answer, then the active pack with its symbol', async () => {
    const t = setup(new Date(2026, 11, 25, 12))
    t.runtime.start()
    expect(t.dataset['season']).toBe('none')
    expect(t.runtime.current()).toBeNull()
    t.resolve()
    await flush()
    expect(t.dataset['season']).toBe('christmas')
    expect(t.runtime.current()).toBe('christmas')
    expect(t.style.get('--season-symbol')).toMatch(/^url\("data:image\/svg\+xml,/)
    expect(t.style.get('--season-snow')).toBe('#f4f1ea')
  })

  it('arms a timer to the next local midnight plus a second and switches the pack when it fires, then re-arms', async () => {
    const t = setup(new Date(2026, 11, 30, 23, 59, 0))
    t.runtime.start()
    t.resolve()
    await flush()
    expect(t.dataset['season']).toBe('christmas')
    const armed = t.timers.filter((x) => !x.cleared)
    expect(armed).toHaveLength(1)
    expect(armed[0]?.ms).toBe(61_000)
    t.setNow(new Date(2026, 11, 31, 0, 0, 1))
    armed[0]?.cb()
    expect(t.runtime.current()).toBe('newyear')
    expect(t.dataset['season']).toBe('newyear')
    const rearmed = t.timers.filter((x) => !x.cleared)
    expect(rearmed).toHaveLength(1)
    // 00:00:01 on 31 Dec: 23 h 59 min 59 s to the next midnight, plus the 1 s margin.
    expect(rearmed[0]?.ms).toBe(24 * 3600 * 1000)
  })

  it('settings:changed with the main switch off sets none and removes both variables', async () => {
    const t = setup(new Date(2026, 11, 25, 12))
    t.runtime.start()
    t.resolve()
    await flush()
    t.changed({ seasonalDecorations: false, seasonalPacksOff: [] })
    expect(t.dataset['season']).toBe('none')
    expect(t.style.has('--season-symbol')).toBe(false)
    expect(t.style.has('--season-snow')).toBe(false)
  })

  it('recomputes on window focus', async () => {
    const t = setup(new Date(2026, 10, 20, 12))
    t.runtime.start()
    t.resolve()
    await flush()
    expect(t.dataset['season']).toBe('none')
    t.setNow(new Date(2026, 11, 2, 12))
    t.focus()
    expect(t.dataset['season']).toBe('christmas')
  })

  it('a fixed date wins and arms no timer', async () => {
    const t = setup(new Date(2030, 0, 1), { fixedDate: new Date(2026, 11, 25) })
    t.runtime.start()
    t.resolve()
    await flush()
    expect(t.dataset['season']).toBe('christmas')
    expect(t.timers).toHaveLength(0)
  })

  it('a light palette gets the blue-grey snow', async () => {
    const t = setup(new Date(2026, 11, 25, 12), { isLightPalette: () => true })
    t.runtime.start()
    t.resolve()
    await flush()
    expect(t.style.get('--season-snow')).toBe('#d9e2ec')
  })

  it('onChange fires when the pack changes', async () => {
    const t = setup(new Date(2026, 11, 25, 12))
    const seen: (SeasonalPackId | null)[] = []
    t.runtime.onChange((id) => seen.push(id))
    t.runtime.start()
    t.resolve()
    await flush()
    t.changed({ seasonalDecorations: true, seasonalPacksOff: ['christmas'] })
    expect(seen).toEqual(['christmas', null])
  })
})
