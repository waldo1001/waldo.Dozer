import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attached, flush, helloFrom, setup, type FakeChild, type Setup } from './remoteFakeChild'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

const OPERATORS = [{ id: 'o1', name: 'Mini-Op' }]

/** A fake host: answers sessions:list, schedules:list and operators:list on the child. */
async function serve(c: FakeChild, answered: string[], opsAnswer: { ok: boolean; value?: unknown; error?: string } = { ok: true, value: OPERATORS }): Promise<void> {
  for (let i = 0; i < 40; i++) {
    await flush()
    for (const f of c.written) {
      if (f.t !== 'invoke' || answered.includes(String(f.id))) continue
      answered.push(String(f.id))
      if (f.channel === 'operators:list' && !opsAnswer.ok) {
        await c.reply({ t: 'result', id: f.id, ok: false, error: opsAnswer.error ?? 'no' })
        continue
      }
      const value = f.channel === 'sessions:list' ? [{ id: 's1', status: 'working' }] : f.channel === 'schedules:list' ? [{ id: 'sc1' }] : f.channel === 'operators:list' ? opsAnswer.value : null
      await c.reply({ t: 'result', id: f.id, ok: true, value })
    }
  }
}

async function reconnect(s: Setup, opsAnswer?: { ok: boolean; value?: unknown; error?: string }): Promise<void> {
  const c = await attached(s)
  s.log.length = 0
  c.exit(255)
  await vi.advanceTimersByTimeAsync(1_500)
  const next = s.children[s.children.length - 1]!
  await next.reply(helloFrom())
  await serve(next, [], opsAnswer)
}

describe('remote client, catch-up asks the operators too (215a, B1.3)', () => {
  it('after a reconnect: operators:changed with the host list follows schedules:changed, before brain:changed and attached', async () => {
    const s = setup({ loadedAttached: () => true })
    await reconnect(s)
    expect(s.log).toEqual(['status:reconnecting', 'event:session:summary', 'event:schedules:changed', 'event:operators:changed', 'event:brain:changed', 'status:attached'])
    expect(s.events.find(([e]) => e === 'operators:changed')![1]).toEqual(OPERATORS)
  })

  it('a host that refuses operators:list: no operators event, the catch-up still ends attached', async () => {
    const s = setup({ loadedAttached: () => true })
    await reconnect(s, { ok: false, error: 'boom' })
    expect(s.log).toEqual(['status:reconnecting', 'event:session:summary', 'event:schedules:changed', 'event:brain:changed', 'status:attached'])
  })

  it('an answer that is not an array sends no operators event', async () => {
    const s = setup({ loadedAttached: () => true })
    await reconnect(s, { ok: true, value: null })
    expect(s.log).not.toContain('event:operators:changed')
    expect(s.log[s.log.length - 1]).toBe('status:attached')
  })
})
