import { useState } from 'react'
import type { UpdateStatus } from '../../../shared/contracts'
import { api } from '../lib/api'
import { useShell } from '../shell/ShellProvider'
import { ipcMessage, sidebarLine } from './updateText'
import { useUpdateStatus } from './useUpdateStatus'
import './updates.css'

/** Calls `updates.restart()`; `null` when it went through, else the message main rejected with. */
export async function restartUpdate(): Promise<string | null> {
  try {
    await api.updates.restart()
    return null
  } catch (e) {
    return ipcMessage(e)
  }
}

export interface UpdateLineViewProps {
  status: UpdateStatus | null
  error: string | null
  onRestart(): void
  onSettings(): void
}

/** Slice 50 B16: the sidebar footer line. Only `ready`, `unverified` and `install-failed` show anything. */
export function UpdateLineView({ status, error, onRestart, onSettings }: UpdateLineViewProps): React.JSX.Element | null {
  const line = status ? sidebarLine(status) : null
  if (!line) return null
  if (line.action === 'settings') {
    return (
      <div className="update-line" role="status">
        <button className="footer-row update-unverified" onClick={onSettings}>
          {line.text}
        </button>
      </div>
    )
  }
  return (
    <div className="update-line" role="status">
      <span className="update-text">{line.text}</span>
      <button className="button update-restart" onClick={onRestart}>
        Restart now
      </button>
      {error ? <p className="update-error small">{error}</p> : null}
    </div>
  )
}

/** The click handler of Restart now: clears the old error, calls `updates.restart()`, shows what it rejected with. */
export function restartHandler(setError: (error: string | null) => void): () => void {
  return () => {
    setError(null)
    void restartUpdate().then(setError)
  }
}

/** Everything `UpdateLine` passes to its view, so the wiring is testable without hooks. */
export function updateLineProps(
  status: UpdateStatus | null,
  error: string | null,
  setError: (error: string | null) => void,
  openSettings: () => void
): UpdateLineViewProps {
  return { status, error, onRestart: restartHandler(setError), onSettings: openSettings }
}

export function UpdateLine(): React.JSX.Element | null {
  const status = useUpdateStatus()
  const { select } = useShell()
  const [error, setError] = useState<string | null>(null)
  return <UpdateLineView {...updateLineProps(status, error, setError, () => select({ kind: 'settings' }))} />
}
