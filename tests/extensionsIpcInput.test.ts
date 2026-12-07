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
/** Slice 19c: a stand-in for the plugin service; it records the account it was given and starts nothing. */
let pluginCalls: { method: string; configDir: string; args: unknown[] }[]
const pluginsStub = new Proxy({}, { get: (_t, method: string) => async (acct: Account, ...args: unknown[]) => (pluginCalls.push({ method, configDir: acct.configDir, args }), []) }) as never
const api = () => createExtensionsApi({ getAccount: (id) => accounts.find((a) => a.id === id), env: { CLAUNES_HOME: home }, plugins: pluginsStub })
const server = { name: 'tool', transport: 'stdio' as const, command: 'npx', args: ['x'] }

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'claunes-ext-ipc-'))
  accounts = [account({ configDir: join(home, 'accounts', 'acc-1', 'claude') }), account({ id: 'acc-gone', deletedAt: '2026-11-06T01:00:00.000Z' })]
  pluginCalls = []
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

describe('the surface', () => {
  it('has the MCP methods, the plugin methods (19c) and no login: Authenticate is a follow-up (decision 113)', () => {
    expect(Object.keys(api()).sort()).toEqual(['addMarketplace', 'addMcpServer', 'availablePlugins', 'configurePlugin', 'copyLoginCommands', 'installPlugin', 'marketplaces', 'mcpServers', 'pluginOptions', 'plugins', 'removeMcpServer', 'uninstallPlugin'])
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

// Slice 19c: the plugin methods take the same untrusted ids; only a live account's own config dir reaches the service.
describe('the plugin methods', () => {
  /** [api method, service method it reaches, call] */
  const calls: [string, string, (id: unknown) => Promise<unknown>][] = [
    ['plugins', 'plugins', (id) => api().plugins(id as never)],
    ['marketplaces', 'marketplaces', (id) => api().marketplaces(id as never)],
    ['addMarketplace', 'addMarketplace', (id) => api().addMarketplace(id as never, 'owner/repo')],
    ['availablePlugins', 'available', (id) => api().availablePlugins(id as never)],
    ['installPlugin', 'install', (id) => api().installPlugin(id as never, 'p@m')],
    ['uninstallPlugin', 'uninstall', (id) => api().uninstallPlugin(id as never, 'p@m')],
    ['pluginOptions', 'options', (id) => api().pluginOptions(id as never, 'p@m')],
    ['configurePlugin', 'configure', (id) => api().configurePlugin(id as never, 'p@m', { a: 'b' })]
  ]

  it.each(calls)('%s refuses a bad, unknown or deleted account id and never reaches the service', async (_name, _service, call) => {
    for (const id of [undefined, null, 5, '', '../acc-1', '/Users/x/.claude', '~/.claude', '.claude', 'acc 1', { id: 'acc-1' }, 'nope', 'acc-gone']) await expect(call(id), JSON.stringify(id) ?? 'undefined').rejects.toThrow()
    expect(pluginCalls).toEqual([])
    expect(readdirSync(home)).toEqual([])
  })

  it.each(calls)('%s hands the service the config dir of the live account, never one from the renderer', async (_name, service, call) => {
    await call('acc-1')
    expect(pluginCalls.map((c) => [c.method, c.configDir])).toEqual([[service, join(home, 'accounts', 'acc-1', 'claude')]])
  })

  it('refuses a plugin id, a marketplace source or a sha256 of the wrong type before the service', async () => {
    for (const id of [undefined, null, 5, {}, ['p@m']]) {
      await expect(api().installPlugin('acc-1', id as never)).rejects.toThrow()
      await expect(api().uninstallPlugin('acc-1', id as never)).rejects.toThrow()
      await expect(api().pluginOptions('acc-1', id as never)).rejects.toThrow()
      await expect(api().addMarketplace('acc-1', id as never)).rejects.toThrow()
    }
    await expect(api().installPlugin('acc-1', 'p@m', 5 as never)).rejects.toThrow()
    await expect(api().configurePlugin('acc-1', 'p@m', 'x' as never)).rejects.toThrow()
    expect(pluginCalls).toEqual([])
  })
})
