import { useCallback, useEffect, useRef } from 'react'
import type { SessionId } from '../../../shared/contracts'
import type { RemoteOpenGroup } from '../../../shared/remote'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { useShell } from '../shell/ShellProvider'
import { openRemoteRow } from './inlineModel'
import type { OpenTarget } from './remoteSectionModel'
import { useRemote } from './useRemote'

const NONE: RemoteOpenGroup[] = []

export interface UseRemoteOpen {
  groups: RemoteOpenGroup[]
  /** A row click or a `remote:open-session` notification click: opens the session in this window, as the route `remote-session` (or `session` on the shown side). */
  open(target: OpenTarget): void
  retry(hostId: string): void
  /** The row of the route on screen: the session open inline now, for the highlight. */
  selected: { hostId: string | null; sessionId: string } | null
}

/**
 * Slice 127c, rewritten in 128b (decisions 1505, 1509): the groups of the Remote section and the click that opens a session. The window never
 * switches for it; the 127c switch-and-open (`remote.attach` plus a stored target) is gone.
 */
export function useRemoteOpen(): UseRemoteOpen {
  const { status } = useRemote()
  const { remoteGroups } = useOverview()
  const { state, select } = useShell()
  // The event handler reads the newest values without re-subscribing.
  const live = useRef({ status, select })
  live.current = { status, select }

  const open = useCallback((target: OpenTarget) => openRemoteRow(target, live.current.status, live.current.select), [])
  useEffect(() => api.on('remote:open-session', (target) => open({ hostId: target.hostId, sessionId: target.sessionId as SessionId })), [open])

  const retry = useCallback((hostId: string) => {
    api.remote.retryWatch(hostId).catch(() => undefined)
  }, [])
  const route = state.route
  const selected = route.kind === 'remote-session' ? { hostId: (route['hostId'] as string | null) ?? null, sessionId: String(route['sessionId']) } : null
  return { groups: remoteGroups ?? NONE, open, retry, selected }
}
