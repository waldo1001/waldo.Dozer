/** Slice 21b: the pure model of tabs and two panes per space (B1-B14). No React, no DOM; tested in tests/workspaceLayout.test.ts. */
import type { SessionId, SessionSummary } from '../../../shared/contracts'
import type { Route } from '../shell/store'

export type PaneIndex = 0 | 1
export interface SpaceLayout {
  /** The session of the left (0) and right (1) pane; null = none. */
  panes: [SessionId | null, SessionId | null]
  split: boolean
  /** Width share of the left pane, RATIO_MIN..RATIO_MAX. */
  ratio: number
  focused: PaneIndex
}
export interface WorkspaceState {
  version: 1
  /** Keyed by normalised path; key order = last write order (oldest first). */
  spaces: Record<string, SpaceLayout>
  lastSpace: string | null
}

export const WORKSPACE_STORAGE_KEY = 'claunes.workspaces'
export const MAX_REMEMBERED_SPACES = 200
export const RATIO_MIN = 0.3
export const RATIO_MAX = 0.7
export const RATIO_DEFAULT = 0.5
export const MIN_SPLIT_WIDTH = 720

export const EMPTY_LAYOUT: SpaceLayout = { panes: [null, null], split: false, ratio: RATIO_DEFAULT, focused: 0 }
export const EMPTY_STATE: WorkspaceState = { version: 1, spaces: {}, lastSpace: null }

/** Same rule as `buildSpaces.ts`: trailing slashes go, the root stays. */
export function normalizePath(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/, '') : path
}

/** B2: origin 'claunes', status not 'done', projectPath not ''. Slice 88b (B7.2): never a scheduled run. Slice 167 (B7.4): never a child of a run (`runIds` = the ids of the runs). */
export function isTab(summary: SessionSummary, runIds: ReadonlySet<string> = new Set()): boolean {
  return (
    summary.origin === 'claunes' &&
    summary.status !== 'done' &&
    summary.projectPath !== '' &&
    !summary.scheduleId &&
    !(summary.parentSessionId && runIds.has(summary.parentSessionId))
  )
}

/** Slice 167 (B7.4): the ids of the scheduled runs among `summaries`. */
function runIdsOf(summaries: readonly SessionSummary[]): Set<string> {
  return new Set(summaries.filter((s) => s.scheduleId).map((s) => s.id))
}

/** B2: the tabs of one space, oldest first (a stable order: an activity order would move tabs under the cursor), then by id. */
export function tabsOf(summaries: readonly SessionSummary[], path: string): SessionSummary[] {
  const wanted = normalizePath(path)
  const runIds = runIdsOf(summaries)
  return summaries
    .filter((s) => isTab(s, runIds) && normalizePath(s.projectPath) === wanted)
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

export function clampRatio(ratio: number): number {
  if (typeof ratio !== 'number' || Number.isNaN(ratio)) return RATIO_DEFAULT
  return Math.min(RATIO_MAX, Math.max(RATIO_MIN, ratio))
}

function sameLayout(a: SpaceLayout, b: SpaceLayout): boolean {
  return a.panes[0] === b.panes[0] && a.panes[1] === b.panes[1] && a.split === b.split && a.ratio === b.ratio && a.focused === b.focused
}

/** `next` unless it equals `layout`, then `layout` itself (so callers can compare by reference). */
function keep(layout: SpaceLayout, next: SpaceLayout): SpaceLayout {
  return sameLayout(layout, next) ? layout : next
}

/** B14, rules R1-R8 in this order. Referentially equal to the input when nothing changes. */
export function reconcileLayout(layout: SpaceLayout, tabIds: readonly SessionId[]): SpaceLayout {
  const has = (id: SessionId | null): id is SessionId => id !== null && tabIds.includes(id)
  // R1
  let left: SessionId | null = has(layout.panes[0]) ? layout.panes[0] : null
  let right: SessionId | null = has(layout.panes[1]) ? layout.panes[1] : null
  // R2
  const ratio = clampRatio(layout.ratio)
  // R3
  if (left !== null && left === right) right = tabIds.find((id) => id !== left) ?? null
  // R4
  let split = layout.split && tabIds.length >= 2
  // R5
  if (!split) right = null
  // R6
  if (split) {
    if (left === null) left = tabIds.find((id) => id !== right) ?? null
    if (right === null) right = tabIds.find((id) => id !== left) ?? null
  }
  // R7
  if (left === null && tabIds.length > 0) left = tabIds[0]!
  // R8
  const focused: PaneIndex = split && layout.focused === 1 ? 1 : 0
  split = split && right !== null
  return keep(layout, { panes: [left, right], split, ratio, focused })
}

/** B3: `id` into `pane`, focus it; the other pane never keeps the same id (it takes the first tab that is neither). */
export function showInPane(layout: SpaceLayout, id: SessionId, pane: PaneIndex, tabIds: readonly SessionId[]): SpaceLayout {
  if (!tabIds.includes(id)) return layout
  const other: PaneIndex = pane === 0 ? 1 : 0
  const panes: [SessionId | null, SessionId | null] = [layout.panes[0], layout.panes[1]]
  const displaced = panes[pane]
  panes[pane] = id
  if (panes[other] === id) panes[other] = tabIds.find((t) => t !== id && t !== displaced) ?? (displaced !== id ? displaced : null)
  return keep(layout, reconcileLayout({ ...layout, panes, focused: pane }, tabIds))
}

/** B3 menu: as showInPane, and `pane === 1` turns the split on first (needs two tabs). */
export function openInPane(layout: SpaceLayout, id: SessionId, pane: PaneIndex, tabIds: readonly SessionId[]): SpaceLayout {
  if (!tabIds.includes(id)) return layout
  if (pane === 1 && !layout.split) {
    if (tabIds.length < 2) return layout
    return showInPane({ ...layout, split: true }, id, 1, tabIds)
  }
  return showInPane(layout, id, pane, tabIds)
}

/** B5: the route named `id`: a session already in a pane gets that pane focused, any other replaces the focused pane. */
export function focusSession(layout: SpaceLayout, id: SessionId, tabIds: readonly SessionId[]): SpaceLayout {
  if (!tabIds.includes(id)) return layout
  const index = layout.panes.indexOf(id)
  if (index === 0 || (index === 1 && layout.split)) return focusPane(layout, index)
  return showInPane(layout, id, layout.focused, tabIds)
}

export function focusPane(layout: SpaceLayout, pane: PaneIndex): SpaceLayout {
  if (pane === layout.focused) return layout
  if (pane === 1 && (!layout.split || layout.panes[1] === null)) return layout
  return { ...layout, focused: pane }
}

/** B6: on gives the right pane the first tab that is not the left one and focuses it; off keeps the focused pane's session on the left. */
export function toggleSplit(layout: SpaceLayout, tabIds: readonly SessionId[]): SpaceLayout {
  if (layout.split) {
    const keepId = layout.panes[layout.focused] ?? layout.panes[0]
    return { ...layout, panes: [keepId, null], split: false, focused: 0 }
  }
  if (tabIds.length < 2) return layout
  const left = layout.panes[0] !== null && tabIds.includes(layout.panes[0]) ? layout.panes[0] : tabIds[0]!
  const right = tabIds.find((id) => id !== left)
  if (right === undefined) return layout
  return { ...layout, panes: [left, right], split: true, focused: 1 }
}

/** B11: next (+1) or previous (-1) tab in the focused pane, wrapping, skipping the other pane's session; unchanged with < 2 candidates. */
export function stepTab(layout: SpaceLayout, tabIds: readonly SessionId[], delta: 1 | -1): SpaceLayout {
  const otherId = layout.split ? layout.panes[layout.focused === 0 ? 1 : 0] : null
  const candidates = tabIds.filter((id) => id !== otherId)
  if (candidates.length < 2) return layout
  const current = layout.panes[layout.focused]
  const at = current === null ? -1 : candidates.indexOf(current)
  const next = at === -1 ? (delta === 1 ? candidates[0]! : candidates[candidates.length - 1]!) : candidates[(at + delta + candidates.length) % candidates.length]!
  return showInPane(layout, next, layout.focused, tabIds)
}

/** B7: two panes are rendered only with the split on and at least MIN_SPLIT_WIDTH of workspace width. */
export function splitVisible(layout: SpaceLayout, width: number): boolean {
  return layout.split && width >= MIN_SPLIT_WIDTH
}

/** B9: the sessions of the rendered panes, left first, nulls dropped. */
export function visibleSessions(layout: SpaceLayout, width: number): SessionId[] {
  const ids = splitVisible(layout, width) ? [layout.panes[0], layout.panes[1]] : [layout.panes[layout.focused]]
  return ids.filter((id): id is SessionId => id !== null)
}

/** Whether a session is in a pane that is rendered (the same rule as `visibleSessions`). */
export function isOnScreen(layout: SpaceLayout, id: SessionId, width: number): boolean {
  return visibleSessions(layout, width).includes(id)
}

/** B3: `active` is the focused pane's session; `shown` is the other pane's, only while two panes are rendered (below 720 px it is off screen). */
export function tabMark(layout: SpaceLayout, id: SessionId, width: number): 'active' | 'shown' | 'plain' {
  if (id === layout.panes[layout.focused]) return 'active'
  if (splitVisible(layout, width) && id === layout.panes[layout.focused === 0 ? 1 : 0]) return 'shown'
  return 'plain'
}

/** B3 menu: is "Show on the left/right" a no-op or impossible right now, and why (a title for the disabled right item). */
export function showOnState(layout: SpaceLayout, id: SessionId, tabCount: number, width: number, pane: PaneIndex): { disabled: boolean; title?: string } {
  const rendered = splitVisible(layout, width)
  if (pane === 0) return { disabled: layout.panes[0] === id && (rendered || layout.focused === 0) }
  if (tabCount < 2) return { disabled: true, title: 'Needs two live sessions' }
  if (width < MIN_SPLIT_WIDTH) return { disabled: true, title: 'Window too narrow for two panes' }
  return { disabled: rendered && layout.panes[1] === id }
}

function parseLayout(value: unknown): SpaceLayout | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const r = value as Record<string, unknown>
  const raw = Array.isArray(r['panes']) ? r['panes'] : []
  const pane = (i: number): SessionId | null => (typeof raw[i] === 'string' && raw[i] !== '' ? (raw[i] as string) : null)
  const ratio = typeof r['ratio'] === 'number' && Number.isFinite(r['ratio']) ? clampRatio(r['ratio']) : RATIO_DEFAULT
  const focused: PaneIndex = r['focused'] === 1 ? 1 : 0
  return { panes: [pane(0), pane(1)], split: r['split'] === true, ratio, focused }
}

/** B12: any error or unknown shape gives the empty state; entries are repaired field by field. */
export function parseWorkspaceState(raw: string | null): WorkspaceState {
  if (raw === null) return EMPTY_STATE
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return EMPTY_STATE
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return EMPTY_STATE
  const r = value as Record<string, unknown>
  if (r['version'] !== 1) return EMPTY_STATE
  const source = typeof r['spaces'] === 'object' && r['spaces'] !== null && !Array.isArray(r['spaces']) ? (r['spaces'] as Record<string, unknown>) : {}
  const entries: [string, SpaceLayout][] = []
  for (const [path, entry] of Object.entries(source)) {
    const parsed = parseLayout(entry)
    if (parsed) entries.push([normalizePath(path), parsed])
  }
  return {
    version: 1,
    spaces: Object.fromEntries(entries.slice(-MAX_REMEMBERED_SPACES)),
    lastSpace: typeof r['lastSpace'] === 'string' && r['lastSpace'] !== '' ? r['lastSpace'] : null
  }
}

export function serializeWorkspaceState(state: WorkspaceState): string {
  return JSON.stringify(state)
}

/** B12: the path moves to the end of the key order, the oldest entries beyond MAX_REMEMBERED_SPACES go, `lastSpace` is the path. */
export function rememberLayout(state: WorkspaceState, path: string, layout: SpaceLayout): WorkspaceState {
  const key = normalizePath(path)
  const entries = Object.entries(state.spaces).filter(([p]) => p !== key)
  entries.push([key, layout])
  return { version: 1, spaces: Object.fromEntries(entries.slice(-MAX_REMEMBERED_SPACES)), lastSpace: key }
}

export function layoutOf(state: WorkspaceState, path: string): SpaceLayout {
  const key = normalizePath(path)
  return Object.hasOwn(state.spaces, key) ? state.spaces[key]! : EMPTY_LAYOUT
}

/** B1/B11: the space of the current route (`space` → its path; `session` → the summary's normalised projectPath), else null. */
export function currentSpacePath(route: Route, summaries: readonly SessionSummary[]): string | null {
  if (route.kind === 'space') return normalizePath(String(route['path']))
  if (route.kind === 'session') {
    const found = summaries.find((s) => s.id === String(route['sessionId']))
    return found && found.projectPath !== '' ? normalizePath(found.projectPath) : null
  }
  return null
}

/** B13: the remembered focused pane's session of the last space when it is a tab, else that space's first tab, else null. */
export function restoreTarget(state: WorkspaceState, summaries: readonly SessionSummary[]): SessionId | null {
  if (state.lastSpace === null) return null
  const tabs = tabsOf(summaries, state.lastSpace)
  if (tabs.length === 0) return null
  const stored = layoutOf(state, state.lastSpace)
  const id = stored.panes[stored.focused]
  return id !== null && tabs.some((t) => t.id === id) ? id : tabs[0]!.id
}

export type RouteTarget = { kind: 'workspace'; path: string; focus: SessionId | null } | { kind: 'single'; sessionId: SessionId } | { kind: 'missing' }

/** B1. Only `session` and `space` routes are passed; `visible` = `WorkspaceValue.visible`. */
export function routeTarget(route: Route, summaries: readonly SessionSummary[], visible: readonly SessionId[]): RouteTarget {
  const fields = route as Record<string, unknown>
  if (route.kind === 'space') return { kind: 'workspace', path: normalizePath(String(fields['path'])), focus: null }
  const id = String(fields['sessionId'])
  const found = summaries.find((s) => s.id === id)
  if (!found) return { kind: 'missing' }
  if (found.projectPath !== '' && (isTab(found, runIdsOf(summaries)) || visible.includes(id))) {
    return { kind: 'workspace', path: normalizePath(found.projectPath), focus: id }
  }
  return { kind: 'single', sessionId: id }
}
