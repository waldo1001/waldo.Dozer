import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { startCodexServer } from '../src/main/codex/process'

// Decision 703: when the app-server is stopped, a command it started must not survive it. A REAL child process stands in for
// `codex app-server`: a script that starts `sleep 30` the way Codex starts a command. No real Codex runs.
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
async function gone(pid: number, ms = 5000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (!alive(pid)) return true
    await sleep(50)
  }
  return !alive(pid)
}

function startFake(script: string) {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-codex-group-'))
  const file = join(dir, 'server.js')
  writeFileSync(file, script)
  const server = startCodexServer({ binary: process.execPath, args: [file], env: { CODEX_HOME: dir, PATH: '/usr/bin:/bin', ELECTRON_RUN_AS_NODE: '1' }, cwd: dir })
  const lines: string[] = []
  server.transport.onLine((line) => lines.push(line))
  return { server, lines }
}

async function childPid(lines: string[]): Promise<number> {
  for (const end = Date.now() + 10_000; Date.now() < end; ) {
    const found = lines.map((l) => JSON.parse(l) as { sleepPid?: number }).find((m) => typeof m.sleepPid === 'number')
    if (found) return found.sleepPid as number
    await sleep(50)
  }
  throw new Error('the fake server never reported its child')
}

const STARTS_SLEEP = `
const { spawn } = require('node:child_process')
const child = spawn('sleep', ['30'], { stdio: 'ignore' })
process.stdout.write(JSON.stringify({ sleepPid: child.pid }) + '\\n')
`

// Skipped on Windows: POSIX process groups (kill(-pid)) and sleep do not exist on Windows.
describe.skipIf(process.platform === 'win32')('the app-server and the commands it started end together', () => {
  it('a server that exits when its stdin closes leaves no command behind', async () => {
    const { server, lines } = startFake(`${STARTS_SLEEP}
process.stdin.on('data', () => {})
process.stdin.on('end', () => process.exit(0))
`)
    const pid = await childPid(lines)
    expect(alive(pid)).toBe(true)
    await server.stop()
    expect(await gone(pid)).toBe(true)
  }, 30_000)

  it('a server that ignores the close and SIGTERM is killed with its commands', async () => {
    const { server, lines } = startFake(`${STARTS_SLEEP}
process.stdin.on('data', () => {})
process.on('SIGTERM', () => {})
setInterval(() => {}, 1000)
`)
    const pid = await childPid(lines)
    await server.stop()
    expect(await gone(pid)).toBe(true)
  }, 30_000)

  it('a server that crashes takes its commands with it', async () => {
    const { server, lines } = startFake(`${STARTS_SLEEP}
setTimeout(() => process.exit(3), 200)
`)
    const pid = await childPid(lines)
    await new Promise<void>((resolve) => server.transport.onClose(() => resolve()))
    expect(await gone(pid)).toBe(true)
    await server.stop()
  }, 30_000)
})
