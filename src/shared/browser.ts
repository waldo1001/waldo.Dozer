/** Slice 112 (decisions 1270-1291): the pure rules of the built-in browser, shared by main and the renderer. */

export const BROWSER_SERVER = 'claunes-browser'
export const BROWSER_READ_TOOLS = ['screenshot', 'read_page', 'read_console'] as const
export const BROWSER_ACTION_TOOLS = ['navigate', 'go_back', 'go_forward', 'reload', 'click', 'type', 'press_key', 'scroll', 'run_javascript'] as const
export const browserToolName = (tool: string): string => `mcp__${BROWSER_SERVER}__${tool}`
export const PAGE_WIDTH = 1280
export const PAGE_HEIGHT = 800
export const PAGE_MIN_WIDTH = 320
export const DOWNLOAD_MAX_BYTES = 524_288_000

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

/** B3.2: the largest 16:10 page that fits a box, drawn at its top left; null under 320 px wide. The page is laid out at 1280x800 and scaled by `zoom`. */
export function fitPage(width: number, height: number): { width: number; height: number; zoom: number } | null {
  const w = Math.floor(Math.min(width, height * 1.6))
  if (!(w >= PAGE_MIN_WIDTH)) return null
  return { width: w, height: Math.round(w * 0.625), zoom: w / PAGE_WIDTH }
}

/** B6.9. */
export function formatBytes(bytes: number | null): string {
  if (bytes === null) return 'size unknown'
  if (bytes < 1_048_576) return `${Math.max(1, Math.ceil(bytes / 1024))} KB`
  return `${(bytes / 1_048_576).toFixed(1)} MB`
}
