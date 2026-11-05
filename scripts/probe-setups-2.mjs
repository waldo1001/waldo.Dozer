// Spike part 2: do settings from the setup apply, and can an installed marketplace plugin load per session? Read-only on ~/.claude.
import { mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { query } from '@anthropic-ai/claude-agent-sdk'
const root = process.argv[2]
const bin = join(process.cwd(), 'node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude')
rmSync(root, { recursive: true, force: true })
const account = join(root, 'account'); const cwd = join(root, 'cwd'); mkdirSync(account, { recursive: true }); mkdirSync(cwd, { recursive: true })
const settingsFile = join(root, 'setup-settings.json')
writeFileSync(settingsFile, JSON.stringify({ outputStyle: 'Explanatory', permissions: { deny: ['WebFetch'] } }))
const installed = JSON.parse(readFileSync(join(homedir(), '.claude/plugins/installed_plugins.json'), 'utf8')).plugins
const first = Object.entries(installed)[0]; const entry = Array.isArray(first[1]) ? first[1][0] : first[1]
const q = query({ prompt: (async function* () { await new Promise(() => {}) })(), options: {
  cwd, pathToClaudeCodeExecutable: bin, env: { HOME: root, PATH: '/usr/bin:/bin', CLAUDE_CONFIG_DIR: account },
  settingSources: ['project', 'local'], settings: settingsFile, plugins: [{ type: 'local', path: entry.installPath }] } })
const init = await q.initializationResult()
console.log({ outputStyle: init.output_style, plugin: first[0], pluginCommands: init.commands.map(c => c.name).filter(n => n.includes(':')).slice(0, 6), pluginAgents: init.agents.map(a => a.name).filter(n => n.includes(':')).slice(0, 4) })
q.close(); process.exit(0)
