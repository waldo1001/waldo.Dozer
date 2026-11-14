import { describe, expect, it } from 'vitest'
import { CODEX_MODES } from '../src/shared/contracts'
import { CODEX_MODE_OPTIONS, codexModeLabel, codexModeMenu } from '../src/renderer/src/chat/codex/codexModes'

// Slice 68c, B12.2 (P17): the three Codex modes with the literal labels and hints of the spec.
describe('the Codex mode menu', () => {
  it('has exactly the three labels and hints of B12.2, in that order', () => {
    expect(CODEX_MODE_OPTIONS).toEqual([
      { value: 'workspace', label: 'Edit in folder', hint: 'Edits files in the project, asks for anything else. Commands have no network.' },
      { value: 'readOnly', label: 'Ask before every change', hint: 'Read only: asks before any change. Commands have no network.' },
      { value: 'plan', label: 'Plan', hint: 'Plans without changing anything; Codex may ask you questions.' }
    ])
  })

  it('covers every CodexMode of the contract and nothing else', () => {
    expect(CODEX_MODE_OPTIONS.map((o) => o.value)).toEqual([...CODEX_MODES])
  })

  it('names a mode, and the menu entries are never disabled', () => {
    expect(codexModeLabel('readOnly')).toBe('Ask before every change')
    expect(codexModeMenu().every((o) => o.disabled === false)).toBe(true)
    expect(codexModeMenu().map((o) => o.value)).toEqual(['workspace', 'readOnly', 'plan'])
  })
})
