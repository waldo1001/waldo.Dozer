import { useCallback, useEffect, useState } from 'react'
import type { McpServerDrift, McpSourceInfo, Profile } from '../../../shared/contracts'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'

/** Decision 14: drift across profiles, one click to copy a missing server here through `claude mcp`. */
export function McpSection({ profile, readOnly = false }: { profile: Profile; /** Decision 60: a source-only profile is shown but never a copy target. */ readOnly?: boolean }): React.JSX.Element {
  const [servers, setServers] = useState<McpServerDrift[] | null>(null)
  const [sources, setSources] = useState<McpSourceInfo[]>([])
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [fromChoice, setFromChoice] = useState<Record<string, string>>({})
  const [working, setWorking] = useState<string | null>(null)
  const [results, setResults] = useState<Record<string, { ok: boolean; message: string }>>({})

  const load = useCallback(async () => {
    try {
      const [drift, list] = await Promise.all([api.mcp.drift(), api.mcp.sources()])
      setServers(drift)
      setSources(list)
      setError(null)
    } catch (e) {
      setError(friendlyError(e))
    }
  }, [])

  useEffect(() => {
    setServers(null)
    setResults({})
    setConfirming(null)
    void load()
  }, [load, profile.id])

  const label = (id: string): string => sources.find((s) => s.id === id)?.label ?? id

  async function copy(server: McpServerDrift): Promise<void> {
    const from = fromChoice[server.name] ?? server.presentIn[0]
    if (!from) return
    setWorking(server.name)
    setConfirming(null)
    try {
      const [result] = await api.mcp.syncDetailed(server.name, from, [profile.id])
      setResults((r) => ({ ...r, [server.name]: result ?? { ok: false, message: 'No result' } }))
      await load()
    } catch (e) {
      setResults((r) => ({ ...r, [server.name]: { ok: false, message: friendlyError(e) } }))
    }
    setWorking(null)
  }

  return (
    <section className="card" aria-label="MCP servers">
      <div className="card-head">
        <h3>MCP servers</h3>
        <button className="button" onClick={() => void load()}>
          Refresh
        </button>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {servers === null && !error ? <p className="muted">Looking at the profiles…</p> : null}
      {servers?.length === 0 ? <p className="muted">No MCP servers are configured in any profile.</p> : null}
      {servers && servers.length > 0 ? (
        <table className="table">
          <thead>
            <tr>
              <th>Server</th>
              <th>Here</th>
              <th>Also in</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {servers.map((server) => {
              const here = server.presentIn.includes(profile.id)
              const others = server.presentIn.filter((id) => id !== profile.id)
              const result = results[server.name]
              const sourceId = fromChoice[server.name] ?? others[0]
              return (
                <tr key={server.name}>
                  <td>
                    <code>{server.name}</code>
                    {server.hasSecrets ? (
                      <span className="secret-flag" title="Its settings contain secrets (tokens or keys)" aria-label="Contains secrets">
                        {' '}
                        ⚠
                      </span>
                    ) : null}
                  </td>
                  <td>{here ? <span className="ok-text">yes</span> : <span className={readOnly ? 'muted' : 'warn-text'}>missing</span>}</td>
                  <td className="muted">{others.length ? others.map(label).join(', ') : '—'}</td>
                  <td className="cell-actions">
                    {!readOnly && !here && others.length > 0 ? (
                      confirming === server.name ? (
                        <div className="inline-confirm">
                          <p>
                            {server.hasSecrets ? 'This server holds secrets such as tokens or keys. They will be copied into this profile. ' : ''}
                            Servers that sign in with OAuth need to be authorized again for this account.
                          </p>
                          <div className="inline-buttons">
                            <button className="button" onClick={() => setConfirming(null)}>
                              Cancel
                            </button>
                            <button className="button primary" onClick={() => void copy(server)}>
                              Copy here
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="inline-buttons">
                          {others.length > 1 ? (
                            <select aria-label={`Copy ${server.name} from`} value={sourceId} onChange={(e) => setFromChoice((c) => ({ ...c, [server.name]: e.target.value }))}>
                              {others.map((id) => (
                                <option key={id} value={id}>
                                  from {label(id)}
                                </option>
                              ))}
                            </select>
                          ) : null}
                          <button className="button" disabled={working !== null} onClick={() => (server.hasSecrets ? setConfirming(server.name) : void copy(server))}>
                            {working === server.name ? 'Copying…' : server.hasSecrets ? '⚠ Copy here' : 'Copy here'}
                          </button>
                        </div>
                      )
                    ) : null}
                    {result ? <p className={result.ok ? 'ok-text small' : 'bad-text small'}>{result.message}</p> : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      ) : null}
    </section>
  )
}
