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
  bringBack: vi.fn()
}))
vi.mock('../src/renderer/src/lib/api', () => ({ api: { browser, on: () => () => undefined } }))

import { BrowserWindowAppView } from '../src/renderer/src/browser/BrowserWindowApp'
import { BrowserSurface } from '../src/renderer/src/browser/BrowserSurface'
import { BrowserToolbar } from '../src/renderer/src/browser/BrowserToolbar'
import { DownloadBar } from '../src/renderer/src/browser/DownloadBar'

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
