import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attached, flush, helloFrom, setup, type FakeChild, type Setup } from './remoteFakeChild'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

const SESSIONS = [
  { id: 's1', status: 'working' },
  { id: 's2', status: 'waiting' }
]

/** A fake host: answers sessions:list and schedules:list on the child. */
async function serve(c: FakeChild, answered: string[]): Promise<void> {
  for (let i = 0; i < 40; i++) {
    await flush()
    for (const f of c.written) {
      if (f.t !== 'invoke' || answered.includes(String(f.id))) continue
      answered.push(String(f.id))
      const value = f.channel === 'sessions:list' ? SESSIONS : f.channel === 'schedules:list' ? [{ id: 'sc1' }] : null
      await c.reply({ t: 'result', id: f.id, ok: true, value })
    }
  }
}

async function reconnect(s: Setup): Promise<void> {
  const c = await attached(s)
  s.log.length = 0
  c.exit(255)
  await vi.advanceTimersByTimeAsync(1_500)
  const next = s.children[s.children.length - 1]!
  await next.reply(helloFrom())
  await serve(next, [])
}

describe('remote client, catch-up after a reconnect (122f, B6.4, B6.5)', () => {
  it('window loaded while attached: summaries, schedules, brain, then the attached status; no switch', async () => {
    const s = setup({ loadedAttached: () => true })
    await reconnect(s)
    expect(s.log).toEqual(['status:reconnecting', 'event:session:summary', 'event:session:summary', 'event:schedules:changed', 'event:brain:changed', 'status:attached'])
    expect(s.events.map(([e]) => e)).toEqual(['session:summary', 'session:summary', 'schedules:changed', 'brain:changed'])
    expect(s.events[0]![1]).toEqual(SESSIONS[0])
    expect(s.events[2]![1]).toEqual([{ id: 'sc1' }])
    expect(s.events[3]![1]).toEqual({})
    expect(s.onSwitch).toHaveBeenCalledTimes(1) // only the first attach's
    expect(s.client.status()).toMatchObject({ state: 'attached', showsHost: true })
  })

  it('the notice dep sees the list before the summaries, with the host name', async () => {
    const calls: Array<{ list: unknown; name: string; at: string[] }> = []
    const holder: { s?: Setup } = {}
    const s = setup({
      loadedAttached: () => true,
      onCatchUp: (list, name) => void calls.push({ list, name, at: [...holder.s!.log] })
    })
    holder.s = s
    await reconnect(s)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.name).toBe('Mini')
    expect(calls[0]!.list).toEqual(SESSIONS)
    expect(calls[0]!.at).not.toContain('event:session:summary')
  })

  it('window not loaded while attached: one switch, no summary, attached', async () => {
    const s = setup({ loadedAttached: () => false })
    const c = await attached(s)
    s.log.length = 0
    s.onSwitch.mockClear()
    c.exit(255)
    await vi.advanceTimersByTimeAsync(1_500)
    await s.children[1]!.reply(helloFrom())
    await flush()
    expect(s.onSwitch).toHaveBeenCalledTimes(1)
    expect(s.events).toEqual([])
    expect(s.client.status().state).toBe('attached')
  })

  it('a connection lost during the catch-up goes back to retrying, with no attached status', async () => {
    const s = setup({ loadedAttached: () => true })
    const c = await attached(s)
    c.exit(255)
    await vi.advanceTimersByTimeAsync(1_500)
    const next = s.children[1]!
    await next.reply(helloFrom())
    next.exit(255) // never answers sessions:list
    await flush()
    expect(s.client.status().state).toBe('reconnecting')
    expect(s.events).toEqual([])
    await vi.advanceTimersByTimeAsync(2_500)
    expect(s.spawn).toHaveBeenCalledTimes(3)
  })
})
