import type { Account, AccountStatus, Profile, Space, SessionSummary } from '../../../shared/contracts'
import { isWindowsPath } from '../../../shared/folderName'
import { accountOfProfile, profileRowLabel } from '../accounts/labels'
import { fuzzyScore } from '../overview/fuzzy'
import type { Route } from '../shell/store'

/** Pure helpers of the Spaces section (decisions 77, 78); the component only wires them to the API. */

/** Slice 157 (P11): spaces whose folder name matches the query like Cmd+K does (a fuzzy subsequence). An empty query keeps everything; the order is kept. */
export function filterSpaces(spaces: readonly Space[], query: string): Space[] {
  const needle = query.trim()
  return needle === '' ? [...spaces] : spaces.filter((s) => fuzzyScore(needle, s.name) > 0)
}

export function splitSpaces(spaces: readonly Space[]): { visible: Space[]; hidden: Space[] } {
  return { visible: spaces.filter((s) => !s.hidden), hidden: spaces.filter((s) => s.hidden) }
}

/**
 * Visible spaces for the section (slice 51, P5): a name query or `showAll` lists every match; otherwise only spaces with an
 * open session plus `keepPath` (the space being looked at, P6) are listed and the rest is counted in `more`.
 * `alsoOpen` (slice 134b, P2): spaces open only on another Mac count as open. `collapsible` is true while "Show fewer" would hide something.
 */
export function visibleSpaces(spaces: readonly Space[], options: { query: string; showAll: boolean; keepPath?: string | null; alsoOpen?: ReadonlySet<string> }): { shown: Space[]; more: number; collapsible: boolean } {
  const matching = filterSpaces(splitSpaces(spaces).visible, options.query)
  const inView = (s: Space): boolean => s.active.length > 0 || options.alsoOpen?.has(s.path) === true || s.path === options.keepPath
  if (options.query.trim() !== '' || options.showAll) return { shown: matching, more: 0, collapsible: matching.some((s) => !inView(s)) }
  const shown = matching.filter(inView)
  const more = matching.length - shown.length
  return { shown, more, collapsible: more > 0 }
}

/** Slice 51 (P6): the path of the space the route or the selected session belongs to, so it stays listed while the list is collapsed. */
export function selectedSpacePath(spaces: readonly Pick<Space, 'path' | 'active' | 'done'>[], route: Route, activeId: string | null): string | null {
  if (route.kind === 'space') return String(route['path'])
  if (activeId === null) return null
  const owner = spaces.find((s) => s.active.some((x) => x.id === activeId) || s.done.some((x) => x.id === activeId))
  return owner ? owner.path : null
}

/** The folder a space lives in, as a hint under its name: the parent path with the home directory shortened to `~`. */
export function pathHint(path: string): string {
  if (isWindowsPath(path)) {
    const trimmed = path.replace(/[\\/]+$/, '')
    let parent = trimmed.replace(/[\\/][^\\/]*$/, '')
    if (/^[A-Za-z]:$/.test(parent)) parent = `${parent}\\`
    return parent.replace(/^[A-Za-z]:[\\/]Users[\\/][^\\/]+(?=[\\/]|$)/i, '~')
  }
  const parent = path.replace(/\/[^/]*$/, '') || '/'
  return parent.replace(/^\/Users\/[^/]+(?=\/|$)/, '~')
}

/** Sessions from outside Claunes (archive imports, terminal sessions) are history, not Claunes sessions. */
export function historyMarker(s: Pick<SessionSummary, 'origin'>): 'history' | null {
  return s.origin === 'claunes' ? null : 'history'
}

/** The Done group is cut at 50 per space; the rest is reached through the archive. */
export function shouldOfferArchiveLink(space: Pick<Space, 'done' | 'historyCount'>): boolean {
  return space.historyCount > space.done.length
}

export interface DefaultProfileItem {
  id: string | null
  label: string
  checked: boolean
}

/** What "+" on a space preselects (decision 88): the pin, else the last used profile. */
export function preselectProfileOf(space: Pick<Space, 'defaultProfileId' | 'lastProfileId'>): string | null {
  return space.defaultProfileId ?? space.lastProfileId
}

/** The "Default profile" submenu of a space (decision 88): "Last used (automatic)" first, then one item per startable profile. */
export function defaultProfileItems(
  space: Pick<Space, 'defaultProfileId'>,
  startable: readonly Profile[],
  accounts: readonly Account[],
  authByAccount: Readonly<Record<string, AccountStatus>>
): DefaultProfileItem[] {
  return [
    { id: null, label: 'Last used (automatic)', checked: space.defaultProfileId === null },
    ...startable.map((p) => {
      const account = accountOfProfile(p, accounts)
      return { id: p.id, label: profileRowLabel(p, account, authByAccount[account?.id ?? '']), checked: p.id === space.defaultProfileId }
    })
  ]
}

/** Decision 103: folder names shared by more than one space (hidden ones included, case-sensitive); only those get the parent-path hint. */
export function duplicateNames(spaces: readonly Pick<Space, 'name'>[]): Set<string> {
  const seen = new Set<string>()
  const dupes = new Set<string>()
  for (const s of spaces) {
    if (seen.has(s.name)) dupes.add(s.name)
    else seen.add(s.name)
  }
  return dupes
}

/** Decision 103: a space can be expanded only when it has Done or history sessions. */
export function canExpand(space: Pick<Space, 'historyCount'>): boolean {
  return space.historyCount > 0
}

/** Decision 103: new set with `path` added or removed; never mutates the input. Empty means every space is collapsed. */
export function toggleExpanded(expanded: ReadonlySet<string>, path: string): Set<string> {
  const next = new Set(expanded)
  if (!next.delete(path)) next.add(path)
  return next
}

export interface AutoExpandState {
  expanded: ReadonlySet<string>
  /** The last selected Done session this state expanded for; the same id never expands twice (the user may have collapsed it). */
  lastAuto: string | null
}

/** Decision 103: expands the space of a selected Done session once; returns the same object when nothing changes. */
export function autoExpand(state: AutoExpandState, spaces: readonly Pick<Space, 'path' | 'done'>[], selectedId: string | null): AutoExpandState {
  if (selectedId === null || selectedId === state.lastAuto) return state
  const owner = spaces.find((s) => s.done.some((d) => d.id === selectedId))
  if (!owner) return state
  return { expanded: new Set([...state.expanded, owner.path]), lastAuto: selectedId }
}

/** Slice 30: the Archive route of a space's "Show all" link: the folder plus its rolled-up Claude worktrees. */
export function archiveRouteOf(space: Pick<Space, 'path' | 'worktreePaths'>): { kind: 'archive'; projectPath: string; alsoProjectPaths: string[] } {
  return { kind: 'archive', projectPath: space.path, alsoProjectPaths: space.worktreePaths ?? [] }
}
