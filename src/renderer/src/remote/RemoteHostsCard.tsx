import { useEffect, useState } from 'react'
import type { RemoteServing } from '../../../shared/remote'
import { api } from '../lib/api'
import { errorText, useRemote } from './useRemote'
import './remote.css'

/** Slice 122d (B3.2): the Macs this Mac can attach to. Only on a Mac. Adding and removing go through main, which validates. */
export function RemoteHostsCard(): React.JSX.Element | null {
  const { hosts, status, addHost, removeHost } = useRemote()
  const [serving, setServing] = useState<RemoteServing | null>(null)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    void api.remote
      .serving()
      .then((next) => {
        if (current) setServing(next)
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [])
  if (serving === null || !serving.supported) return null
  const cancel = (): void => {
    setAdding(false)
    setName('')
    setTarget('')
    setError(null)
  }
  const add = (): void => {
    setError(null)
    addHost(name, target).then(cancel, (e: unknown) => setError(errorText(e)))
  }
  const remove = (id: string): void => {
    setError(null)
    removeHost(id).catch((e: unknown) => setError(errorText(e)))
  }
  return (
    <section className="card" aria-label="Remote hosts">
      <div className="card-head">
        <div>
          <h3>Remote hosts</h3>
          <p className="muted small">Macs that run Claunes with Remote access on. Attaching shows that Mac&apos;s sessions in this window; this Mac&apos;s own sessions keep running.</p>
        </div>
      </div>
      {hosts.length === 0 ? <p className="muted small">No hosts yet.</p> : null}
      <ul className="remote-hosts">
        {hosts.map((host) => (
          <li key={host.id} className="remote-host-row">
            <span className="remote-host-name">{host.name}</span>
            <code className="muted small">{host.target}</code>
            <button onClick={() => remove(host.id)} disabled={status.state === 'connecting' && status.hostId === host.id}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="remote-host-form">
          <label>
            Name <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Mac mini" autoFocus />
          </label>
          <label>
            ssh target <input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="waldo@macmini" spellCheck={false} />
          </label>
          <div className="card-actions">
            <button onClick={add}>Add</button>
            <button onClick={cancel}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="card-actions">
          <button onClick={() => setAdding(true)}>+ Add host</button>
        </div>
      )}
      {error ? <p className="muted small">{error}</p> : null}
    </section>
  )
}
