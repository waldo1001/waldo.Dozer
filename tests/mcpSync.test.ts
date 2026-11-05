import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Profile } from '../src/shared/contracts'
import { McpSyncError, isValidServerName, syncServer } from '../src/main/mcp/sync'

const root = mkdtempSync(join(tmpdir(), 'mcp-sync-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const SERVER = { command: 'notion-mcp', args: ['--stdio'], env: { NOTION_TOKEN: 'secret-value-123' } }

function profile(id: string, servers?: Record<string, unknown>): Profile {
  const configDir = join(root, id, 'claude')
  mkdirSync(configDir, { recursive: true })
  if (servers) writeFileSync(join(configDir, '.claude.json'), JSON.stringify({ mcpServers: servers }))
  return { id, name: `Test-${id}`, configDir } as Profile
}

interface Call {
  args: string[]
  configDir: string | undefined
}

function fakeCli(exitCodes: Record<string, number> = {}, stderr = '') {
  const calls: Call[] = []
  return {
    calls,
    cli: {
      async run(args: string[], env: Record<string, string>) {
        calls.push({ args, configDir: env['CLAUDE_CONFIG_DIR'] })
        const code = exitCodes[env['CLAUDE_CONFIG_DIR'] ?? ''] ?? 0
        return { code, stdout: '', stderr: code === 0 ? '' : stderr }
      }
    }
  }
}

let from: { configFile: string }
beforeEach(() => {
  const source = profile('src', { notion: SERVER })
  from = { configFile: join(source.configDir, '.claude.json') }
})

describe('syncServer', () => {
  it('runs add-json with the server JSON and the target env, once per target', async () => {
    const a = profile('a')
    const b = profile('b', { other: { command: 'x' } })
    const { cli, calls } = fakeCli()
    const results = await syncServer('notion', from, [{ profile: a }, { profile: b }], { cli, envFor: (p) => ({ CLAUDE_CONFIG_DIR: p.configDir }) })

    expect(results).toEqual([
      { profileId: 'a', ok: true, message: 'added' },
      { profileId: 'b', ok: true, message: 'added' }
    ])
    expect(calls).toHaveLength(2)
    expect(calls[0]?.configDir).toBe(a.configDir)
    expect(calls[1]?.configDir).toBe(b.configDir)
    const args = calls[0]!.args
    expect(args.slice(0, 3)).toEqual(['mcp', 'add-json', 'notion'])
    expect(JSON.parse(args[3]!)).toEqual(SERVER)
    expect(args.slice(4)).toEqual(['--scope', 'user'])
  })

  it('skips a target that already has the server (no overwrite)', async () => {
    const has = profile('has', { notion: { command: 'old' } })
    const lacks = profile('lacks')
    const { cli, calls } = fakeCli()
    const results = await syncServer('notion', from, [{ profile: has }, { profile: lacks }], { cli, envFor: (p) => ({ CLAUDE_CONFIG_DIR: p.configDir }) })

    expect(results[0]).toMatchObject({ profileId: 'has', ok: false })
    expect(results[1]).toMatchObject({ profileId: 'lacks', ok: true })
    expect(calls.map((c) => c.configDir)).toEqual([lacks.configDir])
  })

  it('reports a failed exit and keeps going; the message never carries the secret', async () => {
    const bad = profile('bad')
    const good = profile('good')
    const { cli, calls } = fakeCli({ [bad.configDir]: 1 }, 'Error: invalid config for NOTION_TOKEN=secret-value-123\nmore')
    const results = await syncServer('notion', from, [{ profile: bad }, { profile: good }], { cli, envFor: (p) => ({ CLAUDE_CONFIG_DIR: p.configDir }) })

    expect(results[0]?.ok).toBe(false)
    expect(results[0]?.message).toContain('exit 1')
    expect(JSON.stringify(results)).not.toContain('secret-value-123')
    expect(results[1]).toMatchObject({ profileId: 'good', ok: true })
    expect(calls).toHaveLength(2)
  })

  it('reports an unreadable target config instead of overwriting it', async () => {
    const broken = profile('broken')
    writeFileSync(join(broken.configDir, '.claude.json'), '{ not json')
    const { cli, calls } = fakeCli()
    const results = await syncServer('notion', from, [{ profile: broken }], { cli, envFor: () => ({}) })
    expect(results[0]).toMatchObject({ profileId: 'broken', ok: false })
    expect(calls).toHaveLength(0)
  })

  it('throws McpSyncError when the source lacks the server, and runs nothing', async () => {
    const t = profile('t')
    const { cli, calls } = fakeCli()
    await expect(syncServer('missing', from, [{ profile: t }], { cli, envFor: () => ({}) })).rejects.toThrow(McpSyncError)
    expect(calls).toHaveLength(0)
  })

  it('refuses a server name that could be read as a flag', async () => {
    const t = profile('t')
    const { cli, calls } = fakeCli()
    await expect(syncServer('--scope', from, [{ profile: t }], { cli, envFor: () => ({}) })).rejects.toThrow(McpSyncError)
    expect(calls).toHaveLength(0)
  })
})

describe('isValidServerName', () => {
  it('accepts normal names and rejects flags and empties', () => {
    expect(isValidServerName('notion')).toBe(true)
    expect(isValidServerName('my-server_2.x')).toBe(true)
    expect(isValidServerName('-x')).toBe(false)
    expect(isValidServerName('')).toBe(false)
    expect(isValidServerName('a b')).toBe(false)
  })
})
