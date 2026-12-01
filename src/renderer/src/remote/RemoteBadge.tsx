import type { InlineStatus } from './inlineModel'
import { badgeOf } from './inlineModel'
import { api } from '../lib/api'
import './remote.css'

/**
 * Slice 128b (decision 1506, 1510): the badge next to the title of a session open inline. `● Mini` where it runs, `● Mini · Reconnecting…`
 * while the connection is down, and `Mini is not reachable.` (or the refusal text) with `Retry` when it stays unreachable. This Mac has no Retry:
 * its side is this very app.
 */
export function RemoteBadge({ hostId, inline }: { hostId: string | null; inline: Pick<InlineStatus, 'state' | 'name' | 'error'> }): React.JSX.Element {
  const view = badgeOf(inline)
  return (
    <span className={`remote-badge ${view.state}`} role="status" data-testid="remote-badge">
      {view.text}
      {view.retry && hostId !== null && (
        <button className="remote-retry" onClick={() => void api.remote.retryWatch(hostId).catch(() => undefined)}>
          Retry
        </button>
      )}
    </span>
  )
}
