import type { AccountUsage, SessionId } from '../../../shared/contracts'

/** Slice 27 B6: the rules of waldo's `usage-meter` mod, copied exactly. */
export const USAGE_BAR_WIDTH = 10
/** The countdown re-reads the clock this often; no SDK or IPC call on a tick. */
export const USAGE_TICK_MS = 30_000

export type UsageTone = 'ok' | 'warn' | 'failed'

export interface BandItem {
  key: string
  label: string
  bar: string
  percentText: string
  reset: string
  tone: UsageTone
}

export function usageBar(percent: number): string {
  const filled = Math.max(0, Math.min(USAGE_BAR_WIDTH, Math.round((percent / 100) * USAGE_BAR_WIDTH)))
  return '█'.repeat(filled) + '░'.repeat(USAGE_BAR_WIDTH - filled)
}

export function untilReset(resetsAt: string | null, nowMs: number): string {
  if (resetsAt === null) return ''
  const m = Math.max(0, Math.round((Date.parse(resetsAt) - nowMs) / 60000))
  if (m >= 1440) return `${Math.floor(m / 1440)}d${Math.floor((m % 1440) / 60)}h`
  if (m >= 60) return `${Math.floor(m / 60)}h${m % 60}m`
  return `${m}m`
}

export function usageTone(percent: number): UsageTone {
  if (percent >= 90) return 'failed'
  if (percent >= 70) return 'warn'
  return 'ok'
}

export function bandItems(usage: AccountUsage, nowMs: number): BandItem[] {
  return usage.windows.map((w) => ({
    key: w.key,
    label: w.label,
    bar: usageBar(w.percent),
    percentText: `${Math.round(w.percent)}%`,
    reset: untilReset(w.resetsAt, nowMs),
    tone: usageTone(w.percent)
  }))
}

export function bandText(usage: AccountUsage, nowMs: number): string {
  return bandItems(usage, nowMs)
    .map((i) => `${i.label} ${i.bar} ${i.percentText}${i.reset ? ` ↻${i.reset}` : ''}`)
    .join('   ')
}

/** B7.2: only a session whose own process runs shows the account's figures. */
export function visibleUsage(usage: AccountUsage | null, sessionId: SessionId): AccountUsage | null {
  if (!usage || usage.windows.length === 0 || !usage.sessionIds.includes(sessionId)) return null
  return usage
}
