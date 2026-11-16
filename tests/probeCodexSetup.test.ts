import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SETUP_CHECK_IDS, SETUP_ONLY_USAGE, describeElicitation, elicitationAnswer, longInstructions, parseSetupOnly, probeSkillFile, redactSecrets } from '../scripts/probe-codex-setup'

const FIXTURE = join(process.cwd(), 'scripts', 'probe-codex-mcp-http-fixture.mjs')
const USAGE = 'usage: --only takes ids X-1 to X-10, comma separated'

describe('probe-codex-setup: ids and parseSetupOnly', () => {
  it('has ten ids, X-1 to X-10 in order', () => {
    expect(SETUP_CHECK_IDS).toHaveLength(10)
    expect([...SETUP_CHECK_IDS]).toEqual(Array.from({ length: 10 }, (_, i) => `X-${i + 1}`))
    expect(SETUP_ONLY_USAGE).toBe(USAGE)
  })

  it('parseSetupOnly sorts ascending and drops duplicates', () => {
    expect(parseSetupOnly('X-10,X-2,X-2')).toEqual(['X-2', 'X-10'])
  })

  it('parseSetupOnly throws the usage line for an unknown id, an empty list and an S id', () => {
    expect(() => parseSetupOnly('X-11')).toThrow(USAGE)
    expect(() => parseSetupOnly('')).toThrow(USAGE)
    expect(() => parseSetupOnly('S-1')).toThrow(USAGE)
  })
})

describe('probe-codex-setup: the files and answers it writes', () => {
  it('probeSkillFile starts with the front matter of probe-skill and holds SKILLWORD-71', () => {
    const file = probeSkillFile()
    expect(file.startsWith('---\nname: probe-skill\n')).toBe(true)
    expect(file).toContain('allowed-tools: Read')
    expect(file).toContain('SKILLWORD-71')
  })

  it('longInstructions is longer than 40,960 bytes and ends with the long code word line', () => {
    const text = longInstructions()
    expect(Buffer.byteLength(text)).toBeGreaterThan(40_960)
    expect(text.endsWith('The long code word is LONGWORD-71.')).toBe(true)
    expect(text.startsWith('Filler line.\n')).toBe(true)
  })

  it('elicitationAnswer accepts with empty content or declines with none', () => {
    expect(elicitationAnswer(true)).toEqual({ action: 'accept', content: {}, _meta: null })
    const no = elicitationAnswer(false)
    expect(no.action).toBe('decline')
    expect(no.content).toBeNull()
    expect(no._meta).toBeNull()
  })
})

describe('probe-codex-setup: describeElicitation', () => {
  it('prints the message, mode, schema, the keys of _meta (never their values) and serverName, cut as B2.4 says', () => {
    const line = describeElicitation({ message: 'm'.repeat(300), mode: 'form', requestedSchema: { type: 'object', pad: 'p'.repeat(400) }, _meta: { zeta: 'SECRET-VALUE', alpha: 1 }, serverName: 'fx', threadId: 't' })
    expect(line).toContain(`"${'m'.repeat(200)}..."`)
    expect(line).not.toContain('m'.repeat(201))
    expect(line).toContain('mode "form"')
    expect(line).toContain('_meta keys [alpha, zeta]')
    expect(line).not.toContain('SECRET-VALUE')
    expect(line).toContain('serverName "fx"')
    expect(line).not.toContain('p'.repeat(301))
  })
})

describe('probe-codex-setup: redactSecrets', () => {
  it('replaces the fixture key and the fx secret wherever they occur, so a printed line never holds them', () => {
    const secrets = [
      { value: 'abc123key', label: '<key>' },
      { value: 'sssecret', label: '<secret>' }
    ]
    const line = 'error: header X-Probe-Key: abc123key was sent, abc123key again, env FX_SECRET=sssecret'
    const out = redactSecrets(line, secrets)
    expect(out).toBe('error: header X-Probe-Key: <key> was sent, <key> again, env FX_SECRET=<secret>')
    expect(redactSecrets('nothing here', secrets)).toBe('nothing here')
    expect(redactSecrets('x', [{ value: '', label: '<key>' }])).toBe('x')
  })
})

describe('probe-codex-mcp-http-fixture', () => {
  let child: ChildProcess | undefined
  let dir = ''
  afterEach(() => {
    child?.kill()
    child = undefined
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  const post = (port: number, body: unknown, key?: string): Promise<{ status: number; body: string; type: string }> =>
    new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { 'X-Probe-Key': key } : {}) } }, (res) => {
        let data = ''
        res.setEncoding('utf8')
        res.on('data', (c) => (data += c))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: data, type: String(res.headers['content-type'] ?? '') }))
      })
      req.on('error', reject)
      req.end(typeof body === 'string' ? body : JSON.stringify(body))
    })
  const get = (port: number): Promise<number> =>
    new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path: '/mcp', method: 'GET' }, (res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      })
      req.on('error', reject)
      req.end()
    })
  const until = async (test: () => boolean, ms = 10_000): Promise<void> => {
    const end = Date.now() + ms
    while (!test() && Date.now() < end) await new Promise((r) => setTimeout(r, 50))
  }

  it('listens on a system port, answers 401 without the key and the tools with it, logs without the key, stops on stdin close', async () => {
    dir = mkdtempSync(join(tmpdir(), 'claunes-fxh-'))
    child = spawn(process.execPath, [FIXTURE, dir], { env: { FXH_KEY: 'k1', PATH: process.env['PATH'] ?? '', ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'ignore', 'inherit'] })
    const exited = new Promise<number | null>((resolve) => child?.once('exit', (code) => resolve(code)))
    await until(() => existsSync(join(dir, 'fxh-port.json')))
    const { port } = JSON.parse(readFileSync(join(dir, 'fxh-port.json'), 'utf8')) as { port: number }
    expect(port).toBeGreaterThan(0)

    const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }
    const denied = await post(port, init)
    expect(denied.status).toBe(401)
    expect(denied.body).toBe('')

    const ok = await post(port, init, 'k1')
    expect(ok.status).toBe(200)
    expect(ok.type).toContain('application/json')
    expect(JSON.parse(ok.body).result.serverInfo.name).toBe('fxh')

    const note = await post(port, { jsonrpc: '2.0', method: 'notifications/initialized' }, 'k1')
    expect(note.status).toBe(202)
    expect(note.body).toBe('')

    const list = JSON.parse((await post(port, { jsonrpc: '2.0', id: 2, method: 'tools/list' }, 'k1')).body)
    expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual(['fx_http_echo'])

    const call = JSON.parse((await post(port, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'fx_http_echo', arguments: { text: 'hi' } } }, 'k1')).body)
    expect(call.result.content).toEqual([{ type: 'text', text: 'hi' }])

    const unknown = JSON.parse((await post(port, { jsonrpc: '2.0', id: 4, method: 'nope' }, 'k1')).body)
    expect(unknown.error.code).toBe(-32601)
    expect(await get(port)).toBe(405)

    // A body that is not JSON-RPC with a string method (not JSON, a batch, ping) is -32601, never 202.
    for (const body of ['this is not json', JSON.stringify([{ jsonrpc: '2.0', id: 5, method: 'ping' }]), { jsonrpc: '2.0', id: 6, method: 'ping' }]) {
      const answer = await post(port, body, 'k1')
      expect(answer.status).toBe(200)
      expect(JSON.parse(answer.body).error.code).toBe(-32601)
    }

    const raw = readFileSync(join(dir, 'fxh-calls.json'), 'utf8')
    const lines = raw.split('\n').filter(Boolean).map((l) => JSON.parse(l) as { method: string; keyOk: boolean })
    expect(lines[0]).toEqual({ method: 'initialize', keyOk: false })
    expect(lines.filter((l) => l.keyOk).length).toBeGreaterThanOrEqual(5)
    expect(raw).not.toContain('k1')

    child.stdin?.end()
    expect(await exited).toBe(0)
  })
})
