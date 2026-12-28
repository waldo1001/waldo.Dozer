import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeDebugPort, type FakeRead } from './fakes/fakeDebugPort'

// The Fake SDK badge is drawn after the first render, once the app has answered. On a slow CI runner the one read of the window came before
// it. With a text to wait for, scripts/read-window.mjs reads again until that text is there or the limit is over.
const SMOKE = resolve(__dirname, '../scripts/smoke.sh')
const READ_WINDOW = resolve(__dirname, '../scripts/read-window.mjs')
const BANNER = 'Test copy — not your real app'
const EARLY = { text: BANNER }
const BADGE = { text: `${BANNER}\nFake SDK` }

const cleanups: (() => unknown)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function debugPort(answer: (read: number) => FakeRead) {
  const fake = await fakeDebugPort(answer)
  cleanups.push(fake.stop)
  return fake
}

/** Runs to the end without blocking this process: the fake port answers from here. */
async function run(command: string, args: string[], env: NodeJS.ProcessEnv) {
  const started = Date.now()
  const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  cleanups.push(() => child.kill('SIGKILL'))
  let stdout = ''
  let stderr = ''
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk))
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk))
  const status = await new Promise<number | null>((done) => child.on('close', done))
  return { status, stdout, stderr, elapsed: Date.now() - started }
}

// Vitest runs under Electron's Node (scripts/run-tests.mjs), so the child needs the same switch.
const readWindow = (port: number, ...wait: string[]) => run(process.execPath, [READ_WINDOW, String(port), ...wait], { ...process.env, ELECTRON_RUN_AS_NODE: '1' })

// No upper limit on the time here: a wait that does not end meets the test timeout of vitest.config.mts.
describe('scripts/read-window.mjs with a text to wait for', () => {
  it('reads again until the text is there, and prints that read', async () => {
    const fake = await debugPort((read) => (read < 3 ? EARLY : BADGE))
    const r = await readWindow(fake.port, 'Fake SDK', '20')
    expect(r).toMatchObject({ status: 0, stdout: `${BADGE.text}\n` })
    expect(fake.reads()).toBe(3)
  })

  it('prints the last text at the limit when the text never comes', async () => {
    const fake = await debugPort((read) => ({ text: `${BANNER} ${read}` }))
    const r = await readWindow(fake.port, 'Fake SDK', '3')
    expect(r.status).toBe(0)
    expect(fake.reads()).toBeGreaterThan(1)
    expect(r.stdout).toMatch(new RegExp(`^${BANNER} \\d+\\n$`))
    expect(r.stdout).not.toBe(`${BANNER} 1\n`)
    expect(r.elapsed).toBeGreaterThanOrEqual(3_000)
  })

  it('prints the last text at the limit when a later read gets no answer', async () => {
    const fake = await debugPort((read) => (read === 1 ? EARLY : 'silent'))
    expect(await readWindow(fake.port, 'Fake SDK', '3')).toMatchObject({ status: 0, stdout: `${EARLY.text}\n` })
  })

  it('prints the last text at the limit when a later answer has no text', async () => {
    const fake = await debugPort((read) => (read === 1 ? EARLY : {}))
    expect(await readWindow(fake.port, 'Fake SDK', '3')).toMatchObject({ status: 0, stdout: `${EARLY.text}\n` })
  })

  it('waits for the page itself too, and fails at the limit when no read gave a text', async () => {
    const late = await debugPort((read) => (read < 3 ? 'no page' : BADGE))
    expect(await readWindow(late.port, 'Fake SDK', '20')).toMatchObject({ status: 0, stdout: `${BADGE.text}\n` })
    const never = await debugPort(() => 'no page')
    const r = await readWindow(never.port, 'Fake SDK', '3')
    expect(r).toMatchObject({ status: 1, stdout: '' })
    expect(r.stderr).toContain('webSocketDebuggerUrl') // the message docs/ci-runner.md names
  })

  it('reads once without a text to wait for', async () => {
    const fake = await debugPort(() => EARLY)
    expect(await readWindow(fake.port)).toMatchObject({ status: 0, stdout: `${EARLY.text}\n` })
    expect(fake.reads()).toBe(1)
  })
})

// A zsh script under scripts/ with macOS tools: not available on Windows.
describe.skipIf(process.platform === 'win32')('scripts/smoke.sh and the Fake SDK badge', { timeout: 60_000 }, () => {
  function executable(path: string, script: string): void {
    writeFileSync(path, script)
    chmodSync(path, 0o755)
  }

  /** The script on a fake bundle whose app only sleeps, with a fake `osascript` that says hidden; the window is the fake port. */
  async function smoke(port: number, extra: Record<string, string>) {
    const root = mkdtempSync(join(tmpdir(), 'dozer-smoke-badge-'))
    cleanups.push(() => rmSync(root, { recursive: true, force: true }))
    const bundle = join(root, 'Fake.app')
    const bin = join(root, 'bin')
    mkdirSync(join(bundle, 'Contents', 'MacOS'), { recursive: true })
    mkdirSync(bin)
    const pidFile = join(root, 'app.pid')
    executable(join(bundle, 'Contents', 'MacOS', 'Dozer'), `#!/bin/sh\necho $$ > '${pidFile}'\nexec sleep 60\n`)
    executable(join(bin, 'osascript'), '#!/bin/sh\necho false\n')
    const appAlive = (): boolean => {
      try {
        return process.kill(Number(readFileSync(pidFile, 'utf8')), 0)
      } catch {
        return false
      }
    }
    cleanups.push(() => {
      if (existsSync(pidFile) && appAlive()) process.kill(Number(readFileSync(pidFile, 'utf8')), 'SIGKILL')
    })
    const r = await run('/bin/zsh', [SMOKE, String(port)], {
      PATH: `${bin}:${process.env['PATH'] ?? ''}`,
      HOME: process.env['HOME'] ?? '',
      DOZER_HOME: join(root, 'home'),
      SMOKE_APP: bundle,
      ...extra
    })
    return { ...r, appAlive }
  }

  it('waits for the badge with DOZER_FAKE_SDK=1, then stops the copy', async () => {
    const fake = await debugPort((read) => (read < 3 ? EARLY : BADGE))
    const r = await smoke(fake.port, { DOZER_FAKE_SDK: '1' })
    expect(r).toMatchObject({ status: 0, stdout: `${BADGE.text}\n` })
    await expect.poll(r.appAlive, { timeout: 30_000 }).toBe(false)
  })

  it('reads once without DOZER_FAKE_SDK', async () => {
    const fake = await debugPort(() => EARLY)
    expect(await smoke(fake.port, {})).toMatchObject({ status: 0, stdout: `${EARLY.text}\n` })
    expect(fake.reads()).toBe(1)
  })
})
