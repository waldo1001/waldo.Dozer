import { describe, expect, it, vi } from 'vitest'
import { resultSuccess, systemInit } from './fakes/fakeSdk'
import { TEST_SOURCE_DIR, createHarness, flush, makeAccount, makeProfile, mcpServersOf, settingsOf, testSetupDir } from './fakes/sessionsHarness'
import type { SessionSummary } from '../src/shared/contracts'

const start = (h: ReturnType<typeof createHarness>, profileId = 'p1', over: Record<string, unknown> = {}) =>
  h.manager.start({ profileId, projectPath: '/tmp/project', firstMessage: 'hello', ...over })

const stored = (over: Partial<SessionSummary> = {}): SessionSummary => ({
  id: 'old-1', profileId: 'p1', accountId: 'a1', projectPath: '/tmp/project', title: 'Old', titleSource: 'first_message', origin: 'claunes', status: 'interrupted',
  waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-11-05T09:00:00.000Z', endedAt: null, turns: 1, ...over
})

describe('start: the profile setup is injected (decision 63)', () => {
  it('passes the account config dir, the setup plugin, the setting sources and the memory switch', async () => {
    const h = createHarness([makeProfile({ sharedItems: ['skills', 'agents', 'commands', 'CLAUDE.md'] })])
    await start(h)
    const o = h.runs[0]!.options
    expect(o.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a1/claude')
    expect(o.env?.['CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD']).toBe('1')
    expect(o.settingSources).toEqual(['project', 'local'])
    expect(o.plugins).toEqual([{ type: 'local', path: testSetupDir('p1') }])
    expect(o.additionalDirectories).toEqual([testSetupDir('p1')])
    expect(h.prepared).toEqual(['p1'])
  })

  it('passes the shared settings and merges the telemetry override over them', async () => {
    const h = createHarness([makeProfile({ sharedItems: ['settings.json'], telemetryEnabled: false })])
    h.files[`${TEST_SOURCE_DIR}/settings.json`] = { outputStyle: 'Explanatory', env: { KEEP: '1' } }
    await start(h)
    expect(settingsOf(h.runs[0]!.options)).toEqual({ outputStyle: 'Explanatory', env: { KEEP: '1', CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
  })

  it('passes the selected MCP servers read by name', async () => {
    const h = createHarness([makeProfile({ mcpServerNames: ['alpha', 'beta'] })])
    h.mcp['alpha'] = { type: 'stdio', command: 'a' }
    h.mcp['beta'] = { type: 'http', url: 'https://b' }
    h.mcp['not-selected'] = { type: 'stdio', command: 'c' }
    await start(h)
    expect(mcpServersOf(h.runs[0]!.options)).toEqual({ alpha: { type: 'stdio', command: 'a' }, beta: { type: 'http', url: 'https://b' } })
  })

  it('never lets a credential of the app process into the child env', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-leak')
    vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', 'tok-leak')
    try {
      const h = createHarness([makeProfile({ sharedItems: ['CLAUDE.md', 'settings.json'] })])
      h.files[`${TEST_SOURCE_DIR}/settings.json`] = { apiKeyHelper: '/bin/leak', env: { ANTHROPIC_API_KEY: 'sk-from-settings' } }
      await start(h)
      const o = h.runs[0]!.options
      expect(JSON.stringify(o)).not.toMatch(/sk-leak|tok-leak|sk-from-settings|\/bin\/leak/)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('two profiles on one account run at once: same CLAUDE_CONFIG_DIR, different setups', async () => {
    const h = createHarness([
      makeProfile({ id: 'p1', sharedItems: ['skills'], mcpServerNames: ['alpha'] }),
      makeProfile({ id: 'p2', name: 'Test-Two', sharedItems: ['CLAUDE.md'] })
    ])
    h.mcp['alpha'] = { type: 'stdio', command: 'a' }
    const s1 = await start(h, 'p1')
    const s2 = await start(h, 'p2')
    expect(h.manager.list().filter((s) => s.status === 'working').map((s) => s.id).sort()).toEqual([s1.id, s2.id].sort())
    const [a, b] = [h.runs[0]!.options, h.runs[1]!.options]
    expect(a.env?.['CLAUDE_CONFIG_DIR']).toBe(b.env?.['CLAUDE_CONFIG_DIR'])
    expect(a.plugins).toEqual([{ type: 'local', path: testSetupDir('p1') }])
    expect(b.plugins).toEqual([{ type: 'local', path: testSetupDir('p2') }])
    expect(Object.keys((mcpServersOf(a) ?? {}) as object)).toEqual(['alpha'])
    expect(mcpServersOf(b)).toBeUndefined()
    expect(a.additionalDirectories).toBeUndefined()
    expect(b.additionalDirectories).toEqual([testSetupDir('p2')])
  })

  it('refuses invalid shared settings with a clear message and starts nothing', async () => {
    const h = createHarness([makeProfile({ sharedItems: ['settings.json'] })])
    h.files[`${TEST_SOURCE_DIR}/settings.json`] = new SyntaxError('Unexpected end of JSON input')
    await expect(start(h)).rejects.toThrow(/settings\.json.*not valid JSON/)
    expect(h.runs).toHaveLength(0)
    expect(h.manager.list()).toHaveLength(0)
  })
})

describe('accounts', () => {
  it('records the account on the summary and in the repository', async () => {
    const h = createHarness()
    const s = await start(h)
    expect(s.accountId).toBe('a1')
    expect(h.repository.get(s.id)?.accountId).toBe('a1')
    expect(h.summaries(s.id).at(-1)?.accountId).toBe('a1')
  })

  it('refuses a profile without an account, before any process or summary exists', async () => {
    const h = createHarness([makeProfile({ accountId: null })])
    await expect(start(h)).rejects.toThrow(/has no account/)
    expect(h.runs).toHaveLength(0)
    expect(h.manager.list()).toHaveLength(0)
  })

  it('refuses a profile whose account is deleted or unknown', async () => {
    for (const accounts of [[makeAccount({ deletedAt: '2026-11-05T11:00:00.000Z' })], []]) {
      const h = createHarness([makeProfile()], accounts)
      await expect(start(h)).rejects.toThrow(/no longer exists/)
      expect(h.runs).toHaveLength(0)
    }
  })

  it('refuses to resume a stored session when its account is gone', async () => {
    const h = createHarness([makeProfile()], [])
    h.repository.upsert(stored())
    await expect(h.manager.send('old-1', 'continue')).rejects.toThrow(/no longer exists/)
    expect(h.runs).toHaveLength(0)
  })
})

describe('resume runs under the session account (the transcript lives only there)', () => {
  const two = [makeAccount(), makeAccount({ id: 'a2', label: 'Other', configDir: '/tmp/claunes-test/accounts/a2/claude' })]

  it('send on a stored session uses its accountId even when the profile moved to another account', async () => {
    const h = createHarness([makeProfile({ accountId: 'a2' })], two)
    h.repository.upsert(stored({ accountId: 'a1' }))
    await h.manager.send('old-1', 'continue')
    const o = h.runs[0]!.options
    expect(o.resume).toBe('old-1')
    expect(o.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a1/claude')
    expect(h.manager.list()[0]!.accountId).toBe('a1')
  })

  it('a stored session from before accounts (no accountId) falls back to the profile account', async () => {
    const h = createHarness([makeProfile({ accountId: 'a2' })], two)
    const { accountId: _drop, ...old } = stored()
    h.repository.upsert(old)
    await h.manager.send('old-1', 'continue')
    expect(h.runs[0]!.options.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a2/claude')
  })

  it('start with resumeSessionId prefers the stored session account, then the request account, then the profile account', async () => {
    const id = '11111111-1111-4111-8111-111111111111'
    const fromRequest = createHarness([makeProfile({ accountId: 'a1' })], two)
    await start(fromRequest, 'p1', { resumeSessionId: id, accountId: 'a2' })
    expect(fromRequest.runs[0]!.options.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a2/claude')
    expect(fromRequest.runs[0]!.options.resume).toBe(id)

    const fromStore = createHarness([makeProfile({ accountId: 'a1' })], two)
    fromStore.repository.upsert(stored({ id, accountId: 'a2', status: 'done' }))
    await start(fromStore, 'p1', { resumeSessionId: id })
    expect(fromStore.runs[0]!.options.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a2/claude')

    const fromProfile = createHarness([makeProfile({ accountId: 'a1' })], two)
    await start(fromProfile, 'p1', { resumeSessionId: id })
    expect(fromProfile.runs[0]!.options.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a1/claude')
  })

  it('a deleted profile resumes on the account alone, with a notice: no setup, plugins, servers, memory or telemetry', async () => {
    const h = createHarness([makeProfile()])
    h.repository.upsert(stored())
    h.profiles.splice(0, h.profiles.length) // the profile was deleted
    await h.manager.send('old-1', 'continue')
    const o = h.runs[0]!.options
    expect(o.resume).toBe('old-1')
    expect(o.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a1/claude')
    expect(o.plugins).toBeUndefined()
    expect(mcpServersOf(o)).toBeUndefined()
    expect(o.additionalDirectories).toBeUndefined()
    expect(Object.keys(o.env ?? {})).not.toContain('CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD')
    expect(o.settingSources).toEqual(['project', 'local'])
    expect(settingsOf(o)).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
    expect(h.prepared).toEqual([])
    expect(h.events('old-1').some((e) => e.type === 'notice' && /profile of this session was deleted/.test(e.text))).toBe(true)
  })

  it('a NEW session of a deleted profile is an error, not a bare start', async () => {
    const h = createHarness([])
    await expect(start(h)).rejects.toThrow(/Unknown profile/)
    expect(h.runs).toHaveLength(0)
  })

  it('send after done resumes under the same account and setup', async () => {
    const h = createHarness([makeProfile({ sharedItems: ['skills'] })])
    const s = await start(h)
    h.runs[0]!.emit(systemInit(s.id))
    h.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    await h.manager.markDone(s.id)
    await h.manager.send(s.id, 'again')
    expect(h.runs[1]!.options.resume).toBe(s.id)
    expect(h.runs[1]!.options.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a1/claude')
    expect(h.runs[1]!.options.plugins).toEqual([{ type: 'local', path: testSetupDir('p1') }])
  })
})

describe('servers added to the account (slice 19b, decision 112)', () => {
  const accountServers = { acct: { type: 'stdio', command: 'acct-tool', env: { ACCT_TOKEN: 'FAKE-SECRET-ACCT' } } }

  it('reach every profile of the account in the run file, selected servers or not, and stay out of the argv', async () => {
    const h = createHarness(
      [makeProfile({ id: 'p1', mcpServerNames: ['alpha'] }), makeProfile({ id: 'p2', name: 'Test-Two', mcpServerNames: [] })],
      [makeAccount()],
      { readAccountMcpServers: (accountId: string) => (accountId === 'a1' ? accountServers : {}) }
    )
    h.mcp['alpha'] = { type: 'stdio', command: 'a' }
    await start(h, 'p1')
    await start(h, 'p2')
    expect(mcpServersOf(h.runs[0]!.options)).toEqual({ alpha: { type: 'stdio', command: 'a' }, ...accountServers })
    expect(mcpServersOf(h.runs[1]!.options)).toEqual(accountServers)
    expect(JSON.stringify(h.runs.map((r) => ({ ...r.options, env: undefined })))).not.toContain('FAKE-SECRET-ACCT')
  })

  it('another account does not get them', async () => {
    const two = [makeAccount(), makeAccount({ id: 'a2', label: 'Test-Other', configDir: '/tmp/claunes-test/accounts/a2/claude' })]
    const h = createHarness([makeProfile({ id: 'p2', accountId: 'a2' })], two, { readAccountMcpServers: (accountId: string) => (accountId === 'a1' ? accountServers : {}) })
    await start(h, 'p2')
    expect(mcpServersOf(h.runs[0]!.options)).toBeUndefined()
  })

  it('a corrupt file: the session starts without them and the log says why', async () => {
    const h = createHarness([makeProfile()], [makeAccount()], {
      readAccountMcpServers: () => {
        throw new Error('The MCP servers file of this account (mcp-servers.json) is not valid JSON.')
      }
    })
    h.mcp['x'] = { type: 'stdio', command: 'x' }
    const session = await start(h)
    expect(h.runs).toHaveLength(1)
    expect(mcpServersOf(h.runs[0]!.options)).toBeUndefined()
    expect(h.events(session.id).some((e) => e.type === 'notice' && e.level === 'warning' && /mcp-servers\.json/.test(e.text))).toBe(true)
  })

  it('a bare resume of a deleted profile gets none either', async () => {
    const h = createHarness([makeProfile()], [makeAccount()], { readAccountMcpServers: () => accountServers })
    h.repository.upsert(stored())
    h.profiles.splice(0, h.profiles.length)
    await h.manager.send('old-1', 'continue')
    expect(mcpServersOf(h.runs[0]!.options)).toBeUndefined()
  })
})
