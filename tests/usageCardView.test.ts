import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AccountUsage, AccountUsageStatus } from '../src/shared/contracts'
// `lib/api` reads `window` when imported; the markup is static, so no call is ever made.
vi.mock('../src/renderer/src/lib/api', () => ({ api: { usage: { fetch: vi.fn(), status: vi.fn() }, on: () => () => undefined } }))

import { UsageCardView } from '../src/renderer/src/usage/UsageCard'

const NOW = Date.now()
const iso = (min: number): string => new Date(NOW + min * 60000).toISOString()
const usage: AccountUsage = {
  accountId: 'acc',
  fetchedAt: iso(-1),
  sessionIds: [],
  windows: [
    { key: 'five_hour', label: '5h', percent: 42, resetsAt: iso(130) },
    { key: 'seven_day', label: '7d', percent: 93, resetsAt: iso(4000) }
  ]
}
const view = (status: AccountUsageStatus): string => renderToStaticMarkup(createElement(UsageCardView, { status, nowMs: NOW, onRefresh: () => {} }))

describe('UsageCardView (slice 49 B4)', () => {
  it('23. loading', () => {
    const out = view({ kind: 'loading' })
    expect(out).toContain('Loading usage…')
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Refreshing…"[^>]*title="Refreshing…"/)
    expect(out).toContain('ui-icon-spin')
    expect(out).toContain('aria-label="Usage"')
    expect(out).toContain('<h3>Usage</h3>')
  })
  it('24. unavailable and failed', () => {
    const un = view({ kind: 'unavailable' })
    expect(un).toContain('This login has no plan limits.')
    const failed = view({ kind: 'failed' })
    expect(failed).toContain('Usage could not be loaded.')
    expect(failed).toMatch(/<button(?![^>]*disabled)[^>]*aria-label="Refresh"[^>]*title="Refresh"/)
    expect(failed).not.toContain('ui-icon-spin')
  })
  it('25. figures', () => {
    const out = view({ kind: 'figures', usage, refreshing: false, lastRefreshFailed: false })
    for (const t of ['5-hour', '42%', 'Weekly', 'Almost out · 93%', 'Updated ', 'role="meter"', 'Resets in']) expect(out).toContain(t)
    expect(out).not.toContain('Refresh failed.')
    expect(out).toMatch(/<button(?![^>]*disabled)[^>]*aria-label="Refresh"[^>]*title="Refresh"/)
    expect(out).not.toContain('ui-icon-spin')
  })
  it('25b. refreshing figures disable the button', () => {
    const out = view({ kind: 'figures', usage, refreshing: true, lastRefreshFailed: false })
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Refreshing…"[^>]*title="Refreshing…"/)
    expect(out).toContain('ui-icon-spin')
    expect(out).toContain('Weekly')
  })
  it('26. a failed refresh keeps the rows and says so', () => {
    const out = view({ kind: 'figures', usage, refreshing: false, lastRefreshFailed: true })
    expect(out).toContain('Refresh failed.')
    expect(out).toContain('Almost out · 93%')
  })
  it('27. off renders nothing', () => {
    expect(view({ kind: 'off' })).toBe('')
  })
})
