import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { schedules: {}, sessions: { models: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ state: { profiles: [], accounts: [] }, select: () => undefined, accountById: () => undefined }) }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({ summaries: [] }) }))

import type { ScheduleDetail } from '../src/shared/contracts'
import { codexModeLabel } from '../src/renderer/src/chat/codex/codexModes'
import { copilotModeLabel } from '../src/renderer/src/chat/copilot/copilotModes'
import { CODEX_RUN_MODES, COPILOT_RUN_MODES } from '../src/main/schedules/providerTools'
import { saveAction } from '../src/renderer/src/schedules/actions'
import { newScheduleState } from '../src/renderer/src/schedules/panelModel'
import { ScheduleScreenView, type ScreenHandlers } from '../src/renderer/src/schedules/ScheduleScreen'
import { initialScreen, isDirty, patchOf, RUN_MODES, runModesFor, screenReducer, type ScreenState } from '../src/renderer/src/schedules/screenState'
import { schedule } from './schedulesHelpers'

// Slice 213b (B4, P3, P9): the Schedules tab and the schedule screen on Codex and Copilot.

const detail = (over: Partial<ScheduleDetail['schedule']> = {}): ScheduleDetail => ({ schedule: schedule(over), runs: [] })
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
const view = (state: ScreenState, provider?: 'claude' | 'local' | 'codex' | 'copilot' | null): string =>
  renderToStaticMarkup(createElement(ScheduleScreenView, { state, profileName: 'Test-Sched', sourceTitle: null, models: [], handlers, ...(provider === undefined ? {} : { provider }) }))

describe('runModesFor (B4.2)', () => {
  it('Codex has two modes with the labels of codexModes.ts', () => {
    const modes = runModesFor('codex')
    expect(modes).toEqual([
      { value: 'workspace', label: codexModeLabel('workspace') },
      { value: 'readOnly', label: codexModeLabel('readOnly') }
    ])
  })

  it('Copilot has three modes, no plan, with the labels of copilotModes.ts', () => {
    expect(runModesFor('copilot')).toEqual([
      { value: 'ask', label: copilotModeLabel('ask') },
      { value: 'acceptEdits', label: copilotModeLabel('acceptEdits') },
      { value: 'autopilot', label: copilotModeLabel('autopilot') }
    ])
  })

  it('the values are the run modes of main (CODEX_RUN_MODES, COPILOT_RUN_MODES)', () => {
    expect(runModesFor('codex').map((m) => m.value)).toEqual([...CODEX_RUN_MODES])
    expect(runModesFor('copilot').map((m) => m.value)).toEqual([...COPILOT_RUN_MODES])
  })

  it('Claude and Local keep RUN_MODES', () => {
    expect(runModesFor('claude').map((m) => m.value)).toEqual([...RUN_MODES])
    expect(runModesFor('local').map((m) => m.value)).toEqual([...RUN_MODES])
  })
})

describe('newScheduleState (B4.1, P9)', () => {
  it('is enabled in a Codex and in a Copilot session', () => {
    expect(newScheduleState({ codex: true, copilot: false, scheduledRun: false })).toEqual({ enabled: true, reason: null })
    expect(newScheduleState({ codex: false, copilot: true, scheduledRun: false })).toEqual({ enabled: true, reason: null })
  })

  it('a scheduled run cannot make a schedule, on any provider', () => {
    for (const [codex, copilot] of [[false, false], [true, false], [false, true]] as const) {
      expect(newScheduleState({ codex, copilot, scheduledRun: true })).toEqual({ enabled: false, reason: 'A scheduled run cannot make a schedule.' })
    }
  })
})

describe('the screen of a Codex or Copilot schedule (B4.2, B4.3)', () => {
  it('a Copilot schedule offers its three modes by label and shows the stored one', () => {
    const out = view(loaded(detail({ providerMode: 'acceptEdits' })), 'copilot')
    expect(out).toMatch(/<option value="acceptEdits" selected="">Accept edits<\/option>/)
    for (const m of ['ask', 'autopilot']) expect(out).toContain(`value="${m}"`)
    expect(out).not.toContain('value="plan"')
    expect(out).not.toContain('value="dontAsk"')
  })

  it('a Codex schedule offers two modes by label', () => {
    const out = view(loaded(detail({ providerMode: 'readOnly' })), 'codex')
    expect(out).toContain('Edit in folder')
    expect(out).toMatch(/<option value="readOnly" selected="">Ask before every change<\/option>/)
    expect(out).not.toContain('value="auto"')
  })

  it('a Copilot schedule saves { providerMode: "autopilot" }, and only that', async () => {
    const state = loaded(detail({ providerMode: 'ask' }))
    expect(isDirty(state)).toBe(false)
    const edited = screenReducer(state, { type: 'draft', draft: { ...state.draft!, providerMode: 'autopilot' } })
    expect(isDirty(edited)).toBe(true)
    expect(patchOf(edited.detail!.schedule, edited.draft!)).toEqual({ providerMode: 'autopilot' })
    const update = vi.fn(async () => ({ ok: true as const, schedule: schedule({ providerMode: 'autopilot' }) }))
    await saveAction({ update }, edited)
    expect(update).toHaveBeenCalledWith('sch1', { providerMode: 'autopilot' })
  })

  it('a schedule without a provider mode never sends one', () => {
    const state = loaded(detail({ providerMode: null }))
    expect(patchOf(state.detail!.schedule, state.draft!)).toEqual({})
  })

  it('a Claude schedule is unchanged: its four modes by value', () => {
    const out = view(loaded(detail()), 'claude')
    for (const m of ['default', 'acceptEdits', 'auto', 'dontAsk']) expect(out).toContain(`value="${m}"`)
    expect(out).not.toContain('Autopilot')
  })

  it('a schedule of a deleted profile shows the picker disabled, with the label of a known mode', () => {
    expect(view(loaded(detail({ providerMode: 'ask' })), null)).toMatch(/<select[^>]*disabled=""[^>]*>\s*<option[^>]*>Ask before changes<\/option>\s*<\/select>/)
    expect(view(loaded(detail({ providerMode: 'readOnly' })), null)).toMatch(/<select[^>]*disabled=""[^>]*><option[^>]*>Ask before every change<\/option><\/select>/)
  })

  it('an unknown provider mode of a deleted profile shows as it is', () => {
    expect(view(loaded(detail({ providerMode: 'odd' })), null)).toMatch(/<select[^>]*disabled=""[^>]*><option[^>]*>odd<\/option><\/select>/)
  })
})
