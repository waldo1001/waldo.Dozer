import { describe, expect, it, vi } from 'vitest'
import { COPILOT_MODELS_FALLBACK_NOTE, costWordOf, createCopilotModels } from '../src/main/sessions/copilot/models'
import type { Account } from '../src/shared/contracts'
import { createFakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 74b, B10 (P3): the model list of a Copilot account with a cost word per model. Fakes only; no runtime, no login, no network.
const priced = (outputPrice: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'm', name: 'M', billing: { tokenPrices: { outputPrice } }, ...extra })

describe('costWordOf (B10.2, P3)', () => {
  it('auto varies', () => {
    expect(costWordOf({ id: 'auto', name: 'Auto' })).toBe('varies')
  })

  it("Copilot's own category wins over the price, and very_high is `very high`", () => {
    expect(costWordOf(priced(50, { modelPickerPriceCategory: 'very_high' }))).toBe('very high')
    expect(costWordOf(priced(4000, { model_picker_price_category: 'low' }))).toBe('low')
    expect(costWordOf(priced(1, { modelPickerPriceCategory: 'medium' }))).toBe('medium')
    expect(costWordOf(priced(1, { modelPickerPriceCategory: 'high' }))).toBe('high')
  })

  it('without a category the output price decides: up to 500 low, up to 1500 medium, up to 3000 high, above very high', () => {
    expect(costWordOf(priced(50))).toBe('low')
    expect(costWordOf(priced(500))).toBe('low')
    expect(costWordOf(priced(501))).toBe('medium')
    expect(costWordOf(priced(1500))).toBe('medium')
    expect(costWordOf(priced(3000))).toBe('high')
    expect(costWordOf(priced(3001))).toBe('very high')
  })

  it('no price and no category gives no word; an unknown category falls back to the price', () => {
    expect(costWordOf({ id: 'x', name: 'X' })).toBeUndefined()
    expect(costWordOf({ id: 'x', name: 'X', billing: {} })).toBeUndefined()
    expect(costWordOf(priced(50, { modelPickerPriceCategory: 'bogus' }))).toBe('low')
    expect(costWordOf('nonsense')).toBeUndefined()
    expect(costWordOf(null)).toBeUndefined()
  })

  it('reads the price as the runtime spells it on the wire (token_prices, default, output_price)', () => {
    expect(costWordOf({ id: 'x', billing: { token_prices: { default: { output_price: 1400 } } } })).toBe('medium')
    expect(costWordOf({ id: 'x', billing: { tokenPrices: { default: { outputPrice: 4000 } } } })).toBe('very high')
  })

  it("the six models of probe S-8 give Copilot's own category", () => {
    const probe: Array<[string, number, string, string]> = [
      ['claude-haiku-4.5', 500, 'low', 'low'],
      ['mai-code-1.1-flash', 120, 'low', 'low'],
      ['gemini-4-hydrogen', 750, 'medium', 'medium'],
      ['gpt-5.3-codex', 1400, 'medium', 'medium'],
      ['kimi-k3', 1500, 'medium', 'medium'],
      ['claude-fable-5.2', 4000, 'very_high', 'very high']
    ]
    for (const [id, output, category, word] of probe) {
      expect(costWordOf({ id, name: id, billing: { tokenPrices: { outputPrice: output } }, modelPickerPriceCategory: category })).toBe(word)
      expect(costWordOf({ id, name: id, billing: { tokenPrices: { outputPrice: output } } })).toBe(word) // the fixed bands agree with every one
    }
  })
})

const account: Account = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })

function modelsWith(rows: unknown[] | Error) {
  const fake = createFakeCopilotSessions()
  let calls = 0
  ;(fake.client as unknown as { listModels: () => Promise<unknown[]> }).listModels = async () => {
    calls += 1
    if (rows instanceof Error) throw rows
    return rows
  }
  const models = createCopilotModels({ open: fake.open })
  return { fake, models, calls: () => calls }
}

describe('createCopilotModels (B10.1)', () => {
  const rows = [
    { id: 'zed', name: 'Zed', billing: { tokenPrices: { outputPrice: 4000 } }, supportedReasoningEfforts: ['low', 'high'], defaultReasoningEffort: 'low', capabilities: { supports: { vision: true } } },
    { id: 'gone', name: 'Gone', policy: { state: 'disabled' }, capabilities: { supports: {} } },
    { id: 'alpha', name: 'Alpha', billing: { tokenPrices: { outputPrice: 100 } }, capabilities: { supports: { vision: false } } },
    { id: 'auto', name: 'Auto', capabilities: { supports: {} } }
  ]

  it('lists auto first, then by name, drops disabled models and maps efforts and the cost word', async () => {
    const { models } = modelsWith(rows)
    const list = await models.list(account)
    expect(list.source).toBe('sdk')
    expect(list.note).toBe('')
    expect(list.models.map((m) => m.value)).toEqual(['auto', 'alpha', 'zed'])
    expect(list.models[0]).toMatchObject({ value: 'auto', displayName: 'Auto', description: '', costWord: 'varies' })
    expect(list.models[2]).toEqual({
      value: 'zed',
      displayName: 'Zed',
      description: '',
      efforts: [
        { value: 'low', description: '' },
        { value: 'high', description: '' }
      ],
      defaultEffort: 'low',
      costWord: 'very high'
    })
    expect(list.models[1]!.efforts).toBeUndefined()
  })

  it('starts one short client, asks once, stops it, and caches the list per account', async () => {
    const { fake, models, calls } = modelsWith(rows)
    const first = await models.list(account)
    const second = await models.list(account)
    expect(second).toEqual(first)
    expect(calls()).toBe(1)
    expect(fake.opened).toBe(1)
    expect(fake.clientCalls).toEqual(['start', 'stop'])
    const other = makeAccount({ id: 'k2', label: 'Test-Copilot-2', configDir: '/tmp/claunes-test/accounts/k2/copilot', provider: 'copilot' })
    await models.list(other)
    expect(calls()).toBe(2)
  })

  it('two calls at once share one client', async () => {
    const { fake, models } = modelsWith(rows)
    await Promise.all([models.list(account), models.list(account)])
    expect(fake.opened).toBe(1)
  })

  it('a failure gives the fallback note, is not cached and still stops the client', async () => {
    const { fake, models, calls } = modelsWith(new Error('boom'))
    const list = await models.list(account)
    expect(list).toEqual({ models: [], source: 'fallback', note: 'Copilot default (the model list could not be read)' })
    expect(COPILOT_MODELS_FALLBACK_NOTE).toBe('Copilot default (the model list could not be read)')
    await models.list(account)
    expect(calls()).toBe(2)
    expect(fake.stopped).toBe(2)
  })

  it('a client that never starts gives the fallback after the cap, and the client is still stopped', async () => {
    vi.useFakeTimers()
    try {
      const { fake, models } = modelsWith(rows)
      ;(fake.client as unknown as { start: () => Promise<void> }).start = () => new Promise<void>(() => undefined)
      const pending = models.list(account)
      await vi.advanceTimersByTimeAsync(20_000)
      expect(await pending).toEqual({ models: [], source: 'fallback', note: 'Copilot default (the model list could not be read)' })
      expect(fake.clientCalls).toEqual(['stop'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('an empty list is the fallback too', async () => {
    const { models } = modelsWith([])
    expect((await models.list(account)).source).toBe('fallback')
  })

  it('vision: false only for a model the list says reads no pictures; unknown stays true', async () => {
    const { models } = modelsWith(rows)
    expect(await models.supportsVision(account, 'alpha')).toBe(false)
    expect(await models.supportsVision(account, 'zed')).toBe(true)
    expect(await models.supportsVision(account, 'not-listed')).toBe(true)
    expect(await models.supportsVision(account, null)).toBe(true)
  })
})

describe('the manager asks the runtime for the models of a Copilot account (B10.1, B10.3)', () => {
  const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
  const profile = makeProfile({ id: 'pk', name: 'Test-Copilot-Profile', accountId: 'k1' })

  it('chatModels and modelsFor answer the same cached list with cost words, from one short client', async () => {
    const fake = createFakeCopilotSessions()
    fake.models = [
      { id: 'fake-copilot-large', name: 'Fake Copilot Large', billing: { tokenPrices: { outputPrice: 4000 } }, supportedReasoningEfforts: ['low', 'medium', 'high'], defaultReasoningEffort: 'medium', capabilities: { supports: { vision: false } } },
      { id: 'fake-copilot-small', name: 'Fake Copilot Small', billing: { tokenPrices: { outputPrice: 50 } }, supportedReasoningEfforts: ['low', 'medium', 'high'], defaultReasoningEffort: 'medium', capabilities: { supports: { vision: true } } }
    ]
    const h = createHarness([profile], [copilot], { openCopilot: fake.open })
    const chat = await h.manager.chatModels('k1')
    const forProfile = await h.manager.modelsFor('pk')
    expect(forProfile).toEqual(chat)
    expect(chat.source).toBe('sdk')
    expect(chat.models.map((m) => [m.value, m.costWord])).toEqual([
      ['fake-copilot-large', 'very high'],
      ['fake-copilot-small', 'low']
    ])
    expect(fake.opened).toBe(1)
    expect(fake.clientCalls).toEqual(['start', 'stop'])
    expect(h.runs).toHaveLength(0)
  })

  it('a session on the account has the same list; a running session does not start another client for it', async () => {
    const fake = createFakeCopilotSessions()
    fake.models = [{ id: 'm1', name: 'M1', capabilities: { supports: {} } }]
    const h = createHarness([profile], [copilot], { openCopilot: fake.open })
    await h.manager.chatModels('k1')
    const session = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p' })
    const opened = fake.opened
    expect((await h.manager.supportedModels(session.id)).models.map((m) => m.value)).toEqual(['m1'])
    expect(fake.opened).toBe(opened)
  })

  it('without an opener the answer is the fallback note', async () => {
    const h = createHarness([profile], [copilot])
    expect(await h.manager.chatModels('k1')).toEqual({ models: [], source: 'fallback', note: 'Copilot default (the model list could not be read)' })
  })
})
