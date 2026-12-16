import { afterEach, describe, expect, it } from 'vitest'
import { checkLocalAccount } from '../src/main/local/check'
import type { Account } from '../src/shared/contracts'
import { makeAccount } from './authFakes'
import { startFakeOllama, type FakeOllama } from './fakes/fakeOllama'

// Slice 186a, B5: the status check of a local account. Only the fake on 127.0.0.1.
let fake: FakeOllama | null = null
afterEach(async () => {
  await fake?.close()
  fake = null
})
const NOW = new Date('2026-12-16T10:00:00.000Z')
const accountAt = (url: string): Account => makeAccount({ provider: 'local', local: { baseUrl: url, model: 'test-tools:1b', token: 'ollama', contextWindow: 65536 } })

describe('checkLocalAccount', () => {
  it('model present: logged_in and reachable, with empty warnings', async () => {
    fake = await startFakeOllama({ models: [{ name: 'test-tools:1b', capabilities: ['tools'] }] })
    const status = await checkLocalAccount(accountAt(fake.url), { now: () => NOW })
    expect(status).toEqual({ state: 'logged_in', local: 'reachable', email: null, organization: null, subscriptionType: null, checkedAt: NOW.toISOString(), accountChanged: false, warnings: [] })
    expect(fake.requests).toEqual(['GET /api/tags Bearer ollama']) // one tags call, no show
  })

  it('model absent: error and model_missing', async () => {
    fake = await startFakeOllama({ models: [{ name: 'other:1b', capabilities: ['tools'] }] })
    const status = await checkLocalAccount(accountAt(fake.url), { now: () => NOW })
    expect(status).toMatchObject({ state: 'error', local: 'model_missing', warnings: [] })
  })

  it('hang: error and unreachable', async () => {
    fake = await startFakeOllama({ models: [], mode: 'hang' })
    const status = await checkLocalAccount(accountAt(fake.url), { now: () => NOW, timeoutMs: 200 })
    expect(status).toMatchObject({ state: 'error', local: 'unreachable', warnings: [] })
  })

  it.each(['forbidden', 'garbage'] as const)('%s: error and unreachable', async (mode) => {
    fake = await startFakeOllama({ models: [], mode })
    expect(await checkLocalAccount(accountAt(fake.url), { now: () => NOW })).toMatchObject({ state: 'error', local: 'unreachable' })
  })

  it('an account without an endpoint is unreachable, not a crash', async () => {
    const status = await checkLocalAccount(makeAccount({ provider: 'local' }), { now: () => NOW })
    expect(status).toMatchObject({ state: 'error', local: 'unreachable' })
  })
})
