import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

/** Slice 110: the header count pills sit at the right edge, the fold button stretches to hold them. */

const state = vi.hoisted(() => ({ collapsed: new Set<string>(), summaries: [] as unknown[] }))

vi.mock('../src/renderer/src/lib/api', () => ({ api: { schedules: { list: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({
  useShell: () => ({ collapsedSections: state.collapsed, toggleSection: () => undefined, state: { route: { kind: 'chat' } }, select: () => undefined })
}))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({
  useOverview: () => ({ summaries: state.summaries, selectedId: null, selectSession: () => undefined, openNewChat: () => undefined, chatFolder: '/chats', accounts: [] })
}))
vi.mock('../src/renderer/src/sessionLinks/useSessionRowMenu', () => ({ useSessionRowMenu: () => ({ open: () => undefined, element: null }) }))

import { ChatsSection } from '../src/renderer/src/chats/ChatsSection'
import { ScheduledSectionView } from '../src/renderer/src/schedules/ScheduledSection'
import { scheduledOf } from '../src/renderer/src/schedules/model'
import { SectionToggle } from '../src/renderer/src/shell/Sidebar'
import type { SidebarSectionId } from '../src/renderer/src/shell/sidebarSections'
import { summary } from './overviewHelpers'
import { schedule } from './schedulesHelpers'

const css = readFileSync(new URL('../src/renderer/src/styles.css', import.meta.url), 'utf8')
const blockOf = (selector: string): string => css.match(new RegExp(`${selector.replace(/\./g, '\\.')}\\s*\\{[^}]*\\}`))?.[0] ?? ''

const toggleWith = (props: { id: SidebarSectionId; label: string; count?: number }): string => renderToStaticMarkup(createElement(SectionToggle, props))

const scheduled = (list: ReturnType<typeof schedule>[], runs: ReturnType<typeof summary>[]): string =>
  renderToStaticMarkup(createElement(ScheduledSectionView, { entries: scheduledOf(list, runs), activeId: null, activeScheduleId: null, onOpenSchedule: () => undefined, onSelectRun: () => undefined }))

const SLOT = '<span class="section-icon-slot" aria-hidden="true"></span>'

describe('slice 110: stretched fold button', () => {
  it('T1: a count makes the toggle stretch', () => {
    expect(toggleWith({ id: 'chats', label: 'Chats', count: 2 }).startsWith('<button class="section-toggle stretch"')).toBe(true)
  })

  it('T2: count 0 stretches too, without a pill', () => {
    const out = toggleWith({ id: 'chats', label: 'Chats', count: 0 })
    expect(out.startsWith('<button class="section-toggle stretch"')).toBe(true)
    expect(out).not.toContain('section-count')
  })

  it('T3: no count prop (Spaces) stays as today', () => {
    const out = toggleWith({ id: 'spaces', label: 'Spaces' })
    expect(out.startsWith('<button class="section-toggle"')).toBe(true)
    expect(out).not.toContain('stretch')
  })
})

describe('slice 110: Scheduled icon slot', () => {
  it('T4: the slot follows the pill inside the section-head', () => {
    state.collapsed = new Set()
    const out = scheduled([schedule({ id: 'a' })], [summary({ id: 'r1', scheduleId: 'a' })])
    const head = out.slice(out.indexOf('<div class="section-head">'))
    const headInner = head.slice(0, head.indexOf('</div>'))
    expect(headInner).toContain('section-count')
    expect(headInner).toContain(SLOT)
    expect(headInner.indexOf('section-count')).toBeLessThan(headInner.indexOf(SLOT))
  })

  it('T5: the slot is there without an open run', () => {
    state.collapsed = new Set()
    expect(scheduled([schedule({ id: 'a' })], [])).toContain(SLOT)
  })
})

describe('slice 110: CSS', () => {
  it('T6: .section-toggle.stretch fills the row', () => {
    const block = blockOf('.section-toggle.stretch')
    expect(block).not.toBe('')
    expect(block).toContain('flex: 1')
    expect(block).toContain('min-width: 0')
  })

  it('T7: .section-count goes right, 4px off the icon', () => {
    const block = blockOf('.section-count')
    expect(block).toContain('margin-left: auto')
    expect(block).toContain('margin-right: 4px')
    expect(block).not.toContain('margin-left: 2px')
  })

  it('T8: .section-icon-slot is an empty 22px square', () => {
    const block = blockOf('.section-icon-slot')
    expect(block).not.toBe('')
    for (const declaration of ['width: 22px', 'height: 22px', 'flex: none']) expect(block).toContain(declaration)
  })
})

describe('slice 110: Chats header order', () => {
  it('T9: the stretched toggle with its pill comes before the New chat icon', () => {
    state.collapsed = new Set()
    state.summaries = [summary({ id: 'c1', projectPath: '/chats', status: 'working' })]
    const out = renderToStaticMarkup(createElement(ChatsSection))
    expect(out).toContain('section-toggle stretch')
    expect(out.indexOf('section-count')).toBeGreaterThan(-1)
    expect(out.indexOf('section-count')).toBeLessThan(out.indexOf('aria-label="New chat"'))
  })
})
