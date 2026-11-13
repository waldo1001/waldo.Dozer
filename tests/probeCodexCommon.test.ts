import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkCodexScratch, codexWhere, maskEmail } from '../scripts/probe-codex-common'

const FIXTURE = join(process.cwd(), 'scripts', 'probe-codex-mcp-fixture.mjs')

describe('probe-codex-common', () => {
  let tmp: string
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-probe-codex-test-')))
  })
  afterEach(() => rmSync(tmp, { recursive: true, force: true }))

  it('checkCodexScratch refuses the real .codex, a folder that contains it, and accepts an empty folder strictly inside the scratch root', () => {
    const fakeHome = join(tmp, 'h')
    const where = { scratchRoots: [tmp], real: [join(fakeHome, '.codex')] }
    mkdirSync(join(fakeHome, '.codex', 'x'), { recursive: true })
    expect(() => checkCodexScratch(join(fakeHome, '.codex', 'x'), where)).toThrow(/overlaps/)
    expect(() => checkCodexScratch(fakeHome, where)).toThrow(/overlaps/)
    const empty = join(tmp, 'scratch')
    mkdirSync(empty)
    expect(checkCodexScratch(empty, where)).toBe(empty)
  })

  it('codexWhere().real holds ~/.codex', () => {
    expect(codexWhere().real).toContain(join(homedir(), '.codex'))
  })

  it('maskEmail keeps the first letter and the domain', () => {
    expect(maskEmail('waldo@example.com')).toBe('w***@example.com')
    expect(maskEmail('x')).toBe('***')
  })

  it('the MCP fixture answers initialize, tools/list and tools/call and records the secret hash', async () => {
    const dir = join(tmp, 'fx')
    mkdirSync(dir)
    const child = spawn(process.execPath, [FIXTURE, dir], { env: { FX_SECRET: 's3cret', PATH: process.env['PATH'] ?? '', ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'pipe', 'inherit'] })
    const lines: Array<Record<string, any>> = []
    let buffer = ''
    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString()
      let index: number
      while ((index = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 1)
        if (line.trim()) lines.push(JSON.parse(line))
      }
    })
    const ask = async (message: object, id: number): Promise<Record<string, any>> => {
      child.stdin.write(JSON.stringify(message) + '\n')
      for (let i = 0; i < 200; i += 1) {
        const hit = lines.find((l) => l['id'] === id)
        if (hit) return hit
        await new Promise((r) => setTimeout(r, 25))
      }
      throw new Error(`no answer for ${id}`)
    }
    try {
      const init = await ask({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } } }, 1)
      expect(init['result'].protocolVersion).toBe('2025-03-26')
      expect(init['result'].serverInfo).toEqual({ name: 'fx', version: '1' })
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
      const list = await ask({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, 2)
      expect(list['result'].tools).toHaveLength(1)
      expect(list['result'].tools[0].name).toBe('fx_echo')
      const call = await ask({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'fx_echo', arguments: { text: 'hello' } } }, 3)
      expect(JSON.stringify(call['result'])).toContain('hello')
      const started = JSON.parse(readFileSync(join(dir, 'fx-started.json'), 'utf8'))
      expect(started).toEqual({ secretSha256: createHash('sha256').update('s3cret').digest('hex') })
      expect(existsSync(join(dir, 'fx-started.json'))).toBe(true)
    } finally {
      child.kill()
    }
  })
})
