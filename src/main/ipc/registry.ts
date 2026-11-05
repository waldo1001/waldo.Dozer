import { ipcMain, type BrowserWindow } from 'electron'
import type { ClaunesApi, ClaunesEvents } from '../../shared/contracts'
import { EVENT_CHANNEL_PREFIX, channelFor, type ApiGroup } from '../../shared/ipc'

type Handlers<G extends ApiGroup> = ClaunesApi[G]

/**
 * Registers every method of one API group as an IPC handler "<group>:<method>".
 * Each slice calls this once from its own file in src/main/ipc/<group>.ts and adds that file to index.ts.
 * Handlers must validate their arguments: the renderer is untrusted input.
 */
export function registerGroup<G extends ApiGroup>(group: G, handlers: Handlers<G>): void {
  for (const [method, fn] of Object.entries(handlers as Record<string, (...args: unknown[]) => unknown>)) {
    ipcMain.handle(channelFor(group, method), (_event, ...args: unknown[]) => fn(...args))
  }
}

/** Sends one event to every open window. Main-side code never touches `webContents` directly. */
export function emitEvent<E extends keyof ClaunesEvents>(windows: () => BrowserWindow[], event: E, payload: ClaunesEvents[E]): void {
  for (const window of windows()) {
    if (!window.isDestroyed()) window.webContents.send(`${EVENT_CHANNEL_PREFIX}${event}`, payload)
  }
}
