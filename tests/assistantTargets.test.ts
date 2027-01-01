import { describe, expect, it } from 'vitest'
import { listProfilesText, listSpacesText, resolveProfile, resolveTarget, type TargetDeps } from '../src/main/assistant/targets'
import type { Account, Profile, Space } from '../src/shared/contracts'
import { makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 152d (D2): the spaces and profiles the Assistant may name, and the target of an action. Pure, on fixtures.

const space = (over: Partial<Space> & { path: string }): Space => ({
  name: over.path.split('/').pop() ?? '',
  lastActivityAt: '2026-11-05T10:00:00.000Z',
  lastProfileId: null,
  defaultProfileId: null,
  active: [],
  done: [],
  historyCount: 0,
  hidden: false,
  ...over
})

interface Fixture {
  spaces?: Space[]
  profiles?: Profile[]
  accounts?: Account[]
  missing?: string[]
}

function deps(f: Fixture = {}): TargetDeps {
  const accounts = f.accounts ?? [makeAccount({ id: 'a1', label: 'Test-Acct' })]
  const missing = f.missing ?? []
  return {
    spaces: () => f.spaces ?? [],
    profiles: () => f.profiles ?? [makeProfile({ id: 'p1', name: 'Test-One', accountId: 'a1' })],
    getAccount: (id) => accounts.find((a) => a.id === id && a.deletedAt === null),
    isDirectory: (path) => !missing.includes(path)
  }
}

describe('listSpacesText', () => {
  it('leaves out hidden spaces and orders by activity, ties by path', () => {
    const text = listSpacesText(
      deps({
        spaces: [
          space({ path: '/w/old', lastActivityAt: '2026-01-01T00:00:00.000Z', defaultProfileId: 'p1' }),
          space({ path: '/w/hidden', hidden: true, lastActivityAt: '2026-12-01T00:00:00.000Z' }),
          space({ path: '/w/b', lastActivityAt: '2026-06-01T00:00:00.000Z', defaultProfileId: 'p1' }),
          space({ path: '/w/a', lastActivityAt: '2026-06-01T00:00:00.000Z', lastProfileId: 'p1' })
        ]
      })
    )
    expect(text.split('\n')).toEqual([
      '1. a | /w/a | profile: Test-One (Test-Acct)',
      '2. b | /w/b | profile: Test-One (Test-Acct)',
      '3. old | /w/old | profile: Test-One (Test-Acct)'
    ])
  })

  it('prints profile: none for a space whose default profile is deleted or on a Codex account', () => {
    const text = listSpacesText(
      deps({
        accounts: [makeAccount({ id: 'a1', label: 'Test-Acct' }), makeAccount({ id: 'cx', label: 'Test-Codex', provider: 'codex' })],
        profiles: [makeProfile({ id: 'p1', name: 'Test-One', accountId: 'a1', deletedAt: '2026-01-01T00:00:00.000Z' }), makeProfile({ id: 'p2', name: 'Test-Cx', accountId: 'cx' })],
        spaces: [space({ path: '/w/a', defaultProfileId: 'p1', lastActivityAt: '2026-02-01T00:00:00.000Z' }), space({ path: '/w/b', defaultProfileId: 'p2', lastActivityAt: '2026-01-01T00:00:00.000Z' })]
      })
    )
    expect(text).toBe('1. a | /w/a | profile: none\n2. b | /w/b | profile: none')
  })

  it('ends with "and 3 more spaces." for 53 and says so for none', () => {
    const many = Array.from({ length: 53 }, (_, i) => space({ path: `/w/s${String(i).padStart(2, '0')}` }))
    const lines = listSpacesText(deps({ spaces: many })).split('\n')
    expect(lines).toHaveLength(51)
    expect(lines[50]).toBe('and 3 more spaces.')
    expect(listSpacesText(deps())).toBe('There are no spaces yet. The user starts a first session in a folder with New session.')
  })
})

describe('listProfilesText', () => {
  it('lists the usable profiles by name, case-insensitive, ties by id; none says so', () => {
    const text = listProfilesText(
      deps({
        accounts: [makeAccount({ id: 'a1', label: 'Test-Acct' }), makeAccount({ id: 'cx', label: 'Test-Codex', provider: 'codex' })],
        profiles: [
          makeProfile({ id: 'p3', name: 'test-b', accountId: 'a1' }),
          makeProfile({ id: 'p1', name: 'Test-A', accountId: 'a1' }),
          makeProfile({ id: 'p2', name: 'Test-Cx', accountId: 'cx' }),
          makeProfile({ id: 'p4', name: 'Test-Gone', accountId: 'a1', deletedAt: '2026-01-01T00:00:00.000Z' })
        ]
      })
    )
    expect(text).toBe('Test-A | account: Test-Acct\ntest-b | account: Test-Acct')
    expect(listProfilesText(deps({ profiles: [] }))).toBe('There is no Claude profile yet.')
  })
})

describe('resolveTarget', () => {
  const base = (): Fixture => ({
    spaces: [space({ path: '/w/proj', defaultProfileId: 'p1' }), space({ path: '/w/hid', hidden: true, defaultProfileId: 'p1' }), space({ path: '/w/nodef', lastProfileId: null })],
    profiles: [makeProfile({ id: 'p1', name: 'Test-One', accountId: 'a1' }), makeProfile({ id: 'p2', name: 'Test-Two', accountId: 'a1' })]
  })

  it('returns each of the five errors of D2 for its case', () => {
    const f = base()
    f.missing = ['/w/proj']
    const notASpace = "That folder is not one of the user's spaces. Call list_spaces and use a path from it."
    expect(resolveTarget(deps(f), { space: '/elsewhere' })).toEqual({ ok: false, error: notASpace })
    expect(resolveTarget(deps(f), { space: '/w/hid' })).toEqual({ ok: false, error: notASpace })
    expect(resolveTarget(deps(f), { space: '/w/proj' })).toEqual({ ok: false, error: 'That folder no longer exists.' })
    f.missing = []
    expect(resolveTarget(deps(f), { space: '/w/proj', profile: 'Nobody' })).toEqual({ ok: false, error: 'No Claude profile is named "Nobody". Call list_profiles.' })
    expect(resolveTarget(deps(f), { space: '/w/nodef' })).toEqual({ ok: false, error: 'That space has no profile yet. Call list_profiles and ask the user which profile to use.' })
  })

  it('accepts a path with a trailing slash and returns space, profile and account', () => {
    const r = resolveTarget(deps(base()), { space: '/w/proj//' })
    expect(r).toMatchObject({ ok: true, space: { path: '/w/proj' }, profile: { id: 'p1' }, account: { id: 'a1' } })
  })

  it('prefers defaultProfileId over lastProfileId', () => {
    const f = base()
    f.spaces = [space({ path: '/w/proj', defaultProfileId: 'p2', lastProfileId: 'p1' })]
    expect(resolveTarget(deps(f), { space: '/w/proj' })).toMatchObject({ ok: true, profile: { id: 'p2' } })
    f.spaces = [space({ path: '/w/proj', defaultProfileId: null, lastProfileId: 'p1' })]
    expect(resolveTarget(deps(f), { space: '/w/proj' })).toMatchObject({ ok: true, profile: { id: 'p1' } })
  })

  it('matches a named profile case-insensitively and trimmed', () => {
    expect(resolveTarget(deps(base()), { space: '/w/proj', profile: '  test-two ' })).toMatchObject({ ok: true, profile: { id: 'p2' } })
  })

  it('two usable profiles of one name give the "Two profiles" error', () => {
    const f = base()
    f.profiles = [makeProfile({ id: 'p1', name: 'Same', accountId: 'a1' }), makeProfile({ id: 'p2', name: 'same', accountId: 'a1' })]
    expect(resolveTarget(deps(f), { space: '/w/proj', profile: 'SAME' })).toEqual({ ok: false, error: 'Two profiles are named "SAME". Ask the user to rename one.' })
  })

  it('a named profile on a Codex account is not usable', () => {
    const f = base()
    f.accounts = [makeAccount({ id: 'a1' }), makeAccount({ id: 'cx', provider: 'codex' })]
    f.profiles = [makeProfile({ id: 'p9', name: 'Test-Cx', accountId: 'cx' })]
    expect(resolveTarget(deps(f), { space: '/w/proj', profile: 'Test-Cx' })).toEqual({ ok: false, error: 'No Claude profile is named "Test-Cx". Call list_profiles.' })
  })
})

describe('resolveProfile (slice 262b)', () => {
  const fixture: Fixture = { profiles: [makeProfile({ id: 'p1', name: 'Test-One', accountId: 'a1' }), makeProfile({ id: 'p2', name: 'Same', accountId: 'a1' }), makeProfile({ id: 'p3', name: 'same', accountId: 'a1' })] }

  it('returns the profile and account for a name, case-insensitive and trimmed', () => {
    expect(resolveProfile(deps(fixture), '  test-one ')).toMatchObject({ ok: true, profile: { id: 'p1' }, account: { id: 'a1' } })
  })

  it('gives the unknown-name and the two-profiles errors', () => {
    expect(resolveProfile(deps(fixture), 'Nobody')).toEqual({ ok: false, error: 'No Claude profile is named "Nobody". Call list_profiles.' })
    expect(resolveProfile(deps(fixture), 'SAME')).toEqual({ ok: false, error: 'Two profiles are named "SAME". Ask the user to rename one.' })
  })
})
