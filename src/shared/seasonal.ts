import type { AppSettings } from './contracts'

/** Slice 165a B1: the holiday packs, their windows and the calendar maths. Every date is local time; nothing here reads the clock. */
export type SeasonalPackId = 'easter' | 'halloween' | 'sinterklaas' | 'christmas' | 'newyear'

/** Calendar order (P18): also the tie-break of `activePack`. */
export const SEASONAL_PACK_IDS: readonly SeasonalPackId[] = ['easter', 'halloween', 'sinterklaas', 'christmas', 'newyear']

export const PACK_LABELS: Record<SeasonalPackId, string> = {
  easter: 'Easter',
  halloween: 'Halloween',
  sinterklaas: 'Sinterklaas',
  christmas: 'Christmas',
  newyear: 'New Year'
}

export const PACK_GREETINGS: Record<SeasonalPackId, string> = {
  easter: 'Happy Easter',
  halloween: 'Happy Halloween',
  sinterklaas: 'Happy Sinterklaas',
  christmas: 'Merry Christmas',
  newyear: 'Happy New Year'
}

export function isSeasonalPackId(value: unknown): value is SeasonalPackId {
  return typeof value === 'string' && (SEASONAL_PACK_IDS as readonly string[]).includes(value)
}

type SeasonSettings = Pick<AppSettings, 'seasonalDecorations' | 'seasonalPacksOff'>

const DAY_MS = 86_400_000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The calendar day as a number, from the local fields, so a daylight-saving change never moves it. */
function dayNumber(date: Date): number {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS)
}

function localDay(year: number, month: number, day: number): Date {
  return new Date(year, month, day, 0, 0, 0, 0)
}

/** The anonymous Gregorian algorithm (Western Easter, P27). A local Date at 00:00. */
export function easterSunday(year: number): Date {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return localDay(year, month - 1, day)
}

/** The window of `id` in a given year (the year its start falls in); both ends are local midnight of an inclusive day. */
function windowStartingIn(id: SeasonalPackId, year: number): { start: Date; end: Date } {
  switch (id) {
    case 'easter': {
      const sunday = easterSunday(year)
      return { start: localDay(year, sunday.getMonth(), sunday.getDate() - 2), end: localDay(year, sunday.getMonth(), sunday.getDate() + 1) }
    }
    case 'halloween':
      return { start: localDay(year, 9, 31), end: localDay(year, 9, 31) }
    case 'sinterklaas':
      return { start: localDay(year, 11, 5), end: localDay(year, 11, 6) }
    case 'christmas':
      return { start: localDay(year, 11, 1), end: localDay(year + 1, 0, 6) }
    case 'newyear':
      return { start: localDay(year, 11, 31), end: localDay(year + 1, 0, 1) }
  }
}

/** The window of `id` that holds `date`, or null. A window that wraps the year is found from either side of it. */
export function packWindow(id: SeasonalPackId, date: Date): { start: Date; end: Date } | null {
  const today = dayNumber(date)
  for (const year of [date.getFullYear() - 1, date.getFullYear()]) {
    const window = windowStartingIn(id, year)
    if (dayNumber(window.start) <= today && today <= dayNumber(window.end)) return window
  }
  return null
}

function windowDays(window: { start: Date; end: Date }): number {
  return dayNumber(window.end) - dayNumber(window.start) + 1
}

/**
 * The pack in force on `date`: null when the main switch is off; otherwise the shortest window among the available packs that are not switched
 * off (P15, P21). A tie goes to the earlier id of `SEASONAL_PACK_IDS`.
 */
export function activePack(date: Date, settings: SeasonSettings, available: readonly SeasonalPackId[]): SeasonalPackId | null {
  if (!settings.seasonalDecorations) return null
  let best: { id: SeasonalPackId; days: number } | null = null
  for (const id of SEASONAL_PACK_IDS) {
    if (!available.includes(id) || settings.seasonalPacksOff.includes(id)) continue
    const window = packWindow(id, date)
    if (!window) continue
    const days = windowDays(window)
    if (best === null || days < best.days) best = { id, days }
  }
  return best?.id ?? null
}

/** P12: the days that carry the greeting on Home. */
export function isGreetingDay(id: SeasonalPackId, date: Date): boolean {
  if (id === 'christmas') return date.getMonth() === 11 && date.getDate() >= 24 && date.getDate() <= 26
  return packWindow(id, date) !== null
}

const dm = (date: Date): string => `${date.getDate()} ${MONTHS[date.getMonth()]}`

/** The grey date label of the Settings card (B1.5). */
export function packDates(id: SeasonalPackId, today: Date): string {
  switch (id) {
    case 'christmas':
      return '1 Dec - 6 Jan'
    case 'newyear':
      return '31 Dec - 1 Jan'
    case 'sinterklaas':
      return '5 - 6 Dec'
    case 'halloween':
      return '31 Oct'
    case 'easter': {
      // The next window that has not ended on `today`.
      let window = windowStartingIn('easter', today.getFullYear())
      if (dayNumber(window.end) < dayNumber(today)) window = windowStartingIn('easter', today.getFullYear() + 1)
      const { start, end } = window
      const year = end.getFullYear()
      return start.getMonth() === end.getMonth() ? `${start.getDate()} - ${dm(end)} ${year}` : `${dm(start)} - ${dm(end)} ${year}`
    }
  }
}

/** The next local 00:00:00.000 after `date`. */
export function nextLocalMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 0, 0, 0, 0)
}

/** P24: `seasonDate=YYYY-MM-DD` on the page address, honoured only in a test copy (`testCopy=1`). A local date at 00:00, or null. */
export function seasonDateFromSearch(search: string): Date | null {
  const params = new URLSearchParams(search)
  if (params.get('testCopy') !== '1') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(params.get('seasonDate') ?? '')
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = localDay(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null
}
