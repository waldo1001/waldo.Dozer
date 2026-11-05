import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { Profile } from '../src/shared/contracts'
import { TERMINAL_SOURCE_ID, createMcpApi } from '../src/main/mcp/service'
import { McpSyncError, syncServer } from '../src/main/mcp/sync'

const root = mkdtempSync(join(tmpdir(), 'mcp-source-only-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

function profile(id: string, name: string, servers: Record<string, unknown>, extra: Partial<Profile> = {}): Profile {
  const configDir = join(root, id, 'claude')
  mkdirSync(configDir, { recursive: true })
  writeFileSync(join(configDir, '.claude.json'), JSON.stringify({ mcpServers: servers }))
  return { id, name, configDir, ...extra } as Profile
}

const terminal = profile('term', '~/.claude', { git: { command: 'git' } }, { isDefault: true, sessionsAllowed: false })
const testD = profile('test-d', 'Test-D', {})
const terminalFile = join(root, 'terminal.claude.json')
writeFileSync(terminalFile, JSON.stringify({ mcpServers: { git: { command: 'git' } } }))

function api(runs: string[][]) {
  return createMcpApi({
    listProfiles: async () => [terminal, testD],
    terminalFile,
    cli: { run: async (args) => (runs.push(args), { code: 0, stdout: '', stderr: '' }) },
    envFor: (p) => ({ CLAUDE_CONFIG_DIR: p.configDir })
  })
}

describe('MCP and a source-only profile (decision 60)', () => {
  it('stays a drift source and a sync source', async () => {
    const runs: string[][] = []
    const drift = await api(runs).drift()
    expect(drift.find((d) => d.name === 'git')?.presentIn).toContain('term')
    const results = await api(runs).syncDetailed('git', 'term', ['test-d'])
    expect(results).toEqual([{ profileId: 'test-d', ok: true, message: 'added' }])
    expect(runs).toHaveLength(1)
  })

  it('refuses it as a sync target and runs no command', async () => {
    const runs: string[][] = []
    await expect(api(runs).syncDetailed('git', TERMINAL_SOURCE_ID, ['term'])).rejects.toThrow(/source-only.*MCP/s)
    await expect(api(runs).sync('git', TERMINAL_SOURCE_ID, ['term'])).rejects.toThrow(/source-only/)
    await expect(api(runs).syncDetailed('git', TERMINAL_SOURCE_ID, ['test-d', 'term'])).rejects.toThrow(/source-only/)
    expect(runs).toHaveLength(0)
  })

  it('syncServer itself refuses it too, as the last line of defence', async () => {
    const runs: string[][] = []
    const deps = { cli: { run: async (args: string[]) => (runs.push(args), { code: 0, stdout: '', stderr: '' }) }, envFor: () => ({}) }
    await expect(syncServer('git', { configFile: terminalFile }, [{ profile: terminal }], deps)).rejects.toThrow(McpSyncError)
    expect(runs).toHaveLength(0)
  })
})
