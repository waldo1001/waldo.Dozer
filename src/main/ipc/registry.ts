import { BrowserWindow, ipcMain } from 'electron'
import type { ClaunesApi, ClaunesEvents } from '../../shared/contracts'
import { EVENT_CHANNEL_PREFIX, channelFor, type ApiGroup } from '../../shared/ipc'
import { log } from '../platform/log'
import { apiRouter, type ApiHandler } from './router'

type Handlers<G extends ApiGroup> = ClaunesApi[G]

/** Registers one method as "<group>:<method>": in the router, and as the IPC handler a window's call reaches (slice 122, B1.3). */
export function registerMethod(group: ApiGroup, method: string, handler: ApiHandler): void {
  const channel = channelFor(group, method)
  apiRouter.register(channel, handler)
  ipcMain.handle(channel, (_event, ...args: unknown[]) => apiRouter.fromWindow(channel, args))
}

/**
 * Registers every method of one API group as an IPC handler "<group>:<method>".
 * Each slice calls this once from its own file in src/main/ipc/<group>.ts and adds that file to index.ts.
 * Handlers must validate their arguments: the renderer is untrusted input.
 */
export function registerGroup<G extends ApiGroup>(group: G, handlers: Handlers<G>): void {
  for (const [method, fn] of Object.entries(handlers as Record<string, ApiHandler>)) registerMethod(group, method, fn)
}

export type EventSink = (event: string, payload: unknown) => void
const sinks = new Set<EventSink>()
let windowGate: ((event: string, payload?: unknown) => boolean) | null = null

/** A sink sees every event `emitEvent` is given, before the window gate (the host socket uses it). Returns the unsubscribe. */
export function addEventSink(sink: EventSink): () => void {
  sinks.add(sink)
  return () => {
    sinks.delete(sink)
  }
}

/** While a gate is set, `emitEvent` sends to the windows only the events it returns `true` for. Slice 128a: the gate also sees the payload (add-only). */
export function setWindowGate(gate: ((event: string, payload?: unknown) => boolean) | null): void {
  windowGate = gate
}

function send(windows: BrowserWindow[], event: string, payload: unknown): void {
  for (const window of windows) {
    if (!window.isDestroyed()) window.webContents.send(`${EVENT_CHANNEL_PREFIX}${event}`, payload)
  }
}

/** Sends one event to every open window. Main-side code never touches `webContents` directly. */
export function emitEvent<E extends keyof ClaunesEvents>(windows: () => BrowserWindow[], event: E, payload: ClaunesEvents[E]): void {
  for (const sink of [...sinks]) {
    try {
      sink(event, payload)
    } catch (error) {
      log('warn', 'ipc', 'event sink failed', { event, error: error instanceof Error ? error.message : String(error) })
    }
  }
  if (windowGate && !windowGate(event, payload)) return
  send(windows(), event, payload)
}

/** Sends to every open window directly: no sinks, no gate. For events that arrive from a host. */
export function sendToWindows(event: string, payload: unknown): void {
  send(BrowserWindow.getAllWindows(), event, payload)
}
