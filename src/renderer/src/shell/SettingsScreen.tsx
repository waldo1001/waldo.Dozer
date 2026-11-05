import { useEffect, useState } from 'react'
import type { CheckResult, Diagnostics } from '../../../shared/diagnostics'
import { api } from '../lib/api'
import { useShell } from './ShellProvider'

function Row({ label, result }: { label: string; result: CheckResult }): React.JSX.Element {
  return (
    <li className={result.ok ? 'diag-row ok' : 'diag-row failed'}>
      <span>{label}</span>
      <code>{result.detail}</code>
    </li>
  )
}

/** Diagnostics from phase 0 and the app version. Slice 12 adds model defaults here. */
export function SettingsScreen(): React.JSX.Element {
  const { select } = useShell()
  const [diagnostics, setDiagnostics] = useState<Diagnostics>()
  useEffect(() => {
    void api.diagnostics.get().then(setDiagnostics)
  }, [])
  return (
    <div className="screen">
      <header className="screen-head">
        <div className="screen-title">
          <h1>Settings</h1>
          <p className="muted">{diagnostics ? `Claunes Agents ${diagnostics.appVersion}, Electron ${diagnostics.electron}` : 'Checking…'}</p>
        </div>
      </header>
      <section className="card" aria-label="Diagnostics">
        <div className="card-head">
          <h3>Diagnostics</h3>
        </div>
        {diagnostics ? (
          <ul className="diag">
            <Row label="Search database" result={diagnostics.sqlite} />
            <Row label="Claude Code binary" result={diagnostics.claudeBinary} />
          </ul>
        ) : (
          <p className="muted">Checking…</p>
        )}
      </section>
      <section className="card" aria-label="Chat fixture">
        <div className="card-head">
          <div>
            <h3>Chat fixture</h3>
            <p className="muted small">The chat pane on a canned conversation, to look at it without a session.</p>
          </div>
          <button className="button" onClick={() => select({ kind: 'fixture' })}>
            Open
          </button>
        </div>
      </section>
    </div>
  )
}
