import { BROWSER_MODES, type BrowserMode } from './contracts'

/** Slice 112 (decisions 1270-1291): the pure rules of the built-in browser, shared by main and the renderer. */

export const BROWSER_SERVER = 'dozer-browser'
// 138: the full set of names; wait_for (140) and read_table (142) are registered when their slice lands.
export const BROWSER_READ_TOOLS = ['screenshot', 'read_page', 'read_console', 'wait_for', 'read_table', 'list_tabs', 'switch_tab'] as const
export const BROWSER_ACTION_TOOLS = ['navigate', 'go_back', 'go_forward', 'reload', 'click', 'type', 'press_key', 'scroll', 'run_javascript', 'new_tab', 'close_tab'] as const
export const browserToolName = (tool: string): string => `mcp__${BROWSER_SERVER}__${tool}`
export const PAGE_WIDTH = 1280
export const PAGE_MIN_HEIGHT = 400
export const PAGE_MAX_HEIGHT = 1600
export const PAGE_DEFAULT_HEIGHT = 800
export const ZOOM_MIN = 0.25
export const DOWNLOAD_MAX_BYTES = 524_288_000
/** Slice 254 (P3): the most tabs one session has, the ones still starting included. */
export const TAB_LIMIT = 8
export const TAB_LIMIT_TEXT = 'This session has 8 tabs, the most it can have. Close one first.'
/** Slice 254: the bar under the toolbar when a page asked for a ninth tab. */
export const TAB_LIMIT_BAR_TEXT = 'A page wanted to open a new tab, but this session already has 8. Close one first.'

/** Slice 254c (C3.6): `new_tab` at the limit. */
export const TAB_LIMIT_TOOL_TEXT = 'This session has 8 tabs, the most it can have. Close one with close_tab first.'
/** Slice 254c (C2.2): the note when Claude's click asked for a ninth tab. */
export const TAB_LIMIT_NOTE = 'The page wanted to open a new tab, but this session already has 8. Close one with close_tab first.'

/** 256 (B1.1): the host of the http or https site that made this `blob:` address; null for any other address. */
export function blobSite(url: string): string | null {
  try {
    const { protocol, origin } = new URL(url)
    if (protocol !== 'blob:') return null
    // `null` (a sandboxed frame, a `data:` page, `blob:file:`) does not parse.
    const site = new URL(origin)
    return site.protocol === 'http:' || site.protocol === 'https:' ? site.host : null
  } catch {
    return null
  }
}

/** 256 (B2.1): the title Chromium gives a `blob:` page that has none of its own: its address, with or without `#...`, or its id. */
function titlesOnlyTheAddress(title: string, url: string): boolean {
  const address = url.trim()
  const bare = address.split('#', 1)[0]!
  return title === address || title === bare || title === bare.slice(bare.lastIndexOf('/') + 1)
}

/**
 * Slice 254 (P10): what a tab is called: its title, else the host of its address, else `New tab`. 256 (B2): a `blob:` page is called by the site that made
 * it, when its title is only the address or its id.
 */
export function tabLabel(tab: { title: string; url: string }): string {
  const title = tab.title.trim()
  const site = blobSite(tab.url)
  // Electron titles an empty page `about:blank`.
  if (title !== '' && title !== 'about:blank' && !(site !== null && titlesOnlyTheAddress(title, tab.url))) return title
  if (site !== null) return site
  try {
    const { host } = new URL(tab.url)
    if (host !== '') return host
  } catch {
    // no address, or one that does not parse
  }
  return 'New tab'
}

/** Slice 146 (B3): the text of the passkey hint bar. */
export const PASSKEY_HINT_BAR_TEXT = 'This sign-in asks for a passkey. Dozer cannot use passkeys for this site. Choose "Sign in another way".'

const MAX_ADDRESS_LENGTH = 2048

/**
 * B2.5 (P9): the one address guard. Every load (a tool, the toolbar, `window.open`) goes through it. An address without a scheme gets `https://`, or
 * `http://` when its host part is `localhost` or `127.0.0.1`. Only http and https are openable; anything else gives null.
 */
export function openableUrl(input: string): string | null {
  const text = input.trim()
  if (text === '' || text.length > MAX_ADDRESS_LENGTH) return null
  let address = text
  // `host:port` (`localhost:3000/x`) looks like `scheme:` to the regex of B2.5, so it is told apart by the digits of a port after the colon.
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(address) && !/^[^/:?#]+:\d+(?:[/?#]|$)/.test(address)
  if (!hasScheme) {
    const host = address.split(/[/:?]/, 1)[0] ?? ''
    address = `${host === 'localhost' || host === '127.0.0.1' ? 'http' : 'https'}://${address}`
  }
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return null
  }
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
}

/**
 * Slice 120a, B1 (P1 to P4): the page is always 1280 CSS px wide and zoomed to the frame's width; its height follows the frame, from 400 to 1600. `width x height`
 * is the view (the frame's top left corner; the rest of the frame stays empty), `pageHeight` the page's height in CSS px. Null when the zoom would be under 0.25.
 */
export function fitPage(width: number, height: number): { width: number; height: number; zoom: number; pageHeight: number } | null {
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) return null
  let zoom = width / PAGE_WIDTH
  let pageHeight = height / zoom
  let viewWidth = width
  let viewHeight = height
  if (pageHeight > PAGE_MAX_HEIGHT) {
    pageHeight = PAGE_MAX_HEIGHT
    viewHeight = Math.round(PAGE_MAX_HEIGHT * zoom)
  } else if (pageHeight < PAGE_MIN_HEIGHT) {
    zoom = height / PAGE_MIN_HEIGHT
    pageHeight = PAGE_MIN_HEIGHT
    viewWidth = Math.round(PAGE_WIDTH * zoom)
  } else {
    pageHeight = Math.round(pageHeight)
  }
  if (!(zoom >= ZOOM_MIN)) return null
  return { width: viewWidth, height: viewHeight, zoom, pageHeight }
}

/** B6.9. */
export function formatBytes(bytes: number | null): string {
  if (bytes === null) return 'size unknown'
  if (bytes < 1_048_576) return `${Math.max(1, Math.ceil(bytes / 1024))} KB`
  return `${(bytes / 1_048_576).toFixed(1)} MB`
}

/** Slice 155 (P1): the labels of the three modes, as the form shows them. */
export const BROWSER_MODE_LABELS: Record<BrowserMode, string> = { no: 'No', standard: 'Standard', dark: 'Dark Mode' }

/** Slice 155 (B1, P1): the mode of a stored profile. A `browserMode` that is valid wins; else the legacy `browserEnabled === false` is No; else Standard. */
export function browserModeOf(stored: { browserMode?: unknown; browserEnabled?: unknown }): BrowserMode {
  if ((BROWSER_MODES as readonly unknown[]).includes(stored.browserMode)) return stored.browserMode as BrowserMode
  return stored.browserEnabled === false ? 'no' : 'standard'
}

/** Slice 155 (B1): how a page is shown; only Dark Mode is dark. */
export function pageAppearance(mode: BrowserMode | undefined): 'standard' | 'dark' {
  return mode === 'dark' ? 'dark' : 'standard'
}

/** Slice 155 (B5.2, probe D1 and D2): the exact CDP calls that make a page dark and put it back; code and tests share them. */
export const APPEARANCE_CDP: Record<'standard' | 'dark', ReadonlyArray<{ method: string; params: Record<string, unknown> }>> = {
  dark: [
    { method: 'Emulation.setEmulatedMedia', params: { features: [{ name: 'prefers-color-scheme', value: 'dark' }] } },
    { method: 'Emulation.setAutoDarkModeOverride', params: { enabled: true } }
  ],
  standard: [
    { method: 'Emulation.setEmulatedMedia', params: { features: [{ name: 'prefers-color-scheme', value: '' }] } },
    { method: 'Emulation.setAutoDarkModeOverride', params: {} }
  ]
}
