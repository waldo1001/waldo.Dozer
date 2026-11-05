import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { Profile } from '../src/shared/contracts'
import { TERMINAL_SOURCE_ID, createMcpApi } from '../src/main/mcp/service'

const root = mkdtempSync(join(tmpdir(), 'mcp-service-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

function profile(id: string, name: string, servers?: Record<string, unknown>): Profile {
  const configDir = join(root, id, 'claude')
  mkdirSync(configDir, { recursive: true })
  if (servers) writeFileSync(join(configDir, '.claude.json'), JSON.stringify({ mcpServers: servers }))
  return { id, name, configDir } as Profile
}

const terminalFile = join(root, 'terminal.claude.json')
writeFileSync(terminalFile, JSON.stringify({ mcpServers: { git: { command: 'git' }, notion: { command: 'n', env: { NOTION_TOKEN: 'abc' } } } }))

const testD = profile('test-d', 'Test-D', {})
const testA = profile('a', 'Test-A', { git: { command: 'git' } })
const testB = profile('b', 'Test-B')

function api(overrides: { runs?: string[][] } = {}) {
  const runs = overrides.runs ?? []
  return createMcpApi({
    listProfiles: async () => [testD, testA, testB],
    terminalFile,
    cli: {
      async run(args) {
        runs.push(args)
        return { code: 0, stdout: '', stderr: '' }
      }
    },
    envFor: (p) => ({ CLAUDE_CONFIG_DIR: p.configDir })
  })
}

describe('createMcpApi', () => {
  it('drift covers all profiles plus the terminal source', async () => {
    const drift = await api().drift()
    expect(drift).toEqual([
      { name: 'git', presentIn: ['a', TERMINAL_SOURCE_ID], missingIn: ['test-d', 'b'], hasSecrets: false },
      { name: 'notion', presentIn: [TERMINAL_SOURCE_ID], missingIn: ['test-d', 'a', 'b'], hasSecrets: true }
    ])
  })
  it('sources lists profiles and the terminal file', async () => {
    const sources = await api().sources()
    expect(sources.map((s) => s.id)).toEqual(['test-d', 'a', 'b', TERMINAL_SOURCE_ID])
    expect(sources.at(-1)).toMatchObject({ kind: 'terminal', label: 'terminal (~/.claude.json)' })
  })
  it('an unreadable source is left out of drift instead of being reported as empty', async () => {
    const broken = profile('broken', 'Test-Broken')
    writeFileSync(join(broken.configDir, '.claude.json'), '{ no')
    const drift = await createMcpApi({
      listProfiles: async () => [testA, broken],
      terminalFile,
      cli: { run: async () => ({ code: 0, stdout: '', stderr: '' }) },
      envFor: () => ({})
    }).drift()
    expect(drift.every((d) => !d.missingIn.includes('broken') && !d.presentIn.includes('broken'))).toBe(true)
  })
  it('syncDetailed copies from the terminal source into a profile', async () => {
    const runs: string[][] = []
    const results = await api({ runs }).syncDetailed('notion', TERMINAL_SOURCE_ID, ['b'])
    expect(results).toEqual([{ profileId: 'b', ok: true, message: 'added' }])
    expect(runs[0]?.slice(0, 3)).toEqual(['mcp', 'add-json', 'notion'])
  })
  it('sync throws naming the failed profile when a target refuses, without values', async () => {
    await expect(api().sync('git', TERMINAL_SOURCE_ID, ['a'])).rejects.toThrow(/Test-A/)
  })
  it('validates its arguments: unknown ids, terminal as target, source as target, empty target list, bad name', async () => {
    const a = api()
    await expect(a.syncDetailed('git', 'nope', ['b'])).rejects.toThrow()
    await expect(a.syncDetailed('git', 'a', ['nope'])).rejects.toThrow()
    await expect(a.syncDetailed('git', 'a', [TERMINAL_SOURCE_ID])).rejects.toThrow()
    await expect(a.syncDetailed('git', 'a', ['a'])).rejects.toThrow()
    await expect(a.syncDetailed('git', 'a', [])).rejects.toThrow()
    await expect(a.syncDetailed('--scope', 'a', ['b'])).rejects.toThrow()
    await expect(a.syncDetailed(42 as unknown as string, 'a', ['b'])).rejects.toThrow()
    await expect(a.syncDetailed('git', 'a', 'b' as unknown as string[])).rejects.toThrow()
  })
})
