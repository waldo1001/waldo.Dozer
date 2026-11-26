import { describe, expect, it } from 'vitest'
import { sessionSetupContent, SetupSettingsError, type SetupContentInput } from '../src/main/setups/options'
import type { SharedItem } from '../src/shared/contracts'

const SOURCE = '/fixture/source'
const SETUP = '/fixture/home/profiles/p1/setup'
const ACCOUNT = { id: 'a1', configDir: '/fixture/home/accounts/a1/claude' }
const ALL: SharedItem[] = ['skills', 'agents', 'commands', 'CLAUDE.md', 'plugins', 'settings.json']

const slash = (p: string): string => p.replaceAll(String.fromCharCode(92), '/')

interface Files {
  [path: string]: unknown
}

function input(over: Partial<SetupContentInput> & { files?: Files; sharedItems?: SharedItem[]; telemetry?: boolean; mcpServerNames?: string[]; existing?: string[]; warnings?: string[] } = {}): SetupContentInput {
  const files: Files = over.files ?? {}
  const existing = new Set(over.existing ?? [])
  return {
    profile: { id: 'p1', sharedItems: over.sharedItems ?? ALL, telemetryEnabled: over.telemetry ?? true, mcpServerNames: over.mcpServerNames ?? [] },
    account: ACCOUNT,
    sourceDir: SOURCE,
    setupDir: SETUP,
    base: { PATH: '/usr/bin', HOME: '/home/x', ANTHROPIC_API_KEY: 'sk-leak', CLAUDE_CODE_OAUTH_TOKEN: 'tok-leak' },
    readJson: (raw) => {
      const path = slash(raw) // fixtures are keyed with '/', Windows joins with backslashes
      if (!(path in files)) return undefined
      const value = files[path]
      if (value instanceof Error) throw value
      return value
    },
    exists: (path) => existing.has(slash(path)),
    mcpConfigs: over.mcpConfigs ?? (() => ({})),
    warn: over.warn ?? ((message) => over.warnings?.push(message)),
    ...(over.loginShellPath ? { loginShellPath: over.loginShellPath } : {})
  }
}

describe('sessionSetupContent: env', () => {
  it('uses the ACCOUNT config dir and the scrubbed env, never the credentials of the process', () => {
    const o = sessionSetupContent(input({ sharedItems: [], loginShellPath: '/opt/bin:/usr/bin' }))
    expect(o.env?.['CLAUDE_CONFIG_DIR']).toBe(ACCOUNT.configDir)
    expect(o.env?.['PATH']).toBe('/opt/bin:/usr/bin')
    const keys = Object.keys(o.env ?? {})
    expect(keys).not.toContain('ANTHROPIC_API_KEY')
    expect(keys).not.toContain('CLAUDE_CODE_OAUTH_TOKEN')
    expect(keys.filter((k) => k.startsWith('CLAUDE_CODE_'))).toEqual([])
  })

  it('sets the memory switch only when CLAUDE.md is shared, and nothing else of CLAUDE_CODE_', () => {
    const on = sessionSetupContent(input({ sharedItems: ['CLAUDE.md'] }))
    expect(on.env?.['CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD']).toBe('1')
    expect(Object.keys(on.env ?? {}).filter((k) => k.startsWith('CLAUDE_CODE_'))).toEqual(['CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD'])
    const off = sessionSetupContent(input({ sharedItems: ['skills'] }))
    expect(Object.keys(off.env ?? {})).not.toContain('CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD')
  })

  it('two profiles on one account: same CLAUDE_CONFIG_DIR, different setups', () => {
    const a = sessionSetupContent({ ...input({ sharedItems: ['skills'] }), profile: { id: 'p1', sharedItems: ['skills'], telemetryEnabled: true, mcpServerNames: ['x'] }, setupDir: '/s/p1/setup', mcpConfigs: (n) => Object.fromEntries(n.map((k) => [k, { type: 'stdio', command: k }])) })
    const b = sessionSetupContent({ ...input({ sharedItems: ['CLAUDE.md'] }), profile: { id: 'p2', sharedItems: ['CLAUDE.md'], telemetryEnabled: true, mcpServerNames: [] }, setupDir: '/s/p2/setup' })
    expect(a.env?.['CLAUDE_CONFIG_DIR']).toBe(b.env?.['CLAUDE_CONFIG_DIR'])
    expect(a.plugins).toEqual([{ type: 'local', path: '/s/p1/setup' }])
    expect(b.plugins).toEqual([{ type: 'local', path: '/s/p2/setup' }])
    expect(Object.keys(a.mcpServers ?? {})).toEqual(['x'])
    expect(b.mcpServers).toEqual({})
    expect(a.additionalDirectories).toBeUndefined()
    expect(b.additionalDirectories).toEqual(['/s/p2/setup'])
  })
})

describe('sessionSetupContent: sources, memory, plugins', () => {
  it('never reads the account user settings: only project and local', () => {
    expect(sessionSetupContent(input()).settingSources).toEqual(['project', 'local'])
  })

  it('always passes the setup folder as a local plugin first', () => {
    expect(sessionSetupContent(input({ sharedItems: [] })).plugins).toEqual([{ type: 'local', path: SETUP }])
  })

  it('adds the setup folder as an additional directory only with CLAUDE.md', () => {
    expect(sessionSetupContent(input({ sharedItems: ['CLAUDE.md'] })).additionalDirectories).toEqual([SETUP])
    expect(sessionSetupContent(input({ sharedItems: ['skills', 'agents', 'commands'] })).additionalDirectories).toBeUndefined()
  })

  it('passes enabled installed plugins by installPath when plugins are shared', () => {
    const files: Files = {
      [`${SOURCE}/settings.json`]: { enabledPlugins: { 'a@m': true, 'b@m': false, 'c@m': true, 'd@m': true } },
      [`${SOURCE}/plugins/installed_plugins.json`]: {
        version: 2,
        plugins: {
          'a@m': [{ scope: 'user', installPath: '/p/a' }],
          'b@m': [{ scope: 'user', installPath: '/p/b' }],
          'c@m': [{ scope: 'project', installPath: '/p/c-project' }, { scope: 'user', installPath: '/p/c' }]
          // d@m is enabled but not installed
        }
      }
    }
    const o = sessionSetupContent(input({ files, existing: ['/p/a', '/p/b', '/p/c', '/p/c-project'] }))
    expect(o.plugins).toEqual([
      { type: 'local', path: SETUP },
      { type: 'local', path: '/p/a' },
      { type: 'local', path: '/p/c' }
    ])
  })

  it('skips an installPath that is gone, with a warning', () => {
    const warnings: string[] = []
    const files: Files = {
      [`${SOURCE}/settings.json`]: { enabledPlugins: { 'a@m': true } },
      [`${SOURCE}/plugins/installed_plugins.json`]: { plugins: { 'a@m': [{ scope: 'user', installPath: '/p/gone' }] } }
    }
    const o = sessionSetupContent(input({ files, existing: [], warnings }))
    expect(o.plugins).toEqual([{ type: 'local', path: SETUP }])
    expect(warnings.join('\n')).toMatch(/a@m/)
  })

  it('passes no marketplace plugin when plugins are not shared', () => {
    const files: Files = {
      [`${SOURCE}/settings.json`]: { enabledPlugins: { 'a@m': true } },
      [`${SOURCE}/plugins/installed_plugins.json`]: { plugins: { 'a@m': [{ scope: 'user', installPath: '/p/a' }] } }
    }
    const o = sessionSetupContent(input({ sharedItems: ['settings.json'], files, existing: ['/p/a'] }))
    expect(o.plugins).toEqual([{ type: 'local', path: SETUP }])
  })

  it('reads the enabled plugins from the source settings even when settings.json itself is not shared', () => {
    const files: Files = {
      [`${SOURCE}/settings.json`]: { enabledPlugins: { 'a@m': true } },
      [`${SOURCE}/plugins/installed_plugins.json`]: { plugins: { 'a@m': [{ scope: 'user', installPath: '/p/a' }] } }
    }
    const o = sessionSetupContent(input({ sharedItems: ['plugins'], files, existing: ['/p/a'] }))
    expect(o.plugins).toEqual([{ type: 'local', path: SETUP }, { type: 'local', path: '/p/a' }])
    expect(o.settings).toEqual({})
  })

  it('tolerates an unreadable installed_plugins.json: a warning and no marketplace plugins', () => {
    const warnings: string[] = []
    const files: Files = {
      [`${SOURCE}/settings.json`]: { enabledPlugins: { 'a@m': true } },
      [`${SOURCE}/plugins/installed_plugins.json`]: new SyntaxError('Unexpected token')
    }
    const o = sessionSetupContent(input({ files, warnings }))
    expect(o.plugins).toEqual([{ type: 'local', path: SETUP }])
    expect(warnings.length).toBeGreaterThan(0)
  })
})

describe('sessionSetupContent: settings', () => {
  it('is an empty object when settings.json is not shared (the account file is not a source)', () => {
    const files: Files = { [`${SOURCE}/settings.json`]: { outputStyle: 'Explanatory' } }
    expect(sessionSetupContent(input({ sharedItems: ['skills'], files })).settings).toEqual({})
  })

  it('carries the shared file content, including the output style', () => {
    const files: Files = { [`${SOURCE}/settings.json`]: { outputStyle: 'Explanatory', permissions: { deny: ['WebFetch'] }, env: { FOO: '1' } } }
    expect(sessionSetupContent(input({ files })).settings).toEqual({ outputStyle: 'Explanatory', permissions: { deny: ['WebFetch'] }, env: { FOO: '1' } })
  })

  it('is {} when settings.json is shared but the source has none', () => {
    expect(sessionSetupContent(input()).settings).toEqual({})
  })

  it('merges the telemetry override over shared env without losing other keys', () => {
    const files: Files = { [`${SOURCE}/settings.json`]: { env: { CLAUDE_CODE_ENABLE_TELEMETRY: '1', OTEL_X: 'y' }, hooks: { Stop: [] } } }
    const o = sessionSetupContent(input({ files, telemetry: false }))
    expect(o.settings).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0', OTEL_X: 'y' }, hooks: { Stop: [] } })
  })

  it('applies the telemetry override even when settings are not shared, and leaves the shared value alone when telemetry is on', () => {
    expect(sessionSetupContent(input({ sharedItems: [], telemetry: false })).settings).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
    const files: Files = { [`${SOURCE}/settings.json`]: { env: { CLAUDE_CODE_ENABLE_TELEMETRY: '1' } } }
    expect(sessionSetupContent(input({ files, telemetry: true })).settings).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '1' } })
  })

  it('does not mutate what readJson returned', () => {
    const shared = { env: { A: '1' } }
    const files: Files = { [`${SOURCE}/settings.json`]: shared }
    sessionSetupContent(input({ files, telemetry: false }))
    expect(shared).toEqual({ env: { A: '1' } })
  })

  it('refuses to start on invalid JSON, saying which file', () => {
    const files: Files = { [`${SOURCE}/settings.json`]: new SyntaxError('Unexpected token }') }
    expect(() => sessionSetupContent(input({ files }))).toThrow(SetupSettingsError)
    expect(() => sessionSetupContent(input({ files }))).toThrow(/settings\.json.*not valid JSON/)
  })

  it('refuses settings that are not a JSON object', () => {
    const files: Files = { [`${SOURCE}/settings.json`]: ['nope'] }
    expect(() => sessionSetupContent(input({ files }))).toThrow(/settings\.json.*object/)
  })

  it('keeps credentials out: apiKeyHelper and credential env entries are dropped, plugin and marketplace keys too', () => {
    const files: Files = {
      [`${SOURCE}/settings.json`]: {
        apiKeyHelper: '/bin/leak',
        enabledPlugins: { 'a@m': true },
        extraKnownMarketplaces: { m: {} },
        env: { ANTHROPIC_API_KEY: 'sk', ANTHROPIC_AUTH_TOKEN: 't', CLAUDE_CODE_USE_BEDROCK: '1', KEEP: 'yes' },
        outputStyle: 'Explanatory'
      }
    }
    const settings = sessionSetupContent(input({ files })).settings as Record<string, unknown>
    expect(settings).toEqual({ env: { KEEP: 'yes' }, outputStyle: 'Explanatory' })
  })
})

describe('sessionSetupContent: MCP', () => {
  it('passes the selected servers read by name, in memory', () => {
    const asked: string[][] = []
    const o = sessionSetupContent(
      input({
        mcpServerNames: ['one', 'two'],
        mcpConfigs: (names) => {
          asked.push(names)
          return { one: { type: 'stdio', command: 'x' }, two: { type: 'http', url: 'https://x' } }
        }
      })
    )
    expect(asked).toEqual([['one', 'two']])
    expect(o.mcpServers).toEqual({ one: { type: 'stdio', command: 'x' }, two: { type: 'http', url: 'https://x' } })
  })

  it('passes nothing when none are selected, without asking the reader', () => {
    let called = false
    const o = sessionSetupContent(input({ mcpConfigs: () => ((called = true), {}) }))
    expect(o.mcpServers).toEqual({})
    expect(called).toBe(false)
  })

  it('warns about a selected server the reader does not know', () => {
    const warnings: string[] = []
    const o = sessionSetupContent(input({ mcpServerNames: ['gone'], mcpConfigs: () => ({}), warnings }))
    expect(o.mcpServers).toEqual({})
    expect(warnings.join('\n')).toMatch(/gone/)
  })
})

describe('sessionSetupContent: title purpose', () => {
  it('is the account env, no setting sources and only the telemetry override: no plugins, servers or memory', () => {
    const files: Files = { [`${SOURCE}/settings.json`]: { hooks: { Stop: [] } } }
    const o = sessionSetupContent({ ...input({ files, telemetry: false, mcpServerNames: ['one'], mcpConfigs: () => ({ one: {} }) }), purpose: 'title' })
    expect(o.env?.['CLAUDE_CONFIG_DIR']).toBe(ACCOUNT.configDir)
    expect(Object.keys(o.env ?? {})).not.toContain('CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD')
    expect(o.settingSources).toEqual([])
    expect(o.settings).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
    expect(o.plugins).toBeUndefined()
    expect(o.mcpServers).toBeUndefined()
    expect(o.additionalDirectories).toBeUndefined()
  })

  it('leaves settings undefined when telemetry stays on', () => {
    expect(sessionSetupContent({ ...input(), purpose: 'title' }).settings).toBeUndefined()
  })
})

describe('sessionSetupContent: servers added to the account (slice 19b, decision 113)', () => {
  const account = { remote: { type: 'http', url: 'https://acct.invalid/mcp' }, tool: { type: 'stdio', command: 'acct-tool' } }

  it('merges them whatever mcpServerNames holds, none selected included', () => {
    const none = sessionSetupContent({ ...input({ mcpServerNames: [] }), accountMcpConfigs: () => account })
    expect(none.mcpServers).toEqual(account)
    const some = sessionSetupContent({ ...input({ mcpServerNames: ['shared'], mcpConfigs: () => ({ shared: { type: 'stdio', command: 's' } }) }), accountMcpConfigs: () => account })
    expect(Object.keys(some.mcpServers ?? {}).sort()).toEqual(['remote', 'shared', 'tool'])
  })

  it('the account wins a name clash with a selected server', () => {
    const o = sessionSetupContent({ ...input({ mcpServerNames: ['tool'], mcpConfigs: () => ({ tool: { type: 'stdio', command: 'from-claude' } }) }), accountMcpConfigs: () => account })
    expect(o.mcpServers?.['tool']).toEqual({ type: 'stdio', command: 'acct-tool' })
  })

  it('a title run and a bare run get none, and do not even ask for them', () => {
    for (const purpose of ['title', 'bare'] as const) {
      let asked = false
      const o = sessionSetupContent({ ...input(), purpose, accountMcpConfigs: () => ((asked = true), account) })
      expect(o.mcpServers).toBeUndefined()
      expect(asked).toBe(false)
    }
  })

  it('a reader that throws (a corrupt file) skips the account servers with a warning and keeps the rest', () => {
    const warnings: string[] = []
    const o = sessionSetupContent({
      ...input({ mcpServerNames: ['shared'], mcpConfigs: () => ({ shared: { type: 'stdio', command: 's' } }), warnings }),
      accountMcpConfigs: () => {
        throw new Error('mcp-servers.json is not valid JSON')
      }
    })
    expect(Object.keys(o.mcpServers ?? {})).toEqual(['shared'])
    expect(warnings.join('\n')).toMatch(/mcp-servers\.json/)
  })

  it('never reads the account config dir for servers: .claude.json there stays out', () => {
    const read: string[] = []
    const files: Files = { [`${ACCOUNT.configDir}/.claude.json`]: { mcpServers: { sneaky: { type: 'stdio', command: 'x' } } } }
    const base = input({ files })
    const o = sessionSetupContent({ ...base, readJson: (path) => (read.push(slash(path)), base.readJson(path)), accountMcpConfigs: () => ({}) })
    expect(o.mcpServers).toEqual({})
    // Slice 19c reads two files of the account dir for plugins; `.claude.json` (where its servers would be) is never one of them.
    const fromAccount = read.filter((p) => p.startsWith(ACCOUNT.configDir))
    expect(fromAccount).toContain(`${ACCOUNT.configDir}/settings.json`)
    for (const path of fromAccount) expect([`${ACCOUNT.configDir}/settings.json`, `${ACCOUNT.configDir}/plugins/installed_plugins.json`]).toContain(path)
  })
})

// Slice 19c (decisions 63 narrowed, 115): the plugins `claude` installed in the ACCOUNT's config dir reach every profile on it.
describe('sessionSetupContent: plugins installed on the account', () => {
  const ACC = ACCOUNT.configDir
  const acct = (enabled: Record<string, boolean>, installed: Record<string, unknown>, extra: Record<string, unknown> = {}): Files => ({
    [`${ACC}/settings.json`]: { enabledPlugins: enabled, ...extra },
    [`${ACC}/plugins/installed_plugins.json`]: { version: 2, plugins: installed }
  })
  const user = (path: string): unknown[] => [{ scope: 'user', installPath: path }]

  it('loads them although the profile shares no plugins and no settings, after the setup folder', () => {
    const files = acct({ 'x@m': true }, { 'x@m': user('/acct/x') })
    const o = sessionSetupContent(input({ sharedItems: [], files, existing: ['/acct/x'] }))
    expect(o.plugins).toEqual([{ type: 'local', path: SETUP }, { type: 'local', path: '/acct/x' }])
  })

  it('skips a disabled one, an uninstalled one and one whose folder is gone (the last with a warning)', () => {
    const warnings: string[] = []
    const files = acct({ 'off@m': false, 'ghost@m': true, 'gone@m': true, 'ok@m': true }, { 'off@m': user('/acct/off'), 'gone@m': user('/acct/gone'), 'ok@m': user('/acct/ok') })
    const o = sessionSetupContent(input({ sharedItems: [], files, existing: ['/acct/off', '/acct/ok'], warnings }))
    expect(o.plugins).toEqual([{ type: 'local', path: SETUP }, { type: 'local', path: '/acct/ok' }])
    expect(warnings.join('\n')).toMatch(/gone@m/)
  })

  it('the account wins a clash by name with a source plugin; the source one is skipped, with a warning when it is another marketplace', () => {
    const warnings: string[] = []
    const files: Files = {
      ...acct({ 'tool@acct-mkt': true }, { 'tool@acct-mkt': user('/acct/tool') }),
      [`${SOURCE}/settings.json`]: { enabledPlugins: { 'tool@src-mkt': true, 'tool@acct-mkt': true, 'other@src-mkt': true } },
      [`${SOURCE}/plugins/installed_plugins.json`]: { plugins: { 'tool@src-mkt': user('/src/tool'), 'tool@acct-mkt': user('/src/tool-same-id'), 'other@src-mkt': user('/src/other') } }
    }
    const o = sessionSetupContent(input({ files, existing: ['/acct/tool', '/src/tool', '/src/tool-same-id', '/src/other'], warnings }))
    expect(o.plugins).toEqual([{ type: 'local', path: SETUP }, { type: 'local', path: '/acct/tool' }, { type: 'local', path: '/src/other' }])
    expect(warnings.join('\n')).toMatch(/tool@src-mkt/)
  })

  it('keeps the source plugins when the profile shares them and the account has none', () => {
    const files: Files = {
      [`${SOURCE}/settings.json`]: { enabledPlugins: { 'a@m': true } },
      [`${SOURCE}/plugins/installed_plugins.json`]: { plugins: { 'a@m': user('/p/a') } }
    }
    expect(sessionSetupContent(input({ files, existing: ['/p/a'] })).plugins).toEqual([{ type: 'local', path: SETUP }, { type: 'local', path: '/p/a' }])
  })

  it('two plugins of one name from different marketplaces on the account are both loaded, flagged, and neither gets pluginConfigs', () => {
    const warnings: string[] = []
    const files = acct({ 'dup@m1': true, 'dup@m2': true }, { 'dup@m1': user('/acct/d1'), 'dup@m2': user('/acct/d2') }, { pluginConfigs: { 'dup@m1': { options: { a: '1' } }, 'dup@m2': { options: { a: '2' } } } })
    const o = sessionSetupContent(input({ sharedItems: [], files, existing: ['/acct/d1', '/acct/d2'], warnings }))
    expect(o.plugins).toEqual([{ type: 'local', path: SETUP }, { type: 'local', path: '/acct/d1' }, { type: 'local', path: '/acct/d2' }])
    expect(warnings.join('\n')).toMatch(/dup/)
    expect(JSON.stringify(o.settings)).not.toContain('dup@inline')
  })

  it('passes the non-sensitive options saved by `claude plugin configure` as pluginConfigs["<name>@inline"] (docs/SDK-FACTS.md, P-2), over the shared settings', () => {
    const files: Files = {
      ...acct({ 'x@m': true, 'noconf@m': true }, { 'x@m': user('/acct/x'), 'noconf@m': user('/acct/n') }, { pluginConfigs: { 'x@m': { options: { greeting: 'hello' } }, 'unrelated@m': { options: { z: '1' } } } }),
      [`${SOURCE}/settings.json`]: { pluginConfigs: { 'x@inline': { options: { greeting: 'from-source', keep: 'k' } } } }
    }
    const o = sessionSetupContent(input({ files, existing: ['/acct/x', '/acct/n'] }))
    expect(o.settings).toEqual({ pluginConfigs: { 'x@inline': { options: { greeting: 'hello', keep: 'k' } } } })
  })

  it('reads nothing else of the account settings: no env, hooks, permissions or apiKeyHelper reach the session', () => {
    const files = acct({ 'x@m': true }, { 'x@m': user('/acct/x') }, { env: { ANTHROPIC_API_KEY: 'sk-leak' }, apiKeyHelper: 'x', hooks: { Stop: [] }, permissions: { allow: ['Bash'] }, extraKnownMarketplaces: { m: {} } })
    const o = sessionSetupContent(input({ sharedItems: [], files, existing: ['/acct/x'] }))
    expect(o.settings).toEqual({})
  })

  it('a corrupt account settings.json or installed_plugins.json skips the account plugins with a warning and keeps the rest', () => {
    for (const bad of [`${ACC}/settings.json`, `${ACC}/plugins/installed_plugins.json`]) {
      const warnings: string[] = []
      const files = { ...acct({ 'x@m': true }, { 'x@m': user('/acct/x') }), [bad]: new SyntaxError('Unexpected token') }
      const o = sessionSetupContent(input({ sharedItems: [], files, existing: ['/acct/x'], warnings }))
      expect(o.plugins).toEqual([{ type: 'local', path: SETUP }])
      expect(warnings.join('\n')).toMatch(/account/i)
    }
  })

  it('a corrupt account file is named, never quoted, and the text does not tell the user to turn off sharing (round 1, item 5)', () => {
    for (const bad of [`${ACC}/settings.json`, `${ACC}/plugins/installed_plugins.json`]) {
      const warnings: string[] = []
      const files = { ...acct({ 'x@m': true }, { 'x@m': user('/acct/x') }), [bad]: new SyntaxError('Unexpected token g in JSON at position 0: ghp_SECRET-QUOTED') }
      sessionSetupContent(input({ sharedItems: [], files, existing: ['/acct/x'], warnings }))
      const text = warnings.join('\n')
      expect(text).toMatch(/settings\.json|installed_plugins\.json/)
      expect(text).not.toMatch(/SECRET|Unexpected token/)
      expect(text).not.toMatch(/turn off sharing/i)
    }
  })

  it('a title run and a bare run get none and do not read the account dir', () => {
    for (const purpose of ['title', 'bare'] as const) {
      const read: string[] = []
      const base = input({ files: acct({ 'x@m': true }, { 'x@m': user('/acct/x') }), existing: ['/acct/x'] })
      const o = sessionSetupContent({ ...base, purpose, readJson: (path) => (read.push(slash(path)), base.readJson(path)) })
      expect(o.plugins).toBeUndefined()
      expect(read).toEqual([])
    }
  })
})
