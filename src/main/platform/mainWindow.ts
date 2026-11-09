import { shell, type BrowserWindow } from 'electron'
import { decideNavigation, decideWindowOpen } from '../../shared/externalUrl'

/**
 * Slice 57b (B13): "the" main window. With Changes windows open, `BrowserWindow.getAllWindows()[0]` can be one of them, so the code that
 * means the main window (focus, activate, notifications, the quit dialog) asks here. `createWindow` registers the window it makes.
 */
let main: BrowserWindow | undefined

export function setMainWindow(window: BrowserWindow): void {
  main = window
}

/** The main window; undefined when none was set or it is destroyed. */
export function mainWindow(): BrowserWindow | undefined {
  return main !== undefined && !main.isDestroyed() ? main : undefined
}

/**
 * Links never navigate or open app windows: only http(s) leaves, through the system browser (src/shared/externalUrl.ts). Shared by the main
 * window and the Changes windows. It lives here, not in `index.ts`, because `index.ts` runs the app on import and `ipc` must not import it.
 */
export function guardWebContents(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(({ url }) => {
    const { openExternal } = decideWindowOpen(url)
    if (openExternal) void shell.openExternal(openExternal)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    const decision = decideNavigation(url, window.webContents.getURL())
    if (decision.allow) return
    event.preventDefault()
    if (decision.openExternal) void shell.openExternal(decision.openExternal)
  })
}
