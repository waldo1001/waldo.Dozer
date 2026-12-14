import type { Account, AccountId, Profile, SessionId, SessionStateChange, SessionStateKind, SessionSummary, Space } from '../../../../../shared/contracts'
import { accountOfSummary } from '../../../accounts/labels'
import { foldGroup, groupOf, orderGroups } from '../groups'

export interface TimelineSegment {
  from: number
  to: number
  state: SessionStateKind | 'unknown'
}
export interface TimelineRow {
  id: SessionId
  title: string
  accountId: AccountId | null
  segments: TimelineSegment[]
  doneAt: number | null
}
export interface TimelineGroup {
  id: string
  label: string
  rows: TimelineRow[]
}
export interface TimelineModel {
  groups: TimelineGroup[]
  totalWait: number
  longest: { ms: number; title: string } | null
}

export interface TimelineInput {
  changes: SessionStateChange[]
  summaries: SessionSummary[]
  accounts: Account[]
  profiles: Profile[]
  spaces: Space[]
  chatFolder: string
  since: number
  now: number
}

interface Built {
  row: TimelineRow
  rawTitle: string
  startedAt: number
  parent: SessionId | null
}

/**
 * Slice 170 behaviour 2: the rows of the Timeline. A row is an open Claunes session, or one that became Done at or after `since` (P6);
 * its segments follow its recorded changes, clipped to `[since, now]`, with a thin `unknown` piece for the time before the first change.
 */
export function toTimeline(input: TimelineInput): TimelineModel {
  const { since, now } = input
  const byId = new Map<SessionId, { at: number; state: SessionStateKind }[]>()
  for (const c of input.changes) {
    const list = byId.get(c.sessionId) ?? []
    list.push({ at: Date.parse(c.at), state: c.state })
    byId.set(c.sessionId, list)
  }
  for (const list of byId.values()) list.sort((a, b) => a.at - b.at)

  const built: (Built & { group: string })[] = []
  for (const s of input.summaries) {
    if (s.origin !== 'claunes' || s.trashedAt) continue
    const changes = byId.get(s.id) ?? []
    const last = changes[changes.length - 1]
    const doneAt = last && last.state === 'done' ? last.at : null
    if (s.status === 'done' && (doneAt === null || doneAt < since)) continue
    const segments: TimelineSegment[] = []
    const startedAt = Date.parse(s.startedAt)
    const unknownFrom = Math.max(startedAt, since)
    const unknownTo = Math.min(changes.length > 0 ? changes[0]!.at : now, now)
    if (unknownTo > unknownFrom) segments.push({ from: unknownFrom, to: unknownTo, state: 'unknown' })
    changes.forEach((c, i) => {
      if (c.state === 'done') return
      const from = Math.max(c.at, since)
      const next = changes[i + 1]
      const to = Math.min(next ? next.at : now, now)
      if (to > from) segments.push({ from, to, state: c.state })
    })
    const account = accountOfSummary(s, input.profiles, input.accounts)
    built.push({
      group: groupOf(s, input.spaces, input.chatFolder),
      rawTitle: s.title,
      startedAt,
      parent: s.parentSessionId ?? null,
      row: { id: s.id, title: s.title, accountId: account?.id ?? s.accountId ?? null, segments, doneAt }
    })
  }

  const groupIds = orderGroups(new Set(built.map((b) => b.group)), input.spaces)
  const kept = new Set(groupIds.map((g) => g.id))
  for (const b of built) b.group = foldGroup(b.group, kept)

  const order = (a: Built, b: Built): number => a.startedAt - b.startedAt || (a.row.id < b.row.id ? -1 : 1)
  const groups: TimelineGroup[] = []
  for (const g of groupIds) {
    const members = built.filter((b) => b.group === g.id)
    if (members.length === 0) continue
    const ids = new Set(members.map((m) => m.row.id))
    const nested = (m: Built): boolean => m.parent !== null && ids.has(m.parent) && m.parent !== m.row.id
    const rows: TimelineRow[] = []
    for (const top of members.filter((m) => !nested(m)).sort(order)) {
      rows.push(top.row)
      for (const child of members.filter((m) => nested(m) && m.parent === top.row.id).sort(order)) rows.push({ ...child.row, title: `↳ ${child.rawTitle}` })
    }
    // A child of a child, or a cycle: still shown, after the rest, in start order.
    const shown = new Set(rows.map((r) => r.id))
    for (const m of members.filter((x) => !shown.has(x.row.id)).sort(order)) rows.push(m.row)
    groups.push({ id: g.id, label: g.label, rows })
  }

  let totalWait = 0
  let longest: TimelineModel['longest'] = null
  for (const b of built) {
    for (const seg of b.row.segments) {
      if (seg.state !== 'waiting') continue
      const ms = seg.to - seg.from
      totalWait += ms
      if (!longest || ms > longest.ms) longest = { ms, title: b.rawTitle }
    }
  }
  return { groups, totalWait, longest }
}
