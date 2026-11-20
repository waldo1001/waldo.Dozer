import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { schedules: { list: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ collapsedSections: new Set<string>(), toggleSection: () => undefined }) }))

import { ScheduledSectionView, type ScheduledSectionViewProps } from '../src/renderer/src/schedules/ScheduledSection'
import { SCHEDULE_DONE_LIMIT, scheduledOf } from '../src/renderer/src/schedules/model'
import { summary } from './overviewHelpers'
import { profile, schedule } from './schedulesHelpers'

function findAll(node: ReactNode, test: (props: Record<string, unknown>) => boolean, found: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(node)) {
    node.forEach((n) => findAll(n, test, found))
    return found
  }
  if (node === null || typeof node !== 'object' || !('props' in node)) return found
  const el = node as { type: unknown; props: Record<string, unknown> }
  if (typeof el.type === 'function') return findAll((el.type as (p: unknown) => ReactNode)(el.props), test, found)
  if (test(el.props)) found.push(el.props)
  findAll(el.props['children'] as ReactNode, test, found)
  return found
}

const run = (id: string, status: 'done' | 'idle', at: string): ReturnType<typeof summary> =>
  summary({ id, scheduleId: 'sch1', status, origin: 'claunes', startedAt: at, endedAt: status === 'done' ? at : null, title: `Watch · ${id}` })

const runs = [run('old', 'done', '2026-11-18T10:00:00Z'), run('open', 'idle', '2026-11-18T12:00:00Z'), run('new', 'done', '2026-11-18T11:00:00Z')]

const props = (over: Partial<ScheduledSectionViewProps> = {}): ScheduledSectionViewProps => ({
  entries: scheduledOf([schedule({ id: 'sch1' })], runs, null, [profile()]),
  activeId: null,
  activeScheduleId: null,
  onOpenSchedule: () => undefined,
  onSelectRun: () => undefined,
  ...over
})

describe('Closed runs under a schedule, folded by the caret (decisions 1029, 1031)', () => {
  it('scheduledOf puts closed runs in doneRuns, newest end first, and counts them', () => {
    const [entry] = scheduledOf([schedule({ id: 'sch1' })], runs, null, [profile()])
    expect(entry!.openRuns.map((s) => s.id)).toEqual(['open'])
    expect(entry!.doneRuns.map((s) => s.id)).toEqual(['new', 'old'])
    expect(entry!.doneCount).toBe(2)
  })

  it(`keeps at most ${SCHEDULE_DONE_LIMIT} closed runs while counting all of them`, () => {
    const many = Array.from({ length: SCHEDULE_DONE_LIMIT + 3 }, (_, i) => run(`r${i}`, 'done', new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString()))
    const [entry] = scheduledOf([schedule({ id: 'sch1' })], many, null, [profile()])
    expect(entry!.doneRuns).toHaveLength(SCHEDULE_DONE_LIMIT)
    expect(entry!.doneCount).toBe(SCHEDULE_DONE_LIMIT + 3)
    expect(entry!.doneRuns[0]!.id).toBe(`r${SCHEDULE_DONE_LIMIT + 2}`)
  })

  it('starts collapsed: a caret left of the name, the open run shown, no closed runs and never a "Done" label', () => {
    const out = renderToStaticMarkup(createElement(ScheduledSectionView, props()))
    expect(out).toContain('aria-label="Expand Watch"')
    expect(out).toContain('aria-expanded="false"')
    expect(out).toContain('Watch · open')
    expect(out).not.toContain('Watch · old')
    expect(out).not.toContain('Done')
  })

  it('an open group lists the closed runs; a click opens the read-only run, a right-click opens the session menu', () => {
    const onSelectDone = vi.fn()
    const onRunMenu = vi.fn()
    const tree = ScheduledSectionView(props({ doneOpen: new Set(['sch1']), onSelectDone, onRunMenu }))
    const rows = findAll(tree, (p) => typeof p['className'] === 'string' && (p['className'] as string).includes('sch-done-run'))
    expect(rows).toHaveLength(2)
    ;(rows[0]!['onClick'] as () => void)()
    expect(onSelectDone).toHaveBeenCalledWith('new')
    const event = { preventDefault: () => undefined, clientX: 1, clientY: 2 }
    ;(rows[1]!['onContextMenu'] as (e: unknown) => void)(event)
    expect(onRunMenu).toHaveBeenCalledWith(event, expect.objectContaining({ id: 'old' }))
  })

  it('the caret calls onToggleDone with the schedule id, and the name still opens the schedule', () => {
    const onToggleDone = vi.fn()
    const onOpenSchedule = vi.fn()
    const tree = ScheduledSectionView(props({ onToggleDone, onOpenSchedule }))
    const [name] = findAll(tree, (p) => typeof p['className'] === 'string' && (p['className'] as string).includes('sch-name'))
    ;(name!['onClick'] as () => void)()
    expect(onOpenSchedule).toHaveBeenCalledWith('sch1')
    const [toggle] = findAll(tree, (p) => p['className'] === 'sp-expand')
    ;(toggle!['onClick'] as () => void)()
    expect(onToggleDone).toHaveBeenCalledWith('sch1')
  })

  it('the group is open by itself while one of its closed runs is the selected session', () => {
    const out = renderToStaticMarkup(createElement(ScheduledSectionView, props({ activeId: 'old' })))
    expect(out).toContain('Watch · old')
  })

  it('a schedule with no closed run has a disabled caret', () => {
    const out = renderToStaticMarkup(createElement(ScheduledSectionView, props({ entries: scheduledOf([schedule({ id: 'sch1' })], [runs[1]!], null, [profile()]) })))
    expect(out).toMatch(/<button class="sp-expand"[^>]*disabled=""/)
  })

  it('expanded, the caret says Collapse and the closed runs follow the open run', () => {
    const out = renderToStaticMarkup(createElement(ScheduledSectionView, props({ doneOpen: new Set(['sch1']) })))
    expect(out).toContain('aria-label="Collapse Watch"')
    expect(out.indexOf('Watch · open')).toBeLessThan(out.indexOf('Watch · new'))
    expect(out.indexOf('Watch · new')).toBeLessThan(out.indexOf('Watch · old'))
  })
})
