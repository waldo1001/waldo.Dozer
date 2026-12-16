import { describe, expect, it } from 'vitest'
import { BLANK_CODEX_DEFAULTS, BLANK_COPILOT_DEFAULTS, PROVIDER_CHOICES, COPILOT_TYPE_HINT, accountCards, accountOptionText, accountSubtitle, folderCard, hiddenProfileFields, profileSaveBody, providerMoveNote, resetForProviderChange, sessionOption } from '../src/renderer/src/accounts/provider'
import { blankProfileValues } from '../src/renderer/src/profiles/validation'
import { makeAccount, makeProfile } from './authFakes'

// Slice 70b: the rules of the window for a Copilot account, as pure functions (renderer tests are tests of pure functions).
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', provider: 'copilot', configDir: '/tmp/claunes-test/k1/copilot' })

describe('the Add account choices and the cards (B9, B11)', () => {
  it('the Type choices are Claude, Codex (ChatGPT), GitHub Copilot, Local model, with the hint of B9.2', () => {
    expect(PROVIDER_CHOICES).toEqual([
      { value: 'claude', text: 'Claude' },
      { value: 'codex', text: 'Codex (ChatGPT)' },
      { value: 'copilot', text: 'GitHub Copilot' },
      { value: 'local', text: 'Local model' }
    ])
    expect(COPILOT_TYPE_HINT).toBe('A GitHub login for Copilot. It gets its own folder; your own Copilot CLI and gh login are not touched.')
  })

  it('a Copilot account has the cards Login, Usage, Folder, Profiles, Delete and the texts of B11', () => {
    expect(accountCards(copilot)).toEqual(['login', 'usage', 'nesting', 'folder', 'profiles', 'delete'])
    expect(accountSubtitle(copilot)).toBe('Account · one GitHub login for Copilot, shared by the profiles that use it')
    expect(folderCard(copilot)).toEqual({ label: 'Copilot folder', note: 'Holds the login and the history Copilot writes. Claunes writes nothing into it.' })
  })
})

describe('the profile form on a Copilot account (slice 74c, B12.6)', () => {
  it('hides only telemetry and Claude in Chrome; model, effort and mode show Copilot\'s own choices', () => {
    expect(hiddenProfileFields('copilot')).toEqual(['telemetryEnabled', 'chromeEnabled', 'browserMode'])
  })

  it('names Copilot in the move note', () => {
    expect(providerMoveNote('claude', 'copilot', true)).toBe('Default model and mode were reset: this account uses Copilot.')
    expect(providerMoveNote('copilot', 'copilot', true)).toBeNull()
  })

  it('any change of provider to or from Copilot resets the model, the modes, the effort and the Copilot mode', () => {
    const values = { ...blankProfileValues('a1'), defaultModel: 'gpt-5', defaultPermissionMode: 'plan' as const }
    const reset = resetForProviderChange('codex', 'copilot', values, { defaultEffort: 'high', defaultCodexMode: 'readOnly' }, { defaultEffort: 'high', defaultCopilotMode: 'autopilot' })
    expect(reset.values.defaultModel).toBe('')
    expect(reset.values.defaultPermissionMode).toBe('default')
    expect(reset.codex).toEqual(BLANK_CODEX_DEFAULTS)
    expect(reset.copilot).toEqual(BLANK_COPILOT_DEFAULTS)
    expect(BLANK_COPILOT_DEFAULTS).toEqual({ defaultEffort: null, defaultCopilotMode: 'ask' })
    expect(resetForProviderChange('copilot', 'claude', values, BLANK_CODEX_DEFAULTS).values.defaultModel).toBe('')
  })

  it('the same provider keeps the Copilot defaults', () => {
    const copilot = { defaultEffort: 'high', defaultCopilotMode: 'autopilot' as const }
    expect(resetForProviderChange('copilot', 'copilot', blankProfileValues('k1'), BLANK_CODEX_DEFAULTS, copilot).copilot).toEqual(copilot)
  })

  it('a Copilot profile saves its model, effort and Copilot mode; the Claude mode stays default and no Codex key goes along', () => {
    const values = { ...blankProfileValues('k1'), name: 'P', defaultModel: 'fake-copilot-small', defaultPermissionMode: 'plan' as const }
    const body = profileSaveBody(values, undefined, 'copilot', { defaultEffort: 'high', defaultCopilotMode: 'acceptEdits' })
    expect(body).toMatchObject({ defaultModel: 'fake-copilot-small', defaultPermissionMode: 'default', defaultEffort: 'high', defaultCopilotMode: 'acceptEdits' })
    expect('defaultCodexMode' in body).toBe(false)
    expect(profileSaveBody({ ...values, defaultModel: ' ' }, undefined, 'copilot', BLANK_COPILOT_DEFAULTS)).toMatchObject({ defaultModel: null, defaultEffort: null, defaultCopilotMode: 'ask' })
  })

  it('a Claude or Codex profile sends no Copilot key', () => {
    const values = { ...blankProfileValues('a1'), name: 'P' }
    expect('defaultCopilotMode' in profileSaveBody(values)).toBe(false)
    expect('defaultCopilotMode' in profileSaveBody(values, BLANK_CODEX_DEFAULTS, 'codex')).toBe(false)
  })
})

describe('the options of the dialogs (slice 74c, B12.1)', () => {
  it('a profile on a Copilot account is listed and can be chosen', () => {
    expect(sessionOption(makeProfile({ name: 'P' }), copilot, undefined)).toEqual({ text: 'P \u00b7 Test-Copilot \u00b7 Copilot', disabled: false })
  })

  it('an account in a dropdown reads "<label> \u00b7 Copilot"', () => {
    expect(accountOptionText(copilot)).toBe('Test-Copilot \u00b7 Copilot')
  })
})
