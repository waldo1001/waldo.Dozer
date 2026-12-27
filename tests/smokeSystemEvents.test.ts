import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// Slice 248 (decision 2711): hiding the window of the test copy waits at most 10 s for System Events. A macOS permission dialog
// holds `osascript` open until someone answers it; the script then says so, stops its own `osascript` and goes on.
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

function executable(path: string, script: string): void {
  writeFileSync(path, script)
  chmodSync(path, 0o755)
}

/** A scratch folder with a fake bundle (as in smokeRestart.test.ts) and a fake `osascript` for the front of PATH. */
function fakes(app: (root: string) => string, osascript: (pidFile: string) => string) {
  const root = mkdtempSync(join(tmpdir(), 'dozer-smoke-events-'))
  dirs.push(root)
  const bundle = join(root, 'Fake.app')
  mkdirSync(join(bundle, 'Contents', 'MacOS'), { recursive: true })
  executable(join(bundle, 'Contents', 'MacOS', 'Dozer'), app(root))
  const bin = join(root, 'bin')
  mkdirSync(bin)
  const pidFile = join(root, 'osascript.pids')
  pidFiles.push(pidFile)
  executable(join(bin, 'osascript'), osascript(pidFile))
  return { root, bundle, bin, pidFile }
}

// The port is one that nothing listens on: a run that gets as far as reading the window fails there and opens nothing real.
function smoke(f: { root: string; bundle: string; bin: string }) {
  const started = Date.now()
  const r = spawnSync('/bin/zsh', [SCRIPT, '9398'], {
    encoding: 'utf8',
    timeout: 45_000,
    env: { PATH: `${f.bin}:${process.env['PATH'] ?? ''}`, HOME: process.env['HOME'] ?? '', DOZER_HOME: join(f.root, 'home'), SMOKE_APP: f.bundle }
  })
  return { ...r, elapsed: Date.now() - started }
}

const REFUSING = (seconds: number) => (): string => `#!/bin/sh\nsleep ${seconds}\necho "Refused: x" >&2\nexit 78\n`
// `exec`, so the pid in the file is the process that sleeps, and stopping it leaves nothing behind.
const HANGS = (pidFile: string): string => `#!/bin/sh\necho $$ >> '${pidFile}'\nexec sleep 60\n`

// A zsh script under scripts/ with macOS tools: not available on Windows.
describe.skipIf(process.platform === 'win32')('scripts/smoke.sh and System Events (slice 248)', { timeout: 60_000 }, () => {
  it('stops an osascript without an answer after 10 s, says so, and passes the exit code of the app on', () => {
    const f = fakes(REFUSING(3), HANGS)
    const r = smoke(f)
    expect(r.status).toBe(78)
    expect(r.stderr).toContain('System Events did not answer within 10 s')
    expect(r.stderr).toContain('docs/ci-runner.md')
    expect(r.stderr).toContain('Refused: x')
    expect(r.stderr).toContain('the app exited at once with code 78')
    expect(r.stderr).not.toContain('could not hide')
    expect(r.elapsed).toBeLessThan(30_000)
    const pids = pidsIn(f.pidFile)
    expect(pids).toHaveLength(1) // one call, then no more tries
    expect(alive(pids[0] as number)).toBe(false)
  })

  it('does not speak of a dialog when osascript fails at once', () => {
    const r = smoke(fakes(REFUSING(1), () => '#!/bin/sh\nexit 1\n'))
    expect(r.status).toBe(78)
    expect(r.stderr).not.toContain('did not answer')
  })

  it('prints no second warning about the window when the app is still running', () => {
    let appPidFile = ''
    const staysUp = (root: string): string => {
      appPidFile = join(root, 'app.pid')
      pidFiles.push(appPidFile)
      return `#!/bin/sh\necho $$ >> '${appPidFile}'\nexec sleep 60\n`
    }
    const r = smoke(fakes(staysUp, HANGS))
    const line = `smoke: System Events did not answer within 10 s; a macOS permission dialog may be open on this Mac (docs/ci-runner.md). The window of pid ${pidsIn(appPidFile)[0]} was not hidden.`
    expect(r.stderr.split('\n')).toContain(line)
    expect(r.stderr).not.toContain('could not hide')
  })

  it('takes an answer of false as hidden: one call and no warning', () => {
    const f = fakes(REFUSING(5), (pidFile) => `#!/bin/sh\necho $$ >> '${pidFile}'\necho false\n`)
    const r = smoke(f)
    expect(pidsIn(f.pidFile)).toHaveLength(1)
    expect(r.stderr).not.toContain('did not answer')
    expect(r.stderr).not.toContain('could not hide')
  })

  it('calls osascript in one place only, so no other call can wait without a limit', () => {
    expect(readFileSync(SCRIPT, 'utf8').split('osascript -e')).toHaveLength(2)
  })
})
