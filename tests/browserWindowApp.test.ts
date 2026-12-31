import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserState } from '../src/shared/contracts'

// Slice 112c, B8.3 (T48): the renderer of a browser window. The repo has no DOM library: the window is a pure view (`BrowserWindowAppView`) and its
// handlers are read from the element tree, as in tests/browserTabView.test.ts.

const browser = vi.hoisted(() => ({
  state: vi.fn(),
  navigate: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  reload: vi.fn(),
  setBounds: vi.fn(),
  answerDownload: vi.fn(),
  popOut: vi.fn(),
  bringBack: vi.fn(),
  dismissTabLimitHint: vi.fn()
}))
vi.mock('../src/renderer/src/lib/api', () => ({ api: { browser, on: () => () => undefined } }))

import { BrowserWindowAppView } from '../src/renderer/src/browser/BrowserWindowApp'
import { BrowserSurface } from '../src/renderer/src/browser/BrowserSurface'
import { BrowserToolbar } from '../src/renderer/src/browser/BrowserToolbar'
import { DownloadBar } from '../src/renderer/src/browser/DownloadBar'
import { TabLimitBar } from '../src/renderer/src/browser/TabLimitBar'

const blank: BrowserState = { exists: false, url: '', title: '', loading: false, canGoBack: false, canGoForward: false, placement: 'parked', downloads: [] }
const page: BrowserState = { ...blank, exists: true, url: 'https://a.example/', title: 'A', placement: 'window' }

function find(node: ReactNode, match: (element: ReactElement) => boolean, found: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) node.forEach((child) => find(child, match, found))
  else if (isValidElement(node)) {
    if (match(node)) found.push(node)
    find((node.props as { children?: ReactNode }).children, match, found)
  }
  return found
}

beforeEach(() => {
  vi.clearAllMocks()
  browser.bringBack.mockResolvedValue(undefined)
  browser.answerDownload.mockResolvedValue(undefined)
  browser.dismissTabLimitHint.mockResolvedValue(undefined)
})

describe('BrowserWindowApp (T48, B8.3)', () => {
  it('renders the toolbar with Back to panel and no Open in window', () => {
    const out = renderToStaticMarkup(createElement(BrowserWindowAppView, { sessionId: 's1', state: page }))
    expect(out).toContain('Back to panel')
    expect(out).not.toContain('Open in window')
    expect(out).toContain('aria-label="Address"')
    expect(out).toContain('browser-surface')
  })

  it('clicking Back to panel calls bringBack for the session', () => {
    const tree = BrowserWindowAppView({ sessionId: 's1', state: page })
    const toolbar = find(tree, (el) => el.type === BrowserToolbar)[0]!
    const button = (toolbar.props as { windowButton: { label: string; onClick: () => void } }).windowButton
    expect(button.label).toBe('Back to panel')
    button.onClick()
    expect(browser.bringBack).toHaveBeenCalledWith('s1')
  })

  it('the surface is the window one and always visible; the too-narrow text is not there', () => {
    const tree = BrowserWindowAppView({ sessionId: 's1', state: page })
    const surface = find(tree, (el) => el.type === BrowserSurface)[0]!
    expect(surface.props).toMatchObject({ sessionId: 's1', host: 'window', visible: true })
    expect(renderToStaticMarkup(createElement(BrowserWindowAppView, { sessionId: 's1', state: page }))).not.toContain('too narrow')
  })

  it('the download bar shows when something waits, and answers through answerDownload', () => {
    const waiting: BrowserState = { ...page, downloads: [{ id: 'd1', name: 'report.bin', site: 'files.example', bytes: 10 }] }
    const tree = BrowserWindowAppView({ sessionId: 's1', state: waiting })
    const bar = find(tree, (el) => el.type === DownloadBar)[0]!
    ;(bar.props as { onAnswer: (a: 'save' | 'refuse') => void }).onAnswer('save')
    expect(browser.answerDownload).toHaveBeenCalledWith('s1', 'd1', 'save')
    expect(find(BrowserWindowAppView({ sessionId: 's1', state: page }), (el) => el.type === DownloadBar)).toHaveLength(0)
  })
})

describe('tabs in the window (slice 254b, T34 to T36)', () => {
  const tabbed: BrowserState = { ...page, tabs: [{ id: 3, title: 'A', url: 'https://a.example/', loading: false, shown: true, claude: true }] }
  const html = (state: BrowserState): string => renderToStaticMarkup(createElement(BrowserWindowAppView, { sessionId: 's1', state }))

  it('T34: the strip comes before the toolbar', () => {
    const out = html(tabbed)
    expect(out.indexOf('role="tablist"')).toBeGreaterThan(-1)
    expect(out.indexOf('role="tablist"')).toBeLessThan(out.indexOf('aria-label="Address"'))
  })

  it('T35: without a page there is no strip', () => {
    expect(html(blank)).not.toContain('role="tablist"')
  })

  it('T36: the tab limit bar shows and Dismiss calls dismissTabLimitHint', () => {
    expect(html({ ...tabbed, tabLimitHint: true })).toContain('A page wanted to open a new tab, but this session already has 8. Close one first.')
    expect(html(tabbed)).not.toContain('A page wanted to open a new tab')
    const tree = BrowserWindowAppView({ sessionId: 's1', state: { ...tabbed, tabLimitHint: true } })
    const bar = find(tree, (el) => el.type === TabLimitBar)[0]!
    ;(bar.props as { onDismiss: () => void }).onDismiss()
    expect(browser.dismissTabLimitHint).toHaveBeenCalledWith('s1')
  })

  it('the toolbar is keyed by the shown tab and gets the notice', () => {
    const toolbar = find(BrowserWindowAppView({ sessionId: 's1', state: tabbed, notice: 'x' }), (el) => el.type === BrowserToolbar)[0]!
    expect(toolbar.key).toBe('3')
    expect((toolbar.props as { notice: string }).notice).toBe('x')
  })
})
