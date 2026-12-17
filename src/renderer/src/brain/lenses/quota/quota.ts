import type { Account, AccountId, SessionId, UsageSample } from '../../../../../shared/contracts'
import type { BrainModelInput } from '../../model'
import { accountIndex } from '../colors'
import { clock, duration } from '../format'

const HOUR = 3_600_000
const FIVE_HOURS = 18_000_000
/** P8: the projection looks at the last 60 minutes and needs two samples at least 10 minutes apart. */
const LOOKBACK = HOUR
const MIN_SPAN = 600_000

export interface QuotaPoint {
  at: number
  percent: number
}

export interface QuotaCard {
  accountId: AccountId
  title: string
  percent: number
  windowLabel: string
  second: { label: string; percent: number } | null
  points: QuotaPoint[]
  start: number
  end: number
  resetsAt: number | null
  projection: { from: QuotaPoint; to: QuotaPoint } | null
  hitAt: number | null
  warn: boolean
  status: string
  sessions: { id: SessionId; title: string; tokens: number | null; working: boolean }[]
}

const NO_WARNING = 'No account is on track to hit its limit before reset.'

/** Slice 172: the Quota lens as data, one card per live account that has at least one sample, in account order. */
export function toQuota(input: { accounts: Account[]; model: BrainModelInput; samples: Record<AccountId, UsageSample[]>; now: number }): QuotaCard[] {
  const { accounts, model, samples, now } = input
  const live = new Set(accounts.filter((a) => a.deletedAt === null).map((a) => a.id))
  const label = new Map(accounts.map((a) => [a.id, a.label]))
  const cards: QuotaCard[] = []
  // `accountIndex` fills its map in account order (`createdAt`, then id).
  for (const accountId of accountIndex(accounts).keys()) {
    if (!live.has(accountId)) continue
    const timed = (samples[accountId] ?? [])
      .map((s) => ({ at: Date.parse(s.at), first: s.windows[0], second: s.windows[1] }))
      .filter((s) => Number.isFinite(s.at) && s.first !== undefined)
      .sort((a, b) => a.at - b.at)
    const newest = timed[timed.length - 1]
    if (!newest) continue
    const w0 = newest.first!
    const points = timed.map((s) => ({ at: s.at, percent: s.first!.percent }))
    const percent = w0.percent
    const parsedReset = w0.resetsAt === null ? Number.NaN : Date.parse(w0.resetsAt)
    const resetsAt = Number.isFinite(parsedReset) ? parsedReset : null
    const end = resetsAt ?? now + HOUR
    const firstAt = points[0]!.at
    const start = Math.min(w0.key === 'five_hour' && resetsAt !== null ? end - FIVE_HOURS : firstAt, firstAt)

    let status = 'Not enough data yet'
    let warn = false
    let hitAt: number | null = null
    let projection: QuotaCard['projection'] = null
    const from: QuotaPoint = { at: newest.at, percent }
    const recent = points.filter((p) => p.at >= now - LOOKBACK)
    const oldest = recent[0]
    if (recent.length >= 2 && oldest && newest.at - oldest.at >= MIN_SPAN) {
      const dt = newest.at - oldest.at
      const dp = percent - oldest.percent
      // Percent per millisecond is dp / dt; the divisions below keep dp and dt apart so exact cases stay exact.
      const hit = dp > 0 ? newest.at + ((100 - percent) * dt) / dp : null
      if (resetsAt !== null) {
        if (hit !== null && hit < resetsAt) {
          warn = true
          hitAt = hit
          status = `⚠ at this rate: 100% at ${clock(hit)}`
          projection = { from, to: { at: hit, percent: 100 } }
        } else {
          const atReset = dp > 0 ? Math.min(100, percent + (dp * Math.max(0, resetsAt - newest.at)) / dt) : percent
          status = `at this rate: ~${Math.round(atReset)}% at reset`
          projection = { from, to: { at: resetsAt, percent: atReset } }
        }
      } else if (hit !== null && hit <= now + HOUR) {
        warn = true
        hitAt = hit
        status = `⚠ at this rate: 100% at ${clock(hit)}`
        projection = { from, to: { at: hit, percent: 100 } }
      } else {
        const perHour = Math.round((dp * HOUR) / dt)
        status = `at this rate: +${dp > 0 ? perHour : 0}% per hour`
        projection = { from, to: { at: now + HOUR, percent: Math.min(100, percent + Math.max(0, (dp * HOUR) / dt)) } }
      }
    }

    const sessions = model.neurons
      .filter((n) => n.accountId === accountId)
      .sort((a, b) => (a.tokens === null ? 1 : 0) - (b.tokens === null ? 1 : 0) || (b.tokens ?? 0) - (a.tokens ?? 0) || a.title.localeCompare(b.title))
      .slice(0, 8)
      .map((n) => ({ id: n.id, title: n.title, tokens: n.tokens, working: n.look === 'working' }))

    cards.push({
      accountId,
      title: model.accounts.find((a) => a.id === accountId)?.line1 ?? label.get(accountId) ?? accountId,
      percent,
      windowLabel: w0.label,
      second: newest.second ? { label: newest.second.label, percent: newest.second.percent } : null,
      points,
      start,
      end,
      resetsAt,
      projection,
      hitAt,
      warn,
      status,
      sessions
    })
  }
  return cards
}

/** P25: one line per account that hits 100% before its reset (an account without a reset never counts), else the all-clear. */
export function quotaHeadline(cards: readonly QuotaCard[]): string {
  const lines = cards
    .filter((c) => c.warn && c.resetsAt !== null && c.hitAt !== null)
    .map((c) => `${c.title} hits 100% around ${clock(c.hitAt!)}, ${duration(c.resetsAt! - c.hitAt!)} before its reset.`)
  return lines.length > 0 ? lines.join('\n') : NO_WARNING
}
