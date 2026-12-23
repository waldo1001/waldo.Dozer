import { folderName } from '../../../shared/folderName'
import type { ScheduledEntry } from './model'

/** Slice 166: the Scheduled section grouped per space (the folder a schedule runs in). Pure rules, no React. */
export interface ScheduledGroup {
  /** spaceKeyOf(projectPath): the folder, a Claude worktree cut to its repo. */
  key: string
  /** folderName(key), or `<parent>/<name>` on a name clash (B2). */
  label: string
  entries: ScheduledEntry[]
  /** Sum of openRuns.length of the entries. */
  openRuns: number
  /** `<entry label>: <attention>` per entry with a warning, in entry order. */
  warnings: string[]
}

export const SCHEDULED_OPEN_KEY = 'dozer.sidebar.scheduledOpen'

const WORKTREES = ['/.claude/worktrees/', '\\.claude\\worktrees\\']

/** B1 (P1): the folder a schedule belongs to; a Claude worktree belongs to its repo. Handles both separators (local paths can be Windows). */
export function spaceKeyOf(projectPath: string): string {
  let path = projectPath
  while (path.length > 1 && (path.endsWith('/') || path.endsWith('\\'))) path = path.slice(0, -1)
  for (const marker of WORKTREES) {
    const i = path.indexOf(marker)
    if (i > 0) return path.slice(0, i)
  }
  return path
}

/** The parent folder's name of a key, or null when the parent is the root or empty. */
function parentName(key: string): string | null {
  const parent = key.slice(0, Math.max(key.lastIndexOf('/'), key.lastIndexOf('\\')))
  if (parent === '' || parent === '/' || parent === '\\') return null
  return folderName(parent)
}

/**
 * B2 (P1, P3): one group per space, labelled by folder name (`parent/name` on a clash), sorted by label then key. Slice 210b (B5.7): a group whose
 * `nameOf(key)` is a string (the folder of an operator) is labelled by it.
 */
export function scheduledGroups(entries: readonly ScheduledEntry[], nameOf?: (key: string) => string | null): ScheduledGroup[] {
  const byKey = new Map<string, ScheduledEntry[]>()
  for (const entry of entries) {
    const key = spaceKeyOf(entry.schedule.projectPath)
    const list = byKey.get(key)
    if (list) list.push(entry)
    else byKey.set(key, [entry])
  }
  const names = new Map<string, number>()
  for (const key of byKey.keys()) names.set(folderName(key), (names.get(folderName(key)) ?? 0) + 1)
  const groups: ScheduledGroup[] = [...byKey.entries()].map(([key, list]) => {
    const name = folderName(key)
    const parent = (names.get(name) ?? 0) > 1 ? parentName(key) : null
    return {
      key,
      label: nameOf?.(key) ?? (parent === null ? name : `${parent}/${name}`),
      entries: list,
      openRuns: list.reduce((sum, e) => sum + e.openRuns.length, 0),
      warnings: list.filter((e) => e.schedule.attention !== null && e.schedule.attention !== '').map((e) => `${e.label}: ${e.schedule.attention}`)
    }
  })
  return groups.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
}

/** B7: anything that is not a JSON array of strings gives an empty set; non-strings in an array are dropped. */
export function parseOpenGroups(raw: string | null): Set<string> {
  if (raw === null) return new Set()
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return new Set()
    return new Set(value.filter((v): v is string => typeof v === 'string'))
  } catch {
    return new Set()
  }
}

export function serializeOpenGroups(open: ReadonlySet<string>): string {
  return JSON.stringify([...open].sort())
}

/** B8 (P9), slice 168: the group that holds the open schedule screen, the run (open or closed) or the listed run child that is selected; else null. */
export function groupOfSelection(groups: readonly ScheduledGroup[], activeId: string | null, activeScheduleId: string | null): string | null {
  for (const group of groups) {
    for (const { schedule, openRuns, doneRuns, children } of group.entries) {
      if (activeScheduleId !== null && schedule.id === activeScheduleId) return group.key
      if (activeId !== null && (openRuns.some((s) => s.id === activeId) || doneRuns.some((s) => s.id === activeId))) return group.key
      if (activeId !== null && [...children.values()].some((kids) => kids.some((s) => s.id === activeId))) return group.key
    }
  }
  return null
}

/** B4: the aria-label of a group header. */
export function groupLabelText(label: string, expanded: boolean): string {
  return expanded ? `Collapse ${label}` : `Expand ${label}`
}
