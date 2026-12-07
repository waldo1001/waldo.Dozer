import { mkdtempSync, readFileSync, readdirSync, statSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRunFiles } from '../src/main/setups/runFiles'

// Decision 80: the files that carry a session's secrets instead of its command line.
let root: string
const mode = (path: string): number => statSync(path).mode & 0o777

beforeEach(() => {
  root = join(mkdtempSync(join(tmpdir(), 'claunes-runfiles-')), 'run')
})
afterEach(() => undefined)

describe('RunFiles.write', () => {
  it('writes settings.json and mcp.json with mode 0600 inside a 0700 folder under run/<id>', () => {
    const files = createRunFiles({ root })
    const paths = files.write('s1', { settings: { env: { A: '1' } }, mcpServers: { x: { type: 'stdio', command: 'x', env: { T: 'FAKE-SECRET-1' } } } })
    expect(paths.settings).toBe(join(root, 's1', 'settings.json'))
    expect(paths.mcpConfig).toBe(join(root, 's1', 'mcp.json'))
    if (process.platform !== 'win32') expect(mode(root)).toBe(0o700) // Unix file modes do not exist on Windows
    if (process.platform !== 'win32') expect(mode(join(root, 's1'))).toBe(0o700) // Unix file modes do not exist on Windows
    if (process.platform !== 'win32') expect(mode(paths.settings!)).toBe(0o600) // Unix file modes do not exist on Windows
    if (process.platform !== 'win32') expect(mode(paths.mcpConfig!)).toBe(0o600) // Unix file modes do not exist on Windows
    expect(JSON.parse(readFileSync(paths.settings!, 'utf8'))).toEqual({ env: { A: '1' } })
    expect(JSON.parse(readFileSync(paths.mcpConfig!, 'utf8'))).toEqual({ mcpServers: { x: { type: 'stdio', command: 'x', env: { T: 'FAKE-SECRET-1' } } } })
  })

  it('stays 0700/0600 under a loose umask and over a folder that already existed with wider rights', () => {
    const previous = process.umask(0o000)
    try {
      mkdirSync(join(root, 's1'), { recursive: true, mode: 0o755 })
      writeFileSync(join(root, 's1', 'settings.json'), 'old', { mode: 0o644 })
      const paths = createRunFiles({ root }).write('s1', { settings: { a: 1 } })
      if (process.platform !== 'win32') expect(mode(root)).toBe(0o700) // Unix file modes do not exist on Windows
      if (process.platform !== 'win32') expect(mode(join(root, 's1'))).toBe(0o700) // Unix file modes do not exist on Windows
      if (process.platform !== 'win32') expect(mode(paths.settings!)).toBe(0o600) // Unix file modes do not exist on Windows
      expect(readFileSync(paths.settings!, 'utf8')).toBe('{"a":1}')
    } finally {
      process.umask(previous)
    }
  })

  it('writes no file for empty or missing content', () => {
    const paths = createRunFiles({ root }).write('s1', { settings: {}, mcpServers: {} })
    expect(paths).toEqual({})
    expect(readdirSync(join(root, 's1'))).toEqual(['owner'])
  })

  it('replaces the files of an earlier run of the same id (a resume)', () => {
    const files = createRunFiles({ root })
    files.write('s1', { settings: { a: 1 }, mcpServers: { x: { type: 'stdio', command: 'x' } } })
    const paths = files.write('s1', { settings: { b: 2 } })
    expect(paths.mcpConfig).toBeUndefined()
    expect(readdirSync(join(root, 's1')).sort()).toEqual(['owner', 'settings.json'])
    expect(JSON.parse(readFileSync(paths.settings!, 'utf8'))).toEqual({ b: 2 })
  })

  it('refuses an id that could leave the run folder', () => {
    const files = createRunFiles({ root })
    for (const id of ['', '../x', 'a/b', '.', '..', 'a b']) expect(() => files.write(id, { settings: { a: 1 } })).toThrow(/plain identifier/)
  })
})

describe('RunFiles.readMcpServers (slice 154a, B4)', () => {
  it('returns the mcpServers of the run file; null for an unknown id, an unsafe id, a missing file and unreadable JSON', () => {
    const files = createRunFiles({ root })
    const servers = { a: { type: 'http', url: 'u' } }
    files.write('s1', { mcpServers: servers })
    expect(files.readMcpServers?.('s1')).toEqual(servers)
    expect(files.readMcpServers?.('unknown')).toBeNull()
    expect(files.readMcpServers?.('../x')).toBeNull()
    files.write('s2', { settings: { env: { A: '1' } } }) // no mcp.json
    expect(files.readMcpServers?.('s2')).toBeNull()
    files.write('s3', { mcpServers: servers })
    writeFileSync(join(root, 's3', 'mcp.json'), '{not json')
    expect(files.readMcpServers?.('s3')).toBeNull()
    writeFileSync(join(root, 's3', 'mcp.json'), '[1]')
    expect(files.readMcpServers?.('s3')).toBeNull()
  })
})

describe('RunFiles.remove', () => {
  it('deletes the folder of one run and leaves the others', () => {
    const files = createRunFiles({ root })
    files.write('s1', { settings: { a: 1 } })
    files.write('s2', { settings: { a: 1 } })
    files.remove('s1')
    expect(existsSync(join(root, 's1'))).toBe(false)
    expect(existsSync(join(root, 's2', 'settings.json'))).toBe(true)
  })

  it('is quiet about a folder that is not there and about a bad id', () => {
    const files = createRunFiles({ root })
    expect(() => files.remove('nothing')).not.toThrow()
    expect(() => files.remove('../escape')).not.toThrow()
  })
})

describe('RunFiles.sweep (app start)', () => {
  it('removes the folders of apps that are gone and of this pid, keeps those of a running other app', () => {
    const alive = new Set([200])
    const old = createRunFiles({ root, pid: 100, isAlive: (pid) => alive.has(pid) })
    old.write('gone', { settings: { a: 1 } })
    createRunFiles({ root, pid: 200, isAlive: (pid) => alive.has(pid) }).write('other-app', { settings: { a: 1 } })
    createRunFiles({ root, pid: 300, isAlive: (pid) => alive.has(pid) }).write('mine-before', { settings: { a: 1 } })
    const me = createRunFiles({ root, pid: 300, isAlive: (pid) => alive.has(pid) })
    expect(me.sweep()).toBe(2)
    expect(readdirSync(root)).toEqual(['other-app'])
  })

  it('removes a folder without an owner file', () => {
    mkdirSync(join(root, 'stray'), { recursive: true })
    writeFileSync(join(root, 'stray', 'settings.json'), '{}')
    expect(createRunFiles({ root, pid: 1, isAlive: () => false }).sweep()).toBe(1)
    expect(readdirSync(root)).toEqual([])
  })

  it('does nothing when there is no run folder yet', () => {
    expect(createRunFiles({ root }).sweep()).toBe(0)
    expect(existsSync(root)).toBe(false)
  })
})
