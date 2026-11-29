/**
 * Slice 122a probe G1: what the pinned GitHub Copilot SDK declares for cloud sessions (`cloud` in `SessionConfig`, `isRemote` in
 * `SessionMetadata`), and, in live mode, what a session with `cloud` set does. The facts land in `docs/COPILOT-FACTS.md`
 * ("Remote hosts (slice 122)").
 *
 *   node_modules/.bin/rolldown scripts/probe-copilot-cloud.ts --platform node --format cjs --file out/probe/copilot-cloud.cjs --no-codeSplitting
 *   node out/probe/copilot-cloud.cjs                          DEFAULT MODE: no login, no runtime, no `security`; prints declaration text of
 *                                                              the pinned typings (node_modules/@github/copilot-sdk/dist/types.d.ts)
 *   PROBE_COPILOT_HOME=<scratch COPILOT_HOME of a Test-* account> node out/probe/copilot-cloud.cjs --live <scratch>
 *                                                              LIVE MODE (M4): waldo, from a normal Terminal, never from a session
 *
 * Live mode starts the runtime the way the app does (`createCopilotClient`, the arguments of decision 723 unchanged) on a scratch HOME and
 * the given COPILOT_HOME, creates one session with `cloud` set as the typing allows (`PROBE_REPO=owner/name` adds the repository), and
 * prints the event type names and `isRemote` of that session. It never prints a login or a token and never reads the real `~/.copilot`.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createCopilotClient, stopCopilotClient } from '../src/main/copilot/client'
import { buildCopilotEnv, ensureCopilotGhStub } from '../src/main/copilot/env'
import { bundledCopilotRuntimePath } from '../src/main/copilot/runtime'
import { refuseInSession } from './probe-panel-common'
import { checkRemotePath, checkRemoteScratch, refuseHome, report } from './probe-remote-common'

const TYPINGS = join(process.cwd(), 'node_modules', '@github', 'copilot-sdk', 'dist', 'types.d.ts')

/** The block comment (if any) and the declaration line of `member` inside `interface <name> { ... }`. */
function declarationOf(source: string, name: string, member: string): string | null {
  const start = source.search(new RegExp(`export interface ${name}\\b`))
  if (start < 0) return null
  const body = source.slice(start)
  const end = body.search(/\n}\n/)
  const lines = body.slice(0, end < 0 ? undefined : end).split('\n')
  const at = lines.findIndex((l) => new RegExp(`^\\s+${member}\\??:`).test(l))
  if (at < 0) return null
  let from = at
  while (from > 0 && /^\s*(\*|\/\*\*|\*\/)/.test(lines[from - 1]!)) from -= 1
  return lines.slice(from, at + 1).map((l) => l.trim()).join('\n')
}
const interfaceText = (source: string, name: string): string | null => {
  const start = source.search(new RegExp(`export interface ${name}\\b`))
  if (start < 0) return null
  const rest = source.slice(start)
  const end = rest.indexOf('\n}\n')
  return end < 0 ? rest : rest.slice(0, end + 2)
}

function defaultMode(): boolean {
  if (!existsSync(TYPINGS)) {
    console.error('probe: the typings of the Copilot SDK are not installed; run from the repo root')
    return false
  }
  const source = readFileSync(TYPINGS, 'utf8')
  const cloud = declarationOf(source, 'SessionConfig', 'cloud')
  const isRemote = declarationOf(source, 'SessionMetadata', 'isRemote')
  report({
    probe: 'G1',
    ok: cloud !== null && isRemote !== null,
    facts: {
      mode: 'default',
      cloudInSessionConfig: cloud,
      isRemoteInSessionMetadata: isRemote,
      CloudSessionOptions: interfaceText(source, 'CloudSessionOptions'),
      CloudSessionRepository: interfaceText(source, 'CloudSessionRepository')
    }
  })
  return cloud !== null && isRemote !== null
}

async function liveMode(): Promise<boolean> {
  refuseInSession()
  const copilotHome = process.env['PROBE_COPILOT_HOME']
  const scratchArg = process.argv[3]
  if (!copilotHome || !scratchArg) {
    console.error('probe: set PROBE_COPILOT_HOME and give a scratch folder: --live <scratch>')
    return false
  }
  let scratch: string
  try {
    checkRemotePath(copilotHome)
    scratch = checkRemoteScratch(scratchArg)
  } catch (e) {
    return refuseHome(e)
  }
  const home = join(scratch, 'home')
  const cache = join(scratch, 'cache')
  const work = join(scratch, 'work')
  const binDir = join(scratch, 'copilot-bin')
  for (const d of [home, cache, work]) mkdirSync(d, { recursive: true })
  ensureCopilotGhStub(binDir)
  const env = buildCopilotEnv({ base: { HOME: home, PATH: process.env['PATH'], LANG: 'en_US.UTF-8' }, copilotHome, cacheHome: cache, binDir })
  const client = createCopilotClient({ runtimePath: bundledCopilotRuntimePath(), copilotHome, cwd: work, version: '0.0.0-probe', env })
  const events: string[] = []
  let isRemote: boolean | null = null
  let error: string | null = null
  try {
    const repo = (process.env['PROBE_REPO'] ?? '').split('/')
    const cloud = repo.length === 2 && repo[0] && repo[1] ? { repository: { owner: repo[0], name: repo[1] } } : {}
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const session: any = await (client as any).createSession({ workingDirectory: work, onPermissionRequest: () => ({ kind: 'reject' }), cloud })
    session.on?.((e: { type?: string }) => events.push(String(e.type)))
    await new Promise((r) => setTimeout(r, 8000))
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const listed: any[] = await (client as any).listSessions()
    const mine = listed.find((s) => s.sessionId === session.sessionId)
    isRemote = mine ? Boolean(mine.isRemote) : null
  } catch (e) {
    error = e instanceof Error ? e.constructor.name : 'error'
  } finally {
    await stopCopilotClient(client)
  }
  report({ probe: 'G1', ok: error === null, facts: { mode: 'live', eventTypes: [...new Set(events)], isRemote, error } })
  return error === null
}

void (async () => {
  const ok = process.argv[2] === '--live' ? await liveMode() : defaultMode()
  process.exit(ok ? 0 : 1)
})()
