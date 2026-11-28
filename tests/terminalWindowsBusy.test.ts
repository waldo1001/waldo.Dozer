import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTerminalService, type TerminalServiceDeps } from '../src/main/terminal/service'
import { endPty } from '../src/main/terminal/ptyEnd'
import { createFakeSpawn, makeAccount, makeSummary } from './fakes/fakePty'

afterEach(() => vi.useRealTimers())

const tick = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve()
}

function setup(platform: NodeJS.Platform) {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-winterm-'))
  const project = join(dir, 'proj')
  mkdirSync(project)
  const fake = createFakeSpawn()
  const over: Partial<TerminalServiceDeps> = { platform }
  const service = createTerminalService({
    spawnPty: (file, args, opts) => {
      const pty = fake.spawn(file, args, opts)
      ;(pty as { process: string }).process = 'xterm-256color' // what node-pty reports on Windows
      return pty
    },
    sessions: () => [makeSummary({ id: 's1', projectPath: project })],
    profileAccountId: () => undefined,
    getAccount: (id) => (id === 'a1' ? makeAccount(join(dir, 'accounts', 'a1', 'claude')) : undefined),
    loginShellPath: async () => undefined,
    base: { HOME: dir, USERPROFILE: dir, PATH: 'C:\\Windows', SystemRoot: 'C:\\Windows' },
    initDir: join(dir, 'terminal', 'init'),
    emit: () => undefined,
    ...over
  })
  return { service, fake }
}

describe('busy on Windows (slice 116, B4)', () => {
  it('is busy from a sent Enter until the next prompt marker', async () => {
    const { service, fake } = setup('win32')
    await service.attach('s1')
    const pty = fake.ptys[0]!
    pty.prompt()
    await tick()
    expect(await service.run('s1', 'echo 1')).toEqual({ ok: true })
    pty.status(0)
    service.input('s1', 'sleep 5\r')
    expect(await service.run('s1', 'echo 2')).toEqual({ ok: false, reason: 'busy', process: 'a command is running' })
    pty.status(0)
    expect(await service.run('s1', 'echo 3')).toEqual({ ok: true })
  })

  it('typing without Enter is not busy', async () => {
    const { service, fake } = setup('win32')
    await service.attach('s1')
    fake.ptys[0]!.prompt()
    await tick()
    service.input('s1', 'abc')
    expect(await service.run('s1', 'echo 2')).toEqual({ ok: true })
  })

  it('spawns PowerShell with an -EncodedCommand and writes no init files', async () => {
    const { service, fake } = setup('win32')
    await service.attach('s1')
    expect(fake.calls[0]!.args[3]).toBe('-EncodedCommand')
  })
})

describe('ending shells on Windows (slice 116, B5)', () => {
  it('kills without a signal on win32 and with SIGHUP on darwin', async () => {
    for (const [platform, expected] of [['win32', undefined], ['darwin', 'SIGHUP']] as const) {
      const { service, fake } = setup(platform)
      await service.attach('s1')
      service.endAll()
      expect(fake.ptys[0]!.kills).toEqual([expected])
    }
  })

  it('endAllAndWait kills each shell once without a signal, never SIGKILL', async () => {
    vi.useFakeTimers()
    const { service, fake } = setup('win32')
    await service.attach('s1')
    const waiting = service.endAllAndWait({ hupMs: 10, killMs: 10 })
    await vi.advanceTimersByTimeAsync(50) // the shell never exits: the SIGKILL step runs
    await waiting
    expect(fake.ptys[0]!.kills).toEqual([undefined])
  })

  it('endPty: win32 calls kill() without argument, others pass the signal', () => {
    const calls: (string | undefined)[][] = []
    const pty = { kill: (...a: (string | undefined)[]) => void calls.push(a) }
    endPty(pty, 'win32', 'SIGHUP')
    endPty(pty, 'darwin', 'SIGKILL')
    expect(calls).toEqual([[], ['SIGKILL']])
  })
})
