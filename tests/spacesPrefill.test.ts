import { describe, expect, it } from 'vitest'
import { chooseFolder, chooseProfile, initialPrefill, preselectFor, reconcileProfile } from '../src/renderer/src/overview/prefill'

const startable = ['p1', 'p2', 'p3']
const remembered = { '/w/a': 'p2', '/w/b': 'p3', '/w/c': null, '/w/d': 'deleted' }

describe('initialPrefill', () => {
  it('opened from a space: the folder and the space remembered profile are preselected (the folder stays the source of the profile)', () => {
    expect(initialPrefill({ startableIds: startable, remembered, initialProjectPath: '/w/a', initialProfileId: 'p2' })).toEqual({ profileId: 'p2', projectPath: '/w/a', profileTouched: false })
  })

  it('opened from a space whose profile is gone or unknown: the stored one for that folder, else the first startable', () => {
    expect(initialPrefill({ startableIds: startable, remembered, initialProjectPath: '/w/b', initialProfileId: 'deleted' }).profileId).toBe('p3')
    expect(initialPrefill({ startableIds: startable, remembered, initialProjectPath: '/w/c' }).profileId).toBe('p1')
    expect(initialPrefill({ startableIds: startable, remembered, initialProjectPath: '/w/d' }).profileId).toBe('p1')
  })

  it('Cmd+N keeps its behaviour: first startable profile, no folder yet, nothing touched', () => {
    expect(initialPrefill({ startableIds: startable, remembered })).toEqual({ profileId: 'p1', projectPath: '', profileTouched: false })
  })

  it('an explicit profile from the caller is honoured and counts as chosen', () => {
    expect(initialPrefill({ startableIds: startable, remembered, initialProfileId: 'p3' })).toEqual({ profileId: 'p3', projectPath: '', profileTouched: true })
  })

  it('has no profile at all when nothing can start a session', () => {
    expect(initialPrefill({ startableIds: [], remembered, initialProjectPath: '/w/a' }).profileId).toBe('')
  })
})

describe('chooseFolder (Cmd+N: the remembered profile follows the folder)', () => {
  const start = initialPrefill({ startableIds: startable, remembered })

  it('preselects the remembered profile of the chosen folder', () => {
    expect(chooseFolder(start, '/w/a', { startableIds: startable, remembered })).toEqual({ profileId: 'p2', projectPath: '/w/a', profileTouched: false })
  })

  it('changing the folder again follows the new folder as long as the user did not pick a profile', () => {
    const a = chooseFolder(start, '/w/a', { startableIds: startable, remembered })
    expect(chooseFolder(a, '/w/b', { startableIds: startable, remembered }).profileId).toBe('p3')
  })

  it('never overrides a profile the user picked', () => {
    const picked = chooseProfile(start, 'p1')
    expect(chooseFolder(picked, '/w/a', { startableIds: startable, remembered })).toEqual({ profileId: 'p1', projectPath: '/w/a', profileTouched: true })
  })

  it('keeps the current profile for an unknown folder, a folder without memory, or a remembered profile that cannot start', () => {
    const a = chooseFolder(start, '/w/a', { startableIds: startable, remembered })
    for (const path of ['/w/unknown', '/w/c', '/w/d']) expect(chooseFolder(a, path, { startableIds: startable, remembered }).profileId).toBe('p2')
  })
})

describe('reconcileProfile (the profile list arrives after the dialog opened)', () => {
  it('selects the first profile when the list was empty at mount, so Start is not stuck disabled', () => {
    const mounted = initialPrefill({ startableIds: [], remembered })
    expect(mounted.profileId).toBe('')
    expect(reconcileProfile(mounted, { startableIds: startable, remembered }).profileId).toBe('p1')
  })

  it('prefers the remembered profile of the folder over the first one', () => {
    const mounted = initialPrefill({ startableIds: [], remembered, initialProjectPath: '/w/b' })
    expect(reconcileProfile(mounted, { startableIds: startable, remembered }).profileId).toBe('p3')
  })

  it('keeps a selection that is still startable, including one the user picked', () => {
    const picked = chooseProfile(initialPrefill({ startableIds: startable, remembered }), 'p2')
    expect(reconcileProfile(picked, { startableIds: ['p3', 'p2'], remembered })).toBe(picked)
  })

  it('moves off a profile that disappeared from the list, and clears when none is left', () => {
    const picked = chooseProfile(initialPrefill({ startableIds: startable, remembered }), 'p2')
    expect(reconcileProfile(picked, { startableIds: ['p3'], remembered }).profileId).toBe('p3')
    expect(reconcileProfile(picked, { startableIds: [], remembered }).profileId).toBe('')
  })
})

describe('preselectFor and the pin (decision 88)', () => {
  const pinned: Record<string, string | null> = { '/w/a': 'p3', '/w/b': 'deleted', '/w/c': 'p1', '/w/d': null }
  const ctx = { startableIds: startable, remembered, pinned }

  it('the pin beats the last used profile', () => {
    expect(preselectFor('/w/a', ctx)).toBe('p3')
  })

  it('a pin that cannot start falls through to last used', () => {
    expect(preselectFor('/w/b', ctx)).toBe('p3')
    expect(preselectFor('/w/d', ctx)).toBeNull()
  })

  it('a pin for a folder without last used', () => {
    expect(preselectFor('/w/c', ctx)).toBe('p1')
  })

  it('no pins at all is the old behaviour', () => {
    expect(preselectFor('/w/a', { startableIds: startable, remembered })).toBe('p2')
    expect(preselectFor('', ctx)).toBeNull()
  })

  it('opened from a pinned space', () => {
    expect(initialPrefill({ ...ctx, initialProjectPath: '/w/a', initialProfileId: 'p3' })).toEqual({ profileId: 'p3', projectPath: '/w/a', profileTouched: false })
    expect(initialPrefill({ ...ctx, initialProjectPath: '/w/a' }).profileId).toBe('p3')
  })

  it('Cmd+N then a pinned folder', () => {
    const start = initialPrefill(ctx)
    expect(chooseFolder(start, '/w/a', ctx).profileId).toBe('p3')
    expect(chooseFolder(chooseProfile(start, 'p2'), '/w/a', ctx).profileId).toBe('p2')
  })

  it('reconcile prefers the pin', () => {
    expect(reconcileProfile(initialPrefill({ startableIds: [], remembered, pinned, initialProjectPath: '/w/a' }), ctx).profileId).toBe('p3')
  })
})
