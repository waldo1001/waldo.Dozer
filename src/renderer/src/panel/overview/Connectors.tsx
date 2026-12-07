import { useCallback, useEffect, useRef, useState } from 'react'
import type { ConnectorView, SessionId } from '../../../../shared/contracts'
import { CopyLoginButton } from '../../accounts/CopyLoginButton'
import { api } from '../../lib/api'
import { canReconnect, canSignIn, CLAUDE_AI_CONNECTORS_URL, CONNECTOR_ROWS_SHOWN, connectorHint, isClaudeAiLogin, POLL_INTERVAL_MS, POLL_MAX, sortConnectors, STATE_LABEL } from './ConnectorsModel'
import { errorText, useOverviewRefresh } from './ContextRefresh'
import './Connectors.css'

interface Props {
  sessionId: SessionId
  /** The config dir of the session's account; `null` when the account is unknown. (Main builds the login commands; this is not used for them any more.) */
  configDir: string | null
  /** The session's account as shown in Environment, named in the claude.ai hint; `null` when unknown. */
  account?: string | null
  /** Slice 76b: a Codex session: no Reconnect, no claude.ai button, a hint that names no claude command. */
  codex?: boolean
  /** Slice 96 (B6): types `claude` into the session's Terminal tab; given only where the session has a terminal. Without it no Sign in button shows. */
  onSignIn?: () => void
}

/** The hint under a `needs-auth` row; a server of the account or profile gets the Copy login commands button (slice 154b). Exported for the tests. */
export function ConnectorHint({
  sessionId,
  row,
  configDir,
  account,
  codex,
  windows
}: {
  sessionId: SessionId
  row: ConnectorView
  configDir: string | null
  account: string | null
  codex: boolean
  windows?: boolean
}): React.JSX.Element | null {
  const hint = connectorHint(row, configDir, account, codex, windows)
  if (hint === null) return null
  if (typeof hint === 'string') return <p className="cn-hint">{hint}</p>
  return (
    <div className="cn-hint">
      <p>{hint.text}</p>
      <CopyLoginButton className="po-button" run={() => api.panel.copyLoginCommands(sessionId, row.name)} />
    </div>
  )
}

/**
 * The Connectors section (slice 17c): the state of the session's MCP servers, a Reconnect where it helps, a hint for a server that asks for a
 * login. Refreshes with Context, after each action, and every 5 s (at most 12 times) while a row is connecting.
 */
export function Connectors({ sessionId, configDir, account = null, codex = false, onSignIn }: Props): React.JSX.Element {
  const [rows, setRows] = useState<ConnectorView[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [showAll, setShowAll] = useState(false)
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const [rowErrors, setRowErrors] = useState<Readonly<Record<string, string>>>({})
  const latest = useRef(0)

  const load = useCallback((): void => {
    const token = ++latest.current
    void api.panel
      .connectors(sessionId)
      .then((next) => {
        if (token !== latest.current) return
        setRows(sortConnectors(next))
        setError(null)
      })
      .catch((e) => {
        if (token === latest.current) setError(errorText(e))
      })
  }, [sessionId])
  useOverviewRefresh(sessionId, load, ['turn_result', 'compacted'])

  const anyPending = rows?.some((row) => row.state === 'pending') ?? false
  const polls = useRef(0)
  useEffect(() => {
    if (!anyPending) {
      polls.current = 0
      return
    }
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return
      if (polls.current >= POLL_MAX) {
        clearInterval(timer)
        return
      }
      polls.current += 1
      load()
    }, POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [anyPending, load])

  const reconnect = (name: string): void => {
    setBusy((current) => new Set(current).add(name))
    setRowErrors(({ [name]: _gone, ...rest }) => rest)
    void api.panel
      .reconnect(sessionId, name)
      .catch((e) => setRowErrors((current) => ({ ...current, [name]: errorText(e) })))
      .finally(() => {
        setBusy((current) => {
          const next = new Set(current)
          next.delete(name)
          return next
        })
        load()
      })
  }

  const shown = rows === null ? [] : showAll ? rows : rows.slice(0, CONNECTOR_ROWS_SHOWN)
  return (
    <details open className="po-section">
      <summary>Connectors</summary>
      {rows === null && !error && <div className="cn-empty">Loading…</div>}
      {error && <div className="po-error">{error}</div>}
      {rows !== null && rows.length === 0 && <div className="cn-empty">No MCP servers.</div>}
      <ul className="cn-list">
        {shown.map((row) => {
          const expanded = open.has(row.name)
          return (
            <li key={row.name} className={`cn-row ${row.state}`} data-connector={row.name}>
              <div className="cn-line">
                <button
                  type="button"
                  className="cn-main"
                  aria-expanded={expanded}
                  onClick={() =>
                    setOpen((current) => {
                      const next = new Set(current)
                      if (!next.delete(row.name)) next.add(row.name)
                      return next
                    })
                  }
                >
                  <span className={`cn-dot ${row.state}`} aria-hidden="true" />
                  <span className="cn-name" title={row.name}>
                    {row.name}
                  </span>
                  <span className="cn-state">{STATE_LABEL[row.state]}</span>
                </button>
                {!codex && isClaudeAiLogin(row) && (
                  // window.open never makes an app window: guardWebContents hands http(s) to the system browser.
                  <button type="button" className="po-button" onClick={() => window.open(CLAUDE_AI_CONNECTORS_URL, '_blank')}>
                    Open claude.ai
                  </button>
                )}
                {onSignIn !== undefined && canSignIn(row, codex) && (
                  <button type="button" className="po-button" onClick={() => onSignIn()}>
                    Sign in
                  </button>
                )}
                {canReconnect(row, codex) && (
                  <button type="button" className="po-button" disabled={busy.has(row.name)} onClick={() => reconnect(row.name)}>
                    Reconnect
                  </button>
                )}
              </div>
              {rowErrors[row.name] && <div className="po-error">{rowErrors[row.name]}</div>}
              <ConnectorHint sessionId={sessionId} row={row} configDir={configDir} account={account} codex={codex} />
              {expanded && (
                <div className="cn-detail">
                  {row.source && <div className="cn-source">Source: {row.source}</div>}
                  {row.error && <div className="po-error">{row.error}</div>}
                  {row.tools.length > 0 ? (
                    <ul className="cn-tools">
                      {row.tools.map((tool) => (
                        <li key={tool}>{tool}</li>
                      ))}
                    </ul>
                  ) : (
                    <div className="cn-empty">No tools listed.</div>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {rows !== null && rows.length > CONNECTOR_ROWS_SHOWN && (
        <button type="button" className="cn-more" onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Show fewer' : `Show more (${rows.length - CONNECTOR_ROWS_SHOWN})`}
        </button>
      )}
    </details>
  )
}
