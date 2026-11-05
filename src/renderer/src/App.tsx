import { useEffect, useState } from 'react'
import type { ClaunesApi } from '../../preload'
import type { CheckResult, Diagnostics } from '../../shared/diagnostics'

declare global {
  interface Window {
    claunes: ClaunesApi
  }
}

function Row({ label, result }: { label: string; result: CheckResult }): React.JSX.Element {
  return (
    <li className={result.ok ? 'ok' : 'failed'}>
      <span>{label}</span>
      <code>{result.detail}</code>
    </li>
  )
}

export function App(): React.JSX.Element {
  const [diagnostics, setDiagnostics] = useState<Diagnostics>()
  useEffect(() => {
    void window.claunes.getDiagnostics().then(setDiagnostics)
  }, [])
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
