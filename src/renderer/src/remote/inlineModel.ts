import type { ClaunesEvents, SessionId, SessionSummary } from '../../../shared/contracts'
import type { RemoteOpenGroup, RemoteStatus } from '../../../shared/remote'
import { LOCAL_TAG } from '../../../shared/provider'
import { needsMeList } from '../../../main/overview/needsMe'
import { shownHostId, type OpenTarget } from './remoteSectionModel'

/**
 * Slice 128b (decisions 1502-1510): the rules of the inline view, pure. A remote session opens as the route `remote-session` in this window;
 * the window does not switch. The JSX files only wire these functions.
 */

/** `remote:inline`: the state of the session open inline. */
export type InlineStatus = ClaunesEvents['remote:inline']
export type InlineState = InlineStatus['state']

/** The detail route of an inline session. `hostId` null is This Mac (while the window shows another Mac, P7). */
export type RemoteSessionRouteValue = {
  kind: 'remote-session'
  hostId: string | null
  sessionId: SessionId
}

/** Where a row belongs: the Mac that runs the session. */
export interface RemoteRef {
  hostId: string | null
  name: string
}

/**
 * Rule 9: a session of the side the window shows is a normal `session` route; any other side's session is `remote-session`. Never a switch:
 * a window that is still connecting shows This Mac, so a session of the host it connects to is another side.
 */
export function openRoute(target: OpenTarget, status: RemoteStatus): { kind: 'session'; sessionId: SessionId } | RemoteSessionRouteValue {
  if (target.hostId === shownHostId(status)) return { kind: 'session', sessionId: target.sessionId }
  return { kind: 'remote-session', hostId: target.hostId, sessionId: target.sessionId }
}

/** A Remote row click, a NEEDS ME or switcher row of another Mac, or a `remote:open-session` notification click. It only selects a route. */
export function openRemoteRow(target: OpenTarget, status: RemoteStatus, select: (route: { kind: string; [key: string]: unknown }) => void): void {
  select(openRoute(target, status))
}

/** Rule 8 (P5, P9): what the badge in the session header says. `retry` is the `Retry` button (`remote.retryWatch`). */
export interface BadgeView {
  text: string
  state: InlineState
  retry: boolean
}

export function badgeOf(inline: Pick<InlineStatus, 'state' | 'name' | 'error'>): BadgeView {
  switch (inline.state) {
    case 'open':
      return { text: `● ${inline.name}`, state: 'open', retry: false }
    case 'reconnecting':
      return { text: `● ${inline.name} · Reconnecting…`, state: 'reconnecting', retry: false }
    case 'failed':
      // A refusal (`too many clients`) comes with its own text; anything else is the plain unreachable line.
      return { text: inline.error ?? `${inline.name} is not reachable.`, state: 'failed', retry: true }
  }
}

/** Rule 8: send, answer, stop and the setters are disabled with this tooltip unless the state is `open`; null means enabled. */
export function offlineReason(state: InlineState, name: string): string | null {
  return state === 'open' ? null : `Not connected to ${name}.`
}

/**
 * Rule 14: `remote.setInline` with the host the window shows is a silent no-op, so a new target is preceded by `setInline(null)`; the calls go in order.
 * FIX 1: `close()` waits one macrotask. A hop from one session of a Mac to another (unmount, then mount in the same turn) sends only the new
 * target, so main keeps the full connection (`stayedOnHost`) instead of demoting and promoting it again, which would be a reconnect per hop.
 * A move to another Mac or to This Mac, and a first open, still send `null` first; an unmount nobody follows sends it after the wait.
 */
export function createInlineLink(setInline: (target: { hostId: string | null; sessionId: SessionId } | null) => Promise<void>): {
  open(target: { hostId: string | null; sessionId: SessionId }): Promise<void>
  close(): Promise<void>
} {
  type Target = { hostId: string | null; sessionId: SessionId }
  let chain: Promise<void> = Promise.resolve()
  let last: Target | null = null
  let pending: { timer: ReturnType<typeof setTimeout>; done: Promise<void>; release(): void } | null = null
  const run = (target: Target | null): Promise<void> => {
    last = target
    const next = chain.then(() => setInline(target))
    chain = next.catch(() => undefined)
    return next
  }
  const clearThenOpen = (target: Target): Promise<void> => {
    run(null).catch(() => undefined)
    return run(target)
  }
  return {
    open(target) {
      const waiting = pending
      if (waiting === null) return clearThenOpen(target)
      clearTimeout(waiting.timer)
      pending = null
      const sameMac = last !== null && last.hostId !== null && last.hostId === target.hostId
      const opened = sameMac ? run(target) : clearThenOpen(target)
      waiting.release()
      return opened
    },
    close() {
      if (pending !== null) return pending.done
      let release = (): void => undefined
      const done = new Promise<void>((resolve) => (release = resolve))
      const timer = setTimeout(() => {
        pending = null
        run(null).then(release, release)
      }, 0)
      pending = { timer, done, release }
      return done
    }
  }
}

/** The summary the route shows: the newest pushed one (`remote:inline-summary`) of this session, else the row of the host's group. */
export function inlineSummaryOf(sessionId: SessionId, group: RemoteOpenGroup | undefined, pushed: SessionSummary | null): SessionSummary | null {
  if (pushed !== null && pushed.id === sessionId) return pushed
  return group?.sessions.find((s) => s.id === sessionId) ?? null
}

export type RouteFallback = { action: 'stay' } | { action: 'session'; sessionId: SessionId } | { action: 'home' }

/**
 * Rule 14: a prune (the host removed, or it became the shown side) clears the target without an event. When the host leaves `remote.open()` the
 * route falls back to a normal `session` route if the window shows that side now, else Home. `groups` null: the first answer is not here yet.
 */
export function routeFallback(route: { hostId: string | null; sessionId: SessionId }, groups: readonly RemoteOpenGroup[] | null, shown: string | null): RouteFallback {
  if (groups === null || groups.some((g) => g.hostId === route.hostId)) return { action: 'stay' }
  return route.hostId === shown ? { action: 'session', sessionId: route.sessionId } : { action: 'home' }
}

/** One row of an own list: the session and the Mac it runs on (null: the side the window shows, no label). */
export interface ListEntry {
  summary: SessionSummary
  remote: RemoteRef | null
}

/**
 * Rule 10: the needs-you sessions of every `open` group join the window's own, in the NEEDS ME order. A group that is connecting or unreachable
 * adds nothing, even with old rows. The groups never hold the shown side, so a row without a label is always the shown side's.
 */
export function needsMeEntries(own: readonly SessionSummary[], groups: readonly RemoteOpenGroup[]): ListEntry[] {
  const labelled = new Map<SessionSummary, RemoteRef>()
  const all = [...own]
  for (const g of groups) {
    if (g.state !== 'open') continue
    for (const s of g.sessions) {
      labelled.set(s, { hostId: g.hostId, name: g.name })
      all.push(s)
    }
  }
  return needsMeList(all).map((summary) => ({ summary, remote: labelled.get(summary) ?? null }))
}

/** Rule 10: what the quick switcher searches: the window's live Claunes sessions, then those of every `open` group, labelled. */
export function switcherEntries(own: readonly SessionSummary[], groups: readonly RemoteOpenGroup[]): ListEntry[] {
  const live = (s: SessionSummary): boolean => s.origin === 'claunes' && s.status !== 'done'
  const entries: ListEntry[] = own.filter(live).map((summary) => ({ summary, remote: null }))
  for (const g of groups) {
    if (g.state !== 'open') continue
    for (const summary of g.sessions) if (live(summary)) entries.push({ summary, remote: { hostId: g.hostId, name: g.name } })
  }
  return entries
}

/**
 * Rule 13 (decision 1510): the log of an inline session is taken again when the connection came back (`open` after `reconnecting` or `failed`),
 * and when the first snapshot never arrived (it was asked before the connection was live).
 */
export function shouldRetakeLog(previous: InlineState | null, next: InlineState, ready: boolean): boolean {
  if (next !== 'open') return false
  return !ready || (previous !== null && previous !== 'open')
}

/**
 * FIX 2 (decision 1504): the agent a session of another Mac runs on. The window has no account for it, so it is read from the summary: the field
 * the host sets (`provider`, from the session's account; a chat before its first turn carries neither a mode nor a thread), else what a Codex or
 * Copilot summary carries, else Claude.
 */
export function inlineProvider(summary: Pick<SessionSummary, 'provider' | 'codexMode' | 'codexThreadId' | 'copilotMode' | 'copilotSessionId'>): 'claude' | 'codex' | 'copilot' {
  if (summary.provider !== undefined) return summary.provider === 'local' ? 'claude' : summary.provider // slice 186 (P23): a local session reads as a Claude one
  if (summary.copilotMode || summary.copilotSessionId) return 'copilot'
  if (summary.codexMode || summary.codexThreadId) return 'codex'
  return 'claude'
}

/** Slice 186c (B10.8, P23): the muted tag of the row of a session of another Mac whose account there is a local model account; null for every other. */
export function inlineProviderTag(summary: Pick<SessionSummary, 'provider'>): string | null {
  return summary.provider === 'local' ? LOCAL_TAG : null
}
