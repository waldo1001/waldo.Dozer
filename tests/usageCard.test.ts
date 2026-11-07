import { describe, expect, it } from 'vitest'
import type { AccountUsage, AccountUsageStatus } from '../src/shared/contracts'
import { cardBody, shouldFetch, updatedText } from '../src/renderer/src/usage/usageCardRules'

const usage: AccountUsage = { accountId: 'a', fetchedAt: '2026-11-07T13:32:00.000Z', sessionIds: [], windows: [] }
const figuresStatus: AccountUsageStatus = { kind: 'figures', usage, refreshing: false, lastRefreshFailed: false }

describe('updatedText (slice 49 B4.7)', () => {
  it('20. same day gives the time, another day the date and the time', () => {
    const fetchedAt = '2026-11-07T13:32:00.000Z' // 14:32 in Brussels (CET)
    const sameDay = Date.parse('2026-11-07T20:00:00.000Z')
    expect(updatedText(fetchedAt, sameDay, 'en-GB', 'Europe/Brussels')).toBe('Updated 14:32')
    const nextDay = Date.parse('2026-11-08T09:00:00.000Z')
    expect(updatedText(fetchedAt, nextDay, 'en-GB', 'Europe/Brussels')).toBe('Updated 7 Nov 14:32')
    const prevDay = Date.parse('2026-11-07T14:00:00.000Z')
    expect(updatedText('2026-11-06T13:32:00.000Z', prevDay, 'en-GB', 'Europe/Brussels')).toBe('Updated 6 Nov 14:32')
  })
  it('20b. the day is the local day, not the UTC day', () => {
    // 23:30 UTC on 6 Nov is 00:30 on 7 Nov in Brussels: same local day as 7 Nov 08:00 Brussels.
    expect(updatedText('2026-11-06T23:30:00.000Z', Date.parse('2026-11-07T07:00:00.000Z'), 'en-GB', 'Europe/Brussels')).toBe('Updated 00:30')
  })
})

describe('cardBody (slice 49 B4.6)', () => {
  it('21. one body per status kind', () => {
    expect(cardBody({ kind: 'loading' })).toBe('loading')
    expect(cardBody({ kind: 'unavailable' })).toBe('unavailable')
    expect(cardBody({ kind: 'failed' })).toBe('failed')
    expect(cardBody(figuresStatus)).toBe('figures')
    expect(cardBody({ kind: 'off' })).toBe('none')
  })
})

describe('shouldFetch (slice 49 B4.2, B4.3)', () => {
  it('22. only logged in, and not when the meter is off', () => {
    expect(shouldFetch('needs_login', null)).toBe(false)
    expect(shouldFetch('unknown', null)).toBe(false)
    expect(shouldFetch('logged_in', { kind: 'off' })).toBe(false)
    expect(shouldFetch('logged_in', null)).toBe(true)
  })
  it('22b. the decision follows the status: switching the meter back on (off to loading) wants a fetch', () => {
    expect(shouldFetch('logged_in', { kind: 'off' })).toBe(false)
    expect(shouldFetch('logged_in', { kind: 'loading' })).toBe(true)
    expect(shouldFetch('logged_in', figuresStatus)).toBe(true)
    expect(shouldFetch('logged_in', { kind: 'unavailable' })).toBe(true)
    expect(shouldFetch('logged_in', { kind: 'failed' })).toBe(true)
  })
})
