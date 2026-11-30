import { useEffect, useRef, useState } from 'react'
import { draftStore } from '../chat/drafts'
import { useOverview } from '../overview/OverviewProvider'
import { useShell } from '../shell/ShellProvider'
import { localWaitingText, switchConfirmText, switchErrorLine, switchMenu, switchNeedsConfirm, switchPickIsNoop, switchRowText, switchVisible } from './remoteModel'
import { errorText, useRemote } from './useRemote'
import './remote.css'

/**
 * Slice 122d (B3.10, P21): the row at the top of the sidebar that says which Mac this window shows and switches it. A switch reloads
 * the window, so it asks first when a draft holds text (P17).
 */
export function HostSwitch(): React.JSX.Element | null {
  const { status, hosts, choose } = useRemote()
  const { select } = useShell()
  const { listLoaded, loadError, reloadOverview } = useOverview()
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState<{ id: string | null; label: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (root.current && !root.current.contains(e.target as Node)) {
        setOpen(false)
        setConfirm(null)
      }
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])
  if (!switchVisible(hosts, status)) return null

  const go = (id: string | null): void => {
    setOpen(false)
    setConfirm(null)
    setError(null)
    choose(id).catch((e: unknown) => setError(errorText(e)))
  }
  const pick = (item: { id: string | null; label: string; checked: boolean }): void => {
    if (switchPickIsNoop(status, item)) {
      setOpen(false)
      return
    }
    if (switchNeedsConfirm(status, item, draftStore.hasText())) setConfirm({ id: item.id, label: item.label })
    else go(item.id)
  }
  const second = switchErrorLine(status) ?? error
  // B6.7 (P16): while the window shows a host, this Mac's own sessions that need the user say so; a click is the choice `This Mac`.
  const local = status.showsHost ? localWaitingText(status.localWaiting) : null
  const goLocal = (): void => {
    const item = switchMenu(hosts, status)[0]!
    if (switchNeedsConfirm(status, item, draftStore.hasText())) {
      setOpen(true)
      setConfirm({ id: null, label: item.label })
    } else go(null)
  }
  // Slice 126b (P5, P7): while the window shows a host, the first list is either on its way or failed.
  const hostName = status.name ?? 'the host'
  const loading = status.showsHost && !listLoaded && loadError === null ? `Loading sessions of ${hostName}…` : null
  const loadFailed = status.showsHost && loadError !== null ? `Could not load the sessions of ${hostName}: ${loadError}` : null
  return (
    <div className="host-switch" ref={root}>
      <button className={status.showsHost ? 'host-switch-row on-host' : 'host-switch-row'} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} title={status.detail ?? undefined}>
        <span className="host-switch-text">{switchRowText(status)}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {second ? <p className="host-switch-error">{second}</p> : null}
      {loading ? <p className="host-switch-error">{loading}</p> : null}
      {loadFailed ? (
        <>
          <p className="host-switch-error">{loadFailed}</p>
          <button className="host-switch-retry" onClick={reloadOverview}>
            Try again
          </button>
        </>
      ) : null}
      {local ? (
        <button className="host-switch-local" onClick={goLocal}>
          {local}
        </button>
      ) : null}
      {open ? (
        <div className="host-switch-menu" role="menu">
          {confirm ? (
            <div className="host-switch-confirm">
              <p>{switchConfirmText(confirm.id === null ? null : confirm.label)}</p>
              <div className="card-actions">
                <button onClick={() => go(confirm.id)}>Switch</button>
                <button onClick={() => setConfirm(null)}>Cancel</button>
              </div>
            </div>
          ) : (
            <>
              {switchMenu(hosts, status).map((item) => (
                <button key={item.id ?? 'this-mac'} role="menuitemradio" aria-checked={item.checked} className="host-switch-item" onClick={() => pick(item)}>
                  <span className="host-switch-check">{item.checked ? '✓' : ''}</span>
                  {item.label}
                </button>
              ))}
              <div className="host-switch-separator" role="separator" />
              <button
                role="menuitem"
                className="host-switch-item"
                onClick={() => {
                  setOpen(false)
                  select({ kind: 'settings' })
                }}
              >
                <span className="host-switch-check" />
                Manage hosts…
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}
