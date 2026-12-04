import { useEffect, useState } from 'react'
import type { AppSettings } from '../../../shared/contracts'
import type { RemoteServing } from '../../../shared/remote'
import { api } from '../lib/api'
import { accessLines } from './accessModel'

/** Slice 122 (B2.10): the switch that lets this Mac's other Macs attach to it. Only on a Mac; follows `remote:serving`. */
export function RemoteAccessCard(): React.JSX.Element | null {
  const [serving, setServing] = useState<RemoteServing | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    const offServing = api.on('remote:serving', (next) => setServing(next))
    const offSettings = api.on('settings:changed', (next) => setSettings(next))
    void api.remote
      .serving()
      .then((next) => {
        if (current) setServing((now) => now ?? next)
      })
      .catch(() => undefined)
    void api.settings
      .get()
      .then((next) => {
        if (current) setSettings((now) => now ?? next)
      })
      .catch(() => undefined)
    return () => {
      current = false
      offServing()
      offSettings()
    }
  }, [])
  if (serving === null || !serving.supported) return null
  const change = (remoteHost: boolean): void => {
    setError(null)
    api.settings.update({ remoteHost }).then(setSettings, (e: unknown) =>
      setError(`Could not save the setting: ${e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)}`)
    )
  }
  return (
    <section className="card" aria-label="Remote access">
      <div className="card-head">
        <div>
          <h3>Remote access</h3>
          <p className="muted small">
            Lets your other Macs and Windows PCs attach to this Mac through your own ssh and work with its sessions. Sessions here keep running when the other computer sleeps. Needs Remote Login (System Settings, Sharing) on this Mac.
          </p>
        </div>
      </div>
      <label title={serving.testCopy ? 'A test copy serves only when started for it.' : undefined}>
        <input type="checkbox" disabled={settings === null || serving.testCopy} checked={serving.testCopy ? serving.on : (settings?.remoteHost ?? serving.on)} onChange={(e) => change(e.target.checked)} /> Let my other computers attach to this Mac
      </label>
      {serving.testCopy && <p className="muted small">A test copy serves only when started for it.</p>}
      {accessLines(serving).map((line) => (
        <p key={line} className="muted small">
          {line}
        </p>
      ))}
      {error && <p className="muted small">{error}</p>}
    </section>
  )
}
