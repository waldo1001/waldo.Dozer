import { describe, expect, it } from 'vitest'
import type { AccountUsage } from '../src/shared/contracts'
import { bandText, untilReset, usageBar, usageTone, visibleUsage } from '../src/renderer/src/chat/usageBand'

const NOW = Date.parse('2026-10-12T10:00:00Z')
const min = (m: number) => new Date(NOW + m * 60000).toISOString()

describe('usageBar', () => {
  it('33. ten cells, rounded, clamped', () => {
    expect(usageBar(0)).toBe('░░░░░░░░░░')
    expect(usageBar(34)).toBe('███░░░░░░░')
    expect(usageBar(100)).toBe('██████████')
    expect(usageBar(130)).toBe('██████████')
    expect(usageBar(-5)).toBe('░░░░░░░░░░')
  })
})

describe('untilReset', () => {
  it('34. minutes, hours and days; never negative; empty without a reset', () => {
    expect(untilReset('2026-10-12T12:10:00Z', NOW)).toBe('2h10m')
    expect(untilReset('2026-10-15T13:00:00Z', NOW)).toBe('3d3h')
    expect(untilReset('2026-10-12T10:05:00Z', NOW)).toBe('5m')
    expect(untilReset('2026-10-12T09:00:00Z', NOW)).toBe('0m')
    expect(untilReset(null, NOW)).toBe('')
  })
})

describe('usageTone', () => {
  it('35. 70 warns, 90 fails', () => {
    expect(usageTone(69)).toBe('ok')
    expect(usageTone(70)).toBe('warn')
    expect(usageTone(89.6)).toBe('warn')
    expect(usageTone(90)).toBe('failed')
  })
})

const usage = (over: Partial<AccountUsage> = {}): AccountUsage => ({
  accountId: 'a1',
  fetchedAt: min(0),
  sessionIds: ['s1'],
  windows: [
    { key: 'five_hour', label: '5h', percent: 24, resetsAt: min(92) },
    { key: 'seven_day', label: '7d', percent: 60, resetsAt: min(3900) },
    { key: 'model:Fable', label: 'Fable', percent: 0, resetsAt: min(3900) }
  ],
  ...over
})

describe('bandText', () => {
  it('36. is the mod text, three spaces between items, no arrow without a reset', () => {
    expect(bandText(usage(), NOW)).toBe('5h ██░░░░░░░░ 24% ↻1h32m   7d ██████░░░░ 60% ↻2d17h   Fable ░░░░░░░░░░ 0% ↻2d17h')
    const noReset = usage({ windows: [{ key: 'five_hour', label: '5h', percent: 24, resetsAt: null }] })
    expect(bandText(noReset, NOW)).toBe('5h ██░░░░░░░░ 24%')
  })
})

describe('visibleUsage', () => {
  it('37. only a session whose process runs sees the figures', () => {
    const u = usage()
    expect(visibleUsage(null, 's1')).toBeNull()
    expect(visibleUsage(u, 's2')).toBeNull()
    expect(visibleUsage(usage({ windows: [] }), 's1')).toBeNull()
    expect(visibleUsage(u, 's1')).toBe(u)
  })
})
