import type { SessionStatus } from '../../../shared/contracts'

/** Visible while the session is working or waiting. */
export function StopButton({ status, onStop, offline = null }: { status: SessionStatus; onStop: () => void; offline?: string | null }): React.JSX.Element | null {
  if (status !== 'working' && status !== 'waiting') return null
  return (
    <button type="button" className="stop-button" onClick={onStop} disabled={offline !== null} aria-label="Stop" title={offline ?? 'Stop'}>
      <span className="stop-square" aria-hidden="true" />
      <span>Stop</span>
    </button>
  )
}
