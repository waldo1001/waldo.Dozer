import { describe, expect, it, vi } from 'vitest'
import { windowTitle } from '../src/shared/testCopy'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined }, BrowserWindow: { getAllWindows: () => [] }, shell: {}, nativeTheme: {} }))
import { browserWindowTitle, closeBrowserWindow, openBrowserWindow, type BrowserWindowDeps, type BrowserWindowLike } from '../src/main/browser/window'

// Slice 112c, B8.1, B8.2 and B8.4 (T45, T46): the window of a session's page. Fake window deps, as tests/diffWindow.test.ts.

type FakeWindow = BrowserWindowLike & {
  handlers: Record<string, Array<(...a: unknown[]) => void>>
  destroyed: boolean
  minimized: boolean
  focus: ReturnType<typeof vi.fn>
  restore: ReturnType<typeof vi.fn>
  show: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
}

function fakeWindow(): FakeWindow {
  const handlers: Record<string, Array<(...a: unknown[]) => void>> = {}
  const w = {
    handlers,
    destroyed: false,
    minimized: false,
    focus: vi.fn(),
    restore: vi.fn(),
    show: vi.fn(),
    close: vi.fn(),
    isDestroyed: () => w.destroyed,
    isMinimized: () => w.minimized,
    on(event: string, cb: (...a: unknown[]) => void) {
      ;(handlers[event] ??= []).push(cb)
    }
  }
  return w as never
}

function harness(testCopy = false, themeQ: Record<string, string> = { theme: 'system' }) {
  const created: Array<{ window: FakeWindow; options: Record<string, unknown>; query?: Record<string, string> }> = []
  const deps: BrowserWindowDeps = {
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

const EM_DASH = String.fromCharCode(0x2014)

describe('browserWindowTitle (T45)', () => {
  it('is "Browser - <title>" with a hyphen-minus, and in a test copy it starts with the test copy title', () => {
    expect(browserWindowTitle('Fix login', false)).toBe('Browser - Fix login')
    const test = browserWindowTitle('Fix login', true)
    expect(test).toBe(`${windowTitle(true)} - Browser - Fix login`)
    expect(test.startsWith(windowTitle(true))).toBe(true)
    // The test copy title itself carries its own dash; what 112c adds holds no U+2014.
    expect(test.slice(windowTitle(true).length)).not.toContain(EM_DASH)
    expect(browserWindowTitle('Fix login', false)).not.toContain(EM_DASH)
  })
})

describe('openBrowserWindow in a test copy (CLAUDE.md: a test launch hides its window)', () => {
  it('is made without showing, still loads its page, and a second open neither shows nor focuses it', () => {
    const { created, deps } = harness(true)
    openBrowserWindow('w-tc', 'T', () => undefined, deps)
    expect(created[0]?.options['show']).toBe(false)
    expect(created[0]?.query).toMatchObject({ view: 'browser', session: 'w-tc' })
    openBrowserWindow('w-tc', 'T', () => undefined, deps)
    expect(created).toHaveLength(1)
    expect(created[0]?.window.show).not.toHaveBeenCalled()
    expect(created[0]?.window.focus).not.toHaveBeenCalled()
    closeBrowserWindow('w-tc')
  })

  it('outside a test copy the window shows as usual', () => {
    const { created, deps } = harness(false)
    openBrowserWindow('w-real', 'T', () => undefined, deps)
    expect(created[0]?.options['show']).not.toBe(false)
    closeBrowserWindow('w-real')
  })
})

describe('openBrowserWindow (T46)', () => {
  it('a second open of one session focuses the window instead of creating another', () => {
    const { created, deps } = harness()
    openBrowserWindow('w-s1', 'Fix login', () => undefined, deps)
    expect(created).toHaveLength(1)
    expect(created[0]?.options['title']).toBe('Browser - Fix login')
    expect(created[0]?.options).toMatchObject({ width: 1280, height: 872, minWidth: 360, minHeight: 300, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } })
    openBrowserWindow('w-s1', 'Fix login', () => undefined, deps)
    expect(created).toHaveLength(1)
    expect(created[0]?.window.focus).toHaveBeenCalledTimes(1)
    expect(created[0]?.window.show).toHaveBeenCalled()
    expect(created[0]?.window.restore).not.toHaveBeenCalled()
    closeBrowserWindow('w-s1')
  })

  it('a minimised window is restored', () => {
    const { created, deps } = harness()
    openBrowserWindow('w-min', 'T', () => undefined, deps)
    created[0]!.window.minimized = true
    openBrowserWindow('w-min', 'T', () => undefined, deps)
    expect(created[0]?.window.restore).toHaveBeenCalled()
    closeBrowserWindow('w-min')
  })

  it('the load query names the view and the session; a test copy adds testCopy and the theme', () => {
    const { created, deps } = harness(true)
    openBrowserWindow('w-q', 'T', () => undefined, deps)
    expect(created[0]?.query).toEqual({ testCopy: '1', theme: 'system', view: 'browser', session: 'w-q' })
    closeBrowserWindow('w-q')
    const plain = harness(false)
    openBrowserWindow('w-q2', 'T', () => undefined, plain.deps)
    expect(plain.created[0]?.query).toEqual({ theme: 'system', view: 'browser', session: 'w-q2' })
    closeBrowserWindow('w-q2')
  })

  it('the page title never replaces the window title', () => {
    const { created, deps } = harness()
    openBrowserWindow('w-pt', 'T', () => undefined, deps)
    const event = { preventDefault: vi.fn() }
    created[0]?.window.handlers['page-title-updated']?.[0]?.(event)
    expect(event.preventDefault).toHaveBeenCalled()
    closeBrowserWindow('w-pt')
  })

  it('closing the window by its button reports it once; a new open then creates a new window', () => {
    const { created, deps } = harness()
    const closed = vi.fn()
    openBrowserWindow('w-x', 'T', closed, deps)
    // `close` fires before the window goes, `closed` after it: the page must be taken out in time, and told once.
    created[0]?.window.handlers['close']?.[0]?.()
    created[0]?.window.handlers['closed']?.[0]?.()
    expect(closed).toHaveBeenCalledTimes(1)
    openBrowserWindow('w-x', 'T', () => undefined, deps)
    expect(created).toHaveLength(2)
    closeBrowserWindow('w-x')
  })

  it('closeBrowserWindow closes the window without reporting it back, and is harmless twice or for a session with no window', () => {
    const { created, deps } = harness()
    const closed = vi.fn()
    openBrowserWindow('w-c', 'T', closed, deps)
    closeBrowserWindow('w-c')
    expect(created[0]?.window.close).toHaveBeenCalledTimes(1)
    created[0]?.window.handlers['close']?.[0]?.()
    created[0]?.window.handlers['closed']?.[0]?.()
    expect(closed).not.toHaveBeenCalled()
    expect(() => closeBrowserWindow('w-c')).not.toThrow()
    expect(() => closeBrowserWindow('never-opened')).not.toThrow()
  })
})
