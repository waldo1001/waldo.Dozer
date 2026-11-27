import { describe, expect, it } from 'vitest'
import type { AccountStatus } from '../src/shared/contracts'
import { attentionCount, attentionLabel, settingsSelected } from '../src/renderer/src/shell/settingsPill'

const acc = (id: string, lastAuthState: string, extra: Record<string, unknown> = {}) => ({ id, lastAuthState: lastAuthState as never, ...extra })
const live = (state: AccountStatus['state']): AccountStatus => ({ state, email: null, organization: null, subscriptionType: null, checkedAt: '2026-11-24T00:00:00.000Z', accountChanged: false }) as AccountStatus

describe('attentionCount (slice 103, P4 and P8)', () => {
  it('counts only the accounts that need a login or failed their check', () => {
    expect(attentionCount([acc('a', 'logged_in'), acc('b', 'needs_login'), acc('c', 'unknown')], {})).toBe(1)
  })

  it('the live status wins over the stored state', () => {
    expect(attentionCount([acc('a', 'logged_in')], { a: live('error') })).toBe(1)
  })

  it('a pending account change alone is not attention', () => {
    expect(attentionCount([acc('a', 'logged_in', { pendingAccountChange: true })], {})).toBe(0)
  })
})

describe('attentionLabel', () => {
  it('singular and plural', () => {
    expect(attentionLabel(1)).toBe('1 account needs attention')
    expect(attentionLabel(3)).toBe('3 accounts need attention')
  })
})

describe('settingsSelected', () => {
  it('Settings, profile and account screens keep the row highlighted', () => {
    for (const kind of ['settings', 'profile', 'account']) expect(settingsSelected(kind)).toBe(true)
    for (const kind of ['brain', 'archive', 'home']) expect(settingsSelected(kind)).toBe(false)
  })
})
