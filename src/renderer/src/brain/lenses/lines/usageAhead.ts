import { clock } from '../format'
import type { QuotaCard } from '../quota/quota'

/** Slice 179 B6: how long the usage lasts, as marks on the track right of the platforms. Minutes count from now. */
export interface UsageAhead {
  /** The percent used, or null without any figure. */
  percent: number | null
  /** Where the solid track ends, or null for none. */
  trackTo: number | null
  /** Where the buffer stop stands, or null for none. */
  stopAt: number | null
  /** The reset as a ring, only when it is within 180 minutes. */
  resetAt: number | null
  /** 40% strength. */
  faint: boolean
  above: string
  strong: boolean
  below: string
}

const EDGE = 180

/** B6: the first matching case of the table. `arc` is the first usage arc (0..1) of an account without samples. */
export function usageAhead(card: QuotaCard | undefined, arc: number | undefined, now: number): UsageAhead {
  if (!card && arc === undefined) return { percent: null, trackTo: EDGE, stopAt: null, resetAt: null, faint: true, above: 'usage unknown', strong: false, below: '' }
  const percent = card ? card.percent : arc! * 100
  const resetsAt = card?.resetsAt ?? null
  const minutes = (at: number): number => Math.max(0, (at - now) / 60_000)
  const resetMin = resetsAt === null ? null : minutes(resetsAt)
  const resetAt = resetMin !== null && resetMin <= EDGE ? resetMin : null
  const below = resetsAt === null ? '' : `reset ${clock(resetsAt)}`
  const base = { percent, faint: false, resetAt, below }

  if (percent >= 100) return { ...base, trackTo: null, stopAt: 0, above: 'used up', strong: false }
  const hitAt = card?.hitAt ?? null
  if (hitAt !== null && (resetsAt === null || hitAt < resetsAt)) {
    const hitMin = minutes(hitAt)
    const above = `full ${clock(hitAt)}`
    return hitMin <= EDGE ? { ...base, trackTo: hitMin, stopAt: hitMin, above, strong: true } : { ...base, trackTo: EDGE, stopAt: null, above, strong: true }
  }
  const to = resetAt ?? EDGE
  if (!card || card.projection === null) return { ...base, trackTo: to, stopAt: null, above: 'Not enough data yet', strong: false }
  return { ...base, trackTo: to, stopAt: null, above: 'enough usage', strong: false }
}
