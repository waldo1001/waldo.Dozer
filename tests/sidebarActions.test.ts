import { describe, expect, it } from 'vitest'
import type { AccountStatus } from '../src/shared/contracts'
import { chatOnLabel, profileRowActions, sessionWithLabel } from '../src/renderer/src/sidebarActions/model'
import { makeAccount, makeProfile } from './fakes/sessionsHarness'

const p = makeProfile({ id: 'p', name: 'Test-A', accountId: 'a' })
const acc = (over = {}) => makeAccount({ id: 'a', label: 'waldo@x', lastAuthState: 'logged_in', ...over })
const status = (state: AccountStatus['state']): Record<string, AccountStatus> => ({
  a: { state, email: null, organization: null, subscriptionType: null, checkedAt: '2026-11-08T00:00:00.000Z', accountChanged: false } as AccountStatus
})

describe('profileRowActions (P4)', () => {
  it('a logged-in profile gets both targets', () => {
    expect(profileRowActions(p, [acc()], {})).toEqual({ profileId: 'p', accountId: 'a', accountLabel: 'waldo@x' })
  })

  it('unknown and checking still get actions', () => {
    expect(profileRowActions(p, [acc({ lastAuthState: 'unknown' })], {})).not.toBeNull()
    expect(profileRowActions(p, [acc({ lastAuthState: 'checking' })], {})).not.toBeNull()
  })

  it('needs_login and error get none', () => {
    expect(profileRowActions(p, [acc()], status('needs_login'))).toBeNull()
    expect(profileRowActions(p, [acc()], status('error'))).toBeNull()
  })

  it('no account, a deleted account and a deleted profile get none', () => {
    expect(profileRowActions({ ...p, accountId: null }, [acc()], {})).toBeNull()
    expect(profileRowActions(p, [acc({ deletedAt: '2026-11-01T00:00:00.000Z' })], {})).toBeNull()
    expect(profileRowActions({ ...p, deletedAt: '2026-11-01T00:00:00.000Z' }, [acc()], {})).toBeNull()
  })

  it('a profile on a Copilot account gets its quick actions like any other; the login rule is the same (slice 74c, decision 743 lapses)', () => {
    expect(profileRowActions(p, [acc({ provider: 'copilot' })], {})).toEqual({ profileId: 'p', accountId: 'a', accountLabel: 'waldo@x' })
    expect(profileRowActions(p, [acc({ provider: 'copilot', lastAuthState: 'unknown' })], {})).not.toBeNull()
    expect(profileRowActions(p, [acc({ provider: 'copilot' })], status('needs_login'))).toBeNull()
  })

  it('labels', () => {
    expect(sessionWithLabel('Work')).toBe('New session with Work')
    expect(chatOnLabel('waldo@x')).toBe('New chat on waldo@x')
  })
})
