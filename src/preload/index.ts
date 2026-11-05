import { contextBridge, ipcRenderer } from 'electron'
import { API_GROUPS, EVENT_CHANNEL_PREFIX, channelFor, type ApiGroup } from '../shared/ipc'

/**
 * Generic bridge: window.claunes.<group>.<method>(...args) invokes "<group>:<method>".
 * Slices never edit this file; they register handlers in main and use the typed `api` in the renderer.
 */
const groups = Object.fromEntries(
  API_GROUPS.map((group: ApiGroup) => [
    group,
    new Proxy({}, { get: (_t, method: string) => (...args: unknown[]) => ipcRenderer.invoke(channelFor(group, method), ...args) })
  ])
)

contextBridge.exposeInMainWorld('claunes', {
  ...groups,
  on(event: string, handler: (payload: unknown) => void): () => void {
    const channel = `${EVENT_CHANNEL_PREFIX}${event}`
    const listener = (_e: unknown, payload: unknown): void => handler(payload)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  }
})
