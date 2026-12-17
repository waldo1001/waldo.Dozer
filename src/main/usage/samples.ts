import type { AccountId, UsageSample, UsageWindow } from '../../shared/contracts'

export interface UsageSamples {
  add(accountId: AccountId, windows: UsageWindow[], at: string): void
  list(accountId: AccountId): UsageSample[]
}

const same = (a: UsageWindow[], b: UsageWindow[]): boolean =>
  a.length === b.length && a.every((w, i) => w.key === b[i]!.key && w.label === b[i]!.label && w.percent === b[i]!.percent && w.resetsAt === b[i]!.resetsAt)

/** Slice 169a (A2, P4): the figures of an account's current window as the meter published them. Memory only; a new window empties the ring. */
export function createUsageSamples(options: { max?: number } = {}): UsageSamples {
  const max = options.max ?? 500
  const rings = new Map<AccountId, UsageSample[]>()
  return {
    add(accountId, windows, at) {
      if (windows.length === 0) return
      let ring = rings.get(accountId)
      const lastSample = ring?.at(-1)
      if (ring && lastSample) {
        const a = lastSample.windows[0]?.resetsAt
        const b = windows[0]!.resetsAt
        if (a != null && b != null && a !== b) {
          ring = []
          rings.set(accountId, ring)
        } else if (same(lastSample.windows, windows)) {
          return
        }
      }
      if (!ring) {
        ring = []
        rings.set(accountId, ring)
      }
      ring.push({ at, windows: windows.map((w) => ({ ...w })) })
      while (ring.length > max) ring.shift()
    },
    list(accountId) {
      return (rings.get(accountId) ?? []).map((s) => ({ at: s.at, windows: s.windows.map((w) => ({ ...w })) }))
    }
  }
}
