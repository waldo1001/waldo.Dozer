import type { DozerApi } from '../../../shared/contracts'
import { createApi, type DozerBridge } from '../../../shared/ipc'

declare global {
  interface Window {
    dozerBridge: DozerBridge
    /** Same object as `api`; kept on window so smoke checks can call it through the debugging protocol. */
    dozer: DozerApi
  }
}

/** The typed main-process API. Components import this, never the bridge directly. */
export const api: DozerApi = createApi(window.dozerBridge)
window.dozer = api
