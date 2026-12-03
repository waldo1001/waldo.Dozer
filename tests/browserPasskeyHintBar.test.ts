import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserState, PendingDownload } from '../src/shared/contracts'
import { PASSKEY_HINT_BAR_TEXT } from '../src/shared/browser'

// Slice 146 (B6): the passkey hint bar and where the Browser tab draws it.

const browser = vi.hoisted(() => ({
  state: vi.fn(),
  navigate: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  reload: vi.fn(),
  setBounds: vi.fn(),
  answerDownload: vi.fn(),
  dismissPasskeyHint: vi.fn(),
  popOut: vi.fn(),
  bringBack: vi.fn()
}))
vi.mock('../src/renderer/src/lib/api', () => ({ api: { browser, on: () => () => undefined } }))

import { BrowserTabView } from '../src/renderer/src/browser/BrowserTab'
import { BrowserWindowAppView } from '../src/renderer/src/browser/BrowserWindowApp'
import { PasskeyHintBar } from '../src/renderer/src/browser/PasskeyHintBar'

const blank: BrowserState = { exists: false, url: '', title: '', loading: false, canGoBack: false, canGoForward: false, placement: 'parked', downloads: [] }
const page: BrowserState = { ...blank, exists: true, url: 'https://login.microsoft.com/t/bridge/fido', title: 'Face' }
const report: PendingDownload = { id: 'd1', name: 'report.bin', site: 'files.example', bytes: 13_002_342 }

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
  browser.dismissPasskeyHint.mockResolvedValue(undefined)
})

describe('PasskeyHintBar (T11)', () => {
  it('renders the text and a Dismiss button in a note, and Dismiss calls onDismiss once', () => {
    const onDismiss = vi.fn()
    const out = renderToStaticMarkup(createElement(PasskeyHintBar, { onDismiss }))
    expect(out).toContain('role="note"')
    expect(out).toContain('aria-label="Passkey"')
    expect(out).toContain(PASSKEY_HINT_BAR_TEXT.replace(/"/g, '&quot;'))
    expect(out).toContain('Dismiss')
    const button = find(PasskeyHintBar({ onDismiss }), (el) => el.type === 'button')
    expect(button).toHaveLength(1)
    ;(button[0]!.props as { onClick: () => void }).onClick()
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('has the text of the spec', () => {
    expect(PASSKEY_HINT_BAR_TEXT).toBe('This sign-in asks for a passkey. Claunes cannot use passkeys for this site. Choose "Sign in another way".')
  })
})

describe('the Browser tab and the hint (T12)', () => {
  const kindsOf = (tree: ReactNode): Array<unknown> => find(tree, (el) => el.type === PasskeyHintBar || (el.props as { 'aria-label'?: string })['aria-label'] === 'Download' || (el.type as { name?: string }).name === 'DownloadBar').map((el) => (el.type === PasskeyHintBar ? 'hint' : 'download'))

  it('with passkeyHint and a waiting download the hint bar comes above the download bar', () => {
    const tree = BrowserTabView({ sessionId: 's1', state: { ...page, passkeyHint: true, downloads: [report] }, result: 'shown', visible: true, onResult: () => undefined })
    expect(kindsOf(tree)).toEqual(['hint', 'download'])
  })

  it('without passkeyHint (false or absent) no hint bar', () => {
    for (const passkeyHint of [false, undefined]) {
      const tree = BrowserTabView({ sessionId: 's1', state: { ...page, passkeyHint, downloads: [report] }, result: 'shown', visible: true, onResult: () => undefined })
      expect(kindsOf(tree)).toEqual(['download'])
    }
  })

  it('Dismiss calls dismissPasskeyHint with the session, and a rejection is ignored', async () => {
    browser.dismissPasskeyHint.mockRejectedValue(new Error('gone'))
    const tree = BrowserTabView({ sessionId: 's1', state: { ...page, passkeyHint: true }, result: 'shown', visible: true, onResult: () => undefined })
    const bar = find(tree, (el) => el.type === PasskeyHintBar)[0]!
    ;(bar.props as { onDismiss: () => void }).onDismiss()
    expect(browser.dismissPasskeyHint).toHaveBeenCalledWith('s1')
    await Promise.resolve()
  })

  it('the browser window shows it too', () => {
    const tree = BrowserWindowAppView({ sessionId: 's1', state: { ...page, passkeyHint: true } })
    expect(find(tree, (el) => el.type === PasskeyHintBar)).toHaveLength(1)
    const off = BrowserWindowAppView({ sessionId: 's1', state: page })
    expect(find(off, (el) => el.type === PasskeyHintBar)).toHaveLength(0)
  })
})
