import type { BrowserWindow, Input } from 'electron'

/**
 * Slice 157b (P19): on Windows the default menu's Reload (Ctrl+R) eats the key before the page sees it, but the Spaces quick pick
 * (157a) wants Ctrl+R. True only for a plain Ctrl+R key-down on win32; Ctrl+Shift+R (Force Reload) stays with the menu.
 */
export function ignoresMenuFor(
  input: Pick<Input, 'type' | 'key' | 'control' | 'shift' | 'alt' | 'meta'>,
  platform: NodeJS.Platform
): boolean {
  return (
    platform === 'win32' &&
    input.type === 'keyDown' &&
    input.key.toLowerCase() === 'r' &&
    input.control &&
    !input.shift &&
    !input.alt &&
    !input.meta
  )
}

/**
 * Per key, tells the window to skip the menu's shortcuts for Ctrl+R on Windows. It never calls `preventDefault`, so the page (and a
 * terminal tab) still gets the key.
 */
export function installReloadKey(window: BrowserWindow): void {
  window.webContents.on('before-input-event', (_event, input) => {
    window.webContents.setIgnoreMenuShortcuts(ignoresMenuFor(input, process.platform))
  })
}
