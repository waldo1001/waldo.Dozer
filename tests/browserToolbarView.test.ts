import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserState } from '../src/shared/contracts'

// Slice 112b, B7.3 (T43): the toolbar of the Browser tab.

const browser = vi.hoisted(() => ({ state: vi.fn(), navigate: vi.fn(), back: vi.fn(), forward: vi.fn(), reload: vi.fn(), setBounds: vi.fn(), answerDownload: vi.fn() }))
vi.mock('../src/renderer/src/lib/api', () => ({ api: { browser, on: () => () => undefined } }))

import { BrowserToolbar, BrowserToolbarView, submitFromToolbar, toolbarAlert } from '../src/renderer/src/browser/BrowserToolbar'

const blank: BrowserState = { exists: false, url: '', title: '', loading: false, canGoBack: false, canGoForward: false, placement: 'parked', downloads: [] }
const page: BrowserState = { ...blank, exists: true, url: 'https://a.example/x', title: 'A', canGoBack: true }

const noop = (): void => undefined
const props = (state: BrowserState, over: Partial<Parameters<typeof BrowserToolbarView>[0]> = {}): Parameters<typeof BrowserToolbarView>[0] => ({
  state,
  address: state.url,
  error: null,
  onType: noop,
  onSubmit: noop,
  onBlur: noop,
  onBack: noop,
  onForward: noop,
  onReload: noop,
  ...over
})
const html = (state: BrowserState, over = {}): string => renderToStaticMarkup(createElement(BrowserToolbarView, props(state, over)))

function find(node: ReactNode, match: (element: ReactElement) => boolean, found: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) node.forEach((child) => find(child, match, found))
  else if (isValidElement(node)) {
    if (match(node)) found.push(node)
    find((node.props as { children?: ReactNode }).children, match, found)
  }
  return found
}
const byLabel = (tree: ReactNode, label: string): ReactElement | undefined => find(tree, (el) => (el.props as { 'aria-label'?: string })['aria-label'] === label)[0]

beforeEach(() => vi.clearAllMocks())

describe('BrowserToolbarView (T43)', () => {
  it('has Back, Forward and Reload with a title and an aria-label, and an Address field', () => {
    const out = html(page)
    for (const label of ['Back', 'Forward', 'Reload']) {
      expect(out).toContain(`title="${label}"`)
      expect(out).toContain(`aria-label="${label}"`)
    }
    expect(out).toMatch(/<input[^>]*aria-label="Address"[^>]*placeholder="Address"/)
    expect(out).toContain('value="https://a.example/x"')
  })

  it('Back is disabled unless the page can go back, Forward unless it can go forward, Reload when there is no page', () => {
    const out = html({ ...page, canGoBack: false })
    expect(out).toMatch(/<button[^>]*aria-label="Back"[^>]*disabled/)
    expect(out).toMatch(/<button[^>]*aria-label="Forward"[^>]*disabled/)
    expect(html(page)).not.toMatch(/<button[^>]*aria-label="Back"[^>]*disabled/)
    expect(html(blank)).toMatch(/<button[^>]*aria-label="Reload"[^>]*disabled/)
    expect(html(page)).not.toMatch(/<button[^>]*aria-label="Reload"[^>]*disabled/)
  })

  it('Reload has the class loading while the page loads', () => {
    expect(html({ ...page, loading: true })).toMatch(/<button[^>]*class="[^"]*\bloading\b[^"]*"[^>]*aria-label="Reload"|<button[^>]*aria-label="Reload"[^>]*class="[^"]*\bloading\b/)
    expect(html(page)).not.toMatch(/class="[^"]*\bloading\b/)
  })

  it('the window button is there only when it is given (112c: Open in window in the tab, Back to panel in the window)', () => {
    expect(html(page)).not.toContain('Open in window')
    const clicks: string[] = []
    const withButton = { windowButton: { label: 'Open in window', onClick: () => void clicks.push('open') } }
    expect(html(page, withButton)).toMatch(/<button[^>]*aria-label="Open in window"[^>]*>/)
    const button = byLabel(BrowserToolbarView(props(page, withButton)), 'Open in window')!
    ;(button.props as { onClick: () => void }).onClick()
    expect(clicks).toEqual(['open'])
  })

  it('an error is shown under the toolbar with role="alert"', () => {
    const out = html(page, { error: 'Only http and https addresses can be opened.' })
    expect(out).toMatch(/<[a-z]+[^>]*role="alert"[^>]*>Only http and https addresses can be opened\.</)
    expect(html(page)).not.toContain('role="alert"')
  })

  it('Enter in the field submits, another key does not; typing reports its value', () => {
    const typed: string[] = []
    let submitted = 0
    const tree = BrowserToolbarView(props(page, { onType: (v) => void typed.push(v), onSubmit: () => void (submitted += 1) }))
    const input = byLabel(tree, 'Address')!.props as { onChange: (e: { target: { value: string } }) => void; onKeyDown: (e: { key: string }) => void }
    input.onChange({ target: { value: 'ftp://x' } })
    input.onKeyDown({ key: 'a' })
    expect(submitted).toBe(0)
    input.onKeyDown({ key: 'Enter' })
    expect(typed).toEqual(['ftp://x'])
    expect(submitted).toBe(1)
  })

  it('the three buttons call their handlers', () => {
    const calls: string[] = []
    const tree = BrowserToolbarView(props(page, { onBack: () => void calls.push('back'), onForward: () => void calls.push('forward'), onReload: () => void calls.push('reload') }))
    for (const label of ['Back', 'Forward', 'Reload']) (byLabel(tree, label)!.props as { onClick: () => void }).onClick()
    expect(calls).toEqual(['back', 'forward', 'reload'])
  })
})

describe('submitFromToolbar (T43)', () => {
  it('ftp://x shows the error and calls nothing', () => {
    const result = submitFromToolbar('s1', { draft: 'ftp://x', error: null }, 'https://a.example/')
    expect(result.model.error).toBe('Only http and https addresses can be opened.')
    expect(browser.navigate).not.toHaveBeenCalled()
  })

  it('example.com calls navigate(id, "https://example.com/")', () => {
    browser.navigate.mockResolvedValue(undefined)
    const result = submitFromToolbar('s1', { draft: 'example.com', error: null }, '')
    expect(browser.navigate).toHaveBeenCalledWith('s1', 'https://example.com/')
    expect(result.model).toEqual({ draft: null, error: null })
  })

  it('a navigate that main refuses shows its message and never throws', async () => {
    browser.navigate.mockRejectedValue(new Error("Error invoking remote method 'browser:navigate': Error: Only http and https addresses can be opened."))
    const failures: string[] = []
    submitFromToolbar('s1', { draft: 'example.com', error: null }, '', (message) => void failures.push(message))
    await new Promise((r) => setTimeout(r, 0))
    expect(failures).toEqual(['Only http and https addresses can be opened.'])
  })
})

describe('BrowserToolbar (stateful)', () => {
  it('renders the page address and no error before anything is typed', () => {
    const out = renderToStaticMarkup(createElement(BrowserToolbar, { sessionId: 's1', state: page }))
    expect(out).toContain('value="https://a.example/x"')
    expect(out).not.toContain('role="alert"')
  })
})

describe('the notice of the tab strip in the toolbar (slice 254b, T37)', () => {
  const render = (notice: string | null): string => renderToStaticMarkup(createElement(BrowserToolbar, { sessionId: 's1', state: page, notice }))

  it('T37: a notice and no error of its own shows one alert with it', () => {
    const out = render('x')
    expect(out.match(/role="alert"/g)).toHaveLength(1)
    expect(out).toMatch(/role="alert"[^>]*>x</)
  })

  it('T37: no notice and no error shows no alert', () => {
    expect(render(null)).not.toContain('role="alert"')
  })

  it('T37: an address error of its own wins over the notice', () => {
    expect(toolbarAlert('own', 'x')).toBe('own')
    expect(toolbarAlert(null, 'x')).toBe('x')
    expect(toolbarAlert(null, null)).toBeNull()
    expect(toolbarAlert(null, undefined)).toBeNull()
  })
})
