export const SIDEBAR_MIN = 200
export const SIDEBAR_DEFAULT = 260
/** The detail column keeps at least this much beside the sidebar; the sidebar may take the rest of the window. */
export const DETAIL_MIN = 320
export const SIDEBAR_STORAGE_KEY = 'claunes.sidebarWidth'
export const SIDEBAR_HIDDEN_KEY = 'claunes.sidebarHidden'

/** The widest the sidebar may be in a window this wide; never below the minimum. Without a window width there is no upper bound. */
export function sidebarMax(windowWidth: number = Number.POSITIVE_INFINITY): number {
  return Math.max(SIDEBAR_MIN, windowWidth - DETAIL_MIN)
}

export function clampSidebarWidth(width: number, windowWidth?: number): number {
  return Math.round(Math.min(sidebarMax(windowWidth), Math.max(SIDEBAR_MIN, width)))
}

export function parseSidebarWidth(stored: string | null): number {
  if (stored === null) return SIDEBAR_DEFAULT
  const n = Number(stored)
  return Number.isFinite(n) ? clampSidebarWidth(n) : SIDEBAR_DEFAULT
}

export function parseSidebarHidden(stored: string | null): boolean {
  return stored === '1'
}
