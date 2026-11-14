import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ProfileStore } from '../src/main/profiles/store'
import { BLANK_CODEX_DEFAULTS, formModelsRequest, profileSaveBody, resetForProviderChange } from '../src/renderer/src/accounts/provider'
import { blankProfileValues } from '../src/renderer/src/profiles/validation'

// Slice 66b, B13: the form sends its values as today; main (B2) resets the mode of a Codex profile (slice 68b: the model is kept, 68c sends a Codex one).
let home: string
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-profile-form-')))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

describe('the body ProfileForm sends for a profile on a Codex account', () => {
  it('is stored with the model it names (slice 68b, B13), Claude mode default, and chromeEnabled as it was', () => {
    const store = new ProfileStore(join(home, 'profiles.json'), { env: { CLAUNES_HOME: home }, sourceDir: join(home, 'fake-dot-claude') })
    const codex = store.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const values = { ...blankProfileValues(codex.id), name: 'Test-Codex-Profile', icon: 'C', chromeEnabled: true, defaultModel: 'opus', defaultPermissionMode: 'plan' as const }
    const body = profileSaveBody(values)
    expect(body).toMatchObject({ name: 'Test-Codex-Profile', accountId: codex.id, chromeEnabled: true, defaultModel: 'opus', defaultPermissionMode: 'plan' })
    const saved = store.create(body)
    expect(saved.defaultModel).toBe('opus')
    expect(saved.defaultPermissionMode).toBe('default')
    expect(saved.chromeEnabled).toBe(true)
  })
})

// Slice 68c, B12.6 and the reviewer's brief: a Claude model name never reaches a Codex profile and the other way round.
describe('the form when the selected account changes provider (slice 68c)', () => {
  const claudeValues = { ...blankProfileValues('a1'), name: 'P', icon: 'P', defaultModel: 'opus', defaultPermissionMode: 'plan' as const }
  const codexDefaults = { defaultEffort: 'high', defaultCodexMode: 'plan' as const }

  it('Claude to Codex: the model, the Claude mode, the effort and the Codex mode start again', () => {
    const next = resetForProviderChange('claude', 'codex', claudeValues, codexDefaults)
    expect(next.values.defaultModel).toBe('')
    expect(next.values.defaultPermissionMode).toBe('default')
    expect(next.codex).toEqual(BLANK_CODEX_DEFAULTS)
    expect(BLANK_CODEX_DEFAULTS).toEqual({ defaultEffort: null, defaultCodexMode: 'workspace' })
    expect(next.values.name).toBe('P')
  })

  it('Codex to Claude: a Codex model name is dropped too', () => {
    const next = resetForProviderChange('codex', 'claude', { ...claudeValues, defaultModel: 'gpt-x', defaultPermissionMode: 'default' }, codexDefaults)
    expect(next.values.defaultModel).toBe('')
    expect(next.codex).toEqual(BLANK_CODEX_DEFAULTS)
  })

  it('the same provider (another account of it) keeps everything', () => {
    const next = resetForProviderChange('codex', 'codex', { ...claudeValues, defaultModel: 'gpt-x' }, codexDefaults)
    expect(next.values.defaultModel).toBe('gpt-x')
    expect(next.codex).toEqual(codexDefaults)
  })

  it('a Codex profile is saved with model, effort and Codex mode; a Claude profile sends neither of the last two', () => {
    const codexBody = profileSaveBody({ ...claudeValues, defaultModel: 'gpt-x', defaultPermissionMode: 'default' }, codexDefaults)
    expect(codexBody).toMatchObject({ defaultModel: 'gpt-x', defaultEffort: 'high', defaultCodexMode: 'plan' })
    const claudeBody = profileSaveBody(claudeValues)
    expect('defaultEffort' in claudeBody).toBe(false)
    expect('defaultCodexMode' in claudeBody).toBe(false)
  })

  it('the store keeps what the form sent for a Codex account', () => {
    const store = new ProfileStore(join(home, 'profiles.json'), { env: { CLAUNES_HOME: home }, sourceDir: join(home, 'fake-dot-claude') })
    const codex = store.createAccount({ label: 'Test-Codex', provider: 'codex' })
    const body = profileSaveBody({ ...blankProfileValues(codex.id), name: 'Test-Codex-Profile', icon: 'C', defaultModel: 'gpt-x' }, codexDefaults)
    const saved = store.create(body)
    expect(saved).toMatchObject({ defaultModel: 'gpt-x', defaultEffort: 'high', defaultCodexMode: 'plan' })
  })
})

// Slice 68c FIX 1: the model list of the form is that of the account selected in it, never that of the saved profile's account.
describe('which model list the profile form asks for', () => {
  it('Codex to Claude on a saved profile asks the Claude account, not the profile (whose saved account is still Codex)', () => {
    expect(formModelsRequest('claude-acct', 'saved-profile')).toEqual({ profileId: null, chatAccountId: 'claude-acct' })
  })
  it('Claude to Codex asks the Codex account', () => {
    expect(formModelsRequest('codex-acct', 'saved-profile')).toEqual({ profileId: null, chatAccountId: 'codex-acct' })
  })
  it('Claude to another Claude account asks the new account', () => {
    expect(formModelsRequest('claude-2', 'saved-profile')).toEqual({ profileId: null, chatAccountId: 'claude-2' })
  })
  it('a new profile with an account asks that account; no account selected asks by profile', () => {
    expect(formModelsRequest('claude-acct', null)).toEqual({ profileId: null, chatAccountId: 'claude-acct' })
    expect(formModelsRequest(null, 'saved-profile')).toEqual({ profileId: 'saved-profile', chatAccountId: null })
    expect(formModelsRequest('', null)).toEqual({ profileId: null, chatAccountId: null })
  })
})
