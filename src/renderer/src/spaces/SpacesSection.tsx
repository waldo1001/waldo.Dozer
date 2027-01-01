import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Profile, SessionStatus, SessionSummary, Space, SpaceDeleteState } from '../../../shared/contracts'
import { api } from '../lib/api'
import { shortcutLabel } from '../lib/platformKeys'
import { NestedRows } from '../nested/NestedRows'
import { otherProfileOf } from '../nested/otherProfile'
import { useOverview } from '../overview/OverviewProvider'
import { startableProfiles } from '../overview/profileFilters'
import { useRemoteOperators } from '../operators/remote/useRemoteOperators'
import { openRemoteRow } from '../remote/inlineModel'
import { offTitle } from '../remote/remoteModel'
import { selectedRemoteOf, withoutOperatorConversations } from '../remote/remoteSectionModel'
import { mergeRemote, sortWithRemote, type RemoteRow } from '../remote/spaceMatch'
import { StartOnHostDialog } from '../remote/StartOnHostDialog'
import { menuItemState } from '../remote/startOnHostModel'
import { useRemote } from '../remote/useRemote'
import { useSpaceLinks } from '../remote/useSpaceLinks'
import { useShell } from '../shell/ShellProvider'
import { createDoneRunner } from '../schedules/doneChecks'
import { useSessionRowMenu } from '../sessionLinks/useSessionRowMenu'
import { SectionToggle } from '../shell/Sidebar'
import { ActionIcon } from '../sidebarActions/ActionIcon'
import { CopyPathItem } from './CopyPathItem'
import { failedFilesNote, statesErrorNote } from './deleteModel'
import { errorText } from '../panel/overview/ContextRefresh'
import { FavoriteStar } from './FavoriteStar'
import { FAVORITES_FOLD_KEY, favoriteMenuLabel, foldFavorites, parseFavoritesFolded, serializeFavoritesFolded, splitFavorites } from './favorites'
import { FavoritesToggle } from './FavoritesToggle'
import { FolderActionItem } from './FolderActionItem'
import { headToggle } from './headToggle'
import { HiddenSpaceRow } from './HiddenSpaceRow'
import { SpacesHeadToggle } from './SpacesHeadToggle'
import { doneStatusMap, sessionDoneNote } from './sessionDone'
import { SpacesQuickPick } from './SpacesQuickPick'
import { nextPickState, onPickText, quickPickRows, SPACES_FILTER_FOCUS_EVENT, type PickKey, type PickResult, type PickState } from './quickPick'
import { archiveRouteOf, autoExpand, canExpand, defaultProfileItems, duplicateNames, historyMarker, pathHint, preselectProfileOf, shouldOfferArchiveLink, splitSpaces, selectedSpacePath, toggleExpanded, visibleSpaces, type AutoExpandState } from './model'
import './spaces.css'

const NO_REMOTE: readonly RemoteRow[] = []
const NO_BUSY: ReadonlySet<string> = new Set()

function shortDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

interface SpaceBlockProps {
  space: Space
  activeId: string | null
  expanded: boolean
  hint: string | null
  menuOpen: boolean
  startable: Profile[]
  /** Slice 134b: open chats of another Mac that belong in this space. */
  remote: readonly RemoteRow[]
  onToggleExpanded(): void
  onOpenMenu(open: boolean): void
  /** Slice 135b: `New session on <Mac>…` of this space's menu. */
  onStartOn(host: { hostId: string; name: string }): void
  /** Slice 164: the failure note of the last Done check in this space, and the sessions whose Done call runs. */
  doneNote: string | undefined
  doneBusy: ReadonlySet<string>
  onMarkDone(sessionId: string): void
}

function SpaceBlock({ space, activeId, expanded, hint, menuOpen, startable, remote, onToggleExpanded, onOpenMenu, onStartOn, doneNote, doneBusy, onMarkDone }: SpaceBlockProps): React.JSX.Element {
  const { selectSession, openNewSession, hideSpace, setSpaceDefaultProfile, setSpaceFavorite, accounts, authByAccount, profiles, summaries } = useOverview()
  const [submenuOpen, setSubmenuOpen] = useState(false)
  // The submenu starts closed each time the menu opens.
  useEffect(() => {
    if (!menuOpen) setSubmenuOpen(false)
  }, [menuOpen])
  const preselect = preselectProfileOf(space)
  // Slice 122e (P22): Reveal in Finder and Open in VS Code act on this Mac's disk, and the folder is the host's.
  const { status: remoteStatus, hosts } = useRemote()
  const offText = offTitle(remoteStatus)
  const { remoteGroups } = useOverview()
  const { select, state } = useShell()
  const rowMenu = useSessionRowMenu()
  const profileHint = preselect !== null ? undefined : 'No profile remembered yet: pick one in the dialog'
  return (
    <div className="sp-space">
      <div
        className={state.route.kind === 'space' && state.route['path'] === space.path ? 'sp-head selected' : 'sp-head'}
        title={space.path}
        onContextMenu={(e) => {
          e.preventDefault()
          onOpenMenu(true)
        }}
      >
        <button
          className="sp-expand"
          aria-expanded={expanded}
          aria-label={expanded ? `Collapse ${space.name}` : `Expand ${space.name}`}
          disabled={!canExpand(space)}
          onClick={onToggleExpanded}
        >
          <span className="sp-caret" aria-hidden>
            {expanded ? '▾' : '▸'}
          </span>
        </button>
        {space.favorite === true && <FavoriteStar name={space.name} onRemove={() => void setSpaceFavorite(space.path, false)} />}
        <div className="sp-name" onClick={() => select({ kind: 'space', path: space.path })}>
          <span className="sp-title">{space.name}</span>
          {hint !== null && <span className="sp-hint">{hint}</span>}
        </div>
        <button className="sp-act" aria-label={`New session in ${space.name}`} title={profileHint ?? `New session in ${space.name}`} onClick={() => openNewSession(preselect ?? undefined, space.path)}>
          <ActionIcon kind="session" />
        </button>
        <button className="sp-act" aria-label={`More for ${space.name}`} title="More" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => onOpenMenu(!menuOpen)}>
          …
        </button>
        {menuOpen && (
          <div className="sp-menu" role="menu" onMouseDown={(e) => e.stopPropagation()}>
            <button
              role="menuitem"
              onClick={() => {
                onOpenMenu(false)
                void setSpaceFavorite(space.path, space.favorite !== true)
              }}
            >
              {favoriteMenuLabel(space.favorite === true)}
            </button>
            <CopyPathItem path={space.path} onDone={() => onOpenMenu(false)} />
            <FolderActionItem label="Reveal in Finder" run={() => api.files.revealSpace(space.path)} onDone={() => onOpenMenu(false)} disabledTitle={offText} />
            <FolderActionItem label="Open in VS Code" run={() => api.files.openSpaceInVsCode(space.path)} onDone={() => onOpenMenu(false)} disabledTitle={offText} />
            {/* Slice 135b (P1, P8, P10): one item per configured Mac, only while the window shows This Mac. */}
            {remoteStatus.showsHost === false &&
              hosts.map((host) => {
                const item = menuItemState(remoteGroups?.find((g) => g.hostId === host.id), host.name)
                return (
                  <button
                    key={host.id}
                    role="menuitem"
                    disabled={!item.enabled}
                    title={item.title ?? undefined}
                    onClick={() => {
                      onOpenMenu(false)
                      onStartOn({ hostId: host.id, name: host.name })
                    }}
                  >
                    {`New session on ${host.name}…`}
                  </button>
                )
              })}
            <button role="menuitem" aria-haspopup="menu" aria-expanded={submenuOpen} onClick={() => setSubmenuOpen((open) => !open)}>
              Default profile{' '}
              <span className="sp-caret" aria-hidden>
                {submenuOpen ? '▾' : '▸'}
              </span>
            </button>
            {submenuOpen && (
              <div className="sp-submenu" role="menu" aria-label={`Default profile for ${space.name}`}>
                {defaultProfileItems(space, startable, accounts, authByAccount).map((item) => (
                  <button
                    key={item.id ?? 'automatic'}
                    role="menuitemradio"
                    aria-checked={item.checked}
                    onClick={() => {
                      onOpenMenu(false)
                      void setSpaceDefaultProfile(space.path, item.id)
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
            <button
              role="menuitem"
              onClick={() => {
                onOpenMenu(false)
                void hideSpace(space.path)
              }}
            >
              Hide space
            </button>
          </div>
        )}
      </div>
      <NestedRows active={space.active} activeId={activeId} onSelectSession={selectSession} onSelectHistory={(sessionId) => select({ kind: 'history', sessionId })}
        onContextMenu={rowMenu.open}
        remote={remote}
        selectedRemote={selectedRemoteOf(state.route)}
        onSelectRemote={(row) => openRemoteRow({ hostId: row.hostId, sessionId: row.session.id }, remoteStatus, select)}
        onMarkDone={onMarkDone}
        busyIds={doneBusy}
        profileTag={(s) => otherProfileOf(s, summaries, profiles, accounts)}
      />
      {doneNote !== undefined && (
        <p className="sidebar-note sp-done-error" role="alert">
          {doneNote}
        </p>
      )}
      {expanded && space.historyCount > 0 && (
        <>
          <div className="sp-done-label">Done ({space.historyCount})</div>
          {space.done.map((s: SessionSummary) => (
            <button key={s.id} className={`sp-session done${s.id === activeId ? ' selected' : ''}`} onClick={() => select({ kind: 'history', sessionId: s.id })} onContextMenu={(e) => rowMenu.open(e, s)} title={`${s.title || 'Untitled'}`}>
              <span className="sp-session-title">{s.title || 'Untitled'}</span>
              {historyMarker(s) && <span className="sp-marker" title="From before Dozer or from outside it: opens read-only">history</span>}
              <span className="sp-date">{shortDate(s.endedAt ?? s.startedAt)}</span>
            </button>
          ))}
          {shouldOfferArchiveLink(space) && (
            <button className="sp-link" onClick={() => select(archiveRouteOf(space))}>
              Show all {space.historyCount} in Archive
            </button>
          )}
        </>
      )}
      {rowMenu.element}
    </div>
  )
}

function readFavoritesFolded(): boolean {
  try {
    return parseFavoritesFolded(localStorage.getItem(FAVORITES_FOLD_KEY))
  } catch {
    return false
  }
}

/** Layout slot `tree`: Spaces (project folders) with their sessions, the Done group, and Hidden spaces (decisions 77, 78). */
export function SpacesSection(): React.JSX.Element {
  const { spaces, summaries, spacesLoaded, remoteGroups, selectedId, openNewSession, unhideSpace, removeSpace, trashSpace, profiles, accounts } = useOverview()
  const { state, collapsedSections, toggleSection } = useShell()
  // Slice 157: `text` is the field, `applied` what the tree filters by (only on Enter, P3); `open` and `active` are the dropdown.
  const [pick, setPick] = useState<PickState>({ text: '', applied: '', open: false, active: null })
  const { text, applied, open: pickOpen, active: pickActive } = pick
  const filterRef = useRef<HTMLInputElement>(null)
  const pickRef = useRef<HTMLDivElement>(null)
  const [focusTick, setFocusTick] = useState(0)
  const focusWanted = useRef(false)
  const [showAll, setShowAll] = useState(false)
  const [showHidden, setShowHidden] = useState(false)
  // Slice 145 (P4): the fold of the Favorites group is remembered in renderer localStorage under its own key.
  const [favFolded, setFavFolded] = useState<boolean>(readFavoritesFolded)
  const [auto, setAuto] = useState<AutoExpandState>({ expanded: new Set(), lastAuto: null })
  const [menuFor, setMenuFor] = useState<string | null>(null)
  // Slice 135b: the start dialog lives here, not in the block, so a refresh of the space list cannot unmount it.
  const [startOn, setStartOn] = useState<{ space: Space; hostId: string; name: string } | null>(null)
  // Slice 90: what Remove and Trash may do per hidden space, the one row that is in a confirm, and the note after a Trash that left files behind.
  const [deleteStates, setDeleteStates] = useState<Record<string, SpaceDeleteState> | null>(null)
  const [confirmFor, setConfirmFor] = useState<string | null>(null)
  const [failedFiles, setFailedFiles] = useState(0)
  const [statesError, setStatesError] = useState<string | null>(null)

  // Slice 164 (P5, P6): the Done check of a row. The runner key is the session id; a note stays under its space until the next clean click there.
  const [doneNotes, setDoneNotes] = useState<ReadonlyMap<string, string>>(new Map())
  const [doneBusy, setDoneBusy] = useState<ReadonlySet<string>>(NO_BUSY)
  const statusRef = useRef(new Map<string, SessionStatus>())
  statusRef.current = doneStatusMap(spaces.flatMap((sp) => sp.active), summaries)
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
  const markSessionDone = useCallback((spacePath: string, sessionId: string) => {
    const p = doneRunnerRef.current?.run(sessionId, [sessionId]) ?? null
    if (p === null) return
    void p.then((result) =>
      setDoneNotes((prev) => {
        const next = new Map(prev)
        const note = sessionDoneNote(result)
        if (note !== null) next.set(spacePath, note)
        else next.delete(spacePath)
        return next
      })
    )
  }, [])

  const route = state.route
  const activeId = route.kind === 'history' ? String(route['sessionId']) : selectedId
  // Only open spaces and the one being looked at, until Show all (slice 51).
  const keepPath = useMemo(() => selectedSpacePath(spaces, route, activeId), [spaces, route, activeId])
  // Slice 102: favorites stand in their own group; the rest goes through the list rules, so `more` never counts a favorite.
  const { favorites, others: unsorted } = useMemo(() => splitFavorites(spaces, applied), [spaces, applied])
  // Slice 134b (P4, P6, P2): the open chats of another Mac stand in the matching space (only while the window shows This Mac); such a space counts as open and sorts first.
  const remoteStatus = useRemote().status
  const { links } = useSpaceLinks()
  const operatorGroups = useRemoteOperators() // slice 221 (B2): their conversations show under the operator only
  const { bySpace } = useMemo(() => mergeRemote(spaces, withoutOperatorConversations(remoteGroups ?? [], operatorGroups), remoteStatus.showsHost, links), [spaces, remoteGroups, operatorGroups, remoteStatus.showsHost, links])
  const alsoOpen = useMemo(() => new Set(bySpace.keys()), [bySpace])
  // Slice 145 (P2, P3): folded, only favorites in view stay; after `alsoOpen`, which it reads.
  const fold = useMemo(() => foldFavorites(favorites, { folded: favFolded, query: applied, keepPath, alsoOpen }), [favorites, favFolded, applied, keepPath, alsoOpen])
  const others = useMemo(() => sortWithRemote(unsorted, bySpace), [unsorted, bySpace])
  const { shown, more, collapsible } = useMemo(() => visibleSpaces(others, { query: applied, showAll, keepPath, alsoOpen }), [others, applied, showAll, keepPath, alsoOpen])
  const { hidden } = useMemo(() => splitSpaces(spaces), [spaces])
  const dupes = useMemo(() => duplicateNames(spaces), [spaces])
  const startable = useMemo(() => startableProfiles(profiles, accounts), [profiles, accounts])

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_FOLD_KEY, serializeFavoritesFolded(favFolded))
    } catch {
      // Storage unavailable: the fold is just not remembered.
    }
  }, [favFolded])

  // Decision 103: a selected Done session expands its space once; the same id never overrules a later collapse.
  useEffect(() => setAuto((s) => autoExpand(s, spaces, activeId)), [activeId, spaces])

  // B10: loaded when the Hidden group opens and again after every spaces refresh while it is open.
  useEffect(() => {
    if (!showHidden) {
      setDeleteStates(null)
      setConfirmFor(null)
      setFailedFiles(0)
      setStatesError(null)
      return
    }
    let live = true
    api.sessions.spaceDeleteStates().then(
      (states) => {
        if (!live) return
        setDeleteStates(states)
        setStatesError(null)
      },
      (e: unknown) => {
        if (!live) return
        setDeleteStates(null)
        setStatesError(errorText(e))
      }
    )
    return () => {
      live = false
    }
  }, [showHidden, spaces])

  useEffect(() => {
    if (menuFor === null) return
    const close = (): void => setMenuFor(null)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuFor])

  const rows = useMemo(() => (pickOpen ? quickPickRows(spaces, text) : []), [pickOpen, spaces, text])
  const folded = collapsedSections.has('spaces')

  // Slice 157 (rule 11): Ctrl+R unfolds the section if needed, then focuses the field and selects its text; the dropdown stays closed (P14).
  useEffect(() => {
    const onFocusRequest = (): void => {
      focusWanted.current = true
      if (folded) toggleSection('spaces')
      setFocusTick((n) => n + 1)
    }
    window.addEventListener(SPACES_FILTER_FOCUS_EVENT, onFocusRequest)
    return () => window.removeEventListener(SPACES_FILTER_FOCUS_EVENT, onFocusRequest)
  }, [folded, toggleSection])
  useEffect(() => {
    const input = filterRef.current
    if (!focusWanted.current || input === null) return
    focusWanted.current = false
    input.focus()
    input.select()
  }, [focusTick, folded])

  // Keep the highlighted row in view.
  useEffect(() => {
    if (pickActive !== null) pickRef.current?.querySelector('.sp-pick-row.active')?.scrollIntoView?.({ block: 'nearest' })
  }, [pickActive])

  const openPicked = useCallback(
    (space: Space) => {
      openNewSession(preselectProfileOf(space) ?? undefined, space.path)
      setPick((p) => ({ text: '', applied: p.applied, open: false, active: null }))
    },
    [openNewSession]
  )
  const onFilterKey = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter' && e.key !== 'Escape') return
    e.preventDefault()
    const allRows = quickPickRows(spaces, text)
    const result: PickResult = nextPickState(pick, e.key as PickKey, allRows)
    if (result.kind === 'pick') openNewSession(preselectProfileOf(result.space) ?? undefined, result.space.path)
    if (result.kind === 'blur') e.currentTarget.blur()
    setPick(result.state)
  }

  const toggle = headToggle({ folded: collapsedSections.has('spaces'), query: applied, showAll, more, collapsible })

  const renderBlock = (space: Space): React.JSX.Element => (
    <SpaceBlock
      key={space.path}
      space={space}
      activeId={activeId}
      expanded={auto.expanded.has(space.path)}
      hint={dupes.has(space.name) ? pathHint(space.path) : null}
      menuOpen={menuFor === space.path}
      startable={startable}
      remote={bySpace.get(space.path) ?? NO_REMOTE}
      onToggleExpanded={() => setAuto((s) => ({ ...s, expanded: toggleExpanded(s.expanded, space.path) }))}
      onOpenMenu={(open) => setMenuFor(open ? space.path : null)}
      onStartOn={(host) => setStartOn({ space, ...host })}
      doneNote={doneNotes.get(space.path)}
      doneBusy={doneBusy}
      onMarkDone={(sessionId) => markSessionDone(space.path, sessionId)}
    />
  )

  return (
    <nav className="sp-section" aria-label="Spaces">
      <div className="section-head sp-sticky-head">
        <SectionToggle id="spaces" label="Spaces" />
        <span className="sp-head-actions">
          <SpacesHeadToggle toggle={toggle} onToggle={setShowAll} />
          <button className="icon-button" onClick={() => openNewSession()} title={`New session (${shortcutLabel(['primary', 'N'])})`} aria-label="New session">
            <ActionIcon kind="session" />
          </button>
        </span>
      </div>
      {folded ? null : (
        <div id="section-spaces">
          <div className="sp-filter-wrap" ref={pickRef}>
            <input
              ref={filterRef}
              className="sp-filter"
              type="search"
              placeholder="Filter spaces"
              aria-label="Filter spaces by name"
              aria-expanded={pickOpen}
              aria-haspopup="listbox"
              value={text}
              onChange={(e) => setPick((p) => onPickText(p, e.target.value))}
              onKeyDown={onFilterKey}
              onBlur={() => setPick((p) => ({ ...p, open: false, active: null }))}
            />
            {pickOpen && <SpacesQuickPick rows={rows} active={pickActive} onHover={(index) => setPick((p) => ({ ...p, active: index }))} onPick={openPicked} />}
          </div>
          {favorites.length > 0 && (
            <>
              <FavoritesToggle folded={favFolded} count={fold.folded} onToggle={() => setFavFolded((v) => !v)} />
              {fold.shown.map(renderBlock)}
              {shown.length > 0 && <div className="sp-fav-rule" role="separator" />}
            </>
          )}
          {shown.map(renderBlock)}
          {spacesLoaded && favorites.length === 0 && shown.length === 0 && (
            <p className="sidebar-note">{applied.trim() !== '' ? 'No space matches.' : spaces.length === 0 ? 'No spaces yet. A space appears when you start a session in a folder.' : more > 0 ? 'No open sessions.' : 'Every space is hidden.'}</p>
          )}
          {hidden.length > 0 && (
            <div className="sp-hidden">
              <button className="sp-done-toggle" aria-expanded={showHidden} onClick={() => setShowHidden((v) => !v)}>
                <span className="sp-caret" aria-hidden>
                  {showHidden ? '▾' : '▸'}
                </span>
                Hidden spaces ({hidden.length})
              </button>
              {showHidden && statesError !== null && (
                <p className="sp-warning sp-note" role="alert">
                  {statesErrorNote(statesError)}
                </p>
              )}
              {showHidden && failedFilesNote(failedFiles) !== null && <p className="sp-warning sp-note">{failedFilesNote(failedFiles)}</p>}
              {showHidden &&
                hidden.map((space) => (
                  <HiddenSpaceRow
                    key={space.path}
                    space={space}
                    hint={dupes.has(space.name) ? pathHint(space.path) : null}
                    state={deleteStates?.[space.path] ?? null}
                    openPath={confirmFor}
                    onOpen={setConfirmFor}
                    onUnhide={() => void unhideSpace(space.path)}
                    onRemove={() => removeSpace(space.path)}
                    onTrash={() => trashSpace(space.path)}
                    onTrashed={(failed) => setFailedFiles((n) => n + failed)}
                  />
                ))}
            </div>
          )}
        </div>
      )}
      {startOn !== null && <StartOnHostDialog space={startOn.space} hostId={startOn.hostId} hostName={startOn.name} onClose={() => setStartOn(null)} />}
    </nav>
  )
}
