import { useState } from 'react'
import type { Account } from '../../../shared/contracts'
import { toolCardHead } from '../chat/toolCardHead'
import { friendlyError } from '../shell/errors'

/** Slice 111 (B12, P10): the literal texts of the card. */
export const ALWAYS_ALLOWED_TITLE = 'Always allowed tools'
export const ALWAYS_ALLOWED_HINT = 'Connector tools that sessions and chats on this account use without asking. Remove one and it asks again on its next use.'
export const alwaysAllowedEmpty = (label: string): string => `None yet. Use "Always allow on ${label}" on a permission card to add one.`

interface ViewProps {
  account: Pick<Account, 'label' | 'alwaysAllowedTools'>
  /** The tool whose Remove call is running: that row's button is disabled. */
  busyTool: string | null
  error: string | null
  onRemove(toolName: string): void
}

/** The pure card: the connector tools of one account that never ask, sorted by raw name A-Z. */
export function AlwaysAllowedCardView({ account, busyTool, error, onRemove }: ViewProps): React.JSX.Element {
  const tools = [...(account.alwaysAllowedTools ?? [])].sort((a, b) => a.localeCompare(b))
  return (
    <section className="card" aria-label={ALWAYS_ALLOWED_TITLE}>
      <div className="card-head">
        <div>
          <h3>{ALWAYS_ALLOWED_TITLE}</h3>
          <p className="muted small">{ALWAYS_ALLOWED_HINT}</p>
        </div>
      </div>
      {tools.length === 0 ? (
        <p className="muted">{alwaysAllowedEmpty(account.label)}</p>
      ) : (
        <ul className="attached-list">
          {tools.map((tool) => (
            <li key={tool} className="mcp-row ext-row">
              <span>
                <span>{toolCardHead(tool, {}).name}</span>
                <br />
                <code className="muted small">{tool}</code>
              </span>
              <span className="ext-actions">
                <button type="button" className="button" disabled={busyTool === tool} onClick={() => onRemove(tool)}>
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}

/** Removes a tool (instant, P11) and refreshes the screen's accounts; resolves to the error text to show, or null. */
export async function applyRemoveAlwaysAllowed(
  accountId: string,
  toolName: string,
  remove: (id: string, toolName: string) => Promise<unknown>,
  refresh: () => Promise<unknown>
): Promise<string | null> {
  try {
    await remove(accountId, toolName)
    await refresh()
    return null
  } catch (e) {
    return friendlyError(e)
  }
}

interface CardProps {
  account: Account
  /** `api.accounts.removeAlwaysAllowedTool`, passed in by the account screen so this file stays free of the window bridge. */
  remove: (id: string, toolName: string) => Promise<unknown>
  /** The shell's refresh, to show the stored list again. */
  refresh: () => Promise<unknown>
}

export function AlwaysAllowedCard({ account, remove, refresh }: CardProps): React.JSX.Element {
  const [busyTool, setBusyTool] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function onRemove(toolName: string): Promise<void> {
    setBusyTool(toolName)
    setError(null)
    setError(await applyRemoveAlwaysAllowed(account.id, toolName, remove, refresh))
    setBusyTool(null)
  }

  return <AlwaysAllowedCardView account={account} busyTool={busyTool} error={error} onRemove={(tool) => void onRemove(tool)} />
}
