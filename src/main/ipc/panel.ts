import type { SessionManager } from '../sessions/manager'
import { sessionManager } from '../sessions/singleton'
import { parseId } from '../sessions/validate'
import type { ClaunesApi, LoginCommandsResult } from '../../shared/contracts'
import { LoginCommandsError, toLoginResult } from '../mcp/loginCommands'
import { log } from '../platform/log'
import { registerMethod } from './registry'

/** `panel.environment` is slice 17b's and registered in `ipc/files.ts`; a second handler on its channel would make the router throw at startup. */
export type PanelInfoApi = Omit<ClaunesApi['panel'], 'environment'>

/** Electron's clipboard, loaded here so a test that imports this file does not load Electron. */
async function writeClipboard(text: string): Promise<void> {
  const { clipboard } = await import('electron')
  clipboard.writeText(text)
}

/** The renderer is untrusted input: every argument is validated here, the manager never sees a raw value. */
export function panelHandlers(manager: () => SessionManager, write: (text: string) => Promise<void> | void = writeClipboard): PanelInfoApi {
  return {
    context: async (id) => manager().panelContext(parseId(id, 'id')),
    connectors: async (id) => manager().panelConnectors(parseId(id, 'id')),
    reconnect: async (id, name) => manager().panelReconnect(parseId(id, 'id'), parseId(name, 'server name')),
    tasks: async (id) => manager().panelTasks(parseId(id, 'id')),
    stopTask: async (id, taskId) => manager().panelStopTask(parseId(id, 'id'), parseId(taskId, 'task id')),
    // Slice 154 (B2.6): main builds the block and writes the clipboard; the config never reaches the renderer.
    copyLoginCommands: async (id, name): Promise<LoginCommandsResult> => {
      const sessionId = parseId(id, 'id')
      const serverName = parseId(name, 'server name')
      let block
      try {
        block = manager().loginCommandBlock(sessionId, serverName)
      } catch (error) {
        const result = toLoginResult(error)
        if (!(error instanceof LoginCommandsError)) log('warn', 'sessions', 'login commands failed', { sessionId }) // never the error text: it could quote a value
        return result
      }
      try {
        await write(block.text)
      } catch {
        return { ok: false, error: 'Claunes could not write to the clipboard.' }
      }
      return { ok: true, secrets: block.secrets }
    }
  }
}

/** One `registerMethod` per method, never `registerGroup('panel', …)`: that demands `environment` too and would register it twice. */
export function registerPanel(): void {
  const handlers = panelHandlers(sessionManager)
  for (const name of Object.keys(handlers) as (keyof PanelInfoApi)[]) {
    const handler = handlers[name] as (...args: unknown[]) => Promise<unknown>
    registerMethod('panel', name, handler)
  }
}
