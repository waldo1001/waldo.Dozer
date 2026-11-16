import { afterEach, describe, expect, it, vi } from 'vitest'
import { RpcClosedError, RpcError, RpcTimeoutError, codexHandshake, createRpcPeer, type RpcTransport } from '../src/main/codex/rpc'
import { createFakeCodex } from './fakes/fakeCodex'

vi.mock('../src/main/platform/log', () => ({ log: vi.fn() }))

function makeTransport(): { transport: RpcTransport; written: string[]; feed: (line: string) => void; end: (reason: string) => void } {
  const written: string[] = []
  const lineListeners: Array<(line: string) => void> = []
  const closeListeners: Array<(reason: string) => void> = []
  return {
    written,
    transport: {
      write: (line) => void written.push(line),
      onLine: (l) => void lineListeners.push(l),
      onClose: (l) => void closeListeners.push(l),
      close: () => closeListeners.forEach((l) => l('closed'))
    },
    feed: (line) => lineListeners.forEach((l) => l(line)),
    end: (reason) => closeListeners.forEach((l) => l(reason))
  }
}

const flush = (): Promise<void> => new Promise((r) => setImmediate(r))

afterEach(() => vi.useRealTimers())

describe('outgoing messages', () => {
  it('writes a request without a jsonrpc member, ids counting from 1', () => {
    const t = makeTransport()
    const peer = createRpcPeer(t.transport)
    void peer.request('a', { x: 1 })
    void peer.request('b')
    expect(t.written[0]).toBe('{"id":1,"method":"a","params":{"x":1}}')
    expect(JSON.parse(t.written[0]!)).not.toHaveProperty('jsonrpc')
    expect(t.written[1]).toBe('{"id":2,"method":"b"}')
  })

  it('writes a notification without an id', () => {
    const t = makeTransport()
    createRpcPeer(t.transport).notify('initialized')
    expect(t.written).toEqual(['{"method":"initialized"}'])
  })
})

describe('responses', () => {
  it('resolves a request with the result', async () => {
    const t = makeTransport()
    const promise = createRpcPeer(t.transport).request('a')
    t.feed('{"id":1,"result":{"ok":true}}')
    await expect(promise).resolves.toEqual({ ok: true })
  })

  it('rejects with an RpcError carrying code, message and data', async () => {
    const t = makeTransport()
    const promise = createRpcPeer(t.transport).request('a')
    t.feed('{"id":1,"error":{"code":-32600,"message":"m","data":{"r":1}}}')
    const error = await promise.catch((e: unknown) => e)
    expect(error).toBeInstanceOf(RpcError)
    expect(error).toMatchObject({ code: -32600, message: 'm', data: { r: 1 } })
  })

  it('ignores an unknown id, broken JSON and a non-object', () => {
    const t = makeTransport()
    createRpcPeer(t.transport)
    expect(() => {
      t.feed('{"id":99,"result":1}')
      t.feed('not json')
      t.feed('[1]')
    }).not.toThrow()
    expect(t.written).toEqual([])
  })
})

describe('notifications', () => {
  it('reaches every handler in order, and one throwing does not stop the next', () => {
    const t = makeTransport()
    const peer = createRpcPeer(t.transport)
    const seen: string[] = []
    peer.onNotification(() => {
      seen.push('first')
      throw new Error('boom')
    })
    peer.onNotification((method, params) => seen.push(`second:${method}:${JSON.stringify(params)}`))
    t.feed('{"method":"turn/started","params":{"a":1}}')
    expect(seen).toEqual(['first', 'second:turn/started:{"a":1}'])
  })
})

describe('server requests', () => {
  it('answers with the handler result', async () => {
    const t = makeTransport()
    const peer = createRpcPeer(t.transport)
    peer.onRequest(async (method, params) => ({ method, params }))
    t.feed('{"id":7,"method":"item/x","params":{"p":1}}')
    await flush()
    expect(JSON.parse(t.written[0]!)).toEqual({ id: 7, result: { method: 'item/x', params: { p: 1 } } })
  })

  it('answers -32603 when the handler throws', async () => {
    const t = makeTransport()
    const peer = createRpcPeer(t.transport)
    peer.onRequest(async () => {
      throw new Error('nope')
    })
    t.feed('{"id":7,"method":"item/x"}')
    await flush()
    expect(JSON.parse(t.written[0]!)).toEqual({ id: 7, error: { code: -32603, message: 'nope' } })
  })

  it('answers -32601 without a handler', async () => {
    const t = makeTransport()
    createRpcPeer(t.transport)
    t.feed('{"id":7,"method":"item/x"}')
    await flush()
    expect(JSON.parse(t.written[0]!)).toEqual({ id: 7, error: { code: -32601, message: 'Method not found' } })
  })
})

describe('timeouts and closing', () => {
  it('times out one request, ignores its late response and keeps working', async () => {
    vi.useFakeTimers()
    const t = makeTransport()
    const peer = createRpcPeer(t.transport)
    const first = peer.request('a', undefined, { timeoutMs: 50 })
    const caught = first.catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(50)
    const error = await caught
    expect(error).toBeInstanceOf(RpcTimeoutError)
    expect((error as Error).message).toBe('Codex did not answer a within 50 ms')
    t.feed('{"id":1,"result":1}')
    const second = peer.request('b')
    t.feed('{"id":2,"result":"fine"}')
    await expect(second).resolves.toBe('fine')
  })

  it('rejects pending and later requests with RpcClosedError and resolves closed', async () => {
    const t = makeTransport()
    const peer = createRpcPeer(t.transport)
    const pending = peer.request('a')
    const caught = pending.catch((e: unknown) => e)
    t.end('exit 1')
    const error = await caught
    expect(error).toBeInstanceOf(RpcClosedError)
    expect((error as Error).message).toBe('Codex stopped: exit 1')
    await expect(peer.closed).resolves.toBe('exit 1')
    await expect(peer.request('b')).rejects.toBeInstanceOf(RpcClosedError)
    expect(() => peer.notify('x')).not.toThrow()
    expect(t.written).toHaveLength(1)
  })
})

describe('codexHandshake', () => {
  it('sends initialize with the client info, then initialized', async () => {
    const fake = createFakeCodex()
    const peer = createRpcPeer(fake.transport)
    const result = await codexHandshake(peer, { version: '1.2.3' })
    expect(result.userAgent).toBe('fake')
    expect(fake.received).toEqual([
      {
        kind: 'request',
        id: 1,
        method: 'initialize',
        params: { clientInfo: { name: 'claunes_agents', title: 'Claunes Agents', version: '1.2.3' }, capabilities: { experimentalApi: false } }
      },
      { kind: 'notification', method: 'initialized' }
    ])
  })
})
