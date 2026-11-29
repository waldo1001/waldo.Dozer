/**
 * Slice 122a probe A1: what the pinned `claude` says about its own cloud (`--cloud`, `--remote`, `--teleport`, `--remote-control`),
 * and, in live mode, what `claude --cloud` really does. The facts land in `docs/SDK-FACTS.md` ("Remote hosts (slice 122)").
 *
 *   node_modules/.bin/rolldown scripts/probe-claude-cloud.ts --platform node --format cjs --file out/probe/claude-cloud.cjs
 *   node out/probe/claude-cloud.cjs [<scratch>]                  DEFAULT MODE: no login, run by the coder; from the repo root. The scratch
 *                                                                 folder (strictly inside the temp dir) is made when not given.
 *   PROBE_CONFIG_DIR=<config dir of a Test-* account under a scratch CLAUNES_HOME> PROBE_REPO=<scratch clone of a GitHub repo> \
 *     node out/probe/claude-cloud.cjs --live                     LIVE MODE (M2): waldo, from a normal Terminal, never from a session
 *
 * Default mode runs `claude --help` on the stub-`security` fixture of `probe-panel-common.ts` (decision 114): no login, no keychain, no
 * prompt. Live mode runs `claude --cloud` with the prompt `Reply with the word ok.` on stdin, then as an argument, and `claude --teleport
 * <id>` when an id was found. It prints per run only the exit code, the count of stdout lines, whether a claude.ai URL appears (the host,
 * never the URL) and the length of any session id. It never runs `claude auth status`, a login or a logout, and never prints a token.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { buildSessionEnv } from '../src/main/profiles/env'
import { bin, makeFixture, refuseInSession } from './probe-panel-common'
import { checkRemotePath, checkRemoteScratch, refuseHome, report, safeLine } from './probe-remote-common'

const FLAGS = ['--cloud', '--remote', '--teleport', '--remote-control'] as const
const PROMPT = 'Reply with the word ok.'

/** Which of the flags a help text names, and the lines (shortened) that name them. */
function flagsIn(helpText: string): { named: string[]; lines: string[] } {
  const named = FLAGS.filter((f) => new RegExp(`(^|[\\s,|])${f.replace(/-/g, '\\-')}(?![\\w-])`, 'm').test(helpText))
  const all = helpText.split('\n')
  const lines: string[] = []
  all.forEach((l, i) => {
    if (!FLAGS.some((f) => l.includes(f))) return
    lines.push(safeLine(l.trim(), 160))
    // The description wraps onto the lines below, indented deeper than the flag.
    for (let j = i + 1; j < all.length && /^ {20,}\S/.test(all[j]!); j++) lines.push(safeLine(all[j]!.trim(), 160))
  })
  return { named: [...named], lines }
}

function defaultMode(scratchArg: string | undefined): boolean {
  const made = scratchArg === undefined
  const scratch = scratchArg ?? mkdtempSync('/tmp/claunes-claude-cloud-')
  try {
    checkRemoteScratch(scratch)
  } catch (e) {
    return refuseHome(e)
  }
  const fx = makeFixture(scratch)
  try {
    const run = spawnSync(bin, ['--help'], { env: fx.options.env as NodeJS.ProcessEnv, cwd: fx.cwd, encoding: 'utf8', timeout: 30_000 })
    const text = `${run.stdout ?? ''}\n${run.stderr ?? ''}`
    const { named, lines } = flagsIn(text)
    report({ probe: 'A1', ok: run.status === 0, facts: { mode: 'default', exitCode: run.status, helpLines: text.split('\n').length, named, lines } })
    return run.status === 0
  } finally {
    if (made) rmSync(scratch, { recursive: true, force: true })
  }
}

const jsonlCount = (dir: string): number => {
  let n = 0
  const walk = (d: string): void => {
    if (!existsSync(d)) return
    for (const name of readdirSync(d)) {
      const p = join(d, name)
      if (statSync(p).isDirectory()) walk(p)
      else if (name.endsWith('.jsonl')) n += 1
    }
  }
  walk(dir)
  return n
}

function liveMode(): boolean {
  refuseInSession()
  const configDir = process.env['PROBE_CONFIG_DIR']
  const repo = process.env['PROBE_REPO']
  if (!configDir || !repo) {
    console.error('probe: set PROBE_CONFIG_DIR and PROBE_REPO')
    return false
  }
  try {
    checkRemotePath(configDir)
    checkRemotePath(repo)
  } catch (e) {
    return refuseHome(e)
  }
  const env = buildSessionEnv({ base: { HOME: process.env['HOME'], PATH: process.env['PATH'], LANG: 'en_US.UTF-8' }, configDir }) as NodeJS.ProcessEnv
  const runs: Array<Record<string, unknown>> = []
  let id = ''
  const one = (label: string, args: string[], input?: string): void => {
    const r = spawnSync(bin, args, { env, cwd: repo, encoding: 'utf8', timeout: 180_000, ...(input !== undefined ? { input } : {}) })
    const out = r.stdout ?? ''
    const url = /https:\/\/claude\.ai\/[^\s"')]*/.exec(out)
    const found = url ? (/(session_[A-Za-z0-9]+|[0-9a-f]{8}-[0-9a-f-]{27,})/.exec(url[0])?.[1] ?? '') : (/(session_[A-Za-z0-9]+)/.exec(out)?.[1] ?? '')
    if (found && !id) id = found
    runs.push({ label, exitCode: r.status, signal: r.signal, stdoutLines: out.split('\n').filter(Boolean).length, claudeAiUrl: url !== null, sessionIdLength: found.length, stderrLast: safeLine((r.stderr ?? '').trim().split('\n').pop() ?? '', 160) })
  }
  one('cloud, prompt on stdin', ['--cloud'], PROMPT)
  one('cloud, prompt as argument', ['--cloud', PROMPT])
  let teleported: boolean | null = null
  if (id) {
    const before = jsonlCount(join(configDir, 'projects'))
    one('teleport', ['--teleport', id])
    teleported = jsonlCount(join(configDir, 'projects')) > before
  }
  report({ probe: 'A1', ok: true, facts: { mode: 'live', runs, newTranscriptAfterTeleport: teleported } })
  return true
}

const args = process.argv.slice(2)
process.exit((args[0] === '--live' ? liveMode() : defaultMode(args[0])) ? 0 : 1)
