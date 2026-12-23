import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SessionSummary } from '../../../shared/contracts'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { useSchedules } from '../schedules/useSchedules'
import { statusBadge, statusTitle } from '../overview/sessionTree'
import { useRemote } from '../remote/useRemote'
import { selectedRemoteOf } from '../remote/remoteSectionModel'
import { useSessionRowMenu } from '../sessionLinks/useSessionRowMenu'
import { useShell } from '../shell/ShellProvider'
import { ProfileIcon, SectionToggle } from '../shell/Sidebar'
import { archiveRouteOf, historyMarker } from '../spaces/model'
import { ActionIcon } from '../sidebarActions/ActionIcon'
import { chatRowTitle } from '../chats/model'
import { NewOperatorDialog } from './NewOperatorDialog'
import { OPERATOR_DONE_LIMIT, doneGroupOf, dozerChats, foldedKey, operatorEntries, parseFolded, serializeFolded, type OperatorEntry } from './model'
import { withReachAttention } from './reach/model'
import { RemoteOperatorRows, type RemoteOperatorRowsProps } from './remote/RemoteOperatorRows'
import { createRemoteStarter, remoteOperatorEntries } from './remote/model'
import { useRemoteOperators } from './remote/useRemoteOperators'
import { useOperators } from './useOperators'
import './operators.css'

function shortDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export interface OperatorsSectionViewProps {
  entries: OperatorEntry[]
  /** B10.3: the chats of the built-in operator Dozer. */
  dozer: ReturnType<typeof dozerChats>
  /** Slice 215b (B2.1): while the window shows another Mac the list is that Mac's: no built-in Dozer and no remote rows. */
  showsHost: boolean
  /** Slice 215b (B5): the operators of the other Macs, after the local ones; never shown while `showsHost`. */
  remote?: RemoteOperatorRowsProps
  /** The selected session (or the open history session), if any. */
  activeId: string | null
  /** The operator whose screen is open, if any. */
  activeOperatorId: string | null
  /** The operator ids whose row is folded. */
  folded: ReadonlySet<string>
  /** The operator ids whose Done group is open. */
  doneOpen: ReadonlySet<string>
  onToggleFold(operatorId: string): void
  /** Whether the Done group of Dozer is open. */
  dozerDoneOpen: boolean
  onToggleDone(operatorId: string): void
  onToggleDozerDone(): void
  /** B10.4: a click on the name `Dozer` opens its chat (`openAssistant()`). */
  onOpenDozer(): void
  onArchiveDozer(): void
  onNew(): void
  onNewConversation(operatorId: string): void
  onSettings(operatorId: string): void
  onSelect(sessionId: string): void
  onSelectDone(sessionId: string): void
  onArchive(entry: OperatorEntry): void
  onRowMenu?(event: React.MouseEvent, session: SessionSummary): void
  /** A failed `New conversation`, shown under the header. */
  notice?: string | null
}

/** The `New operator` glyph: a person with a plus, inline SVG like `ActionIcon`. */
function NewOperatorIcon(): React.JSX.Element {
  return (
    <svg className="action-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="6" cy="5" r="2.5" />
      <path d="M1.5 13.5c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4" />
      <path d="M13 3.5v4M11 5.5h4" />
    </svg>
  )
}

function glyphOf(name: string): string {
  return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(name.trim())][0]?.segment.toUpperCase() ?? '?'
}

/** B5.3 (P17): the number of waiting conversations, else a dot for unread, else nothing. It shows folded and unfolded. */
function Badge({ entry }: { entry: Pick<OperatorEntry, 'waiting' | 'unread'> }): React.JSX.Element | null {
  if (entry.waiting > 0) {
    return (
      <span className="section-count" title={`${entry.waiting} waiting`}>
        {entry.waiting}
      </span>
    )
  }
  return entry.unread ? <span className="panel-tab-dot" aria-label="Unread" /> : null
}

/** Slice 210b (B5.3): the Operators section as a view of its props (the container below holds the state and the calls). */
export function OperatorsSectionView({ entries, dozer, showsHost, activeId, activeOperatorId, folded, doneOpen, dozerDoneOpen, onToggleFold, onToggleDone, onToggleDozerDone, onOpenDozer, onArchiveDozer, onNew, onNewConversation, onSettings, onSelect, onSelectDone, onArchive, onRowMenu, notice, remote }: OperatorsSectionViewProps): React.JSX.Element | null {
  const { collapsedSections } = useShell()
  const remoteEntries = showsHost ? [] : (remote?.entries ?? [])
  const dozerBadge = { waiting: dozer.live.filter((s) => s.status === 'waiting').length, unread: dozer.live.some((s) => s.unread) }
  const dozerOpen = dozerDoneOpen
  return (
    <nav className="sp-section operators-section" aria-label="Operators">
      <div className="section-head">
        <SectionToggle id="operators" label="Operators" count={showsHost ? entries.length : entries.length + 1 + remoteEntries.length} />
        <button className="icon-button" onClick={onNew} title="New operator" aria-label="New operator">
          <NewOperatorIcon />
        </button>
      </div>
      {collapsedSections.has('operators') ? null : (
        <div id="section-operators">
          {notice ? (
            <p className="sidebar-note error" role="alert">
              {notice}
            </p>
          ) : null}
          {!showsHost && (
            <div className="sp-space op-dozer">
              <div className="sp-head" title="Dozer">
                <span className="op-dozer-pad" aria-hidden />
                <span className="sp-assistant-icon" aria-hidden>
                  <ActionIcon kind="assistant" />
                </span>
                <button type="button" className="sp-name op-name op-dozer-name" onClick={onOpenDozer} aria-label="Open Dozer">
                  <span className="sp-title">Dozer</span>
                </button>
                <Badge entry={dozerBadge} />
              </div>
              {dozer.live.map((s) => (
                <button key={s.id} className={`sp-session${s.id === activeId ? ' selected' : ''}`} onClick={() => onSelect(s.id)} onContextMenu={(e) => onRowMenu?.(e, s)} title={statusTitle(s)}>
                  <span className="tr-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>
                  <span className={`sp-session-title${s.unread ? ' unread' : ''}`}>{chatRowTitle(s)}</span>
                </button>
              ))}
              {dozer.done.length > 0 && (
                <>
                  <button className="sp-done-toggle" aria-expanded={dozerOpen} onClick={onToggleDozerDone}>
                    <span className="sp-caret" aria-hidden>
                      {dozerOpen ? '▾' : '▸'}
                    </span>
                    {`Done (${dozer.doneCount})`}
                  </button>
                  {dozerOpen &&
                    dozer.done.map((s) => (
                      <button key={s.id} className={`sp-session done${s.id === activeId ? ' selected' : ''}`} onClick={() => onSelectDone(s.id)} onContextMenu={(e) => onRowMenu?.(e, s)} title={statusTitle(s)}>
                        <span className="sp-session-title">{chatRowTitle(s)}</span>
                        {historyMarker(s) && (
                          <span className="sp-marker" title="From before Dozer or from outside it: opens read-only">
                            history
                          </span>
                        )}
                        <span className="sp-date">{shortDate(s.endedAt ?? s.startedAt)}</span>
                      </button>
                    ))}
                  {dozerOpen && dozer.doneCount > OPERATOR_DONE_LIMIT && (
                    <button className="sp-link" onClick={onArchiveDozer}>
                      {`Show all ${dozer.doneCount} in Archive`}
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          {entries.length === 0 && !showsHost && <p className="sidebar-note">Dozer is your first operator. Press + to make your own.</p>}
          {entries.map((entry) => {
            const { operator } = entry
            const isFolded = folded.has(operator.id)
            const open = doneOpen.has(operator.id)
            const tooltip = (s: SessionSummary): string => statusTitle(s)
            return (
              <div key={operator.id} className="sp-space">
                <div className={activeOperatorId === operator.id ? 'sp-head selected' : 'sp-head'} title={operator.homeKind === 'existing' ? operator.homePath : operator.name}>
                  <button className="sp-expand" aria-expanded={!isFolded} aria-label={isFolded ? `Expand ${operator.name}` : `Collapse ${operator.name}`} onClick={() => onToggleFold(operator.id)}>
                    <span className="sp-caret" aria-hidden>
                      {isFolded ? '▸' : '▾'}
                    </span>
                  </button>
                  <ProfileIcon profile={{ color: entry.color ?? '#8a8780', icon: entry.icon ?? glyphOf(operator.name), name: operator.name }} size={18} />
                  <div className="sp-name op-name" onClick={() => onToggleFold(operator.id)}>
                    <span className="sp-title">{operator.name}</span>
                  </div>
                  {entry.warning !== null && (
                    <span className="sch-warn" title={entry.warning}>
                      !
                    </span>
                  )}
                  <Badge entry={entry} />
                  <button className="sp-act" aria-label={`New conversation with ${operator.name}`} title={entry.warning ?? `New conversation with ${operator.name}`} disabled={entry.warning !== null} onClick={() => onNewConversation(operator.id)}>
                    <NewOperatorIcon />
                  </button>
                  <button className="sp-act" aria-label={`Settings of ${operator.name}`} title={`Settings of ${operator.name}`} onClick={() => onSettings(operator.id)}>
                    …
                  </button>
                </div>
                {!isFolded && (
                  <>
                    {entry.live.map((s) => (
                      <button key={s.id} className={`sp-session${s.id === activeId ? ' selected' : ''}`} onClick={() => onSelect(s.id)} onContextMenu={(e) => onRowMenu?.(e, s)} title={tooltip(s)}>
                        <span className="tr-badge">{statusBadge(s.status, s.unread, s.runningTasks)}</span>
                        <span className={`sp-session-title${s.unread ? ' unread' : ''}`}>{s.title || 'Untitled'}</span>
                      </button>
                    ))}
                    {entry.done.length > 0 && (
                      <>
                        <button className="sp-done-toggle" aria-expanded={open} onClick={() => onToggleDone(operator.id)}>
                          <span className="sp-caret" aria-hidden>
                            {open ? '▾' : '▸'}
                          </span>
                          {`Done (${entry.doneCount})`}
                        </button>
                        {open &&
                          entry.done.map((s) => (
                            <button key={s.id} className={`sp-session done${s.id === activeId ? ' selected' : ''}`} onClick={() => onSelectDone(s.id)} onContextMenu={(e) => onRowMenu?.(e, s)} title={tooltip(s)}>
                              <span className="sp-session-title">{s.title || 'Untitled'}</span>
                              {historyMarker(s) && (
                                <span className="sp-marker" title="From before Dozer or from outside it: opens read-only">
                                  history
                                </span>
                              )}
                              <span className="sp-date">{shortDate(s.endedAt ?? s.startedAt)}</span>
                            </button>
                          ))}
                        {open && entry.doneCount > OPERATOR_DONE_LIMIT && (
                          <button className="sp-link" onClick={() => onArchive(entry)}>
                            {`Show all ${entry.doneCount} in Archive`}
                          </button>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            )
          })}
          {remote !== undefined && remoteEntries.length > 0 && <RemoteOperatorRows {...remote} entries={remoteEntries} />}
        </div>
      )}
    </nav>
  )
}

function readFolded(): Set<string> {
  try {
    return parseFolded(localStorage.getItem(foldedKey))
  } catch {
    return new Set()
  }
}

/** Layout slot `tree`, first (P16): the operators with their conversations (slice 210b, B5). */
export function OperatorsSection(): React.JSX.Element | null {
  const { summaries, profiles, accounts, authByAccount, selectedId, selectSession, openAssistant, chatFolder, remoteGroups, openRemoteSession } = useOverview()
  const { state, select } = useShell()
  const { status: remote } = useRemote()
  const { operators } = useOperators()
  const rowMenu = useSessionRowMenu()
  const { schedules } = useSchedules()
  // Slice 212b (B10): what waits in an operator's spaces counts in its badge too.
  const entries = useMemo(() => withReachAttention(operatorEntries(operators, summaries, profiles, accounts, authByAccount), operators, schedules, summaries), [operators, summaries, profiles, accounts, authByAccount, schedules])
  const dozer = useMemo(() => dozerChats(summaries, chatFolder), [summaries, chatFolder])
  const route = state.route
  const activeId = route.kind === 'history' ? String(route['sessionId']) : selectedId
  const activeOperatorId = route.kind === 'operator' ? String(route['operatorId']) : null

  const [folded, setFolded] = useState<ReadonlySet<string>>(readFolded)
  const changeFolded = useCallback((update: (prev: ReadonlySet<string>) => ReadonlySet<string>) => {
    setFolded((prev) => {
      const next = update(prev)
      if (next === prev) return prev
      try {
        localStorage.setItem(foldedKey, serializeFolded(next))
      } catch {
        // storage unavailable: the fold just is not remembered
      }
      return next
    })
  }, [])
  const toggleFold = useCallback(
    (id: string) =>
      changeFolded((prev) => {
        const next = new Set(prev)
        if (!next.delete(id)) next.add(id)
        return next
      }),
    [changeFolded]
  )
  // B5.4: selecting a conversation of a folded operator unfolds it; it stays open until the user folds it. Keyed on the owner of the selection, not on the lists.
  const owner = useMemo(() => entries.find((e) => activeId !== null && (e.live.some((s) => s.id === activeId) || e.done.some((s) => s.id === activeId)))?.operator.id ?? null, [entries, activeId])
  useEffect(() => {
    if (owner !== null) changeFolded((prev) => (prev.has(owner) ? new Set([...prev].filter((id) => id !== owner)) : prev))
  }, [owner, changeFolded])

  const [doneOpen, setDoneOpen] = useState<ReadonlySet<string>>(new Set())
  const [dozerDoneOpen, setDozerDoneOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  // Slice 219a (B2.3): selecting a Done conversation opens its group once; after that the toggle always works. Keyed on the group, not on the lists.
  const doneGroup = useMemo(() => doneGroupOf(activeId, entries, dozer.done), [activeId, entries, dozer.done])
  const doneKey = doneGroup === null ? null : doneGroup.kind === 'dozer' ? 'dozer' : `op:${doneGroup.operatorId}`
  useEffect(() => {
    if (doneKey === null) return
    if (doneKey === 'dozer') return setDozerDoneOpen(true)
    const id = doneKey.slice('op:'.length)
    setDoneOpen((prev) => (prev.has(id) ? prev : new Set([...prev, id])))
  }, [doneKey])
  const [notice, setNotice] = useState<string | null>(null)

  const startConversation = useCallback(
    (operatorId: string) => {
      setNotice(null)
      api.operators.startConversation(operatorId).then(
        (summary) => selectSession(summary.id),
        (e: unknown) => setNotice(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
      )
    },
    [selectSession]
  )

  // Slice 215b (B5): the operators of the other Macs, after the local ones.
  const remoteOperators = useRemoteOperators()
  const remoteEntries = useMemo(() => remoteOperatorEntries(remoteOperators, remoteGroups ?? []), [remoteOperators, remoteGroups])
  const [remoteFolded, setRemoteFolded] = useState<ReadonlySet<string>>(new Set())
  const [remotePending, setRemotePending] = useState<{ pending: ReadonlySet<string>; errors: ReadonlyMap<string, string> }>({ pending: new Set(), errors: new Map() })
  // One starter for the life of the section: a rebuilt one would lose what is pending mid-call. It reads the latest `openRemoteSession` through a ref.
  const openRemoteRef = useRef(openRemoteSession)
  openRemoteRef.current = openRemoteSession
  const starterRef = useRef<ReturnType<typeof createRemoteStarter> | null>(null)
  if (starterRef.current === null) {
    starterRef.current = createRemoteStarter({
      start: (hostId, operatorId) => api.remote.startOperatorConversation(hostId, operatorId),
      opened: (s, hostId) => openRemoteRef.current(hostId, s.id),
      changed: (pending, errors) => setRemotePending({ pending, errors })
    })
  }
  const starter = starterRef.current
  const remoteRows: RemoteOperatorRowsProps = {
    entries: remoteEntries,
    activeRemote: selectedRemoteOf(route),
    folded: remoteFolded,
    pending: remotePending.pending,
    errors: remotePending.errors,
    onToggleFold: (key) =>
      setRemoteFolded((prev) => {
        const next = new Set(prev)
        if (!next.delete(key)) next.add(key)
        return next
      }),
    onOpenSession: (hostId, sessionId) => openRemoteSession(hostId, sessionId),
    onNewConversation: (hostId, operatorId) => void starter.run(hostId, operatorId),
    onAttach: (hostId) => {
      setNotice(null)
      api.remote.attach(hostId).then(
        () => undefined,
        (e: unknown) => setNotice(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
      )
    }
  }

  return (
    <>
      <OperatorsSectionView
        entries={entries}
        remote={remoteRows}
        dozer={dozer}
        showsHost={remote.showsHost}
        activeId={activeId}
        activeOperatorId={activeOperatorId}
        folded={folded}
        doneOpen={doneOpen}
        dozerDoneOpen={dozerDoneOpen}
        onToggleFold={toggleFold}
        onToggleDone={(id) =>
          setDoneOpen((prev) => {
            const next = new Set(prev)
            if (!next.delete(id)) next.add(id)
            return next
          })
        }
        onToggleDozerDone={() => setDozerDoneOpen((open) => !open)}
        onOpenDozer={() => void openAssistant()}
        onArchiveDozer={() => select({ ...archiveRouteOf({ path: chatFolder, worktreePaths: [] }), assistantOnly: true })}
        onNew={() => setCreating(true)}
        onNewConversation={startConversation}
        onSettings={(operatorId) => select({ kind: 'operator', operatorId })}
        onSelect={selectSession}
        onSelectDone={(sessionId) => select({ kind: 'history', sessionId })}
        onArchive={(entry) => select(archiveRouteOf({ path: entry.operator.homePath, worktreePaths: [] }))}
        onRowMenu={rowMenu.open}
        notice={notice}
      />
      {rowMenu.element}
      {creating && <NewOperatorDialog onClose={() => setCreating(false)} onCreated={(summary) => selectSession(summary.id)} />}
    </>
  )
}
