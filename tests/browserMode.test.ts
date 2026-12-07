import { describe, expect, it } from 'vitest'
import { BROWSER_MODES } from '../src/shared/contracts'
import { BROWSER_MODE_LABELS, browserModeOf, pageAppearance } from '../src/shared/browser'

// Slice 155, B1 (P1): the value of the profile option and its two pure readers.
describe('browserModeOf (T1)', () => {
  it('reads a stored mode first, then the legacy switch, else standard', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{}, 'standard'],
      [{ browserEnabled: true }, 'standard'],
      [{ browserEnabled: false }, 'no'],
      [{ browserMode: 'dark' }, 'dark'],
      [{ browserMode: 'no', browserEnabled: true }, 'no'],
      [{ browserMode: 'bright' }, 'standard'],
      [{ browserMode: 'bright', browserEnabled: false }, 'no'],
      [{ browserMode: 7 }, 'standard']
    ]
    expect(cases.map(([stored]) => browserModeOf(stored))).toEqual(cases.map(([, expected]) => expected))
  })
})

describe('pageAppearance and the labels (T2)', () => {
  it('only dark is dark', () => {
    expect(pageAppearance('dark')).toBe('dark')
    expect(pageAppearance('no')).toBe('standard')
    expect(pageAppearance('standard')).toBe('standard')
    expect(pageAppearance(undefined)).toBe('standard')
  })
  it('has the labels and the order of the form', () => {
    expect(BROWSER_MODE_LABELS).toEqual({ no: 'No', standard: 'Standard', dark: 'Dark Mode' })
    expect(BROWSER_MODES).toEqual(['no', 'standard', 'dark'])
  })
})
