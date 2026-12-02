import { useEffect, useMemo, useRef, useState } from 'react'
import type { Account, Profile, SessionSummary, Space } from '../../../shared/contracts'
import { api } from '../lib/api'
import { startableProfiles } from '../overview/profileFilters'
import { useShell } from '../shell/ShellProvider'
import { RemoteFolderPicker } from './RemoteFolderPicker'
import { openRemoteRow } from './inlineModel'
import { folderExistsOn, preselectProfile, resolveFolder } from './startOnHostModel'
import { errorText, useRemote } from './useRemote'
import { useSpaceLinks } from './useSpaceLinks'
import './remote.css'

type Phase = { kind: 'connecting' } | { kind: 'failed'; error: string } | { kind: 'ready' }

/**
 * Slice 135b (decisions 1567-1578): "New session on <Mac>…" from a local space. It holds a full connection to that Mac while it is open
 * (`remote.dialogOpen`) and gives it back when it closes (`remote.dialogEnd`). Start creates the session there and opens it inline, empty.
 */
export function StartOnHostDialog({ space, hostId, hostName, onClose }: { space: Space; hostId: string; hostName: string; onClose(): void }): React.JSX.Element {
  const { status } = useRemote()
  const { select } = useShell()
  const { links, refresh } = useSpaceLinks()
  const [phase, setPhase] = useState<Phase>({ kind: 'connecting' })
  const [miniSpaces, setMiniSpaces] = useState<Space[]>([])
  const [mini, setMini] = useState<{ profiles: Profile[]; accounts: Account[] }>({ profiles: [], accounts: [] })
  const [folder, setFolder] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [profileId, setProfileId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const linksRef = useRef(links)
  linksRef.current = links
  // FIX 1, 3, 4: refs, because the key listener and the effect cleanup must see the newest values.
  const busyRef = useRef(false)
  const endedRef = useRef(false)
  const mountedRef = useRef(true)
  /** Once `startOnHost` returned, the session exists: a retry only repeats the inline open, never creates a second session. */
  const startedRef = useRef<SessionSummary | null>(null)
  const closeRef = useRef<() => void>(() => undefined)
  const list = (path: string | null) => api.remote.hostFolders(hostId, path)

  const startable = useMemo(() => startableProfiles(mini.profiles, mini.accounts), [mini])

  useEffect(() => {
    let current = true
    mountedRef.current = true
    endedRef.current = false
    void (async () => {
      try {
        await api.remote.dialogOpen(hostId)
        const [spaces, profileData] = await Promise.all([api.remote.hostSpaces(hostId), api.remote.hostProfiles(hostId)])
        if (!current) return
        setMiniSpaces(spaces)
        setMini(profileData)
        const found = await resolveFolder(space, hostId, hostName, linksRef.current, spaces, folderExistsOn(list))
        if (!current) return
        if (found.kind === 'folder') setFolder(found.path)
        else {
          setNote(found.note)
          setPicking(true)
        }
        setPhase({ kind: 'ready' })
      } catch (caught) {
        if (current) setPhase({ kind: 'failed', error: errorText(caught) })
      }
    })()
    return () => {
      current = false
      mountedRef.current = false
      endDialog()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // FIX 2: Escape closes from anywhere while the dialog is open; nothing takes focus on mount (the menu item that opened it is gone).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // P3: the profile follows the folder (the Mac space's default, else its last used one, else none); a pick stays while the list still has it.
  useEffect(() => {
    setProfileId((now) => {
      const pre = folder === null ? null : preselectProfile(folder, miniSpaces, startable)
      if (pre !== null) return pre
      return startable.some((p) => p.id === now) ? now : ''
    })
  }, [folder, miniSpaces, startable])

  /** The one place that gives the full connection back, at most once per dialog. */
  function endDialog(): void {
    if (endedRef.current) return
    endedRef.current = true
    void api.remote.dialogEnd().catch(() => undefined)
  }

  /** FIX 1: while Start runs nothing closes the dialog: a close would drop the connection under the call. */
  function close(): void {
    if (busyRef.current) return
    onClose()
    endDialog()
  }
  closeRef.current = close

  const ready = phase.kind === 'ready' && !busy && folder !== null && startable.some((p) => p.id === profileId)

  async function start(): Promise<void> {
    if (!ready || folder === null) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      let summary = startedRef.current
      if (summary === null) {
        summary = await api.remote.startOnHost(hostId, { spacePath: space.path, profileId, projectPath: folder })
        startedRef.current = summary
      }
      if (!mountedRef.current) return
      await api.remote.setInline({ hostId, sessionId: summary.id })
      if (!mountedRef.current) return
      openRemoteRow({ hostId, sessionId: summary.id }, status, select)
      await refresh()
      busyRef.current = false
      onClose()
      endDialog()
    } catch (caught) {
      busyRef.current = false
      if (!mountedRef.current) return
      setError(errorText(caught))
      setBusy(false)
    }
  }

  return (
    <div className="ov-overlay" onMouseDown={close}>
      <form
        className="ov-dialog new-session"
        aria-label={`New session on ${hostName}`}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          void start()
        }}
      >
        <h2>{`New session on ${hostName}`}</h2>
        {phase.kind === 'connecting' && (
          <>
            <p className="soh-note">{`Connecting to ${hostName}…`}</p>
            <div className="ov-actions">
              <button type="button" className="ov-button" onClick={close}>
                Cancel
              </button>
            </div>
          </>
        )}
        {phase.kind === 'failed' && (
          <>
            <p className="ns-error">{phase.error}</p>
            <div className="ov-actions">
              <button type="button" className="ov-button" onClick={close}>
                Close
              </button>
            </div>
          </>
        )}
        {phase.kind === 'ready' && picking && (
          <>
            {note !== null && <p className="soh-note">{note}</p>}
            <RemoteFolderPicker
              start={folder}
              list={list}
              onChoose={(path) => {
                setFolder(path)
                setPicking(false)
              }}
              onCancel={() => {
                // Without a folder there is nothing to start on: cancelling the first pick closes the dialog.
                if (folder === null) close()
                else setPicking(false)
              }}
            />
          </>
        )}
        {phase.kind === 'ready' && !picking && (
          <>
            <div className="ns-field">
              <span>{`Folder on ${hostName}: ${folder ?? ''}`}</span>
              <button type="button" className="ov-button" onClick={() => setPicking(true)}>
                Change…
              </button>
            </div>
            {startable.length === 0 ? (
              <p className="ns-error">{`No profile on ${hostName} can start a session.`}</p>
            ) : (
              <label className="ns-field">
                <span>Profile</span>
                <select value={profileId} onChange={(e) => setProfileId(e.target.value)}>
                  <option value="" disabled>
                    Choose a profile
                  </option>
                  {startable.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="ov-actions">
              <button type="button" className="ov-button" disabled={busy} onClick={close}>
                Cancel
              </button>
              <button type="submit" className="ov-button primary" disabled={!ready}>
                {busy ? 'Starting…' : 'Start'}
              </button>
            </div>
            {error !== null && <p className="soh-note ns-error">{error}</p>}
          </>
        )}
      </form>
    </div>
  )
}
