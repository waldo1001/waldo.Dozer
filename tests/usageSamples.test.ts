import { describe, expect, it, vi } from 'vitest'
import type { UsageWindow } from '../src/shared/contracts'
import { UsageMeter } from '../src/main/usage/meter'
import { createUsageSamples } from '../src/main/usage/samples'

// Slice 169a (A2): the usage samples of the current window, in memory.
const w = (percent: number, resetsAt: string | null = '2026-12-14T15:00:00.000Z'): UsageWindow[] => [{ key: 'five_hour', label: '5-hour', percent, resetsAt }]
const t = (n: number): string => new Date(Date.parse('2026-12-14T10:00:00.000Z') + n * 60_000).toISOString()

describe('createUsageSamples', () => {
  it('equal windows add one sample, a new percent a second', () => {
    const s = createUsageSamples()
    s.add('a1', w(10), t(0))
    s.add('a1', w(10), t(1))
    expect(s.list('a1')).toHaveLength(1)
    s.add('a1', w(12), t(2))
    expect(s.list('a1')).toEqual([{ at: t(0), windows: w(10) }, { at: t(2), windows: w(12) }])
  })

  it('an empty window list is ignored', () => {
    const s = createUsageSamples()
    s.add('a1', [], t(0))
    expect(s.list('a1')).toEqual([])
  })

  it('a changed resetsAt on windows[0] empties the ring first (a new window)', () => {
    const s = createUsageSamples()
    s.add('a1', w(10), t(0))
    s.add('a1', w(20), t(1))
    s.add('a1', w(3, '2026-12-14T20:00:00.000Z'), t(2))
    expect(s.list('a1')).toEqual([{ at: t(2), windows: w(3, '2026-12-14T20:00:00.000Z') }])
  })

  it('a null resetsAt on either side does not empty the ring', () => {
    const s = createUsageSamples()
    s.add('a1', w(10, null), t(0))
    s.add('a1', w(20, '2026-12-14T20:00:00.000Z'), t(1))
    expect(s.list('a1')).toHaveLength(2)
  })

  it('max: 3 and five different adds keep the 3 newest', () => {
    const s = createUsageSamples({ max: 3 })
    for (let i = 1; i <= 5; i++) s.add('a1', w(i), t(i))
    expect(s.list('a1').map((x) => x.windows[0]!.percent)).toEqual([3, 4, 5])
  })

  it('an unknown account is [] and list returns a copy', () => {
    const s = createUsageSamples()
    expect(s.list('x')).toEqual([])
    s.add('a1', w(10), t(0))
    s.list('a1').pop()
    expect(s.list('a1')).toHaveLength(1)
  })
})

describe('UsageMeter onFigures', () => {
  it('ingest calls the spy with the account, the windows and an ISO string', () => {
    const onFigures = vi.fn()
    const meter = new UsageMeter({ enabled: true, emit: () => undefined, emitStatus: () => undefined, onFigures })
    const windows: UsageWindow[] = [{ key: 'codex_primary', label: 'Monthly', percent: 2, resetsAt: null }]
    meter.ingest('a1', windows)
    expect(onFigures).toHaveBeenCalledTimes(1)
    const [id, got, at] = onFigures.mock.calls[0]!
    expect(id).toBe('a1')
    expect(got).toEqual(windows)
    expect(new Date(at as string).toISOString()).toBe(at)
    meter.dispose()
  })

  it('an exception of onFigures does not reach the meter', () => {
    const meter = new UsageMeter({ enabled: true, emit: () => undefined, emitStatus: () => undefined, onFigures: () => { throw new Error('boom') } })
    expect(() => meter.ingest('a1', [{ key: 'k', label: 'L', percent: 1, resetsAt: null }])).not.toThrow()
    expect(meter.get('a1')).not.toBeNull()
    meter.dispose()
  })
})
