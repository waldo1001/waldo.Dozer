import { join } from 'node:path'
import { BrowserWindow, nativeTheme, type BrowserWindowConstructorOptions } from 'electron'
import { themeQuery } from '../../shared/customThemes'
import { windowBackground } from '../../shared/themes'
import { isTestCopy, windowTitle } from '../../shared/testCopy'
import { appSettings } from '../appSettings/instance'
import { guardWebContents } from '../platform/mainWindow'

/** What the window logic needs of a BrowserWindow; tests pass a fake. */
export interface DiffWindowLike {
  isDestroyed(): boolean
  isMinimized(): boolean
  restore(): void
  show(): void
  focus(): void
  on(event: 'closed' | 'page-title-updated', listener: (...args: any[]) => void): unknown
}

export interface DiffWindowDeps {
  create(options: BrowserWindowConstructorOptions): DiffWindowLike
  load(window: DiffWindowLike, query: Record<string, string>): void
  guard(window: DiffWindowLike): void
  testCopy: boolean
  /** B19: `{ theme }`, plus `recipe` when a custom theme is selected; `theme` colours the first frame. */
  themeQuery(): Record<string, string>
  dark(): boolean
}

function defaultDeps(): DiffWindowDeps {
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

/** One Changes window per space (P6): open, not destroyed → focus it; else create it. A closed window leaves the map. */
const windows = new Map<string, DiffWindowLike>()

export function diffWindowTitle(name: string, branch: string | null, testCopy: boolean): string {
  const title = branch ? `Changes — ${name} (⎇ ${branch})` : `Changes — ${name}`
  return testCopy ? `${windowTitle(true)} — ${title}` : title
}

export function openDiffWindow(path: string, name: string, branch: string | null, deps: DiffWindowDeps = defaultDeps()): void {
  const existing = windows.get(path)
  if (existing !== undefined && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore()
    existing.show()
    existing.focus()
    return
  }
  const query = deps.themeQuery()
  const window = deps.create({
    width: 1100,
    height: 760,
    minWidth: 700,
    minHeight: 400,
    title: diffWindowTitle(name, branch, deps.testCopy),
    backgroundColor: windowBackground(query['theme'] ?? 'system', deps.dark()),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  windows.set(path, window)
  // The page's own <title> never replaces the window title.
  window.on('page-title-updated', (event: { preventDefault(): void }) => event.preventDefault())
  window.on('closed', () => {
    if (windows.get(path) === window) windows.delete(path)
  })
  deps.guard(window)
  deps.load(window, { ...(deps.testCopy ? { testCopy: '1' } : {}), ...query, view: 'diff', space: path })
}
