import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { argvExposure, secretsInArgv } from '../src/main/setups/argv'
import { sessionSetupContent, sessionSetupOptions, type SetupContentInput } from '../src/main/setups/options'
import { createRunFiles } from '../src/main/setups/runFiles'
import type { SharedItem } from '../src/shared/contracts'
import { LINK_SERVER, LINK_TOOLS, NEST_TOOL, linkServer } from '../src/main/sessionLinks/server'
import type { LinkService } from '../src/main/sessionLinks/service'
import { REPORT_RUN_TOOL, SCHEDULE_TOOL, UPDATE_SCHEDULE_TOOL, type ScheduleHandlers } from '../src/main/schedules/tools'

// Decision 80: no secret of a session's setup may become a command-line argument of the claude process.
const SOURCE = '/fixture/source'
const SETUP = '/fixture/home/profiles/p1/setup'
const ACCOUNT = { id: 'a1', configDir: '/fixture/home/accounts/a1/claude' }
const ALL: SharedItem[] = ['skills', 'agents', 'commands', 'CLAUDE.md', 'plugins', 'settings.json']

const fwd = (v: unknown): string => String(v).replaceAll(String.fromCharCode(92), '/') // fixtures are keyed with '/', Windows paths use backslashes

const SECRETS = ['FAKE-SECRET-ENV', 'FAKE-SECRET-HEADER', 'FAKE-SECRET-SETTINGS', 'FAKE-SECRET-ARG']
const MCP = {
  atlassian: { type: 'stdio', command: 'npx', args: ['mcp-atlassian'], env: { JIRA_TOKEN: SECRETS[0] } },
  remote: { type: 'http', url: 'https://example.invalid/mcp', headers: { Authorization: `Bearer ${SECRETS[1]}` } }
}
const FILES: Record<string, unknown> = {
  [`${SOURCE}/settings.json`]: { outputStyle: 'Explanatory', env: { SOME_TOKEN: SECRETS[2], PLAIN: 'x' }, enabledPlugins: { 'fx@fx': true } },
  [`${SOURCE}/plugins/installed_plugins.json`]: { plugins: { 'fx@fx': [{ scope: 'user', installPath: '/p/fx' }] } }
}

function content(over: { telemetry?: boolean; purpose?: SetupContentInput['purpose']; names?: string[] } = {}) {
  return {
    profile: { id: 'p1', sharedItems: ALL, telemetryEnabled: over.telemetry ?? false, mcpServerNames: over.names ?? ['atlassian', 'remote'] },
    account: ACCOUNT,
    sourceDir: SOURCE,
    setupDir: SETUP,
    base: { PATH: '/usr/bin', HOME: '/home/x' },
    readJson: (path: string) => FILES[fwd(path)],
    exists: () => true,
    mcpConfigs: (names: string[]) => Object.fromEntries(names.map((n) => [n, (MCP as Record<string, unknown>)[n]])),
    warn: () => undefined,
    ...(over.purpose ? { purpose: over.purpose } : {})
  }
}

function deliver(over: Parameters<typeof content>[0] = {}) {
  const root = join(mkdtempSync(join(tmpdir(), 'dozer-argv-')), 'run')
  const runFiles = createRunFiles({ root })
  const options = sessionSetupOptions({ ...content(over), sessionId: 'sess-1', runFiles })
  return { options, root, read: (name: string): unknown => JSON.parse(readFileSync(join(root, 'sess-1', name), 'utf8')) }
}

describe('the detector (argvExposure)', () => {
  it('finds a secret in the inline forms the SDK turns into arguments', () => {
    const raw = { ...sessionSetupContent(content()), mcpServersDelivery: 'argv' as const } // slice 183b: the old delivery, so the detector still sees the leak
    const found = secretsInArgv(raw, SECRETS)
    expect(found).toContain(SECRETS[0]) // --mcp-config <json>
    expect(found).toContain(SECRETS[1])
    expect(found).toContain(SECRETS[2]) // --settings <json>
  })

  it('models the glued and the separate forms, and the plugin delivery', () => {
    const args = argvExposure({ settings: '/run/s.json', extraArgs: { 'mcp-config': '/run/m.json', flag: null }, plugins: [{ type: 'local', path: '/p/a' }], additionalDirectories: ['/d'], model: 'm', resume: 'r' })
    expect(args).toEqual(['--model=m', '--resume=r', '--add-dir=/d', '--plugin-dir=/p/a', '--mcp-config', '/run/m.json', '--flag', '--settings', '/run/s.json'])
  })

  it('puts inline objects on the command line and keeps paths as they are', () => {
    const args = argvExposure({ settings: { env: { A: 'v' } }, mcpServersDelivery: 'argv', mcpServers: { x: { type: 'stdio', command: 'c' } } })
    expect(args).toContain('--settings')
    expect(args).toContain('{"env":{"A":"v"}}')
    expect(args).toContain('--mcp-config')
    expect(args).toContain('{"mcpServers":{"x":{"type":"stdio","command":"c"}}}')
  })

  it('does not count in-process (sdk) servers, the env option or the initialize-delivered plugins', () => {
    const args = argvExposure({
      mcpServers: { inproc: { type: 'sdk', name: 'inproc', instance: {} as never } },
      env: { TOKEN: 'FAKE-SECRET-ENV' },
      plugins: [{ type: 'local', path: '/p/a' }],
      pluginDelivery: 'initialize'
    })
    expect(args).toEqual(['--await-initialize'])
  })

  it('classifies forkSession (slice 22): --fork-session with no value, next to resume and session-id', () => {
    const args = argvExposure({ resume: 'a', forkSession: true, sessionId: 'b' })
    expect(args).toContain('--fork-session')
    expect(args).toContain('--resume=a')
    expect(args).toContain('--session-id=b')
    expect(argvExposure({ resume: 'a' })).not.toContain('--fork-session')
    expect(argvExposure({ resume: 'a', forkSession: false })).not.toContain('--fork-session')
  })

  it('refuses an option nobody has classified', () => {
    expect(() => argvExposure({ thinking: { type: 'disabled' } } as never)).toThrow(/not been classified/)
  })
})

describe('sessionSetupOptions: nothing secret in argv', () => {
  it('a full session: settings and MCP configs travel as file paths', () => {
    const { options } = deliver()
    expect(secretsInArgv(options, SECRETS)).toEqual([])
    expect(typeof options.settings).toBe('string')
    expect(options.mcpServers).toBeUndefined()
    expect(fwd(options.extraArgs?.['mcp-config'])).toMatch(/\/run\/sess-1\/mcp\.json$/)
    expect(fwd(options.settings)).toMatch(/\/run\/sess-1\/settings\.json$/)
    expect(argvExposure(options).join(' ')).not.toMatch(/FAKE-SECRET|"env"|"headers"|mcpServers/)
  })

  it('the files carry what used to be inline: MCP configs unchanged, shared settings with the telemetry override', () => {
    const { read } = deliver({ telemetry: false })
    expect(read('mcp.json')).toEqual({ mcpServers: MCP })
    expect(read('settings.json')).toEqual({
      outputStyle: 'Explanatory',
      env: { SOME_TOKEN: SECRETS[2], PLAIN: 'x', CLAUDE_CODE_ENABLE_TELEMETRY: '0' }
    })
  })

  it('keeps the telemetry override when nothing else is shared', () => {
    const { read, options } = deliver({ telemetry: false, names: [] })
    expect(read('settings.json')).toMatchObject({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
    expect(options.extraArgs).toBeUndefined()
  })

  it('the title run: no secret, no inline settings object, the telemetry override still applies', () => {
    const { options, read, root } = deliver({ purpose: 'title', telemetry: false })
    expect(secretsInArgv(options, SECRETS)).toEqual([])
    expect(typeof options.settings).toBe('string')
    expect(read('settings.json')).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
    expect(readdirSync(join(root, 'sess-1')).sort()).toEqual(['owner', 'settings.json'])
    expect(options.settingSources).toEqual([])
  })

  it('the bare resume: same', () => {
    const { options, read } = deliver({ purpose: 'bare', telemetry: false })
    expect(secretsInArgv(options, SECRETS)).toEqual([])
    expect(typeof options.settings).toBe('string')
    expect(read('settings.json')).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
    expect(options.settingSources).toEqual(['project', 'local'])
  })

  it('a title or bare run with telemetry on has nothing to deliver: no settings at all', () => {
    for (const purpose of ['title', 'bare'] as const) {
      const { options } = deliver({ purpose, telemetry: true })
      expect(options.settings).toBeUndefined()
    }
  })

  it('plugins go over the initialize request, so their paths are not arguments either', () => {
    const { options } = deliver()
    expect(options.pluginDelivery).toBe('initialize')
    expect(options.plugins?.map((p) => p.path)).toEqual([SETUP, '/p/fx'])
    expect(argvExposure(options)).not.toContain(`--plugin-dir=${SETUP}`)
  })

  it('the env option still holds no secret of the setup', () => {
    const { options } = deliver()
    expect(JSON.stringify(options.env)).not.toMatch(/FAKE-SECRET/)
  })
})

describe('an account server (slice 19b, decision 113)', () => {
  const ACCOUNT_SECRET = 'FAKE-SECRET-ACCOUNT-SERVER'
  const accountServers = { acct: { type: 'stdio', command: 'acct-tool', env: { ACCT_TOKEN: ACCOUNT_SECRET } }, acctHttp: { type: 'http', url: 'https://acct.invalid/mcp', headers: { Authorization: `Bearer ${ACCOUNT_SECRET}` } } }

  it('passes UNMODIFIED: argvExposure needs no change, the secret is in the 0600 file and in no argument', () => {
    const root = join(mkdtempSync(join(tmpdir(), 'dozer-argv-acct-')), 'run')
    const options = sessionSetupOptions({ ...content({ names: [] }), accountMcpConfigs: () => accountServers, sessionId: 'sess-2', runFiles: createRunFiles({ root }) })
    expect(secretsInArgv(options, [ACCOUNT_SECRET])).toEqual([])
    expect(argvExposure(options).join(' ')).not.toContain(ACCOUNT_SECRET)
    expect(options.mcpServers).toBeUndefined()
    const file = JSON.parse(readFileSync(join(root, 'sess-2', 'mcp.json'), 'utf8')) as { mcpServers: unknown }
    expect(file.mcpServers).toEqual(accountServers)
  })

  it('the inline form would have exposed it (the detector sees it)', () => {
    const raw = { ...sessionSetupContent({ ...content({ names: [] }), accountMcpConfigs: () => accountServers }), mcpServersDelivery: 'argv' as const }
    expect(secretsInArgv(raw, [ACCOUNT_SECRET])).toContain(ACCOUNT_SECRET)
  })
})

describe('a saved plugin option of an account plugin (slice 19c, decision 115)', () => {
  const OPTION_SECRET = 'FAKE-SECRET-PLUGIN-OPTION'
  const files: Record<string, unknown> = {
    [`${ACCOUNT.configDir}/settings.json`]: { enabledPlugins: { 'acct@m': true }, pluginConfigs: { 'acct@m': { options: { endpoint: OPTION_SECRET } } } },
    [`${ACCOUNT.configDir}/plugins/installed_plugins.json`]: { plugins: { 'acct@m': [{ scope: 'user', installPath: '/p/acct' }] } }
  }

  it('travels in the 0600 settings run file and in no argument', () => {
    const root = join(mkdtempSync(join(tmpdir(), 'dozer-argv-plugin-')), 'run')
    const base = content({ names: [] })
    const options = sessionSetupOptions({ ...base, readJson: (path) => files[fwd(path)] ?? base.readJson(path), sessionId: 'sess-3', runFiles: createRunFiles({ root }) })
    expect(secretsInArgv(options, [OPTION_SECRET])).toEqual([])
    expect(argvExposure(options).join(' ')).not.toContain(OPTION_SECRET)
    expect(options.plugins?.some((p) => p.path === '/p/acct')).toBe(true)
    const file = JSON.parse(readFileSync(join(root, 'sess-3', 'settings.json'), 'utf8')) as { pluginConfigs: Record<string, unknown> }
    expect(file.pluginConfigs['acct@inline']).toEqual({ options: { endpoint: OPTION_SECRET } })
  })

  it('the inline form would have exposed it (the detector sees it)', () => {
    const base = content({ names: [] })
    const raw = sessionSetupContent({ ...base, readJson: (path) => files[fwd(path)] ?? base.readJson(path) })
    expect(secretsInArgv(raw, [OPTION_SECRET])).toContain(OPTION_SECRET)
  })
})

describe('the session link server (slice 48, decision 80)', () => {
  it('adds no secret, no unclassified option and no server to the command line', () => {
    const { options } = deliver()
    const withLinks = { ...options, mcpServers: { ...(options.mcpServers ?? {}), [LINK_SERVER]: linkServer({} as LinkService, 'reader-1') }, allowedTools: [...LINK_TOOLS] }
    expect(secretsInArgv(withLinks, SECRETS)).toEqual([])
    const args = argvExposure(withLinks)
    expect(args).toContain(`--allowedTools=${LINK_TOOLS.join(',')}`)
    const mcp = args.find((a, i) => args[i - 1] === '--mcp-config' || a.startsWith('--mcp-config='))
    expect(mcp ?? '').not.toContain(LINK_SERVER)
    expect(args.join(' ')).not.toContain('reader-1')
  })
})

describe('the nesting server (slice 62, decision 80)', () => {
  it('start_session adds no secret, no unclassified option and no server to the command line', () => {
    const { options } = deliver()
    const withNest = { ...options, mcpServers: { ...(options.mcpServers ?? {}), [LINK_SERVER]: linkServer({} as LinkService, 'reader-1', { nest: true }) }, allowedTools: [...LINK_TOOLS, NEST_TOOL] }
    expect(secretsInArgv(withNest, SECRETS)).toEqual([])
    const args = argvExposure(withNest)
    expect(args).toContain(`--allowedTools=${[...LINK_TOOLS, NEST_TOOL].join(',')}`)
    const mcp = args.find((a, i) => args[i - 1] === '--mcp-config' || a.startsWith('--mcp-config='))
    expect(mcp ?? '').not.toContain(LINK_SERVER)
    expect(args.join(' ')).not.toContain('reader-1')
  })
})

describe('the schedule tools (slice 88b, decision 80)', () => {
  it('a run\'s launch with the schedule tools adds no secret, no mcp-config or settings JSON and no server to the command line', () => {
    const { options } = deliver()
    const handlers = { schedule: async () => ({ text: '', isError: false }), update: async () => ({ text: '', isError: false }), report: async () => ({ text: '', isError: false }) } as ScheduleHandlers
    const flags = { create: true, update: true, report: true }
    const names = [SCHEDULE_TOOL, UPDATE_SCHEDULE_TOOL, REPORT_RUN_TOOL]
    const withTools = {
      ...options,
      mcpServers: { ...(options.mcpServers ?? {}), [LINK_SERVER]: linkServer({} as LinkService, 'reader-1', { nest: false, schedule: flags, scheduleHandlers: handlers }) },
      allowedTools: [...LINK_TOOLS, ...names]
    }
    expect(secretsInArgv(withTools, SECRETS)).toEqual([])
    const args = argvExposure(withTools)
    expect(args).toContain(`--allowedTools=${[...LINK_TOOLS, ...names].join(',')}`)
    const mcp = args.find((a, i) => args[i - 1] === '--mcp-config' || a.startsWith('--mcp-config='))
    expect(mcp ?? '').not.toContain(LINK_SERVER)
    expect(args.join(' ')).not.toContain('reader-1')
    expect(args.some((a) => a.startsWith('{'))).toBe(false)
  })
})

describe('the SDK mapping this model mirrors', () => {
  it('is the version that was read (a bump must re-check docs/SDK-FACTS.md and src/main/setups/argv.ts)', () => {
    const sdkDir = join(__dirname, '..', 'node_modules', '@anthropic-ai', 'claude-agent-sdk')
    const pkg = JSON.parse(readFileSync(join(sdkDir, 'package.json'), 'utf8')) as { version: string }
    expect(pkg.version).toBe('0.3.358')
    const code = readFileSync(join(sdkDir, 'sdk.mjs'), 'utf8')
    // Re-read for 0.3.358 (automated, slice 226): sdk.mjs is the 0.3.355 code apart from version strings, so the seven strings below are unchanged.
    // Re-read for 0.3.355 (slice 206a, 206b): the same mapping again, the minified names moved (bO -> TO, Sie -> Zue, Lu -> tc, ie -> ee); mcpServers is on argv only without mcpServersViaInitialize.
    // mcpServers -> --mcp-config <json> (only with mcpServersDelivery 'argv'); settings object -> JSON; pluginDelivery 'initialize' -> --await-initialize; extraArgs/settings -> --name value
    expect(code).toContain('!this.options.mcpServersViaInitialize)j.push(...TO("--mcp-config",ee({mcpServers:O})))')
    expect(code).toContain('vH=tc==="initialize"&&Object.keys(E_).length>0&&!zp,jp=typeof l==="object"?ee(l):l')
    expect(code).toContain('settings:b_?void 0:jp')
    expect(code).toContain('j.push("--await-initialize");if(!U&&G&&G.length>0)for(let le of G)')
    expect(code).toContain('function Zue(e,t,n){e.push(...TO(`--${t}`,n))}')
    expect(code).toContain('else if(this.options.managedSettings)j.push(...TO("--managed-settings"')
    // Per-option "initialize" delivery: mcpServersDelivery defaults to initialize (0.3.333), settingsDelivery has no default (deprecated when unset, 0.3.345), the others default to argv.
    // Dozer sets SDK_DELIVERY on every builder (argvExposure throws on an unclassified option).
    expect(code).toContain('pluginDelivery:_l="argv",managedSettingsDelivery:Up="argv",settingsDelivery:vo,disallowedToolsDelivery:Sl="argv",additionalDirectoriesDelivery:Wi="argv",mcpServersDelivery:tc="initialize",')
  })
})
