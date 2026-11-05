/**
 * Slice 14b fixture probe (decision 63): runs the REAL `sessionSetupOptions` + `ensureSetupDir` output through the SDK and
 * reads `initializationResult()`, `mcpServerStatus()` and `getContextUsage({ detail: 'summary' })`. No login is needed and
 * no prompt is ever sent: the prompt iterable never yields, so there is no model call. Everything lives in a scratch
 * folder: a fixture "~/.claude" (the source), a fixture account dir with items of its own, a fixture HOME. It refuses a
 * scratch folder that is, or is inside, the real ~/.claude or ~/.claunes.
 *
 *   node_modules/.bin/rolldown scripts/probe-setup-options.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file <scratch>/probe.mjs
 *   node <scratch>/probe.mjs <scratch>/fixture      (run from the repo root)
 *
 * Exits 1 when a check fails. Prints one JSON document plus a PASS/FAIL line per check.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { query, type Options } from '@anthropic-ai/claude-agent-sdk'
import { ensureSetupDir } from '../src/main/setups/build'
import { sessionSetupOptions } from '../src/main/setups/options'

const root = resolve(process.argv[2] ?? '')
if (!process.argv[2]) throw new Error('usage: probe-setup-options <scratch-folder>')
for (const real of [join(homedir(), '.claude'), join(homedir(), '.claunes')]) {
  if (root === real || root.startsWith(real + sep) || real.startsWith(root + sep)) throw new Error(`refusing to use ${root}: it overlaps ${real}`)
}
rmSync(root, { recursive: true, force: true })

const source = join(root, 'source') // stands in for ~/.claude
const account = join(root, 'account') // the account config dir: login and transcripts, plus items of its own to prove they stay out
const home = join(root, 'home')
const claunesHome = join(root, 'claunes-home')
const cwd = join(root, 'cwd')
const bin = join(process.cwd(), 'node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude')

const write = (path: string, text: string): void => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}
const skill = (name: string): string => `---\nname: ${name}\ndescription: probe fixture ${name}\n---\nfixture\n`
for (const d of [home, cwd, claunesHome]) mkdirSync(d, { recursive: true })

// source ("~/.claude")
write(join(source, 'skills/shared-skill/SKILL.md'), skill('shared-skill'))
write(join(source, 'agents/shared-agent.md'), '---\nname: shared-agent\ndescription: probe fixture\n---\nfixture\n')
write(join(source, 'commands/shared-cmd.md'), '---\ndescription: probe fixture\n---\nfixture\n')
write(join(source, 'CLAUDE.md'), 'SHARED-MEMORY-MARKER: the shared memory of the fixture source\n')
const pluginPath = join(source, 'plugins/cache/fx/fx-plugin/1.0.0')
write(join(pluginPath, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'fx-plugin', version: '1.0.0', description: 'probe fixture plugin' }))
write(join(pluginPath, 'commands/fx-cmd.md'), '---\ndescription: probe fixture\n---\nfixture\n')
write(join(source, 'plugins/installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'fx-plugin@fx': [{ scope: 'user', installPath: pluginPath, version: '1.0.0' }] } }))
write(
  join(source, 'settings.json'),
  JSON.stringify({
    outputStyle: 'Explanatory',
    env: { FIXTURE_FROM_SHARED: '1', ANTHROPIC_API_KEY: 'sk-fixture-must-be-dropped' },
    apiKeyHelper: '/bin/false',
    enabledPlugins: { 'fx-plugin@fx': true },
    extraKnownMarketplaces: { fx: { source: { source: 'github', repo: 'fixture/never-fetched' } } }
  })
)

// the account: its own items and settings must NOT show up
write(join(account, 'skills/account-skill/SKILL.md'), skill('account-skill'))
write(join(account, 'agents/account-agent.md'), '---\nname: account-agent\ndescription: probe fixture\n---\nfixture\n')
write(join(account, 'commands/account-cmd.md'), '---\ndescription: probe fixture\n---\nfixture\n')
write(join(account, 'CLAUDE.md'), 'ACCOUNT-MEMORY-MARKER: memory that belongs to the account dir\n')
write(join(account, 'settings.json'), JSON.stringify({ outputStyle: 'Learning' }))
write(join(account, '.claude.json'), JSON.stringify({ mcpServers: { 'account-mcp': { type: 'stdio', command: '/usr/bin/true' } } }))

const profile = { id: 'probe-profile', sharedItems: ['skills', 'agents', 'commands', 'CLAUDE.md', 'plugins', 'settings.json'] as const, telemetryEnabled: false, mcpServerNames: ['probe-mcp'] }
const setupDir = ensureSetupDir({ id: profile.id, sharedItems: [...profile.sharedItems] }, source, { CLAUNES_HOME: claunesHome })
const options = {
  cwd,
  pathToClaudeCodeExecutable: bin,
  ...sessionSetupOptions({
    profile: { ...profile, sharedItems: [...profile.sharedItems] },
    account: { id: 'probe-account', configDir: account },
    sourceDir: source,
    setupDir,
    base: { HOME: home, PATH: '/usr/bin:/bin' },
    readJson: (path) => {
      try {
        return JSON.parse(readFileSync(path, 'utf8'))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
        throw error
      }
    },
    mcpConfigs: (names) => Object.fromEntries(names.map((n) => [n, { type: 'stdio', command: '/usr/bin/true' }]))
  })
} satisfies Options

interface Seen {
  commands: string[]
  agents: string[]
  mcp: { name: string; status: string }[] | string
  memoryFiles: { path: string; type: string }[] | string
  outputStyle: string
  account: unknown
}

async function observe(label: string, runOptions: Options): Promise<Seen> {
  // The prompt never yields: the process starts, answers the initialize request, and nothing is ever sent to a model.
  const q = query({ prompt: (async function* () { await new Promise(() => {}) })(), options: { cwd, pathToClaudeCodeExecutable: bin, ...runOptions } })
  try {
    const init = await Promise.race([q.initializationResult(), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout after 45 s')), 45_000))])
    const mcp = await q.mcpServerStatus().then((list) => list.map((m) => ({ name: m.name, status: m.status })), (e: Error) => `error: ${e.message}`)
    const memoryFiles = await q.getContextUsage({ detail: 'summary' }).then((u) => u.memoryFiles.map((f) => ({ path: f.path.replace(root, '<scratch>'), type: f.type })), (e: Error) => `error: ${e.message}`)
    return {
      commands: init.commands.map((c) => c.name).filter((n) => /shared|account|fx-/.test(n)).sort(),
      agents: init.agents.map((a) => a.name).filter((n) => /shared|account/.test(n)).sort(),
      mcp,
      memoryFiles,
      outputStyle: init.output_style,
      account: init.account
    }
  } finally {
    q.close()
    console.error(`[${label}] done`)
  }
}

// A second profile on the same account that shares nothing and selects no server: `settings` is `{}`, only the setup plugin is passed.
const bareProfile = { id: 'probe-bare', sharedItems: [] as never[], telemetryEnabled: true, mcpServerNames: [] as string[] }
const bareSetupDir = ensureSetupDir(bareProfile, source, { CLAUNES_HOME: claunesHome })
const bareOptions = {
  cwd,
  pathToClaudeCodeExecutable: bin,
  ...sessionSetupOptions({ profile: bareProfile, account: { id: 'probe-account', configDir: account }, sourceDir: source, setupDir: bareSetupDir, base: { HOME: home, PATH: '/usr/bin:/bin' }, readJson: () => undefined, mcpConfigs: () => ({}) })
} satisfies Options

const real = await observe('real sessionSetupOptions output', options)
// Control: the same fixture but with the account's user source read (default settingSources). It must show the account items,
// which proves the fixture would reveal a leak.
const bare = await observe('bare profile: nothing shared', bareOptions)
const control = await observe('control: user source on', { env: options.env, plugins: options.plugins })

const has = (list: string[], pattern: RegExp): boolean => list.some((n) => pattern.test(n))
const text = JSON.stringify(real.memoryFiles)
const checks: [string, boolean][] = [
  ['shared skill loads as shared:shared-skill', has(real.commands, /^shared:shared-skill$/)],
  ['shared command loads as shared:shared-cmd', has(real.commands, /^shared:shared-cmd$/)],
  ['shared agent loads as shared:shared-agent', has(real.agents, /^shared:shared-agent$/)],
  ['the enabled marketplace plugin loads by installPath', has(real.commands, /^fx-plugin:fx-cmd$/)],
  ['account skill does NOT load', !has(real.commands, /account-skill/)],
  ['account command does NOT load', !has(real.commands, /account-cmd/)],
  ['account agent does NOT load', !has(real.agents, /account-agent/)],
  ['account MCP server (user scope in the account\'s .claude.json) is NOT listed', Array.isArray(real.mcp) && !real.mcp.some((m) => m.name === 'account-mcp')],
  ['selected MCP server probe-mcp is listed', Array.isArray(real.mcp) && real.mcp.some((m) => m.name === 'probe-mcp')],
  ['shared CLAUDE.md is a memory file', Array.isArray(real.memoryFiles) && /setup\/CLAUDE\.md|source\/CLAUDE\.md/.test(text)],
  ['account CLAUDE.md is NOT a memory file', Array.isArray(real.memoryFiles) && !/account\/CLAUDE\.md/.test(text)],
  ['output style from the shared settings applies (Explanatory, not the account\'s Learning)', real.outputStyle === 'Explanatory'],
  ['bare profile (nothing shared, same account): no shared: item, no fx plugin, no memory file, no server', bare.commands.length === 0 && bare.agents.length === 0 && Array.isArray(bare.mcp) && bare.mcp.length === 0 && Array.isArray(bare.memoryFiles) && bare.memoryFiles.length === 0],
  ['bare profile: same account config dir as the first profile, different setup folder', bareOptions.env['CLAUDE_CONFIG_DIR'] === options.env['CLAUDE_CONFIG_DIR'] && bareSetupDir !== setupDir],
  ['bare profile: output style is Claude Code\'s default, not the account\'s Learning', bare.outputStyle !== 'Learning'],
  ['control run shows the account items (the fixture can detect a leak)', has(control.commands, /account-skill|account-cmd/) || has(control.agents, /account-agent/)]
]
console.log(JSON.stringify({ setupDir: setupDir.replace(root, '<scratch>'), options: { settingSources: options.settingSources, plugins: options.plugins.map((p) => p.path.replace(root, '<scratch>')), mcpServers: Object.keys(options.mcpServers), additionalDirectories: options.additionalDirectories?.map((d) => d.replace(root, '<scratch>')), settings: options.settings, memorySwitch: options.env['CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD'] }, real, bare, control }, null, 2))
let failed = 0
for (const [name, ok] of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
  if (!ok) failed += 1
}
process.exit(failed === 0 ? 0 : 1)
