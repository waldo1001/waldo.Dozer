import { describe, expect, it } from 'vitest'
import { seasonNow } from '../src/main/seasonal/seasonDate'

// Slice 165d (decision 1899): the Dock honours CLAUNES_SEASON_DATE under isTestCopy(), like the window.
const REAL = new Date(2026, 5, 1, 9, 30)

describe('seasonNow (the Dock date)', () => {
  it('a fake-SDK env without CLAUNES_TEST_COPY uses the fixed date at noon', () => {
    const d = seasonNow({ CLAUNES_FAKE_SDK: '1', CLAUNES_SEASON_DATE: '2027-03-27' }, REAL)
    expect(d).toEqual(new Date(2027, 2, 27, 12, 0, 0, 0))
  })

  it('CLAUNES_TEST_COPY=1 uses it too', () => {
    expect(seasonNow({ CLAUNES_TEST_COPY: '1', CLAUNES_SEASON_DATE: '2027-10-31' }, REAL)).toEqual(new Date(2027, 9, 31, 12, 0, 0, 0))
  })

  it('a plain env ignores CLAUNES_SEASON_DATE', () => {
    expect(seasonNow({ CLAUNES_SEASON_DATE: '2027-03-27' }, REAL)).toBe(REAL)
  })

  it('a test copy with a malformed or empty date gets the real date', () => {
    expect(seasonNow({ CLAUNES_TEST_COPY: '1', CLAUNES_SEASON_DATE: '27-03-2027' }, REAL)).toBe(REAL)
    expect(seasonNow({ CLAUNES_TEST_COPY: '1' }, REAL)).toBe(REAL)
  })
})
