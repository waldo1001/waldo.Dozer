import { describe, expect, it } from 'vitest'
import { SHARED_ITEMS } from '../src/shared/contracts'
import { firstProfilePrefill, onboardingStage } from '../src/renderer/src/profiles/onboarding'
import { SWATCHES, validateProfileForm } from '../src/renderer/src/profiles/validation'
import { startableProfiles } from '../src/renderer/src/overview/profileFilters'
import { makeAccount, makeProfile } from './authFakes'

const gone = '2026-11-05T00:00:00.000Z'

describe('onboardingStage (decision 61: generic, no names)', () => {
  it('asks for the first account while there is no live account', () => {
    expect(onboardingStage([], [])).toBe('add-account')
    expect(onboardingStage([makeAccount({ deletedAt: gone })], [])).toBe('add-account')
  })
  it('asks for the first profile once an account exists but no live profile does', () => {
    expect(onboardingStage([makeAccount()], [])).toBe('create-profile')
    expect(onboardingStage([makeAccount()], [makeProfile({ deletedAt: gone })])).toBe('create-profile')
  })
  it('is ready with an account and a profile', () => {
    expect(onboardingStage([makeAccount()], [makeProfile({ accountId: 'a1' })])).toBe('ready')
  })
})

describe('firstProfilePrefill (decisions 9, 61)', () => {
  const account = makeAccount({ id: 'a1' })
  it('has an empty name and icon, the first swatch, the first account, all six items shared, telemetry off', () => {
    const prefill = firstProfilePrefill([account])!
    expect(prefill).toMatchObject({ name: '', icon: '', color: SWATCHES[0], accountId: 'a1', mcpServerNames: [], telemetryEnabled: false, defaultModel: '', defaultPermissionMode: 'default' })
    expect(prefill.sharedItems).toEqual([...SHARED_ITEMS])
    expect(prefill.sharedItems).toHaveLength(6)
  })
  it('preselects the first live account, by label', () => {
    expect(firstProfilePrefill([makeAccount({ id: 'z', label: 'Zed' }), makeAccount({ id: 'a', label: 'Alpha' }), makeAccount({ id: 'd', label: 'Dead', deletedAt: gone })])!.accountId).toBe('a')
  })
  it('does not pass the normal form validation until a name and an icon are given', () => {
    const prefill = firstProfilePrefill([account])!
    expect(validateProfileForm(prefill, [], [account], null)).toMatchObject({ name: expect.any(String), icon: expect.any(String) })
    expect(validateProfileForm({ ...prefill, name: 'Test-First', icon: 'T' }, [], [account], null)).toEqual({})
  })
  it('is null without a live account', () => {
    expect(firstProfilePrefill([])).toBeNull()
    expect(firstProfilePrefill([makeAccount({ deletedAt: gone })])).toBeNull()
  })
})

describe('startableProfiles', () => {
  it('lists profiles whose account is live, and no others', () => {
    const accounts = [makeAccount({ id: 'a1' }), makeAccount({ id: 'a2', deletedAt: gone })]
    const list = [
      makeProfile({ id: 'ok', accountId: 'a1' }),
      makeProfile({ id: 'loose', accountId: null }),
      makeProfile({ id: 'dead-acc', accountId: 'a2' }),
      makeProfile({ id: 'gone', accountId: 'a1', deletedAt: gone })
    ]
    expect(startableProfiles(list, accounts).map((p) => p.id)).toEqual(['ok'])
  })
})
