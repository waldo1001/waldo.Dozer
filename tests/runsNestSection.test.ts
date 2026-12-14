import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { schedules: { list: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ collapsedSections: new Set<string>(), toggleSection: () => undefined }) }))

import { ScheduledSectionView } from '../src/renderer/src/schedules/ScheduledSection'
import { scheduledOf } from '../src/renderer/src/schedules/model'
import { summary } from './overviewHelpers'
import { schedule } from './schedulesHelpers'

/** Slice 167b (B7): the children of a run in the Scheduled section. */
const view = (runs: ReturnType<typeof summary>[], activeId: string | null = null, busy?: ReadonlySet<string>): string =>
  renderToStaticMarkup(
    createElement(ScheduledSectionView, {
      entries: scheduledOf([schedule({ id: 'a' })], runs),
      activeId,
      activeScheduleId: null,
      onOpenSchedule: () => undefined,
      onSelectRun: () => undefined,
      ...(busy ? { busy } : {})
    })
  )

const run = (over: Parameters<typeof summary>[0] = {}) => summary({ id: 'r1', scheduleId: 'a', title: 'Sweep run', startedAt: '2026-12-14T08:00:00.000Z', ...over })
const child = (over: Parameters<typeof summary>[0] = {}) => summary({ id: 'c1', parentSessionId: 'r1', title: 'Check A', startedAt: '2026-12-14T08:01:00.000Z', ...over })

describe('a run child row (slice 167b, B7.2, B7.3)', () => {
  it('renders after its run with the mark, class child and its title', () => {
    const out = view([run(), child()])
    expect(out).toContain('class="sp-session sch-run child"')
    expect(out).toContain('<span class="sp-child-mark" aria-hidden="true">↳</span>')
    expect(out).toContain('Check A')
    expect(out.indexOf('Sweep run')).toBeLessThan(out.indexOf('Check A'))
  })

  it('a child row is in a sch-run-row of its own and is bold when unread', () => {
    const out = view([run(), child({ unread: true })])
    expect(out.match(/class="sch-run-row"/g)).toHaveLength(2)
    expect(out).toContain('sp-session-title unread')
  })

  it('the check of an idle child is enabled, of a working child disabled with the reason', () => {
    const idle = view([run(), child({ status: 'idle' })])
    expect(idle.match(/aria-label="Mark done"/g)).toHaveLength(2)
    expect(idle).not.toMatch(/<button[^>]*aria-label="Mark done"[^>]*disabled/)
    const working = view([run({ status: 'idle' }), child({ status: 'working' })])
    expect(working.match(/aria-label="Only a session that is not working can be marked done"/g)).toHaveLength(1)
    expect(working).toMatch(/<button[^>]*aria-label="Only a session that is not working can be marked done"[^>]*disabled=""|<button[^>]*disabled=""[^>]*aria-label="Only a session that is not working can be marked done"/)
  })

  it('while the schedule is busy the child check is disabled too', () => {
    const out = view([run(), child({ status: 'idle' })], null, new Set(['a']))
    expect(out).not.toMatch(/<button[^>]*aria-label="Mark done"/)
    expect(out.match(/aria-label="Marking done…"/g)).toHaveLength(3) // the schedule check, the run, the child
  })

  it('the selected child has the selected class on its wrapper', () => {
    const out = view([run(), child()], 'c1')
    expect(out).toContain('class="sch-run-row selected"')
  })

  it('a Done child is not listed', () => {
    const out = view([run(), child({ status: 'done' })])
    expect(out).not.toContain('Check A')
  })
})

describe('a closed run with an open child (slice 167b, B7.1, B7.2)', () => {
  it('the run row is dimmed with done-parent and the child sits under it', () => {
    const out = view([run({ status: 'done', endedAt: '2026-12-14T08:05:00.000Z' }), child({ status: 'working' })])
    expect(out).toContain('done-parent')
    expect(out).toContain('Check A')
    expect(out.indexOf('Sweep run')).toBeLessThan(out.indexOf('Check A'))
  })

  it('an open run has no done-parent class', () => {
    expect(view([run(), child()])).not.toContain('done-parent')
  })

  it('the schedule check counts runs only: a dimmed Done run is not finished', () => {
    const out = view([run({ status: 'done' }), child({ status: 'idle' })])
    expect(out).not.toContain('Mark 1 finished run done')
    expect(out).not.toContain('finished runs done')
  })

  it('the schedule check counts the open runs, not the children', () => {
    const out = view([run({ status: 'idle' }), child({ status: 'idle' }), child({ id: 'c2', status: 'idle' })])
    expect(out).toContain('aria-label="Mark 1 finished run done"')
  })
})
