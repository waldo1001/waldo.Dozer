import type { Device } from '../../shared/device'
import type { RemoteHostEntry } from '../../shared/remote'
import { eventClassOf } from '../../shared/remoteClasses'
import type { FullState, RemoteWatch } from './watch'

/**
 * Slice 128a (decisions 1502-1510): the session open inline in this window, and where its calls and events go. At most one, because a
 * remote session opens as a single view (P2). `hostId` null is This Mac (P7: while the window shows another Mac). Pure of Electron.
 */
export interface InlineTarget {
  hostId: string | null
  sessionId: string
}

/** `remote:inline`. */
export interface InlineState {
  state: FullState
  hostId: string | null
  name: string
  error: string | null
}

/** Where one call goes: stays on this Mac, or over the full connection to another Mac. */
export type InlineRoute = { kind: 'local' } | { kind: 'host'; name: string; invoke(channel: string, args: unknown[]): Promise<unknown> }

/** What the router of the forwarder asks (the real registry is `Inline`). */
export interface InlineRouter {
  route(channel: string, args: unknown[], shown: ShownSide): InlineRoute | null
}

/** The side the window shows: `hostId` null while it shows This Mac. */
export interface ShownSide {
  showsHost: boolean
  hostId: string | null
}

export interface InlineDeps {
  watch: Pick<RemoteWatch, 'setFull' | 'invoke'>
  hostName(hostId: string): string
  /** `remote:inline` (the app sends it to every window). */
  emit(state: InlineState): void
  /** An event of the inline session goes to the windows past the window gate (`sendToWindows`). */
  send(event: string, payload: unknown): void
  /** The host the window shows now; null when it shows This Mac. */
  shownHostId(): string | null
  /** Slice 149: the word for this computer in the name of This side; default Mac. */
  device?: Device
}

export interface Inline extends InlineRouter {
  target(): InlineTarget | null
  /** A call on the Mac of the inline session (for the variants of 122e); rejects while that is This Mac or the connection is not live. */
  invoke(channel: string, args: unknown[]): Promise<unknown>
  /** Sets or clears the inline session; the promoted connection follows. */
  set(target: InlineTarget | null): void
  /** The state of a full connection (from the watch): it counts when it is the inline host's. */
  onFull(host: RemoteHostEntry, state: FullState, error: string | null): void
  /** An event that arrived over a full connection: it reaches the windows only when it is the inline session's. */
  onFullEvent(host: RemoteHostEntry, event: string, payload: unknown): void
  /** Slice 128b (rule 12): a summary of this Mac's own session; when it is the inline This Mac session it reaches the windows as `remote:inline-summary`. */
  onLocalSummary(summary: { id: string }): void
  /** Slice 135 (P9): the start dialog took the full connection to another Mac: the inline view shows Reconnecting. */
  suspend(): void
  /** Settings or the shown side changed: a target whose host is gone, is now the shown side, or is This Mac while the window shows none, ends. */
  prune(hostIds: readonly string[], shown: ShownSide): void
}

/** The session an event belongs to: `session:summary` carries it as `id`, every other session event as `sessionId`; null for the rest. */
export function sessionIdOf(event: string, payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null
  const value = (payload as { id?: unknown; sessionId?: unknown })[event === 'session:summary' ? 'id' : 'sessionId']
  return typeof value === 'string' ? value : null
}


/** Slice 128b (rule 12): the one name under which the summary of the inline session reaches a window. */
export const INLINE_SUMMARY = 'remote:inline-summary'

/** Validates what `remote.setInline` was given (the renderer is untrusted input). */
export function parseInlineTarget(value: unknown): InlineTarget | null {
  if (value === null) return null
  const t = value as { hostId?: unknown; sessionId?: unknown } | undefined
  if (typeof value !== 'object' || t === undefined || (t.hostId !== null && typeof t.hostId !== 'string') || typeof t.sessionId !== 'string' || t.sessionId === '') throw new Error('Unknown session.')
  return { hostId: t.hostId, sessionId: t.sessionId }
}

export function createInline(deps: InlineDeps): Inline {
  let current: InlineTarget | null = null
  let last: InlineState | null = null

  const nameOf = (hostId: string | null): string => (hostId === null ? `This ${deps.device ?? 'Mac'}` : deps.hostName(hostId))
  const emit = (state: FullState, hostId: string | null, error: string | null): void => {
    last = { state, hostId, name: nameOf(hostId), error }
    deps.emit(last)
  }

  return {
    target: () => current,

    invoke(channel, args) {
      const t = current
      if (t === null || t.hostId === null) return Promise.reject(new Error('Not connected to the host.'))
      return deps.watch.invoke(t.hostId, channel, args)
    },

    set(next) {
      if (next !== null && next.hostId !== null && next.hostId === deps.shownHostId()) return // the side the window shows: a normal session, never inline
      const same = current !== null && next !== null && current.hostId === next.hostId && current.sessionId === next.sessionId
      if (same) {
        if (last !== null) deps.emit(last)
        return
      }
      const stayedOnHost = current !== null && next !== null && current.hostId === next.hostId && last?.state === 'open'
      current = next
      if (!stayedOnHost) last = null
      if (next === null) {
        deps.watch.setFull(null)
        return
      }
      if (next.hostId === null) {
        deps.watch.setFull(null)
        emit('open', null, null)
        return
      }
      // Until the full connection says `open` the view is not connected (the draft stays, sending is off). Another session of the host that is open stays open.
      if (stayedOnHost) deps.emit(last!)
      else emit('reconnecting', next.hostId, null)
      deps.watch.setFull(next.hostId)
    },

    route(channel, args, shown) {
      const t = current
      // M-a: only a call whose first argument is the inline session's id is routed; every other call follows the old rules.
      if (t === null || typeof args[0] !== 'string' || args[0] !== t.sessionId) return null
      if (t.hostId === null) return shown.showsHost ? { kind: 'local' } : null
      if (shown.showsHost && shown.hostId === t.hostId) return null
      const hostId = t.hostId
      return { kind: 'host', name: nameOf(hostId), invoke: (c, a) => deps.watch.invoke(hostId, c, a) }
    },

    onFull(host, state, error) {
      if (current === null || current.hostId !== host.id) return
      emit(state, host.id, error)
    },

    onFullEvent(host, event, payload) {
      if (current === null || current.hostId !== host.id) return
      if (sessionIdOf(event, payload) !== current.sessionId) return
      // Rule 12: the summary of the inline session never travels as `session:summary` (every list of the window would take it for its own).
      deps.send(event === 'session:summary' ? INLINE_SUMMARY : event, payload)
    },

    onLocalSummary(summary) {
      if (current === null || current.hostId !== null || summary.id !== current.sessionId) return
      deps.send(INLINE_SUMMARY, summary)
    },

    suspend() {
      if (current === null || current.hostId === null) return
      emit('reconnecting', current.hostId, null)
    },

    prune(hostIds, shown) {
      const t = current
      if (t === null) return
      const gone = t.hostId === null ? !shown.showsHost : !hostIds.includes(t.hostId) || (shown.showsHost && shown.hostId === t.hostId)
      if (!gone) return
      current = null
      last = null
      deps.watch.setFull(null)
    }
  }
}

/**
 * The window gate (122d B3.8, with the payload of 128a): while the window shows a host, this Mac's own events do not reach it; the host's
 * arrive through `sendToWindows`. The events of the inline This Mac session (P7) pass.
 */
export function windowGateFor(showsHost: () => boolean, inline: () => Pick<Inline, 'target'> | null): (event: string, payload?: unknown) => boolean {
  return (event, payload) => {
    if (!showsHost() || eventClassOf(event) === 'local') return true
    const t = inline()?.target() ?? null
    // Rule 12: the summary of the inline This Mac session is sent as `remote:inline-summary` instead (`onLocalSummary`), never through this gate as itself.
    return t !== null && t.hostId === null && event !== 'session:summary' && sessionIdOf(event, payload) === t.sessionId
  }
}

let instance: Inline | null = null
/** The registry of the running app (set by `startRemoteWatch`); null before it and on Windows. */
export const inlineInstance = (): Inline | null => instance
export function setInlineInstance(next: Inline | null): void {
  instance = next
}
