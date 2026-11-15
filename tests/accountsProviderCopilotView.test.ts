import { describe, expect, it } from 'vitest'
import { PROVIDER_CHOICES, COPILOT_TYPE_HINT, accountCards, accountOptionText, accountSubtitle, folderCard, hiddenProfileFields, profileSaveBody, providerMoveNote, resetForProviderChange, sessionOption } from '../src/renderer/src/accounts/provider'
import { blankProfileValues } from '../src/renderer/src/profiles/validation'
import { makeAccount, makeProfile } from './authFakes'

// Slice 70b: the rules of the window for a Copilot account, as pure functions (renderer tests are tests of pure functions).
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', provider: 'copilot', configDir: '/tmp/claunes-test/k1/copilot' })

describe('the Add account choices and the cards (B9, B11)', () => {
  it('the Type choices are Claude, Codex (ChatGPT), GitHub Copilot, with the hint of B9.2', () => {
    expect(PROVIDER_CHOICES).toEqual([
      { value: 'claude', text: 'Claude' },
      { value: 'codex', text: 'Codex (ChatGPT)' },
      { value: 'copilot', text: 'GitHub Copilot' }
    ])
    expect(COPILOT_TYPE_HINT).toBe('A GitHub login for Copilot. It gets its own folder; your own Copilot CLI and gh login are not touched.')
  })

  it('a Copilot account has the cards Login, Folder, Profiles, Delete and the texts of B11', () => {
    expect(accountCards(copilot)).toEqual(['login', 'folder', 'profiles', 'delete'])
    expect(accountSubtitle(copilot)).toBe('Account · one GitHub login for Copilot, shared by the profiles that use it')
    expect(folderCard(copilot)).toEqual({ label: 'Copilot folder', note: 'Holds the login and the history Copilot writes. Claunes writes nothing into it.' })
  })
})

describe('the profile form on a Copilot account (B13)', () => {
  it('hides the four fields of B13.1', () => {
    expect(hiddenProfileFields('copilot')).toEqual(['telemetryEnabled', 'chromeEnabled', 'defaultModel', 'defaultPermissionMode'])
  })

  it('names Copilot in the move note', () => {
    expect(providerMoveNote('claude', 'copilot', true)).toBe('Default model and mode were reset: this account uses Copilot.')
    expect(providerMoveNote('copilot', 'copilot', true)).toBeNull()
  })

  it('any change of provider to or from Copilot resets the model, the mode and the Codex defaults', () => {
    const values = { ...blankProfileValues('a1'), defaultModel: 'gpt-5', defaultPermissionMode: 'plan' as const }
    const reset = resetForProviderChange('codex', 'copilot', values, { defaultEffort: 'high', defaultCodexMode: 'readOnly' })
    expect(reset.values.defaultModel).toBe('')
    expect(reset.values.defaultPermissionMode).toBe('default')
    expect(reset.codex).toEqual({ defaultEffort: null, defaultCodexMode: 'workspace' })
    expect(resetForProviderChange('copilot', 'claude', values, { defaultEffort: null, defaultCodexMode: 'workspace' }).values.defaultModel).toBe('')
  })

  it('a Copilot profile saves with no model, mode default and no Codex keys', () => {
    const values = { ...blankProfileValues('k1'), name: 'P', defaultModel: 'opus', defaultPermissionMode: 'plan' as const }
    const body = profileSaveBody(values, undefined, 'copilot')
    expect(body.defaultModel).toBeNull()
    expect(body.defaultPermissionMode).toBe('default')
    expect('defaultEffort' in body).toBe(false)
    expect('defaultCodexMode' in body).toBe(false)
  })
})

describe('the options of the dialogs (B12)', () => {
  it('a profile on a Copilot account is listed, disabled', () => {
    expect(sessionOption(makeProfile({ name: 'P' }), copilot, undefined)).toEqual({ text: 'P · Test-Copilot · Copilot', disabled: true })
  })

  it('an account in a dropdown reads "<label> · Copilot"', () => {
    expect(accountOptionText(copilot)).toBe('Test-Copilot · Copilot')
  })
})
