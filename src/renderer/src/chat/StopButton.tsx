import type { SessionStatus } from '../../../shared/contracts'

/** Visible while the session is working or waiting. */
export function StopButton({ status, onStop }: { status: SessionStatus; onStop: () => void }): React.JSX.Element | null {
  if (status !== 'working' && status !== 'waiting') return null
  return (
    <button type="button" className="stop-button" onClick={onStop} aria-label="Stop" title="Stop">
      <span className="stop-square" aria-hidden="true" />
      <span>Stop</span>
    </button>
  )
}
