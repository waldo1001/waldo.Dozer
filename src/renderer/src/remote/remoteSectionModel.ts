import type { SessionId, SessionSummary } from '../../../shared/contracts'
import type { RemoteOpenGroup, RemoteState, RemoteStatus } from '../../../shared/remote'
import { switchNeedsConfirm } from './remoteModel'

/** Slice 127c (decision 1496): the heading of the section under Scheduled. */
export const REMOTE_HEADING = 'Remote'

/** Slice 127c (decision 1492): the one session to open once the window has switched; lives in `sessionStorage`, so it dies with the window. */
export const OPEN_AFTER_SWITCH_KEY = 'claunes.openAfterSwitch'

/** A key older than this is stale (an abandoned switch): it opens nothing. A beyond-spec guard; an attach takes seconds, a slow one under a minute. */
export const OPEN_AFTER_SWITCH_MAX_AGE_MS = 10 * 60 * 1000

/** Where a row opens: `hostId` null is This Mac. */
export interface OpenTarget {
  hostId: string | null
  sessionId: SessionId
}

/** The part of `Storage` the section uses (`sessionStorage` in the window, a map in tests). */
export interface PendingStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** Decision 1496: the section shows only when at least one host (or This Mac while attached) has a group. */
export function remoteSectionVisible(groups: readonly RemoteOpenGroup[]): boolean {
  return groups.length > 0
}

/** What a group shows under its name: its rows, or one line (and `Retry` for an unreachable host). */
export function groupBody(group: RemoteOpenGroup): { kind: 'rows' | 'line'; line: string | null; retry: boolean } {
  if (group.state === 'connecting') return { kind: 'line', line: `Connecting to ${group.name}…`, retry: false }
  if (group.state === 'unreachable') return { kind: 'line', line: `${group.name} is not reachable.`, retry: true }
  if (group.sessions.length === 0) return { kind: 'line', line: `Nothing open on ${group.name}.`, retry: false }
  return { kind: 'rows', line: null, retry: false }
}

/** Decision 1498: below the rows of a group that was cut at 20. */
export function moreLine(group: RemoteOpenGroup): string | null {
  return group.more > 0 ? `and ${group.more} more on ${group.name}` : null
}

/** The side the window shows now: the attached host's id, or null for This Mac (also while connecting or failed). */
export function shownHostId(status: RemoteStatus): string | null {
  return status.showsHost ? status.hostId : null
}

/**
 * Decision 1492: a session of the side the window already shows is selected; any other side is switched to, and with draft text the
 * switch asks first (the rules of the host switch, `switchNeedsConfirm`). While the window is still connecting to that very host
 * (an earlier click), the switch is already on its way: `retarget` only replaces the stored session (a second `attach` is refused).
 */
export function openPlan(status: RemoteStatus, target: OpenTarget, hasDraftText: boolean): 'select' | 'confirm' | 'switch' | 'retarget' {
  if (target.hostId === shownHostId(status)) return 'select'
  if (status.state === 'connecting' && target.hostId !== null && status.hostId === target.hostId) return 'retarget'
  return switchNeedsConfirm(status, { id: target.hostId, label: '', checked: false }, hasDraftText) ? 'confirm' : 'switch'
}

function storeTarget(target: OpenTarget, storage: PendingStorage, now: number): void {
  storage.setItem(OPEN_AFTER_SWITCH_KEY, JSON.stringify({ hostId: target.hostId, sessionId: target.sessionId, at: now }))
}

/**
 * Stores the target, then switches through the existing path (`choose`: `remote.attach(hostId)`, or `remote.detach()` for null). A
 * refused switch puts the key back as it was (removed, or the key of a switch that is still on its way) and rethrows, so a window that
 * did not reload opens nothing later.
 */
export async function startSwitchAndOpen(target: OpenTarget, storage: PendingStorage, choose: (hostId: string | null) => Promise<void>, now: number = Date.now()): Promise<void> {
  const previous = storage.getItem(OPEN_AFTER_SWITCH_KEY)
  storeTarget(target, storage, now)
  try {
    await choose(target.hostId)
  } catch (error) {
    if (previous === null) storage.removeItem(OPEN_AFTER_SWITCH_KEY)
    else storage.setItem(OPEN_AFTER_SWITCH_KEY, previous)
    throw error
  }
}

/**
 * A status change that ends a switch without the reload that would open the stored session: `failed`, or `connecting` to `detached` (This
 * Mac picked while connecting; `detach` does not reload). The key is removed; returns whether it was. Every other move keeps it.
 */
export function dropPendingOnStatus(storage: PendingStorage, previous: RemoteState | null, next: RemoteState): boolean {
  if (next !== 'failed' && !(previous === 'connecting' && next === 'detached')) return false
  storage.removeItem(OPEN_AFTER_SWITCH_KEY)
  return true
}

export interface RequestOpenArgs {
  target: OpenTarget
  status: RemoteStatus
  hasDraftText: boolean
  storage: PendingStorage
  choose(hostId: string | null): Promise<void>
  select(sessionId: SessionId): void
  now?: number
}

/** A row click or `remote:open-session`: `selected` (shown side), `confirm` (ask the draft question first), or `switching`. */
export async function requestOpen(args: RequestOpenArgs): Promise<'selected' | 'confirm' | 'switching'> {
  const plan = openPlan(args.status, args.target, args.hasDraftText)
  if (plan === 'select') {
    args.select(args.target.sessionId)
    return 'selected'
  }
  if (plan === 'confirm') return 'confirm'
  if (plan === 'retarget') {
    storeTarget(args.target, args.storage, args.now ?? Date.now())
    return 'switching'
  }
  await startSwitchAndOpen(args.target, args.storage, args.choose, args.now)
  return 'switching'
}

/** After the reload: the stored target, read once and cleared at once (a second reload opens nothing). Garbage and a stale key give null. */
export function takePendingOpen(storage: PendingStorage, now: number = Date.now()): OpenTarget | null {
  const raw = storage.getItem(OPEN_AFTER_SWITCH_KEY)
  if (raw === null) return null
  storage.removeItem(OPEN_AFTER_SWITCH_KEY)
  try {
    const value = JSON.parse(raw) as { hostId?: unknown; sessionId?: unknown; at?: unknown }
    if (typeof value.sessionId !== 'string' || (value.hostId !== null && typeof value.hostId !== 'string')) return null
    if (typeof value.at !== 'number' || now - value.at > OPEN_AFTER_SWITCH_MAX_AGE_MS) return null
    return { hostId: value.hostId, sessionId: value.sessionId }
  } catch {
    return null
  }
}

/**
 * Once the list is loaded: a listed id is selected, an unlisted one is dropped silently; until then wait. `shown` is the side the window
 * shows after the reload (`shownHostId` of `remote.status()`; `undefined` while not known yet): a target for another side is dropped, so an
 * abandoned switch can never open a session of the wrong Mac.
 */
export function resolvePendingOpen(pending: OpenTarget | null, listLoaded: boolean, summaries: readonly SessionSummary[], shown: string | null | undefined): { action: 'wait' } | { action: 'drop' } | { action: 'select'; sessionId: SessionId } {
  if (pending === null) return { action: 'drop' }
  if (!listLoaded || shown === undefined) return { action: 'wait' }
  if (pending.hostId !== shown) return { action: 'drop' }
  return summaries.some((s) => s.id === pending.sessionId) ? { action: 'select', sessionId: pending.sessionId } : { action: 'drop' }
}

export interface OpenFlowDeps {
  getStatus(): RemoteStatus
  hasDraftText(): boolean
  storage: PendingStorage
  choose(hostId: string | null): Promise<void>
  select(sessionId: SessionId): void
  /** The name shown in the draft question. */
  nameOf(target: OpenTarget): string
  /** The draft question opens (a value) or closes (null). */
  onAsk(asking: { target: OpenTarget; name: string } | null): void
  /** A refused switch (the error as thrown); `null` clears the last one. */
  onError(error: unknown): void
  now?(): number
}

/** The draft question flow of a click or a notification: `request`, then `confirm` (Switch) or `cancel`. The hook only mirrors its callbacks into state. */
export function createOpenFlow(deps: OpenFlowDeps): { request(target: OpenTarget): Promise<void>; confirm(): Promise<void>; cancel(): void } {
  let asking: { target: OpenTarget; name: string } | null = null
  const ask = (next: { target: OpenTarget; name: string } | null): void => {
    asking = next
    deps.onAsk(next)
  }
  return {
    async request(target) {
      deps.onError(null)
      ask(null)
      try {
        const result = await requestOpen({ target, status: deps.getStatus(), hasDraftText: deps.hasDraftText(), storage: deps.storage, choose: deps.choose, select: deps.select, now: deps.now?.() })
        if (result === 'confirm') ask({ target, name: deps.nameOf(target) })
      } catch (e) {
        deps.onError(e)
      }
    },
    async confirm() {
      if (!asking) return
      const target = asking.target
      ask(null)
      try {
        await startSwitchAndOpen(target, deps.storage, deps.choose, deps.now?.())
      } catch (e) {
        deps.onError(e)
      }
    },
    cancel() {
      ask(null)
    }
  }
}
