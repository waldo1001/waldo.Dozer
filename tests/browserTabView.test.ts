import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserBoundsResult, BrowserState, BrowserTabInfo, PendingDownload } from '../src/shared/contracts'

// Slice 112b, B7.2 and B7.7 (T40, T42): the Browser tab. The repo has no DOM library and static markup runs no effects, so the tab is a pure view
// (`BrowserTabView`: state and the last `setBounds` result come in as props) and the clicks are called through the element tree.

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
  dismissTabLimitHint: vi.fn(),
  dismissPasskeyHint: vi.fn()
}))
vi.mock('../src/renderer/src/lib/api', () => ({ api: { browser, on: () => () => undefined } }))

import { BrowserTabView } from '../src/renderer/src/browser/BrowserTab'
import { BrowserToolbar } from '../src/renderer/src/browser/BrowserToolbar'
import { BrowserTabStrip } from '../src/renderer/src/browser/BrowserTabStrip'
import { TabLimitBar } from '../src/renderer/src/browser/TabLimitBar'
import { effectiveResult } from '../src/renderer/src/browser/browserModel'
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
  browser.popOut.mockResolvedValue(undefined)
  browser.bringBack.mockResolvedValue(undefined)
  browser.dismissTabLimitHint.mockResolvedValue(undefined)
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

const ELSEWHERE = 'The browser of this session is open in its own window.'

describe('the browser in its own window (T49, B7.2, B8.5)', () => {
  it('a setBounds answer elsewhere shows the note and Bring back, and draws no surface', () => {
    const out = html({ ...page, placement: 'window' }, 'elsewhere')
    expect(out).toContain(ELSEWHERE)
    expect(out).toMatch(/<button[^>]*>Bring back<\/button>/)
    expect(out).not.toContain('browser-surface')
    expect(out).not.toContain(NO_PAGE)
    expect(out).not.toContain(TOO_NARROW)
  })

  it('Bring back calls bringBack for the session', () => {
    const tree = BrowserTabView({ sessionId: 's1', state: { ...page, placement: 'window' }, result: 'elsewhere', visible: true, onResult: () => undefined })
    const button = find(tree, (el) => el.type === 'button' && (el.props as { children?: ReactNode }).children === 'Bring back')[0]!
    ;(button.props as { onClick: () => void }).onClick()
    expect(browser.bringBack).toHaveBeenCalledWith('s1')
  })

  it('the toolbar of the tab has Open in window, which calls popOut', () => {
    expect(html(page, 'shown')).toContain('Open in window')
    const tree = BrowserTabView({ sessionId: 's1', state: page, result: 'shown', visible: true, onResult: () => undefined })
    const toolbar = find(tree, (el) => el.type === BrowserToolbar)[0]!
    const button = (toolbar.props as { windowButton: { label: string; onClick: () => void } }).windowButton
    expect(button.label).toBe('Open in window')
    button.onClick()
    expect(browser.popOut).toHaveBeenCalledWith('s1')
  })

  it('without a page there is nothing to open: no Bring back and the note of no page', () => {
    const out = html(blank, 'elsewhere')
    expect(out).toContain(NO_PAGE)
    expect(out).not.toContain('Bring back')
  })
})

describe('what the tab acts on (effectiveResult, B7.2, B8.4)', () => {
  it('a page in its own window is elsewhere whatever the last answer was (the tab may open after the window)', () => {
    for (const result of [null, 'shown', 'hidden', 'too-narrow', 'elsewhere'] as const) expect(effectiveResult('window', result)).toBe('elsewhere')
  })

  it('once the page is back an old elsewhere is no answer, so the surface is drawn and asks again; other answers stand', () => {
    expect(effectiveResult('parked', 'elsewhere')).toBeNull()
    expect(effectiveResult('panel', 'elsewhere')).toBeNull()
    expect(effectiveResult('panel', 'shown')).toBe('shown')
    expect(effectiveResult('parked', 'too-narrow')).toBe('too-narrow')
    expect(effectiveResult('parked', null)).toBeNull()
  })
})

const oneTab: BrowserTabInfo = { id: 3, title: 'A', url: 'https://a.example/', loading: false, shown: true, claude: true }
const LIMIT = 'A page wanted to open a new tab, but this session already has 8. Close one first.'
const tabbed: BrowserState = { ...page, tabs: [oneTab] }

describe('the tab strip in the Browser tab (B1, T34, T35)', () => {
  it('T34: with a page the strip comes before the toolbar, also with one tab', () => {
    const out = html(tabbed, 'shown')
    expect(out.indexOf('role="tablist"')).toBeGreaterThan(-1)
    expect(out.indexOf('role="tablist"')).toBeLessThan(out.indexOf('aria-label="Address"'))
  })

  it('T35: without a page there is no strip and the no-page note shows', () => {
    const out = html({ ...blank, tabs: [] })
    expect(out).not.toContain('role="tablist"')
    expect(out).toContain(NO_PAGE)
  })

  it('the toolbar is keyed by the shown tab, so a typed address does not move to another one', () => {
    const toolbarOf = (state: BrowserState): ReactElement => find(BrowserTabView({ sessionId: 's1', state, result: 'shown', visible: true, onResult: () => undefined }), (el) => el.type === BrowserToolbar)[0]!
    expect(toolbarOf(tabbed).key).toBe('3')
    expect(toolbarOf(blank).key).toBe('0')
  })

  it('the notice goes to the toolbar and the strip reports to onNotice', () => {
    const onNotice = vi.fn()
    const tree = BrowserTabView({ sessionId: 's1', state: tabbed, result: 'shown', visible: true, onResult: () => undefined, notice: 'x', onNotice })
    expect((find(tree, (el) => el.type === BrowserToolbar)[0]!.props as { notice: string }).notice).toBe('x')
    const strip = find(tree, (el) => el.type === BrowserTabStrip)[0]!.props as { sessionId: string; tabs: BrowserTabInfo[]; onNotice: (m: string | null) => void }
    expect(strip.sessionId).toBe('s1')
    expect(strip.tabs).toEqual([oneTab])
    strip.onNotice('y')
    expect(onNotice).toHaveBeenCalledWith('y')
  })
})

describe('the tab limit bar (B3, T36)', () => {
  it('T36: tabLimitHint true shows the text with a Dismiss button; false and absent show nothing', () => {
    const out = html({ ...tabbed, tabLimitHint: true }, 'shown')
    expect(out).toContain(LIMIT)
    expect(out).toContain('aria-label="Tabs"')
    expect(out).toMatch(/<button[^>]*>Dismiss<\/button>/)
    expect(html({ ...tabbed, tabLimitHint: false }, 'shown')).not.toContain(LIMIT)
    expect(html(tabbed, 'shown')).not.toContain(LIMIT)
  })

  it('T36: Dismiss calls dismissTabLimitHint for the session', () => {
    const tree = BrowserTabView({ sessionId: 's1', state: { ...tabbed, tabLimitHint: true }, result: 'shown', visible: true, onResult: () => undefined })
    const bar = find(tree, (el) => el.type === TabLimitBar)[0]!
    const button = find(TabLimitBar(bar.props as { onDismiss: () => void }), (el) => el.type === 'button')[0]!
    ;(button.props as { onClick: () => void }).onClick()
    expect(browser.dismissTabLimitHint).toHaveBeenCalledWith('s1')
  })

  it('T36: the bar sits after the passkey bar and before the download bar', () => {
    const out = html({ ...tabbed, passkeyHint: true, tabLimitHint: true, downloads: [report] }, 'shown')
    const passkey = out.indexOf('aria-label="Passkey"')
    const limit = out.indexOf('aria-label="Tabs"')
    const download = out.indexOf('report.bin')
    expect(passkey).toBeGreaterThan(-1)
    expect(limit).toBeGreaterThan(passkey)
    expect(download).toBeGreaterThan(limit)
  })
})
