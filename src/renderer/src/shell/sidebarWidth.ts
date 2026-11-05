export const SIDEBAR_MIN = 200
export const SIDEBAR_MAX = 400
export const SIDEBAR_DEFAULT = 260
export const SIDEBAR_STORAGE_KEY = 'claunes.sidebarWidth'

export function clampSidebarWidth(width: number): number {
  return Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, width)))
}

export function parseSidebarWidth(stored: string | null): number {
  if (stored === null) return SIDEBAR_DEFAULT
  const n = Number(stored)
  return Number.isFinite(n) ? clampSidebarWidth(n) : SIDEBAR_DEFAULT
}
