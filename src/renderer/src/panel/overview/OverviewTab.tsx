import { useCallback, useEffect, useRef, useState } from 'react'
import type { SessionId } from '../../../../shared/contracts'
import { api } from '../../lib/api'
import { projectName } from '../../overview/sessionTree'
import { Connectors } from './Connectors'
import { Context } from './Context'
import { Tasks } from './Tasks'

export interface OverviewTabProps {
  sessionId: SessionId
  projectPath: string
  profileName: string
  accountLabel: string
  /** Slice 17c: the account's config dir, for the commands under a `needs-auth` row; null when the account is unknown. */
  accountConfigDir: string | null
  /** Slice 17c (T12): shows the tool card of a task in the chat of this pane; false when there is no such card. */
  onJumpToTool: (toolUseId: string) => boolean
  /** Slice 45b (B16): a chat has no folder or tasks; Environment and Tasks are not drawn and the environment is not asked for. */
  chat?: boolean
}

const message = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

/**
 * Slice 17b: the Overview tab: Environment (folder, branch, profile, account), then slice 17c's Context, Connectors and Tasks, each a `<details open>`. The branch is read again each time the tab is shown (it mounts) and after every turn.
 */
export function OverviewTab({ sessionId, projectPath, profileName, accountLabel, accountConfigDir, onJumpToTool, chat = false }: OverviewTabProps): React.JSX.Element {
  const [branch, setBranch] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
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
                className="po-button"
                onClick={() => {
                  setError(null)
                  void api.files.reveal(sessionId, projectPath).catch((e) => setError(message(e)))
                }}
              >
                Reveal
              </button>
              <button
                className="po-button"
                title="Open this folder in VS Code"
                onClick={() => {
                  setError(null)
                  void api.files.openInVsCode(sessionId).catch((e) => setError(message(e)))
                }}
              >
                VS Code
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
          {error && <div className="po-error">{error}</div>}
        </details>
      )}
      <Context sessionId={sessionId} />
      <Connectors sessionId={sessionId} configDir={accountConfigDir} />
      {!chat && <Tasks sessionId={sessionId} onJumpToTool={onJumpToTool} />}
    </div>
  )
}
