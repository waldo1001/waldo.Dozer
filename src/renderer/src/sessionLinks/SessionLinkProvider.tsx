import { useMemo } from 'react'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { openRemoteRow } from '../remote/inlineModel'
import { useShell } from '../shell/ShellProvider'
import { OpenSessionLinkContext, sessionLinkTarget } from './openSessionLink'

export { OpenSessionLinkContext } from './openSessionLink'

/**
 * Slice 258h (B11.3): a link with a computer opens that session of the Remote hosts entry with that label, ignoring case, as a row of the
 * Remote section does. Any other computer does nothing: a session of this side with the same id is never opened for it.
 */
export async function openComputerLink(select: (route: { kind: string; [key: string]: unknown }) => void, id: string, computer: string): Promise<void> {
  const [hosts, status] = await Promise.all([api.remote.hosts(), api.remote.status()])
  const host = hosts.find((h) => h.name.toLowerCase() === computer.toLowerCase())
  if (host) openRemoteRow({ hostId: host.id, sessionId: id }, status, select)
}

/**
 * What a click on a session link does. With a computer it only ever goes there (`openComputerLink`); without one it selects the session of
 * this side, or its history.
 */
export function sessionLinkOpener(select: (route: { kind: string; [key: string]: unknown }) => void, selectSession: (id: string) => void): (id: string, computer?: string | null) => void {
  return (id, computer) => {
    if (computer != null) {
      void openComputerLink(select, id, computer).catch(() => undefined)
      return
    }
    void api.sessions
      .list()
      .then((list) => {
        const target = sessionLinkTarget(list, id)
        if (target === null) return
        if (target.kind === 'history') select({ kind: 'history', sessionId: target.sessionId })
        else selectSession(target.sessionId)
      })
      .catch(() => undefined)
  }
}

/** Slice 48b (B26): inside `OverviewProvider`. A click on a session link selects that session; it grants nothing (the grant comes from typed text, 48a). */
export function SessionLinkProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { selectSession } = useOverview()
  const { select } = useShell()
  const open = useMemo(() => sessionLinkOpener(select as Parameters<typeof sessionLinkOpener>[0], selectSession), [select, selectSession])
  return <OpenSessionLinkContext.Provider value={open}>{children}</OpenSessionLinkContext.Provider>
}
