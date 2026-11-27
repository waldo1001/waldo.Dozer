import { describe, expect, it } from 'vitest'
import { isAbsoluteFolder, isPinned, pinActionOnStart, pinnedFor } from '../src/renderer/src/overview/pinDefault'

describe('isAbsoluteFolder (the New session dialog accepts POSIX and Windows folders)', () => {
  it('on Windows accepts a POSIX path, a drive path with either slash, and a UNC path', () => {
    expect(['/Users/me/proj', 'C:\\Work\\proj', 'c:/Work/proj', 'D:\\', '\\\\server\\share\\proj'].map((p) => isAbsoluteFolder(p, true))).toEqual([true, true, true, true, true])
  })
  it('on the Mac accepts only a POSIX path (the main process refuses the Windows forms)', () => {
    expect(['/Users/me/proj', 'C:\\Work\\proj', 'c:/Work/proj', '\\\\server\\share\\proj'].map((p) => isAbsoluteFolder(p, false))).toEqual([true, false, false, false])
  })
  it('refuses empty, relative and drive-relative paths on both', () => {
    for (const windows of [true, false]) expect(['', 'proj', './proj', '..\\proj', 'C:proj', '~/proj'].map((p) => isAbsoluteFolder(p, windows))).toEqual([false, false, false, false, false, false])
  })
})

describe('pinnedFor', () => {
  it('is null for an empty or unknown path and for an unpinned one', () => {
    expect(pinnedFor('', { '/w/a': 'p3' })).toBeNull()
    expect(pinnedFor('/w/zzz', { '/w/a': 'p3' })).toBeNull()
    expect(pinnedFor('/w/a', { '/w/a': null })).toBeNull()
    expect(pinnedFor('   ', { '': 'p3', '/w/a': 'p3' })).toBeNull()
  })
  it('is the pin of a pinned folder, also when the typed path has spaces around it', () => {
    expect(pinnedFor('/w/a', { '/w/a': 'p3' })).toBe('p3')
    expect(pinnedFor('  /w/a ', { '/w/a': 'p3' })).toBe('p3')
  })
})

describe('isPinned', () => {
  it('is true only when the selected profile is the pin', () => {
    expect(isPinned('p3', 'p3')).toBe(true)
    expect(isPinned('p1', 'p3')).toBe(false)
    expect(isPinned('', null)).toBe(false)
    expect(isPinned('p1', null)).toBe(false)
    expect(isPinned('p1', pinnedFor('/w/y', { '/w/x': 'p1' }))).toBe(false) // folder x -> y: the box is unticked again
    expect(isPinned('p1', pinnedFor('', { '/w/x': 'p1' }))).toBe(false)
  })
})

describe('pinActionOnStart (decision 88)', () => {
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
