import { describe, expect, it } from 'vitest'
import { SHARED_ITEMS, type Profile } from '../src/shared/contracts'
import { defaultSharing, shareSources, validateProfileForm, type ProfileFormValues } from '../src/renderer/src/profiles/validation'
import { makeProfile } from './authFakes'

const values = (overrides: Partial<ProfileFormValues> = {}): ProfileFormValues => ({
  name: 'Test-A',
  color: '#336699',
  icon: 'A',
  shareFromId: null,
  sharedItems: [],
  telemetryEnabled: true,
  defaultModel: '',
  defaultPermissionMode: 'default',
  ...overrides
})
const others = [makeProfile({ id: 'x', name: 'Test-D' }), makeProfile({ id: 'y', name: 'Test-Y', shareFromId: 'x' })]

describe('validateProfileForm', () => {
  it('accepts a good form', () => {
    expect(validateProfileForm(values(), others, null)).toEqual({})
  })

  it('name: 1 to 40 characters, trimmed', () => {
    expect(validateProfileForm(values({ name: '   ' }), others, null).name).toMatch(/1 to 40/)
    expect(validateProfileForm(values({ name: 'x'.repeat(41) }), others, null).name).toMatch(/1 to 40/)
    expect(validateProfileForm(values({ name: 'x'.repeat(40) }), others, null).name).toBeUndefined()
  })

  it('name: unique among profiles, ignoring case, but not against itself when editing', () => {
    expect(validateProfileForm(values({ name: 'test-d' }), others, null).name).toMatch(/already exists/)
    expect(validateProfileForm(values({ name: 'Test-D' }), others, 'x').name).toBeUndefined()
  })

  it('color must look like #rrggbb', () => {
    expect(validateProfileForm(values({ color: 'red' }), others, null).color).toBeDefined()
    expect(validateProfileForm(values({ color: '#abc' }), others, null).color).toBeDefined()
    expect(validateProfileForm(values({ color: '#AbCdEf' }), others, null).color).toBeUndefined()
  })

  it('icon is exactly one grapheme (emoji with joiners counts as one)', () => {
    expect(validateProfileForm(values({ icon: '' }), others, null).icon).toBeDefined()
    expect(validateProfileForm(values({ icon: 'AB' }), others, null).icon).toBeDefined()
    expect(validateProfileForm(values({ icon: '🧑‍💻' }), others, null).icon).toBeUndefined()
  })

  it('share from: must exist, not itself, not a profile that shares from another', () => {
    expect(validateProfileForm(values({ shareFromId: 'nope' }), others, null).shareFromId).toBeDefined()
    expect(validateProfileForm(values({ shareFromId: 'y' }), others, null).shareFromId).toMatch(/chain/i)
    expect(validateProfileForm(values({ shareFromId: 'x' }), others, 'x').shareFromId).toBeDefined()
    expect(validateProfileForm(values({ shareFromId: 'x' }), others, null).shareFromId).toBeUndefined()
  })

  it('a profile that others share from cannot itself share (no chains)', () => {
    expect(validateProfileForm(values({ name: 'Test-D', shareFromId: 'y' }), others, 'x').shareFromId).toBeDefined()
  })

  it('bypassPermissions is refused', () => {
    expect(validateProfileForm(values({ defaultPermissionMode: 'bypassPermissions' }), others, null).defaultPermissionMode).toBeDefined()
  })
})

describe('shareSources', () => {
  it('lists profiles without a shareFromId, not the one being edited', () => {
    expect(shareSources(others, null).map((p) => p.id)).toEqual(['x'])
    expect(shareSources(others, 'x')).toEqual([])
  })

  it('offers nothing when others share from the edited profile', () => {
    expect(shareSources([makeProfile({ id: 'z', name: 'Z' }), makeProfile({ id: 'w', name: 'W', shareFromId: 'z' })], 'z')).toEqual([])
  })
})

describe('defaultSharing (decision 9)', () => {
  const base = { shareFromId: null } as unknown as Profile
  it('shares every item from the default profile', () => {
    const source = { ...base, id: 'd', isDefault: true } as Profile
    expect(defaultSharing([{ ...base, id: 'x', isDefault: false } as Profile, source])).toEqual({ shareFromId: 'd', sharedItems: [...SHARED_ITEMS] })
  })
  it('shares nothing when there is no default profile', () => {
    expect(defaultSharing([{ ...base, id: 'x', isDefault: false } as Profile])).toEqual({ shareFromId: null, sharedItems: [] })
  })
})
