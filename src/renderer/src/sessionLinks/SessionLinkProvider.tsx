import { useCallback } from 'react'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { useShell } from '../shell/ShellProvider'
import { OpenSessionLinkContext, sessionLinkTarget } from './openSessionLink'

export { OpenSessionLinkContext } from './openSessionLink'

/** Slice 48b (B26): inside `OverviewProvider`. A click on a session link selects that session; it grants nothing (the grant comes from typed text, 48a). */
export function SessionLinkProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { selectSession } = useOverview()
  const { select } = useShell()
  const open = useCallback(
    (id: string) => {
      void api.sessions
        .list()
        .then((list) => {
          const target = sessionLinkTarget(list, id)
          if (target === null) return
          if (target.kind === 'history') select({ kind: 'history', sessionId: target.sessionId })
          else selectSession(target.sessionId)
        })
        .catch(() => undefined)
    },
    [select, selectSession]
  )
  return <OpenSessionLinkContext.Provider value={open}>{children}</OpenSessionLinkContext.Provider>
}
