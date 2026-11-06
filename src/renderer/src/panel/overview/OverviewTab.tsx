import { useCallback, useEffect, useRef, useState } from 'react'
import type { SessionId } from '../../../../shared/contracts'
import { api } from '../../lib/api'
import { projectName } from '../../overview/sessionTree'

export interface OverviewTabProps {
  sessionId: SessionId
  projectPath: string
  profileName: string
  accountLabel: string
}

const message = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

/**
 * Slice 17b: the Overview tab. Today only the Environment section (folder, branch, profile, account); slice 17c adds Context, Connectors and
 * Tasks as further `<details>` sections. The branch is read again each time the tab is shown (it mounts) and after every turn.
 */
export function OverviewTab({ sessionId, projectPath, profileName, accountLabel }: OverviewTabProps): React.JSX.Element {
  const [branch, setBranch] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(0)

  const load = useCallback((): void => {
    const token = ++latest.current
    void api.panel
      .environment(sessionId)
      .then((env) => {
        if (token === latest.current) setBranch(env.branch)
      })
      .catch(() => {
        if (token === latest.current) setBranch(null)
      })
  }, [sessionId])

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
    </div>
  )
}
