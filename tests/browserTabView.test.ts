import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserBoundsResult, BrowserState, PendingDownload } from '../src/shared/contracts'

// Slice 112b, B7.2 and B7.7 (T40, T42): the Browser tab. The repo has no DOM library and static markup runs no effects, so the tab is a pure view
// (`BrowserTabView`: state and the last `setBounds` result come in as props) and the clicks are called through the element tree.

const browser = vi.hoisted(() => ({
  state: vi.fn(),
  navigate: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  reload: vi.fn(),
  setBounds: vi.fn(),
  answerDownload: vi.fn()
}))
vi.mock('../src/renderer/src/lib/api', () => ({ api: { browser, on: () => () => undefined } }))

import { BrowserTabView } from '../src/renderer/src/browser/BrowserTab'
import { DownloadBar } from '../src/renderer/src/browser/DownloadBar'

const NO_PAGE = 'No page yet. Type an address above, or ask Claude to open one.'
const TOO_NARROW = 'The panel is too narrow to show the browser. Widen it, or open the browser in a window.'

const blank: BrowserState = { exists: false, url: '', title: '', loading: false, canGoBack: false, canGoForward: false, placement: 'parked', downloads: [] }
const page: BrowserState = { ...blank, exists: true, url: 'https://a.example/', title: 'A' }
const report: PendingDownload = { id: 'd1', name: 'report.bin', site: 'files.example', bytes: 13_002_342 }

function view(state: BrowserState, result: BrowserBoundsResult | null = null): ReactElement {
  return createElement(BrowserTabView, { sessionId: 's1', state, result, visible: true, onResult: () => undefined })
}
const html = (state: BrowserState, result: BrowserBoundsResult | null = null): string => renderToStaticMarkup(view(state, result))

/** Every element of a tree whose type is, or whose props satisfy, `match`. Function components that hold no hook can be walked into by the caller. */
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
  browser.answerDownload.mockResolvedValue(undefined)
})

describe('the Browser tab body (T40, B7.2)', () => {
  it('without a page it says so and draws no surface', () => {
    const out = html(blank)
    expect(out).toContain(NO_PAGE)
    expect(out).not.toContain('browser-surface')
    expect(out).not.toContain(TOO_NARROW)
  })

  it('with a page and the answer too-narrow it says the panel is too narrow; the surface stays, so a wider panel is seen', () => {
    const out = html(page, 'too-narrow')
    expect(out).toContain(TOO_NARROW)
    expect(out).toContain('browser-surface')
    expect(out).not.toContain(NO_PAGE)
  })

  it('with a page and the answer shown (or none yet) it draws the surface and neither text', () => {
    for (const result of ['shown', null] as const) {
      const out = html(page, result)
      expect(out).toContain('browser-surface')
      expect(out).not.toContain(NO_PAGE)
      expect(out).not.toContain(TOO_NARROW)
    }
  })

  it('draws the toolbar above the body and no download bar when nothing waits', () => {
    const out = html(page, 'shown')
    expect(out).toContain('aria-label="Address"')
    expect(out).not.toContain('Refuse')
  })
})

describe('the download bar (T42, B7.7)', () => {
  it('shows the oldest download as name, site and size with Save and Refuse', () => {
    const out = html({ ...page, downloads: [report, { id: 'd2', name: 'later.zip', site: 'x.example', bytes: null }] }, 'shown')
    expect(out).toContain('report.bin from files.example, 12.4 MB')
    expect(out).not.toContain('later.zip')
    expect(out).toMatch(/<button[^>]*>Save<\/button>/)
    expect(out).toMatch(/<button[^>]*>Refuse<\/button>/)
  })

  it('an unknown size reads "size unknown"', () => {
    expect(renderToStaticMarkup(createElement(DownloadBar, { download: { ...report, bytes: null }, onAnswer: () => undefined }))).toContain('report.bin from files.example, size unknown')
  })

  it('Save and Refuse call answerDownload with the id of the session and of the download', () => {
    const tree = BrowserTabView({ sessionId: 's1', state: { ...page, downloads: [report] }, result: 'shown', visible: true, onResult: () => undefined })
    const bar = find(tree, (el) => el.type === DownloadBar)[0]!
    const bundle = bar.props as { download: PendingDownload; onAnswer: (answer: 'save' | 'refuse') => void }
    expect(bundle.download).toEqual(report)
    bundle.onAnswer('save')
    expect(browser.answerDownload).toHaveBeenLastCalledWith('s1', 'd1', 'save')
    bundle.onAnswer('refuse')
    expect(browser.answerDownload).toHaveBeenLastCalledWith('s1', 'd1', 'refuse')
  })

  it('the buttons of the bar hand their answer to onAnswer', () => {
    const answers: string[] = []
    const tree = DownloadBar({ download: report, onAnswer: (a) => void answers.push(a) })
    const buttons = find(tree, (el) => el.type === 'button')
    expect(buttons).toHaveLength(2)
    for (const button of buttons) (button.props as { onClick: () => void }).onClick()
    expect(answers).toEqual(['save', 'refuse'])
  })
})
