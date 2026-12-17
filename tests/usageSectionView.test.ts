import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AccountUsage } from '../src/shared/contracts'
import type { PanelController } from '../src/renderer/src/panel/RightPanel'
import { RightPanel } from '../src/renderer/src/panel/RightPanel'
import { UsageSection, UsageSectionView } from '../src/renderer/src/usage/UsageSection'
import { UsagePanelButton } from '../src/renderer/src/usage/UsagePanelButton'

const NOW = Date.now()
const iso = (min: number): string => new Date(NOW + min * 60000).toISOString()
const make = (fable = 78): AccountUsage => ({
  accountId: 'acc',
  fetchedAt: iso(-1),
  sessionIds: [],
  windows: [
    { key: 'five_hour', label: '5h', percent: 14, resetsAt: iso(130) },
    { key: 'seven_day', label: '7d', percent: 59, resetsAt: iso(4000) },
    { key: 'model:Fable', label: 'Fable', percent: fable, resetsAt: iso(2280) }
  ]
})
const view = (usage: AccountUsage, folded: boolean): string =>
  renderToStaticMarkup(createElement(UsageSectionView, { usage, accountLabel: 'Test-Acc', folded, onToggle: () => {}, nowMs: NOW }))
const count = (s: string, needle: string): number => s.split(needle).length - 1

describe('UsageSectionView (slice 33 B4)', () => {
  it('13. open', () => {
    const out = view(make(), false)
    for (const t of ['usage-rings', '5h', '7d', 'Fable', '14%', 'Test-Acc', 'aria-expanded="true"']) expect(out).toContain(t)
    expect(count(out, 'role="meter"')).toBe(3)
    expect(out).not.toContain('usage-row')
    expect(out).not.toContain('Resets in')
    expect(out).not.toMatch(/[█░]/)
  })
  it('14. tones', () => {
    const out = view(make(), false)
    expect(out).toContain('usage-ring-item tone-warn')
    expect(out).toContain('usage-ring-item tone-calm')
    const red = view(make(93), false)
    expect(red).toContain('usage-ring-item tone-failed')
    expect(red).toMatch(/title="[^"]*Almost out · 93%/)
  })
  it('15. folded', () => {
    const out = view(make(), true)
    expect(out).toContain('aria-expanded="false"')
    expect(out).toContain('Fable 78%')
    expect(count(out, 'usage-dot tone-warn')).toBe(1)
    expect(out).not.toContain('role="meter"')
    expect(out).not.toContain('Test-Acc')
  })
  it('16. folded and calm has no dot', () => {
    const out = view({ ...make(), windows: make().windows.map((w) => ({ ...w, percent: 20 })) }, true)
    expect(out).toContain('usage-summary')
    expect(out).not.toContain('usage-dot')
  })
  it('17. UsageSection renders nothing without figures', () => {
    expect(renderToStaticMarkup(createElement(UsageSection, { usage: null, accountLabel: 'x' }))).toBe('')
    expect(renderToStaticMarkup(createElement(UsageSection, { usage: { ...make(), windows: [] }, accountLabel: 'x' }))).toBe('')
  })
  it('17b. UsageSection with figures renders the section', () => {
    expect(renderToStaticMarkup(createElement(UsageSection, { usage: make(), accountLabel: 'x' }))).toContain('usage-section')
  })
})

describe('UsagePanelButton (slice 33 B6)', () => {
  const btn = (panelVisible: boolean): string =>
    renderToStaticMarkup(createElement(UsagePanelButton, { usage: make(), pressed: true, panelVisible, onToggle: () => {} }))
  it('18. dot while the panel is out of sight', () => {
    const out = btn(false)
    expect(out).toContain('usage-dot tone-warn')
    expect(out).toContain('aria-pressed')
    expect(out).toMatch(/title="Fable 78%/)
    const shown = btn(true)
    expect(shown).not.toContain('usage-dot')
    expect(shown).toContain('title="Show or hide the panel (⌘\\)"')
    for (const out of [btn(false), shown]) {
      expect(out).toContain('ov-icon-button')
      expect(out).toContain('class="ui-icon"')
      expect(out).not.toContain('Panel</')
    }
    expect(shown).toContain('aria-label="Show or hide the panel (⌘\\)"')
    expect(btn(false)).toMatch(/aria-label="Fable 78%/)
  })
})

describe('RightPanel usage prop (slice 33 B5)', () => {
  const controller = {
    state: { open: true, width: 340, tab: 'terminal' },
    openTerminal: () => {},
    toggle: () => {},
    setWidth: () => {},
    shownWidth: 340,
    visible: true,
    visibleIfOpened: () => true
  } as unknown as PanelController
  it('19. usage renders after the panel body', () => {
    const out = renderToStaticMarkup(createElement(RightPanel, { controller, usage: createElement('i', { id: 'u' }), overview: null, files: null, terminal: createElement('b', { id: 'body' }) }))
    expect(out.indexOf('id="body"')).toBeGreaterThan(-1)
    expect(out.indexOf('id="u"')).toBeGreaterThan(out.indexOf('id="body"'))
    const bodyEnd = out.indexOf('</div>', out.indexOf('id="body"'))
    expect(out.indexOf('id="u"')).toBeGreaterThan(bodyEnd)
    const without = renderToStaticMarkup(createElement(RightPanel, { controller, overview: null, files: null, terminal: createElement('b', { id: 'body' }) }))
    expect(without).not.toContain('usage-section')
  })
})

describe('the band is gone (slice 33 B1)', () => {
  it('20. no renderer file mentions the band', () => {
    const root = join(__dirname, '..', 'src', 'renderer', 'src')
    const hits: string[] = []
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.(tsx?|css)$/.test(name)) {
          const text = readFileSync(p, 'utf8')
          if (/UsageBand|usage-band|bandText|[█░]/.test(text)) hits.push(p)
        }
      }
    }
    walk(root)
    expect(hits).toEqual([])
  })
})
