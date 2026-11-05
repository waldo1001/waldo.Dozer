import { useEffect, useRef, useState } from 'react'
import type { Account, AccountStatus, Profile, SessionSummary } from '../../../shared/contracts'
import { accountOfProfile, profileRowLabel } from '../accounts/labels'
import { api } from '../lib/api'
import { projectName } from './sessionTree'

export interface NewSessionDialogProps {
  /** Profiles that can start a session: live, on a live account (`startableProfiles`). */
  profiles: Profile[]
  accounts: Account[]
  authByAccount: Record<string, AccountStatus>
  initialProfileId?: string
  onStarted(summary: SessionSummary): void
  onClose(): void
}

/** Profile, project folder (recent list, typed path or picker) and the first message that starts the turn. */
export function NewSessionDialog({ profiles, accounts, authByAccount, initialProfileId, onStarted, onClose }: NewSessionDialogProps): React.JSX.Element {
  const live = profiles
  const [profileId, setProfileId] = useState(live.find((p) => p.id === initialProfileId)?.id ?? live[0]?.id ?? '')
  const [projectPath, setProjectPath] = useState('')
  const [firstMessage, setFirstMessage] = useState('')
  const [recent, setRecent] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const message = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    void api.sessions.recentProjects().then((paths) => {
      setRecent(paths)
      setProjectPath((current) => current || paths[0] || '')
    })
  }, [])

  const profile = live.find((p) => p.id === profileId)
  const optionText = (p: Profile): string => {
    const account = accountOfProfile(p, accounts)
    const needsLogin = account !== undefined && (authByAccount[account.id]?.state ?? account.lastAuthState) === 'needs_login'
    return `${profileRowLabel(p, account, authByAccount[account?.id ?? ''])}${needsLogin ? ' (needs login)' : ''}`
  }
  const ready = profile !== undefined && projectPath.trim().startsWith('/') && firstMessage.trim().length > 0 && !busy

  async function submit(): Promise<void> {
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      onStarted(await api.sessions.start({ profileId, projectPath: projectPath.trim(), firstMessage: firstMessage.trim() }))
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
      setBusy(false)
    }
  }

  return (
    <div className="ov-overlay" onMouseDown={onClose}>
      <form
        className="ov-dialog new-session"
        aria-label="New session"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
        }}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <h2>New session</h2>
        <label className="ns-field">
          <span>Profile</span>
          <select value={profileId} onChange={(e) => setProfileId(e.target.value)}>
            {live.map((p) => (
              <option key={p.id} value={p.id}>
                {optionText(p)}
              </option>
            ))}
          </select>
        </label>
        <div className="ns-field">
          <span>Project folder</span>
          <div className="ns-path">
            <input value={projectPath} placeholder="/Users/you/project" onChange={(e) => setProjectPath(e.target.value)} />
            <button
              type="button"
              className="ov-button"
              onClick={() =>
                void api.sessions.pickFolder().then((picked) => {
                  if (picked) setProjectPath(picked)
                })
              }
            >
              Browse…
            </button>
          </div>
          {recent.length > 0 && (
            <div className="ns-recent">
              {recent.map((path) => (
                <button type="button" key={path} className={`ns-chip${path === projectPath ? ' active' : ''}`} title={path} onClick={() => { setProjectPath(path); message.current?.focus() }}>
                  {projectName(path)}
                </button>
              ))}
            </div>
          )}
        </div>
        <label className="ns-field">
          <span>First message</span>
          <textarea ref={message} rows={4} value={firstMessage} placeholder="What should Claude do?" onChange={(e) => setFirstMessage(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit() } }} />
        </label>
        {live.length === 0 && <p className="ns-error">There is no profile to start a session on yet. Add an account and create a profile on it first.</p>}
        {error && <p className="ns-error">{error}</p>}
        <div className="ov-actions">
          <button type="button" className="ov-button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="ov-button primary" disabled={!ready}>
            {busy ? 'Starting…' : 'Start'}
          </button>
        </div>
      </form>
    </div>
  )
}
