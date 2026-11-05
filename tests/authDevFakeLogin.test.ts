import { describe, expect, it } from 'vitest'
import { createFakeLoginCli } from '../src/main/auth/devFakeLogin'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('dev fake login (CLAUNES_FAKE_LOGIN=1)', () => {
  it('prints a URL and the paste prompt, waits for a line on stdin, then exits 0 and echoes it', async () => {
    const cli = createFakeLoginCli({ run: async () => ({ code: 0, stdout: '', stderr: '' }), start: () => { throw new Error('real start') } })
    const child = cli.start(['auth', 'login', '--claudeai'], { PATH: process.env['PATH'] ?? '' })
    let out = ''
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (c: string) => (out += c))
    const closed = new Promise<number | null>((resolve) => child.once('close', (code) => resolve(code)))
    await wait(800)
    expect(out).toContain('https://')
    expect(out).toContain('Paste code here if prompted')
    expect(child.exitCode).toBeNull()
    child.stdin?.write('fake#code\n')
    expect(await closed).toBe(0)
    expect(out).toContain('fake#code')
  }, 15_000)

  it('can be killed', async () => {
    const cli = createFakeLoginCli({ run: async () => ({ code: 0, stdout: '', stderr: '' }), start: () => { throw new Error('real start') } })
    const child = cli.start(['auth', 'login', '--claudeai'], {})
    const closed = new Promise((resolve) => child.once('close', resolve))
    await wait(500)
    child.kill('SIGTERM')
    await closed
    expect(child.killed).toBe(true)
  }, 15_000)

  it('leaves every other command to the wrapped runner', async () => {
    let started = false
    const real = { run: async () => ({ code: 0, stdout: 'status', stderr: '' }), start: () => { started = true; return {} as never } }
    const cli = createFakeLoginCli(real)
    expect((await cli.run(['auth', 'status', '--json'], {})).stdout).toBe('status')
    cli.start(['something', 'else'], {})
    expect(started).toBe(true)
  })
})
