import type { IsoDate, UsageLimit } from './contracts'

/**
 * Decision 90 (slice 22): pure helpers for a session that ran out of usage. Used by the main process (the notice) and by
 * the renderer (banner, Needs me). No `Intl`, no locale: the texts are fixed English.
 */

/** B5: the stored form of a rejected `rate_limit_info`. `resetsAt` arrives in unix epoch SECONDS (docs/SDK-FACTS.md). */
export function usageLimitFrom(info: { resetsAt?: number; rateLimitType?: string; overageDisabledReason?: string }, now: Date): UsageLimit {
  return {
    at: now.toISOString(),
    resetsAt: typeof info.resetsAt === 'number' ? new Date(info.resetsAt * 1000).toISOString() : null,
    rateLimitType: typeof info.rateLimitType === 'string' ? info.rateLimitType : null,
    overageDisabledReason: typeof info.overageDisabledReason === 'string' ? info.overageDisabledReason : null
  }
}

const LABELS: Record<string, string> = {
  five_hour: '5-hour limit',
  seven_day: 'weekly limit',
  seven_day_overage_included: 'weekly limit',
  seven_day_opus: 'weekly Opus limit',
  seven_day_sonnet: 'weekly Sonnet limit',
  overage: 'extra usage limit'
}

export function limitLabel(limit: Pick<UsageLimit, 'rateLimitType' | 'overageDisabledReason'>): string {
  const base = (limit.rateLimitType !== null && Object.prototype.hasOwnProperty.call(LABELS, limit.rateLimitType) ? LABELS[limit.rateLimitType] : undefined) ?? 'usage limit'
  return limit.overageDisabledReason === 'out_of_credits' ? `${base} (no extra usage credits left)` : base
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const two = (n: number): string => String(n).padStart(2, '0')

/** Local time, 24 h: `at 14:05` on the same local day as `now`, else `on Fri 7 Nov at 09:05`. */
export function formatReset(resetsAtIso: IsoDate, now: Date): string {
  const at = new Date(resetsAtIso)
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`
  const sameDay = at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth() && at.getDate() === now.getDate()
  return sameDay ? `at ${time}` : `on ${DAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]} at ${time}`
}

/** B3: the notice appended to the session when it is rejected. */
export function usageNoticeText(limit: UsageLimit, now: Date): string {
  const label = limitLabel(limit)
  return limit.resetsAt
    ? `Out of usage: ${label}, resets ${formatReset(limit.resetsAt, now)}. Continue on another account from the session header, or send again after the reset.`
    : `Out of usage: ${label}. Continue on another account from the session header, or send again later.`
}

/** B22: `512 B`, `1.5 KB`, `4.2 MB`. */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1048576).toFixed(1)} MB`
}
