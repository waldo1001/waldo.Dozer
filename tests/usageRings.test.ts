import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { UsageWindow } from '../src/shared/contracts'
import { ringDash, ringTitle, shortResetText } from '../src/renderer/src/usage/usageModel'
import { UsageRing } from '../src/renderer/src/usage/UsageRing'

const NOW = Date.UTC(2026, 10, 10, 12, 0, 0)
const iso = (min: number): string => new Date(NOW + min * 60000).toISOString()
const win = (over: Partial<UsageWindow>): UsageWindow => ({ key: 'five_hour', label: '5h', percent: 9, resetsAt: iso(288), ...over })
const ring = (w: UsageWindow): string => renderToStaticMarkup(createElement(UsageRing, { window: w, nowMs: NOW }))
const count = (s: string, needle: string): number => s.split(needle).length - 1

describe('shortResetText (slice 60 B16)', () => {
  it('drops "Resets in "', () => {
    expect(shortResetText(iso(288), NOW)).toBe('4h 48m')
    expect(shortResetText(iso(7200), NOW)).toBe('5d 0h')
    expect(shortResetText(iso(12), NOW)).toBe('12m')
    expect(shortResetText(iso(-5), NOW)).toBe('Resetting…')
    expect(shortResetText(null, NOW)).toBeNull()
  })
})

describe('ringDash (slice 60 B18)', () => {
  it('is the arc length over the circumference', () => {
    expect(ringDash(0)).toBe('0 125.66')
    expect(ringDash(50)).toBe('62.83 125.66')
    expect(ringDash(100)).toBe('125.66 125.66')
  })
})

describe('ringTitle (slice 60 B17)', () => {
  it('status words live in the tooltip', () => {
    expect(ringTitle(win({ key: 'seven_day', label: '7d', percent: 93, resetsAt: null }))).toBe('Weekly: Almost out · 93%')
    expect(ringTitle(win({ key: 'seven_day', label: '7d', percent: 100, resetsAt: null }))).toBe('Weekly: Limit reached · 100%')
  })
  it('adds the reset date', () => {
    expect(ringTitle(win({}), 'en-GB', 'UTC').startsWith('5-hour: 9%, resets ')).toBe(true)
  })
})

describe('UsageRing (slice 60 B14, B15)', () => {
  it('renders the label, percent, reset and the meter', () => {
    const out = ring(win({}))
    for (const t of ['usage-ring-item tone-calm', '>5h<', '>9%<', '>4h 48m<', 'role="meter"', 'aria-valuenow="9"', 'aria-label="5-hour"', 'stroke-dasharray']) expect(out).toContain(t)
  })
  it('93 is failed', () => {
    expect(ring(win({ percent: 93 }))).toContain('tone-failed')
  })
  it('0 draws no arc', () => {
    expect(count(ring(win({ percent: 0 })), '<circle')).toBe(1)
    expect(count(ring(win({ percent: 40 })), '<circle')).toBe(2)
  })
})
