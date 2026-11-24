import { useEffect, useState } from 'react'
import type { Account, AccountId, AccountUsage, BrainSnapshot } from '../../../shared/contracts'
import { api } from '../lib/api'

const EMPTY: BrainSnapshot = { links: [], pending: {}, lastOutput: {} }

export interface BrainData {
  snapshot: BrainSnapshot
  usage: Record<AccountId, AccountUsage | null>
  /** Null until settings answered. */
  brain3d: boolean | null
}

/**
 * What the brain reads besides the summaries: the snapshot (again on every `brain:changed`), the usage figures of each
 * account (read, never fetched: P15) and the remembered 2D or 3D choice.
 */
export function useBrainData(accounts: readonly Account[]): BrainData {
  const [snapshot, setSnapshot] = useState<BrainSnapshot>(EMPTY)
  const [usage, setUsage] = useState<Record<AccountId, AccountUsage | null>>({})
  const [brain3d, setBrain3d] = useState<boolean | null>(null)

  useEffect(() => {
    let live = true
    const refresh = (): void => {
      void api.brain.snapshot().then(
        (next) => {
          if (live) setSnapshot(next)
        },
        () => undefined
      )
    }
    refresh()
    const off = api.on('brain:changed', refresh)
    return () => {
      live = false
      off()
    }
  }, [])

  useEffect(() => {
    let live = true
    void api.settings.get().then(
      (s) => {
        if (live) setBrain3d(s.brain3d === true)
      },
      () => undefined
    )
    const off = api.on('settings:changed', (s) => setBrain3d(s.brain3d === true))
    return () => {
      live = false
      off()
    }
  }, [])

  const ids = accounts.filter((a) => a.deletedAt === null).map((a) => a.id).join('|')
  useEffect(() => {
    let live = true
    // An event that arrives before the answer is newer than it.
    const fresh = new Set<AccountId>()
    const off = api.on('usage:changed', ({ accountId, usage: next }) => {
      fresh.add(accountId)
      setUsage((current) => ({ ...current, [accountId]: next }))
    })
    for (const id of ids ? ids.split('|') : []) {
      void api.usage.get(id).then(
        (figures) => {
          if (live && !fresh.has(id)) setUsage((current) => ({ ...current, [id]: figures }))
        },
        () => undefined
      )
    }
    return () => {
      live = false
      off()
    }
  }, [ids])

  return { snapshot, usage, brain3d }
}
