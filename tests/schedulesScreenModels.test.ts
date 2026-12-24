import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { schedules: {}, sessions: { models: vi.fn() }, on: () => () => undefined } }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ state: { profiles: [], accounts: [] }, select: () => undefined, accountById: () => undefined }) }))
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({ summaries: [] }) }))

import type { ModelChoice, ScheduleDetail } from '../src/shared/contracts'
import { ScheduleScreenView, type ScreenHandlers, type SchedulePickerProvider } from '../src/renderer/src/schedules/ScheduleScreen'
import { initialScreen, screenReducer, type ScreenState } from '../src/renderer/src/schedules/screenState'
import { schedule } from './schedulesHelpers'

// Slice 221 (B3): the schedule screen's model menu has the labels of the other model menus.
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
const loaded = (model: string | null): ScreenState => {
  const detail: ScheduleDetail = { schedule: schedule({ model }), runs: [] }
  return screenReducer(initialScreen, { type: 'loaded', detail })
}
const view = (model: string | null, models: ModelChoice[], over: { provider?: SchedulePickerProvider; modelFamilies?: boolean } = {}): string =>
  renderToStaticMarkup(createElement(ScheduleScreenView, { state: loaded(model), profileName: 'Test-Sched', sourceTitle: null, models, handlers, ...over }))

const opusFollow: ModelChoice = { value: 'opus', displayName: 'Opus', description: 'follows', resolvedModel: 'claude-opus-5-6', follows: true }
const opusFixed: ModelChoice = { value: 'claude-opus-5-5', displayName: 'Opus 5.5', description: 'fixed' }

describe('the model menu of a schedule (B3)', () => {
  it('shows latest and fixed like the other menus', () => {
    const out = view(null, [opusFollow, opusFixed], { modelFamilies: true })
    expect(out).toContain('Opus (latest, now 5.6)')
    expect(out).toContain('Opus 5.5 (fixed)')
  })

  it('shows a stored id that no row has as a fixed version, selected', () => {
    const out = view('claude-sonnet-5-5', [opusFollow], { modelFamilies: true })
    expect(out).toMatch(/<option value="claude-sonnet-5-5"[^>]*selected=""[^>]*>Sonnet 5.5 \(fixed\)<\/option>/)
  })

  it('shows Copilot cost words and its own default hint', () => {
    const out = view(null, [{ value: 'gpt', displayName: 'GPT', description: 'd', costWord: 'high' }, { value: 'p', displayName: 'Premium', description: 'd', costWord: 'very high' }], { provider: 'copilot' })
    expect(out).toContain('GPT · high')
    expect(out).toContain('Premium · very high')
    expect(out).toMatch(/<option value="" title="Copilot&#x27;s own default model"[^>]*>Default<\/option>/)
  })

  it('has no Default on a Local model profile once a model is set', () => {
    const rows: ModelChoice[] = [{ value: 'qwen3', displayName: 'qwen3', description: 'd' }]
    expect(view('qwen3', rows, { provider: 'local' })).not.toContain('>Default</option>')
    expect(view(null, rows, { provider: 'local' })).toContain('>Default</option>')
  })
})
