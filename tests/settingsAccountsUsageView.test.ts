import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AccountUsage, AccountUsageStatus, UsageWindow } from '../src/shared/contracts'
// `lib/api` reads `window` when imported; the markup is static, so no call is ever made.
vi.mock('../src/renderer/src/lib/api', () => ({ api: { usage: { fetch: vi.fn(), status: vi.fn() }, on: () => () => undefined } }))

import { AccountRowUsage } from '../src/renderer/src/usage/AccountRowUsage'
import { UsageRing } from '../src/renderer/src/usage/UsageRing'
import { ringTitle } from '../src/renderer/src/usage/usageModel'

const NOW = new Date(2026, 10, 25, 12, 0, 0).getTime() // local noon: "one minute ago" is the same local day in every time zone (slice 204)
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
const view = (status: AccountUsageStatus | null): string => renderToStaticMarkup(createElement(AccountRowUsage, { status, nowMs: NOW }))

describe('AccountRowUsage (slice 108 B2)', () => {
  it('10. loading', () => {
    const out = view({ kind: 'loading' })
    expect(out).toContain('class="account-row-usage"')
    expect(out).toContain('Loading…')
  })
  it('11. unavailable and failed', () => {
    expect(view({ kind: 'unavailable' })).toContain('No plan limits')
    expect(view({ kind: 'failed' })).toContain('Usage unavailable')
  })
  it('12. figures: one ring per window, in order, with the Updated line in the title', () => {
    const out = view({ kind: 'figures', usage, refreshing: false, lastRefreshFailed: false })
    expect(out.match(/usage-ring-item/g)).toHaveLength(2)
    expect(out.indexOf('>5h<')).toBeLessThan(out.indexOf('>7d<'))
    expect(out).toMatch(/title="[^"]*(&#10;|\n)Updated \d/)
  })
  it('13. null and off render nothing', () => {
    expect(view(null)).toBe('')
    expect(view({ kind: 'off' })).toBe('')
  })
})

describe('UsageRing (slice 108 B3.2)', () => {
  it('14. without titleSuffix the title is exactly ringTitle', () => {
    const w: UsageWindow = { key: 'five_hour', label: '5h', percent: 42, resetsAt: iso(130) }
    const out = renderToStaticMarkup(createElement(UsageRing, { window: w, nowMs: NOW }))
    expect(out).toContain(`title="${ringTitle(w).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`)
  })
})
