import { describe, expect, it } from 'vitest'
import { SHARED_ITEMS, type Profile } from '../src/shared/contracts'
import { dynexPrefill, needsDynexOnboarding } from '../src/renderer/src/profiles/onboarding'
import { validateProfileForm } from '../src/renderer/src/profiles/validation'
import { loginProfilesOf, startableProfiles } from '../src/renderer/src/overview/profileFilters'

const profile = (id: string, over: Partial<Profile> = {}): Profile =>
  ({ id, name: id, color: '#336699', icon: 'T', configDir: `/c/${id}`, isDefault: false, shareFromId: null, sharedItems: [], deletedAt: null, lastAuthState: 'unknown', ...over }) as Profile
const terminal = profile('term', { name: '~/.claude', isDefault: true, sessionsAllowed: false })

describe('needsDynexOnboarding (decision 60)', () => {
  it('is true when ~/.claude is the only live profile', () => {
    expect(needsDynexOnboarding([terminal])).toBe(true)
    expect(needsDynexOnboarding([terminal, profile('gone', { deletedAt: '2026-11-05T00:00:00.000Z' })])).toBe(true)
  })
  it('is false once any other profile exists, and while nothing has loaded', () => {
    expect(needsDynexOnboarding([terminal, profile('dynex')])).toBe(false)
    expect(needsDynexOnboarding([profile('dynex')])).toBe(false)
    expect(needsDynexOnboarding([])).toBe(false)
  })
})

describe('dynexPrefill', () => {
  it('is Dynex, D, the Dynex orange, sharing everything from ~/.claude, telemetry off', () => {
    const prefill = dynexPrefill([terminal])!
    expect(prefill).toMatchObject({ name: 'Dynex', icon: 'D', color: '#d97757', shareFromId: 'term', telemetryEnabled: false, defaultModel: '', defaultPermissionMode: 'default' })
    expect(prefill.sharedItems).toEqual([...SHARED_ITEMS])
  })
  it('passes the normal form validation', () => {
    expect(validateProfileForm(dynexPrefill([terminal])!, [terminal], null)).toEqual({})
  })
  it('is null without a ~/.claude profile to share from', () => {
    expect(dynexPrefill([])).toBeNull()
  })
})

describe('profile lists in the UI', () => {
  const dynex = profile('dynex', { name: 'Dynex' })
  it('the new-session dialog does not list a source-only profile', () => {
    expect(startableProfiles([terminal, dynex]).map((p) => p.id)).toEqual(['dynex'])
    expect(startableProfiles([terminal, profile('gone', { deletedAt: 'x' })])).toEqual([])
  })
  it('Needs me never lists a source-only profile, even with a stale stored needs_login', () => {
    const stale = profile('term', { name: '~/.claude', sessionsAllowed: false, lastAuthState: 'needs_login' })
    const live = profile('dynex', { lastAuthState: 'needs_login' })
    expect(loginProfilesOf([stale, live], {}).map((p) => p.id)).toEqual(['dynex'])
    const status = { state: 'needs_login' } as never
    expect(loginProfilesOf([stale, dynex], { term: status, dynex: status }).map((p) => p.id)).toEqual(['dynex'])
  })
})
