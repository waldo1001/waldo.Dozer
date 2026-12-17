import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAccountsApi } from '../src/main/profiles/accountsApi'
import { ProfileStore } from '../src/main/profiles/store'
import { startFakeOllama, type FakeOllama } from './fakes/fakeOllama'

// Slice 186a, B3: localModels, createLocal and updateLocal. Temp CLAUNES_HOME and the fake on 127.0.0.1 only.
let home: string
let env: NodeJS.ProcessEnv
let fake: FakeOllama | null = null
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-local-api-')))
  env = { CLAUNES_HOME: home }
})
afterEach(async () => {
  await fake?.close()
  fake = null
  rmSync(home, { recursive: true, force: true })
})

const models = [
  { name: 'test-tools:1b', capabilities: ['completion', 'tools'] },
  { name: 'test-plain:1b', capabilities: ['completion'] },
  { name: 'test-more:2b', capabilities: ['tools'] }
]
function setup() {
  const store = new ProfileStore(join(home, 'profiles.json'), { env, sourceDir: join(home, 'fake-dot-claude') })
  const status = vi.fn(async () => ({}) as never)
  const api = createAccountsApi({ store, auth: () => ({ status }) as never, isBusy: () => false, trash: async () => undefined, mcpServers: () => [], env })
  return { store, api, status }
}

describe('accounts.localModels', () => {
  it('answers ok with the host and the models', async () => {
    fake = await startFakeOllama({ models })
    const { api } = setup()
    expect(await api.localModels({ baseUrl: fake.url, token: 'ollama' })).toEqual({
      ok: true,
      host: '127.0.0.1',
      models: [
        { name: 'test-tools:1b', tools: true },
        { name: 'test-plain:1b', tools: false },
        { name: 'test-more:2b', tools: true }
      ]
    })
  })

  it('refuses input that is not an object with text fields', async () => {
    const { api } = setup()
    await expect(api.localModels(null as never)).rejects.toThrow('Invalid account data.')
    await expect(api.localModels({ baseUrl: 5, token: 'x' } as never)).rejects.toThrow()
  })

  it('localCompact says whether a context window variable is proven', async () => {
    const { api } = setup()
    expect(await api.localCompact()).toBe(true)
  })
})

describe('accounts.createLocal', () => {
  it('creates one account per name, in the given order, labelled <model> @ <host>', async () => {
    fake = await startFakeOllama({ models })
    const { api, store } = setup()
    const made = await api.createLocal({ baseUrl: `${fake.url}/`, token: 'ollama', contextWindow: 65536, models: ['test-more:2b', 'test-tools:1b'] })
    expect(made.map((a) => a.label)).toEqual(['test-more:2b @ 127.0.0.1', 'test-tools:1b @ 127.0.0.1'])
    expect(made.map((a) => a.provider)).toEqual(['local', 'local'])
    expect(made.map((a) => a.local?.model)).toEqual(['test-more:2b', 'test-tools:1b'])
    expect(made[0]?.local).toEqual({ baseUrl: fake.url, model: 'test-more:2b', token: 'ollama', contextWindow: 65536 })
    expect(store.listAccounts().map((a) => a.label)).toEqual(['test-more:2b @ 127.0.0.1', 'test-tools:1b @ 127.0.0.1'])
  })

  it('a second add of the same model gets 2 behind its label', async () => {
    fake = await startFakeOllama({ models })
    const { api } = setup()
    await api.createLocal({ baseUrl: fake.url, token: 't', contextWindow: 65536, models: ['test-tools:1b'] })
    const again = await api.createLocal({ baseUrl: fake.url, token: 't', contextWindow: 65536, models: ['test-tools:1b'] })
    expect(again.map((a) => a.label)).toEqual(['test-tools:1b @ 127.0.0.1 2'])
  })

  it('a name without tool support creates none and throws the B3.5 text', async () => {
    fake = await startFakeOllama({ models })
    const { api, store } = setup()
    await expect(api.createLocal({ baseUrl: fake.url, token: 't', contextWindow: 65536, models: ['test-tools:1b', 'test-plain:1b'] })).rejects.toThrow('This server has no model called test-plain:1b with tool support.')
    await expect(api.createLocal({ baseUrl: fake.url, token: 't', contextWindow: 65536, models: ['nope'] })).rejects.toThrow('This server has no model called nope with tool support.')
    expect(store.listAccounts()).toEqual([])
  })

  it('refuses an empty list, more than 20 names and a bad address', async () => {
    fake = await startFakeOllama({ models })
    const { api, store } = setup()
    await expect(api.createLocal({ baseUrl: fake.url, token: 't', contextWindow: 65536, models: [] })).rejects.toThrow()
    await expect(api.createLocal({ baseUrl: fake.url, token: 't', contextWindow: 65536, models: Array.from({ length: 21 }, (_, i) => `m${i}`) })).rejects.toThrow()
    await expect(api.createLocal({ baseUrl: 'ftp://x', token: 't', contextWindow: 65536, models: ['test-tools:1b'] })).rejects.toThrow('The address must look like http://host:port.')
    expect(store.listAccounts()).toEqual([])
  })

  it('an unreachable server throws its message and creates none', async () => {
    fake = await startFakeOllama({ models, mode: 'forbidden' })
    const { api, store } = setup()
    await expect(api.createLocal({ baseUrl: fake.url, token: 't', contextWindow: 65536, models: ['test-tools:1b'] })).rejects.toThrow('The server refused this address (HTTP 403).')
    expect(store.listAccounts()).toEqual([])
  })

  it('stores all or none: one invalid context window stores nothing', async () => {
    fake = await startFakeOllama({ models })
    const { api, store } = setup()
    await expect(api.createLocal({ baseUrl: fake.url, token: 't', contextWindow: 1, models: ['test-tools:1b', 'test-more:2b'] })).rejects.toThrow('The context window must be between 4096 and 2000000 tokens.')
    expect(store.listAccounts()).toEqual([])
  })
})

describe('accounts.updateLocal', () => {
  it('changes address, token and context window, runs one status check and returns the account', async () => {
    fake = await startFakeOllama({ models })
    const { api, status } = setup()
    const [made] = await api.createLocal({ baseUrl: fake.url, token: 't', contextWindow: 65536, models: ['test-tools:1b'] })
    const updated = await api.updateLocal(made!.id, { token: 'new-token', contextWindow: 100000 })
    expect(updated.local).toMatchObject({ baseUrl: fake.url, model: 'test-tools:1b', token: 'new-token', contextWindow: 100000 })
    expect(status).toHaveBeenCalledTimes(1)
  })

  it('refuses a change that names the model and a non-local account', async () => {
    fake = await startFakeOllama({ models })
    const { api } = setup()
    const [made] = await api.createLocal({ baseUrl: fake.url, token: 't', contextWindow: 65536, models: ['test-tools:1b'] })
    await expect(api.updateLocal(made!.id, { model: 'x' } as never)).rejects.toThrow('The model of a local account cannot change; add a new account.')
    const claude = await api.create({ label: 'Test-Claude' })
    await expect(api.updateLocal(claude.id, { token: 'x' })).rejects.toThrow()
  })
})
