import { describe, expect, it } from 'vitest'
import {
  BLANK_CODEX_DEFAULTS,
  BLANK_COPILOT_DEFAULTS,
  CLAUNES_TOOLS_HINT,
  hiddenProfileFields,
  profileSaveBody,
  providerMoveNote,
  resetForProviderChange,
  showsClaunesTools
} from '../src/renderer/src/accounts/provider'
import { blankProfileValues } from '../src/renderer/src/profiles/validation'

// Slice 186c (B11): the profile form on a local model account, as pure functions.
describe('a new profile on a local account (B11.2, P3, P8, P9)', () => {
  it('starts with no shared items, no MCP servers, the browser off and Claunes tools off', () => {
    const values = blankProfileValues('l1', 'local')
    expect(values).toMatchObject({ accountId: 'l1', sharedItems: [], mcpServerNames: [], browserMode: 'no', claunesTools: false })
  })

  it('a form for any other provider keeps today defaults and Claunes tools on', () => {
    expect(blankProfileValues('a1')).toMatchObject({ browserMode: 'standard', claunesTools: true })
    expect(blankProfileValues('a1').sharedItems).toHaveLength(6)
  })

  it('selecting a local account in a new profile clears shared items and servers, sets browser no and Claunes tools off', () => {
    const values = { ...blankProfileValues('a1'), name: 'P', mcpServerNames: ['srv'], defaultModel: 'opus' }
    const next = resetForProviderChange('claude', 'local', values, BLANK_CODEX_DEFAULTS, BLANK_COPILOT_DEFAULTS, true).values
    expect(next).toMatchObject({ name: 'P', sharedItems: [], mcpServerNames: [], browserMode: 'no', claunesTools: false, defaultModel: '' })
  })

  it('selecting another local account keeps what the user changed, and leaving local in a new profile starts the ordinary defaults again', () => {
    const lean = { ...blankProfileValues('l1', 'local'), sharedItems: ['skills' as const] }
    expect(resetForProviderChange('local', 'local', lean, BLANK_CODEX_DEFAULTS, BLANK_COPILOT_DEFAULTS, true).values.sharedItems).toEqual(['skills'])
    const back = resetForProviderChange('local', 'claude', blankProfileValues('l1', 'local'), BLANK_CODEX_DEFAULTS, BLANK_COPILOT_DEFAULTS, true).values
    expect(back).toMatchObject({ browserMode: 'standard', claunesTools: true })
    expect(back.sharedItems).toHaveLength(6)
  })

  it('moving a saved profile to a local account resets the model and keeps shared items, servers and browser', () => {
    const values = { ...blankProfileValues('a1'), mcpServerNames: ['srv'], defaultModel: 'opus', browserMode: 'dark' as const }
    const next = resetForProviderChange('claude', 'local', values, BLANK_CODEX_DEFAULTS, BLANK_COPILOT_DEFAULTS, false).values
    expect(next).toMatchObject({ defaultModel: '', mcpServerNames: ['srv'], browserMode: 'dark' })
    expect(next.sharedItems).toHaveLength(6)
  })
})

describe('the fields of the form (B11.1, B11.2, B11.3)', () => {
  it('hides telemetry, Claude in Chrome and the default model for a local account, and nothing for Claude', () => {
    expect(hiddenProfileFields('local')).toEqual(['telemetryEnabled', 'chromeEnabled', 'defaultModel'])
    expect(hiddenProfileFields('claude')).toEqual([])
  })

  it('offers Claunes tools to Claude and local accounts only, with the hint', () => {
    expect(showsClaunesTools('claude')).toBe(true)
    expect(showsClaunesTools('local')).toBe(true)
    expect(showsClaunesTools('codex')).toBe(false)
    expect(showsClaunesTools('copilot')).toBe(false)
    expect(CLAUNES_TOOLS_HINT).toBe('Nested sessions, messages between sessions and the Claunes guide. Each adds tool descriptions to every turn.')
  })

  it('notes the model reset of a move to a local account while editing', () => {
    expect(providerMoveNote('claude', 'local', true)).toBe('Default model was reset: this account runs one local model.')
    expect(providerMoveNote('local', 'local', true)).toBeNull()
    expect(providerMoveNote('claude', 'local', false)).toBeNull()
  })

  it('the save body carries Claunes tools off and no default model for a local account', () => {
    const body = profileSaveBody({ ...blankProfileValues('l1', 'local'), name: 'Test-Local', icon: 'L', defaultModel: 'stale' }, undefined, 'local')
    expect(body).toMatchObject({ claunesTools: false, defaultModel: null, sharedItems: [], browserMode: 'no' })
    expect(profileSaveBody({ ...blankProfileValues('a1'), name: 'P', icon: 'P' }).claunesTools).toBe(true)
  })
})
