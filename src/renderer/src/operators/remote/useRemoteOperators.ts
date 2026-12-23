import { useEffect, useMemo, useState } from 'react'
import type { RemoteOperatorGroup } from '../../../../shared/remote'
import { api } from '../../lib/api'
import { useRemote } from '../../remote/useRemote'
import { shownRemoteGroups } from './model'

/** Slice 215b (B5.1): the operators of the other Macs, `remote.operators()` once and then every `remote:operators`; `[]` while the window shows a host. */
export function useRemoteOperators(): readonly RemoteOperatorGroup[] {
  const [groups, setGroups] = useState<RemoteOperatorGroup[]>([])
  const { status } = useRemote()
  useEffect(() => {
    // An event that arrives before the first answer is newer than it.
    let fresh = false
    const off = api.on('remote:operators', (next) => {
      fresh = true
      setGroups(next)
    })
    api.remote.operators().then(
      (first) => {
        if (!fresh) setGroups(first)
      },
      () => undefined
    )
    return off
  }, [])
  return useMemo(() => shownRemoteGroups(groups, status.showsHost), [groups, status.showsHost])
}
