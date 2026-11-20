import { useEffect, useMemo, useState } from 'react'
import type { Profile, SessionSummary, Space, SpaceDeleteState } from '../../../shared/contracts'
import { api } from '../lib/api'
import { NestedRows } from '../nested/NestedRows'
import { useOverview } from '../overview/OverviewProvider'
import { startableProfiles } from '../overview/profileFilters'
import { useShell } from '../shell/ShellProvider'
import { useSessionRowMenu } from '../sessionLinks/useSessionRowMenu'
import { SectionToggle } from '../shell/Sidebar'
import { ActionIcon } from '../sidebarActions/ActionIcon'
import { CopyPathItem } from './CopyPathItem'
import { failedFilesNote, statesErrorNote } from './deleteModel'
import { errorText } from '../panel/overview/ContextRefresh'
import { FolderActionItem } from './FolderActionItem'
import { headToggle } from './headToggle'
import { HiddenSpaceRow } from './HiddenSpaceRow'
import { SpacesHeadToggle } from './SpacesHeadToggle'
import { emptyFilterNote, filterLabel, filterSpacesBySession } from './sessionFilter'
import { archiveRouteOf, autoExpand, canExpand, defaultProfileItems, duplicateNames, historyMarker, pathHint, preselectProfileOf, shouldOfferArchiveLink, splitSpaces, selectedSpacePath, toggleExpanded, visibleSpaces, type AutoExpandState } from './model'
import './spaces.css'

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
  onToggleExpanded(): void
  onOpenMenu(open: boolean): void
}

function SpaceBlock({ space, activeId, expanded, hint, menuOpen, startable, onToggleExpanded, onOpenMenu }: SpaceBlockProps): React.JSX.Element {
  const { selectSession, openNewSession, hideSpace, setSpaceDefaultProfile, accounts, authByAccount } = useOverview()
  const [submenuOpen, setSubmenuOpen] = useState(false)
  // The submenu starts closed each time the menu opens.
  useEffect(() => {
    if (!menuOpen) setSubmenuOpen(false)
  }, [menuOpen])
  const preselect = preselectProfileOf(space)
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
            <CopyPathItem path={space.path} onDone={() => onOpenMenu(false)} />
            <FolderActionItem label="Reveal in Finder" run={() => api.files.revealSpace(space.path)} onDone={() => onOpenMenu(false)} />
            <FolderActionItem label="Open in VS Code" run={() => api.files.openSpaceInVsCode(space.path)} onDone={() => onOpenMenu(false)} />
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
      <NestedRows active={space.active} activeId={activeId} onSelectSession={selectSession} onSelectHistory={(sessionId) => select({ kind: 'history', sessionId })} onContextMenu={rowMenu.open} />
      {expanded && space.historyCount > 0 && (
        <>
          <div className="sp-done-label">Done ({space.historyCount})</div>
          {space.done.map((s: SessionSummary) => (
            <button key={s.id} className={`sp-session done${s.id === activeId ? ' selected' : ''}`} onClick={() => select({ kind: 'history', sessionId: s.id })} onContextMenu={(e) => rowMenu.open(e, s)} title={`${s.title || 'Untitled'}`}>
              <span className="sp-session-title">{s.title || 'Untitled'}</span>
              {historyMarker(s) && <span className="sp-marker" title="From before Claunes or from outside it: opens read-only">history</span>}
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

/** Layout slot `tree`: Spaces (project folders) with their sessions, the Done group, and Hidden spaces (decisions 77, 78). */
export function SpacesSection(): React.JSX.Element {
  const { spaces, spacesLoaded, selectedId, openNewSession, unhideSpace, removeSpace, trashSpace, profiles, accounts } = useOverview()
  const { state, filterSessions, collapsedSections } = useShell()
  const [query, setQuery] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [showHidden, setShowHidden] = useState(false)
  const [auto, setAuto] = useState<AutoExpandState>({ expanded: new Set(), lastAuto: null })
  const [menuFor, setMenuFor] = useState<string | null>(null)
  // Slice 90: what Remove and Trash may do per hidden space, the one row that is in a confirm, and the note after a Trash that left files behind.
  const [deleteStates, setDeleteStates] = useState<Record<string, SpaceDeleteState> | null>(null)
  const [confirmFor, setConfirmFor] = useState<string | null>(null)
  const [failedFiles, setFailedFiles] = useState(0)
  const [statesError, setStatesError] = useState<string | null>(null)

  const route = state.route
  const activeId = route.kind === 'history' ? String(route['sessionId']) : selectedId
  const filter = state.sessionFilter
  const filtered = useMemo(() => filterSpacesBySession(spaces, filter, state.profiles), [spaces, filter, state.profiles])
  // While filtered every match is shown and the name filter still narrows it (B8). Otherwise only open spaces and the one being looked at (slice 51).
  const keepPath = useMemo(() => selectedSpacePath(spaces, route, activeId), [spaces, route, activeId])
  const { shown, more, collapsible } = useMemo(() => visibleSpaces(filtered, { query, showAll: filter !== null || showAll, keepPath }), [filtered, query, showAll, filter, keepPath])
  const { hidden } = useMemo(() => splitSpaces(spaces), [spaces])
  const dupes = useMemo(() => duplicateNames(spaces), [spaces])
  const startable = useMemo(() => startableProfiles(profiles, accounts), [profiles, accounts])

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

  const toggle = headToggle({ folded: collapsedSections.has('spaces'), filtered: filter !== null, query, showAll, more, collapsible })

  return (
    <nav className="sp-section" aria-label="Spaces">
      <div className="section-head sp-sticky-head">
        <SectionToggle id="spaces" label="Spaces" />
        <span className="sp-head-actions">
          <SpacesHeadToggle toggle={toggle} onToggle={setShowAll} />
          <button className="icon-button" onClick={() => openNewSession()} title="New session (⌘N)" aria-label="New session">
            <ActionIcon kind="session" />
          </button>
        </span>
      </div>
      {collapsedSections.has('spaces') ? null : (
        <div id="section-spaces">
          {filter !== null && (
            <div className="sp-filter-chip" role="status">
              <span>{filterLabel(filter, state.profiles, state.accounts)}</span>
              <button className="sp-chip-clear" aria-label="Show all spaces" title="Show all spaces" onClick={() => filterSessions(null)}>
                ×
              </button>
            </div>
          )}
          <input className="sp-filter" type="search" placeholder="Filter spaces" aria-label="Filter spaces by name" value={query} onChange={(e) => setQuery(e.target.value)} />
          {shown.map((space) => (
            <SpaceBlock
              key={space.path}
              space={space}
              activeId={activeId}
              expanded={auto.expanded.has(space.path)}
              hint={dupes.has(space.name) ? pathHint(space.path) : null}
              menuOpen={menuFor === space.path}
              startable={startable}
              onToggleExpanded={() => setAuto((s) => ({ ...s, expanded: toggleExpanded(s.expanded, space.path) }))}
              onOpenMenu={(open) => setMenuFor(open ? space.path : null)}
            />
          ))}
          {spacesLoaded && shown.length === 0 && (
            <p className="sidebar-note">{query.trim() !== '' ? 'No space matches.' : filter !== null ? emptyFilterNote(filter, state.profiles, state.accounts) : spaces.length === 0 ? 'No spaces yet. A space appears when you start a session in a folder.' : more > 0 ? 'No open sessions.' : 'Every space is hidden.'}</p>
          )}
          {filter === null && hidden.length > 0 && (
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
    </nav>
  )
}
