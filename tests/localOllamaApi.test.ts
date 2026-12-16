import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { fetchTags, listLocalModels, showModel } from '../src/main/local/ollamaApi'
import { startFakeOllama, type FakeOllama } from './fakes/fakeOllama'

// Slice 186a, B3: the two calls to an Ollama server, only against the fake on 127.0.0.1.
let fake: FakeOllama | null = null
afterEach(async () => {
  await fake?.close()
  fake = null
})
const models = [
  { name: 'test-tools:1b', capabilities: ['completion', 'tools'] },
  { name: 'test-plain:1b', capabilities: ['completion'] }
]

describe('listLocalModels', () => {
  it('lists both models in server order with their tool support, and sends the token as a Bearer header', async () => {
    fake = await startFakeOllama({ models })
    const result = await listLocalModels({ baseUrl: fake.url, token: 'ollama' })
    expect(result).toEqual({
      ok: true,
      host: '127.0.0.1',
      models: [
        { name: 'test-tools:1b', tools: true },
        { name: 'test-plain:1b', tools: false }
      ]
    })
    expect(fake.requests).toContain('GET /api/tags Bearer ollama')
    expect(fake.requests).toContain('POST /api/show Bearer ollama')
  })

  it('marks a model whose show call fails as without tools', async () => {
    fake = await startFakeOllama({ models })
    const fetchHalf: typeof fetch = async (input, init) => {
      if (String(input).endsWith('/api/show') && String(init?.body).includes('test-tools')) return new Response('nope', { status: 500 })
      return fetch(input, init)
    }
    const result = await listLocalModels({ baseUrl: fake.url, token: 't' }, { fetch: fetchHalf })
    expect(result).toMatchObject({ ok: true, models: [{ name: 'test-tools:1b', tools: false }, { name: 'test-plain:1b', tools: false }] })
  })

  it('never has more than 4 show calls open at once', async () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ name: `m${i}`, capabilities: ['tools'] }))
    fake = await startFakeOllama({ models: many })
    let open = 0
    let peak = 0
    const counting: typeof fetch = async (input, init) => {
      if (!String(input).endsWith('/api/show')) return fetch(input, init)
      open += 1
      peak = Math.max(peak, open)
      await new Promise((r) => setTimeout(r, 20))
      try {
        return await fetch(input, init)
      } finally {
        open -= 1
      }
    }
    const result = await listLocalModels({ baseUrl: fake.url, token: 't' }, { fetch: counting })
    expect(result).toMatchObject({ ok: true })
    expect(peak).toBeLessThanOrEqual(4)
    expect(peak).toBeGreaterThan(1)
    expect(result.ok && result.models.map((m) => m.name)).toEqual(many.map((m) => m.name))
  })

  it('forbidden: reason forbidden_host and the literal message', async () => {
    fake = await startFakeOllama({ models, mode: 'forbidden' })
    expect(await listLocalModels({ baseUrl: fake.url, token: 't' })).toEqual({
      ok: false,
      reason: 'forbidden_host',
      message: 'The server refused this address (HTTP 403). Use the short name or the IP address, for example http://waldomacmini2:11434.'
    })
  })

  it('hang with a 200 ms timeout: unreachable', async () => {
    fake = await startFakeOllama({ models, mode: 'hang' })
    const result = await listLocalModels({ baseUrl: fake.url, token: 't' }, { timeoutMs: 200 })
    expect(result).toEqual({ ok: false, reason: 'unreachable', message: `No answer from ${fake.url} within 5 seconds.` })
  })

  it('nothing listens: unreachable', async () => {
    fake = await startFakeOllama({ models })
    const url = fake.url
    await fake.close()
    fake = null
    expect(await listLocalModels({ baseUrl: url, token: 't' }, { timeoutMs: 500 })).toMatchObject({ ok: false, reason: 'unreachable' })
  })

  it('garbage: not_ollama', async () => {
    fake = await startFakeOllama({ models, mode: 'garbage' })
    expect(await listLocalModels({ baseUrl: fake.url, token: 't' })).toEqual({ ok: false, reason: 'not_ollama', message: 'This address did not answer like an Ollama server (GET /api/tags).' })
  })

  it('a malformed address is bad_address and makes no request', async () => {
    fake = await startFakeOllama({ models })
    const result = await listLocalModels({ baseUrl: `${fake.url}/v1`, token: 't' })
    expect(result).toEqual({ ok: false, reason: 'bad_address', message: 'The address must look like http://host:port.' })
    expect(fake.requests).toEqual([])
  })
})

describe('fetchTags and showModel', () => {
  it('fetchTags returns the names; showModel reads capabilities, absent means none', async () => {
    fake = await startFakeOllama({ models: [{ name: 'a', capabilities: ['tools'] }] })
    expect(await fetchTags(fake.url, 't')).toEqual({ ok: true, names: ['a'] })
    expect(await showModel(fake.url, 't', 'a')).toEqual({ capabilities: ['tools'] })
    expect(await showModel(fake.url, 't', 'missing')).toBeNull()
  })

  it('an unreadable show answer has no capabilities', async () => {
    const odd: typeof fetch = async () => new Response(JSON.stringify({ details: {} }), { status: 200 })
    expect(await showModel('http://127.0.0.1:1', 't', 'a', { fetch: odd })).toEqual({ capabilities: [] })
  })
})

describe('a redirect is never followed (the request must not leave the address that was typed)', () => {
  let redirector: Server | null = null
  afterEach(async () => {
    await new Promise<void>((resolve) => (redirector ? (redirector.closeAllConnections(), redirector.close(() => resolve())) : resolve()))
    redirector = null
  })
  async function redirectTo(target: string): Promise<string> {
    redirector = createServer((_req, res) => {
      res.writeHead(307, { location: `${target}/api/tags` })
      res.end()
    })
    await new Promise<void>((resolve) => redirector!.listen(0, '127.0.0.1', resolve))
    return `http://127.0.0.1:${(redirector.address() as AddressInfo).port}`
  }

  it('fetchTags and listLocalModels answer unreachable and the other server gets no request', async () => {
    fake = await startFakeOllama({ models })
    const url = await redirectTo(fake.url)
    expect(await fetchTags(url, 'secret-tok')).toMatchObject({ ok: false, reason: 'unreachable' })
    expect(await listLocalModels({ baseUrl: url, token: 'secret-tok' })).toMatchObject({ ok: false, reason: 'unreachable' })
    expect(fake.requests).toEqual([])
  })

  it('showModel answers null and the other server gets no request', async () => {
    fake = await startFakeOllama({ models })
    const url = await redirectTo(fake.url)
    expect(await showModel(url, 'secret-tok', 'test-tools:1b')).toBeNull()
    expect(fake.requests).toEqual([])
  })
})
