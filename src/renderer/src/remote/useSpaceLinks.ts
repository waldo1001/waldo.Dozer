import { useCallback, useEffect, useState } from 'react'
import type { SpaceLink } from '../../../shared/contracts'
import { api } from '../lib/api'

/** Slice 135b (P4, P11): the remembered folders on other Macs. One module-level list, loaded once; `refresh()` reloads it and every user re-renders. */
let shared: SpaceLink[] = []
let loading: Promise<void> | null = null
const listeners = new Set<(links: SpaceLink[]) => void>()

function set(next: SpaceLink[]): void {
  shared = next
  for (const listener of [...listeners]) listener(next)
}

async function load(): Promise<void> {
  try {
    set(await api.remote.spaceLinks())
  } catch {
    // Not loaded: the merge and the dialog work without links.
  }
}

export function useSpaceLinks(): { links: SpaceLink[]; refresh(): Promise<void> } {
  const [links, setLinks] = useState<SpaceLink[]>(shared)
  useEffect(() => {
    listeners.add(setLinks)
    if (loading === null) loading = load()
    setLinks(shared)
    return () => {
      listeners.delete(setLinks)
    }
  }, [])
  const refresh = useCallback(async () => {
    loading = load()
    await loading
  }, [])
  return { links, refresh }
}
