import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SessionStatus, SessionSummary } from '../../../shared/contracts'
import { api } from '../lib/api'
import { useOverview } from '../overview/OverviewProvider'
import { useSchedules } from '../schedules/useSchedules'
import { statusTitle } from '../overview/sessionTree'
import { useRemote } from '../remote/useRemote'
import { selectedRemoteOf } from '../remote/remoteSectionModel'
import { useSessionRowMenu } from '../sessionLinks/useSessionRowMenu'
import { useShell } from '../shell/ShellProvider'
import { ProfileIcon, SectionToggle } from '../shell/Sidebar'
import { archiveRouteOf, autoExpand, historyMarker, toggleExpanded, type AutoExpandState } from '../spaces/model'
import { doneStatusMap, sessionDoneNote } from '../spaces/sessionDone'
import { createDoneRunner } from '../schedules/doneChecks'
import { NestedRows } from '../nested/NestedRows'
import { otherProfileOf } from '../nested/otherProfile'
import { ActionIcon } from '../sidebarActions/ActionIcon'
import { NewOperatorDialog } from './NewOperatorDialog'
import { DOZER_BLOCK_ID, OPERATOR_DONE_LIMIT, dozerChats, operatorEntries, type OperatorEntry } from './model'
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
  /** Slice 231 (P2): the block ids (`DOZER_BLOCK_ID` or an operator id) whose Done history is shown. */
  expanded: ReadonlySet<string>
  onToggleExpanded(id: string): void
  /** Slice 231 (P1): the Done check of an open row. */
  onMarkDone(blockId: string, sessionId: string): void
  doneBusy: ReadonlySet<string>
  /** The note of a failed Done check, per block id. */
  doneNotes: ReadonlyMap<string, string>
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
  /** Slice 262c (B8.2): the profile tag of a child row that runs on another account. */
  profileTag?(session: SessionSummary): { name: string; title: string } | null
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
export function OperatorsSectionView({ entries, dozer, showsHost, activeId, activeOperatorId, expanded, onToggleExpanded, onMarkDone, doneBusy, doneNotes, onOpenDozer, onArchiveDozer, onNew, onNewConversation, onSettings, onSelect, onSelectDone, onArchive, onRowMenu, notice, remote, profileTag }: OperatorsSectionViewProps): React.JSX.Element | null {
  const { collapsedSections } = useShell()
  const remoteEntries = showsHost ? [] : (remote?.entries ?? [])
  const dozerBadge = { waiting: dozer.live.filter((s) => s.status === 'waiting').length, unread: dozer.live.some((s) => s.unread) }
  /** The caret of a space: it only shows or hides the Done history (P1, P3). */
  const caret = (id: string, name: string, doneCount: number): React.JSX.Element => {
    const isExpanded = expanded.has(id)
    return (
      <button className="sp-expand" aria-expanded={isExpanded} aria-label={isExpanded ? `Collapse ${name}` : `Expand ${name}`} disabled={doneCount === 0} onClick={() => onToggleExpanded(id)}>
        <span className="sp-caret" aria-hidden>
          {isExpanded ? '▾' : '▸'}
        </span>
      </button>
    )
  }
  /** Under a block's head: its open conversations, always, the note of a failed Done check, and the Done history when expanded. */
  const body = (id: string, live: SessionSummary[], done: SessionSummary[], doneCount: number, onArchiveAll: () => void): React.JSX.Element => {
    const note = doneNotes.get(id)
    return (
      <>
        <NestedRows
          active={live}
          activeId={activeId}
          onSelectSession={onSelect}
          onSelectHistory={onSelectDone}
          onContextMenu={(e, s) => onRowMenu?.(e, s)}
          onMarkDone={(sessionId) => onMarkDone(id, sessionId)}
          busyIds={doneBusy}
          profileTag={profileTag}
        />
        {note !== undefined && (
          <p className="sidebar-note sp-done-error" role="alert">
            {note}
          </p>
        )}
        {expanded.has(id) && doneCount > 0 && (
          <>
            <div className="sp-done-label">{`Done (${doneCount})`}</div>
            {done.map((s) => (
              <button key={s.id} className={`sp-session done${s.id === activeId ? ' selected' : ''}`} onClick={() => onSelectDone(s.id)} onContextMenu={(e) => onRowMenu?.(e, s)} title={statusTitle(s)}>
                <span className="sp-session-title">{s.title || 'Untitled'}</span>
                {historyMarker(s) && (
                  <span className="sp-marker" title="From before Dozer or from outside it: opens read-only">
                    history
                  </span>
                )}
                <span className="sp-date">{shortDate(s.endedAt ?? s.startedAt)}</span>
              </button>
            ))}
            {doneCount > OPERATOR_DONE_LIMIT && (
              <button className="sp-link" onClick={onArchiveAll}>
                {`Show all ${doneCount} in Archive`}
              </button>
            )}
          </>
        )}
      </>
    )
  }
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
                {caret(DOZER_BLOCK_ID, 'Dozer', dozer.doneCount)}
                <span className="sp-assistant-icon" aria-hidden>
                  <ActionIcon kind="assistant" />
                </span>
                <button type="button" className="sp-name op-name op-dozer-name" onClick={onOpenDozer} aria-label="Open Dozer">
                  <span className="sp-title">Dozer</span>
                </button>
                <Badge entry={dozerBadge} />
              </div>
              {body(DOZER_BLOCK_ID, dozer.live, dozer.done, dozer.doneCount, onArchiveDozer)}
            </div>
          )}
          {entries.length === 0 && !showsHost && <p className="sidebar-note">Dozer is your first operator. Press + to make your own.</p>}
          {entries.map((entry) => {
            const { operator } = entry
            return (
              <div key={operator.id} className="sp-space">
                <div className={activeOperatorId === operator.id ? 'sp-head selected' : 'sp-head'} title={operator.homeKind === 'existing' ? operator.homePath : operator.name}>
                  {caret(operator.id, operator.name, entry.doneCount)}
                  <ProfileIcon profile={{ color: entry.color ?? '#8a8780', icon: entry.icon ?? glyphOf(operator.name), name: operator.name }} size={18} />
                  <div className="sp-name op-name" onClick={() => onSettings(operator.id)}>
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
                {body(operator.id, entry.live, entry.done, entry.doneCount, () => onArchive(entry))}
              </div>
            )
          })}
          {remote !== undefined && remoteEntries.length > 0 && <RemoteOperatorRows {...remote} entries={remoteEntries} />}
        </div>
      )}
    </nav>
  )
}

const NO_BUSY: ReadonlySet<string> = new Set()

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

  // Slice 231 (P2): not remembered, collapsed by default; a selected Done conversation expands its block once (decision 103).
  const [auto, setAuto] = useState<AutoExpandState>({ expanded: new Set(), lastAuto: null })
  useEffect(
    () => setAuto((s) => autoExpand(s, [{ path: DOZER_BLOCK_ID, done: dozer.done }, ...entries.map((e) => ({ path: e.operator.id, done: e.done }))], activeId)),
    [activeId, entries, dozer]
  )
  // Slice 231 (P1): the Done check, run as in Spaces. The runner key is the session id; a note stays under its block until the next clean click there.
  const [doneNotes, setDoneNotes] = useState<ReadonlyMap<string, string>>(new Map())
  const [doneBusy, setDoneBusy] = useState<ReadonlySet<string>>(NO_BUSY)
  const statusRef = useRef(new Map<string, SessionStatus>())
  statusRef.current = doneStatusMap([...dozer.live, ...entries.flatMap((e) => e.live)], summaries)
  const doneRunnerRef = useRef<ReturnType<typeof createDoneRunner> | null>(null)
  if (doneRunnerRef.current === null) {
    doneRunnerRef.current = createDoneRunner({
      markDone: (id) => api.sessions.markDone(id),
      isDone: (id) => statusRef.current.get(id) === 'done',
      onBusy: (id, isBusy) =>
        setDoneBusy((prev) => {
          const next = new Set(prev)
          if (isBusy) next.add(id)
          else next.delete(id)
          return next
        }),
      onResult: () => undefined
    })
  }
  const markSessionDone = useCallback((blockId: string, sessionId: string) => {
    const p = doneRunnerRef.current?.run(sessionId, [sessionId]) ?? null
    if (p === null) return
    void p.then((result) =>
      setDoneNotes((prev) => {
        const next = new Map(prev)
        const note = sessionDoneNote(result)
        if (note !== null) next.set(blockId, note)
        else next.delete(blockId)
        return next
      })
    )
  }, [])
  const [creating, setCreating] = useState(false)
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
        expanded={auto.expanded}
        onToggleExpanded={(id) => setAuto((s) => ({ ...s, expanded: toggleExpanded(s.expanded, id) }))}
        onMarkDone={markSessionDone}
        doneBusy={doneBusy}
        doneNotes={doneNotes}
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
        profileTag={(s) => otherProfileOf(s, summaries, profiles, accounts)}
      />
      {rowMenu.element}
      {creating && <NewOperatorDialog onClose={() => setCreating(false)} onCreated={(summary) => selectSession(summary.id)} />}
    </>
  )
}
