import { describe, expect, it } from 'vitest'
import { RpcError } from '../src/main/codex/rpc'
import { codexModelList } from '../src/main/sessions/codex/models'
import type { ModelListResponse } from '../src/main/sessions/codex/translate'
import { codexHarness } from './fakes/codexHarness'

// Slice 68b, B7.1 and B7.2 (P8): the model list of a Codex account, with efforts, cached per account, from one short `model/list` start.
const row = (id: string, extra: Partial<ModelListResponse['data'][number]> = {}): ModelListResponse['data'][number] => ({
  id,
  model: id,
  displayName: `Name ${id}`,
  description: `About ${id}`,
  hidden: false,
  isDefault: false,
  defaultReasoningEffort: 'medium',
  supportedReasoningEfforts: [
    { reasoningEffort: 'low', description: 'Fast' },
    { reasoningEffort: 'high', description: 'Deep' }
  ],
  ...extra
})

describe('codexModelList', () => {
  it('puts the isDefault model first, drops the hidden ones and maps the efforts and the default effort', () => {
    const list = codexModelList({ data: [row('b'), row('secret', { hidden: true, isDefault: true }), row('a', { isDefault: true, defaultReasoningEffort: 'low' })], nextCursor: null })
    expect(list.source).toBe('sdk')
    expect(list.note).toBe('')
    expect(list.models.map((m) => m.value)).toEqual(['a', 'b'])
    expect(list.models[0]).toEqual({
      value: 'a',
      displayName: 'Name a',
      description: 'About a',
      efforts: [
        { value: 'low', description: 'Fast' },
        { value: 'high', description: 'Deep' }
      ],
      defaultEffort: 'low'
    })
  })

  it('keeps the order of the others and works without any default', () => {
    expect(codexModelList({ data: [row('x'), row('y')], nextCursor: null }).models.map((m) => m.value)).toEqual(['x', 'y'])
  })
})

describe('the manager asks Codex for the models of a Codex account', () => {
  it('two chatModels calls open one connection, and the answer carries the efforts of the fake', async () => {
    const h = codexHarness()
    const first = await h.manager.chatModels('x1')
    const second = await h.manager.chatModels('x1')
    expect(h.fakes).toHaveLength(1)
    expect(h.fakes[0]!.stopped).toBe(true)
    expect(second).toEqual(first)
    expect(first.source).toBe('sdk')
    expect(first.models.map((m) => m.value)).toEqual(['fake-codex-model', 'fake-codex-small'])
    expect(first.models[0]!.efforts?.map((e) => e.value)).toEqual(['low', 'medium', 'high'])
    expect(first.models[0]!.defaultEffort).toBe('medium')
    const asked = h.fakes[0]!.fake.received.filter((m) => m.kind === 'request' && m.method === 'model/list')
    expect(asked).toHaveLength(1)
  })

  it('answers two calls that arrive together with one connection', async () => {
    const h = codexHarness()
    await Promise.all([h.manager.chatModels('x1'), h.manager.chatModels('x1')])
    expect(h.fakes).toHaveLength(1)
  })

  it('a failing model/list gives the fallback note and is not cached: the next call asks again', async () => {
    const h = codexHarness({
      setup: (fake, _threads, index) => {
        if (index === 0) {
          fake.on('model/list', () => {
            throw new RpcError(-32603, 'not today')
          })
        }
      }
    })
    const failed = await h.manager.chatModels('x1')
    expect(failed).toEqual({ models: [], source: 'fallback', note: 'Codex default (the model list could not be read)' })
    expect(h.fakes[0]!.stopped).toBe(true)
    const again = await h.manager.chatModels('x1')
    expect(h.fakes).toHaveLength(2)
    expect(again.source).toBe('sdk')
  })

  it('a start error gives the same fallback', async () => {
    const h = codexHarness({ connectError: new Error('spawn ENOENT') })
    expect(await h.manager.chatModels('x1')).toMatchObject({ models: [], source: 'fallback', note: 'Codex default (the model list could not be read)' })
  })

  it('modelsFor a profile on the Codex account and supportedModels of a Codex session use the same list; a Claude account keeps the Claude fallback', async () => {
    const h = codexHarness()
    const forProfile = await h.manager.modelsFor('px')
    expect(forProfile.models.map((m) => m.value)).toEqual(['fake-codex-model', 'fake-codex-small'])
    const session = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project' })
    expect((await h.manager.supportedModels(session.id)).models[0]!.value).toBe('fake-codex-model')
    expect(h.fakes).toHaveLength(1) // a session picker never starts a process of its own
    const claude = await h.manager.modelsFor('pc')
    expect(claude.models.map((m) => m.value)).toContain('claude-opus-5-5')
  })
})
