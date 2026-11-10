import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { DiffFile, SpaceDiff } from '../src/shared/contracts'
import { windowTitle } from '../src/shared/testCopy'
import { PALETTES } from '../src/shared/themes'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined }, BrowserWindow: { getAllWindows: () => [] }, shell: {}, nativeTheme: {} }))
vi.mock('../src/main/spaces/instance', () => ({ spacesService: () => ({ list: () => [] }) }))
import { openDiffWindow, type DiffWindowDeps, type DiffWindowLike } from '../src/main/git/diffWindow'
import { gitHandlers } from '../src/main/ipc/git'
import { mainWindow, setMainWindow } from '../src/main/platform/mainWindow'

function fakeWindow(): DiffWindowLike & { handlers: Record<string, Array<(...a: unknown[]) => void>>; destroyed: boolean; minimized: boolean; focus: ReturnType<typeof vi.fn>; restore: ReturnType<typeof vi.fn>; show: ReturnType<typeof vi.fn> } {
  const handlers: Record<string, Array<(...a: unknown[]) => void>> = {}
  const w = {
    handlers,
    destroyed: false,
    minimized: false,
    focus: vi.fn(),
    restore: vi.fn(),
    show: vi.fn(),
    isDestroyed: () => w.destroyed,
    isMinimized: () => w.minimized,
    on(event: string, cb: (...a: unknown[]) => void) {
      ;(handlers[event] ??= []).push(cb)
    }
  }
  return w as never
}
function harness(testCopy = false, themeQ: Record<string, string> = { theme: 'system' }) {
  const created: Array<{ window: ReturnType<typeof fakeWindow>; options: Record<string, unknown>; query?: Record<string, string> }> = []
  const deps: DiffWindowDeps = {
    create: (options) => {
      const window = fakeWindow()
      created.push({ window, options: options as unknown as Record<string, unknown> })
      return window
    },
    load: (window, query) => {
      const entry = created.find((c) => c.window === window)
      if (entry) entry.query = query
    },
    guard: () => undefined,
    testCopy,
    themeQuery: () => themeQ,
    dark: () => false
  }
  return { created, deps }
}

describe('openDiffWindow', () => {
  it('W1 a second open focuses the window instead of creating another', () => {
    const { created, deps } = harness()
    openDiffWindow('/w1', 'A', 'main', deps)
    expect(created).toHaveLength(1)
    expect(created[0]?.options['title']).toBe('Changes — A (⎇ main)')
    openDiffWindow('/w1', 'A', 'main', deps)
    expect(created).toHaveLength(1)
    expect(created[0]?.window.focus).toHaveBeenCalledTimes(1)
    expect(created[0]?.window.show).toHaveBeenCalled()
    expect(created[0]?.window.restore).not.toHaveBeenCalled()
  })

  it('W1b a minimised window is restored', () => {
    const { created, deps } = harness()
    openDiffWindow('/w1b', 'A', 'main', deps)
    const w = created[0]?.window
    if (w) w.minimized = true
    openDiffWindow('/w1b', 'A', 'main', deps)
    expect(w?.restore).toHaveBeenCalled()
  })

  it('W2 title without a branch, and in a test copy', () => {
    const plain = harness()
    openDiffWindow('/w2', 'A', null, plain.deps)
    expect(plain.created[0]?.options['title']).toBe('Changes — A')
    const test = harness(true)
    openDiffWindow('/w2t', 'A', 'main', test.deps)
    const title = String(test.created[0]?.options['title'])
    expect(title.startsWith(windowTitle(true) + ' — ')).toBe(true)
    expect(title).toBe(`${windowTitle(true)} — Changes — A (⎇ main)`)
    expect(test.created[0]?.window.handlers['page-title-updated']).toHaveLength(1)
    const event = { preventDefault: vi.fn() }
    test.created[0]?.window.handlers['page-title-updated']?.[0]?.(event)
    expect(event.preventDefault).toHaveBeenCalled()
  })

  it('W2b webPreferences are the main window ones', () => {
    const { created, deps } = harness()
    openDiffWindow('/w2b', 'A', 'main', deps)
    expect(created[0]?.options).toMatchObject({ width: 1100, height: 760, minWidth: 700, minHeight: 400, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } })
  })

  it('W3 the load query names the view and the space; closed then open creates a new window', () => {
    const { created, deps } = harness(true)
    openDiffWindow('/w3', 'A', 'main', deps)
    expect(created[0]?.query).toEqual({ testCopy: '1', theme: 'system', view: 'diff', space: '/w3' })
    created[0]?.window.handlers['closed']?.[0]?.()
    openDiffWindow('/w3', 'A', 'main', deps)
    expect(created).toHaveLength(2)
  })

  it('W3c a custom theme: the recipe reaches the query next to view and space, and the background is the base theme\'s', () => {
    const recipe = JSON.stringify({ base: 'nord', accent: '#ff79c6' })
    const { created, deps } = harness(false, { theme: 'nord', recipe })
    openDiffWindow('/w3c', 'A', 'main', deps)
    expect(created[0]?.query).toEqual({ theme: 'nord', recipe, view: 'diff', space: '/w3c' })
    expect(created[0]?.options['backgroundColor']).toBe(PALETTES.nord.bg)
  })

  it('W3b a destroyed window is replaced', () => {
    const { created, deps } = harness()
    openDiffWindow('/w3b', 'A', 'main', deps)
    if (created[0]) created[0].window.destroyed = true
    openDiffWindow('/w3b', 'A', 'main', deps)
    expect(created).toHaveLength(2)
  })
})

describe('mainWindow', () => {
  it('W4 returns the window that was set, undefined once destroyed, whatever else is open', () => {
    expect(mainWindow()).toBeUndefined()
    const main = fakeWindow()
    setMainWindow(main as never)
    expect(mainWindow()).toBe(main)
    const { deps } = harness()
    openDiffWindow('/w4', 'A', 'main', deps)
    expect(mainWindow()).toBe(main)
    main.destroyed = true
    expect(mainWindow()).toBeUndefined()
  })
})

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})
function space(): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-diffwin-')))
  dirs.push(d)
  return d
}
const file = (path: string): DiffFile => ({ path, status: '?', binary: false, tooLarge: null, patch: '' })

describe('git.openFile', () => {
  it('W5 only a file of the last diff, inside the space', async () => {
    const d = space()
    const outside = space()
    writeFileSync(join(d, 'a.ts'), 'a')
    writeFileSync(join(outside, 'secret.txt'), 's')
    symlinkSync(join(outside, 'secret.txt'), join(d, 'link.ts'))
    const diff: SpaceDiff = { uncommitted: [file('a.ts'), file('link.ts'), file('gone.ts')], notPushed: [], ahead: 0, olderNotShown: 0, truncated: false }
    const open = vi.fn(async () => undefined)
    const handlers = gitHandlers({ spaces: () => [{ path: d, name: 'S', branch: 'main' }], changes: async () => null, diff: async () => diff, open })

    await expect(handlers.openFile(d, 'a.ts')).rejects.toThrow('Not a changed file')
    await handlers.diff(d)
    await expect(handlers.openFile(d, 'other.ts')).rejects.toThrow('Not a changed file')
    await expect(handlers.openFile(d, '../x')).rejects.toThrow('Not a changed file')
    await expect(handlers.openFile(d, 42 as unknown as string)).rejects.toThrow('Not a changed file')
    await expect(handlers.openFile(d, 'link.ts')).rejects.toThrow('Not a changed file')
    await expect(handlers.openFile(d, 'gone.ts')).rejects.toThrow('Not a changed file')
    expect(open).not.toHaveBeenCalled()
    await handlers.openFile(d, 'a.ts')
    expect(open).toHaveBeenCalledWith(join(d, 'a.ts'))
  })

  it('W5c opens the checked real path, also when the space path is a link', async () => {
    const real = space()
    const holder = space()
    const link = join(holder, 'lnk')
    symlinkSync(real, link)
    writeFileSync(join(real, 'a.ts'), 'a')
    const diff: SpaceDiff = { uncommitted: [file('a.ts')], notPushed: [], ahead: 0, olderNotShown: 0, truncated: false }
    const open = vi.fn(async () => undefined)
    const handlers = gitHandlers({ spaces: () => [{ path: link }], changes: async () => null, diff: async () => diff, open })
    await handlers.diff(link)
    await handlers.openFile(link, 'a.ts')
    expect(open).toHaveBeenCalledWith(join(real, 'a.ts'))
  })

  it('W5d a file whose name starts with two dots is inside the space; a parent path is not', async () => {
    const d = space()
    writeFileSync(join(d, '..env'), 'e')
    writeFileSync(join(d, '..foo'), 'f')
    const diff: SpaceDiff = { uncommitted: [file('..env'), file('..foo'), file('..'), file('../' + 'x')], notPushed: [], ahead: 0, olderNotShown: 0, truncated: false }
    const open = vi.fn(async () => undefined)
    const handlers = gitHandlers({ spaces: () => [{ path: d }], changes: async () => null, diff: async () => diff, open })
    await handlers.diff(d)
    await handlers.openFile(d, '..env')
    await handlers.openFile(d, '..foo')
    expect(open).toHaveBeenCalledWith(join(d, '..env'))
    await expect(handlers.openFile(d, '..')).rejects.toThrow('Not a changed file')
    await expect(handlers.openFile(d, '../x')).rejects.toThrow('Not a changed file')
  })

  it('W5b the git handlers keep the space guard; openDiffWindow takes name and branch from the list', async () => {
    const openWindow = vi.fn()
    const handlers = gitHandlers({ spaces: () => [{ path: '/a', name: 'A', branch: 'dev' }], changes: async () => null, openWindow })
    await expect(handlers.diff('/nope')).rejects.toThrow('Not a space: the path is not in the Spaces list')
    await expect(handlers.openDiffWindow('/nope')).rejects.toThrow('Not a space: the path is not in the Spaces list')
    await expect(handlers.openFile('/nope', 'a.ts')).rejects.toThrow('Not a space: the path is not in the Spaces list')
    expect(openWindow).not.toHaveBeenCalled()
    await handlers.openDiffWindow('/a')
    expect(openWindow).toHaveBeenCalledWith('/a', 'A', 'dev')
  })
})
