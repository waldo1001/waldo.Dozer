import { useEffect, useState } from 'react'
import type { CheckResult, Diagnostics } from '../../shared/diagnostics'
import { ChatFixtureRoute, chatFixtureRequested } from './chat/ChatFixtureRoute'
import { api } from './lib/api'

function Row({ label, result }: { label: string; result: CheckResult }): React.JSX.Element {
  return (
    <li className={result.ok ? 'ok' : 'failed'}>
      <span>{label}</span>
      <code>{result.detail}</code>
    </li>
  )
}

/**
 * Composition root. Slice 05 replaces the body with the sidebar + detail layout and keeps this
 * diagnostics view reachable from the settings screen.
 */
export function App(): React.JSX.Element {
  const [diagnostics, setDiagnostics] = useState<Diagnostics>()
  useEffect(() => {
    void api.diagnostics.get().then(setDiagnostics)
  }, [])
  if (chatFixtureRequested()) return <ChatFixtureRoute />
  return (
    <main>
      <h1>Claunes Agents</h1>
      {diagnostics ? (
        <>
          <p>
            Version {diagnostics.appVersion}, Electron {diagnostics.electron}
          </p>
          <ul>
            <Row label="Search database" result={diagnostics.sqlite} />
            <Row label="Claude Code binary" result={diagnostics.claudeBinary} />
          </ul>
        </>
      ) : (
        <p>Checking…</p>
      )}
    </main>
  )
}
