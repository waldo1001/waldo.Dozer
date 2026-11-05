// Spike for decision 62: can a session on one account's config dir load a separate setup per session?
// Fixtures only. Usage: node scripts/probe-setups.mjs <scratch-dir>
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { query } from '@anthropic-ai/claude-agent-sdk'

const root = process.argv[2]
const bin = join(process.cwd(), 'node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude')
rmSync(root, { recursive: true, force: true })
const write = (p, t) => { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, t) }
const account = join(root, 'account')          // login + transcripts; also has its own user skill to see if it leaks
const source = join(root, 'source')            // like ~/.claude: real skills/agents/commands
const setup = join(root, 'setup')              // a profile, shaped as a plugin
const cwd = join(root, 'cwd')
for (const d of [account, cwd]) mkdirSync(d, { recursive: true })
write(join(account, 'skills/account-skill/SKILL.md'), '---\nname: account-skill\ndescription: x\n---\nx\n')
write(join(account, 'settings.json'), JSON.stringify({ env: { FROM_ACCOUNT: '1' } }))
write(join(source, 'skills/shared-skill/SKILL.md'), '---\nname: shared-skill\ndescription: x\n---\nx\n')
write(join(source, 'agents/shared-agent.md'), '---\nname: shared-agent\ndescription: x\n---\nx\n')
write(join(source, 'commands/shared-cmd.md'), '---\ndescription: x\n---\nx\n')
write(join(setup, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'setup-a', version: '0.0.1', description: 'probe' }))
for (const item of ['skills', 'agents', 'commands']) symlinkSync(join(source, item), join(setup, item))
write(join(setup, 'settings.json'), JSON.stringify({ env: { FROM_SETUP: '1' } }))
write(join(setup, 'CLAUDE.md'), 'probe memory\n')

async function run(label, options) {
  const q = query({ prompt: (async function* () { await new Promise(() => {}) })(), options: { cwd, pathToClaudeCodeExecutable: bin, env: { HOME: root, PATH: '/usr/bin:/bin', CLAUDE_CONFIG_DIR: account }, ...options } })
  try {
    const init = await Promise.race([q.initializationResult(), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 45000))])
    const names = init.commands.map((c) => c.name)
    const mcp = await q.mcpServerStatus().catch((e) => 'err ' + e.message)
    let memory = 'n/a'
    try { const u = await q.getContextUsage(); memory = JSON.stringify(u.memoryFiles ?? u.memory ?? Object.keys(u)).slice(0, 300) } catch (e) { memory = 'err ' + e.message }
    console.log(label, {
      commands: names.filter((n) => /shared|account|probe/.test(n)),
      agents: init.agents.map((a) => a.name).filter((n) => /shared|account/.test(n)),
      mcp: Array.isArray(mcp) ? mcp.map((m) => m.name) : mcp,
      plugins: init.plugins_applied ?? init.plugins ?? 'n/a',
      memory
    })
  } catch (e) {
    console.log(label, 'FAILED', e.message)
  } finally { q.close() }
}

await run('A account only', {})
await run('B setup as plugin, account user sources kept', { plugins: [{ type: 'local', path: setup }] })
await run('C setup as plugin, no user settings source', {
  plugins: [{ type: 'local', path: setup }],
  settingSources: ['project', 'local'],
  settings: join(setup, 'settings.json'),
  mcpServers: { 'probe-mcp': { type: 'stdio', command: '/usr/bin/true' } },
  strictMcpConfig: true
})
await run('D CLAUDE.md through additionalDirectories', {
  plugins: [{ type: 'local', path: setup }],
  settingSources: ['project', 'local'],
  additionalDirectories: [setup],
  env: { HOME: root, PATH: '/usr/bin:/bin', CLAUDE_CONFIG_DIR: account, CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' }
})
process.exit(0)
