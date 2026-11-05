import type { Account, AccountStatus, Profile, Space, SessionSummary } from '../../../shared/contracts'
import { accountOfProfile, profileRowLabel } from '../accounts/labels'

/** Pure helpers of the Spaces section (decisions 77, 78); the component only wires them to the API. */

/** With no filter the sidebar lists this many spaces (newest activity first) and offers "Show all". */
export const SPACES_SHOWN = 15

/** Spaces whose folder name contains the query, case-insensitively. An empty query keeps everything. */
export function filterSpaces(spaces: readonly Space[], query: string): Space[] {
  const needle = query.trim().toLowerCase()
  return needle === '' ? [...spaces] : spaces.filter((s) => s.name.toLowerCase().includes(needle))
}

export function splitSpaces(spaces: readonly Space[]): { visible: Space[]; hidden: Space[] } {
  return { visible: spaces.filter((s) => !s.hidden), hidden: spaces.filter((s) => s.hidden) }
}

/** Visible spaces for the section: filtered by name (a filter searches all of them), else the newest 15 unless `showAll`. */
export function visibleSpaces(spaces: readonly Space[], options: { query: string; showAll: boolean; limit?: number }): { shown: Space[]; more: number } {
  const matching = filterSpaces(splitSpaces(spaces).visible, options.query)
  if (options.query.trim() !== '' || options.showAll) return { shown: matching, more: 0 }
  const limit = options.limit ?? SPACES_SHOWN
  return { shown: matching.slice(0, limit), more: Math.max(0, matching.length - limit) }
}

/** The folder a space lives in, as a hint under its name: the parent path with the home directory shortened to `~`. */
export function pathHint(path: string): string {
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
