import { describe, expect, it } from 'vitest'
import { PINNED_COPILOT_RUNTIME_VERSION } from '../src/main/copilot/runtime'
import { createFakeCopilot } from './fakes/fakeCopilot'

type Fake = {
  options: unknown
  calls: string[]
  start(): Promise<void>
  getStatus(): Promise<unknown>
  getAuthStatus(): Promise<unknown>
  listModels(): Promise<unknown>
  createSession(config?: unknown): Promise<unknown>
  stop(): Promise<unknown>
  forceStop(): Promise<void>
}

describe('the fake Copilot (slice 69a, B4)', () => {
  it('answers the documented defaults and records constructor options and call order', async () => {
    const fake = createFakeCopilot()
    const client = new fake.Client({ workingDirectory: '/w' }) as Fake
    expect(fake.instances).toHaveLength(1)
    expect(fake.instances[0]?.options).toEqual({ workingDirectory: '/w' })
    await client.start()
    expect(await client.getStatus()).toEqual({ version: PINNED_COPILOT_RUNTIME_VERSION, protocolVersion: 3 })
    expect(await client.getAuthStatus()).toEqual({ isAuthenticated: false })
    expect(await client.listModels()).toEqual([])
    expect(await client.stop()).toEqual([])
    await client.forceStop()
    expect(fake.instances[0]?.calls).toEqual(['start', 'getStatus', 'getAuthStatus', 'listModels', 'stop', 'forceStop'])
  })

  it('lets answers override a default by method name', async () => {
    const fake = createFakeCopilot({ answers: { getAuthStatus: { isAuthenticated: true, authType: 'user' } } })
    const client = new fake.Client({}) as Fake
    expect(await client.getAuthStatus()).toEqual({ isAuthenticated: true, authType: 'user' })
  })

  it('throws "fake: not scripted" for a session nobody scripted, and uses a scripted one', async () => {
    const plain = new (createFakeCopilot().Client)({}) as Fake
    await expect(plain.createSession({})).rejects.toThrow('fake: not scripted')
    const scripted = new (createFakeCopilot({ sessions: { create: () => ({ sessionId: 's1' }) } }).Client)({}) as Fake
    expect(await scripted.createSession({})).toEqual({ sessionId: 's1' })
  })

  it('never resolves stop when it hangs on stop', () => {
    const client = new (createFakeCopilot({ hangOnStop: true }).Client)({}) as Fake
    let settled = false
    void client.stop().then(() => (settled = true))
    return new Promise<void>((done) => setTimeout(() => { expect(settled).toBe(false); done() }, 20))
  })
})
