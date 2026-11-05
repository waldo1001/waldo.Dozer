import { describe, expect, it } from 'vitest'
import { sessionSetupOptions, SetupSettingsError, type SessionSetupInput } from '../src/main/setups/options'
import type { SharedItem } from '../src/shared/contracts'

const SOURCE = '/fixture/source'
const SETUP = '/fixture/home/profiles/p1/setup'
const ACCOUNT = { id: 'a1', configDir: '/fixture/home/accounts/a1/claude' }
const ALL: SharedItem[] = ['skills', 'agents', 'commands', 'CLAUDE.md', 'plugins', 'settings.json']

interface Files {
  [path: string]: unknown
}

function input(over: Partial<SessionSetupInput> & { files?: Files; sharedItems?: SharedItem[]; telemetry?: boolean; mcpServerNames?: string[]; existing?: string[]; warnings?: string[] } = {}): SessionSetupInput {
  const files: Files = over.files ?? {}
  const existing = new Set(over.existing ?? [])
  return {
    profile: { id: 'p1', sharedItems: over.sharedItems ?? ALL, telemetryEnabled: over.telemetry ?? true, mcpServerNames: over.mcpServerNames ?? [] },
    account: ACCOUNT,
    sourceDir: SOURCE,
    setupDir: SETUP,
    base: { PATH: '/usr/bin', HOME: '/home/x', ANTHROPIC_API_KEY: 'sk-leak', CLAUDE_CODE_OAUTH_TOKEN: 'tok-leak' },
    readJson: (path) => {
      if (!(path in files)) return undefined
      const value = files[path]
      if (value instanceof Error) throw value
      return value
    },
    exists: (path) => existing.has(path),
    mcpConfigs: over.mcpConfigs ?? (() => ({})),
    warn: over.warn ?? ((message) => over.warnings?.push(message)),
    ...(over.loginShellPath ? { loginShellPath: over.loginShellPath } : {})
  }
}

describe('sessionSetupOptions: env', () => {
  it('uses the ACCOUNT config dir and the scrubbed env, never the credentials of the process', () => {
    const o = sessionSetupOptions(input({ sharedItems: [], loginShellPath: '/opt/bin:/usr/bin' }))
    expect(o.env?.['CLAUDE_CONFIG_DIR']).toBe(ACCOUNT.configDir)
    expect(o.env?.['PATH']).toBe('/opt/bin:/usr/bin')
    const keys = Object.keys(o.env ?? {})
    expect(keys).not.toContain('ANTHROPIC_API_KEY')
    expect(keys).not.toContain('CLAUDE_CODE_OAUTH_TOKEN')
    expect(keys.filter((k) => k.startsWith('CLAUDE_CODE_'))).toEqual([])
  })

  it('sets the memory switch only when CLAUDE.md is shared, and nothing else of CLAUDE_CODE_', () => {
    const on = sessionSetupOptions(input({ sharedItems: ['CLAUDE.md'] }))
    expect(on.env?.['CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD']).toBe('1')
    expect(Object.keys(on.env ?? {}).filter((k) => k.startsWith('CLAUDE_CODE_'))).toEqual(['CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD'])
    const off = sessionSetupOptions(input({ sharedItems: ['skills'] }))
    expect(Object.keys(off.env ?? {})).not.toContain('CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD')
  })

  it('two profiles on one account: same CLAUDE_CONFIG_DIR, different setups', () => {
    const a = sessionSetupOptions({ ...input({ sharedItems: ['skills'] }), profile: { id: 'p1', sharedItems: ['skills'], telemetryEnabled: true, mcpServerNames: ['x'] }, setupDir: '/s/p1/setup', mcpConfigs: (n) => Object.fromEntries(n.map((k) => [k, { type: 'stdio', command: k }])) })
    const b = sessionSetupOptions({ ...input({ sharedItems: ['CLAUDE.md'] }), profile: { id: 'p2', sharedItems: ['CLAUDE.md'], telemetryEnabled: true, mcpServerNames: [] }, setupDir: '/s/p2/setup' })
    expect(a.env?.['CLAUDE_CONFIG_DIR']).toBe(b.env?.['CLAUDE_CONFIG_DIR'])
    expect(a.plugins).toEqual([{ type: 'local', path: '/s/p1/setup' }])
    expect(b.plugins).toEqual([{ type: 'local', path: '/s/p2/setup' }])
    expect(Object.keys(a.mcpServers ?? {})).toEqual(['x'])
    expect(b.mcpServers).toEqual({})
    expect(a.additionalDirectories).toBeUndefined()
    expect(b.additionalDirectories).toEqual(['/s/p2/setup'])
  })
})

describe('sessionSetupOptions: sources, memory, plugins', () => {
  it('never reads the account user settings: only project and local', () => {
    expect(sessionSetupOptions(input()).settingSources).toEqual(['project', 'local'])
  })

  it('always passes the setup folder as a local plugin first', () => {
    expect(sessionSetupOptions(input({ sharedItems: [] })).plugins).toEqual([{ type: 'local', path: SETUP }])
  })

  it('adds the setup folder as an additional directory only with CLAUDE.md', () => {
    expect(sessionSetupOptions(input({ sharedItems: ['CLAUDE.md'] })).additionalDirectories).toEqual([SETUP])
    expect(sessionSetupOptions(input({ sharedItems: ['skills', 'agents', 'commands'] })).additionalDirectories).toBeUndefined()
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
    const o = sessionSetupOptions(input({ files, existing: ['/p/a', '/p/b', '/p/c', '/p/c-project'] }))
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
    const o = sessionSetupOptions(input({ files, existing: [], warnings }))
    expect(o.plugins).toEqual([{ type: 'local', path: SETUP }])
    expect(warnings.join('\n')).toMatch(/a@m/)
  })

  it('passes no marketplace plugin when plugins are not shared', () => {
    const files: Files = {
      [`${SOURCE}/settings.json`]: { enabledPlugins: { 'a@m': true } },
      [`${SOURCE}/plugins/installed_plugins.json`]: { plugins: { 'a@m': [{ scope: 'user', installPath: '/p/a' }] } }
    }
    const o = sessionSetupOptions(input({ sharedItems: ['settings.json'], files, existing: ['/p/a'] }))
    expect(o.plugins).toEqual([{ type: 'local', path: SETUP }])
  })

  it('reads the enabled plugins from the source settings even when settings.json itself is not shared', () => {
    const files: Files = {
      [`${SOURCE}/settings.json`]: { enabledPlugins: { 'a@m': true } },
      [`${SOURCE}/plugins/installed_plugins.json`]: { plugins: { 'a@m': [{ scope: 'user', installPath: '/p/a' }] } }
    }
    const o = sessionSetupOptions(input({ sharedItems: ['plugins'], files, existing: ['/p/a'] }))
    expect(o.plugins).toEqual([{ type: 'local', path: SETUP }, { type: 'local', path: '/p/a' }])
    expect(o.settings).toEqual({})
  })

  it('tolerates an unreadable installed_plugins.json: a warning and no marketplace plugins', () => {
    const warnings: string[] = []
    const files: Files = {
      [`${SOURCE}/settings.json`]: { enabledPlugins: { 'a@m': true } },
      [`${SOURCE}/plugins/installed_plugins.json`]: new SyntaxError('Unexpected token')
    }
    const o = sessionSetupOptions(input({ files, warnings }))
    expect(o.plugins).toEqual([{ type: 'local', path: SETUP }])
    expect(warnings.length).toBeGreaterThan(0)
  })
})

describe('sessionSetupOptions: settings', () => {
  it('is an empty object when settings.json is not shared (the account file is not a source)', () => {
    const files: Files = { [`${SOURCE}/settings.json`]: { outputStyle: 'Explanatory' } }
    expect(sessionSetupOptions(input({ sharedItems: ['skills'], files })).settings).toEqual({})
  })

  it('carries the shared file content, including the output style', () => {
    const files: Files = { [`${SOURCE}/settings.json`]: { outputStyle: 'Explanatory', permissions: { deny: ['WebFetch'] }, env: { FOO: '1' } } }
    expect(sessionSetupOptions(input({ files })).settings).toEqual({ outputStyle: 'Explanatory', permissions: { deny: ['WebFetch'] }, env: { FOO: '1' } })
  })

  it('is {} when settings.json is shared but the source has none', () => {
    expect(sessionSetupOptions(input()).settings).toEqual({})
  })

  it('merges the telemetry override over shared env without losing other keys', () => {
    const files: Files = { [`${SOURCE}/settings.json`]: { env: { CLAUDE_CODE_ENABLE_TELEMETRY: '1', OTEL_X: 'y' }, hooks: { Stop: [] } } }
    const o = sessionSetupOptions(input({ files, telemetry: false }))
    expect(o.settings).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0', OTEL_X: 'y' }, hooks: { Stop: [] } })
  })

  it('applies the telemetry override even when settings are not shared, and leaves the shared value alone when telemetry is on', () => {
    expect(sessionSetupOptions(input({ sharedItems: [], telemetry: false })).settings).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
    const files: Files = { [`${SOURCE}/settings.json`]: { env: { CLAUDE_CODE_ENABLE_TELEMETRY: '1' } } }
    expect(sessionSetupOptions(input({ files, telemetry: true })).settings).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '1' } })
  })

  it('does not mutate what readJson returned', () => {
    const shared = { env: { A: '1' } }
    const files: Files = { [`${SOURCE}/settings.json`]: shared }
    sessionSetupOptions(input({ files, telemetry: false }))
    expect(shared).toEqual({ env: { A: '1' } })
  })

  it('refuses to start on invalid JSON, saying which file', () => {
    const files: Files = { [`${SOURCE}/settings.json`]: new SyntaxError('Unexpected token }') }
    expect(() => sessionSetupOptions(input({ files }))).toThrow(SetupSettingsError)
    expect(() => sessionSetupOptions(input({ files }))).toThrow(/settings\.json.*not valid JSON/)
  })

  it('refuses settings that are not a JSON object', () => {
    const files: Files = { [`${SOURCE}/settings.json`]: ['nope'] }
    expect(() => sessionSetupOptions(input({ files }))).toThrow(/settings\.json.*object/)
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
    const settings = sessionSetupOptions(input({ files })).settings as Record<string, unknown>
    expect(settings).toEqual({ env: { KEEP: 'yes' }, outputStyle: 'Explanatory' })
  })
})

describe('sessionSetupOptions: MCP', () => {
  it('passes the selected servers read by name, in memory', () => {
    const asked: string[][] = []
    const o = sessionSetupOptions(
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
    const o = sessionSetupOptions(input({ mcpConfigs: () => ((called = true), {}) }))
    expect(o.mcpServers).toEqual({})
    expect(called).toBe(false)
  })

  it('warns about a selected server the reader does not know', () => {
    const warnings: string[] = []
    const o = sessionSetupOptions(input({ mcpServerNames: ['gone'], mcpConfigs: () => ({}), warnings }))
    expect(o.mcpServers).toEqual({})
    expect(warnings.join('\n')).toMatch(/gone/)
  })
})

describe('sessionSetupOptions: title purpose', () => {
  it('is the account env, no setting sources and only the telemetry override: no plugins, servers or memory', () => {
    const files: Files = { [`${SOURCE}/settings.json`]: { hooks: { Stop: [] } } }
    const o = sessionSetupOptions({ ...input({ files, telemetry: false, mcpServerNames: ['one'], mcpConfigs: () => ({ one: {} }) }), purpose: 'title' })
    expect(o.env?.['CLAUDE_CONFIG_DIR']).toBe(ACCOUNT.configDir)
    expect(Object.keys(o.env ?? {})).not.toContain('CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD')
    expect(o.settingSources).toEqual([])
    expect(o.settings).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
    expect(o.plugins).toBeUndefined()
    expect(o.mcpServers).toBeUndefined()
    expect(o.additionalDirectories).toBeUndefined()
  })

  it('leaves settings undefined when telemetry stays on', () => {
    expect(sessionSetupOptions({ ...input(), purpose: 'title' }).settings).toBeUndefined()
  })
})
