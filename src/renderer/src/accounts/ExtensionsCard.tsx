import { useCallback, useEffect, useState } from 'react'
import type { Account, AccountPlugin, McpServerOption } from '../../../shared/contracts'
import { api } from '../lib/api'
import { friendlyError } from '../shell/errors'
import { AddMcpServerSheet, InstallPluginSheet, PluginOptionsSheet } from './ExtensionSheets'
import { isWindowsRenderer } from '../lib/platformKeys'
import { NEEDS_AUTH_FALLBACK } from '../panel/overview/ConnectorsModel'
import { CopyLoginButton } from './CopyLoginButton'
import { COPY_LOGIN_ACCOUNT_TEXT } from './copyLogin'
import { pluginRows, serverRows, uninstallNote, type ExtensionRow } from './extensions'
import './extensions.css'

/** Slice 154b (B6.6): what **Needs a login?** shows under a row: the text and Copy login commands, or the plain text on Windows (part 154c). */
export function NeedsLoginHelp({ account, row, windows = isWindowsRenderer() }: { account: Account; row: ExtensionRow; windows?: boolean }): React.JSX.Element {
  return (
    <div className="ext-detail" aria-label={`Login help for ${row.name}`}>
      {windows ? (
        <p className="small">{NEEDS_AUTH_FALLBACK}</p>
      ) : (
        <>
          <p className="small">{COPY_LOGIN_ACCOUNT_TEXT}</p>
          <CopyLoginButton run={() => api.extensions.copyLoginCommands(account.id, row.name)} knownSecrets={row.hasSecrets} />
        </>
      )}
    </div>
  )
}

/** Slices 19b and 19c: the account's MCP servers and marketplace plugins. Reads only local files; nothing here runs `claude`, at startup or on a timer, without a click. */
export function ExtensionsCard({ account }: { account: Account }): React.JSX.Element {
  const [servers, setServers] = useState<McpServerOption[] | null>(null)
  const [claudeServers, setClaudeServers] = useState<McpServerOption[]>([])
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [hintFor, setHintFor] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [plugins, setPlugins] = useState<AccountPlugin[] | null>(null)
  const [pluginError, setPluginError] = useState<string | null>(null)
  const [installing, setInstalling] = useState(false)
  const [optionsOf, setOptionsOf] = useState<AccountPlugin | null>(null)
  const [confirmingPlugin, setConfirmingPlugin] = useState<string | null>(null)
  const [pluginBusy, setPluginBusy] = useState(false)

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
    try {
      setPlugins(await api.extensions.plugins(account.id))
      setPluginError(null)
    } catch (e) {
      setPlugins([])
      setPluginError(friendlyError(e))
    }
  }, [account.id])

  useEffect(() => {
    setServers(null)
    setPlugins(null)
    setConfirming(null)
    setConfirmingPlugin(null)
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

  async function uninstall(id: string): Promise<void> {
    setPluginBusy(true)
    setPluginError(null)
    try {
      setPlugins(await api.extensions.uninstallPlugin(account.id, id))
      setConfirmingPlugin(null)
    } catch (e) {
      setPluginError(friendlyError(e))
    }
    setPluginBusy(false)
  }

  const rows = serverRows(servers ?? [], claudeServers)
  const pluginList = pluginRows(plugins ?? [])

  return (
    <section className="card" aria-label="Plugins and MCP servers">
      <div className="card-head">
        <h3>Plugins and MCP servers</h3>
        <span className="ext-head-actions">
          <button className="button" onClick={() => setAdding(true)}>
            Add MCP server
          </button>
          <button className="button" onClick={() => setInstalling(true)}>
            Install plugin
          </button>
        </span>
      </div>
      <p className="muted small ext-note">For every profile on this account, in new sessions.</p>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <h4 className="ext-subhead">MCP servers</h4>
      {servers === null ? (
        <p className="muted">Loading…</p>
      ) : rows.length === 0 && !error ? (
        <p className="muted">No MCP server added to this account yet.</p>
      ) : (
        <ul className="attached-list">
          {rows.map((row) => {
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
                {hintFor === row.name ? <NeedsLoginHelp account={account} row={row} /> : null}
              </li>
            )
          })}
        </ul>
      )}
      <h4 className="ext-subhead">Plugins</h4>
      {pluginError ? (
        <p className="form-error" role="alert">
          {pluginError}
        </p>
      ) : null}
      {plugins === null ? (
        <p className="muted">Loading…</p>
      ) : pluginList.length === 0 && !pluginError ? (
        <p className="muted">No plugin installed on this account yet. A plugin installed here wins over one of the same name shared from ~/.claude.</p>
      ) : (
        <ul className="attached-list" aria-label="Plugins of this account">
          {pluginList.map((row) => (
            <li key={row.key} className="mcp-row ext-row">
              <code>{row.name}</code>
              <span className="muted small">
                {row.marketplace}
                {row.version ? ` · ${row.version}` : ''}
              </span>
              {row.enabled ? null : <span className="warn-text small">disabled</span>}
              <span className="ext-actions">
                <button className="button" onClick={() => setOptionsOf(plugins?.find((p) => p.id === row.id) ?? null)}>
                  Options
                </button>
                {confirmingPlugin === row.id ? (
                  <>
                    <span className="small">Uninstall {row.name}?</span>
                    <button className="button" onClick={() => setConfirmingPlugin(null)} disabled={pluginBusy}>
                      Cancel
                    </button>
                    <button className="button destructive" onClick={() => void uninstall(row.id)} disabled={pluginBusy}>
                      {pluginBusy ? 'Uninstalling…' : 'Uninstall'}
                    </button>
                  </>
                ) : (
                  <button className="button destructive-outline" onClick={() => setConfirmingPlugin(row.id)}>
                    Uninstall
                  </button>
                )}
              </span>
              {row.note ? <span className="hint ext-detail">{row.note}</span> : null}
              {confirmingPlugin === row.id ? <span className="hint ext-detail">{uninstallNote()}</span> : null}
            </li>
          ))}
        </ul>
      )}
      {installing ? <InstallPluginSheet account={account} plugins={plugins ?? []} onClose={() => setInstalling(false)} onChanged={setPlugins} /> : null}
      {optionsOf ? <PluginOptionsSheet account={account} plugin={optionsOf} onClose={() => setOptionsOf(null)} /> : null}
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
