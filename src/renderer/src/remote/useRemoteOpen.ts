import { useCallback, useEffect, useRef, useState } from 'react'
import type { SessionId } from '../../../shared/contracts'
import type { RemoteOpenGroup, RemoteState } from '../../../shared/remote'
import { draftStore } from '../chat/drafts'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { createOpenFlow, dropPendingOnStatus, type OpenTarget } from './remoteSectionModel'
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

  // The draft question flow is `createOpenFlow` (testable without React); this hook mirrors its callbacks into state.
  const flow = useRef<ReturnType<typeof createOpenFlow> | null>(null)
  flow.current ??= createOpenFlow({
    getStatus: () => live.current.status,
    hasDraftText: () => draftStore.hasText(),
    storage: window.sessionStorage,
    choose: (id) => live.current.choose(id),
    select: (id) => live.current.selectSession(id),
    nameOf: (target) => (target.hostId === null ? 'This Mac' : (live.current.groups.find((g) => g.hostId === target.hostId)?.name ?? live.current.hosts.find((h) => h.id === target.hostId)?.name ?? 'the host')),
    onAsk: setConfirm,
    onError: (e) => setError(e === null ? null : errorText(e))
  })
  const request = useCallback((target: OpenTarget) => void flow.current?.request(target), [])

  useEffect(() => api.on('remote:open-session', (target) => request({ hostId: target.hostId, sessionId: target.sessionId as SessionId })), [request])

  // A switch that ends without the reload that would open the stored session (`failed`, or `connecting` to `detached`: This Mac picked
  // while connecting) must not open anything later.
  const lastState = useRef<RemoteState | null>(null)
  useEffect(() => {
    dropPendingOnStatus(window.sessionStorage, lastState.current, status.state)
    lastState.current = status.state
  }, [status.state])

  const confirmSwitch = useCallback(() => void flow.current?.confirm(), [])
  const cancelSwitch = useCallback(() => flow.current?.cancel(), [])
  const retry = useCallback((hostId: string) => {
    api.remote.retryWatch(hostId).catch(() => undefined)
  }, [])
  return { groups, confirm, error, open: request, confirmSwitch, cancelSwitch, retry }
}
