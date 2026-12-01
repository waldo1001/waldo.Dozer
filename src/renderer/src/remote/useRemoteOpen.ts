import { useCallback, useEffect, useRef, useState } from 'react'
import type { SessionId } from '../../../shared/contracts'
import type { RemoteOpenGroup } from '../../../shared/remote'
import { draftStore } from '../chat/drafts'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { OPEN_AFTER_SWITCH_KEY, requestOpen, startSwitchAndOpen, type OpenTarget } from './remoteSectionModel'
import { errorText, useRemote } from './useRemote'

export interface UseRemoteOpen {
  groups: RemoteOpenGroup[]
  /** The draft question of a switch that waits for the answer: the name of the side to switch to. */
  confirm: { target: OpenTarget; name: string } | null
  error: string | null
  /** A row click: select on the shown side, else (after the draft question) switch and open. */
  open(target: OpenTarget): void
  confirmSwitch(): void
  cancelSwitch(): void
  retry(hostId: string): void
}

/** Slice 127c: the groups of `remote.open()` (kept current by `remote:open`) and the switch-and-open of a click or of `remote:open-session`. */
export function useRemoteOpen(): UseRemoteOpen {
  const { status, hosts, choose } = useRemote()
  const { selectSession } = useOverview()
  const [groups, setGroups] = useState<RemoteOpenGroup[]>([])
  const [confirm, setConfirm] = useState<{ target: OpenTarget; name: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The event handlers read the newest values without re-subscribing.
  const live = useRef({ status, hosts, groups, choose, selectSession })
  live.current = { status, hosts, groups, choose, selectSession }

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

  const request = useCallback((target: OpenTarget) => {
    const now = live.current
    setError(null)
    requestOpen({ target, status: now.status, hasDraftText: draftStore.hasText(), storage: window.sessionStorage, choose: now.choose, select: now.selectSession }).then(
      (result) => {
        if (result !== 'confirm') return
        const name = target.hostId === null ? 'This Mac' : (now.groups.find((g) => g.hostId === target.hostId)?.name ?? now.hosts.find((h) => h.id === target.hostId)?.name ?? 'the host')
        setConfirm({ target, name })
      },
      (e: unknown) => setError(errorText(e))
    )
  }, [])

  useEffect(() => api.on('remote:open-session', (target) => request({ hostId: target.hostId, sessionId: target.sessionId as SessionId })), [request])

  // A switch that ended `failed` does not reload the window: the stored target must not open anything later.
  useEffect(() => {
    if (status.state === 'failed') window.sessionStorage.removeItem(OPEN_AFTER_SWITCH_KEY)
  }, [status.state])

  const confirmSwitch = useCallback(() => {
    if (!confirm) return
    const target = confirm.target
    setConfirm(null)
    startSwitchAndOpen(target, window.sessionStorage, live.current.choose).catch((e: unknown) => setError(errorText(e)))
  }, [confirm])
  const cancelSwitch = useCallback(() => setConfirm(null), [])
  const retry = useCallback((hostId: string) => {
    api.remote.retryWatch(hostId).catch(() => undefined)
  }, [])
  return { groups, confirm, error, open: request, confirmSwitch, cancelSwitch, retry }
}
