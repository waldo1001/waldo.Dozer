import type { ContextUsageView } from '../../../../shared/contracts'
import { contextColor } from './contextColors'
import { creditsLine } from './CopilotOverview'
import { formatTokens } from './ContextFormat'
import './Context.css'

const asOf = (at: string): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

type Row = ContextUsageView['categories'][number]

/** The body of the section, pure so a test can render it. `null`: no process has answered yet. */
export function ContextView({ view }: { view: ContextUsageView | null }): React.JSX.Element {
  if (view === null) return <div className="ctx-empty">Starts with the first message</div>
  const over = view.totalTokens > view.maxTokens
  const inBar = view.categories.filter((row) => row.kind === 'used' || row.kind === 'buffer')
  const free = view.categories.filter((row) => row.kind === 'free')
  const deferred = view.categories.filter((row) => row.kind === 'deferred')
  // Over the window the bar is full and each row takes its share of the total; otherwise a share of the window, and `free` is the empty remainder.
  const scale = over ? view.totalTokens : view.maxTokens
  const share = (tokens: number): string => `${Math.min(100, (tokens / Math.max(1, scale)) * 100).toFixed(2)}%`
  const legend = (row: Row, key: number, dash = false): React.JSX.Element => (
    <li key={key} className="ctx-row" data-ctx-id={row.id ?? ''}>
      <span className="ctx-dot" style={{ background: contextColor(row.id) }} aria-hidden="true" />
      <span className="ctx-name">{row.name}</span>
      <span className="ctx-tokens">{formatTokens(row.tokens)}</span>
      <span className="ctx-share">{dash ? '—' : `${((row.tokens / Math.max(1, view.maxTokens)) * 100).toFixed(1)}%`}</span>
    </li>
  )
  return (
    <div className="ctx">
      <div className="ctx-head">
        <span>{Math.round(view.percentage)}% used</span>
        <span className="ctx-total">
          {formatTokens(view.totalTokens)} / {formatTokens(view.maxTokens)}
        </span>
      </div>
      {over && <div className="ctx-warn">over the window by {formatTokens(view.totalTokens - view.maxTokens)}</div>}
      <div className={`ctx-bar${over ? ' ctx-over' : ''}`} role="img" aria-label={`${Math.round(view.percentage)}% of the context window used`}>
        {inBar.map((row, index) => (
          <span key={index} className="ctx-seg" style={{ width: share(row.tokens), background: over ? undefined : contextColor(row.id) }} />
        ))}
      </div>
      {!view.live && <div className="ctx-note">as of {asOf(view.at)}</div>}
      <ul className="ctx-legend">
        {inBar.map((row, index) => legend(row, index))}
        {free.map((row, index) => legend(row, 1000 + index))}
      </ul>
      {deferred.length > 0 && (
        <>
          <div className="ctx-divider">Not in the window</div>
          <ul className="ctx-legend">{deferred.map((row, index) => legend(row, 2000 + index, true))}</ul>
        </>
      )}
      {view.untilAutoCompact !== null && <div className="ctx-foot">{formatTokens(view.untilAutoCompact)} until auto-compact</div>}
      {typeof view.aiCreditsUsed === 'number' && <div className="ctx-foot">{creditsLine(view.aiCreditsUsed)}</div>}
      {view.mcpTools.length > 0 && (
        <details className="ctx-more">
          <summary>MCP tools</summary>
          <ul className="ctx-legend">
            {view.mcpTools.map((server) => (
              <li key={server.serverName} className="ctx-row">
                <span className="ctx-name">{server.serverName}</span>
                <span className="ctx-tokens">{server.count === 1 ? '1 tool' : `${server.count} tools`}</span>
                <span className="ctx-share">{formatTokens(server.tokens)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {view.memoryFiles.length > 0 && (
        <details className="ctx-more">
          <summary>Memory files</summary>
          <ul className="ctx-legend">
            {view.memoryFiles.map((file) => (
              <li key={file.path} className="ctx-row">
                <span className="ctx-name" title={file.path}>
                  {file.path}
                </span>
                <span className="ctx-tokens">{formatTokens(file.tokens)}</span>
                <span className="ctx-share">{file.type}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
