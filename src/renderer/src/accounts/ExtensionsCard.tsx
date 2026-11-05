import { useCallback, useEffect, useState } from 'react'
import type { Account, McpServerOption } from '../../../shared/contracts'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'
import { AddMcpServerSheet } from './ExtensionSheets'
import { needsAuthHint, serverRows } from './extensions'
import './extensions.css'

/** Slice 19b: the account's MCP servers (19c adds plugins to this card). Reads only local data; nothing here runs at startup or on a timer. */
export function ExtensionsCard({ account }: { account: Account }): React.JSX.Element {
  const [servers, setServers] = useState<McpServerOption[] | null>(null)
  const [claudeServers, setClaudeServers] = useState<McpServerOption[]>([])
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [hintFor, setHintFor] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async (): Promise<void> => {
    setError(null)
    try {
      setServers(await api.extensions.mcpServers(account.id))
    } catch (e) {
      setServers([])
      setError(friendlyError(e))
    }
    // The ~/.claude list only feeds the "this account wins" note; without it the note is simply missing.
    setClaudeServers(await api.accounts.mcpServers().catch(() => []))
  }, [account.id])

  useEffect(() => {
    setServers(null)
    setConfirming(null)
    setHintFor(null)
    void load()
  }, [load])

  async function remove(name: string): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      setServers(await api.extensions.removeMcpServer(account.id, name))
      setConfirming(null)
    } catch (e) {
      setError(friendlyError(e))
    }
    setBusy(false)
  }

  const rows = serverRows(servers ?? [], claudeServers)

  return (
    <section className="card" aria-label="Plugins and MCP servers">
      <div className="card-head">
        <h3>Plugins and MCP servers</h3>
        <button className="button" onClick={() => setAdding(true)}>
          Add MCP server
        </button>
      </div>
      <p className="muted small ext-note">For every profile on this account, in new sessions.</p>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {servers === null ? (
        <p className="muted">Loading…</p>
      ) : rows.length === 0 && !error ? (
        <p className="muted">No MCP server added to this account yet.</p>
      ) : (
        <ul className="attached-list">
          {rows.map((row) => {
            const hint = hintFor === row.name ? needsAuthHint(account.configDir, row.name) : null
            return (
              <li key={row.key} className="mcp-row ext-row">
                <code>{row.name}</code>
                <span className="muted small">{row.transport}</span>
                {row.hasSecrets ? (
                  <span className="secret-flag" title="Its settings contain secrets (tokens or keys). They are kept in a file only you can read, given to a session in a file that is removed when it ends, and never shown or copied." aria-label="Holds secrets">
                    ⚠ holds secrets
                  </span>
                ) : null}
                <span className="ext-actions">
                  {row.loginHint ? (
                    <button className="button" onClick={() => setHintFor(hintFor === row.name ? null : row.name)} aria-expanded={hintFor === row.name}>
                      Needs a login?
                    </button>
                  ) : null}
                  {confirming === row.name ? (
                    <>
                      <span className="small">Remove {row.name}?</span>
                      <button className="button" onClick={() => setConfirming(null)} disabled={busy}>
                        Cancel
                      </button>
                      <button className="button destructive" onClick={() => void remove(row.name)} disabled={busy}>
                        {busy ? 'Removing…' : 'Remove'}
                      </button>
                    </>
                  ) : (
                    <button className="button destructive-outline" onClick={() => setConfirming(row.name)}>
                      Remove
                    </button>
                  )}
                </span>
                {row.note ? <span className="hint ext-detail">{row.note}</span> : null}
                {hint ? (
                  <div className="ext-detail" aria-label={`Login help for ${row.name}`}>
                    <p className="small">{hint.text}</p>
                    <code className="ext-command">{hint.addCommand}</code>
                    <p className="muted small">{hint.jsonNote}</p>
                    <code className="ext-command">{hint.loginCommand}</code>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
      {adding ? (
        <AddMcpServerSheet
          account={account}
          existing={servers ?? []}
          claudeServers={claudeServers}
          onClose={() => setAdding(false)}
          onAdded={(list) => {
            setServers(list)
            setAdding(false)
          }}
        />
      ) : null}
    </section>
  )
}
