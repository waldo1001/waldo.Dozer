import { useEffect, useState } from 'react'
import type { AppSettings } from '../../../shared/contracts'
import { api } from '../lib/api'
import { errorText } from './useRemote'

export interface LinksSwitchViewProps {
  /** `null` until main answered `settings.get()`: the checkbox is disabled. */
  on: boolean | null
  error: string | null
  onToggle(on: boolean): void
}

export function LinksSwitchView({ on, error, onToggle }: LinksSwitchViewProps): React.JSX.Element {
  return (
    <div className="remote-links-switch">
      <label>
        <input type="checkbox" disabled={on === null} checked={on ?? true} onChange={(e) => onToggle(e.target.checked)} /> Let sessions on my other computers reach sessions here
      </label>
      <p className="muted small">Sessions on a connected computer can list, message, read and start sessions on this one. The card shows in the session that asks.</p>
      {error && <p className="muted small">{error}</p>}
    </div>
  )
}

/** Slice 258h (B11.4, P15): the switch `remoteLinks` of this computer, at the bottom of the Remote hosts card. Follows `settings:changed`. */
export function LinksSwitch(): React.JSX.Element {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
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
  return (
    <LinksSwitchView
      on={settings?.remoteLinks ?? null}
      error={error}
      onToggle={(remoteLinks) => {
        setError(null)
        api.settings.update({ remoteLinks }).then(setSettings, (e: unknown) => setError(`Could not save the setting: ${errorText(e)}`))
      }}
    />
  )
}
