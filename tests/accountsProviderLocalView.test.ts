import { describe, expect, it } from 'vitest'
import { PROVIDER_CHOICES, LOCAL_TYPE_HINT, accountCards, accountOptionText, accountSubtitle, folderCard, localBadge, sessionOption } from '../src/renderer/src/accounts/provider'
import { profileRowLabel } from '../src/renderer/src/accounts/labels'
import { inlineProviderTag } from '../src/renderer/src/remote/inlineModel'
import type { AccountStatus } from '../src/shared/contracts'
import { makeAccount, makeProfile } from './authFakes'

// Slice 186c (B9.1, B10): what the window does differently for a local model account, as pure functions.
const local = makeAccount({ id: 'l1', label: 'test-tools:1b @ 127.0.0.1', provider: 'local', local: { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'ollama', contextWindow: 65536 } })
const status = (over: Partial<AccountStatus> = {}): AccountStatus => ({ state: 'logged_in', email: null, organization: null, subscriptionType: null, checkedAt: '2026-12-17T10:00:00.000Z', accountChanged: false, warnings: [], ...over })

describe('the type and the cards', () => {
  it('PROVIDER_CHOICES ends with Local model, with the hint of B9.1', () => {
    expect(PROVIDER_CHOICES.at(-1)).toEqual({ value: 'local', text: 'Local model' })
    expect(PROVIDER_CHOICES).toHaveLength(4)
    expect(LOCAL_TYPE_HINT).toBe('Claude Code on your own server, such as Ollama on a Mac on your network. No login; nothing goes to Anthropic.')
  })

  it('a local account has the cards endpoint, nesting, always, folder, extensions, profiles, delete (no login, no usage)', () => {
    expect(accountCards({ provider: 'local' })).toEqual(['endpoint', 'nesting', 'always', 'folder', 'extensions', 'profiles', 'delete'])
  })

  it('the subtitle and the Folder card have the texts of B10.3', () => {
    expect(accountSubtitle(local)).toBe('Account · one model on your own server, shared by the profiles that use it')
    expect(folderCard(local)).toEqual({
      label: 'Config folder',
      note: 'Holds the transcripts claude writes. There is no login. MCP servers you add are kept beside it, in a file only you can read.'
    })
  })
})

describe('the tag and the rows (B10.6, B10.7)', () => {
  it('accountOptionText and the profile row say Local', () => {
    expect(accountOptionText(local)).toBe('test-tools:1b @ 127.0.0.1 · Local')
    expect(profileRowLabel(makeProfile({ name: 'Test-Local' }), local, status())).toBe('Test-Local · test-tools:1b @ 127.0.0.1 · Local')
  })

  it('a profile on a local account never gets (needs login), even for a stale needs_login', () => {
    const stale = makeAccount({ ...local, lastAuthState: 'needs_login' })
    expect(sessionOption(makeProfile({ name: 'P' }), stale, status({ state: 'needs_login' }))).toEqual({ text: 'P · test-tools:1b @ 127.0.0.1 · Local', disabled: false })
  })

  it('a session of another Mac that reports provider local shows the tag Local; others show none', () => {
    expect(inlineProviderTag({ provider: 'local' })).toBe('Local')
    expect(inlineProviderTag({ provider: 'claude' })).toBeNull()
    expect(inlineProviderTag({})).toBeNull()
  })
})

describe('the badge (B10.4)', () => {
  it('a failed local check is the pill unreachable or model missing from the live status, else the stored check, else unreachable', () => {
    expect(localBadge(local, status({ state: 'error', local: 'model_missing' }))).toBe('model missing')
    expect(localBadge(local, status({ state: 'error', local: 'unreachable' }))).toBe('unreachable')
    expect(localBadge(makeAccount({ ...local, lastLocalCheck: 'model_missing' }), null)).toBe('model missing')
    expect(localBadge(local, null)).toBe('unreachable')
  })

  it('there is no local badge for an account that is not local', () => {
    expect(localBadge(makeAccount(), status({ state: 'error' }))).toBeNull()
  })
})
