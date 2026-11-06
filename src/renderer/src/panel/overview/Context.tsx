import { useCallback, useRef, useState } from 'react'
import type { ContextUsageView, SessionId } from '../../../../shared/contracts'
import { api } from '../../lib/api'
import { useOverviewRefresh } from './ContextRefresh'
import { ContextView } from './ContextView'

/**
 * The Context section of the Overview tab (slice 17c). Asks `panel.context` when it appears, after every turn and after a compaction.
 * While a turn runs the SDK may refuse: main then answers the last numbers, marked not live, and they stay on screen ("as of").
 */
export function Context({ sessionId }: { sessionId: SessionId }): React.JSX.Element {
  const [state, setState] = useState<{ loaded: boolean; view: ContextUsageView | null }>({ loaded: false, view: null })
  const latest = useRef(0)
  const load = useCallback((): void => {
    const token = ++latest.current
    void api.panel
      .context(sessionId)
      .then((view) => {
        if (token === latest.current) setState({ loaded: true, view })
      })
      .catch(() => {
        if (token === latest.current) setState((current) => ({ ...current, loaded: true }))
      })
  }, [sessionId])
  useOverviewRefresh(sessionId, load, ['turn_result', 'compacted'])
  return (
    <details open className="po-section">
      <summary>Context</summary>
      {state.loaded ? <ContextView view={state.view} /> : <div className="ctx-empty">Loading…</div>}
    </details>
  )
}
