// Slice 62b (decisions 581-604, B24): the sidebar tree of nested sessions. Pure.
import type { SessionSummary } from '../../../shared/contracts'

export interface NestRow {
  session: SessionSummary
  depth: 0 | 1
}

/**
 * Top-level rows keep the order of `active`. A session whose parent is also in `active` (and is itself top-level) goes right after that
 * parent, children in start order (`startedAt`, then `id`, P16), at depth 1. A child whose parent is not in `active` stays top-level in
 * its place. There are no grandchildren (decision P3); one that exists anyway stays top-level rather than vanish.
 */
export function nestRows(active: readonly SessionSummary[]): NestRow[] {
  const present = new Set(active.map((s) => s.id))
  const byId = new Map(active.map((s) => [s.id, s]))
  const isChild = (s: SessionSummary): boolean => {
    const parentId = s.parentSessionId
    if (!parentId || parentId === s.id || !present.has(parentId)) return false
    const parent = byId.get(parentId)
    // A parent that is itself a child would make a second level: this one stays top-level.
    return !(parent?.parentSessionId && present.has(parent.parentSessionId) && parent.parentSessionId !== parent.id)
  }
  const children = new Map<string, SessionSummary[]>()
  for (const s of active) {
    if (!isChild(s)) continue
    const list = children.get(s.parentSessionId as string) ?? []
    list.push(s)
    children.set(s.parentSessionId as string, list)
  }
  for (const list of children.values()) {
    list.sort((a, b) => (a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  }
  const rows: NestRow[] = []
  for (const s of active) {
    if (isChild(s)) continue
    rows.push({ session: s, depth: 0 })
    for (const c of children.get(s.id) ?? []) rows.push({ session: c, depth: 1 })
  }
  return rows
}

/** Slice 259 (P3): `nestRows` for a list that is sorted by urgency: a parent with its children stands where the first of them stood. */
export function nestRowsByFirst(list: readonly SessionSummary[]): NestRow[] {
  const index = new Map(list.map((s, i) => [s.id, i]))
  const units: NestRow[][] = []
  for (const row of nestRows(list)) {
    if (row.depth === 1 && units.length > 0) units[units.length - 1]!.push(row)
    else units.push([row])
  }
  const first = (unit: readonly NestRow[]): number => Math.min(...unit.map((r) => index.get(r.session.id)!))
  return units.sort((a, b) => first(a) - first(b)).flat()
}
