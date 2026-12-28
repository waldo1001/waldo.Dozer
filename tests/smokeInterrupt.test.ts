import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// Slice 249 (decision 2718): Ctrl-C or SIGTERM after the launch stops the waiting `osascript` and the test copy that
// scripts/smoke.sh started, both by their own process id. zsh gives background processes no Ctrl-C.
const SCRIPT = resolve(__dirname, '../scripts/smoke.sh')
const dirs: string[] = []
const pidFiles: string[] = []

afterEach(() => {
  // Only pids that the fakes of this file wrote down are stopped.
  for (const file of pidFiles.splice(0)) for (const pid of pidsIn(file)) if (alive(pid)) process.kill(pid, 'SIGKILL')
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function pidsIn(file: string): number[] {
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8').split('\n').map(Number).filter((pid) => Number.isInteger(pid) && pid > 0)
}

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

async function until(holds: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  while (!holds()) {
    if (Date.now() > end) return false
    await sleep(50)
  }
  return true
}

/** The pids of the list that are still alive 5 s later at the latest: a stopped process takes a moment to go. */
async function stillAlive(pids: number[]): Promise<number[]> {
  await until(() => !pids.some(alive), 5_000)
  return pids.filter(alive)
}

function executable(path: string, script: string): void {
  writeFileSync(path, script)
  chmodSync(path, 0o755)
}

// `exec`, so the pid in the file is the process that sleeps, and stopping it leaves nothing behind.
const HANGS = (pidFile: string): string => `#!/bin/sh\necho $$ >> '${pidFile}'\nexec sleep 60\n`
const ANSWERS_FALSE = (pidFile: string): string => `#!/bin/sh\necho $$ >> '${pidFile}'\necho false\n`

/** A scratch folder with a fake bundle whose app stays up, and a fake `osascript` for the front of PATH. */
function fakes(osascript: (pidFile: string) => string) {
  const root = mkdtempSync(join(tmpdir(), 'dozer-smoke-interrupt-'))
  dirs.push(root)
  const bundle = join(root, 'Fake.app')
  mkdirSync(join(bundle, 'Contents', 'MacOS'), { recursive: true })
  const appPids = join(root, 'app.pid')
  executable(join(bundle, 'Contents', 'MacOS', 'Dozer'), HANGS(appPids))
  const bin = join(root, 'bin')
  mkdirSync(bin)
  const osascriptPids = join(root, 'osascript.pids')
  executable(join(bin, 'osascript'), osascript(osascriptPids))
  pidFiles.push(appPids, osascriptPids)
  return { root, bundle, bin, appPids, osascriptPids }
}

/**
 * Starts the script in a process group of its own (`detached`), so a signal to that group reaches what Ctrl-C would reach and
 * nothing of this test run. The port is one that nothing listens on.
 */
function start(f: ReturnType<typeof fakes>, extra: Record<string, string> = {}) {
  const child = spawn('/bin/zsh', [SCRIPT, '9398'], {
    detached: true,
    stdio: 'ignore',
    env: { PATH: `${f.bin}:${process.env['PATH'] ?? ''}`, HOME: process.env['HOME'] ?? '', DOZER_HOME: join(f.root, 'home'), SMOKE_APP: f.bundle, ...extra }
  })
  const pid = child.pid
  // Never signal a group without a real id: -0 would be the group of this test run.
  if (!pid || pid <= 1) throw new Error('the script did not start')
  const ended = new Promise<number | NodeJS.Signals | null>((done) => child.on('exit', (code, signal) => done(code ?? signal)))
  return { pid, ended }
}

const bothStarted = (f: ReturnType<typeof fakes>): Promise<boolean> => until(() => pidsIn(f.appPids).length > 0 && pidsIn(f.osascriptPids).length > 0, 20_000)

// A zsh script under scripts/ with macOS tools and process groups: not available on Windows.
describe.skipIf(process.platform === 'win32')('scripts/smoke.sh and Ctrl-C (slice 249)', { timeout: 60_000 }, () => {
  it('stops the waiting osascript and the test copy on Ctrl-C, exit code 130', async () => {
    const f = fakes(HANGS)
    const s = start(f)
    expect(await bothStarted(f)).toBe(true)
    const own = [...pidsIn(f.appPids), ...pidsIn(f.osascriptPids)]
    expect(own.filter(alive)).toHaveLength(2)
    process.kill(-s.pid, 'SIGINT')
    expect(await s.ended).toBe(130)
    expect(await stillAlive(own)).toEqual([])
  })

  it('stops the test copy on Ctrl-C while the script waits before it reads the window', async () => {
    const f = fakes(ANSWERS_FALSE)
    const s = start(f)
    expect(await bothStarted(f)).toBe(true)
    await sleep(1_000) // the script is in its 3 s wait
    const app = pidsIn(f.appPids)
    expect(app.filter(alive)).toHaveLength(1)
    process.kill(-s.pid, 'SIGINT')
    expect(await s.ended).toBe(130)
    expect(await stillAlive(app)).toEqual([])
  })

  it('stops both on SIGTERM to the script alone, exit code 143', async () => {
    const f = fakes(HANGS)
    const s = start(f)
    expect(await bothStarted(f)).toBe(true)
    const own = [...pidsIn(f.appPids), ...pidsIn(f.osascriptPids)]
    expect(own.filter(alive)).toHaveLength(2)
    process.kill(s.pid, 'SIGTERM')
    expect(await s.ended).toBe(143)
    expect(await stillAlive(own)).toEqual([])
  })

  // Review round 1: zsh runs a trap only after the foreground command has ended, and one read of read-window.mjs has no time limit.
  // With SMOKE_APP set the script calls `node` for that read only, so the fake hangs there.
  it('stops the test copy and the window read on SIGTERM while that read hangs, exit code 143', async () => {
    const f = fakes(ANSWERS_FALSE)
    const nodePids = join(f.root, 'node.pids')
    executable(join(f.bin, 'node'), HANGS(nodePids))
    pidFiles.push(nodePids)
    const s = start(f)
    expect(await until(() => pidsIn(nodePids).length > 0, 20_000)).toBe(true)
    const app = pidsIn(f.appPids)
    expect(app.filter(alive)).toHaveLength(1)
    process.kill(s.pid, 'SIGTERM')
    expect(await Promise.race([s.ended, sleep(5_000).then(() => 'still running after 5 s')])).toBe(143)
    expect(await stillAlive([...app, ...pidsIn(nodePids)])).toEqual([])
  })

  it('stops the test copy on Ctrl-C with SMOKE_KEEP=1 too', async () => {
    const f = fakes(HANGS)
    const s = start(f, { SMOKE_KEEP: '1' })
    expect(await bothStarted(f)).toBe(true)
    const app = pidsIn(f.appPids)
    expect(app.filter(alive)).toHaveLength(1)
    process.kill(-s.pid, 'SIGINT')
    expect(await s.ended).toBe(130)
    expect(await stillAlive(app)).toEqual([])
  })
})
