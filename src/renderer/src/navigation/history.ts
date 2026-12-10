/** Slice 158a (decisions 1831 to 1844): the history of places behind the Back and Forward buttons. Pure; no React, no DOM. */
import { isChatPath } from '../../../shared/chat'
import type { Account, Profile, ScheduleView, SessionId, SessionSummary, Space } from '../../../shared/contracts'
import type { RemoteOpenGroup } from '../../../shared/remote'
import type { Route } from '../shell/store'
import { normalizePath, routeTarget } from '../workspace/layout'

/** Where the window is, independent of tabs (P1). */
export type Place =
  | { kind: 'space'; path: string }
  | { kind: 'session'; sessionId: string }
  | { kind: 'remote-session'; hostId: string | null; sessionId: string }
  | { kind: 'screen'; route: Route }

export interface NavHistory {
  entries: Place[]
  /** -1 when empty. */
  index: number
}

/** P7: the history keeps 50 places, the list shows 15. */
export const NAV_LIMIT = 50
export const MENU_LIMIT = 15
export const EMPTY_HISTORY: NavHistory = { entries: [], index: -1 }

/** Everything `placeLabel` and `placeExists` need to know about the app. */
export interface PlaceContext {
  summaries: readonly SessionSummary[]
  listLoaded: boolean
  spaces: readonly Space[]
  spacesLoaded: boolean
  chatFolder: string
  remoteGroups: readonly RemoteOpenGroup[] | null
  profileById(id: string): Profile | undefined
  accountById(id: string): Account | undefined
  schedules: readonly ScheduleView[]
  schedulesLoaded: boolean
}

const SCREEN_KINDS = new Set(['home', 'settings', 'archive', 'brain', 'fixture', 'profile', 'account', 'schedule', 'history'])
const HOME: Place = { kind: 'screen', route: { kind: 'home' } }

/** Rule 1. `null` is "not a place worth recording" (a session that is not in the list). */
export function placeOf(route: Route, summaries: readonly SessionSummary[], visible: readonly SessionId[]): Place | null {
  if (route.kind === 'space' || route.kind === 'session') {
    const target = routeTarget(route, summaries, visible)
    if (target.kind === 'workspace') return { kind: 'space', path: target.path }
    if (target.kind === 'single') return { kind: 'session', sessionId: target.sessionId }
    return null
  }
  if (route.kind === 'remote-session') {
    return { kind: 'remote-session', hostId: ((route as Record<string, unknown>)['hostId'] as string | null | undefined) ?? null, sessionId: String((route as Record<string, unknown>)['sessionId']) }
  }
  return SCREEN_KINDS.has(route.kind) ? { kind: 'screen', route } : HOME
}

const field = (route: Route, name: string): string => {
  const value = (route as Record<string, unknown>)[name]
  return typeof value === 'string' ? value : ''
}

/** Rule 2. */
export function placeKey(place: Place): string {
  switch (place.kind) {
    case 'space':
      return `space:${place.path}`
    case 'session':
      return `session:${place.sessionId}`
    case 'remote-session':
      return `remote:${place.hostId ?? ''}:${place.sessionId}`
    case 'screen': {
      const r = place.route
      const id = field(r, 'profileId') || field(r, 'accountId') || field(r, 'scheduleId') || field(r, 'sessionId')
      return `screen:${r.kind}:${id}`
    }
  }
}

/** Rule 3 (P7, P14): like a browser, a new place drops the forward places. */
export function record(h: NavHistory, place: Place): NavHistory {
  const current = h.entries[h.index]
  if (current && placeKey(current) === placeKey(place)) return h
  let entries = [...h.entries.slice(0, h.index + 1), place]
  if (entries.length > NAV_LIMIT) entries = entries.slice(entries.length - NAV_LIMIT)
  return { entries, index: entries.length - 1 }
}

/** Rule 4 (P6): the nearest entry in `dir` that still exists; gone ones are skipped silently. */
export function step(h: NavHistory, dir: -1 | 1, exists: (p: Place) => boolean): NavHistory | null {
  for (let i = h.index + dir; i >= 0 && i < h.entries.length; i += dir) {
    if (exists(h.entries[i]!)) return { entries: h.entries, index: i }
  }
  return null
}

export function canStep(h: NavHistory, dir: -1 | 1, exists: (p: Place) => boolean): boolean {
  return step(h, dir, exists) !== null
}

/** Rule 5: the indexes of the existing entries in `dir`, nearest first, at most 15. */
export function menuEntries(h: NavHistory, dir: -1 | 1, exists: (p: Place) => boolean): number[] {
  const out: number[] = []
  for (let i = h.index + dir; i >= 0 && i < h.entries.length && out.length < MENU_LIMIT; i += dir) {
    if (exists(h.entries[i]!)) out.push(i)
  }
  return out
}

export function jump(h: NavHistory, index: number): NavHistory {
  return { entries: h.entries, index }
}

/** Rule 6. */
export function routeOfPlace(place: Place): Route {
  switch (place.kind) {
    case 'space':
      return { kind: 'space', path: place.path }
    case 'session':
      return { kind: 'session', sessionId: place.sessionId }
    case 'remote-session':
      return { kind: 'remote-session', hostId: place.hostId, sessionId: place.sessionId }
    case 'screen':
      return place.route
  }
}

const lastSegment = (path: string): string => normalizePath(path).split(/[\\/]/).filter(Boolean).pop() ?? path
const titleOf = (list: readonly SessionSummary[], id: string): string => list.find((s) => s.id === id)?.title ?? 'Session'

/** Rule 7 (P9). */
export function placeLabel(place: Place, ctx: PlaceContext): string {
  switch (place.kind) {
    case 'space':
      if (isChatPath(place.path, ctx.chatFolder)) return 'Chats'
      return ctx.spaces.find((s) => normalizePath(s.path) === normalizePath(place.path))?.name ?? lastSegment(place.path)
    case 'session':
      return titleOf(ctx.summaries, place.sessionId)
    case 'remote-session': {
      const group = ctx.remoteGroups?.find((g) => g.hostId === place.hostId)
      return titleOf(group?.sessions ?? [], place.sessionId)
    }
    case 'screen': {
      const r = place.route
      switch (r.kind) {
        case 'settings':
          return 'Settings'
        case 'brain':
          return 'Agents'
        case 'archive':
          return 'Archive'
        case 'fixture':
          return 'Chat fixture'
        case 'account':
          return ctx.accountById(field(r, 'accountId'))?.label ?? 'Account'
        case 'profile':
          return ctx.profileById(field(r, 'profileId'))?.name ?? 'Profile'
        case 'schedule':
          return ctx.schedules.find((s) => s.id === field(r, 'scheduleId'))?.name ?? 'Schedule'
        case 'history':
          return titleOf(ctx.summaries, field(r, 'sessionId'))
        default:
          return 'Home'
      }
    }
  }
}

/** Rule 8 (P6). While a list has not arrived yet, a place counts as existing. */
export function placeExists(place: Place, ctx: PlaceContext): boolean {
  switch (place.kind) {
    case 'space':
      return isChatPath(place.path, ctx.chatFolder) || !ctx.spacesLoaded || ctx.spaces.some((s) => normalizePath(s.path) === normalizePath(place.path))
    case 'session':
      return !ctx.listLoaded || ctx.summaries.some((s) => s.id === place.sessionId)
    case 'remote-session':
      return true
    case 'screen': {
      const r = place.route
      if (r.kind === 'profile') return ctx.profileById(field(r, 'profileId')) !== undefined
      if (r.kind === 'account') return ctx.accountById(field(r, 'accountId')) !== undefined
      if (r.kind === 'schedule') return !ctx.schedulesLoaded || ctx.schedules.some((s) => s.id === field(r, 'scheduleId'))
      return true
    }
  }
}
