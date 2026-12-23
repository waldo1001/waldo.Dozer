import { describe, expect, it } from 'vitest'
import { CODEX_RUN_MODES, COPILOT_RUN_MODES, providerModeOf } from '../src/main/schedules/providerTools'

// Slice 213a (B2.2, P3, P4): the run modes of a Codex and a Copilot schedule and how a wanted or inherited mode is chosen.
describe('providerModeOf', () => {
  it('has no plan mode in either list (decision 1013)', () => {
    expect([...CODEX_RUN_MODES]).toEqual(['workspace', 'readOnly'])
    expect([...COPILOT_RUN_MODES]).toEqual(['ask', 'acceptEdits', 'autopilot'])
  })

  it('takes the source session mode when it is a run mode, else the default of the provider', () => {
    expect(providerModeOf('codex', '', 'readOnly')).toEqual({ ok: true, mode: 'readOnly' })
    expect(providerModeOf('codex', '', 'plan')).toEqual({ ok: true, mode: 'workspace' })
    expect(providerModeOf('copilot', '', null)).toEqual({ ok: true, mode: 'ask' })
    expect(providerModeOf('copilot', '', 'plan')).toEqual({ ok: true, mode: 'ask' })
    expect(providerModeOf('copilot', '', 'autopilot')).toEqual({ ok: true, mode: 'autopilot' })
  })

  it('takes a wanted mode that is in the list', () => {
    expect(providerModeOf('codex', 'readOnly', 'workspace')).toEqual({ ok: true, mode: 'readOnly' })
    expect(providerModeOf('copilot', 'acceptEdits', null)).toEqual({ ok: true, mode: 'acceptEdits' })
  })

  it('refuses a wanted mode that is not in the list, naming the list', () => {
    expect(providerModeOf('codex', 'auto', null)).toEqual({ ok: false, error: 'The mode must be one of workspace, readOnly.' })
    expect(providerModeOf('copilot', 'plan', null)).toEqual({ ok: false, error: 'The mode must be one of ask, acceptEdits, autopilot.' })
  })
})
