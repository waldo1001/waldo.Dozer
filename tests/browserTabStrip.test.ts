import { readFileSync } from 'node:fs'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserTabInfo } from '../src/shared/contracts'

// Slice 254b, B2 (T30 to T33): the tab strip. The repo has no DOM library: the view is pure, its clicks are called through the element tree, and the
// wired component (which holds hooks) is called inside a static render so its element tree can be read.

const browser = vi.hoisted(() => ({ selectTab: vi.fn(), closeTab: vi.fn(), newTab: vi.fn() }))
vi.mock('../src/renderer/src/lib/api', () => ({ api: { browser, on: () => () => undefined } }))

import { BrowserTabStrip, BrowserTabStripView, keepShownInView, scrollShownIntoView } from '../src/renderer/src/browser/BrowserTabStrip'

const tab = (over: Partial<BrowserTabInfo> & { id: number }): BrowserTabInfo => ({ title: '', url: '', loading: false, shown: false, claude: false, ...over })
const two = [
  tab({ id: 1, title: 'Moore You', url: 'https://client.example.be/', claude: true }),
  tab({ id: 2, url: 'https://my.example.com/x', shown: true })
]
const MARKER = 'Claude works in this tab'

type Props = Parameters<typeof BrowserTabStripView>[0]
const noop = (): void => undefined
const props = (over: Partial<Props> = {}): Props => ({ tabs: two, onSelect: noop, onClose: noop, onNew: noop, ...over })
const html = (tabs: BrowserTabInfo[] = two): string => renderToStaticMarkup(createElement(BrowserTabStripView, props({ tabs })))

/** Every element of a tree that satisfies `match`. */
function find(node: ReactNode, match: (element: ReactElement) => boolean, found: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) node.forEach((child) => find(child, match, found))
  else if (isValidElement(node)) {
    if (match(node)) found.push(node)
    find((node.props as { children?: ReactNode }).children, match, found)
  }
  return found
}
type AnyProps = { className?: string; role?: string; 'aria-label'?: string; onClick?: () => void }
const p = (el: ReactElement): AnyProps => el.props as AnyProps
const hasClass = (el: ReactElement, name: string): boolean => (p(el).className ?? '').split(' ').includes(name)
const items = (tree: ReactNode): ReactElement[] => find(tree, (el) => hasClass(el, 'browser-tabitem'))
const click = (tree: ReactNode, cls: string): void => p(find(tree, (el) => el.type === 'button' && hasClass(el, cls))[0]!).onClick!()

beforeEach(() => {
  vi.clearAllMocks()
  browser.selectTab.mockResolvedValue(undefined)
  browser.closeTab.mockResolvedValue(undefined)
  browser.newTab.mockResolvedValue(undefined)
})

describe('BrowserTabStripView (B2.1 to B2.3)', () => {
  it('T30: a tablist with one item per tab, the shown one selected, the dot on Claude’s tab, Close tab per item and New tab after them', () => {
    const out = html()
    expect(out).toContain('role="tablist"')
    expect(out).toContain('aria-label="Browser tabs"')
    expect(out.match(/role="tab"/g)).toHaveLength(2)
    expect(out.indexOf('Moore You')).toBeGreaterThan(-1)
    expect(out.indexOf('my.example.com')).toBeGreaterThan(out.indexOf('Moore You'))
    expect([...out.matchAll(/aria-selected="(true|false)"/g)].map((m) => m[1])).toEqual(['false', 'true'])
    expect(out).toContain('title="Moore You"')
    expect(out).toContain('title="my.example.com"')

    const tree = BrowserTabStripView(props())
    const [first, second] = items(tree)
    expect(items(tree)).toHaveLength(2)
    expect(hasClass(first!, 'shown')).toBe(false)
    expect(hasClass(second!, 'shown')).toBe(true)

    expect(out.match(new RegExp(`aria-label="${MARKER}"`, 'g'))).toHaveLength(1)
    expect(out).toContain(`title="${MARKER}"`)
    expect(find(first, (el) => p(el)['aria-label'] === MARKER)).toHaveLength(1)
    expect(find(second, (el) => p(el)['aria-label'] === MARKER)).toHaveLength(0)
    // the dot comes before the label
    expect(out.indexOf(`aria-label="${MARKER}"`)).toBeLessThan(out.indexOf('>Moore You<'))

    expect(out.match(/aria-label="Close tab"/g)).toHaveLength(2)
    expect(out.match(/title="Close tab"/g)).toHaveLength(2)
    expect(out.match(/aria-label="New tab"/g)).toHaveLength(1)
    expect(out).toContain('title="New tab"')
    expect(out.indexOf('aria-label="New tab"')).toBeGreaterThan(out.lastIndexOf('aria-label="Close tab"'))
    expect(out).not.toContain('disabled')
  })

  it('a loading tab is marked as loading, another is not', () => {
    const tree = BrowserTabStripView(props({ tabs: [tab({ id: 1, loading: true }), tab({ id: 2 })] }))
    const [first, second] = items(tree)
    expect(hasClass(first!, 'loading')).toBe(true)
    expect(hasClass(second!, 'loading')).toBe(false)
  })

  it('T31: a tab with no title and no url is labelled New tab', () => {
    expect(html([tab({ id: 1, shown: true, claude: true })])).toContain('>New tab<')
  })

  it('T32: the tab button selects and does not close; the close button closes and does not select; + opens', () => {
    const calls: string[] = []
    const tree = BrowserTabStripView(props({ onSelect: (id) => void calls.push(`select ${id}`), onClose: (id) => void calls.push(`close ${id}`), onNew: () => void calls.push('new') }))
    const [first, second] = items(tree)
    click(second, 'browser-tabitem-main')
    expect(calls).toEqual(['select 2'])
    calls.length = 0
    click(first, 'browser-tabitem-close')
    expect(calls).toEqual(['close 1'])
    calls.length = 0
    p(find(tree, (el) => p(el)['aria-label'] === 'New tab')[0]!).onClick!()
    expect(calls).toEqual(['new'])
  })
})

describe('BrowserTabStrip (B2.5, T33)', () => {
  /** The props the wired strip hands to the view. The component holds hooks, so it runs inside a render. */
  function wired(onNotice: (message: string | null) => void): Props {
    let tree: ReactNode = null
    function Probe(): React.JSX.Element {
      tree = BrowserTabStrip({ sessionId: 's1', tabs: two, onNotice })
      return createElement('div')
    }
    renderToStaticMarkup(createElement(Probe))
    return find(tree, (el) => el.type === BrowserTabStripView)[0]!.props as Props
  }
  const settle = (): Promise<unknown> => new Promise((r) => setTimeout(r, 0))

  it('T33: select, close and new call the browser of the session, and a call that resolved clears the notice', async () => {
    const notices: (string | null)[] = []
    const view = wired((m) => void notices.push(m))
    expect(view.tabs).toEqual(two)
    view.onSelect(2)
    expect(browser.selectTab).toHaveBeenCalledWith('s1', 2)
    view.onClose(2)
    expect(browser.closeTab).toHaveBeenCalledWith('s1', 2)
    view.onNew()
    expect(browser.newTab).toHaveBeenCalledWith('s1')
    await settle()
    expect(notices).toEqual([null, null, null])
  })

  it('T33: a refused newTab hands the message of main to onNotice', async () => {
    browser.newTab.mockRejectedValue(new Error("Error invoking remote method 'browser:newTab': Error: This session has 8 tabs, the most it can have. Close one first."))
    const notices: (string | null)[] = []
    wired((m) => void notices.push(m)).onNew()
    await settle()
    expect(notices).toEqual(['This session has 8 tabs, the most it can have. Close one first.'])
  })

  it('a refused select or close is ignored', async () => {
    browser.selectTab.mockRejectedValue(new Error('Unknown tab.'))
    browser.closeTab.mockRejectedValue(new Error('Unknown tab.'))
    const notices: (string | null)[] = []
    const view = wired((m) => void notices.push(m))
    view.onSelect(1)
    view.onClose(1)
    await settle()
    expect(notices).toEqual([])
  })

  it('B2.7: the shown item is scrolled into view', () => {
    const scrollIntoView = vi.fn()
    const querySelector = vi.fn(() => ({ scrollIntoView }))
    scrollShownIntoView({ querySelector } as unknown as HTMLElement)
    expect(querySelector).toHaveBeenCalledWith('.browser-tabitem.shown')
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' })
    expect(() => scrollShownIntoView(null)).not.toThrow()
  })
})

describe('the + of the strip stays in sight (B2.3, B2.4; review of 254b)', () => {
  const css = readFileSync(new URL('../src/renderer/src/browser/browser.css', import.meta.url), 'utf8')
  const rule = (selector: string): string => css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.():]/g, '\\$&')} \\{[^}]*\\}`))?.[0] ?? ''

  it('+ is stuck to the right edge of the scroller, on the panel background', () => {
    for (const declaration of ['position: sticky', 'right: 0', 'background: var(--bg)', 'box-shadow: 6px 0 0 var(--bg)']) {
      expect(rule('.browser-tabstrip .browser-icon')).toContain(declaration)
    }
  })

  it('its hover background is opaque too', () => {
    expect(rule('.browser-tabstrip .browser-icon:hover:not(:disabled)')).toContain('background: color-mix(in srgb, var(--accent) 15%, var(--bg))')
  })

  it('a tab scrolled into view stays clear of it', () => {
    expect(rule('.browser-tabstrip')).toContain('scroll-padding-right: 32px')
  })
})

describe('keepShownInView (slice 255)', () => {
  /** A `ResizeObserver` that records what it is asked and keeps its callback. */
  function fake() {
    const made: { callback: () => void; observed: unknown[]; disconnects: number }[] = []
    class Observer {
      private readonly record: (typeof made)[number]
      constructor(callback: () => void) {
        this.record = { callback, observed: [], disconnects: 0 }
        made.push(this.record)
      }
      observe(target: unknown): void {
        this.record.observed.push(target)
      }
      disconnect(): void {
        this.record.disconnects += 1
      }
    }
    return { made, Observer: Observer as unknown as typeof ResizeObserver }
  }
  function root(clientWidth: number) {
    const scrollIntoView = vi.fn()
    const querySelector = vi.fn((selector: string) => (selector === '.browser-tabitem.shown' ? { scrollIntoView } : null))
    const element = { clientWidth, querySelector }
    return { element, scrollIntoView, root: element as unknown as HTMLElement }
  }

  it('T10: observes the root once and scrolls to the shown tab when it has a width', () => {
    const { made, Observer } = fake()
    const r = root(339)
    keepShownInView(r.root, Observer)
    expect(made).toHaveLength(1)
    expect(made[0]!.observed).toEqual([r.root])
    made[0]!.callback()
    expect(r.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' })
  })

  it('T11: a hidden pane (width 0) scrolls nothing; the next size does', () => {
    const { made, Observer } = fake()
    const r = root(0)
    keepShownInView(r.root, Observer)
    made[0]!.callback()
    expect(r.scrollIntoView).not.toHaveBeenCalled()
    r.element.clientWidth = 339
    made[0]!.callback()
    expect(r.scrollIntoView).toHaveBeenCalledTimes(1)
  })

  it('T12: the returned function disconnects once; without a root there is no observer', () => {
    const { made, Observer } = fake()
    const stop = keepShownInView(root(339).root, Observer)
    stop()
    expect(made[0]!.disconnects).toBe(1)
    const none = keepShownInView(null, Observer)
    expect(made).toHaveLength(1)
    expect(() => none()).not.toThrow()
  })
})
