import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { schedules: { list: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ collapsedSections: new Set<string>(), toggleSection: () => undefined }) }))

import { ScheduledSectionView } from '../src/renderer/src/schedules/ScheduledSection'
import { scheduledOf } from '../src/renderer/src/schedules/model'
import { summary } from './overviewHelpers'
import { profile, schedule } from './schedulesHelpers'

const view = (list: ReturnType<typeof schedule>[], runs: ReturnType<typeof summary>[] = [], activeId: string | null = null): string =>
  renderToStaticMarkup(createElement(ScheduledSectionView, { entries: scheduledOf(list, runs, null, [profile()]), activeId, activeScheduleId: null, onOpenSchedule: () => undefined, onSelectRun: () => undefined }))

describe('ScheduledSectionView (slice 88c, B9.1 and B9.2)', () => {
  it('renders nothing while no schedule is visible', () => {
    expect(view([])).toBe('')
    expect(view([schedule({ deleted: true })])).toBe('')
  })

  it('one schedule renders the Scheduled head and its name', () => {
    const out = view([schedule({ name: 'Test watch' })])
    expect(out).toContain('Scheduled')
    expect(out).toContain('section-toggle')
    expect(out).toContain('Test watch')
    expect(out).not.toContain('Paused')
    expect(out).not.toContain('sch-warn')
  })

  it('a paused schedule has the Paused pill; attention gives the ! pill with the reason as its title', () => {
    const out = view([schedule({ paused: true, attention: 'Folder not found' })])
    expect(out).toContain('Paused')
    expect(out).toMatch(/class="sch-warn"[^>]*title="Folder not found"/)
    expect(out).toContain('!')
  })

  it('open runs sit under their schedule, bold when unread, with the status badge', () => {
    const out = view([schedule({ id: 'a' })], [summary({ id: 'r1', scheduleId: 'a', title: 'Watch · 18 Nov 2026 10:07', unread: true, status: 'idle' })])
    expect(out).toContain('Watch · 18 Nov 2026 10:07')
    expect(out).toContain('sp-session-title unread')
    expect(out).toContain('⚪')
  })

  it('a deleted schedule with an open run stays, named (deleted)', () => {
    const out = view([schedule({ id: 'a', name: 'Two', deleted: true })], [summary({ id: 'r1', scheduleId: 'a', title: 'Two · x' })])
    expect(out).toContain('Two (deleted)')
  })
})
