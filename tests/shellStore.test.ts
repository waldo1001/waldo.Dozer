import { describe, expect, it } from 'vitest'
import { authStateOf, initialShellState, shellReducer, sortedAccounts, sortedProfiles } from '../src/renderer/src/shell/store'
import type { AccountStatus } from '../src/shared/contracts'
import { makeAccount, makeProfile } from './authFakes'

function status(overrides: Partial<AccountStatus> = {}): AccountStatus {
  return { state: 'logged_in', email: 'a@example.com', organization: 'Org', subscriptionType: 'max', checkedAt: '2026-11-05T10:00:00.000Z', accountChanged: false, warnings: [], ...overrides }
}
const loaded = (accounts = [makeAccount({ id: 'a' })], profiles = [makeProfile({ id: 'p', accountId: 'a' })]) =>
  shellReducer(initialShellState, { type: 'loaded', accounts, profiles })

describe('shellReducer (accounts and profiles, decision 62)', () => {
  it('starts empty, home selected, not loaded', () => {
    expect(initialShellState).toMatchObject({ accounts: [], profiles: [], authByAccount: {}, loaded: false, route: { kind: 'home' } })
  })

  it('loaded stores both lists, marks loaded and drops live statuses of accounts that are gone', () => {
    const a = makeAccount({ id: 'a' })
    const b = makeAccount({ id: 'b', label: 'Test-B' })
    let state = shellReducer(initialShellState, { type: 'loaded', accounts: [a, b], profiles: [] })
    state = shellReducer(state, { type: 'authUpdated', accountId: 'a', status: status() })
    state = shellReducer(state, { type: 'authUpdated', accountId: 'b', status: status() })
    state = shellReducer(state, { type: 'loaded', accounts: [a], profiles: [] })
    expect(state.loaded).toBe(true)
    expect(Object.keys(state.authByAccount)).toEqual(['a'])
  })

  it('never keeps a deleted account or profile', () => {
    const gone = '2026-11-05T00:00:00.000Z'
    const state = shellReducer(initialShellState, {
      type: 'loaded',
      accounts: [makeAccount({ id: 'a' }), makeAccount({ id: 'x', deletedAt: gone })],
      profiles: [makeProfile({ id: 'p' }), makeProfile({ id: 'y', deletedAt: gone })]
    })
    expect(state.accounts.map((a) => a.id)).toEqual(['a'])
    expect(state.profiles.map((p) => p.id)).toEqual(['p'])
  })

  it('authUpdated keeps the latest status per account', () => {
    let state = loaded()
    state = shellReducer(state, { type: 'authUpdated', accountId: 'a', status: status({ state: 'needs_login' }) })
    state = shellReducer(state, { type: 'authUpdated', accountId: 'a', status: status({ state: 'logged_in' }) })
    expect(state.authByAccount['a']?.state).toBe('logged_in')
  })

  it('authUpdated ignores an account the list does not know (a late event after delete)', () => {
    const state = shellReducer(shellReducer(initialShellState, { type: 'loaded', accounts: [], profiles: [] }), { type: 'authUpdated', accountId: 'ghost', status: status() })
    expect(state.authByAccount).toEqual({})
  })

  it('a selected profile or account that disappears falls back to home', () => {
    let state = shellReducer(loaded(), { type: 'select', route: { kind: 'profile', profileId: 'p' } })
    expect(state.route).toEqual({ kind: 'profile', profileId: 'p' })
    state = shellReducer(state, { type: 'loaded', accounts: [makeAccount({ id: 'a' })], profiles: [] })
    expect(state.route).toEqual({ kind: 'home' })
    state = shellReducer(state, { type: 'select', route: { kind: 'account', accountId: 'a' } })
    expect(state.route).toEqual({ kind: 'account', accountId: 'a' })
    state = shellReducer(state, { type: 'loaded', accounts: [], profiles: [] })
    expect(state.route).toEqual({ kind: 'home' })
  })

  it('settings and archive routes survive a reload', () => {
    for (const kind of ['settings', 'archive']) {
      let state = shellReducer(initialShellState, { type: 'select', route: { kind } })
      state = shellReducer(state, { type: 'loaded', accounts: [], profiles: [] })
      expect(state.route).toEqual({ kind })
    }
  })

  it('loadFailed keeps the old lists and records the message', () => {
    let state = loaded()
    state = shellReducer(state, { type: 'loadFailed', message: 'boom' })
    expect(state.profiles).toHaveLength(1)
    expect(state.accounts).toHaveLength(1)
    expect(state.error).toBe('boom')
    state = shellReducer(state, { type: 'loaded', accounts: state.accounts, profiles: state.profiles })
    expect(state.error).toBeNull()
  })
})

describe('authStateOf', () => {
  it('prefers the live status, then the stored state', () => {
    const a = makeAccount({ id: 'a', lastAuthState: 'needs_login' })
    expect(authStateOf(a, {})).toBe('needs_login')
    expect(authStateOf(a, { a: status({ state: 'logged_in' }) })).toBe('logged_in')
  })
})

describe('sortedProfiles and sortedAccounts', () => {
  it('sort by name, ignoring case', () => {
    expect(sortedProfiles([makeProfile({ id: 'c', name: 'test-c' }), makeProfile({ id: 'b', name: 'Test-B' })]).map((p) => p.id)).toEqual(['b', 'c'])
    expect(sortedAccounts([makeAccount({ id: 'c', label: 'Test-C' }), makeAccount({ id: 'b', label: 'test-b' })]).map((a) => a.id)).toEqual(['b', 'c'])
  })
})

describe('session filter', () => {
  it('starts as null', () => {
    expect(initialShellState.sessionFilter).toBeNull()
  })

  it('filterSessions sets it and select keeps it', () => {
    let state = loaded()
    state = shellReducer(state, { type: 'filterSessions', filter: { kind: 'account', accountId: 'a' } })
    state = shellReducer(state, { type: 'select', route: { kind: 'session', sessionId: 'x' } })
    expect(state.sessionFilter).toEqual({ kind: 'account', accountId: 'a' })
  })

  it('filterSessions(null) clears it', () => {
    let state = shellReducer(loaded(), { type: 'filterSessions', filter: { kind: 'profile', profileId: 'p' } })
    state = shellReducer(state, { type: 'filterSessions', filter: null })
    expect(state.sessionFilter).toBeNull()
  })

  it('loaded without account a clears an account filter on a', () => {
    const state = shellReducer(loaded(), { type: 'filterSessions', filter: { kind: 'account', accountId: 'a' } })
    expect(shellReducer(state, { type: 'loaded', accounts: [makeAccount({ id: 'b' })], profiles: [] }).sessionFilter).toBeNull()
  })

  it('loaded without profile p clears a profile filter on p', () => {
    const state = shellReducer(loaded(), { type: 'filterSessions', filter: { kind: 'profile', profileId: 'p' } })
    expect(shellReducer(state, { type: 'loaded', accounts: state.accounts, profiles: [] }).sessionFilter).toBeNull()
  })

  it('loaded with both keeps the filter object', () => {
    const filter = { kind: 'account', accountId: 'a' } as const
    const state = shellReducer(loaded(), { type: 'filterSessions', filter })
    expect(shellReducer(state, { type: 'loaded', accounts: state.accounts, profiles: state.profiles }).sessionFilter).toBe(filter)
  })
})
