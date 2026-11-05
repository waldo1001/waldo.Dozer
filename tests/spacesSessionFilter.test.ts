import { describe, expect, it } from 'vitest'
import { emptyFilterNote, filterLabel, filterSpacesBySession, matchesFilter, sessionAccountId } from '../src/renderer/src/spaces/sessionFilter'
import type { SessionFilter } from '../src/renderer/src/shell/store'
import type { Space } from '../src/shared/contracts'
import { makeAccount, makeProfile } from './authFakes'
import { summary } from './overviewHelpers'

function space(name: string, over: Partial<Space> = {}): Space {
  return { path: `/w/${name}`, name, lastActivityAt: '2026-11-01T00:00:00.000Z', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false, ...over }
}
const onAccount = (accountId: string): SessionFilter => ({ kind: 'account', accountId })
const ids = (spaces: Space[]): string[] => spaces.flatMap((s) => s.active.map((a) => a.id))

describe('sessionAccountId', () => {
  it('the recorded account wins over the profile\'s current one', () => {
    expect(sessionAccountId(summary({ accountId: 'A', profileId: 'p' }), [makeProfile({ id: 'p', accountId: 'B' })])).toBe('A')
  })

  it('falls back to the profile\'s account, then null', () => {
    const profiles = [makeProfile({ id: 'p', accountId: 'B' })]
    expect(sessionAccountId(summary({ profileId: 'p' }), profiles)).toBe('B')
    expect(sessionAccountId(summary({ profileId: 'nobody' }), profiles)).toBeNull()
  })

  it('treats an empty accountId as absent', () => {
    expect(sessionAccountId(summary({ accountId: '', profileId: 'p' }), [makeProfile({ id: 'p', accountId: 'B' })])).toBe('B')
  })
})

describe('filterSpacesBySession', () => {
  it('account filter after a profile move: the recorded account still matches', () => {
    const profiles = [makeProfile({ id: 'p', accountId: 'B' })]
    const spaces = [space('x', { active: [summary({ id: 's1', accountId: 'A', profileId: 'p' })] })]
    expect(ids(filterSpacesBySession(spaces, onAccount('A'), profiles))).toEqual(['s1'])
    expect(filterSpacesBySession(spaces, onAccount('B'), profiles)).toEqual([])
  })

  it('does not use the union of the account\'s profiles', () => {
    const profiles = [makeProfile({ id: 'p1', accountId: 'A' }), makeProfile({ id: 'p2', accountId: 'A' })]
    const spaces = [space('x', { active: [summary({ id: 's1', accountId: 'A', profileId: 'p1' }), summary({ id: 's2', accountId: 'B', profileId: 'p2' })] })]
    expect(ids(filterSpacesBySession(spaces, onAccount('A'), profiles))).toEqual(['s1'])
  })

  it('profile filter keeps the sessions of that profile', () => {
    const spaces = [space('x', { active: [summary({ id: 's1', profileId: 'p1' }), summary({ id: 's2', profileId: 'p2' })] })]
    expect(ids(filterSpacesBySession(spaces, { kind: 'profile', profileId: 'p2' }, []))).toEqual(['s2'])
  })

  it('drops spaces without a match and keeps the order', () => {
    const match = (id: string): ReturnType<typeof summary> => summary({ id, accountId: 'A' })
    const spaces = [space('a', { active: [match('1')] }), space('b', { active: [summary({ id: '2', accountId: 'B' })] }), space('c', { active: [match('3')] })]
    expect(filterSpacesBySession(spaces, onAccount('A'), []).map((s) => s.name)).toEqual(['a', 'c'])
  })

  it('a kept space has no Done group and is not hidden', () => {
    const spaces = [space('h', { hidden: true, historyCount: 3, done: [summary({ status: 'done' })], active: [summary({ id: 'm', accountId: 'A' })] })]
    expect(filterSpacesBySession(spaces, onAccount('A'), [])[0]).toMatchObject({ hidden: false, historyCount: 0, done: [] })
  })

  it('keeps the order of the active sessions', () => {
    const spaces = [space('x', { active: [summary({ id: 'm2', accountId: 'A' }), summary({ id: 'm1', accountId: 'A' })] })]
    expect(ids(filterSpacesBySession(spaces, onAccount('A'), []))).toEqual(['m2', 'm1'])
  })

  it('a handover continuation counts for its target account, the Done source does not', () => {
    const spaces = [
      space('x', { done: [summary({ id: 'src', accountId: 'A', status: 'done' })], active: [summary({ id: 'c', accountId: 'B', continuedFromId: 'src' })] })
    ]
    expect(ids(filterSpacesBySession(spaces, onAccount('B'), []))).toEqual(['c'])
    expect(filterSpacesBySession(spaces, onAccount('A'), [])).toEqual([])
  })

  it('a null filter returns a new array with the same spaces', () => {
    const spaces = [space('x', { active: [summary({ id: 's1' })] })]
    const result = filterSpacesBySession(spaces, null, [])
    expect(result).toEqual(spaces)
    expect(result).not.toBe(spaces)
  })
})

describe('matchesFilter', () => {
  it('matches by profile id and by account id', () => {
    expect(matchesFilter(summary({ profileId: 'p1' }), { kind: 'profile', profileId: 'p1' }, [])).toBe(true)
    expect(matchesFilter(summary({ profileId: 'p1' }), { kind: 'profile', profileId: 'p2' }, [])).toBe(false)
    expect(matchesFilter(summary({ accountId: 'A' }), onAccount('A'), [])).toBe(true)
  })
})

describe('filterLabel and emptyFilterNote', () => {
  const accounts = [makeAccount({ id: 'A', label: 'Test-A' })]
  const profiles = [makeProfile({ id: 'p', name: 'Test-P' })]
  it('names the target', () => {
    expect(filterLabel(onAccount('A'), profiles, accounts)).toBe('Open sessions on Test-A')
    expect(filterLabel({ kind: 'profile', profileId: 'p' }, profiles, accounts)).toBe('Open sessions of Test-P')
    expect(filterLabel(onAccount('zz'), profiles, accounts)).toBe('Open sessions on an unknown account')
    expect(filterLabel({ kind: 'profile', profileId: 'zz' }, profiles, accounts)).toBe('Open sessions of an unknown profile')
  })
  it('the empty note', () => {
    expect(emptyFilterNote(onAccount('A'), profiles, accounts)).toBe('No open session on Test-A.')
    expect(emptyFilterNote({ kind: 'profile', profileId: 'p' }, profiles, accounts)).toBe('No open session of Test-P.')
  })
})
