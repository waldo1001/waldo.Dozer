import { contextBridge, ipcRenderer } from 'electron'
import { EVENT_CHANNEL_PREFIX, isApiChannel, type DozerBridge } from '../shared/ipc'

/**
 * Generic bridge. Slices never edit this file: they register handlers in main and use `api` in the renderer.
 * Only plain functions cross contextBridge; a Proxy cannot be cloned, so src/shared/ipc.ts builds the API in the renderer.
 */
const bridge: DozerBridge = {
  invoke(channel, ...args) {
    if (!isApiChannel(channel)) return Promise.reject(new Error(`Not an API channel: ${channel}`))
    return ipcRenderer.invoke(channel, ...args)
  },
  on(event, handler) {
    const channel = `${EVENT_CHANNEL_PREFIX}${event}`
    const listener = (_e: unknown, payload: unknown): void => handler(payload)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  }
}

contextBridge.exposeInMainWorld('dozerBridge', bridge)
