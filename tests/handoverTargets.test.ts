import { describe, expect, it } from 'vitest'
import { chatHandoverTargets, handoverTargets } from '../src/main/handover/targets'
import { makeAccount, makeProfile } from './fakes/sessionsHarness'

describe('handoverTargets (B7)', () => {
  const accounts = [
    makeAccount({ id: 'S', label: 'Source' }),
    makeAccount({ id: 'T1', label: 'Beta' }),
    makeAccount({ id: 'T2', label: 'Needs', lastAuthState: 'needs_login' }),
    makeAccount({ id: 'T3', label: 'Gone', deletedAt: '2026-11-05T10:00:00.000Z' }),
    makeAccount({ id: 'T4', label: 'alpha' })
  ]
  const profiles = [
    makeProfile({ id: 'ps', name: 'On source', accountId: 'S' }),
    makeProfile({ id: 'p1b', name: 'Zed', accountId: 'T1' }),
    makeProfile({ id: 'p1a', name: 'Amy', accountId: 'T1' }),
    makeProfile({ id: 'p1x', name: 'Deleted', accountId: 'T1', deletedAt: '2026-11-05T10:00:00.000Z' }),
    makeProfile({ id: 'p2', name: 'On T2', accountId: 'T2' }),
    makeProfile({ id: 'p3', name: 'On T3', accountId: 'T3' }),
    makeProfile({ id: 'p4', name: 'On T4', accountId: 'T4' }),
    makeProfile({ id: 'pn', name: 'No account', accountId: null }),
    makeProfile({ id: 'pu', name: 'Unknown account', accountId: 'nope' })
  ]

  it('lists only live profiles on other, live, logged-in accounts, sorted by account label then profile name', () => {
    expect(handoverTargets(profiles, accounts, 'S')).toEqual([
      { profileId: 'p4', accountId: 'T4' },
      { profileId: 'p1a', accountId: 'T1' },
      { profileId: 'p1b', accountId: 'T1' }
    ])
  })

  it('without a known source account every logged-in account counts, the source included', () => {
    expect(handoverTargets(profiles, accounts, null).map((t) => t.profileId)).toEqual(['p4', 'p1a', 'p1b', 'ps'])
  })
})

describe('chatHandoverTargets (45c, B21)', () => {
  const accounts = [
    makeAccount({ id: 'S', label: 'Source' }),
    makeAccount({ id: 'T1', label: 'Beta' }),
    makeAccount({ id: 'T2', label: 'Needs', lastAuthState: 'needs_login' }),
    makeAccount({ id: 'T3', label: 'Gone', deletedAt: '2026-11-05T10:00:00.000Z' }),
    makeAccount({ id: 'T4', label: 'alpha' }),
    makeAccount({ id: 'T5', label: 'Beta' })
  ]

  it('drops the source, a deleted account and a logged-out one; sorted by label, then id', () => {
    expect(chatHandoverTargets(accounts, 'S')).toEqual(['T4', 'T1', 'T5'])
  })

  it('without a known source account every logged-in account counts', () => {
    expect(chatHandoverTargets(accounts, null)).toEqual(['T4', 'T1', 'T5', 'S'])
    expect(chatHandoverTargets(accounts, undefined)).toEqual(['T4', 'T1', 'T5', 'S'])
  })

  it('no accounts, no targets', () => {
    expect(chatHandoverTargets([], 'S')).toEqual([])
  })
})

describe('handoverTargets and chatHandoverTargets with a provider (slice 84a, B1)', () => {
  const accounts = [
    makeAccount({ id: 'CS', label: 'Copilot source', provider: 'copilot' }),
    makeAccount({ id: 'C1', label: 'Copilot one', provider: 'copilot' }),
    makeAccount({ id: 'C2', label: 'Copilot out', provider: 'copilot', lastAuthState: 'needs_login' }),
    makeAccount({ id: 'CL', label: 'Claude', provider: 'claude' }),
    makeAccount({ id: 'CX', label: 'Codex', provider: 'codex' })
  ]
  const profiles = [
    makeProfile({ id: 'pcs', name: 'On source', accountId: 'CS' }),
    makeProfile({ id: 'pc1', name: 'On one', accountId: 'C1' }),
    makeProfile({ id: 'pc2', name: 'On logged out', accountId: 'C2' }),
    makeProfile({ id: 'pcl', name: 'On Claude', accountId: 'CL' }),
    makeProfile({ id: 'pcx', name: 'On Codex', accountId: 'CX' })
  ]

  it('copilot lists only the logged-in Copilot accounts other than the source', () => {
    expect(handoverTargets(profiles, accounts, 'CS', 'copilot')).toEqual([{ profileId: 'pc1', accountId: 'C1' }])
    expect(chatHandoverTargets(accounts, 'CS', 'copilot')).toEqual(['C1'])
  })

  it('without the argument the Claude list is unchanged: no Copilot and no Codex account', () => {
    expect(handoverTargets(profiles, accounts, 'CS')).toEqual([{ profileId: 'pcl', accountId: 'CL' }])
    expect(chatHandoverTargets(accounts, 'CS')).toEqual(['CL'])
    expect(handoverTargets(profiles, accounts, 'CS', 'claude')).toEqual([{ profileId: 'pcl', accountId: 'CL' }])
  })
})
