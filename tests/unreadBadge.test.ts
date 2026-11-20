import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { schedules: { list: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({
  useShell: () => ({ collapsedSections: new Set<string>(), toggleSection: () => undefined, select: vi.fn(), openLogin: vi.fn() })
}))

import { NeedsMe } from '../src/renderer/src/overview/NeedsMe'
import { NestedRows } from '../src/renderer/src/nested/NestedRows'
import { ScheduledSectionView } from '../src/renderer/src/schedules/ScheduledSection'
import { scheduledOf } from '../src/renderer/src/schedules/model'
import { statusBadge, statusTitle } from '../src/renderer/src/overview/sessionTree'
import { summary } from './overviewHelpers'
import { profile, schedule } from './schedulesHelpers'

const count = (haystack: string, needle: string): number => haystack.split(needle).length - 1

describe('blue dot for unread finished sessions (slice 92)', () => {
  it('statusBadge(idle, unread) is the blue dot', () => {
    expect(statusBadge('idle', true)).toBe('🔵')
  })

  it('the other statuses ignore unread (P2)', () => {
    expect((['working', 'waiting', 'error', 'interrupted', 'done'] as const).map((s) => statusBadge(s, true))).toEqual(['🟢', '🟠', '🔴', '⏸', '✅'])
  })

  it('statusTitle adds (unread) after the status, for any status', () => {
    expect(statusTitle(summary({ status: 'idle', unread: true }))).toBe('idle (unread)')
    expect(statusTitle(summary({ status: 'idle', unread: false }))).toBe('idle')
    expect(statusTitle(summary({ status: 'error', unread: true }))).toBe('error (unread)')
  })

  it('Spaces rows: one blue and one white dot, tooltip idle (unread)', () => {
    const out = renderToStaticMarkup(
      createElement(NestedRows, {
        active: [summary({ id: 'A', status: 'idle', unread: true }), summary({ id: 'B', status: 'idle', unread: false })],
        activeId: null,
        onSelectSession: () => undefined,
        onSelectHistory: () => undefined,
        onContextMenu: () => undefined
      })
    )
    expect(count(out, '🔵')).toBe(1)
    expect(count(out, '⚪')).toBe(1)
    expect(out).toContain('title="idle (unread)"')
  })

  it('Scheduled open runs: blue dot and tooltip idle (unread)', () => {
    const list = [schedule({ id: 'a' })]
    const runs = [summary({ id: 'r1', scheduleId: 'a', status: 'idle', unread: true })]
    const out = renderToStaticMarkup(
      createElement(ScheduledSectionView, { entries: scheduledOf(list, runs, null, [profile()]), activeId: null, activeScheduleId: null, onOpenSchedule: () => undefined, onSelectRun: () => undefined })
    )
    expect(out).toContain('🔵')
    expect(out).toContain('title="idle (unread)"')
  })

  it('Needs me: an unread finished session shows the blue dot', () => {
    const out = renderToStaticMarkup(
      createElement(NeedsMe, { sessions: [summary({ status: 'idle', unread: true })], profiles: [profile()], loginAccounts: [], selectedId: null, onSelect: () => undefined })
    )
    expect(out).toContain('🔵')
  })
})
