import { join } from 'node:path'
import { BrowserWindow, nativeTheme, type BrowserWindowConstructorOptions } from 'electron'
import { themeQuery } from '../../shared/customThemes'
import { windowBackground } from '../../shared/themes'
import { isTestCopy, windowTitle } from '../../shared/testCopy'
import { appSettings } from '../appSettings/instance'
import { guardWebContents } from '../platform/mainWindow'

/** Slice 112c (B8): the window of a session's page. Same shape as `git/diffWindow.ts`; tests pass a fake window. */

/** What the window logic needs of a BrowserWindow. */
export interface BrowserWindowLike {
  isDestroyed(): boolean
  isMinimized(): boolean
  restore(): void
  show(): void
  focus(): void
  close(): void
  on(event: 'close' | 'closed' | 'page-title-updated', listener: (...args: any[]) => void): unknown
}

export interface BrowserWindowDeps {
  create(options: BrowserWindowConstructorOptions): BrowserWindowLike
  load(window: BrowserWindowLike, query: Record<string, string>): void
  guard(window: BrowserWindowLike): void
  testCopy: boolean
  /** `{ theme }`, plus `recipe` when a custom theme is selected; `theme` colours the first frame (as the Changes window). */
  themeQuery(): Record<string, string>
  dark(): boolean
}

function defaultDeps(): BrowserWindowDeps {
  return {
    create: (options) => new BrowserWindow(options),
    load: (window, query) => {
      const real = window as unknown as BrowserWindow
      if (process.env['ELECTRON_RENDERER_URL']) void real.loadURL(process.env['ELECTRON_RENDERER_URL'] + '?' + new URLSearchParams(query).toString())
      else void real.loadFile(join(__dirname, '../renderer/index.html'), { query })
    },
    guard: (window) => guardWebContents(window as unknown as BrowserWindow),
    testCopy: isTestCopy(process.env),
    themeQuery: () => themeQuery(appSettings()),
    dark: () => nativeTheme.shouldUseDarkColors
  }
}

interface Entry {
  window: BrowserWindowLike
  /** Set when the window was closed or reported closed: whatever it fires afterwards is ignored. */
  done: boolean
}

/** One window per session (B8.1): open and not destroyed means focus it; else make it. A closed window leaves the map. */
const windows = new Map<string, Entry>()

/** B8.2: `Browser - <title>` (a hyphen-minus), and in a test copy prefixed with the test copy title. */
export function browserWindowTitle(title: string, testCopy: boolean): string {
  const text = `Browser - ${title}`
  return testCopy ? `${windowTitle(true)} - ${text}` : text
}

/**
 * B8.1: opens, or focuses, the window of a session. `onClosed` is called once when the user closes the window (the page must leave it before it
 * goes); a window closed by `closeBrowserWindow` does not call it.
 */
export function openBrowserWindow(sessionId: string, title: string, onClosed: () => void, deps: BrowserWindowDeps = defaultDeps()): void {
  const existing = windows.get(sessionId)
  if (existing !== undefined && !existing.done && !existing.window.isDestroyed()) {
    // A test launch hides its windows (CLAUDE.md): the window still exists and works, it is only never shown.
    if (!deps.testCopy) {
      if (existing.window.isMinimized()) existing.window.restore()
      existing.window.show()
      existing.window.focus()
    }
    return
  }
  const query = deps.themeQuery()
  const window = deps.create({
    width: 1280,
    height: 872,
    minWidth: 360,
    minHeight: 300,
    show: !deps.testCopy,
    title: browserWindowTitle(title, deps.testCopy),
    backgroundColor: windowBackground(query['theme'] ?? 'system', deps.dark()),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  const entry: Entry = { window, done: false }
  windows.set(sessionId, entry)
  // The page's own <title> never replaces the window title.
  window.on('page-title-updated', (event: { preventDefault(): void }) => event.preventDefault())
  const report = (): void => {
    if (entry.done) return
    entry.done = true
    if (windows.get(sessionId) === entry) windows.delete(sessionId)
    onClosed()
  }
  // `close` comes before the window goes (the page leaves it in time), `closed` after it (a window that was destroyed without it).
  window.on('close', report)
  window.on('closed', report)
  deps.guard(window)
  deps.load(window, { ...(deps.testCopy ? { testCopy: '1' } : {}), ...query, view: 'browser', session: sessionId })
}

/** B8.4: closes the window of a session, if there is one, without telling anyone. Harmless twice. */
export function closeBrowserWindow(sessionId: string): void {
  const entry = windows.get(sessionId)
  if (entry === undefined) return
  entry.done = true
  windows.delete(sessionId)
  try {
    if (!entry.window.isDestroyed()) entry.window.close()
  } catch {
    // already going
  }
}

/** The real window of a session, for the page host: where an `own` placement goes. */
export function browserWindowOf(sessionId: string): BrowserWindow | undefined {
  const entry = windows.get(sessionId)
  if (entry === undefined || entry.done || entry.window.isDestroyed()) return undefined
  return entry.window as unknown as BrowserWindow
}
