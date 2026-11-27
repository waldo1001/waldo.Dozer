import { mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import type { ChildProcess } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CliResult } from '../src/main/platform/cli'
import { FakeCli, makeAccount } from './authFakes'

const logged: { level: string; scope: string; message: string; data?: Record<string, unknown> }[] = []
vi.mock('../src/main/platform/log', () => ({ log: (level: string, scope: string, message: string, data?: Record<string, unknown>) => void logged.push({ level, scope, message, data }) }))

const { createAccountPlugins, AccountPluginsError, parseMarketplaceSource, PLUGIN_INSTALL_TIMEOUT_MS } = await import('../src/main/plugins/accountPlugins')

// Slice 19c: the plugin commands of an account. A FakeCli stands in for `claude`; fixture files stand in for the account's config dir.
// No test starts a real `claude` or touches the network.
const SHA = 'a'.repeat(64)
const ok = (stdout: string): CliResult => ({ code: 0, stdout, stderr: '' })
const jsonLine = (value: unknown, before = ''): string => `${before}${JSON.stringify(value)}\n`
const installOk = (id: string): CliResult => ok(jsonLine({ command: 'install', outcome: 'ok', plugin: id, pluginId: id, scope: 'user', message: 'Successfully installed' }))

class ScriptCli extends FakeCli {
  handler: (args: string[]) => CliResult | Promise<CliResult> = () => ok('{}')
  options: ({ timeoutMs?: number; cwd?: string } | undefined)[] = []
  startCwds: (string | undefined)[] = []
  async run(args: string[], env: Record<string, string>, options?: { timeoutMs?: number; cwd?: string }): Promise<CliResult> {
    this.runs.push({ args, env })
    this.options.push(options)
    return this.handler(args)
  }
  start(args: string[], env: Record<string, string>, options?: { cwd?: string }): ChildProcess {
    this.startCwds.push(options?.cwd)
    return super.start(args, env)
  }
  /** Every argument of every call, for the "never" assertions. */
  get allArgs(): string[] {
    return [...this.runs, ...this.starts].flatMap((r) => r.args)
  }
}

let dir: string
let configDir: string
let neutralCwd: string
let cli: ScriptCli
const account = () => makeAccount({ id: 'a1', configDir })
const write = (file: string, value: unknown): void => {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
}
const installedFile = (plugins: Record<string, unknown>): void => write(join(configDir, 'plugins', 'installed_plugins.json'), { version: 2, plugins })
const service = (over: { base?: NodeJS.ProcessEnv; loginShellPath?: () => Promise<string | undefined> } = {}) =>
  createAccountPlugins({ cli, base: over.base ?? { PATH: '/usr/bin', HOME: '/home/x' }, loginShellPath: over.loginShellPath, neutralCwd })

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-plugins-'))
  configDir = join(dir, 'claude')
  neutralCwd = join(dir, 'plugin-cwd')
  mkdirSync(configDir, { recursive: true })
  cli = new ScriptCli()
  logged.length = 0
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const deferred = <T,>(): { promise: Promise<T>; resolve(value: T): void } => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5))

describe('the environment of every command', () => {
  it('is the scrubbed session env with CLAUDE_CONFIG_DIR = the account dir, even when the process runs inside Claude Code', async () => {
    cli.handler = () => installOk('p@m')
    await service({ base: { PATH: '/usr/bin', HOME: '/home/x', CLAUDECODE: '1', CLAUDE_CODE_OAUTH_TOKEN: 'tok', ANTHROPIC_API_KEY: 'sk-x' }, loginShellPath: async () => '/opt/bin:/usr/bin' }).install(account(), 'p@m')
    const env = cli.runs[0]!.env
    expect(env['CLAUDE_CONFIG_DIR']).toBe(configDir)
    expect(env['PATH']).toBe('/opt/bin:/usr/bin') // git needs the login PATH
    expect(Object.keys(env).filter((k) => k.startsWith('CLAUDECODE') || k.startsWith('CLAUDE_CODE_'))).toEqual([]) // else --accept-command is ignored (SDK-FACTS, P-1)
    expect(Object.keys(env)).not.toContain('ANTHROPIC_API_KEY')
  })

  it('asks for --json on every plugin command', async () => {
    cli.handler = (args) => (args[1] === 'install' ? installOk('p@m') : ok(jsonLine({ installed: [], available: [] })))
    const s = service()
    await s.install(account(), 'p@m')
    await s.available(account())
    await s.addMarketplace(account(), '/some/folder').catch(() => undefined)
    await s.uninstall(account(), 'p@m')
    for (const run of cli.runs) expect(run.args, run.args.join(' ')).toContain('--json')
    expect(cli.runs.every((r) => r.args[0] === 'plugin')).toBe(true)
  })
})

describe('the queue: one command at a time per account', () => {
  it('a second request on the same account waits for the first; another account does not', async () => {
    const gate = deferred<CliResult>()
    cli.handler = (args) => (args[2] === 'first@m' ? gate.promise : installOk(args[2]!))
    const s = service()
    const first = s.install(account(), 'first@m')
    const second = s.install(account(), 'second@m')
    const other = s.install(makeAccount({ id: 'a2', configDir: join(dir, 'claude2') }), 'third@m')
    await tick()
    expect(cli.runs.map((r) => r.args[2])).toEqual(['first@m', 'third@m'])
    gate.resolve(installOk('first@m'))
    await first
    await second
    await other
    expect(cli.runs.map((r) => r.args[2])).toEqual(['first@m', 'third@m', 'second@m'])
  })

  it('a failure does not block the queue', async () => {
    let n = 0
    cli.handler = () => (++n === 1 ? { code: 1, stdout: jsonLine({ command: 'install', outcome: 'failed', message: 'boom' }), stderr: '' } : installOk('b@m'))
    const s = service()
    const first = s.install(account(), 'a@m')
    const second = s.install(account(), 'b@m')
    await expect(first).rejects.toThrow('boom')
    await expect(second).resolves.toMatchObject({ kind: 'installed' })
  })

  it('install, uninstall and configure all go through the same queue', async () => {
    const gate = deferred<CliResult>()
    cli.handler = (args) => (args[1] === 'install' ? gate.promise : ok(jsonLine({ command: args[1] })))
    const s = service()
    const install = s.install(account(), 'a@m')
    const uninstall = s.uninstall(account(), 'z@m')
    await tick()
    expect(cli.runs).toHaveLength(1)
    gate.resolve(installOk('a@m'))
    await install
    await uninstall
    expect(cli.runs.map((r) => r.args[1])).toEqual(['install', 'uninstall'])
  })
})

describe('marketplace-declared commands (docs/SDK-FACTS.md, P-1)', () => {
  const refusal = ok('')
  refusal.code = 1
  refusal.stdout = jsonLine(
    { command: 'install', outcome: 'failed', plugin: 'c@m', pluginId: 'c@m', failureCode: 'command_source_refused', message: 'refused', shownCommand: { kind: 'command_source', pluginId: 'c@m', command: 'printf %s /x', mode: 'copy', catalogRevision: 'r', sha256: SHA } },
    'This plugin runs a command...\n'
  )

  it('returns confirm-command with the command and its sha256, and accepts nothing', async () => {
    cli.handler = () => refusal
    const result = await service().install(account(), 'c@m')
    expect(result).toEqual({ kind: 'confirm-command', command: 'printf %s /x', sha256: SHA })
    expect(cli.allArgs).not.toContain('--accept-command')
  })

  it('passes --accept-command only with the sha256 it was given, then installs', async () => {
    cli.handler = (args) => (args.includes('--accept-command') ? installOk('c@m') : refusal)
    const s = service()
    expect((await s.install(account(), 'c@m')).kind).toBe('confirm-command')
    const result = await s.install(account(), 'c@m', SHA)
    expect(result.kind).toBe('installed')
    const args = cli.runs[1]!.args
    expect(args[args.indexOf('--accept-command') + 1]).toBe(SHA)
    expect(cli.runs[0]!.args).not.toContain('--accept-command')
  })

  it('a wrong sha256 comes back as a new confirmation, not as an install', async () => {
    cli.handler = () => refusal
    expect((await service().install(account(), 'c@m', 'b'.repeat(64))).kind).toBe('confirm-command')
  })

  it('refuses an accept value that is not a sha256 before any CLI call', async () => {
    for (const bad of ['', 'abc', 'A'.repeat(64), `${SHA};rm`, '--yes', 'x'.repeat(65)]) {
      await expect(service().install(account(), 'c@m', bad), bad).rejects.toBeInstanceOf(AccountPluginsError)
    }
    expect(cli.runs).toHaveLength(0)
  })
})

describe('arguments that never appear', () => {
  it('-y, --yes and --config are in no argument of any command', async () => {
    cli.handler = (args) => (args[1] === 'install' ? installOk('p@m') : ok(jsonLine({ installed: [], available: [], schema: {}, saved: [], unconfigured: [] })))
    const s = service()
    await s.addMarketplace(account(), 'owner/repo').catch(() => undefined)
    await s.available(account())
    await s.install(account(), 'p@m')
    await s.install(account(), 'p@m', SHA)
    await s.uninstall(account(), 'p@m')
    await s.options(account(), 'p@m').catch(() => undefined)
    for (const forbidden of ['-y', '--yes', '--config']) expect(cli.allArgs, forbidden).not.toContain(forbidden)
    expect(cli.allArgs.some((a) => a.startsWith('--config'))).toBe(false)
  })
})

describe('a marketplace source (decision 80: no secret in a command line)', () => {
  it('refuses a URL with userinfo or a query string before any CLI call', async () => {
    for (const bad of ['https://token@host.invalid/m.json', 'https://user:pass@host.invalid/repo.git', 'ssh://git:secret@host.invalid/r.git', 'https://host.invalid/m.json?token=abc', 'https://host.invalid/x?x=1#frag']) {
      await expect(service().addMarketplace(account(), bad), bad).rejects.toBeInstanceOf(AccountPluginsError)
    }
    expect(cli.runs).toHaveLength(0)
  })

  it('refuses an empty, multi-line, option-like or oversized source before any CLI call', async () => {
    for (const bad of ['', '   ', 'a\nb', '--help', '-x', 'a\u0000b', 'x'.repeat(2001), 5 as never, undefined as never]) {
      await expect(service().addMarketplace(account(), bad), String(bad)).rejects.toBeInstanceOf(AccountPluginsError)
    }
    expect(cli.runs).toHaveLength(0)
  })

  it('takes a path, owner/repo, an scp-style git address and a plain https URL, trimmed', () => {
    for (const good of ['/Users/x/marketplace', './rel/path', 'owner/repo', 'git@github.com:owner/repo.git', 'https://github.com/owner/repo.git', 'https://host.invalid/marketplace.json']) {
      expect(() => parseMarketplaceSource(`  ${good}  `), good).not.toThrow()
      expect(parseMarketplaceSource(`  ${good}  `)).toBe(good)
    }
  })

  it('passes the source as one argument of `plugin marketplace add`, then lists the marketplaces from the local files', async () => {
    write(join(configDir, 'plugins', 'known_marketplaces.json'), { 'fx-market': { source: { source: 'directory', path: '/x' } } })
    cli.handler = () => ok(jsonLine({ command: 'marketplace-add', outcome: 'ok', marketplace: 'fx-market' }))
    const names = await service().addMarketplace(account(), '/Users/x/market place')
    expect(cli.runs[0]!.args).toEqual(['plugin', 'marketplace', 'add', '/Users/x/market place', '--json'])
    expect(names).toEqual(['fx-market'])
  })

  it('shows the JSON error text when the add fails', async () => {
    cli.handler = () => ({ code: 1, stdout: jsonLine({ command: 'marketplace-add', outcome: 'failed', message: 'Marketplace file not found' }), stderr: '' })
    await expect(service().addMarketplace(account(), '/nope')).rejects.toThrow('Marketplace file not found')
  })
})

describe('install', () => {
  it('returns the installed plugin read from the account files and uses the 5 minute timeout', async () => {
    cli.handler = () => {
      installedFile({ 'p@m': [{ scope: 'user', installPath: '/x', version: '1.2.3' }] })
      write(join(configDir, 'settings.json'), { enabledPlugins: { 'p@m': true } })
      return installOk('p@m')
    }
    const result = await service().install(account(), 'p@m')
    expect(result).toEqual({ kind: 'installed', plugin: { id: 'p@m', name: 'p', marketplace: 'm', version: '1.2.3', enabled: true } })
    expect(cli.runs[0]!.args).toEqual(['plugin', 'install', 'p@m', '--json'])
    expect(cli.options[0]?.timeoutMs).toBe(PLUGIN_INSTALL_TIMEOUT_MS)
    expect(PLUGIN_INSTALL_TIMEOUT_MS).toBe(5 * 60_000)
  })

  it('refuses an id that is not <name>@<marketplace>, before any CLI call', async () => {
    for (const bad of ['', 'p', '@m', 'p@', 'p@m@x', '-p@m', 'p@-m', 'p m@m', 'p@m;ls', '../p@m', '--json', 'p@m\n', 5 as never, undefined as never]) {
      await expect(service().install(account(), bad), String(bad)).rejects.toBeInstanceOf(AccountPluginsError)
    }
    expect(cli.runs).toHaveLength(0)
  })

  it('refuses a name that is already installed from another marketplace (both would be `<name>@inline`), without a CLI call', async () => {
    installedFile({ 'tool@m1': [{ scope: 'user', installPath: '/x' }] })
    await expect(service().install(account(), 'tool@m2')).rejects.toThrow(/tool@m1/)
    expect(cli.runs).toHaveLength(0)
  })

  it('shows the error text of the JSON result when the install fails', async () => {
    cli.handler = () => ({ code: 1, stdout: jsonLine({ command: 'install', outcome: 'failed', failureCode: 'not_found', message: 'Plugin "p" not found in marketplace "m"' }, 'human line\n'), stderr: 'repeat' })
    await expect(service().install(account(), 'p@m')).rejects.toThrow('Plugin "p" not found in marketplace "m"')
  })

  it('says only that the command failed when there is no JSON, and never forwards raw output', async () => {
    cli.handler = () => ({ code: 3, stdout: 'garbage ghp_SECRET', stderr: 'oops sk-SECRET' })
    const error = await service().install(account(), 'p@m').catch((e: Error) => e)
    expect(error).toBeInstanceOf(AccountPluginsError)
    expect((error as Error).message).not.toMatch(/SECRET/)
    expect((error as Error).message).toMatch(/failed/i)
  })

  it('parses the LAST JSON line of stdout, not the first line that looks like one', async () => {
    cli.handler = () => ok(`{"not":"the result"}\nhuman text\n${JSON.stringify({ command: 'install', outcome: 'ok', pluginId: 'p@m' })}\n`)
    expect((await service().install(account(), 'p@m')).kind).toBe('installed')
  })

  it('also reads an indented result: `plugin list --available --json` and `configure --json` print pretty JSON over many lines (observed in the 19c smoke)', async () => {
    cli.handler = () => ok(`${JSON.stringify({ installed: [{ id: 'a@m' }], available: [{ pluginId: 'b@m', name: 'b', marketplaceName: 'm' }] }, null, 2)}\n`)
    expect(await service().available(account())).toEqual([{ id: 'b@m', name: 'b', marketplace: 'm', description: null, installed: false }])
  })

  it('an indented result whose last element is an empty object is not mistaken for a lone `{}` line (round 1, item 1)', async () => {
    cli.handler = () => ok(`${JSON.stringify({ installed: [], available: [{ pluginId: 'b@m', name: 'b', marketplaceName: 'm' }, {}] }, null, 2)}\n`)
    expect((await service().available(account())).map((a) => a.id)).toEqual(['b@m'])
  })

  it('an indented result followed by trailing human lines is still read', async () => {
    const pretty = JSON.stringify({ installed: [], available: [{ pluginId: 'b@m', name: 'b', marketplaceName: 'm' }] }, null, 2)
    cli.handler = () => ok(`${pretty}\nTip: run /plugin in Claude Code\n{not json\n`)
    expect((await service().available(account())).map((a) => a.id)).toEqual(['b@m'])
  })

  it('logs the command name and the exit code and nothing of the output, ids or sources', async () => {
    cli.handler = () => ({ code: 1, stdout: jsonLine({ outcome: 'failed', message: 'SECRET-MESSAGE' }), stderr: 'SECRET-STDERR' })
    await service().install(account(), 'secretname@secretmarket').catch(() => undefined)
    const text = JSON.stringify(logged)
    expect(text).not.toMatch(/SECRET/i)
    expect(logged.some((l) => l.data?.['command'] === 'install' && l.data?.['exitCode'] === 1)).toBe(true)
  })
})

describe('listing needs no CLI and no network', () => {
  it('plugins() and marketplaces() read the account files only', () => {
    write(join(configDir, 'settings.json'), { enabledPlugins: { 'a@m1': true, 'b@m2': false }, extraKnownMarketplaces: { m3: { source: {} } } })
    installedFile({ 'a@m1': [{ scope: 'user', installPath: '/a', version: '1.0.0' }], 'b@m2': [{ scope: 'user', installPath: '/b' }], 'c@m1': [{ scope: 'project', installPath: '/c' }] })
    write(join(configDir, 'plugins', 'known_marketplaces.json'), { m1: {}, m2: {} })
    const s = service()
    expect(s.plugins(account())).toEqual([
      { id: 'a@m1', name: 'a', marketplace: 'm1', version: '1.0.0', enabled: true },
      { id: 'b@m2', name: 'b', marketplace: 'm2', version: null, enabled: false }
    ])
    expect(s.marketplaces(account())).toEqual(['m1', 'm2', 'm3'])
    expect(cli.runs).toHaveLength(0)
    expect(cli.starts).toHaveLength(0)
  })

  it('an account with no files has no plugins and no marketplaces', () => {
    expect(service().plugins(account())).toEqual([])
    expect(service().marketplaces(account())).toEqual([])
  })

  it('a corrupt file is an error naming the file, never its content', () => {
    write(join(configDir, 'plugins', 'installed_plugins.json'), '{"plugins": ghp_SECRET')
    expect(() => service().plugins(account())).toThrow(/installed_plugins\.json/)
    try {
      service().plugins(account())
    } catch (e) {
      expect((e as Error).message).not.toMatch(/SECRET/)
    }
  })
})

describe('available plugins and uninstall', () => {
  it('shows what the listing says and flags what is installed', async () => {
    cli.handler = () =>
      ok(
        jsonLine({
          installed: [{ id: 'a@m' }],
          available: [
            { pluginId: 'a@m', name: 'a', description: 'Alpha', marketplaceName: 'm', source: './a' },
            { pluginId: 'b@m', name: 'b', marketplaceName: 'm', source: { source: 'command', command: 'x' } }
          ]
        })
      )
    expect(await service().available(account())).toEqual([
      { id: 'a@m', name: 'a', marketplace: 'm', description: 'Alpha', installed: true },
      { id: 'b@m', name: 'b', marketplace: 'm', description: null, installed: false }
    ])
    expect(cli.runs[0]!.args).toEqual(['plugin', 'list', '--available', '--json'])
  })

  it('uninstall runs the command and returns the plugins that are left', async () => {
    installedFile({ 'keep@m': [{ scope: 'user', installPath: '/k' }] })
    cli.handler = () => ok(jsonLine({ command: 'uninstall', outcome: 'ok' }))
    const left = await service().uninstall(account(), 'gone@m')
    expect(cli.runs[0]!.args).toEqual(['plugin', 'uninstall', 'gone@m', '--json'])
    expect(left.map((p) => p.id)).toEqual(['keep@m'])
  })
})

describe('plugin options (docs/SDK-FACTS.md, P-4)', () => {
  const schema = { greeting: { type: 'string', title: 'Greeting', description: 'Say hi', required: false }, token: { type: 'string', title: 'Token', description: 'Secret', sensitive: true } }
  /** An installed plugin whose manifest holds the schema, as `claude plugin install` leaves it under the config dir. */
  const installPlugin = (id = 'p@m', userConfig: unknown = schema): string => {
    const installPath = join(configDir, 'plugins', 'cache', 'm', 'p', '1.0.0')
    write(join(installPath, '.claude-plugin', 'plugin.json'), { name: 'p', version: '1.0.0', ...(userConfig === null ? {} : { userConfig }) })
    installedFile({ [id]: [{ scope: 'user', installPath, version: '1.0.0' }] })
    return installPath
  }

  it('refuses a manifest that is reached through a symlink pointing outside the account dir, whichever part is the link (round 2, item 1)', async () => {
    const outside = join(dir, 'outside')
    write(join(outside, '.claude-plugin', 'plugin.json'), { userConfig: schema })
    write(join(outside, 'other.json'), { userConfig: schema })
    const cache = join(configDir, 'plugins', 'cache', 'm', 'p')
    mkdirSync(cache, { recursive: true })
    const attempts: [string, () => string][] = [
      ['the plugin folder', () => (symlinkSync(outside, join(cache, 'folder-link')), join(cache, 'folder-link'))],
      ['the .claude-plugin folder', () => (mkdirSync(join(cache, 'dir-link')), symlinkSync(join(outside, '.claude-plugin'), join(cache, 'dir-link', '.claude-plugin')), join(cache, 'dir-link'))],
      ['plugin.json itself', () => (mkdirSync(join(cache, 'file-link', '.claude-plugin'), { recursive: true }), symlinkSync(join(outside, 'other.json'), join(cache, 'file-link', '.claude-plugin', 'plugin.json')), join(cache, 'file-link'))]
    ]
    for (const [what, make] of attempts) {
      installedFile({ 'p@m': [{ scope: 'user', installPath: make() }] })
      await expect(service().options(account(), 'p@m'), what).rejects.toThrow(/inside the account folder/i)
    }
    expect(cli.runs).toHaveLength(0)
  })

  it('a plugin folder that is a symlink INSIDE the account dir is fine', async () => {
    const real = join(configDir, 'plugins', 'cache', 'm', 'p', '1.0.0')
    write(join(real, '.claude-plugin', 'plugin.json'), { userConfig: schema })
    symlinkSync(real, join(configDir, 'plugins', 'cache', 'm', 'p', 'current'))
    installedFile({ 'p@m': [{ scope: 'user', installPath: join(configDir, 'plugins', 'cache', 'm', 'p', 'current') }] })
    expect((await service().options(account(), 'p@m')).map((f) => f.key)).toEqual(['greeting', 'token'])
  })

  it('a plugin with no plugin.json (a marketplace entry with strict: false declares its options in marketplace.json) has no options of its own', async () => {
    const installPath = join(configDir, 'plugins', 'cache', 'm', 'p', '1.0.0')
    mkdirSync(installPath, { recursive: true })
    installedFile({ 'p@m': [{ scope: 'user', installPath }] })
    expect(await service().options(account(), 'p@m')).toEqual([])
  })

  it('reads the schema from the installed plugin.json with no CLI call (the CLI prints saved values, a sensitive one from the keychain); a value only for a non-sensitive option, from settings.json (round 1, item 2)', async () => {
    installPlugin()
    write(join(configDir, 'settings.json'), { pluginConfigs: { 'p@m': { options: { greeting: 'hello', token: 'ghp_SECRET' } } } })
    const fields = await service().options(account(), 'p@m')
    expect(fields).toEqual([
      { key: 'greeting', title: 'Greeting', description: 'Say hi', required: false, sensitive: false, value: 'hello' },
      { key: 'token', title: 'Token', description: 'Secret', required: false, sensitive: true, value: null }
    ])
    expect(JSON.stringify(fields)).not.toContain('SECRET')
    expect(cli.runs).toHaveLength(0)
    expect(cli.starts).toHaveLength(0)
    expect(JSON.stringify(logged)).not.toMatch(/SECRET|hello/)
  })

  it('a plugin with no userConfig has no options; one that is not installed, or whose manifest is outside the account dir or unreadable, is an error', async () => {
    installPlugin('p@m', null)
    expect(await service().options(account(), 'p@m')).toEqual([])
    await expect(service().options(account(), 'nope@m')).rejects.toThrow(/not installed/i)
    installedFile({ 'p@m': [{ scope: 'user', installPath: join(dir, 'elsewhere') }] })
    write(join(dir, 'elsewhere', '.claude-plugin', 'plugin.json'), { userConfig: schema })
    await expect(service().options(account(), 'p@m')).rejects.toBeInstanceOf(AccountPluginsError)
    installPlugin()
    write(join(configDir, 'plugins', 'cache', 'm', 'p', '1.0.0', '.claude-plugin', 'plugin.json'), '{ghp_SECRET')
    const error = await service().options(account(), 'p@m').catch((e: Error) => e)
    expect(error).toBeInstanceOf(AccountPluginsError)
    expect((error as Error).message).not.toMatch(/SECRET/)
    expect(cli.runs).toHaveLength(0)
  })

  it('saves values through stdin only: no value in any argument, one JSON object on stdin', async () => {
    installPlugin()
    const s = service()
    const pending = s.configure(account(), 'p@m', { greeting: 'hi there' })
    await vi.waitFor(() => expect(cli.starts).toHaveLength(1))
    expect(cli.starts[0]!.args).toEqual(['plugin', 'configure', 'p@m', '--values-stdin', '--json'])
    expect(cli.starts[0]!.args.join(' ')).not.toContain('hi there')
    expect(cli.starts[0]!.env['CLAUDE_CONFIG_DIR']).toBe(configDir)
    const child = cli.lastChild!
    await vi.waitFor(() => expect(JSON.parse(child.written)).toEqual({ greeting: 'hi there' }))
    child.stdout.write(jsonLine({ pluginId: 'p@m', displayName: 'p', saved: ['greeting'], unconfigured: ['token'] }))
    child.finish(0)
    const fields = await pending
    expect(fields.map((f) => f.key)).toEqual(['greeting', 'token'])
    expect(JSON.stringify(logged)).not.toContain('hi there')
  })

  it('refuses a sensitive option, an unknown key, a multi-line or oversized value, before any value is written', async () => {
    installPlugin()
    const s = service()
    for (const values of [{ token: 'x' }, { nope: 'x' }, { greeting: 'a\nb' }, { greeting: 'x'.repeat(2001) }, { greeting: 5 as never }, {}, 'x' as never, null as never]) {
      await expect(s.configure(account(), 'p@m', values), JSON.stringify(values)).rejects.toBeInstanceOf(AccountPluginsError)
    }
    expect(cli.starts).toHaveLength(0)
  })

  it('shows the refusal text of the CLI when it refuses a key', async () => {
    installPlugin()
    const pending = service().configure(account(), 'p@m', { greeting: 'x' })
    await vi.waitFor(() => expect(cli.starts).toHaveLength(1))
    cli.lastChild!.stdout.write(jsonLine({ pluginId: 'p@m', refused: { message: 'This plugin has no option "greeting"' } }))
    cli.lastChild!.finish(1)
    await expect(pending).rejects.toThrow('This plugin has no option "greeting"')
  })
})

describe('the working folder of a command (round 1, item 3)', () => {
  it('is an empty private folder of Claunes, never the cwd of the app: project settings of a folder cannot leak into `plugin list`', async () => {
    cli.handler = (args) => (args[1] === 'install' ? installOk('p@m') : ok(jsonLine({ installed: [], available: [] })))
    const s = service()
    await s.install(account(), 'p@m')
    await s.available(account())
    await s.uninstall(account(), 'p@m').catch(() => undefined)
    expect(cli.options.map((o) => o?.cwd)).toEqual([neutralCwd, neutralCwd, neutralCwd])
    if (process.platform !== 'win32') expect(statSync(neutralCwd).mode & 0o777).toBe(0o700) // Unix file modes do not exist on Windows
  })

  it('also holds for the command that is given a value through stdin', async () => {
    const installPath = join(configDir, 'plugins', 'cache', 'm', 'p', '1.0.0')
    write(join(installPath, '.claude-plugin', 'plugin.json'), { userConfig: { greeting: { type: 'string', title: 'G' } } })
    installedFile({ 'p@m': [{ scope: 'user', installPath }] })
    const pending = service().configure(account(), 'p@m', { greeting: 'x' })
    await vi.waitFor(() => expect(cli.starts).toHaveLength(1))
    expect(cli.startCwds).toEqual([neutralCwd])
    cli.lastChild!.stdout.write(jsonLine({ pluginId: 'p@m', saved: ['greeting'] }))
    cli.lastChild!.finish(0)
    await pending
  })
})
