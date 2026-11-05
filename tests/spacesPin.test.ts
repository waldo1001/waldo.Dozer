import { describe, expect, it } from 'vitest'
import { isPinned, pinActionOnStart, pinnedFor } from '../src/renderer/src/overview/pinDefault'

describe('pinnedFor', () => {
  it('is null for an empty or unknown path and for an unpinned one', () => {
    expect(pinnedFor('', { '/w/a': 'p3' })).toBeNull()
    expect(pinnedFor('/w/zzz', { '/w/a': 'p3' })).toBeNull()
    expect(pinnedFor('/w/a', { '/w/a': null })).toBeNull()
  })
  it('is the pin of a pinned folder', () => {
    expect(pinnedFor('/w/a', { '/w/a': 'p3' })).toBe('p3')
  })
})

describe('isPinned', () => {
  it('is true only when the selected profile is the pin', () => {
    expect(isPinned('p3', 'p3')).toBe(true)
    expect(isPinned('p1', 'p3')).toBe(false)
    expect(isPinned('', null)).toBe(false)
    expect(isPinned('p1', null)).toBe(false)
  })
})

describe('pinActionOnStart (decision 87)', () => {
  it('sets the selected profile when the box is checked and it is not the pin', () => {
    expect(pinActionOnStart({ checked: true, selectedProfileId: 'p1', pinnedProfileId: null })).toEqual({ kind: 'set', profileId: 'p1' })
    expect(pinActionOnStart({ checked: true, selectedProfileId: 'p1', pinnedProfileId: 'p3' })).toEqual({ kind: 'set', profileId: 'p1' })
  })
  it('does nothing when already pinned and checked', () => {
    expect(pinActionOnStart({ checked: true, selectedProfileId: 'p3', pinnedProfileId: 'p3' })).toEqual({ kind: 'none' })
  })
  it('clears when unchecked while the selected profile was the pin', () => {
    expect(pinActionOnStart({ checked: false, selectedProfileId: 'p3', pinnedProfileId: 'p3' })).toEqual({ kind: 'clear' })
  })
  it('does nothing when unchecked and another profile is selected', () => {
    expect(pinActionOnStart({ checked: false, selectedProfileId: 'p1', pinnedProfileId: 'p3' })).toEqual({ kind: 'none' })
    expect(pinActionOnStart({ checked: false, selectedProfileId: 'p1', pinnedProfileId: null })).toEqual({ kind: 'none' })
  })
})
