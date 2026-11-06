import { ipcMain } from 'electron'
import type { SessionManager } from '../sessions/manager'
import { sessionManager } from '../sessions/singleton'
import { parseId } from '../sessions/validate'
import type { ClaunesApi } from '../../shared/contracts'
import { channelFor } from '../../shared/ipc'

/** `panel.environment` is slice 17b's and registered in `ipc/files.ts`; a second handler on its channel would make `ipcMain.handle` throw at startup. */
export type PanelInfoApi = Omit<ClaunesApi['panel'], 'environment'>

/** The renderer is untrusted input: every argument is validated here, the manager never sees a raw value. */
export function panelHandlers(manager: () => SessionManager): PanelInfoApi {
  return {
    context: async (id) => manager().panelContext(parseId(id, 'id')),
    connectors: async (id) => manager().panelConnectors(parseId(id, 'id')),
    reconnect: async (id, name) => manager().panelReconnect(parseId(id, 'id'), parseId(name, 'server name')),
    tasks: async (id) => manager().panelTasks(parseId(id, 'id')),
    stopTask: async (id, taskId) => manager().panelStopTask(parseId(id, 'id'), parseId(taskId, 'task id'))
  }
}

/** One `ipcMain.handle` per method, never `registerGroup('panel', …)`: that demands `environment` too and would register it twice. */
export function registerPanel(): void {
  const handlers = panelHandlers(sessionManager)
  for (const name of Object.keys(handlers) as (keyof PanelInfoApi)[]) {
    const handler = handlers[name] as (...args: unknown[]) => Promise<unknown>
    ipcMain.handle(channelFor('panel', name), (_event, ...args: unknown[]) => handler(...args))
  }
}
