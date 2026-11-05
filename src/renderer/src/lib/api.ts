import type { ClaunesApi } from '../../../shared/contracts'

declare global {
  interface Window {
    claunes: ClaunesApi
  }
}

/** The typed main-process API. Components import this, never window.claunes directly, so tests can swap it. */
export const api: ClaunesApi = window.claunes
