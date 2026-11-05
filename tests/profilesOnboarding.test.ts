import { describe, expect, it } from 'vitest'
import { SHARED_ITEMS, type Profile } from '../src/shared/contracts'
import { firstProfilePrefill, needsFirstProfile } from '../src/renderer/src/profiles/onboarding'
import { SWATCHES, validateProfileForm } from '../src/renderer/src/profiles/validation'
import { loginProfilesOf, startableProfiles } from '../src/renderer/src/overview/profileFilters'

const profile = (id: string, over: Partial<Profile> = {}): Profile =>
  ({ id, name: id, color: '#336699', icon: 'T', configDir: `/c/${id}`, isDefault: false, shareFromId: null, sharedItems: [], deletedAt: null, lastAuthState: 'unknown', ...over }) as Profile
const terminal = profile('term', { name: '~/.claude', isDefault: true, sessionsAllowed: false })

describe('needsFirstProfile (decision 60)', () => {
  it('is true when ~/.claude is the only live profile', () => {
    expect(needsFirstProfile([terminal])).toBe(true)
    expect(needsFirstProfile([terminal, profile('gone', { deletedAt: '2026-11-05T00:00:00.000Z' })])).toBe(true)
  })
  it('is false once any other profile exists, and while nothing has loaded', () => {
    expect(needsFirstProfile([terminal, profile('test-first')])).toBe(false)
    expect(needsFirstProfile([profile('test-first')])).toBe(false)
    expect(needsFirstProfile([])).toBe(false)
  })
})

describe('firstProfilePrefill (decision 61)', () => {
  it('has an empty name and icon, the first swatch, sharing everything from ~/.claude, telemetry off', () => {
    const prefill = firstProfilePrefill([terminal])!
    expect(prefill).toMatchObject({ name: '', icon: '', color: SWATCHES[0], shareFromId: 'term', telemetryEnabled: false, defaultModel: '', defaultPermissionMode: 'default' })
    expect(prefill.sharedItems).toEqual([...SHARED_ITEMS])
    expect(prefill.sharedItems).toHaveLength(6)
  })
  it('does not pass the normal form validation until a name and an icon are given', () => {
    const prefill = firstProfilePrefill([terminal])!
    expect(validateProfileForm(prefill, [terminal], null)).toMatchObject({ name: expect.any(String), icon: expect.any(String) })
    expect(validateProfileForm({ ...prefill, name: 'Test-First', icon: 'T' }, [terminal], null)).toEqual({})
  })
  it('is null without a ~/.claude profile to share from', () => {
    expect(firstProfilePrefill([])).toBeNull()
  })
})

describe('profile lists in the UI', () => {
  const testFirst = profile('test-first', { name: 'Test-First' })
  it('the new-session dialog does not list a source-only profile', () => {
    expect(startableProfiles([terminal, testFirst]).map((p) => p.id)).toEqual(['test-first'])
    expect(startableProfiles([terminal, profile('gone', { deletedAt: 'x' })])).toEqual([])
  })
  it('Needs me never lists a source-only profile, even with a stale stored needs_login', () => {
    const stale = profile('term', { name: '~/.claude', sessionsAllowed: false, lastAuthState: 'needs_login' })
    const live = profile('test-first', { lastAuthState: 'needs_login' })
    expect(loginProfilesOf([stale, live], {}).map((p) => p.id)).toEqual(['test-first'])
    const status = { state: 'needs_login' } as never
    expect(loginProfilesOf([stale, testFirst], { term: status, 'test-first': status }).map((p) => p.id)).toEqual(['test-first'])
  })
})
