import { useState } from 'react'
import { deviceWord } from '../../../shared/device'
import { isWindowsRenderer } from '../lib/platformKeys'
import { LinksSwitch } from './LinksSwitch'
import { errorText, useRemote } from './useRemote'
import './remote.css'

/** Slice 122d (B3.2): the Macs this Mac can attach to. Mac and Windows. Adding and removing go through main, which validates. */
export function RemoteHostsCard(): React.JSX.Element | null {
  const { hosts, status, addHost, removeHost } = useRemote()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (!status.supported) return null
  const device = deviceWord(isWindowsRenderer())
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
          <p className="muted small">Macs that run Dozer with Remote access on. Attaching shows that Mac&apos;s sessions in this window; this {device}&apos;s own sessions keep running.</p>
          {isWindowsRenderer() ? <p className="muted small">{'Needs a key login: run ssh <target> once in PowerShell. See the README.'}</p> : null}
        </div>
      </div>
      {hosts.length === 0 ? <p className="muted small">No hosts yet.</p> : null}
      <ul className="remote-hosts">
        {hosts.map((host) => (
          <li key={host.id} className="remote-host-row">
            <span className="remote-host-name">{host.name}</span>
            <code className="muted small">{host.target}</code>
            <button onClick={() => remove(host.id)}>Remove</button>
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
      <LinksSwitch />
    </section>
  )
}
