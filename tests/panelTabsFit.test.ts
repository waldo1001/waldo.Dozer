import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { keepInSight, scrollIntoSight } from '../src/renderer/src/lib/keepInSight'
import { RightPanel, type PanelController } from '../src/renderer/src/panel/RightPanel'

// Slice 257: the tabs of the right panel fit, and the active one stays in sight. No DOM library: a fake root and observer; the CSS is read as text.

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
  const element = { clientWidth, querySelector: vi.fn((selector: string) => (selector === '.panel-tab.active' ? { scrollIntoView } : null)) }
  return { element, scrollIntoView, root: element as unknown as HTMLElement }
}

const css = readFileSync(new URL('../src/renderer/src/panel/panel.css', import.meta.url), 'utf8')
const block = (selector: string): string => {
  const start = css.indexOf(`\n${selector} {`)
  expect(start).toBeGreaterThan(-1)
  return css.slice(start, css.indexOf('}', start))
}

describe('keepInSight (slice 257)', () => {
  it('T1: scrollIntoSight scrolls the first match, as little as possible', () => {
    const r = root(340)
    scrollIntoSight(r.root, '.panel-tab.active')
    expect(r.scrollIntoView).toHaveBeenCalledTimes(1)
    expect(r.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' })
  })
  it('T2: no root and no match do nothing', () => {
    expect(() => scrollIntoSight(null, '.x')).not.toThrow()
    expect(() => scrollIntoSight(root(340).root, '.x')).not.toThrow()
  })
  it('T3: keepInSight observes the root and scrolls only when it has a width', () => {
    const { made, Observer } = fake()
    const r = root(340)
    keepInSight(r.root, '.panel-tab.active', Observer)
    expect(made).toHaveLength(1)
    expect(made[0]!.observed).toEqual([r.root])
    made[0]!.callback()
    expect(r.scrollIntoView).toHaveBeenCalledTimes(1)
    r.element.clientWidth = 0
    made[0]!.callback()
    expect(r.scrollIntoView).toHaveBeenCalledTimes(1)
  })
  it('T4: the clean-up disconnects; without a root there is no observer', () => {
    const { made, Observer } = fake()
    const stop = keepInSight(root(340).root, '.panel-tab.active', Observer)
    stop()
    expect(made[0]!.disconnects).toBe(1)
    const none = keepInSight(null, '.x', Observer)
    expect(made).toHaveLength(1)
    expect(() => none()).not.toThrow()
  })
})

describe('the tab row of the right panel (slice 257)', () => {
  it('T5: the row scrolls sideways without a scrollbar', () => {
    const tabs = block('.panel-tabs')
    expect(tabs).toContain('overflow-x: auto')
    expect(tabs).toContain('overflow-y: hidden')
    expect(tabs).toContain('scrollbar-width: none')
    expect(tabs).toContain('flex: none')
  })
  it('T6: a tab keeps its width on one line, with 6 px beside the label', () => {
    const tab = block('.panel-tab')
    expect(tab).toContain('flex: none')
    expect(tab).toContain('white-space: nowrap')
    expect(tab).toContain('padding: 4px 6px')
  })
  it('T7: the selector of the active tab has one match', () => {
    const noop = (): void => undefined
    const controller: PanelController = {
      state: { open: true, width: 340, tab: 'schedules' },
      openTerminal: noop,
      openFiles: noop,
      openBrowser: noop,
      setTab: noop,
      toggle: noop,
      setWidth: noop,
      shownWidth: 340,
      visible: true,
      visibleIfOpened: () => true
    }
    const out = renderToStaticMarkup(
      createElement(RightPanel, { controller, overview: null, tabs: ['overview', 'files', 'terminal', 'browser', 'schedules'], schedulesCount: 3 })
    )
    const active = [...out.matchAll(/<[^>]*class="panel-tab active"[^>]*>([^<]*)</g)].map((m) => m[1])
    expect(active).toEqual(['Schedules (3)'])
  })
})
