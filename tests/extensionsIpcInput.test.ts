import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '../src/shared/contracts'

vi.mock('../src/main/ipc/registry', () => ({ registerGroup: () => undefined }))
vi.mock('../src/main/platform/log', () => ({ log: () => undefined }))

const { createExtensionsApi } = await import('../src/main/ipc/extensions')

// Slice 19b: the renderer is untrusted. Only an AccountId reaches a path, and only the account's own folder is written.
let home: string
let accounts: Account[]
const account = (over: Partial<Account> = {}): Account => ({ id: 'acc-1', label: 'Test-Acc', configDir: '', lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt: '2026-11-06T00:00:00.000Z', deletedAt: null, ...over })
const api = () => createExtensionsApi({ getAccount: (id) => accounts.find((a) => a.id === id), env: { CLAUNES_HOME: home } })
const server = { name: 'tool', transport: 'stdio' as const, command: 'npx', args: ['x'] }

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'claunes-ext-ipc-'))
  accounts = [account(), account({ id: 'acc-gone', deletedAt: '2026-11-06T01:00:00.000Z' })]
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

describe('the surface', () => {
  it('has the three MCP methods and no login: Authenticate is a follow-up (decision 112)', () => {
    expect(Object.keys(api()).sort()).toEqual(['addMcpServer', 'mcpServers', 'removeMcpServer'])
  })

  it('the group is reachable over IPC', async () => {
    const { API_GROUPS, isApiChannel } = await import('../src/shared/ipc')
    expect(API_GROUPS).toContain('extensions')
    expect(isApiChannel('extensions:addMcpServer')).toBe(true)
  })
})

describe('the account id (renderer input is untrusted)', () => {
  const badIds: unknown[] = [undefined, null, 5, '', 'x'.repeat(201), '../acc-1', 'acc-1/../acc-2', '/Users/x/.claude', '~/.claude', '.claude', 'acc 1', { id: 'acc-1' }, ['acc-1']]
  it.each(badIds.map((id) => [JSON.stringify(id) ?? 'undefined', id]))('refuses %s on every method', async (_label, id) => {
    await expect(api().mcpServers(id as never)).rejects.toThrow()
    await expect(api().addMcpServer(id as never, server)).rejects.toThrow()
    await expect(api().removeMcpServer(id as never, 'tool')).rejects.toThrow()
    expect(readdirSync(home)).toEqual([])
  })

  it('refuses an unknown and a deleted account and writes nothing', async () => {
    await expect(api().addMcpServer('nope', server)).rejects.toThrow(/no longer exists|unknown/i)
    await expect(api().addMcpServer('acc-gone', server)).rejects.toThrow(/no longer exists|unknown/i)
    await expect(api().mcpServers('acc-gone')).rejects.toThrow()
    await expect(api().removeMcpServer('acc-gone', 'tool')).rejects.toThrow()
    expect(readdirSync(home)).toEqual([])
  })

  it('there is no way to name ~/.claude: only the account folder under CLAUNES_HOME is ever written', async () => {
    // A config dir, a path or a file name in the payload or the id changes nothing: the file is derived from the id of a live account.
    await expect(api().addMcpServer('acc-1', { ...server, configDir: '/Users/x/.claude', path: '/Users/x/.claude/x.json' } as never)).resolves.toHaveLength(1)
    expect(existsSync(join(home, 'accounts', 'acc-1', 'mcp-servers.json'))).toBe(true)
    expect(JSON.parse(readFileSync(join(home, 'accounts', 'acc-1', 'mcp-servers.json'), 'utf8'))).toEqual({ tool: { type: 'stdio', command: 'npx', args: ['x'] } })
    expect(readdirSync(home)).toEqual(['accounts'])
    expect(readdirSync(join(home, 'accounts'))).toEqual(['acc-1'])
  })
})

describe('the server input', () => {
  const bad: unknown[] = [undefined, null, 'x', 5, [], { name: 'x' }, { ...server, transport: 'other' }, { ...server, name: '../x' }, { name: 'u', transport: 'http', url: 'https://tok@host.invalid' }]
  it.each(bad.map((input) => [JSON.stringify(input) ?? 'undefined', input]))('refuses %s', async (_label, input) => {
    await expect(api().addMcpServer('acc-1', input as never)).rejects.toThrow()
    expect(readdirSync(home)).toEqual([])
  })

  it('removeMcpServer needs a text name the account has', async () => {
    await api().addMcpServer('acc-1', server)
    for (const name of [undefined, null, 5, '', 'nope', {}]) await expect(api().removeMcpServer('acc-1', name as never)).rejects.toThrow()
    expect(await api().mcpServers('acc-1')).toHaveLength(1)
  })
})

describe('round trip', () => {
  it('add, list, remove, with facts only', async () => {
    const a = api()
    expect(await a.mcpServers('acc-1')).toEqual([])
    const afterAdd = await a.addMcpServer('acc-1', { ...server, env: { API_TOKEN: 'FAKE-SECRET-19b' } })
    expect(afterAdd).toEqual([{ name: 'tool', source: 'this account', transport: 'stdio', hasSecrets: true }])
    expect(JSON.stringify(await a.mcpServers('acc-1'))).not.toContain('FAKE-SECRET-19b')
    expect(await a.removeMcpServer('acc-1', 'tool')).toEqual([])
  })

  it('servers of one account are not visible on another', async () => {
    accounts.push(account({ id: 'acc-2' }))
    await api().addMcpServer('acc-1', server)
    expect(await api().mcpServers('acc-2')).toEqual([])
  })
})
