/**
 * Slice 88a (B2, decision 1012): an own 5-field cron parser in local time, no dependency. Errors are returned, never thrown.
 * Names (`MON`, `JAN`) and macros (`@daily`) are refused.
 */
export interface CronSpec {
  minutes: number[]
  hours: number[]
  days: number[]
  months: number[]
  weekdays: number[]
  /** The day of month field is anything but a plain `*`. */
  dayRestricted: boolean
  /** The day of week field is anything but a plain `*`. */
  weekdayRestricted: boolean
}

const FIELDS = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12 },
  { name: 'day of week', min: 0, max: 7 }
] as const

type FieldResult = { ok: true; values: number[] } | { ok: false; error: string }

function parseField(text: string, field: (typeof FIELDS)[number]): FieldResult {
  const values = new Set<number>()
  for (const part of text.split(',')) {
    const invalid = { ok: false as const, error: `${field.name} has an invalid part "${part}"` }
    const pieces = part.split('/')
    if (pieces.length > 2) return invalid
    const base = pieces[0]!
    const stepText = pieces[1]
    let lo: number
    let hi: number
    if (base === '*') {
      lo = field.min
      hi = field.max
    } else if (/^\d+$/.test(base)) {
      if (stepText !== undefined) return invalid
      lo = hi = Number(base)
    } else if (/^\d+-\d+$/.test(base)) {
      const [a, b] = base.split('-')
      lo = Number(a)
      hi = Number(b)
    } else {
      return invalid
    }
    if (base !== '*') {
      for (const n of lo === hi && !base.includes('-') ? [lo] : [lo, hi]) {
        if (n < field.min || n > field.max) return { ok: false, error: `${field.name} ${n} is out of range ${field.min}-${field.max}` }
      }
      if (lo > hi) return invalid
    }
    let step = 1
    if (stepText !== undefined) {
      if (!/^\d+$/.test(stepText)) return invalid
      step = Number(stepText)
      if (step < 1 || step > field.max) return invalid
    }
    for (let v = lo; v <= hi; v += step) values.add(field.name === 'day of week' && v === 7 ? 0 : v)
  }
  return { ok: true, values: [...values].sort((a, b) => a - b) }
}

export function parseCron(expr: string): { ok: true; spec: CronSpec } | { ok: false; error: string } {
  const tokens = expr.trim().split(/\s+/).filter((t) => t !== '')
  const named = tokens.find((t) => /[A-Za-z@]/.test(t))
  if (named !== undefined) return { ok: false, error: `names like ${named} are not supported` }
  if (tokens.length !== 5) return { ok: false, error: `expected 5 fields, got ${tokens.length}` }
  const parsed: number[][] = []
  for (let i = 0; i < 5; i++) {
    const r = parseField(tokens[i]!, FIELDS[i]!)
    if (!r.ok) return r
    parsed.push(r.values)
  }
  return {
    ok: true,
    spec: {
      minutes: parsed[0]!,
      hours: parsed[1]!,
      days: parsed[2]!,
      months: parsed[3]!,
      weekdays: parsed[4]!,
      dayRestricted: tokens[2] !== '*',
      weekdayRestricted: tokens[4] !== '*'
    }
  }
}

const MAX_DAYS = 2922 // 8 years

function dayMatches(spec: CronSpec, day: Date): boolean {
  if (!spec.months.includes(day.getMonth() + 1)) return false
  const dom = spec.days.includes(day.getDate())
  const dow = spec.weekdays.includes(day.getDay())
  // Vixie cron: both restricted means either one matches.
  if (spec.dayRestricted && spec.weekdayRestricted) return dom || dow
  if (spec.dayRestricted) return dom
  if (spec.weekdayRestricted) return dow
  return true
}

/**
 * The first local wall-clock minute strictly after `after` that matches, or null (nothing within 8 years). A local time that
 * does not exist (spring forward) is skipped; a repeated hour (fall back) fires once, on its first pass.
 */
export function nextAfter(spec: CronSpec, after: Date): Date | null {
  const start = new Date(Math.floor(after.getTime() / 60_000) * 60_000 + 60_000)
  const startMinuteOfDay = start.getHours() * 60 + start.getMinutes()
  for (let offset = 0; offset < MAX_DAYS; offset++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset)
    if (!dayMatches(spec, day)) continue
    for (const h of spec.hours) {
      for (const m of spec.minutes) {
        if (offset === 0 && h * 60 + m < startMinuteOfDay) continue
        const candidate = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m)
        if (candidate.getHours() !== h || candidate.getMinutes() !== m) continue
        if (candidate.getTime() <= after.getTime()) continue
        return candidate
      }
    }
  }
  return null
}

/** The smallest gap, in minutes, between two runs on the day grid (DST ignored). 1440 for one run a day. */
export function minGapMinutes(spec: CronSpec): number {
  const grid: number[] = []
  for (const h of spec.hours) for (const m of spec.minutes) grid.push(h * 60 + m)
  grid.sort((a, b) => a - b)
  if (grid.length <= 1) return 1440
  let min = 1440 - grid[grid.length - 1]! + grid[0]!
  for (let i = 1; i < grid.length; i++) min = Math.min(min, grid[i]! - grid[i - 1]!)
  return min
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const pad = (n: string | number): string => String(n).padStart(2, '0')

export function describeCron(expr: string): string {
  const normalized = expr.trim().split(/\s+/).join(' ')
  const fallback = `Cron ${normalized}`
  if (!parseCron(expr).ok) return fallback
  const [min, hour, dom, mon, dow] = normalized.split(' ') as [string, string, string, string, string]
  const num = /^\d+$/
  let m: RegExpMatchArray | null
  if (dom === '*' && mon === '*') {
    if (num.test(min) && hour === '*' && dow === '*') return `Every hour at :${pad(min)}`
    if (num.test(min) && (m = hour.match(/^\*\/(\d+)$/)) && dow === '*') return `Every ${m[1]} hours at :${pad(min)}`
    if (num.test(min) && num.test(hour)) {
      const at = `${pad(hour)}:${pad(min)}`
      if (dow === '*') return `Daily at ${at}`
      if (dow === '1-5') return `Weekdays at ${at}`
      if (num.test(dow)) return `Every ${DAY_NAMES[Number(dow) % 7]!} at ${at}`
    }
    if ((m = min.match(/^\*\/(\d+)$/)) && hour === '*' && dow === '*') return `Every ${m[1]} minutes`
  }
  return fallback
}
