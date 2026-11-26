import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { realSpawnPty } from '../src/main/terminal/ptyHost'

// T23: the real node-pty, /bin/sh, a temp cwd. No claude, no account.
// Skipped on Windows: needs /bin/sh; Windows starts PowerShell (slice 116).
describe.skipIf(process.platform === 'win32')('realSpawnPty (T23)', () => {
  it('echoes, resizes and ends on kill', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'claunes-pty-'))
    const pty = realSpawnPty('/bin/sh', [], { name: 'xterm-256color', cols: 80, rows: 24, cwd, env: { PATH: '/usr/bin:/bin', HOME: cwd, TERM: 'xterm-256color' } })
    let data = ''
    pty.onData((d) => (data += d))
    const exited = new Promise<{ exitCode: number; signal?: number }>((resolve) => pty.onExit(resolve))
    pty.write('echo pty-ok\r')
    const end = Date.now() + 15_000
    while (!data.includes('pty-ok') && Date.now() < end) await new Promise((r) => setTimeout(r, 25))
    expect(data).toContain('pty-ok')
    expect(() => pty.resize(100, 30)).not.toThrow()
    expect(pty.pid).toBeGreaterThan(0)
    pty.kill()
    const result = await Promise.race([exited, new Promise<null>((r) => setTimeout(() => r(null), 10_000))])
    expect(result).not.toBeNull()
  })
})
