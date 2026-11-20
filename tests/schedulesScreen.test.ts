import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { schedules: {}, sessions: { models: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ state: { profiles: [] }, select: () => undefined }) }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({ summaries: [] }) }))

import type { ScheduleDetail } from '../src/shared/contracts'
import { openSchedule, runNowAction, removeAction, saveAction } from '../src/renderer/src/schedules/actions'
import { ScheduleScreenView, type ScreenHandlers } from '../src/renderer/src/schedules/ScheduleScreen'
import { initialScreen, isDirty, screenReducer, type ScreenState } from '../src/renderer/src/schedules/screenState'
import { runRow, schedule } from './schedulesHelpers'

const detail = (over: Partial<ScheduleDetail['schedule']> = {}, runs: ScheduleDetail['runs'] = []): ScheduleDetail => ({ schedule: schedule(over), runs })
const loaded = (d: ScheduleDetail): ScreenState => screenReducer(initialScreen, { type: 'loaded', detail: d })
const handlers: ScreenHandlers = {
  onDraft: () => undefined,
  onSave: () => undefined,
  onTogglePause: () => undefined,
  onRunNow: () => undefined,
  onAskDelete: () => undefined,
  onCancelDelete: () => undefined,
  onDelete: () => undefined,
  onOpenRun: () => undefined,
  onRunMenu: () => undefined,
  onOpenSource: () => undefined
}
const view = (state: ScreenState): string =>
  renderToStaticMarkup(createElement(ScheduleScreenView, { state, profileName: 'Test-Sched', sourceTitle: null, models: [], handlers }))
const buttonTag = (out: string, text: string): string => out.match(new RegExp(`<button[^>]*>${text}</button>`))?.[0] ?? ''

describe('opening the schedule screen (slice 88c, B9.3)', () => {
  it('calls markSeen with the id, then loads the detail', async () => {
    const calls: string[] = []
    const d = detail()
    const api = {
      markSeen: vi.fn(async (id: string) => void calls.push(`seen ${id}`)),
      get: vi.fn(async (id: string) => (calls.push(`get ${id}`), d))
    }
    expect(await openSchedule(api, 'sch1')).toBe(d)
    expect(calls).toEqual(['seen sch1', 'get sch1'])
  })
})

describe('the form (slice 88c, B9.3)', () => {
  it('shows the fields, the timing text, the next run and the read-only facts', () => {
    const out = view(loaded(detail({ nextRunAt: new Date(2026, 10, 18, 10, 30).toISOString(), cron: '*/30 * * * *' })))
    for (const t of ['Name', 'Prompt', 'Timing', 'Mode', 'Model', 'Every 30 minutes', 'Next run 18 Nov 2026 10:30', 'Test-Sched', '/work/alpha', 'Default']) expect(out).toContain(t)
    for (const m of ['default', 'acceptEdits', 'auto', 'dontAsk']) expect(out).toContain(`value="${m}"`)
    expect(out).not.toContain('value="plan"')
  })

  it('a paused schedule shows Paused instead of the next run', () => {
    const out = view(loaded(detail({ paused: true, nextRunAt: null })))
    expect(out).toContain('Paused')
    expect(out).not.toContain('Next run')
  })

  it('Save is disabled until a field changed', () => {
    const state = loaded(detail())
    expect(isDirty(state)).toBe(false)
    expect(buttonTag(view(state), 'Save')).toContain('disabled')
    const edited = screenReducer(state, { type: 'draft', draft: { ...state.draft!, name: 'Renamed' } })
    expect(isDirty(edited)).toBe(true)
    expect(buttonTag(view(edited), 'Save')).not.toContain('disabled')
  })

  it('a B3 error from update shows under the form and keeps the draft', async () => {
    const state = screenReducer(loaded(detail()), { type: 'draft', draft: { ...loaded(detail()).draft!, cron: '*/10 * * * *' } })
    const update = vi.fn(async () => ({ ok: false as const, error: 'Schedules run at most every 30 minutes; this timing runs every 10 minutes.' }))
    const action = await saveAction({ update }, state)
    expect(update).toHaveBeenCalledWith('sch1', { cron: '*/10 * * * *' })
    const next = screenReducer(state, action)
    expect(view(next)).toContain('Schedules run at most every 30 minutes; this timing runs every 10 minutes.')
    expect(isDirty(next)).toBe(true)
  })

  it('a saved change becomes the new baseline', async () => {
    const state = screenReducer(loaded(detail()), { type: 'draft', draft: { ...loaded(detail()).draft!, name: 'Renamed' } })
    const saved = schedule({ name: 'Renamed' })
    const next = screenReducer(state, await saveAction({ update: async () => ({ ok: true as const, schedule: saved }) }, state))
    expect(isDirty(next)).toBe(false)
    expect(next.error).toBeNull()
    expect(view(next)).toContain('value="Renamed"')
  })
})

describe('the buttons (slice 88c, B9.3, B9.4, B8.6)', () => {
  it('Run now refused shows its reason under the buttons', async () => {
    const state = loaded(detail())
    const action = await runNowAction({ runNow: async () => ({ ok: false as const, reason: 'The previous run is still busy.' }) }, 'sch1')
    expect(view(screenReducer(state, action))).toContain('The previous run is still busy.')
  })

  it('offers Pause when running and Resume only when paused, never both', () => {
    const running = view(loaded(detail()))
    expect(running).toContain('>Pause<')
    expect(running).not.toContain('>Resume<')
    const paused = view(loaded(detail({ paused: true, nextRunAt: null })))
    expect(paused).toContain('>Resume<')
    expect(paused).not.toContain('>Pause<')
  })

  it('Delete asks first, with the confirm text, Delete and Cancel', () => {
    const state = screenReducer(loaded(detail({ name: 'Two' })), { type: 'confirmDelete', on: true })
    const out = view(state)
    expect(out).toContain('Delete the schedule &quot;Two&quot;? Its runs stay in the Archive.')
    expect(out).toContain('>Delete<')
    expect(out).toContain('>Cancel<')
    expect(out).not.toContain('>Run now<')
    expect(view(loaded(detail()))).not.toContain('Its runs stay in the Archive.')
  })

  it('removeAction calls remove and reports it', async () => {
    const remove = vi.fn(async () => undefined)
    expect(await removeAction({ remove }, 'sch1')).toEqual({ type: 'removed' })
    expect(remove).toHaveBeenCalledWith('sch1')
  })
})

describe('a deleted schedule and the run list (slice 88c, B9.4, B9.5)', () => {
  it('says it was deleted, has no buttons and read-only fields, and keeps the runs', () => {
    const out = view(loaded(detail({ deleted: true, nextRunAt: null }, [runRow({ news: true, summary: 'Found it' })])))
    expect(out).toContain('This schedule was deleted.')
    for (const t of ['Save', 'Pause', 'Resume', 'Run now', 'Delete<']) expect(out).not.toContain(`>${t}`)
    expect(out).toMatch(/<textarea[^>]*disabled/)
    expect(out).toContain('Found it')
  })

  it('no runs shows No runs yet.', () => {
    expect(view(loaded(detail()))).toContain('No runs yet.')
  })

  it('a run row: slot time, label and summary', () => {
    const out = view(loaded(detail({}, [runRow({ news: true, summary: 'Edge build moved', kind: 'catch_up' }), runRow({ id: 'r2', outcome: 'skipped_busy', sessionId: null })])))
    expect(out).toContain('18 Nov 2026 10:07')
    expect(out).toContain('News (catch-up)')
    expect(out).toContain('Edge build moved')
    expect(out).toContain('Skipped: previous run still busy')
    expect(out).not.toContain('No runs yet.')
  })
})
