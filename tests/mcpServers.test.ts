import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { listMcpServers, readMcpServerConfigs } from '../src/main/mcp/servers'

let home: string
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'claunes-mcp-'))
  mkdirSync(join(home, '.claude'), { recursive: true })
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const write = (rel: string, mcpServers: unknown) => writeFileSync(join(home, rel), JSON.stringify({ projects: { '/x': {} }, mcpServers }))

describe('listMcpServers (decision 63)', () => {
  it('lists names, source file, transport and hasSecrets from both files, never values', () => {
    write('.claude.json', {
      files: { command: 'npx', args: ['-y', 'files-server'] },
      github: { type: 'http', url: 'https://example.invalid/mcp', headers: { Authorization: 'Bearer SECRET-VALUE-1' } },
      events: { type: 'sse', url: 'https://example.invalid/sse' },
      odd: { type: 'websocket', url: 'wss://example.invalid' }
    })
    write('.claude/.claude.json', { local: { type: 'stdio', command: 'node', env: { API_TOKEN: 'SECRET-VALUE-2' } } })
    const list = listMcpServers(home)
    expect(list).toEqual([
      { name: 'events', source: '~/.claude.json', transport: 'sse', hasSecrets: false },
      { name: 'files', source: '~/.claude.json', transport: 'stdio', hasSecrets: false },
      { name: 'github', source: '~/.claude.json', transport: 'http', hasSecrets: true },
      { name: 'local', source: '~/.claude/.claude.json', transport: 'stdio', hasSecrets: true },
      { name: 'odd', source: '~/.claude.json', transport: 'other', hasSecrets: false }
    ])
    expect(JSON.stringify(list)).not.toContain('SECRET-VALUE')
    expect(JSON.stringify(list)).not.toContain('example.invalid')
  })

  it('a name in both files is listed once, from ~/.claude.json', () => {
    write('.claude.json', { dup: { command: 'a' } })
    write('.claude/.claude.json', { dup: { command: 'b' } })
    expect(listMcpServers(home)).toEqual([{ name: 'dup', source: '~/.claude.json', transport: 'stdio', hasSecrets: false }])
  })

  it('missing files mean no servers; an unreadable file is skipped without hiding the other', () => {
    expect(listMcpServers(home)).toEqual([])
    writeFileSync(join(home, '.claude.json'), '{ not json')
    write('.claude/.claude.json', { ok: { command: 'x' } })
    expect(listMcpServers(home).map((s) => s.name)).toEqual(['ok'])
  })
})

describe('readMcpServerConfigs (for slice 14b)', () => {
  it('returns the configs of the requested names only, first file wins, unknown names are left out', () => {
    write('.claude.json', { a: { command: 'one' }, b: { command: 'two' } })
    write('.claude/.claude.json', { a: { command: 'shadowed' }, c: { command: 'three' } })
    expect(readMcpServerConfigs(['a', 'c', 'missing'], home)).toEqual({ a: { command: 'one' }, c: { command: 'three' } })
    expect(readMcpServerConfigs([], home)).toEqual({})
  })
})
