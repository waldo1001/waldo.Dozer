import { useCallback, useState } from 'react'
import type { SessionSummary } from '../../../shared/contracts'
import { menuAt, type RowMenuState } from './rowMenu'
import { SessionRowMenu } from './SessionRowMenu'

/** Slice 48b (B20): the menu state of a list of session rows. `open` goes on a row's `onContextMenu`; `element` goes beside the rows, outside any button. */
export function useSessionRowMenu(): { open(event: React.MouseEvent, session: Pick<SessionSummary, 'id' | 'origin'>): void; element: React.JSX.Element | null } {
  const [menu, setMenu] = useState<RowMenuState | null>(null)
  const close = useCallback(() => setMenu(null), [])
  const open = useCallback((event: React.MouseEvent, session: Pick<SessionSummary, 'id' | 'origin'>) => {
    const next = menuAt(event, session)
    if (next !== null) setMenu(next)
  }, [])
  return { open, element: menu === null ? null : <SessionRowMenu sessionId={menu.sessionId} x={menu.x} y={menu.y} onClose={close} /> }
}
