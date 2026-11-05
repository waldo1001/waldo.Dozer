import { describe, expect, it } from 'vitest'
import { authStateOf, initialShellState, shellReducer, sortedProfiles } from '../src/renderer/src/shell/store'
import type { AccountStatus, Profile } from '../src/shared/contracts'
import { makeProfile } from './authFakes'

function status(overrides: Partial<AccountStatus> = {}): AccountStatus {
  return { state: 'logged_in', email: 'a@example.com', organization: 'Org', subscriptionType: 'max', checkedAt: '2026-11-05T10:00:00.000Z', accountChanged: false, warnings: [], ...overrides }
}

describe('shellReducer', () => {
  it('starts empty, home selected, not loaded', () => {
    expect(initialShellState).toMatchObject({ profiles: [], authByProfile: {}, loaded: false, route: { kind: 'home' } })
  })

  it('profilesLoaded stores the list, marks loaded and drops auth entries of profiles that are gone', () => {
    const a = makeProfile({ id: 'a' })
    const b = makeProfile({ id: 'b', name: 'Test-B' })
    let state = shellReducer(initialShellState, { type: 'profilesLoaded', profiles: [a, b] })
    state = shellReducer(state, { type: 'authUpdated', profileId: 'a', status: status() })
    state = shellReducer(state, { type: 'authUpdated', profileId: 'b', status: status() })
    state = shellReducer(state, { type: 'profilesLoaded', profiles: [a] })
    expect(state.loaded).toBe(true)
    expect(Object.keys(state.authByProfile)).toEqual(['a'])
  })

  it('authUpdated keeps the latest status per profile', () => {
    let state = shellReducer(initialShellState, { type: 'profilesLoaded', profiles: [makeProfile({ id: 'a' })] })
    state = shellReducer(state, { type: 'authUpdated', profileId: 'a', status: status({ state: 'needs_login' }) })
    state = shellReducer(state, { type: 'authUpdated', profileId: 'a', status: status({ state: 'logged_in' }) })
    expect(state.authByProfile['a']?.state).toBe('logged_in')
  })

  it('authUpdated ignores a profile the list does not know (a late event after delete)', () => {
    const state = shellReducer(shellReducer(initialShellState, { type: 'profilesLoaded', profiles: [] }), { type: 'authUpdated', profileId: 'ghost', status: status() })
    expect(state.authByProfile).toEqual({})
  })

  it('selecting a profile that disappears falls back to home', () => {
    const a = makeProfile({ id: 'a' })
    let state = shellReducer(initialShellState, { type: 'profilesLoaded', profiles: [a] })
    state = shellReducer(state, { type: 'select', route: { kind: 'profile', profileId: 'a' } })
    expect(state.route).toEqual({ kind: 'profile', profileId: 'a' })
    state = shellReducer(state, { type: 'profilesLoaded', profiles: [] })
    expect(state.route).toEqual({ kind: 'home' })
  })

  it('settings route survives a profile reload', () => {
    let state = shellReducer(initialShellState, { type: 'select', route: { kind: 'settings' } })
    state = shellReducer(state, { type: 'profilesLoaded', profiles: [] })
    expect(state.route).toEqual({ kind: 'settings' })
  })

  it('loadFailed keeps the old list and records the message', () => {
    const a = makeProfile({ id: 'a' })
    let state = shellReducer(initialShellState, { type: 'profilesLoaded', profiles: [a] })
    state = shellReducer(state, { type: 'loadFailed', message: 'boom' })
    expect(state.profiles).toHaveLength(1)
    expect(state.error).toBe('boom')
    state = shellReducer(state, { type: 'profilesLoaded', profiles: [a] })
    expect(state.error).toBeNull()
  })
})

describe('authStateOf', () => {
  it('prefers the live status, then the stored state', () => {
    const p = makeProfile({ id: 'a', lastAuthState: 'needs_login' })
    expect(authStateOf(p, {})).toBe('needs_login')
    expect(authStateOf(p, { a: status({ state: 'logged_in' }) })).toBe('logged_in')
  })
})

describe('sortedProfiles', () => {
  it('puts the default profile first, then by name', () => {
    const list: Profile[] = [makeProfile({ id: 'c', name: 'Test-C' }), makeProfile({ id: 'd', name: 'Test-D', isDefault: true }), makeProfile({ id: 'b', name: 'Test-B' })]
    expect(sortedProfiles(list).map((p) => p.id)).toEqual(['d', 'b', 'c'])
  })
})
