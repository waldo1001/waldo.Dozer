import { useCallback, useEffect, useRef, useState } from 'react'
import type { CodexMode, CopilotMode, SessionId } from '../../../../shared/contracts'
import { UiIcon } from '../../icons/UiIcon'
import { api } from '../../lib/api'
import { projectName } from '../../overview/sessionTree'
import { offTitle } from '../../remote/remoteModel'
import { useRemote } from '../../remote/useRemote'
import { CodexModelLine } from './CodexOverview'
import { Connectors } from './Connectors'
import { Context } from './Context'
import { CopilotModelLine } from './CopilotOverview'
import '../../chat/codex/codex.css'
import '../../chat/copilot/copilot.css'

export interface OverviewTabProps {
  sessionId: SessionId
  projectPath: string
  profileName: string
  accountLabel: string
  /** The account's last known login email, named in the claude.ai connector hint; `null` when unknown. */
  accountEmail?: string | null
  /** Slice 17c: the account's config dir, for the commands under a `needs-auth` row; null when the account is unknown. */
  accountConfigDir: string | null
  /** Slice 45b (B16): a chat has no folder; Environment is not drawn and the environment is not asked for. */
  chat?: boolean
  /** Slice 76b: a Codex session or chat: the same sections, Connectors without Reconnect, and the model line in Environment. */
  codex?: boolean
  /** Slice 76b (B4.2, P8): the Codex session's model, effort and mode for the Environment line; null = the defaults. */
  codexModel?: string | null
  codexEffort?: string | null
  codexMode?: CodexMode | null
  /** Slice 81b (B5.2): a Copilot session or chat: the same sections, Connectors without Reconnect, and the model line in Environment. */
  copilot?: boolean
  /** Slice 81b (B5.2, P11): the Copilot session's model, effort and mode for the Environment line; null = the defaults. */
  copilotModel?: string | null
  copilotEffort?: string | null
  copilotMode?: CopilotMode | null
  /** Slice 96 (B6.1): the Sign in button of a Connectors row; given only for a Claude session with a terminal. */
  onSignIn?: () => void
}

const message = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

/**
 * Slice 17b: the Overview tab (a Codex session too, slice 76b): Environment (folder, branch, profile, account), then slice 17c's Context and Connectors, each a `<details open>`. The branch is read again each time the tab is shown (it mounts) and after every turn.
 */
function ClaudeOverviewTab({ sessionId, projectPath, profileName, accountLabel, accountEmail = null, accountConfigDir, chat = false, codex = false, codexModel, codexEffort, codexMode, copilot = false, copilotModel, copilotEffort, copilotMode, onSignIn }: OverviewTabProps): React.JSX.Element {
  const [branch, setBranch] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Slice 122e (P22): Show in Finder and Open in VS Code cannot work while the window shows a host.
  const offText = offTitle(useRemote().status)
  const latest = useRef(0)

  const load = useCallback((): void => {
    if (chat) return
    const token = ++latest.current
    void api.panel
      .environment(sessionId)
      .then((env) => {
        if (token === latest.current) setBranch(env.branch)
      })
      .catch(() => {
        if (token === latest.current) setBranch(null)
      })
  }, [sessionId, chat])

  useEffect(() => {
    load()
    const off = api.on('session:event', ({ sessionId: id, event }) => {
      if (id === sessionId && event.type === 'turn_result') load()
    })
    return () => {
      latest.current++
      off()
    }
  }, [sessionId, load])

  return (
    <div className="panel-overview">
      {!chat && (
        <details open className="po-section">
          <summary>Environment</summary>
          <dl className="po-env">
            <dt>Folder</dt>
            <dd>
              <span className="po-value" title={projectPath}>
                {projectName(projectPath)}
              </span>
              <button
                className="po-button icon"
                aria-label="Show in Finder"
                title={offText ?? 'Show in Finder'}
                disabled={offText !== null}
                onClick={() => {
                  setError(null)
                  void api.files.reveal(sessionId, projectPath).catch((e) => setError(message(e)))
                }}
              >
                <UiIcon name="reveal" />
              </button>
              <button
                className="po-button icon"
                aria-label="Open this folder in VS Code"
                title={offText ?? 'Open this folder in VS Code'}
                disabled={offText !== null}
                onClick={() => {
                  setError(null)
                  void api.files.openInVsCode(sessionId).catch((e) => setError(message(e)))
                }}
              >
                <UiIcon name="vscode" />
              </button>
            </dd>
            {branch !== null && (
              <>
                <dt>Branch</dt>
                <dd>
                  <span className="po-value">{branch}</span>
                </dd>
              </>
            )}
            <dt>Profile</dt>
            <dd>
              <span className="po-value">{profileName}</span>
            </dd>
            <dt>Account</dt>
            <dd>
              <span className="po-value">{accountLabel}</span>
            </dd>
          </dl>
          {codex && <CodexModelLine model={codexModel} effort={codexEffort} mode={codexMode} />}
          {copilot && <CopilotModelLine model={copilotModel} effort={copilotEffort} mode={copilotMode} />}
          {error && <div className="po-error">{error}</div>}
        </details>
      )}
      <Context sessionId={sessionId} />
      <Connectors sessionId={sessionId} configDir={accountConfigDir} account={accountEmail} codex={codex || copilot} onSignIn={onSignIn} />
    </div>
  )
}

/** The Overview tab of the right panel; a Codex or Copilot session or chat gets the same sections (slice 76b, B4.2; slice 81b, B5.2). */
export function OverviewTab(props: OverviewTabProps): React.JSX.Element {
  return <ClaudeOverviewTab {...props} />
}
