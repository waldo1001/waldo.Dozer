import { createVerify, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { appJwt, installationToken } from '../scripts/lib/appToken.mjs'

// A key pair made for this run; no real App key is ever read.
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } })
const part = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString())

describe('appJwt', () => {
  it('is an RS256 JWT of the app that expires within 10 minutes', () => {
    const now = 1_800_000_000
    const [head, body, signature] = appJwt('12345', privateKey, now).split('.') as [string, string, string]
    expect(part(head)).toEqual({ alg: 'RS256', typ: 'JWT' })
    const claims = part(body)
    expect(claims.iss).toBe('12345')
    expect(claims.exp - claims.iat).toBeLessThanOrEqual(600)
    expect(claims.exp).toBe(now + 540)
    expect(createVerify('RSA-SHA256').update(`${head}.${body}`).verify(publicKey, signature, 'base64url')).toBe(true)
  })
})

describe('installationToken', () => {
  it('narrows the token to this repository and the two permissions', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response(JSON.stringify(init.method === 'POST' ? { token: 'tok-fake' } : { id: 77 }), { status: init.method === 'POST' ? 201 : 200 })
    }) as unknown as typeof fetch
    await expect(installationToken('jwt-fake', 'waldo1001/waldo.Dozer', fetchImpl)).resolves.toBe('tok-fake')
    expect(calls.map((c) => [c.init.method ?? 'GET', c.url])).toEqual([
      ['GET', 'https://api.github.com/repos/waldo1001/waldo.Dozer/installation'],
      ['POST', 'https://api.github.com/app/installations/77/access_tokens']
    ])
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual({ repositories: ['waldo.Dozer'], permissions: { contents: 'write', pull_requests: 'write' } })
    for (const c of calls) expect(new Headers(c.init.headers).get('authorization')).toBe('Bearer jwt-fake')
  })

  it('fails on a refused call with the status only', async () => {
    const fetchImpl = (async () => new Response('secret body', { status: 401 })) as unknown as typeof fetch
    await expect(installationToken('jwt-fake', 'o/r', fetchImpl)).rejects.toThrow(/^GitHub refused the installation lookup: 401$/)
  })
})
