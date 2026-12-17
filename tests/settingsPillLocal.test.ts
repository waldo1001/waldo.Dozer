import { describe, expect, it } from 'vitest'
import type { AccountStatus } from '../src/shared/contracts'
import { attentionCount } from '../src/renderer/src/shell/settingsPill'

// Slice 186c (B10.5, P10): an unreachable local server is a badge, never the amber count.
const live = (state: AccountStatus['state']): AccountStatus => ({ state, email: null, organization: null, subscriptionType: null, checkedAt: '2026-12-17T00:00:00.000Z', accountChanged: false, warnings: [] })

describe('attentionCount with a local account', () => {
  it('a local account in error does not count; a Claude account in error still does', () => {
    const local = { id: 'l', lastAuthState: 'error' as const, provider: 'local' as const }
    const claude = { id: 'c', lastAuthState: 'error' as const }
    expect(attentionCount([local], {})).toBe(0)
    expect(attentionCount([local], { l: live('error') })).toBe(0)
    expect(attentionCount([claude], {})).toBe(1)
    expect(attentionCount([local, claude], { l: live('error'), c: live('error') })).toBe(1)
  })

  it('a Codex account in error still counts', () => {
    expect(attentionCount([{ id: 'x', lastAuthState: 'error' as const, provider: 'codex' as const }], {})).toBe(1)
  })
})
