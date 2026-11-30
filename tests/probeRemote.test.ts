import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkRemoteScratch, remoteWhere, report, withScratch } from '../scripts/probe-remote-common'
// @ts-expect-error the transport probe is plain JavaScript without typings
import { cleanupCommand, SERVER_COMMAND, sshRefusal } from '../scripts/probe-remote-transport.mjs'

// Remote access is Mac-only (slice 122 P23): /tmp, /bin/sh, mkfifo and nc -lU. Skipped on Windows only; the Mac runs it (slice 124).
const macOnly = process.platform === 'win32'

describe('probe-remote-common (slice 122a)', () => {
  let tmp: string
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-probe-remote-test-')))
  })
  afterEach(() => rmSync(tmp, { recursive: true, force: true }))

  it('checkRemoteScratch refuses the real .copilot (and .codex) even when the home is a scratch root, and returns a mkdtemp folder', () => {
    // The default where refuses the path for being outside the temp dir; a home that counted as scratch shows the real-home list itself.
    const homeAsScratch = { ...remoteWhere(), scratchRoots: [homedir()] }
    expect(() => checkRemoteScratch(join(homedir(), '.copilot', 'x'))).toThrow()
    expect(() => checkRemoteScratch(join(homedir(), '.copilot', 'x'), homeAsScratch)).toThrow(/overlaps/)
    expect(() => checkRemoteScratch(join(homedir(), '.codex', 'x'), homeAsScratch)).toThrow(/overlaps/)
    expect(checkRemoteScratch(tmp)).toBe(tmp)
  })

  it('report prints one line that parses to exactly the keys probe, ok and facts', () => {
    const lines: string[] = []
    report({ probe: 'T1', ok: true, facts: { a: 1 } }, (line) => lines.push(line))
    expect(lines).toHaveLength(1)
    expect(lines[0]).not.toContain('\n')
    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>
    expect(Object.keys(parsed).sort()).toEqual(['facts', 'ok', 'probe'])
    expect(parsed).toEqual({ probe: 'T1', ok: true, facts: { a: 1 } })
  })

  it.skipIf(macOnly)('withScratch removes the folder it made when the body throws, and never removes a folder it was given', () => {
    let made = ''
    expect(() =>
      withScratch(undefined, 'claunes-probe-remote-ws-', (dir) => {
        made = dir
        expect(existsSync(dir)).toBe(true)
        throw new Error('crash')
      })
    ).toThrow('crash')
    expect(made).toMatch(/^\/tmp\/claunes-probe-remote-ws-/)
    expect(existsSync(made)).toBe(false)
    expect(withScratch(tmp, 'x-', (dir) => dir)).toBe(tmp)
    expect(existsSync(tmp)).toBe(true)
    expect(() => withScratch(join(homedir(), '.copilot', 'x'), 'x-', () => 1)).toThrow()
  })
})

describe('probe-remote-transport ssh mode (slice 122a, fix round 1)', () => {
  it('sshRefusal refuses inside a session or Claude Code, unless PROBE_SSH_BIN names a stand-in', () => {
    expect(sshRefusal({})).toBeNull()
    expect(sshRefusal({ CLAUNES_AGENTS_SESSION: '0', CLAUDECODE: '' })).toBeNull()
    expect(sshRefusal({ CLAUNES_AGENTS_SESSION: '1' })).toMatch(/refusing: CLAUNES_AGENTS_SESSION is set/)
    expect(sshRefusal({ CLAUDECODE: '1' })).toMatch(/refusing: CLAUDECODE is set/)
    expect(sshRefusal({ CLAUNES_AGENTS_SESSION: '1', CLAUDECODE: '1' })).toMatch(/CLAUNES_AGENTS_SESSION and CLAUDECODE/)
    expect(sshRefusal({ CLAUNES_AGENTS_SESSION: '1', PROBE_SSH_BIN: '/x/ssh' })).toBeNull()
  })

  it('the script exits 2 with the refusal inside a session and starts no ssh', () => {
    const run = spawnSync(process.execPath, [join(process.cwd(), 'scripts/probe-remote-transport.mjs')], {
      env: { PATH: '/usr/bin:/bin', ELECTRON_RUN_AS_NODE: '1', CLAUNES_AGENTS_SESSION: '1', PROBE_SSH_TARGET: 'nobody@claunes-probe-unknown-host.invalid' },
      encoding: 'utf8',
      timeout: 15_000
    })
    expect(run.status).toBe(2)
    expect(run.stderr).toContain('refusing: CLAUNES_AGENTS_SESSION is set')
    expect(run.stdout).toBe('')
  })

  it('cleanupCommand names only a folder of this probe', () => {
    expect(() => cleanupCommand('/tmp/other')).toThrow('not a folder of this probe')
    expect(() => cleanupCommand('/tmp/claunes-t1.ab/../../etc')).toThrow('not a folder of this probe')
    expect(() => cleanupCommand('/etc')).toThrow('not a folder of this probe')
    expect(cleanupCommand('/tmp/claunes-t1.AbC123')).toContain('rm -r "$D"')
  })

  it.skipIf(macOnly)('the cleanup kills the server loop that still waits for a client, and its watchdog, and removes the folder', async () => {
    const server = spawn('/bin/sh', ['-c', SERVER_COMMAND], { stdio: ['ignore', 'pipe', 'ignore'] })
    const exited = new Promise<void>((resolve) => server.once('exit', () => resolve()))
    let dir = ''
    try {
      dir = await new Promise<string>((resolve, reject) => {
        let text = ''
        const timer = setTimeout(() => reject(new Error('the server printed no folder')), 10_000)
        server.stdout.on('data', (d: Buffer) => {
          text += d.toString()
          if (text.includes('\n')) {
            clearTimeout(timer)
            resolve(text.split('\n')[0]!.trim())
          }
        })
      })
      expect(dir).toMatch(/^\/tmp\/claunes-t1\.[A-Za-z0-9]+$/)
      const pattern = `[/]tmp/claunes-t1[.]${dir.split('.').pop()}/`
      const alive = (): number => spawnSync('pgrep', ['-f', pattern], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).length
      const until = Date.now() + 10_000
      while (alive() < 2 && Date.now() < until) await new Promise((r) => setTimeout(r, 100)) // cat and nc -lU
      expect(alive()).toBeGreaterThanOrEqual(2)
      const watchdog = Number(readFileSync(join(dir, 'w'), 'utf8').trim())
      expect(() => process.kill(watchdog, 0)).not.toThrow()

      // What the probe runs on the far side (here through sh instead of ssh).
      const cleaned = spawnSync('/bin/sh', ['-c', cleanupCommand(dir)], { encoding: 'utf8', timeout: 15_000 })
      expect(cleaned.status).toBe(0)
      expect(alive()).toBe(0)
      expect(existsSync(dir)).toBe(false)
      expect(() => process.kill(watchdog, 0)).toThrow()
      await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))])
    } finally {
      server.kill('SIGTERM')
      if (dir && existsSync(dir)) spawnSync('/bin/sh', ['-c', cleanupCommand(dir)])
    }
  })
})
