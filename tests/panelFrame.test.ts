import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { RightPanel, type PanelController } from '../src/renderer/src/panel/RightPanel'
import type { PanelTab } from '../src/renderer/src/panel/panelState'

function controller(tab: PanelTab): PanelController {
  const noop = (): void => undefined
  return {
    state: { open: true, width: 340, tab },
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
}

function frame(tab: PanelTab): string {
  return renderToStaticMarkup(
    createElement(RightPanel, {
      controller: controller(tab),
      overview: createElement('div', { id: 'ov-node' }, 'overview-node'),
      files: createElement('div', { id: 'files-node' }, 'files-node'),
      terminal: createElement('div', { id: 'term-node' }, 'terminal-node')
    })
  )
}

describe('panel frame tabs (P17, P22)', () => {
  it('tab order: Overview, Files, Terminal', () => {
    const out = frame('overview')
    const labels = [...out.matchAll(/<button[^>]*class="panel-tab[^"]*"[^>]*>([^<]*)<\/button>/g)].map((m) => m[1])
    expect(labels).toEqual(['Overview', 'Files', 'Terminal'])
  })
  it('the active tab has class active and aria-selected', () => {
    const out = frame('files')
    expect(out).toMatch(/<button[^>]*class="panel-tab active"[^>]*aria-selected="true"[^>]*>Files<\/button>/)
    expect(out.match(/aria-selected="true"/g)).toHaveLength(1)
  })
  it('only active mounts: on files the overview and terminal nodes are absent', () => {
    const out = frame('files')
    expect(out).toContain('files-node')
    expect(out).not.toContain('overview-node')
    expect(out).not.toContain('terminal-node')
  })
  it('files stays mounted but hidden while another tab shows (P22)', () => {
    const out = frame('terminal')
    expect(out).toContain('terminal-node')
    expect(out).not.toContain('overview-node')
    expect(out).toMatch(/<div class="panel-pane" hidden="">\s*<div id="files-node">files-node<\/div>/)
  })
  it('on overview the files node is hidden too, the overview node visible', () => {
    const out = frame('overview')
    expect(out).toContain('overview-node')
    expect(out).toMatch(/<div class="panel-pane" hidden=""><div id="files-node">/)
    expect(out).not.toMatch(/<div class="panel-pane" hidden=""><div id="ov-node">/)
  })
})

describe('panel frame with one tab (slice 45b, B16, P6)', () => {
  it('tabs={[overview]} with the saved tab terminal: no tab row, the overview shows, the saved tab stays terminal', () => {
    const calls: string[] = []
    const c = { ...controller('terminal'), setTab: (tab: PanelTab) => void calls.push(tab) }
    const out = renderToStaticMarkup(createElement(RightPanel, { controller: c, tabs: ['overview'], overview: createElement('div', { id: 'ov-node' }, 'overview-node') }))
    expect(out).not.toContain('panel-tabs')
    expect(out).toContain('overview-node')
    expect(out).not.toContain('terminal-node')
    expect(c.state.tab).toBe('terminal')
    expect(calls).toEqual([])
  })
  it('the default tabs still draw the row', () => {
    expect(frame('overview')).toContain('panel-tabs')
  })
})
