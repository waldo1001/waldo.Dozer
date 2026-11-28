import { useEffect, useRef, useState } from 'react'
import type { AppSettings, UpdateStatus } from '../../../shared/contracts'
import { api } from '../lib/api'
import { restartHandler } from './UpdateLine'
import { isWindowsRenderer } from '../lib/platformKeys'
import { ipcMessage, keepLine } from './updateText'
import { useUpdateStatus } from './useUpdateStatus'
import './updates.css'

export interface UpdatesCardViewProps {
  status: UpdateStatus | null
  /** `null` until main answered `settings.get()`: the checkbox is disabled. */
  autoUpdate: boolean | null
  line: string | null
  error: string | null
  onToggle(on: boolean): void
  onCheck(): void
  onRestart(): void
}

/** Slice 50 B17: the Updates card. `unsupported` shows its line only, without the checkbox and Check now. */
export function UpdatesCardView({ status, autoUpdate, line, error, onToggle, onCheck, onRestart }: UpdatesCardViewProps): React.JSX.Element {
  const supported = status !== null && status.kind !== 'unsupported'
  const busy = status !== null && (status.kind === 'checking' || status.kind === 'downloading')
  return (
    <section className="card updates-card" aria-label="Updates">
      <div className="card-head">
        <div>
          <h3>Updates</h3>
          {status !== null && status.kind !== 'unsupported' ? <p className="muted small">Version {status.current}</p> : null}
        </div>
        {supported ? (
          <button className="button" disabled={busy} onClick={onCheck}>
            {busy ? 'Checking…' : 'Check now'}
          </button>
        ) : null}
      </div>
      {supported ? (
        <label>
          <input type="checkbox" disabled={autoUpdate === null} checked={autoUpdate ?? true} onChange={(e) => onToggle(e.target.checked)} /> Check for updates automatically
        </label>
      ) : null}
      {line ? (
        <p className="muted small update-state">
          {line}
          {status !== null && status.kind === 'ready' ? (
            <>
              {' '}
              <button className="button" onClick={onRestart}>
                Restart now
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      {error ? <p className="muted small">{error}</p> : null}
    </section>
  )
}

/** Slice 50: the Updates card. The state comes from main; this only asks and shows. */
export function UpdatesCard(): React.JSX.Element {
  const status = useUpdateStatus()
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const kept = useRef<string | null>(null)
  useEffect(() => {
    let current = true
    const off = api.on('settings:changed', (next) => setSettings(next))
    void api.settings
      .get()
      .then((next) => {
        if (current) setSettings((now) => now ?? next)
      })
      .catch(() => undefined)
    return () => {
      current = false
      off()
    }
  }, [])
  // Worked out while rendering, so the line never lags a status by a frame (`downloading` beside `Restart now`).
  if (status !== null) kept.current = keepLine(status, kept.current, undefined, isWindowsRenderer())
  const line = status === null ? null : kept.current
  return (
    <UpdatesCardView
      status={status}
      autoUpdate={settings?.autoUpdate ?? null}
      line={line}
      error={error}
      onToggle={(autoUpdate) => {
        setError(null)
        api.settings.update({ autoUpdate }).then(setSettings, (e: unknown) => setError(`Could not save the setting: ${ipcMessage(e)}`))
      }}
      onCheck={() => {
        setError(null)
        void api.updates.check().catch((e: unknown) => setError(`Could not check: ${ipcMessage(e)}`))
      }}
      onRestart={restartHandler(setError)}
    />
  )
}
