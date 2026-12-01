import { useEffect, useState } from 'react'
import type { RemoteOpenGroup } from '../../../shared/remote'
import { api } from '../lib/api'

/**
 * Slice 127c, moved here in 128b: the groups of `remote.open()`, kept current by `remote:open`. `null` until the first answer, so a route that
 * waits on its host's group is never judged gone too early. The overview provider holds the one subscription; everything else reads it from there.
 */
export function useRemoteGroups(): RemoteOpenGroup[] | null {
  const [groups, setGroups] = useState<RemoteOpenGroup[] | null>(null)
  useEffect(() => {
    let received = false
    const off = api.on('remote:open', (next) => {
      received = true
      setGroups(next)
    })
    // An event that arrives before the first answer is newer than it.
    api.remote.open().then(
      (first) => {
        if (!received) setGroups(first)
      },
      () => undefined
    )
    return off
  }, [])
  return groups
}
