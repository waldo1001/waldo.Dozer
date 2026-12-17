import { describe, expect, it } from 'vitest'
import { PROVIDER_CHOICES, accountCards, accountOptionText, accountSubtitle, folderCard, hiddenProfileFields, providerMoveNote, sessionOption } from '../src/renderer/src/accounts/provider'
import type { AccountStatus } from '../src/shared/contracts'
import { makeAccount, makeProfile } from './authFakes'

// Slice 66b: the rules of the window for a Codex account, as pure functions (renderer tests are tests of pure functions).
const codex = makeAccount({ id: 'c1', label: 'Test-Codex', provider: 'codex', configDir: '/tmp/claunes-test/c1/codex' })
const claude = makeAccount({ id: 'a1', label: 'Test-Claude' })
const status = (over: Partial<AccountStatus> = {}): AccountStatus => ({ state: 'logged_in', email: 'a@example.com', organization: null, subscriptionType: 'max', checkedAt: '2026-11-13T10:00:00.000Z', accountChanged: false, warnings: [], ...over })

describe('the cards of an account screen (B11)', () => {
  it('a Claude account keeps its six cards in today order, a Codex account has five (the Usage card since slice 76b)', () => {
    expect(accountCards(claude)).toEqual(['login', 'usage', 'nesting', 'always', 'folder', 'extensions', 'profiles', 'delete'])
    expect(accountCards(codex)).toEqual(['login', 'usage', 'nesting', 'folder', 'profiles', 'delete'])
  })

  it('the subtitle and the Folder card say Codex for a Codex account and keep today texts for Claude', () => {
    expect(accountSubtitle(codex)).toBe('Account · one ChatGPT login for Codex, shared by the profiles that use it')
    expect(accountSubtitle(claude)).toBe('Account · one Claude login, shared by the profiles that use it')
    expect(folderCard(codex)).toEqual({ label: 'Codex folder', note: 'Holds the login, the history and the pictures Codex writes. Claunes writes nothing into it.' })
    expect(folderCard(claude)).toEqual({
      label: 'Config folder',
      note: "Holds the login, the transcripts and the plugins you install here (written by claude). MCP servers you add are kept beside it, in a file only you can read. Skills and settings come from ~/.claude per profile."
    })
  })
})

describe('the profile form on a Codex account (B13)', () => {
  it('hides only telemetry and Claude in Chrome on Codex (slice 68c, B12.6) and nothing on Claude', () => {
    expect(hiddenProfileFields('codex')).toEqual(['telemetryEnabled', 'chromeEnabled', 'browserMode'])
    expect(hiddenProfileFields('claude')).toEqual([])
  })

  it('notes a move between providers only while editing and only when the provider differs', () => {
    expect(providerMoveNote('claude', 'codex', true)).toBe('Default model and mode were reset: this account uses Codex.')
    expect(providerMoveNote('codex', 'claude', true)).toBe('Default model and mode were reset: this account uses Claude.')
    expect(providerMoveNote('claude', 'claude', true)).toBeNull()
    expect(providerMoveNote('codex', 'codex', true)).toBeNull()
    expect(providerMoveNote('claude', 'codex', false)).toBeNull()
  })
})

describe('the options of the dialogs (B12, B9)', () => {
  it('a profile on a Codex account is listed and enabled (slice 68c, B12.1); so is a Claude profile', () => {
    expect(sessionOption(makeProfile({ name: 'P' }), codex, undefined)).toEqual({ text: 'P · Test-Codex · Codex', disabled: false })
    expect(sessionOption(makeProfile({ name: 'P' }), claude, status())).toEqual({ text: 'P · Test-Claude · Max', disabled: false })
    expect(sessionOption(makeProfile({ name: 'P' }), makeAccount({ label: 'Test-Claude', lastAuthState: 'logged_in' }), status({ state: 'logged_in', subscriptionType: 'max' }))).toEqual({ text: 'P · Test-Claude · Max', disabled: false })
  })

  it('a Claude account that needs login keeps the suffix and stays enabled; a Codex row shows the plan', () => {
    const needs = makeAccount({ label: 'Test-Claude', lastAuthState: 'needs_login' })
    expect(sessionOption(makeProfile({ name: 'P' }), needs, undefined)).toEqual({ text: 'P · Test-Claude (needs login)', disabled: false })
    expect(sessionOption(makeProfile({ name: 'P' }), codex, status({ subscriptionType: 'go' }))).toEqual({ text: 'P · Test-Codex · Codex · Go', disabled: false })
  })

  it('a profile with no live account stays as before', () => {
    expect(sessionOption(makeProfile({ name: 'P' }), undefined, undefined)).toEqual({ text: 'P · no account', disabled: false })
  })

  it('the Type choices are Claude, Codex (ChatGPT), GitHub Copilot, Local model, and the option text adds Codex only for Codex', () => {
    expect(PROVIDER_CHOICES).toEqual([
      { value: 'claude', text: 'Claude' },
      { value: 'codex', text: 'Codex (ChatGPT)' },
      { value: 'copilot', text: 'GitHub Copilot' },
      { value: 'local', text: 'Local model' }
    ])
    expect(accountOptionText(codex)).toBe('Test-Codex · Codex')
    expect(accountOptionText(claude)).toBe('Test-Claude')
  })
})
