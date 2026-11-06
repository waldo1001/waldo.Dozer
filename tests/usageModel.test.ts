import { describe, expect, it } from 'vitest'
import type { AccountUsage, UsageWindow } from '../src/shared/contracts'
import {
  figures,
  highestWindow,
  panelDot,
  resetText,
  resetTitle,
  statusWord,
  usageLabel,
  usageRows,
  usageTone
} from '../src/renderer/src/usage/usageModel'

const NOW = Date.parse('2026-10-12T10:00:00Z')
const win = (key: string, label: string, percent: number, resetsAt: string | null = '2026-10-12T12:10:00Z'): UsageWindow => ({ key, label, percent, resetsAt })
const usage = (windows: UsageWindow[], sessionIds: string[] = []): AccountUsage => ({ accountId: 'acc', windows, fetchedAt: '2026-10-12T09:59:00Z', sessionIds })
const iso = (offsetMin: number): string => new Date(NOW + offsetMin * 60000).toISOString()

describe('usageTone and statusWord (slice 33 B2)', () => {
  it('1. tone follows the rounded percent', () => {
    expect(usageTone(69)).toBe('calm')
    expect(usageTone(69.5)).toBe('warn')
    expect(usageTone(70)).toBe('warn')
    expect(usageTone(89)).toBe('warn')
    expect(usageTone(89.6)).toBe('failed')
    expect(usageTone(90)).toBe('failed')
    expect(usageTone(130)).toBe('failed')
  })
  it('2. status words', () => {
    expect(statusWord(89)).toBeNull()
    expect(statusWord(90)).toBe('Almost out')
    expect(statusWord(99.4)).toBe('Almost out')
    expect(statusWord(99.6)).toBe('Limit reached')
    expect(statusWord(100)).toBe('Limit reached')
  })
})

describe('usageLabel', () => {
  it('3. maps by key, keeps the server name otherwise', () => {
    expect(usageLabel({ key: 'five_hour', label: '5h', percent: 1, resetsAt: null })).toBe('5-hour')
    expect(usageLabel({ key: 'seven_day', label: '7d', percent: 1, resetsAt: null })).toBe('Weekly')
    expect(usageLabel({ key: 'model:Fable', label: 'Fable', percent: 1, resetsAt: null })).toBe('Fable')
  })
})

describe('resetText and resetTitle', () => {
  it('4. resetText', () => {
    expect(resetText('2026-10-12T12:10:00Z', NOW)).toBe('Resets in 2h 10m')
    expect(resetText('2026-10-15T13:00:00Z', NOW)).toBe('Resets in 3d 3h')
    expect(resetText('2026-10-12T10:05:00Z', NOW)).toBe('Resets in 5m')
    expect(resetText('2026-10-12T10:00:20Z', NOW)).toBe('Resets in 1m')
    expect(resetText('2026-10-12T10:00:00Z', NOW)).toBe('Resetting…')
    expect(resetText('2026-10-12T09:00:00Z', NOW)).toBe('Resetting…')
    expect(resetText(null, NOW)).toBeNull()
  })
  it('5. resetTitle', () => {
    const title = resetTitle('2026-11-08T14:05:00Z', 'en-GB', 'UTC')
    expect(title).toContain('Nov')
    expect(title).toContain('14:05')
    expect(resetTitle(null)).toBeUndefined()
  })
})

describe('usageRows', () => {
  it('6. value text, status word and clamped fill, in order', () => {
    const rows = usageRows(usage([win('five_hour', '5h', 14), win('seven_day', '7d', 93), win('model:Fable', 'Fable', 130)]), NOW)
    expect(rows.map((r) => r.key)).toEqual(['five_hour', 'seven_day', 'model:Fable'])
    expect(rows.map((r) => r.valueText)).toEqual(['14%', 'Almost out · 93%', 'Limit reached · 130%'])
    expect(rows.map((r) => r.fill)).toEqual([14, 93, 100])
    expect(rows.map((r) => r.tone)).toEqual(['calm', 'failed', 'failed'])
    expect(rows[0]?.label).toBe('5-hour')
    expect(usageRows(usage([win('five_hour', '5h', -5)]), NOW)[0]?.fill).toBe(0)
  })
  it('7. no reset gives no text and no title', () => {
    const row = usageRows(usage([win('five_hour', '5h', 10, null)]), NOW)[0]
    expect(row?.resetText).toBeNull()
    expect(row?.resetTitle).toBeUndefined()
  })
})

describe('highestWindow and figures', () => {
  it('8. highestWindow', () => {
    const a = win('five_hour', '5h', 14)
    const b = win('seven_day', '7d', 78)
    const c = win('model:Fable', 'Fable', 59)
    expect(highestWindow(usage([a, b, c]))).toBe(b)
    const t1 = win('seven_day', '7d', 60)
    const t2 = win('model:Fable', 'Fable', 60)
    expect(highestWindow(usage([t1, t2]))).toBe(t1)
    expect(highestWindow(usage([]))).toBeNull()
  })
  it('9. figures ignores sessionIds (P5)', () => {
    expect(figures(null)).toBeNull()
    expect(figures(usage([]))).toBeNull()
    const u = usage([win('five_hour', '5h', 5)], [])
    expect(figures(u)).toBe(u)
  })
})

describe('panelDot', () => {
  const fable = (percent: number, resetsAt: string | null = iso(2280)): AccountUsage => usage([win('five_hour', '5h', 10), win('model:Fable', 'Fable', percent, resetsAt)])
  it('10. only while the panel is not visible', () => {
    expect(panelDot(fable(78), true, NOW)).toBeNull()
    expect(panelDot(fable(78), false, NOW)).toEqual({ tone: 'warn', title: 'Fable 78%, resets in 1d 14h' })
  })
  it('11. other cases', () => {
    expect(panelDot(fable(93), false, NOW)?.tone).toBe('failed')
    expect(panelDot(fable(69), false, NOW)).toBeNull()
    expect(panelDot(null, false, NOW)).toBeNull()
    expect(panelDot(fable(78, null), false, NOW)?.title).toBe('Fable 78%')
    expect(panelDot(fable(78, iso(-10)), false, NOW)?.title).toBe('Fable 78%, resetting…')
  })
})
