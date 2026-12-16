import { describe, expect, it } from 'vitest'
import type { LocalEndpoint } from '../src/shared/contracts'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 186b, B7.2: a local account's model list is its one model, never refreshed from the SDK. Fake SDK only.
const LOCAL: LocalEndpoint = { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'ollama', contextWindow: 65536 }
const ONE = { models: [{ value: LOCAL.model, displayName: LOCAL.model, description: 'Local model' }], source: 'sdk', note: null }

function setup() {
  const accounts = [makeAccount({ id: 'l1', label: 'Test-Local', provider: 'local', local: LOCAL }), makeAccount({ id: 'a1', label: 'Test-Claude' })]
  const profiles = [makeProfile({ id: 'pl', accountId: 'l1' }), makeProfile({ id: 'pc', accountId: 'a1' })]
  return createHarness(profiles, accounts)
}

describe('the models of a local account', () => {
  it('chatModels is exactly the one model', async () => {
    const h = setup()
    expect(await h.manager.chatModels('l1')).toEqual(ONE)
  })

  it('modelsFor a profile on the account is exactly the one model', async () => {
    const h = setup()
    expect(await h.manager.modelsFor('pl')).toEqual(ONE)
  })

  it('a session of the account offers the one model and the SDK list is never cached for it', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pl', projectPath: '/tmp/project', firstMessage: 'go' })
    h.runs[0]!.models = [{ value: 'claude-opus-5-5', displayName: 'Claude Opus 5.5', description: 'x' }]
    expect(await h.manager.supportedModels(s.id)).toEqual(ONE)
    await flush()
    expect(await h.manager.chatModels('l1')).toEqual(ONE)
    // Neither the launch nor the picker asked the SDK for the list of this account.
    expect(h.runs[0]!.modelQueries).toBe(0)
  })

  it('a Claude account still caches the SDK list (unchanged)', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'go' })
    h.runs[0]!.models = [{ value: 'claude-opus-5-5', displayName: 'Claude Opus 5.5', description: 'x' }]
    const list = await h.manager.supportedModels(s.id)
    expect(list.source).toBe('sdk')
    expect(list.models.map((m) => m.value)).toEqual(['claude-opus-5-5'])
    expect((await h.manager.chatModels('a1')).models.map((m) => m.value)).toEqual(['claude-opus-5-5'])
  })
})
