import { describe, expect, it } from 'vitest'
import { COPILOT_MODES } from '../src/shared/contracts'
import { COPILOT_MODE_OPTIONS, copilotModeLabel, copilotModeMenu } from '../src/renderer/src/chat/copilot/copilotModes'

// Slice 74c, B12.2: the four Copilot modes with the literal labels and hints of the spec.
describe('the Copilot mode menu', () => {
  it('has exactly the four labels and hints of B12.2, in that order', () => {
    expect(COPILOT_MODE_OPTIONS).toEqual([
      { value: 'ask', label: 'Ask before changes', hint: 'Asks before every change and command. Reads in the folder are free.' },
      { value: 'acceptEdits', label: 'Accept edits', hint: 'Changes files in the folder without asking; asks for commands and anything outside.' },
      { value: 'plan', label: 'Plan', hint: 'Plans without changing anything; you approve the plan.' },
      { value: 'autopilot', label: 'Autopilot', hint: 'Works on its own in the folder; asks for anything outside it.' }
    ])
  })

  it('covers every CopilotMode of the contract and nothing else', () => {
    expect(COPILOT_MODE_OPTIONS.map((o) => o.value)).toEqual([...COPILOT_MODES])
  })

  it('names a mode, and the menu entries are never disabled', () => {
    expect(copilotModeLabel('acceptEdits')).toBe('Accept edits')
    expect(copilotModeMenu().every((o) => o.disabled === false)).toBe(true)
    expect(copilotModeMenu().map((o) => o.value)).toEqual(['ask', 'acceptEdits', 'plan', 'autopilot'])
  })
})
