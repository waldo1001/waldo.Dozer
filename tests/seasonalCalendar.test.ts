import { describe, expect, it } from 'vitest'
import { SEASONAL_PACK_IDS, activePack, easterSunday, isGreetingDay, nextLocalMidnight, packDates, seasonDateFromSearch, type SeasonalPackId } from '../src/shared/seasonal'

// Slice 165a B1: the calendar. Months are 0-based in Date; every date here is local.
const ALL: readonly SeasonalPackId[] = SEASONAL_PACK_IDS
const on = { seasonalDecorations: true, seasonalPacksOff: [] as SeasonalPackId[] }
const d = (y: number, m: number, day: number): Date => new Date(y, m - 1, day, 12, 0, 0)
const ymd = (date: Date): string => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`

describe('seasonal calendar (slice 165a B1)', () => {
  it('the pack ids are in calendar order', () => {
    expect([...SEASONAL_PACK_IDS]).toEqual(['easter', 'halloween', 'sinterklaas', 'christmas', 'newyear'])
  })

  it('easterSunday gives Western Easter for 2024 to 2028 at local midnight', () => {
    expect([2024, 2025, 2026, 2027, 2028].map((y) => ymd(easterSunday(y)))).toEqual(['2024-3-31', '2025-4-20', '2026-4-5', '2027-3-28', '2028-4-16'])
    expect(easterSunday(2026).getHours()).toBe(0)
  })

  it('activePack on the boundary dates, all five available', () => {
    const at = (y: number, m: number, day: number): SeasonalPackId | null => activePack(d(y, m, day), on, ALL)
    expect(at(2026, 11, 30)).toBeNull()
    expect(at(2026, 12, 1)).toBe('christmas')
    expect(at(2026, 12, 5)).toBe('sinterklaas')
    expect(at(2026, 12, 6)).toBe('sinterklaas')
    expect(at(2026, 12, 7)).toBe('christmas')
    expect(at(2026, 12, 31)).toBe('newyear')
    expect(at(2027, 1, 1)).toBe('newyear')
    expect(at(2027, 1, 2)).toBe('christmas')
    expect(at(2027, 1, 6)).toBe('christmas')
    expect(at(2027, 1, 7)).toBeNull()
    expect(at(2027, 3, 26)).toBe('easter')
    expect(at(2027, 3, 29)).toBe('easter')
    expect(at(2027, 3, 30)).toBeNull()
    expect(at(2026, 10, 31)).toBe('halloween')
  })

  it('5 Dec is sinterklaas and 31 Dec is newyear: the shorter window beats Christmas', () => {
    expect(activePack(d(2026, 12, 5), on, ALL)).toBe('sinterklaas')
    expect(activePack(d(2026, 12, 31), on, ALL)).toBe('newyear')
  })

  it('a switched-off pack falls through, the main switch silences all, and an unavailable pack does not exist', () => {
    expect(activePack(d(2026, 12, 6), { seasonalDecorations: true, seasonalPacksOff: ['sinterklaas'] }, ALL)).toBe('christmas')
    for (const date of [d(2026, 12, 25), d(2026, 10, 31), d(2027, 3, 27), d(2026, 12, 31)]) {
      expect(activePack(date, { seasonalDecorations: false, seasonalPacksOff: [] }, ALL)).toBeNull()
    }
    expect(activePack(d(2026, 12, 31), on, ['christmas'])).toBe('christmas')
  })

  it('isGreetingDay: Christmas only 24 to 26 Dec, New Year both days', () => {
    expect(isGreetingDay('christmas', d(2026, 12, 23))).toBe(false)
    for (const day of [24, 25, 26]) expect(isGreetingDay('christmas', d(2026, 12, day))).toBe(true)
    expect(isGreetingDay('christmas', d(2026, 12, 27))).toBe(false)
    expect(isGreetingDay('newyear', d(2026, 12, 31))).toBe(true)
    expect(isGreetingDay('newyear', d(2027, 1, 1))).toBe(true)
  })

  it('packDates writes the Settings date label', () => {
    expect(packDates('easter', d(2026, 12, 11))).toBe('26 - 29 Mar 2027')
    expect(packDates('christmas', d(2026, 12, 11))).toBe('1 Dec - 6 Jan')
    expect(packDates('newyear', d(2026, 12, 11))).toBe('31 Dec - 1 Jan')
    expect(packDates('sinterklaas', d(2026, 12, 11))).toBe('5 - 6 Dec')
    expect(packDates('halloween', d(2026, 12, 11))).toBe('31 Oct')
    expect(packDates('easter', d(2028, 4, 1))).toBe('14 - 17 Apr 2028')
  })

  it('packDates of Easter names both months when the window crosses one', () => {
    // Easter 2018 is 1 Apr: Good Friday is 30 Mar.
    expect(packDates('easter', d(2018, 1, 10))).toBe('30 Mar - 2 Apr 2018')
  })

  it('nextLocalMidnight is the next local 00:00:00.000', () => {
    const next = nextLocalMidnight(new Date(2026, 11, 31, 23, 59, 30))
    expect(next.getTime()).toBe(new Date(2027, 0, 1, 0, 0, 0, 0).getTime())
  })

  it('seasonDateFromSearch needs testCopy=1 and a real YYYY-MM-DD date', () => {
    expect(seasonDateFromSearch('?testCopy=1&seasonDate=2026-12-25')?.getTime()).toBe(new Date(2026, 11, 25).getTime())
    expect(seasonDateFromSearch('?seasonDate=2026-12-25')).toBeNull()
    expect(seasonDateFromSearch('?testCopy=1&seasonDate=2026-13-01')).toBeNull()
    expect(seasonDateFromSearch('?testCopy=1&seasonDate=2026-02-30')).toBeNull()
    expect(seasonDateFromSearch('?testCopy=1')).toBeNull()
  })
})
