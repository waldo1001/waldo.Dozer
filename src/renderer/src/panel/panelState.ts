/** Right panel frame state (slice 24b, B9.1, P1): persisted in localStorage `claunes.panel`. Pure. */
import { isWindowsRenderer, primaryKey } from '../lib/platformKeys'

export const PANEL_STORAGE_KEY = 'claunes.panel'
export const PANEL_MIN = 260
export const PANEL_MAX = 640
export const PANEL_DEFAULT = 340
/** The chat keeps at least this much when the panel is shown (the narrow rule). */
export const PANEL_CHAT_MIN = 420
const PANEL_EDGE = 6

export const PANEL_TABS = ['overview', 'files', 'terminal', 'browser'] as const
export type PanelTab = (typeof PANEL_TABS)[number]
export interface PanelState {
  open: boolean
  width: number
  tab: PanelTab
}

export const DEFAULT_PANEL_STATE: PanelState = { open: false, width: PANEL_DEFAULT, tab: 'overview' }

export function clampPanelWidth(width: number): number {
  return Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, width)))
}

/** Bad JSON, a non-object or wrong field types give the defaults for those fields; a missing or unknown tab is `overview` (slice 17, P17). */
export function parsePanelState(raw: string | null): PanelState {
  if (raw === null) return { ...DEFAULT_PANEL_STATE }
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return { ...DEFAULT_PANEL_STATE }
  }
  if (typeof value !== 'object' || value === null) return { ...DEFAULT_PANEL_STATE }
  const record = value as Record<string, unknown>
  const open = typeof record.open === 'boolean' ? record.open : DEFAULT_PANEL_STATE.open
  const width = typeof record.width === 'number' && Number.isFinite(record.width) ? clampPanelWidth(record.width) : DEFAULT_PANEL_STATE.width
  const tab = (PANEL_TABS as readonly unknown[]).includes(record.tab) ? (record.tab as PanelTab) : DEFAULT_PANEL_STATE.tab
  return { open, width, tab }
}

/** Slice 17 (P18): open and width are global, the tab belongs to the pane. A broadcast from the other pane changes only the first two. */
export function mergeBroadcast(own: PanelState, other: PanelState): PanelState {
  return { ...own, open: other.open, width: other.width }
}

/** The panel shows only when open and the session view is wide enough: `W >= 420 + width + 6`. */
export function panelVisible(open: boolean, width: number, viewWidth: number): boolean {
  return open && viewWidth >= PANEL_CHAT_MIN + width + PANEL_EDGE
}

export interface KeyLike {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}

/** Cmd+\ only (P2); no ctrl, alt or shift. */
export function matchPanelShortcut(e: KeyLike, windows: boolean = isWindowsRenderer()): boolean {
  return primaryKey(e, windows) && e.key === '\\' && !e.altKey && !e.shiftKey
}

/** Slice 21b: with two panes, Cmd+\ acts only in the pane that owns the shortcuts (`shortcutsActive`, like Cmd+Shift+A). */
export function panelKeyToggles(e: KeyLike, shortcutsActive: boolean): boolean {
  return shortcutsActive && matchPanelShortcut(e)
}

export function loadPanelState(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): PanelState {
  try {
    return parsePanelState(storage ? storage.getItem(PANEL_STORAGE_KEY) : null)
  } catch {
    return { ...DEFAULT_PANEL_STATE }
  }
}

export function savePanelState(state: PanelState, storage: Pick<Storage, 'setItem'> | undefined = safeStorage()): void {
  try {
    storage?.setItem(PANEL_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // storage unavailable: the state is just not remembered
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}
