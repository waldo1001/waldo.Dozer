/**
 * Slice 122a probe C1: what the pinned Codex (`@openai/codex-darwin-*`) says about its cloud, listen and remote options. The facts
 * land in `docs/CODEX-FACTS.md` ("Remote hosts (slice 122)").
 *
 *   node_modules/.bin/rolldown scripts/probe-codex-cloud.ts --platform node --format cjs --file out/probe/codex-cloud.cjs
 *   node out/probe/codex-cloud.cjs [<scratch>]      DEFAULT MODE (the only one): no login; from the repo root. The scratch folder
 *                                                    (strictly inside the temp dir) is made when not given.
 *
 * Runs `codex --help`, `codex cloud --help` and `codex app-server --help` on a scratch HOME and a scratch CODEX_HOME (never `~/.codex`).
 * Prints the exit codes and the option lines that contain `cloud`, `listen` or `remote`. Never starts a login, a server or a session.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { bundledCodexPath } from '../src/main/codex/binary'
import { checkRemoteScratch, refuseHome, report, safeLine } from './probe-remote-common'

const COMMANDS: string[][] = [['--help'], ['cloud', '--help'], ['app-server', '--help']]

const made = process.argv[2] === undefined
const scratch = process.argv[2] ?? mkdtempSync('/tmp/claunes-codex-cloud-')
try {
  checkRemoteScratch(scratch)
} catch (e) {
  refuseHome(e)
}
const home = join(scratch, 'home')
const codexHome = join(scratch, 'codex-home')
mkdirSync(home, { recursive: true })
mkdirSync(codexHome, { recursive: true })
const env = { HOME: home, CODEX_HOME: codexHome, PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8' }
const codex = bundledCodexPath()
const results = COMMANDS.map((args) => {
  const r = spawnSync(codex, args, { env, cwd: scratch, encoding: 'utf8', timeout: 30_000 })
  const text = `${r.stdout ?? ''}\n${r.stderr ?? ''}`
  const lines = text.split('\n').filter((l) => /cloud|listen|remote/i.test(l)).map((l) => safeLine(l.trim(), 160))
  return { command: `codex ${args.join(' ')}`, exitCode: r.status, lines }
})
if (made) rmSync(scratch, { recursive: true, force: true })
const ok = results.every((r) => r.exitCode === 0)
report({ probe: 'C1', ok, facts: { mode: 'default', results } })
process.exit(ok ? 0 : 1)
