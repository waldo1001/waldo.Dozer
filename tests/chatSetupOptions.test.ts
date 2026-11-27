import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { argvExposure, secretsInArgv } from '../src/main/setups/argv'
import { createRunFiles } from '../src/main/setups/runFiles'
import { sessionSetupContent, sessionSetupOptions, type SetupContentInput } from '../src/main/setups/options'

/** Slice 45a, B5 (decisions 317-344): `purpose: 'chat'` carries the account and nothing of a profile or of ~/.claude. */

const ACCOUNT = { id: 'a1', configDir: '/fixture/home/accounts/a1/claude' }
const PLUGIN = '/fixture/home/accounts/a1/claude/plugins/cache/mkt/acct-plugin/1.0.0'
const SECRET = 'SECRET-TOKEN-0123456789'

const files: Record<string, unknown> = {
  [join(ACCOUNT.configDir, 'settings.json')]: { enabledPlugins: { 'acct-plugin@mkt': true }, pluginConfigs: { 'acct-plugin@mkt': { options: { greeting: 'hi' } } } },
  [join(ACCOUNT.configDir, 'plugins', 'installed_plugins.json')]: { version: 2, plugins: { 'acct-plugin@mkt': [{ scope: 'user', installPath: PLUGIN }] } },
  // What a profile that shares everything would bring in: none of it may reach a chat.
  ['/fixture/source/settings.json']: { env: { FROM_SOURCE: '1' }, enabledPlugins: { 'src-plugin@mkt': true } },
  ['/fixture/source/plugins/installed_plugins.json']: { plugins: { 'src-plugin@mkt': [{ scope: 'user', installPath: '/fixture/source/plugins/src-plugin' }] } }
}

function input(over: Partial<SetupContentInput> = {}): SetupContentInput {
  return {
    purpose: 'chat',
    profile: { id: '', sharedItems: [], telemetryEnabled: false },
    account: ACCOUNT,
    sourceDir: '/fixture/source',
    setupDir: '',
    base: { PATH: '/usr/bin', HOME: '/home/x', ANTHROPIC_API_KEY: 'sk-leak', CLAUDE_CODE_OAUTH_TOKEN: 'tok-leak' },
    readJson: (path) => files[path],
    exists: () => true,
    mcpConfigs: () => ({}),
    accountMcpConfigs: () => ({ 'acct-server': { type: 'stdio', command: 'node', args: ['s.js'], env: { TOKEN: SECRET } } }),
    warn: () => undefined,
    ...over
  }
}

describe("sessionSetupContent: purpose 'chat'", () => {
  it('has no setting sources, switches hooks off, and passes only the account plugin', () => {
    const o = sessionSetupContent(input())
    expect(o.settingSources).toEqual([])
    expect((o.settings as Record<string, unknown>)['disableAllHooks']).toBe(true)
    expect(o.plugins).toEqual([{ type: 'local', path: PLUGIN }])
    expect(o.additionalDirectories).toBeUndefined()
  })

  it('keeps the telemetry override and the account plugin options in the settings, and takes nothing from ~/.claude', () => {
    const settings = sessionSetupContent(input()).settings as Record<string, unknown>
    expect(settings['env']).toEqual({ CLAUDE_CODE_ENABLE_TELEMETRY: '0' })
    expect(settings['pluginConfigs']).toEqual({ 'acct-plugin@inline': { options: { greeting: 'hi' } } })
    expect(JSON.stringify(settings)).not.toContain('FROM_SOURCE')
  })

  it('a profile that shares everything changes nothing: no setup folder, no shared plugin, no CLAUDE.md memory switch', () => {
    const shared = sessionSetupContent(input({ profile: { id: 'p9', sharedItems: ['skills', 'agents', 'commands', 'CLAUDE.md', 'plugins', 'settings.json'], telemetryEnabled: false }, setupDir: '/fixture/setup' }))
    expect(shared.plugins).toEqual([{ type: 'local', path: PLUGIN }])
    expect(shared.additionalDirectories).toBeUndefined()
    expect(Object.keys(shared.env ?? {})).not.toContain('CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD')
    expect(JSON.stringify(shared.settings)).not.toContain('FROM_SOURCE')
  })

  it("the env is the account's, scrubbed", () => {
    const env = sessionSetupContent(input()).env ?? {}
    expect(env['CLAUDE_CONFIG_DIR']).toBe(ACCOUNT.configDir)
    expect(Object.keys(env)).not.toContain('ANTHROPIC_API_KEY')
    expect(Object.keys(env)).not.toContain('CLAUDE_CODE_OAUTH_TOKEN')
  })

  it('mcpServers holds the account servers and none named by a profile', () => {
    const o = sessionSetupContent(input({ profile: { id: 'p9', sharedItems: [], telemetryEnabled: false, mcpServerNames: ['profile-server'] }, mcpConfigs: () => ({ 'profile-server': { type: 'stdio', command: 'x' } }) }))
    expect(Object.keys(o.mcpServers ?? {})).toEqual(['acct-server'])
  })

  it('a corrupt account server file leaves the servers out with a warning, and the plugins stay', () => {
    const warnings: string[] = []
    const o = sessionSetupContent(
      input({
        accountMcpConfigs: () => {
          throw new Error('bad file')
        },
        warn: (m) => warnings.push(m)
      })
    )
    expect(o.mcpServers).toEqual({})
    expect(warnings.some((w) => w.includes('bad file'))).toBe(true)
    expect(o.plugins).toHaveLength(1)
  })

  it('an account with no plugins passes none', () => {
    const o = sessionSetupContent(input({ readJson: () => undefined }))
    expect(o.plugins ?? []).toEqual([])
  })
})

describe("sessionSetupOptions: purpose 'chat' (decision 80)", () => {
  it('writes the settings and the MCP servers to owner-only run files and keeps the secret off argv', () => {
    const root = join(mkdtempSync(join(tmpdir(), 'claunes-chat-run-')), 'run')
    const options = sessionSetupOptions({ ...input(), sessionId: 'chat-1', runFiles: createRunFiles({ root }) })
    expect(typeof options.settings).toBe('string')
    const mcpPath = options.extraArgs?.['mcp-config']
    expect(typeof mcpPath).toBe('string')
    expect((JSON.parse(readFileSync(mcpPath as string, 'utf8')) as { mcpServers: Record<string, unknown> }).mcpServers).toHaveProperty('acct-server')
    expect(JSON.parse(readFileSync(options.settings as string, 'utf8'))).toMatchObject({ disableAllHooks: true })
    if (process.platform !== 'win32') expect(statSync(mcpPath as string).mode & 0o777).toBe(0o600) // Unix file modes do not exist on Windows
    expect(options.mcpServers).toBeUndefined()
    expect(options.pluginDelivery).toBe('initialize')
    expect(secretsInArgv(options, [SECRET])).toEqual([])
    expect(argvExposure(options).join(' ')).not.toContain(SECRET)
  })
})
