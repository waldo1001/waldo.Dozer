import { beforeEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => {
  const state = {
    listeners: {} as Record<string, Array<(payload: unknown) => void>>,
    calls: [] as Array<{ resolve: (v: unknown[]) => void; reject: (e: Error) => void }>
  }
  const api = {
    on: (event: string, handler: (payload: unknown) => void) => {
      ;(state.listeners[event] ??= []).push(handler)
      return () => {
        state.listeners[event] = (state.listeners[event] ?? []).filter((h) => h !== handler)
      }
    },
    sessions: {
      events: () =>
        new Promise<unknown[]>((resolve, reject) => {
          state.calls.push({ resolve, reject })
        })
    }
  }
  return { state, api }
})
vi.mock('../src/renderer/src/lib/api', () => ({ api: fake.api }))

import type { ChatEvent } from '../src/shared/contracts'
import { watchSessionEvents } from '../src/renderer/src/chat/useSessionEvents'

const ev = (id: string): ChatEvent => ({ type: 'user_message', id, text: id, attachments: [], at: '2026-11-24T10:00:00.000Z' })
const ids = (events: ChatEvent[]): string[] => events.map((e) => (e as { id: string }).id)
const tick = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await Promise.resolve()
}
const emit = (event: string, payload: unknown): void => (fake.state.listeners[event] ?? []).forEach((l) => l(payload))
const status = (state: string): unknown => ({ supported: true, state, showsHost: true, hostId: 'h', name: 'Mini', error: null, detail: null, localWaiting: 0 })

function run(id: string): { out: { current: ChatEvent[] } } {
  const out = { current: [] as ChatEvent[] }
  watchSessionEvents(id, (update) => {
    out.current = typeof update === 'function' ? update(out.current) : update
  })
  return { out }
}

beforeEach(() => {
  fake.state.listeners = {}
  fake.state.calls = []
})

describe('watchSessionEvents after a reconnect (122f, B6.6 and FIX 3)', () => {
  it('reconnecting then attached takes the snapshot again and replaces the log', async () => {
    const { out } = run('s1')
    fake.state.calls[0]!.resolve([ev('a')])
    await tick()
    emit('remote:status', status('reconnecting'))
    emit('remote:status', status('attached'))
    expect(fake.state.calls).toHaveLength(2)
    fake.state.calls[1]!.resolve([ev('a'), ev('b')])
    await tick()
    expect(ids(out.current)).toEqual(['a', 'b'])
    emit('session:event', { sessionId: 's1', event: ev('c') })
    expect(ids(out.current)).toEqual(['a', 'b', 'c'])
  })

  it('a chat opened while reconnecting: its first snapshot was rejected, the first attached takes it again', async () => {
    const { out } = run('s1')
    fake.state.calls[0]!.reject(new Error('Not connected to Mini.'))
    await tick()
    expect(out.current).toEqual([])
    emit('remote:status', status('attached'))
    expect(fake.state.calls).toHaveLength(2)
    fake.state.calls[1]!.resolve([ev('a')])
    await tick()
    expect(ids(out.current)).toEqual(['a'])
    emit('session:event', { sessionId: 's1', event: ev('b') })
    expect(ids(out.current)).toEqual(['a', 'b'])
  })

  it('an attached status while the log is ready does nothing', async () => {
    run('s1')
    fake.state.calls[0]!.resolve([ev('a')])
    await tick()
    emit('remote:status', status('attached'))
    expect(fake.state.calls).toHaveLength(1)
  })
})
