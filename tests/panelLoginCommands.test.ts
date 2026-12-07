import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '../src/shared/contracts'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined } }))
vi.mock('../src/main/sessions/singleton', () => ({ sessionManager: () => ({}) }))
vi.mock('../src/main/ipc/registry', () => ({ registerGroup: () => undefined, registerMethod: () => undefined }))
const logged = vi.hoisted(() => [] as unknown[][])
vi.mock('../src/main/platform/log', () => ({ log: (...args: unknown[]) => void logged.push(args) }))

const { panelHandlers } = await import('../src/main/ipc/panel')
const { createExtensionsApi } = await import('../src/main/ipc/extensions')
const { LoginCommandsError } = await import('../src/main/mcp/loginCommands')
const { createRunFiles } = await import('../src/main/setups/runFiles')
const { codexHarness } = await import('./fakes/codexHarness')
const { createHarness, makeAccount } = await import('./fakes/sessionsHarness')
import type { SessionManager } from '../src/main/sessions/manager'
import type { RunFiles } from '../src/main/setups/runFiles'

// Slice 154a (B2, B3): main builds the block and writes the clipboard; the config never reaches the renderer.
const BLOCK = { text: 'CLAUDE_CONFIG_DIR=/d claude mcp login srv\n', secrets: false }
const CFG = { type: 'http', url: 'https://x/mcp', headers: { TenantId: 't1', Company: 'Café' } }

beforeEach(() => {
  logged.length = 0
})

describe('panel.copyLoginCommands (B2.6)', () => {
  const handlers = (manager: object, write: (text: string) => void | Promise<void>) => panelHandlers(() => manager as unknown as SessionManager, write)

  it('writes the block once and answers ok with secrets from the block', async () => {
    const write = vi.fn()
    const loginCommandBlock = vi.fn(() => BLOCK)
    expect(await handlers({ loginCommandBlock }, write).copyLoginCommands('s1', 'srv')).toEqual({ ok: true, secrets: false })
    expect(loginCommandBlock).toHaveBeenCalledWith('s1', 'srv')
    expect(write).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenCalledWith(BLOCK.text)
    expect(await handlers({ loginCommandBlock: () => ({ ...BLOCK, secrets: true }) }, vi.fn()).copyLoginCommands('s1', 'srv')).toEqual({ ok: true, secrets: true })
  })

  it('a write that throws gives the clipboard error', async () => {
    const write = vi.fn(() => {
      throw new Error('no clipboard')
    })
    expect(await handlers({ loginCommandBlock: () => BLOCK }, write).copyLoginCommands('s1', 'srv')).toEqual({ ok: false, error: 'Claunes could not write to the clipboard.' })
  })

  it('a LoginCommandsError becomes its message, nothing is written', async () => {
    const write = vi.fn()
    const manager = {
      loginCommandBlock: () => {
        throw new LoginCommandsError('This server is not in the session\'s setup.')
      }
    }
    expect(await handlers(manager, write).copyLoginCommands('s1', 'srv')).toEqual({ ok: false, error: "This server is not in the session's setup." })
    expect(write).not.toHaveBeenCalled()
  })

  it('a plain error gives the generic text and the log never sees the error text', async () => {
    const manager = {
      loginCommandBlock: () => {
        throw new Error('x-HEADER-VALUE')
      }
    }
    expect(await handlers(manager, vi.fn()).copyLoginCommands('s1', 'srv')).toEqual({ ok: false, error: 'Claunes could not build the login commands.' })
    expect(logged).toHaveLength(1)
    expect(logged[0]!.slice(0, 3)).toEqual(['warn', 'sessions', 'login commands failed'])
    expect(logged[0]![3]).toEqual({ sessionId: 's1' })
    expect(JSON.stringify(logged)).not.toContain('x-HEADER-VALUE')
  })

  it('an invalid id or name is refused by parseId before the manager', async () => {
    const loginCommandBlock = vi.fn(() => BLOCK)
    const h = handlers({ loginCommandBlock }, vi.fn())
    await expect(h.copyLoginCommands('', 'srv')).rejects.toThrow()
    await expect(h.copyLoginCommands('s1', 5 as never)).rejects.toThrow()
    expect(loginCommandBlock).not.toHaveBeenCalled()
  })
})

describe('SessionManager.loginCommandBlock (B2.1 to B2.5)', () => {
  const fakeFiles = (servers: Record<string, unknown> | null | undefined, extra: Partial<RunFiles> = {}): RunFiles => ({
    write: () => ({}),
    remove: () => undefined,
    sweep: () => 0,
    ...(servers === undefined ? {} : { readMcpServers: () => servers }),
    ...extra
  })

  // The Mac block is darwin and linux only: on Windows loginCommandBlock refuses until part 154c (decisions P8 and P11 of slice 154).
  it.skipIf(process.platform === 'win32')('with a process: the block on the session account\'s config dir, the config as the run file holds it', async () => {
    const h = createHarness(undefined, undefined, { runFiles: fakeFiles({ srv: CFG }) })
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
    const block = h.manager.loginCommandBlock(s.id, 'srv')
    expect(block.text).toBe(
      [
        'CLAUDE_CONFIG_DIR=/tmp/claunes-test/accounts/a1/claude claude mcp remove srv --scope user 2>/dev/null',
        "CLAUDE_CONFIG_DIR=/tmp/claunes-test/accounts/a1/claude claude mcp add-json srv - --scope user <<'CLAUNES_MCP_JSON'",
        JSON.stringify(CFG),
        'CLAUNES_MCP_JSON',
        'CLAUDE_CONFIG_DIR=/tmp/claunes-test/accounts/a1/claude claude mcp login srv',
        ''
      ].join('\n')
    )
  })

  it('no process: this session has no process', async () => {
    const h = createHarness(undefined, undefined, { runFiles: fakeFiles({ srv: CFG }) })
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project' })
    expect(() => h.manager.loginCommandBlock(s.id, 'srv')).toThrow('This session has no process, so its servers are not known. Send a message first.')
  })

  it('an unknown name, a run file that is gone and a RunFiles without readMcpServers: not in the setup', async () => {
    for (const files of [fakeFiles({ other: CFG }), fakeFiles(null), fakeFiles(undefined)]) {
      const h = createHarness(undefined, undefined, { runFiles: files })
      const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
      expect(() => h.manager.loginCommandBlock(s.id, 'srv')).toThrow("This server is not in the session's setup.")
    }
  })

  it('an account that is gone: not in the setup', async () => {
    const accounts: Account[] = [makeAccount()]
    const h = createHarness(undefined, accounts, { runFiles: fakeFiles({ srv: CFG }) })
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
    accounts.length = 0
    expect(() => h.manager.loginCommandBlock(s.id, 'srv')).toThrow("This server is not in the session's setup.")
  })

  it('a Codex session: Claude sessions only', async () => {
    const h = codexHarness({ extra: { runFiles: fakeFiles({ srv: CFG }) } })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project' })
    expect(() => h.manager.loginCommandBlock(s.id, 'srv')).toThrow('Copy login commands works for Claude sessions only.')
  })
})

describe('extensions.copyLoginCommands (B3)', () => {
  let home: string
  let accounts: Account[]
  const acct = (over: Partial<Account> = {}): Account => ({ id: 'acc-1', label: 'Test-Acc', configDir: '', lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt: '2026-11-06T00:00:00.000Z', deletedAt: null, ...over })
  const written: string[] = []
  const api = () => createExtensionsApi({ getAccount: (id) => accounts.find((a) => a.id === id), env: { CLAUNES_HOME: home }, plugins: {} as never, writeClipboard: (text) => void written.push(text) })

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'claunes-login-ext-'))
    accounts = [acct({ configDir: join(home, 'accounts', 'acc-1', 'claude') })]
    written.length = 0
  })
  afterEach(() => rmSync(home, { recursive: true, force: true }))

  // The Mac block is darwin and linux only: on Windows loginCommandBlock refuses until part 154c (decisions P8 and P11 of slice 154).
  it.skipIf(process.platform === 'win32')('an account server with headers: the block on the account\'s config dir, secrets from the config', async () => {
    await api().addMcpServer('acc-1', { name: 'srv', transport: 'http', url: 'https://x/mcp', headers: { TenantId: 't1', 'X-Api-Key': 'k' } })
    expect(await api().copyLoginCommands('acc-1', 'srv')).toEqual({ ok: true, secrets: true })
    const dir = accounts[0]!.configDir
    expect(written).toHaveLength(1)
    expect(written[0]).toContain(`CLAUDE_CONFIG_DIR=${dir} claude mcp login srv\n`)
    expect(written[0]).toContain('"headers":{"TenantId":"t1","X-Api-Key":"k"}')
    await api().addMcpServer('acc-1', { name: 'plain', transport: 'http', url: 'https://x/mcp', headers: { TenantId: 't1' } })
    expect(await api().copyLoginCommands('acc-1', 'plain')).toEqual({ ok: true, secrets: false })
  })

  it('an unknown name: not on this account; nothing is written', async () => {
    expect(await api().copyLoginCommands('acc-1', 'nope')).toEqual({ ok: false, error: 'This server is not on this account.' })
    expect(await api().copyLoginCommands('acc-1', '__proto__')).toEqual({ ok: false, error: 'This server is not on this account.' })
    expect(written).toEqual([])
  })

  it('an unknown or deleted account, and an invalid id', async () => {
    expect(await api().copyLoginCommands('nope', 'srv')).toEqual({ ok: false, error: 'This account no longer exists.' })
    expect(await api().copyLoginCommands('../x', 'srv')).toEqual({ ok: false, error: 'Invalid account id.' })
    expect(written).toEqual([])
  })

  it.skipIf(process.platform === 'win32')('an unexpected error gives the generic text and the log never sees the error text', async () => {
    await api().addMcpServer('acc-1', { name: 'srv', transport: 'http', url: 'https://x/mcp', headers: { TenantId: 'x-HEADER-VALUE' } })
    const broken = createExtensionsApi({
      getAccount: (id) => accounts.find((a) => a.id === id),
      env: { CLAUNES_HOME: home },
      plugins: {} as never,
      writeClipboard: () => undefined
    })
    // A config dir that cannot be turned into text makes the block builder throw a plain TypeError.
    accounts[0] = { ...accounts[0]!, configDir: Symbol('not-a-path') as never }
    logged.length = 0 // the add above logged its own line
    expect(await broken.copyLoginCommands('acc-1', 'srv')).toEqual({ ok: false, error: 'Claunes could not build the login commands.' })
    expect(logged).toHaveLength(1)
    expect(logged[0]!.slice(0, 3)).toEqual(['warn', 'mcp', 'login commands failed'])
    expect(logged[0]![3]).toEqual({ accountId: 'acc-1' })
    expect(JSON.stringify(logged)).not.toContain('x-HEADER-VALUE')
  })

  it('a stdio server has no login', async () => {
    await api().addMcpServer('acc-1', { name: 'tool', transport: 'stdio', command: 'npx', args: ['x'] })
    expect(await api().copyLoginCommands('acc-1', 'tool')).toEqual({ ok: false, error: 'Only an http or sse server has a login.' })
  })

  // The Mac block is darwin and linux only: on Windows loginCommandBlock refuses until part 154c (decisions P8 and P11 of slice 154).
  it.skipIf(process.platform === 'win32')('a failing clipboard gives the clipboard error', async () => {
    await api().addMcpServer('acc-1', { name: 'srv', transport: 'http', url: 'https://x/mcp' })
    const failing = createExtensionsApi({
      getAccount: (id) => accounts.find((a) => a.id === id),
      env: { CLAUNES_HOME: home },
      plugins: {} as never,
      writeClipboard: () => {
        throw new Error('x')
      }
    })
    expect(await failing.copyLoginCommands('acc-1', 'srv')).toEqual({ ok: false, error: 'Claunes could not write to the clipboard.' })
  })
})

describe('a real RunFiles feeds the manager', () => {
  // The Mac block is darwin and linux only: on Windows loginCommandBlock refuses until part 154c (decisions P8 and P11 of slice 154).
  it.skipIf(process.platform === 'win32')('the session\'s own mcp.json is the source (B4 through B2)', async () => {
    const runRoot = mkdtempSync(join(tmpdir(), 'claunes-login-run-'))
    try {
      const runFiles = createRunFiles({ root: join(runRoot, 'run') })
      const h = createHarness(undefined, undefined, { runFiles })
      const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
      runFiles.write(s.id, { mcpServers: { srv: CFG } })
      expect(h.manager.loginCommandBlock(s.id, 'srv').text).toContain(JSON.stringify(CFG))
    } finally {
      rmSync(runRoot, { recursive: true, force: true })
    }
  })
})
