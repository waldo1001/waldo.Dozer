import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { schedules: { list: vi.fn(), setPaused: vi.fn(), runNow: vi.fn() }, sessions: { models: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ select: () => undefined, state: { profiles: [] }, collapsedSections: new Set<string>() }) }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({ summaries: [], selectSession: () => undefined }) }))

import { ScheduleScreenView, type ScreenHandlers } from '../src/renderer/src/schedules/ScheduleScreen'
import { initialScreen, screenReducer } from '../src/renderer/src/schedules/screenState'
import { SchedulesTabView, type SchedulesTabViewProps } from '../src/renderer/src/schedules/SchedulesTab'
import { ScheduledSectionView } from '../src/renderer/src/schedules/ScheduledSection'
import { scheduledOf } from '../src/renderer/src/schedules/model'
import { schedule } from './schedulesHelpers'

// Slice 212b (B9.2, B9.4): the three optional props of the Schedules tab, and the operator pill of the Scheduled section.
function view(list: ReturnType<typeof schedule>[], over: Partial<SchedulesTabViewProps> = {}): string {
  const props: SchedulesTabViewProps = {
    entries: scheduledOf(list, []),
    summaries: [],
    newSchedule: { enabled: true, reason: null },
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

describe('SchedulesTabView sub and emptyTexts (B9.2)', () => {
  it('sub renders its line directly under the name line, and nothing when it returns null', () => {
    const out = view([schedule({ id: 'a', name: 'Daily' }), schedule({ id: 'b', name: 'Other' })], { sub: (s) => (s.id === 'a' ? 'In its own folder' : null) })
    expect(out).toContain('<div class="schp-line">In its own folder</div>')
    expect(out.match(/In its own folder/g)).toHaveLength(1)
    expect(out.indexOf('Daily')).toBeLessThan(out.indexOf('In its own folder'))
    expect(out.indexOf('In its own folder')).toBeLessThan(out.indexOf('Every 30 minutes'))
  })

  it('emptyTexts replace the two empty lines', () => {
    const out = view([], { emptyTexts: ['Tank has no schedules yet.', 'Ask it in a conversation to run something at set times.'] })
    expect(out).toContain('Tank has no schedules yet.')
    expect(out).toContain('Ask it in a conversation to run something at set times.')
    expect(out).not.toContain('No schedules in this space yet.')
  })

  it('without both props it renders as before', () => {
    const out = view([])
    expect(out).toContain('No schedules in this space yet.')
    expect(out).toContain('A schedule runs a prompt here at set times, each time as a new session.')
    const one = view([schedule({ name: 'Watch' })])
    expect(one.match(/schp-line/g)).toHaveLength(2)
  })
})

describe('ScheduledSectionView operator pill (B9.4)', () => {
  const render = (operatorNameOf?: (id: string | null | undefined) => string | null): string =>
    renderToStaticMarkup(
      createElement(ScheduledSectionView, {
        entries: scheduledOf([schedule({ id: 'a', name: 'Daily', operatorId: 'o1' }), schedule({ id: 'b', name: 'Plain' })], []),
        activeId: null,
        activeScheduleId: null,
        onOpenSchedule: () => undefined,
        onSelectRun: () => undefined,
        operatorNameOf
      })
    )

  it('a schedule whose operator is not removed shows the pill by <name>', () => {
    const out = render((id) => (id === 'o1' ? 'Tank' : null))
    expect(out).toContain('<span class="sch-pill">by Tank</span>')
    expect(out.match(/by Tank/g)).toHaveLength(1)
  })

  it('without the prop no pill shows', () => {
    expect(render()).not.toContain('by Tank')
  })
})

describe('ScheduleScreenView operator line (B9.4)', () => {
  const noop = (): void => undefined
  const handlers: ScreenHandlers = { onDraft: noop, onSave: noop, onTogglePause: noop, onRunNow: noop, onAskDelete: noop, onCancelDelete: noop, onDelete: noop, onOpenRun: noop, onRunMenu: noop, onOpenSource: noop }
  const out = (operatorName?: string | null): string =>
    renderToStaticMarkup(createElement(ScheduleScreenView, { state: screenReducer(initialScreen, { type: 'loaded', detail: { schedule: schedule({ operatorId: 'o1' }), runs: [] } }), profileName: 'Test-P', sourceTitle: null, models: [], handlers, operatorName }))

  it('shows Operator: <name> when set, and nothing otherwise', () => {
    expect(out('Tank')).toContain('<dt>Operator</dt><dd>Tank</dd>')
    expect(out(null)).not.toContain('<dt>Operator</dt>')
    expect(out()).not.toContain('<dt>Operator</dt>')
  })
})
