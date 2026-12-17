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
  renderToStaticMarkup(createElement(ScheduledSectionView, { entries: scheduledOf(list, runs), activeId, activeScheduleId: null, onOpenSchedule: () => undefined, onSelectRun: () => undefined }))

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
    expect(out).toContain('🔵')
  })

  it('a deleted schedule with an open run stays, named (deleted)', () => {
    const out = view([schedule({ id: 'a', name: 'Two', deleted: true })], [summary({ id: 'r1', scheduleId: 'a', title: 'Two · x' })])
    expect(out).toContain('Two (deleted)')
  })

  describe('done check marks (slice 156a)', () => {
    const rowOf = (out: string): string => /<div class="sp-head sch-row[^"]*"[\s\S]*?<\/div>/.exec(out)?.[0] ?? ''

    it('an idle run sits in a sch-run-row with its run button unchanged and an enabled check', () => {
      const out = view([schedule({ id: 'a' })], [summary({ id: 'r1', scheduleId: 'a', status: 'idle' })])
      expect(out).toContain('class="sch-run-row"')
      expect(out).toContain('class="sp-session sch-run"')
      expect(out).toMatch(/<button[^>]*class="sch-done-btn"[^>]*aria-label="Mark done"/)
      expect(out).not.toMatch(/<button[^>]*aria-label="Mark done"[^>]*disabled/)
    })

    it('a working run has a disabled check with the reason', () => {
      const out = view([schedule({ id: 'a' })], [summary({ id: 'r1', scheduleId: 'a', status: 'working' })])
      expect(out).toMatch(/<button[^>]*class="sch-done-btn"[^>]*aria-label="Only a session that is not working can be marked done"[^>]*disabled=""|<button[^>]*disabled=""[^>]*aria-label="Only a session that is not working can be marked done"/)
    })

    it('the selected run has the selected class on its wrapper', () => {
      const out = view([schedule({ id: 'a' })], [summary({ id: 'r1', scheduleId: 'a', status: 'idle' })], 'r1')
      expect(out).toContain('class="sch-run-row selected"')
    })

    it('the schedule row has a mark-all check counting the finished runs', () => {
      const out = view(
        [schedule({ id: 'a' })],
        [
          summary({ id: 'r1', scheduleId: 'a', status: 'idle', startedAt: '2026-11-18T10:00:00.000Z' }),
          summary({ id: 'r2', scheduleId: 'a', status: 'error', startedAt: '2026-11-18T10:01:00.000Z' }),
          summary({ id: 'r3', scheduleId: 'a', status: 'working', startedAt: '2026-11-18T10:02:00.000Z' })
        ]
      )
      expect(rowOf(out)).toContain('aria-label="Mark 2 finished runs done"')
    })

    it('no mark-all check for a schedule with only a working run or with no runs', () => {
      expect(rowOf(view([schedule({ id: 'a' })], [summary({ id: 'r1', scheduleId: 'a', status: 'working' })]))).not.toContain('Mark ')
      expect(rowOf(view([schedule({ id: 'a' })]))).not.toContain('Mark ')
    })

    it('closed runs get no check', () => {
      const out = renderToStaticMarkup(
        createElement(ScheduledSectionView, {
          entries: scheduledOf([schedule({ id: 'a' })], [summary({ id: 'r1', scheduleId: 'a', status: 'done' })]),
          activeId: null,
          activeScheduleId: null,
          onOpenSchedule: () => undefined,
          onSelectRun: () => undefined,
          doneOpen: new Set(['a'])
        })
      )
      expect(out).toContain('sch-done-run')
      expect(out).not.toContain('sch-done-btn')
    })

    describe('busy schedules (slice 160)', () => {
      const busyView = (list: ReturnType<typeof schedule>[], runs: ReturnType<typeof summary>[], busy: ReadonlySet<string>): string =>
        renderToStaticMarkup(
          createElement(ScheduledSectionView, { entries: scheduledOf(list, runs), activeId: null, activeScheduleId: null, onOpenSchedule: () => undefined, onSelectRun: () => undefined, busy })
        )
      const buttonsOf = (out: string): string[] => out.match(/<button[^>]*class="sch-done-btn"[^>]*>/g) ?? []

      it('a busy schedule disables its mark-all check and every run check with the Marking done label', () => {
        const out = busyView(
          [schedule({ id: 'a' })],
          [
            summary({ id: 'r1', scheduleId: 'a', status: 'idle', startedAt: '2026-11-18T10:00:00.000Z' }),
            summary({ id: 'r2', scheduleId: 'a', status: 'error', startedAt: '2026-11-18T10:01:00.000Z' })
          ],
          new Set(['a'])
        )
        const buttons = buttonsOf(out)
        expect(buttons).toHaveLength(3)
        for (const b of buttons) {
          expect(b).toContain('disabled=""')
          expect(b).toContain('aria-label="Marking done…"')
          expect(b).toContain('title="Marking done…"')
        }
      })

      it('another schedule that is not busy keeps its enabled check', () => {
        const out = busyView(
          [schedule({ id: 'a', name: 'Alpha' }), schedule({ id: 'b', name: 'Beta' })],
          [summary({ id: 'r1', scheduleId: 'a', status: 'idle' }), summary({ id: 'r2', scheduleId: 'b', status: 'idle' })],
          new Set(['a'])
        )
        const blockB = out.split('class="sch-block"')[2] ?? ''
        const runCheck = buttonsOf(blockB).find((b) => b.includes('aria-label="Mark done"')) ?? ''
        expect(runCheck).not.toBe('')
        expect(runCheck).not.toContain('disabled')
      })
    })

    it('a note renders as an alert under its schedule', () => {
      const out = renderToStaticMarkup(
        createElement(ScheduledSectionView, {
          entries: scheduledOf([schedule({ id: 'a' })], []),
          activeId: null,
          activeScheduleId: null,
          onOpenSchedule: () => undefined,
          onSelectRun: () => undefined,
          notes: new Map([['a', 'Could not mark 1 run done: busy']])
        })
      )
      expect(out).toMatch(/<p class="sidebar-note sch-done-error" role="alert">Could not mark 1 run done: busy<\/p>/)
    })
  })
})

describe('ScheduledSectionView groups by space (slice 166)', () => {
  const two = [schedule({ id: 'a', name: 'A one', projectPath: '/w/alpha', attention: 'Folder not found' }), schedule({ id: 'b', name: 'A two', projectPath: '/w/alpha' }), schedule({ id: 'c', name: 'B one', projectPath: '/w/beta' })]
  const runs = [summary({ id: 'r1', scheduleId: 'a' }), summary({ id: 'r2', scheduleId: 'b' })]
  const grouped = (openGroups?: ReadonlySet<string>): string =>
    renderToStaticMarkup(createElement(ScheduledSectionView, { entries: scheduledOf(two, runs), activeId: null, activeScheduleId: null, onOpenSchedule: () => undefined, onSelectRun: () => undefined, openGroups, onToggleGroup: () => undefined }))

  it('openGroups undefined: every group expanded, with its folder path as title', () => {
    const out = grouped()
    expect(out.match(/class="sp-done-toggle sch-group-head"/g)).toHaveLength(2)
    expect(out.match(/aria-expanded="true"/g)!.length).toBeGreaterThanOrEqual(2)
    expect(out).toContain('title="/w/alpha"')
    expect(out).toContain('title="/w/beta"')
    expect(out).toContain('A one')
    expect(out).toContain('B one')
  })

  it('a folded group shows caret, open count and warning, and no schedule blocks', () => {
    const out = grouped(new Set())
    const head = /<button[^>]*sch-group-head[\s\S]*?<\/button>/.exec(out)?.[0] ?? ''
    expect(head).toContain('aria-label="Expand alpha"')
    expect(head).toContain('▸')
    expect(head).toContain('class="section-count" title="2 open" aria-label="2 open"')
    expect(head).toMatch(/class="sch-warn" title="A one: Folder not found"/)
    expect(out).not.toContain('sch-block')
  })

  it('an expanded group has no count or warning on its header and its blocks sit in sch-group-body', () => {
    const out = grouped(new Set(['/w/alpha']))
    const head = /<button[^>]*sch-group-head[\s\S]*?<\/button>/.exec(out)?.[0] ?? ''
    expect(head).toContain('aria-label="Collapse alpha"')
    expect(head).toContain('▾')
    expect(head).not.toContain('section-count')
    expect(head).not.toContain('sch-warn')
    expect(out).toMatch(/class="sch-group-body"[\s\S]*class="sch-block"/)
  })
})
