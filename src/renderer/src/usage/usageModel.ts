import type { AccountUsage, UsageWindow } from '../../../shared/contracts'

/** Slice 33 B2: the pure rules of the usage block. Every threshold uses the rounded percent, the number the user reads. */

/** The countdown re-reads the clock this often; no SDK or IPC call on a tick. */
export const USAGE_TICK_MS = 30_000

export type UsageTone = 'calm' | 'warn' | 'failed'

export interface UsageRow {
  key: string
  label: string
  valueText: string
  fill: number
  resetText: string | null
  resetTitle: string | undefined
  tone: UsageTone
}

export interface PanelDot {
  tone: 'warn' | 'failed'
  title: string
}

export function displayPercent(percent: number): number {
  return Math.round(percent)
}

export function usageTone(percent: number): UsageTone {
  const p = displayPercent(percent)
  if (p >= 90) return 'failed'
  if (p >= 70) return 'warn'
  return 'calm'
}

export function statusWord(percent: number): string | null {
  const p = displayPercent(percent)
  if (p >= 100) return 'Limit reached'
  if (p >= 90) return 'Almost out'
  return null
}

export function usageLabel(window: UsageWindow): string {
  if (window.key === 'five_hour') return '5-hour'
  if (window.key === 'seven_day') return 'Weekly'
  if (window.key === 'copilot_premium') return 'Premium requests'
  return window.label
}

export function resetText(resetsAt: string | null, nowMs: number): string | null {
  if (resetsAt === null) return null
  const at = Date.parse(resetsAt)
  if (at <= nowMs) return 'Resetting…'
  const m = Math.ceil((at - nowMs) / 60000)
  if (m >= 1440) return `Resets in ${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`
  if (m >= 60) return `Resets in ${Math.floor(m / 60)}h ${m % 60}m`
  return `Resets in ${m}m`
}

/** Slice 60 B16: the reset line under a ring, without "Resets in ". */
export function shortResetText(resetsAt: string | null, nowMs: number): string | null {
  const text = resetText(resetsAt, nowMs)
  return text === null ? null : text.replace(/^Resets in /, '')
}

export function resetTitle(resetsAt: string | null, locale?: string, timeZone?: string): string | undefined {
  if (resetsAt === null) return undefined
  return new Date(resetsAt).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone })
}

export function usageRows(usage: AccountUsage, nowMs: number): UsageRow[] {
  return usage.windows.map((w) => {
    const word = statusWord(w.percent)
    const pct = `${displayPercent(w.percent)}%`
    return {
      key: w.key,
      label: usageLabel(w),
      valueText: word === null ? pct : `${word} · ${pct}`,
      fill: Math.max(0, Math.min(100, w.percent)),
      resetText: resetText(w.resetsAt, nowMs),
      resetTitle: resetTitle(w.resetsAt),
      tone: usageTone(w.percent)
    }
  })
}

/** Slice 60 B17: the ring tooltip. The status words live only here (P18). */
export function ringTitle(window: UsageWindow, locale?: string, timeZone?: string): string {
  const word = statusWord(window.percent)
  const pct = `${displayPercent(window.percent)}%`
  const base = `${usageLabel(window)}: ${word === null ? pct : `${word} · ${pct}`}`
  return window.resetsAt === null ? base : `${base}, resets ${resetTitle(window.resetsAt, locale, timeZone)}`
}

/** Slice 60 B18: ring geometry. */
export const RING_RADIUS = 20
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

export function ringDash(fill: number): string {
  const round = (n: number): number => Math.round(n * 100) / 100
  return `${round((fill / 100) * RING_CIRCUMFERENCE)} ${round(RING_CIRCUMFERENCE)}`
}

export function highestWindow(usage: AccountUsage): UsageWindow | null {
  let best: UsageWindow | null = null
  for (const w of usage.windows) {
    if (best === null || displayPercent(w.percent) > displayPercent(best.percent)) best = w
  }
  return best
}

/** P5: no filter on `sessionIds`; "no figures" is null or no windows, whatever the reason (P6). */
export function figures(usage: AccountUsage | null): AccountUsage | null {
  if (usage === null || usage.windows.length === 0) return null
  return usage
}

export function panelDot(usage: AccountUsage | null, panelVisible: boolean, nowMs: number): PanelDot | null {
  if (panelVisible) return null
  const f = figures(usage)
  if (f === null) return null
  const top = highestWindow(f)
  if (top === null) return null
  const tone = usageTone(top.percent)
  if (tone === 'calm') return null
  const reset = resetText(top.resetsAt, nowMs)
  return { tone, title: `${usageLabel(top)} ${displayPercent(top.percent)}%${reset === null ? '' : `, ${reset.toLowerCase()}`}` }
}
