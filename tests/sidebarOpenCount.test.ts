import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

/** Slice 107: the open count on the Chats and Scheduled headers. */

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
import { openRunCount, scheduledOf } from '../src/renderer/src/schedules/model'
import { SectionToggle } from '../src/renderer/src/shell/Sidebar'
import type { SidebarSectionId } from '../src/renderer/src/shell/sidebarSections'
import { summary } from './overviewHelpers'
import { schedule } from './schedulesHelpers'

const toggleWith = (props: { id: SidebarSectionId; label: string; count?: number }): string => renderToStaticMarkup(createElement(SectionToggle, props))

const scheduled = (list: ReturnType<typeof schedule>[], runs: ReturnType<typeof summary>[]): string =>
  renderToStaticMarkup(createElement(ScheduledSectionView, { entries: scheduledOf(list, runs), activeId: null, activeScheduleId: null, onOpenSchedule: () => undefined, onSelectRun: () => undefined }))

const chats = (summaries: ReturnType<typeof summary>[]): string => {
  state.summaries = summaries
  return renderToStaticMarkup(createElement(ChatsSection))
}

const chat = (id: string, overrides: Parameters<typeof summary>[0] = {}): ReturnType<typeof summary> => summary({ id, projectPath: '/chats', ...overrides })

describe('SectionToggle count (slice 107, B1)', () => {
  it('T1: a count renders the muted number with title and aria-label after the label', () => {
    const out = toggleWith({ id: 'chats', label: 'Chats', count: 3 })
    expect(out).toContain('<span class="section-count" title="3 open" aria-label="3 open">3</span>')
    expect(out.indexOf('Chats')).toBeLessThan(out.indexOf('section-count'))
  })

  it('T2: 0, undefined, negative and NaN render no number', () => {
    expect(toggleWith({ id: 'chats', label: 'Chats', count: 0 })).not.toContain('section-count')
    expect(toggleWith({ id: 'chats', label: 'Chats' })).not.toContain('section-count')
    expect(toggleWith({ id: 'chats', label: 'Chats', count: -1 })).not.toContain('section-count')
    expect(toggleWith({ id: 'chats', label: 'Chats', count: NaN })).not.toContain('section-count')
  })

  it('T3: no cap', () => {
    const out = toggleWith({ id: 'chats', label: 'Chats', count: 123 })
    expect(out).toContain('title="123 open"')
    expect(out).toContain('>123</span>')
  })
})

describe('openRunCount (slice 107, B4)', () => {
  it('T4: sums the open runs of all schedules, 0 without runs', () => {
    const list = [schedule({ id: 'a', name: 'A' }), schedule({ id: 'b', name: 'B' })]
    const runs = [
      summary({ id: 'r1', scheduleId: 'a' }),
      summary({ id: 'r2', scheduleId: 'a', unread: true }),
      summary({ id: 'r3', scheduleId: 'a', status: 'done' }),
      summary({ id: 'r4', scheduleId: 'b' })
    ]
    expect(openRunCount(scheduledOf(list, runs))).toBe(3)
    expect(openRunCount(scheduledOf(list, []))).toBe(0)
  })

  it('T5: a deleted schedule with an open run counts; paused with attention and no open run does not', () => {
    expect(openRunCount(scheduledOf([schedule({ id: 'a', deleted: true })], [summary({ id: 'r1', scheduleId: 'a' })]))).toBe(1)
    expect(openRunCount(scheduledOf([schedule({ id: 'a', paused: true, attention: 'Folder not found' })], []))).toBe(0)
  })
})

describe('ScheduledSectionView count (slice 107)', () => {
  it('T6: one open run shows 1 open; only a done run shows none', () => {
    state.collapsed = new Set()
    expect(scheduled([schedule({ id: 'a' })], [summary({ id: 'r1', scheduleId: 'a' })])).toContain('aria-label="1 open"')
    expect(scheduled([schedule({ id: 'a' })], [summary({ id: 'r1', scheduleId: 'a', status: 'done' })])).not.toContain('section-count')
  })

  it('T9: collapsed sections keep the count (B2)', () => {
    state.collapsed = new Set(['scheduled', 'chats'])
    expect(toggleWith({ id: 'scheduled', label: 'Scheduled', count: 1 })).toContain('aria-label="1 open"')
    const out = scheduled([schedule({ id: 'a' })], [summary({ id: 'r1', scheduleId: 'a' })])
    expect(out).toContain('aria-label="1 open"')
    expect(out).not.toContain('id="section-scheduled"')
    state.collapsed = new Set()
  })
})

describe('ChatsSection count (slice 107, B3)', () => {
  it('T7: working and unread chats count, done chats do not', () => {
    state.collapsed = new Set()
    const out = chats([
      chat('c1', { status: 'working' }),
      chat('c2', { status: 'idle', unread: true }),
      chat('c3', { status: 'done' }),
      chat('c4', { status: 'done' }),
      chat('c5', { status: 'done' })
    ])
    expect(out).toContain('title="2 open"')
  })

  it('T8: done chats and a non-claunes chat show no number', () => {
    state.collapsed = new Set()
    const out = chats([chat('c1', { status: 'done' }), chat('c2', { status: 'idle', origin: 'external' })])
    expect(out).not.toContain('section-count')
  })
})

describe('SpacesSection (slice 107, B6)', () => {
  it('T10: the Spaces toggle gets no count', () => {
    const source = readFileSync(new URL('../src/renderer/src/spaces/SpacesSection.tsx', import.meta.url), 'utf8')
    expect(source).toContain('<SectionToggle id="spaces" label="Spaces" />')
  })
})
