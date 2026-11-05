import type { UsageWindow } from '../../shared/contracts'

export type UsageParse = { kind: 'ok'; windows: UsageWindow[] } | { kind: 'unavailable' } | { kind: 'invalid' }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function resetOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : new Date(ms).toISOString()
}

function windowOf(key: string, label: string, raw: unknown): UsageWindow | undefined {
  if (!isObject(raw)) return undefined
  const utilization = raw['utilization']
  if (typeof utilization !== 'number' || !Number.isFinite(utilization)) return undefined
  return { key, label, percent: utilization, resetsAt: resetOf(raw['resets_at']) }
}

/**
 * The one reader of the experimental usage answer (spec B2). Parsed defensively from `unknown`: anything unexpected is
 * `invalid`, and the band stays hidden. Only `five_hour`, `seven_day` and `model_scoped` are read (decision 106, P3).
 */
export function parseUsage(raw: unknown): UsageParse {
  if (!isObject(raw)) return { kind: 'invalid' }
  if (raw['rate_limits_available'] === false) return { kind: 'unavailable' }
  const limits = raw['rate_limits']
  if (raw['rate_limits_available'] !== true || !isObject(limits)) return { kind: 'invalid' }
  const windows: UsageWindow[] = []
  const five = windowOf('five_hour', '5h', limits['five_hour'])
  if (five) windows.push(five)
  const seven = windowOf('seven_day', '7d', limits['seven_day'])
  if (seven) windows.push(seven)
  const scoped = limits['model_scoped']
  if (Array.isArray(scoped)) {
    const seen = new Set<string>()
    for (const entry of scoped) {
      if (!isObject(entry)) continue
      const name = entry['display_name']
      if (typeof name !== 'string' || name.length === 0 || seen.has(name)) continue
      const window = windowOf(`model:${name}`, name, entry)
      if (!window) continue
      seen.add(name)
      windows.push(window)
    }
  }
  return { kind: 'ok', windows }
}
