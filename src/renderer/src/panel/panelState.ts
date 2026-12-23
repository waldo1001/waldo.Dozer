/** Right panel frame state (slice 24b, B9.1, P1): persisted in localStorage `dozer.panel`. Pure. */
import { isWindowsRenderer, primaryKey } from '../lib/platformKeys'

export const PANEL_STORAGE_KEY = 'dozer.panel'
export const PANEL_MIN = 260
export const PANEL_DEFAULT = 340
/** The chat keeps at least this much when the panel is shown; the panel may take the rest of the session view. */
export const PANEL_CHAT_MIN = 320
const PANEL_EDGE = 6

export const PANEL_TABS = ['overview', 'files', 'terminal', 'browser', 'schedules'] as const
export type PanelTab = (typeof PANEL_TABS)[number]
export interface PanelState {
  open: boolean
  width: number
  tab: PanelTab
}

export const DEFAULT_PANEL_STATE: PanelState = { open: false, width: PANEL_DEFAULT, tab: 'overview' }

/** The widest the panel may be in a session view this wide; never below the minimum. Without a view width there is no upper bound. */
export function panelMax(viewWidth: number = Number.POSITIVE_INFINITY): number {
  return Math.max(PANEL_MIN, viewWidth - PANEL_CHAT_MIN - PANEL_EDGE)
}

export function clampPanelWidth(width: number, viewWidth?: number): number {
  return Math.round(Math.min(panelMax(viewWidth), Math.max(PANEL_MIN, width)))
}

/** The width the panel is drawn at: the chosen width, narrowed to what the view has room for (the stored width is kept). */
export function panelShownWidth(width: number, viewWidth: number): number {
  return clampPanelWidth(width, viewWidth)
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

/**
 * The panel shows when open and the session view has room for the chat plus the panel at its shown width (which narrows to fit,
 * down to the minimum): `W >= 320 + shownWidth + 6`.
 */
export function panelVisible(open: boolean, width: number, viewWidth: number): boolean {
  return open && viewWidth >= PANEL_CHAT_MIN + panelShownWidth(width, viewWidth) + PANEL_EDGE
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
