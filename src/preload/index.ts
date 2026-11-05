import { contextBridge, ipcRenderer } from 'electron'
import type { Diagnostics } from '../shared/diagnostics'

const api = {
  getDiagnostics: (): Promise<Diagnostics> => ipcRenderer.invoke('diagnostics:get')
}

export type ClaunesApi = typeof api

contextBridge.exposeInMainWorld('claunes', api)
