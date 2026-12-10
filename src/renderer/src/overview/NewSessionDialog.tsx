import { useEffect, useMemo, useRef, useState } from 'react'
import type { Account, AccountStatus, Profile, SessionSummary } from '../../../shared/contracts'
import { accountOfProfile } from '../accounts/labels'
import { sessionOption } from '../accounts/provider'
import { api } from '../lib/api'
import { isAbsoluteFolder, isPinned, pinActionOnStart, pinnedFor } from './pinDefault'
import { chooseFolder, chooseProfile, initialPrefill, reconcileProfile } from './prefill'
import { RemoteFolderPicker } from '../remote/RemoteFolderPicker'
import { pickerStart } from '../remote/folderPickerModel'
import { useRemote } from '../remote/useRemote'
import { projectName } from './sessionTree'

export interface NewSessionDialogProps {
  /** Profiles that can start a session: live, on a live account (`startableProfiles`). */
  profiles: Profile[]
  accounts: Account[]
  authByAccount: Record<string, AccountStatus>
  initialProfileId?: string
  /** Decision 77: opened from a space's "+", the folder is prefilled. */
  initialProjectPath?: string
  /** Decision 77: space path -> the profile last used there; chosen folders preselect it. */
  rememberedProfiles?: Record<string, string | null>
  /** Decision 88: space path -> the pinned default profile; it wins over the remembered one and feeds the "Make this the default" box. */
  pinnedProfiles?: Record<string, string | null>
  onStarted(summary: SessionSummary): void
  onClose(): void
}

/** Profile and project folder (recent list, typed path or picker). Decision 76: Start opens an empty chat; the first prompt is typed there. */
export function NewSessionDialog({ profiles, accounts, authByAccount, initialProfileId, initialProjectPath, rememberedProfiles = {}, pinnedProfiles = {}, onStarted, onClose }: NewSessionDialogProps): React.JSX.Element {
  const live = profiles
  // Slice 68c (B12.1; slice 74c: Copilot too): a profile on a Codex or Copilot account is listed and startable like any other.
  const optionOf = (p: Profile): { text: string; disabled: boolean } => {
    const account = accountOfProfile(p, accounts)
    return sessionOption(p, account, authByAccount[account?.id ?? ''])
  }
  const startableIds = useMemo(() => live.filter((p) => !optionOf(p).disabled).map((p) => p.id), [live, accounts])
  const context = useMemo(() => ({ startableIds, remembered: rememberedProfiles, pinned: pinnedProfiles }), [startableIds, rememberedProfiles, pinnedProfiles])
  const [prefill, setPrefill] = useState(() => initialPrefill({ ...context, initialProfileId, initialProjectPath }))
  const { profileId, projectPath } = prefill
  const setProfileId = (id: string): void => setPrefill((current) => chooseProfile(current, id))
  const setProjectPath = (path: string): void => setPrefill((current) => chooseFolder(current, path, context))
  const folder = projectPath.trim()
  const pin = pinnedFor(folder, pinnedProfiles)
  const [pinChecked, setPinChecked] = useState(() => isPinned(profileId, pin))
  // Keyed on three strings, not on the map: a spaces refresh must not reset a toggle, a profile or folder change must (decision 88, B11/B14).
  useEffect(() => {
    setPinChecked(isPinned(profileId, pin))
  }, [profileId, pin, folder])
  const [recent, setRecent] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Slice 122e (B5.1): while the window shows a host, Browse… lists the host's folders inside this dialog.
  const { status: remoteStatus } = useRemote()
  const [browsing, setBrowsing] = useState(false)

  useEffect(() => {
    void api.sessions.recentProjects().then((paths) => {
      setRecent(paths)
      setPrefill((current) => (current.projectPath || !paths[0] ? current : chooseFolder(current, paths[0], context)))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The profile list can arrive or refresh after the dialog opened: keep the selection valid so Start does not stay disabled.
  useEffect(() => {
    setPrefill((current) => reconcileProfile(current, context))
  }, [context])

  const profile = live.find((p) => p.id === profileId && startableIds.includes(p.id))
  const canPin = profile !== undefined && isAbsoluteFolder(folder)
  const ready = canPin && !busy

  // Slice 157 (P4): Start gets the focus once per dialog, so Enter starts the session. A disabled button cannot take focus, hence the wait for `ready`.
  const startRef = useRef<HTMLButtonElement>(null)
  const startFocused = useRef(false)
  useEffect(() => {
    if (startFocused.current) return
    if (!ready || browsing) return
    startFocused.current = true
    const form = startRef.current?.form
    // The user already moved the focus into the form: leave it there.
    if (form && document.activeElement !== null && form.contains(document.activeElement)) return
    startRef.current?.focus()
  }, [ready, browsing])

  async function submit(): Promise<void> {
    if (!ready) return
    setBusy(true)
    setError(null)
    try {
      const action = pinActionOnStart({ checked: pinChecked, selectedProfileId: profileId, pinnedProfileId: pin })
      const summary = await api.sessions.start({ profileId, projectPath: projectPath.trim() })
      // Only after a successful start; a failing pin call is ignored (the session runs, the sidebar shows the true pin).
      if (action.kind !== 'none') {
        await api.sessions.setSpaceDefaultProfile(projectPath.trim(), action.kind === 'set' ? action.profileId : null).catch(() => undefined)
      }
      onStarted(summary)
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
        {browsing ? (
          <RemoteFolderPicker
            start={pickerStart(projectPath)}
            onChoose={(path) => {
              setProjectPath(path)
              setBrowsing(false)
            }}
            onCancel={() => setBrowsing(false)}
          />
        ) : (
          <>
            <label className="ns-field">
              <span>Profile</span>
              <select value={profileId} onChange={(e) => setProfileId(e.target.value)}>
                {live.map((p) => {
                  const option = optionOf(p)
                  return (
                    <option key={p.id} value={p.id} disabled={option.disabled}>
                      {option.text}
                    </option>
                  )
                })}
              </select>
            </label>
            <div className="ns-field">
              <span>Project folder</span>
              <div className="ns-path">
                <input value={projectPath} placeholder="/Users/you/project" onChange={(e) => setProjectPath(e.target.value)} />
                <button
                  type="button"
                  className="ov-button"
                  onClick={() => {
                    if (remoteStatus.showsHost) {
                      setBrowsing(true)
                      return
                    }
                    void api.sessions.pickFolder().then((picked) => {
                      if (picked) setProjectPath(picked)
                    })
                  }}
                >
                  Browse…
                </button>
              </div>
              {recent.length > 0 && (
                <div className="ns-recent">
                  {recent.map((path) => (
                    <button type="button" key={path} className={`ns-chip${path === projectPath ? ' active' : ''}`} title={path} onClick={() => setProjectPath(path)}>
                      {projectName(path)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <label className="ns-check">
              <input type="checkbox" checked={pinChecked} disabled={!canPin} onChange={(e) => setPinChecked(e.target.checked)} />
              <span>Make this the default for this folder</span>
            </label>
          </>
        )}
        {live.length === 0 && <p className="ns-error">There is no profile to start a session on yet. Add an account and create a profile on it first.</p>}
        {error && <p className="ns-error">{error}</p>}
        {!browsing && (
          <div className="ov-actions">
            <button type="button" className="ov-button" onClick={onClose}>
              Cancel
            </button>
            <button ref={startRef} type="submit" className="ov-button primary" disabled={!ready}>
              {busy ? 'Starting…' : 'Start'}
            </button>
          </div>
        )}
      </form>
    </div>
  )
}
