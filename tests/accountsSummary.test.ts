import { describe, expect, it } from 'vitest'
import { accountSummary, subscriptionLabel } from '../src/renderer/src/accounts/summary'
import type { AccountStatus } from '../src/shared/contracts'

function status(overrides: Partial<AccountStatus> = {}): AccountStatus {
  return { state: 'logged_in', email: 'a@example.com', organization: 'Org', subscriptionType: 'max', checkedAt: '2026-11-05T10:00:00.000Z', accountChanged: false, warnings: [], ...overrides }
}

describe('accountSummary', () => {
  it('shows email, organization and subscription when reported', () => {
    expect(accountSummary(status())).toEqual({ kind: 'details', email: 'a@example.com', organization: 'Org', subscription: 'Max' })
  })

  it('says details are not reported when logged in with neither email nor organization', () => {
    const summary = accountSummary(status({ email: null, organization: null, subscriptionType: 'max' }))
    expect(summary).toEqual({ kind: 'not_reported', subscription: 'Max' })
  })

  it('still shows what is there when only one of the two is missing', () => {
    expect(accountSummary(status({ organization: null }))).toMatchObject({ kind: 'details', email: 'a@example.com', organization: null })
    expect(accountSummary(status({ email: null }))).toMatchObject({ kind: 'details', email: null, organization: 'Org' })
  })

  it('is signed out for needs_login, unknown for no status, failed for error', () => {
    expect(accountSummary(status({ state: 'needs_login', email: null, organization: null }))).toEqual({ kind: 'signed_out' })
    expect(accountSummary(null)).toEqual({ kind: 'unknown' })
    expect(accountSummary(status({ state: 'error', email: null, organization: null, warnings: ['x'] }))).toEqual({ kind: 'failed' })
    expect(accountSummary(status({ state: 'checking' }))).toEqual({ kind: 'unknown' })
  })
})

describe('subscriptionLabel', () => {
  it('capitalizes, and is null for nothing', () => {
    expect(subscriptionLabel('max')).toBe('Max')
    expect(subscriptionLabel(null)).toBeNull()
  })
})
