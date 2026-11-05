import type { ClaunesApi } from '../../../shared/contracts'
import { createApi, type ClaunesBridge } from '../../../shared/ipc'

declare global {
  interface Window {
    claunesBridge: ClaunesBridge
    /** Same object as `api`; kept on window so smoke checks can call it through the debugging protocol. */
    claunes: ClaunesApi
  }
}

/** The typed main-process API. Components import this, never the bridge directly. */
export const api: ClaunesApi = createApi(window.claunesBridge)
window.claunes = api
