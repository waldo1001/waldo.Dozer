import type { SessionSummary, Space, SpaceLink } from '../../../shared/contracts'
import { folderName } from '../../../shared/folderName'
import type { RemoteOpenGroup } from '../../../shared/remote'
import { nestRows } from '../nested/tree'
import { folderKey } from './remoteFolders'

/**
 * Slice 134b (decisions 1551-1565): which local space an open chat of another Mac belongs in, and how its row is mixed into the space's rows.
 * Pure. A chat matches on the normalised origin of its repo (`originKey`, slice 134a), else on the folder name.
 */

/** One open chat of another Mac, as a row of a local space. */
export interface RemoteRow {
  hostId: string
  hostName: string
  session: SessionSummary
}

export interface RemoteMerge {
  /** Space path to the remote rows of that space, in group order. */
  bySpace: Map<string, RemoteRow[]>
  /** What did not match, per host group (slice 133 renders it). */
  leftovers: RemoteOpenGroup[]
}

/**
 * The path of the space a remote folder belongs in, or null (it stays in the Remote section). Hidden spaces are no candidates (P3).
 * With an origin: the spaces of that origin (one wins; several: the one with the folder's name, P13); none of them: the name rule among spaces
 * without an origin (P12, different origins never match by name). Without an origin: the name rule among all candidates.
 */
export function matchSpace(spaces: readonly Space[], remoteFolder: string, originKey: string | null): string | null {
  const candidates = spaces.filter((s) => s.hidden !== true)
  const name = folderName(remoteFolder)
  const byName = (list: readonly Space[]): string | null => {
    const hits = list.filter((s) => s.name === name)
    return hits.length === 1 ? hits[0]!.path : null
  }
  if (originKey === null) return byName(candidates)
  const same = candidates.filter((s) => s.originKey === originKey)
  if (same.length === 1) return same[0]!.path
  if (same.length > 1) return byName(same)
  return byName(candidates.filter((s) => s.originKey === null || s.originKey === undefined))
}

/** P4, P14 (135 P11: `links` first): while attached nothing merges. A group that gave up all its open chats and has no cut rows is dropped; one that gave up nothing is untouched. */
export function mergeRemote(spaces: readonly Space[], groups: readonly RemoteOpenGroup[], attached: boolean, links: readonly SpaceLink[] = []): RemoteMerge {
  const bySpace = new Map<string, RemoteRow[]>()
  if (attached) return { bySpace, leftovers: [...groups] }
  const leftovers: RemoteOpenGroup[] = []
  for (const g of groups) {
    if (g.hostId === null || g.state !== 'open') {
      leftovers.push(g)
      continue
    }
    const kept: SessionSummary[] = []
    for (const session of g.sessions) {
      const key = folderKey(session.projectPath)
      // Slice 135 (P11): a folder remembered for a visible space and this Mac counts first.
      const linked = links.find((l) => l.hostId === g.hostId && folderKey(l.remotePath) === key && spaces.some((s) => s.path === l.spacePath && s.hidden !== true))
      const path = linked !== undefined ? linked.spacePath : matchSpace(spaces, key, session.originKey ?? null)
      if (path === null) {
        kept.push(session)
        continue
      }
      const rows = bySpace.get(path) ?? []
      rows.push({ hostId: g.hostId, hostName: g.name, session })
      bySpace.set(path, rows)
    }
    if (kept.length === g.sessions.length) leftovers.push(g)
    else if (kept.length > 0 || g.more > 0) leftovers.push({ ...g, sessions: kept })
  }
  return { bySpace, leftovers }
}

export type MixedRow = { kind: 'local'; session: SessionSummary; depth: number } | { kind: 'remote'; row: RemoteRow; depth: number }

/** The newest of a session's start and end. ISO strings compare as text. */
export function activityOf(s: Pick<SessionSummary, 'startedAt' | 'endedAt'>): string {
  return s.endedAt !== null && s.endedAt !== undefined && s.endedAt > s.startedAt ? s.endedAt : s.startedAt
}

/**
 * Slice 259 (B2): the remote rows as units, a parent with its children (`nestRows`, per host), newest parent activity first.
 * A tie keeps the order of the hosts and, inside a host, of its list.
 */
function remoteUnits(remote: readonly RemoteRow[]): (MixedRow & { kind: 'remote' })[][] {
  const hosts = new Map<string, RemoteRow[]>()
  for (const row of remote) {
    const list = hosts.get(row.hostId) ?? []
    list.push(row)
    hosts.set(row.hostId, list)
  }
  const units: (MixedRow & { kind: 'remote' })[][] = []
  for (const rows of hosts.values()) {
    const byId = new Map(rows.map((r) => [r.session.id, r]))
    for (const { session, depth } of nestRows(rows.map((r) => r.session))) {
      const mixed = { kind: 'remote' as const, row: byId.get(session.id)!, depth }
      if (depth === 1 && units.length > 0) units[units.length - 1]!.push(mixed)
      else units.push([mixed])
    }
  }
  const at = (unit: readonly (MixedRow & { kind: 'remote' })[]): string => activityOf(unit[0]!.row.session)
  return units.sort((a, b) => (at(a) < at(b) ? 1 : at(a) > at(b) ? -1 : 0))
}

/**
 * P1: the local rows and the remote rows (each parent with its children) as units, newest activity first. The local order is kept; a remote
 * unit goes, whole, before the first local unit that is older than it, so a tie puts the local row first.
 */
export function mixRows(local: readonly { session: SessionSummary; depth: number }[], remote: readonly RemoteRow[]): MixedRow[] {
  const units: MixedRow[][] = []
  for (const row of local) {
    const mixed: MixedRow = { kind: 'local', session: row.session, depth: row.depth }
    if (row.depth === 1 && units.length > 0) units[units.length - 1]!.push(mixed)
    else units.push([mixed])
  }
  const pending = remoteUnits(remote)
  const out: MixedRow[] = []
  for (const unit of units) {
    const head = unit[0] as { kind: 'local'; session: SessionSummary }
    while (pending.length > 0 && activityOf(pending[0]![0]!.row.session) > activityOf(head.session)) out.push(...pending.shift()!)
    out.push(...unit)
  }
  for (const rest of pending) out.push(...rest)
  return out
}

/** P6: spaces open on any Mac first, then the newest activity (the newer of the space's and its newest remote row's), then name, then path. */
export function sortWithRemote(spaces: readonly Space[], bySpace: ReadonlyMap<string, readonly RemoteRow[]>): Space[] {
  const info = (s: Space): { open: boolean; at: string } => {
    const rows = bySpace.get(s.path) ?? []
    let at = s.lastActivityAt
    for (const r of rows) if (activityOf(r.session) > at) at = activityOf(r.session)
    return { open: s.active.length > 0 || rows.length > 0, at }
  }
  return spaces
    .map((s) => ({ s, ...info(s) }))
    .sort((a, b) => {
      if (a.open !== b.open) return a.open ? -1 : 1
      if (a.at !== b.at) return a.at < b.at ? 1 : -1
      return a.s.name.localeCompare(b.s.name) || a.s.path.localeCompare(b.s.path)
    })
    .map((x) => x.s)
}
