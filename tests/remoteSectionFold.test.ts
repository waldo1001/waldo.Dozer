import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { SessionSummary } from '../src/shared/contracts'
import type { RemoteOpenGroup } from '../src/shared/remote'

/** Slice 131: the Remote section folds like Chats, Scheduled and Spaces, and its header shows the open count. */

const state = vi.hoisted(() => ({ collapsed: new Set<string>(), groups: [] as unknown[] }))

vi.mock('../src/renderer/src/lib/api', () => ({ api: { on: () => () => undefined } }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({ summaries: [], accounts: [] }) }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({
  useShell: () => ({ collapsedSections: state.collapsed, toggleSection: () => undefined, state: { route: { kind: 'chat' } }, select: () => undefined })
}))
vi.mock('../src/renderer/src/remote/useRemoteOpen', () => ({
  useRemoteOpen: () => ({ groups: state.groups, open: () => undefined, retry: () => undefined, selected: null })
}))

import { RemoteSection } from '../src/renderer/src/remote/RemoteSection'
import { remoteOpenCount } from '../src/renderer/src/remote/remoteSectionModel'
import { summary } from './overviewHelpers'

const group = (sessions: SessionSummary[], more = 0, state: RemoteOpenGroup['state'] = 'open', hostId: string | null = 'h1'): RemoteOpenGroup => ({ hostId, name: 'MacMini1', state, sessions, more })

const a = summary({ id: 'a', title: 'Alpha session' })
const b = summary({ id: 'b', title: 'Beta session' })
const c = summary({ id: 'c', title: 'Gamma session' })

const render = (): string => renderToStaticMarkup(createElement(RemoteSection))

describe('slice 131: remoteOpenCount', () => {
  it('T1: no groups count 0', () => {
    expect(remoteOpenCount([])).toBe(0)
  })

  it('T2: the sum of sessions and cut rows over all groups', () => {
    expect(remoteOpenCount([group([a, b]), group([c], 5, 'open', 'h2')])).toBe(8)
  })

  it('T3: an unreachable group counts 0', () => {
    expect(remoteOpenCount([group([], 0, 'unreachable')])).toBe(0)
  })
})

describe('slice 131: RemoteSection fold', () => {
  it('T4: expanded, the toggle stretches with the count and the rows show', () => {
    state.collapsed = new Set()
    state.groups = [group([a, b])]
    const out = render()
    expect(out).toContain('<button class="section-toggle stretch" aria-expanded="true" aria-controls="section-remote"')
    expect(out).toContain('2 open')
    expect(out).toContain('id="section-remote"')
    expect(out).toContain('Alpha session')
    expect(out).toContain('Beta session')
  })

  it('T5: folded, only the header stays', () => {
    state.collapsed = new Set(['remote'])
    state.groups = [group([a, b])]
    const out = render()
    expect(out).toContain('aria-expanded="false"')
    expect(out).toContain('Remote')
    expect(out).not.toContain('id="section-remote"')
    expect(out).not.toContain('Alpha session')
    expect(out).not.toContain('Beta session')
  })

  it('T6: no group renders nothing, folded or not', () => {
    state.groups = []
    state.collapsed = new Set()
    expect(render()).toBe('')
    state.collapsed = new Set(['remote'])
    expect(render()).toBe('')
  })

  it('T7: the old heading span and its CSS rule are gone', () => {
    expect(readFileSync(new URL('../src/renderer/src/remote/RemoteSection.tsx', import.meta.url), 'utf8')).not.toContain('remote-heading')
    expect(readFileSync(new URL('../src/renderer/src/remote/remote.css', import.meta.url), 'utf8')).not.toContain('.remote-heading')
  })

  it('T8: the pill comes before the icon slot inside the header', () => {
    state.collapsed = new Set()
    state.groups = [group([a, b])]
    const out = render()
    const head = out.slice(out.indexOf('<div class="section-head">'))
    const inner = head.slice(0, head.indexOf('</div>'))
    const slot = '<span class="section-icon-slot" aria-hidden="true"></span>'
    expect(inner).toContain('section-count')
    expect(inner).toContain(slot)
    expect(inner.indexOf('section-count')).toBeLessThan(inner.indexOf(slot))
  })
})
