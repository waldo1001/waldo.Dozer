import { describe, expect, it } from 'vitest'
import { RpcError, codexHandshake, createRpcPeer } from '../src/main/codex/rpc'
import { createFakeCodex } from './fakes/fakeCodex'

describe('createFakeCodex', () => {
  it('refuses requests before the handshake, answers after, and -32601 for an unknown method', async () => {
    const fake = createFakeCodex()
    fake.on('x', () => ({ ok: 1 }))
    const peer = createRpcPeer(fake.transport)
    await expect(peer.request('x')).rejects.toMatchObject({ code: -32600, message: 'Not initialized' })
    await peer.request('initialize', {})
    await expect(peer.request('x')).rejects.toMatchObject({ code: -32600, message: 'Not initialized' })
    peer.notify('initialized')
    await expect(peer.request('x')).resolves.toEqual({ ok: 1 })
    const error = await peer.request('unknown').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(RpcError)
    expect(error).toMatchObject({ code: -32601 })
  })

  it('answers a thrown RpcError with its code', async () => {
    const fake = createFakeCodex({ skipHandshake: true })
    fake.on('boom', () => {
      throw new RpcError(-32600, 'bad')
    })
    const peer = createRpcPeer(fake.transport)
    await expect(peer.request('boom')).rejects.toMatchObject({ code: -32600, message: 'bad' })
  })

  it('ask() resolves with what the peer handler returned, and received holds the response', async () => {
    const fake = createFakeCodex()
    const peer = createRpcPeer(fake.transport)
    await codexHandshake(peer, { version: '1' })
    peer.onRequest(async () => ({ decision: 'accept' }))
    const answer = await fake.ask('item/commandExecution/requestApproval', { command: 'ls' })
    expect(answer).toEqual({ decision: 'accept' })
    const response = fake.received.find((m) => m.kind === 'response')
    expect(response).toMatchObject({ kind: 'response', result: { decision: 'accept' } })
  })

  it('ask() rejects with the error the peer answered', async () => {
    const fake = createFakeCodex()
    const peer = createRpcPeer(fake.transport)
    await expect(fake.ask('item/x')).rejects.toMatchObject({ code: -32601 })
    peer.close()
  })

  it('notify() and raw() reach the peer; end() closes it', async () => {
    const fake = createFakeCodex()
    const peer = createRpcPeer(fake.transport)
    const seen: string[] = []
    peer.onNotification((method) => seen.push(method))
    fake.notify('turn/started', {})
    fake.raw('not json')
    fake.end('exit 3')
    expect(seen).toEqual(['turn/started'])
    await expect(peer.closed).resolves.toBe('exit 3')
  })
})
