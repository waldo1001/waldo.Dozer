import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { schedules: { list: vi.fn(), setPaused: vi.fn(), runNow: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ select: () => undefined }) }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({ summaries: [], selectSession: () => undefined }) }))

import { SchedulesTabView, type SchedulesTabViewProps } from '../src/renderer/src/schedules/SchedulesTab'
import { scheduledOf } from '../src/renderer/src/schedules/model'
import { summary } from './overviewHelpers'
import { schedule } from './schedulesHelpers'

// Slice 209 (B5): the markup of the Schedules tab.

const ENABLED = { enabled: true, reason: null }

function view(list: ReturnType<typeof schedule>[], over: Partial<SchedulesTabViewProps> = {}, runs: ReturnType<typeof summary>[] = []): string {
  const props: SchedulesTabViewProps = {
    entries: scheduledOf(list, runs),
    summaries: runs,
    newSchedule: ENABLED,
    busy: new Set(),
    notes: new Map(),
    onNewSchedule: () => undefined,
    onOpenSchedule: () => undefined,
    onSelectRun: () => undefined,
    onTogglePause: () => undefined,
    onRunNow: () => undefined,
    ...over
  }
  return renderToStaticMarkup(createElement(SchedulesTabView, props))
}

describe('SchedulesTabView', () => {
  it('shows the empty state and an enabled New schedule button', () => {
    const out = view([])
    expect(out).toContain('No schedules in this space yet.')
    expect(out).toContain('A schedule runs a prompt here at set times, each time as a new session.')
    expect(out).toMatch(/<button[^>]*class="button"[^>]*>New schedule<\/button>/)
    expect(out).not.toMatch(/<button[^>]*disabled=""[^>]*>New schedule/)
  })

  it('a disabled New schedule shows the reason', () => {
    const out = view([], { newSchedule: { enabled: false, reason: 'Schedules are made from a Claude session.' } })
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>New schedule<\/button>/)
    expect(out).toContain('<p class="schp-note">Schedules are made from a Claude session.</p>')
  })

  it('a schedule without a run shows its name, Not run yet, Pause and Run now', () => {
    const out = view([schedule({ name: 'Watch', lastRun: null })])
    expect(out).toContain('Watch')
    expect(out).toContain('Not run yet')
    expect(out).toContain('Every 30 minutes')
    expect(out).toMatch(/>Pause<\/button>/)
    expect(out).toMatch(/>Run now<\/button>/)
  })

  it('a paused schedule has the pill and Resume, not Pause', () => {
    const out = view([schedule({ paused: true, nextRunAt: null })])
    expect(out).toContain('<span class="sch-pill">Paused</span>')
    expect(out).toMatch(/>Resume<\/button>/)
    expect(out).not.toMatch(/>Pause<\/button>/)
  })

  it('attention is an alert', () => {
    const out = view([schedule({ attention: 'Account needs login' })])
    expect(out).toMatch(/<div class="schp-warn" role="alert">Account needs login<\/div>/)
  })

  it('a deleted schedule with an open run shows the run and no row buttons', () => {
    const out = view([schedule({ id: 'a', deleted: true })], {}, [summary({ id: 'r1', scheduleId: 'a', title: 'Morning run', status: 'idle' })])
    expect(out).toContain('Watch (deleted)')
    expect(out).toContain('Morning run')
    expect(out).not.toContain('Run now')
    expect(out).not.toMatch(/>Pause<\/button>/)
  })

  it('busy disables both row buttons', () => {
    const out = view([schedule({ id: 'a' })], { busy: new Set(['a']) })
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Pause<\/button>/)
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Run now<\/button>/)
  })

  it('shows the note of a schedule', () => {
    const out = view([schedule({ id: 'a' })], { notes: new Map([['a', 'Previous run still busy']]) })
    expect(out).toContain('<p class="form-error">Previous run still busy</p>')
  })

  it('an open run without a title is Untitled', () => {
    const out = view([schedule({ id: 'a' })], {}, [summary({ id: 'r1', scheduleId: 'a', title: '', status: 'idle' })])
    expect(out).toContain('Untitled')
    expect(out).toContain('sp-session sch-run')
  })
})
