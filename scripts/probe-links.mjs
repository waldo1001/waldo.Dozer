// Phase 0 probe. Uses only fixture config dirs under the given scratch folder; never reads or writes real profiles.
// Usage: node scripts/probe-links.mjs <scratch-dir>
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { query } from '@anthropic-ai/claude-agent-sdk'

const run = promisify(execFile)
const root = process.argv[2]
const bin = join(process.cwd(), 'node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude')
rmSync(root, { recursive: true, force: true })
const source = join(root, 'source')
const whole = join(root, 'whole-links')
const each = join(root, 'item-links')
const second = join(root, 'second')
const market = join(root, 'market')
const cwd = join(root, 'cwd')
for (const d of [source, whole, each, second, cwd, join(each, 'skills'), join(each, 'agents'), join(each, 'commands')]) mkdirSync(d, { recursive: true })

const write = (path, text) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text) }
write(join(source, 'skills/probe-skill/SKILL.md'), '---\nname: probe-skill\ndescription: probe\n---\nprobe\n')
write(join(source, 'agents/probe-agent.md'), '---\nname: probe-agent\ndescription: probe\n---\nprobe\n')
write(join(source, 'commands/probe-cmd.md'), '---\ndescription: probe\n---\nprobe\n')
write(join(source, 'CLAUDE.md'), 'probe\n')
write(join(source, 'settings.json'), JSON.stringify({ env: { PROBE_FROM_SETTINGS: 'yes' } }, null, 2))
mkdirSync(join(source, 'plugins'), { recursive: true })

const shared = ['skills', 'agents', 'commands', 'plugins', 'CLAUDE.md', 'settings.json']
for (const item of shared) symlinkSync(join(source, item), join(whole, item))
for (const item of shared) symlinkSync(join(source, item), join(second, item))
symlinkSync(join(source, 'skills/probe-skill'), join(each, 'skills/probe-skill'))
symlinkSync(join(source, 'agents/probe-agent.md'), join(each, 'agents/probe-agent.md'))
symlinkSync(join(source, 'commands/probe-cmd.md'), join(each, 'commands/probe-cmd.md'))

const envFor = (dir, extra = {}) => ({ HOME: root, PATH: '/usr/bin:/bin', CLAUDE_CONFIG_DIR: dir, ...extra })

async function loaded(dir, label) {
  const q = query({
    prompt: (async function* () { await new Promise(() => {}) })(),
    options: { cwd, env: envFor(dir), pathToClaudeCodeExecutable: bin }
  })
  try {
    const init = await Promise.race([q.initializationResult(), new Promise((_, r) => setTimeout(() => r(new Error('init timeout')), 45000))])
    const commands = init.commands.map((c) => c.name)
    console.log(label, {
      skill: commands.includes('probe-skill'),
      command: commands.includes('probe-cmd'),
      agent: init.agents.some((a) => a.name === 'probe-agent')
    })
  } catch (e) {
    console.log(label, 'FAILED', e.message)
  } finally {
    q.close()
  }
}

await loaded(source, 'real files (control)')
await loaded(whole, 'whole folders linked')
await loaded(each, 'each item linked')

// Local marketplace with two plugins, no network.
for (const name of ['p1', 'p2']) write(join(market, `plugins/${name}/.claude-plugin/plugin.json`), JSON.stringify({ name, version: '1.0.0', description: 'probe' }))
write(join(market, '.claude-plugin/marketplace.json'), JSON.stringify({
  name: 'probe-market', owner: { name: 'probe' },
  plugins: ['p1', 'p2'].map((name) => ({ name, source: `./plugins/${name}`, description: 'probe' }))
}))
const cli = (dir, ...args) => run(bin, args, { cwd, env: envFor(dir), timeout: 60000 }).then((r) => r.stdout.trim().slice(0, 160), (e) => `ERR ${String(e.stderr || e.message).trim().slice(0, 200)}`)
console.log('marketplace add:', await cli(whole, 'plugin', 'marketplace', 'add', market))
const [a, b] = await Promise.all([cli(whole, 'plugin', 'install', 'p1@probe-market'), cli(second, 'plugin', 'install', 'p2@probe-market')])
console.log('concurrent install:', { a, b })
const installed = join(source, 'plugins/installed_plugins.json')
console.log('both recorded:', existsSync(installed) ? Object.keys(JSON.parse(readFileSync(installed, 'utf8')).plugins ?? {}) : 'no record file')
for (const [label, dir] of [['whole', whole], ['second', second]]) {
  console.log(`${label} still symlinks:`, Object.fromEntries(shared.map((i) => [i, lstatSync(join(dir, i)).isSymbolicLink()])))
}
const s = JSON.parse(readFileSync(join(source, 'settings.json'), 'utf8'))
console.log('source settings enabledPlugins:', s.enabledPlugins, 'kept env:', s.env?.PROBE_FROM_SETTINGS === 'yes')

// Telemetry override: does a session-level setting silence an export enabled in the shared file?
const telemetry = { CLAUDE_CODE_ENABLE_TELEMETRY: '1', OTEL_METRICS_EXPORTER: 'otlp', OTEL_LOGS_EXPORTER: 'otlp', OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json', OTEL_METRIC_EXPORT_INTERVAL: '500', OTEL_LOGS_EXPORT_INTERVAL: '500' }
async function exports(label, options) {
  let hits = 0
  const server = createServer((req, res) => { hits++; req.resume(); res.end('{}') })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const endpoint = `http://127.0.0.1:${server.address().port}`
  const dir = join(root, `telemetry-${label}`)
  mkdirSync(dir, { recursive: true })
  write(join(dir, 'settings.json'), JSON.stringify({ env: { ...telemetry, OTEL_EXPORTER_OTLP_ENDPOINT: endpoint } }))
  const q = query({
    prompt: (async function* () { await new Promise(() => {}) })(),
    options: { cwd, env: envFor(dir), pathToClaudeCodeExecutable: bin, ...options }
  })
  await q.initializationResult().catch(() => {})
  await new Promise((r) => setTimeout(r, 4000))
  q.close()
  await new Promise((r) => setTimeout(r, 1500))
  server.close()
  console.log(`telemetry ${label}: requests received =`, hits)
}
await exports('baseline', {})
await exports('override', { settings: { env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } } })
process.exit(0)
