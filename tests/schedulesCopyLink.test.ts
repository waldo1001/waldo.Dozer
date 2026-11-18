import { createElement, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { schedules: {}, sessions: { models: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ collapsedSections: new Set<string>(), state: { profiles: [] }, select: () => undefined }) }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({ summaries: [] }) }))

import { ScheduledSectionView } from '../src/renderer/src/schedules/ScheduledSection'
import { ScheduleScreenView, type ScreenHandlers } from '../src/renderer/src/schedules/ScheduleScreen'
import { scheduledOf } from '../src/renderer/src/schedules/model'
import { initialScreen, screenReducer } from '../src/renderer/src/schedules/screenState'
import { summary } from './overviewHelpers'
import { profile, runRow, schedule } from './schedulesHelpers'

/** Walks a rendered tree, calling function components (all hook-free or mocked here), and collects the props of matching elements. */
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

const event = { preventDefault: () => undefined, clientX: 10, clientY: 20 }

describe('Copy link to a scheduled run (follow-up of slice 88c)', () => {
  it('a right-click on a run row in the Scheduled section opens the session menu for that run', () => {
    const run = summary({ id: 'run1', scheduleId: 'sch1', status: 'idle', origin: 'claunes' })
    const onRunMenu = vi.fn()
    const tree = ScheduledSectionView({
      entries: scheduledOf([schedule({ id: 'sch1' })], [run], null, [profile()]),
      activeId: null,
      activeScheduleId: null,
      onOpenSchedule: () => undefined,
      onSelectRun: () => undefined,
      onRunMenu
    })
    const rows = findAll(tree, (p) => typeof p['className'] === 'string' && (p['className'] as string).includes('sch-run'))
    expect(rows).toHaveLength(1)
    ;(rows[0]!['onContextMenu'] as (e: unknown) => void)(event)
    expect(onRunMenu).toHaveBeenCalledWith(event, expect.objectContaining({ id: 'run1', origin: 'claunes' }))
  })

  it('a right-click on a run in the schedule screen opens the menu for its session; a row without a session has none', () => {
    const onRunMenu = vi.fn()
    const handlers = { onOpenRun: () => undefined, onRunMenu } as unknown as ScreenHandlers
    const state = screenReducer(initialScreen, { type: 'loaded', detail: { schedule: schedule({ id: 'sch1' }), runs: [runRow({ id: 'r1', sessionId: 'run1' }), runRow({ id: 'r2', sessionId: null, outcome: 'skipped_busy' })] } })
    const tree = createElement(ScheduleScreenView, { state, profileName: 'Test-Sched', sourceTitle: null, models: [], handlers })
    const links = findAll(tree, (p) => p['className'] === 'sch-run-link')
    expect(links).toHaveLength(1)
    ;(links[0]!['onContextMenu'] as (e: unknown) => void)(event)
    expect(onRunMenu).toHaveBeenCalledWith(event, expect.objectContaining({ sessionId: 'run1' }))
  })
})
