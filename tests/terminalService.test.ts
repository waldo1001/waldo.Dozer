import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaunesEvents, SessionSummary } from '../src/shared/contracts'
import { createTerminalService, type TerminalServiceDeps } from '../src/main/terminal/service'
import { createFakeSpawn, makeAccount, makeSummary } from './fakes/fakePty'

afterEach(() => vi.useRealTimers())

const tick = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve()
}

const SECRET = 'FAKE-SECRET-0123456789-0123456789-ABCD'

function setup(over: Partial<TerminalServiceDeps> = {}, summary: Partial<SessionSummary> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-term-'))
  const project = join(dir, 'proj')
  mkdirSync(project)
  const configDir = join(dir, 'accounts', 'a1', 'claude')
  const fake = createFakeSpawn()
  const events: { event: string; payload: ClaunesEvents['terminal:data'] & ClaunesEvents['terminal:exit'] }[] = []
  const sessions: SessionSummary[] = [makeSummary({ id: 's1', projectPath: project, ...summary })]
  const service = createTerminalService({
    platform: 'darwin',
    spawnPty: fake.spawn,
    sessions: () => sessions,
    profileAccountId: () => undefined,
    getAccount: (id) => (id === 'a1' ? makeAccount(configDir) : undefined),
    loginShellPath: async () => '/opt/login/bin:/usr/bin',
    base: { HOME: dir, USER: 'u', SHELL: '/bin/zsh', PATH: '/usr/bin', SSH_AUTH_SOCK: SECRET, ANTHROPIC_API_KEY: 'sk-leak-12345678' },
    initDir: join(dir, 'terminal', 'init'),
    emit: (event, payload) => events.push({ event, payload: payload as never }),
    ...over
  })
  return { service, fake, events, sessions, project, configDir, dir }
}

describe('attach and the spawn (T5, T16)', () => {
  it('spawns zsh -l in the project folder with the scrubbed account env, and no env value in argv', async () => {
    const { service, fake, project, configDir } = setup()
    const snapshot = await service.attach('s1')
    expect(fake.calls).toHaveLength(1)
    const call = fake.calls[0]!
    expect(call.file).toBe('/bin/zsh')
    expect(call.args).toEqual(['-l'])
    expect(call.opts).toMatchObject({ name: 'xterm-256color', cols: 80, rows: 24, cwd: project })
    expect(call.opts.env['CLAUDE_CONFIG_DIR']).toBe(configDir)
    expect(call.opts.env['ANTHROPIC_API_KEY']).toBeUndefined()
    expect(call.opts.env['PATH']).toBe('/opt/login/bin:/usr/bin')
    expect(call.opts.env['SSH_AUTH_SOCK']).toBe(SECRET)
    for (const value of Object.values(call.opts.env)) {
      if (value.length >= 8) expect(call.args.some((a) => a === value || a.includes(SECRET))).toBe(false)
    }
    expect(snapshot).toMatchObject({ sessionId: 's1', generation: 1, state: 'running', seq: 0, buffer: '', shell: 'zsh', exitCode: null, busyProcess: null })
  })

  // A POSIX shell by absolute path: Windows starts PowerShell instead (slice 116).
  it.skipIf(process.platform === 'win32')('bash gets --rcfile and no ZDOTDIR', async () => {
    const { service, fake } = setup({ base: { HOME: '/h', SHELL: '/bin/bash', PATH: '/usr/bin' } })
    await service.attach('s1')
    expect(fake.calls[0]!.file).toBe('/bin/bash')
    expect(fake.calls[0]!.args[0]).toBe('--rcfile')
    expect(fake.calls[0]!.args[1]).toMatch(/terminal\/init\/bash\/bashrc$/)
    expect(fake.calls[0]!.opts.env['ZDOTDIR']).toBeUndefined()
  })

  it('two attach calls make one spawn; after an exit attach reports exited and a run starts generation 2', async () => {
    const { service, fake } = setup()
    const [a, b] = await Promise.all([service.attach('s1'), service.attach('s1')])
    expect(fake.calls).toHaveLength(1)
    expect(a.generation).toBe(1)
    expect(b.generation).toBe(1)
    fake.ptys[0]!.emit('bye\r\n')
    fake.ptys[0]!.exit(3)
    const exited = await service.attach('s1')
    expect(exited).toMatchObject({ state: 'exited', exitCode: 3, busyProcess: null })
    expect(exited.buffer).toBe('bye\r\n')
    expect(fake.calls).toHaveLength(1)
    const run = service.run('s1', 'ls')
    await tick()
    expect(fake.calls).toHaveLength(2)
    fake.ptys[1]!.prompt()
    await expect(run).resolves.toEqual({ ok: true })
    const again = await service.attach('s1')
    expect(again).toMatchObject({ generation: 2, state: 'running' })
    expect(again.buffer).not.toContain('bye')
  })

  it('uses the last size it saw for the next start', async () => {
    const { service, fake } = setup()
    service.resize('s1', 120, 40)
    await service.attach('s1')
    expect(fake.calls[0]!.opts).toMatchObject({ cols: 120, rows: 40 })
    service.resize('s1', 100, 30)
    expect(fake.ptys[0]!.resizes).toEqual([{ cols: 100, rows: 30 }])
  })

  it('input writes while running and is ignored when exited or unknown', async () => {
    const { service, fake } = setup()
    service.input('s1', 'x')
    await service.attach('s1')
    service.input('s1', 'ls\r')
    expect(fake.ptys[0]!.writes).toEqual(['ls\r'])
    fake.ptys[0]!.exit(0)
    service.input('s1', 'more')
    expect(fake.ptys[0]!.writes).toEqual(['ls\r'])
  })

  it('takes the account of the profile when the summary has none', async () => {
    const { service, fake, configDir } = setup({ profileAccountId: () => 'a1' }, { accountId: null })
    await service.attach('s1')
    expect(fake.calls[0]!.opts.env['CLAUDE_CONFIG_DIR']).toBe(configDir)
  })
})

describe('run (T14, T15)', () => {
  it('starts the shell, answers starting to a second run, writes once after the first prompt', async () => {
    const { service, fake, project } = setup()
    const first = service.run('s1', 'ls')
    await tick()
    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]!.opts.cwd).toBe(project)
    await expect(service.run('s1', 'pwd')).resolves.toEqual({ ok: false, reason: 'starting' })
    fake.ptys[0]!.prompt()
    await expect(first).resolves.toEqual({ ok: true })
    expect(fake.ptys[0]!.writes).toEqual(['ls\r'])
  })

  it('two runs on an exited shell: the second gets starting and only one command is written (B7.1)', async () => {
    const { service, fake } = setup()
    await service.attach('s1')
    fake.ptys[0]!.exit(0)
    const first = service.run('s1', 'echo one')
    const second = service.run('s1', 'echo two')
    await expect(second).resolves.toEqual({ ok: false, reason: 'starting' })
    await tick()
    expect(fake.calls).toHaveLength(2)
    fake.ptys[1]!.prompt()
    await expect(first).resolves.toEqual({ ok: true })
    expect(fake.ptys[1]!.writes).toEqual(['echo one\r'])
  })

  it('a shell that exits before its first prompt fails the waiting run at once, not after 10 s', async () => {
    const { service, fake } = setup()
    const first = service.run('s1', 'ls')
    await tick()
    fake.ptys[0]!.exit(1)
    await expect(first).rejects.toThrow('The shell ended before it was ready.')
    expect(fake.ptys[0]!.writes).toEqual([])
  })

  it('pastes bracketed when the shell turned that mode on', async () => {
    const { service, fake } = setup()
    const first = service.run('s1', 'a\nb')
    await tick()
    fake.ptys[0]!.emit('\x1b[?2004h')
    fake.ptys[0]!.prompt()
    await expect(first).resolves.toEqual({ ok: true })
    expect(fake.ptys[0]!.writes).toEqual(['\x1b[200~a\rb\x1b[201~\r'])
  })

  it('goes on after 10 s without a prompt', async () => {
    vi.useFakeTimers()
    const { service, fake } = setup()
    const first = service.run('s1', 'ls')
    await tick()
    await vi.advanceTimersByTimeAsync(10000)
    await expect(first).resolves.toEqual({ ok: true })
    expect(fake.ptys[0]!.writes).toEqual(['ls\r'])
  })

  it('refuses a busy shell without writing; a login-shell name (-zsh) is not busy', async () => {
    const { service, fake } = setup()
    await service.attach('s1')
    fake.ptys[0]!.prompt()
    await tick()
    fake.ptys[0]!.process = 'git'
    await expect(service.run('s1', 'ls')).resolves.toEqual({ ok: false, reason: 'busy', process: 'git' })
    expect(fake.ptys[0]!.writes).toEqual([])
    expect((await service.attach('s1')).busyProcess).toBe('git')
    fake.ptys[0]!.process = '-zsh'
    await expect(service.run('s1', 'ls')).resolves.toEqual({ ok: true })
    expect(fake.ptys[0]!.writes).toEqual(['ls\r'])
  })
})

describe('which sessions get a shell (T17)', () => {
  it('refuses with the exact messages and never spawns', async () => {
    const unknown = setup()
    await expect(unknown.service.attach('nope')).rejects.toThrow('Unknown session')

    const done = setup({}, { status: 'done' })
    await expect(done.service.attach('s1')).rejects.toThrow('This session has no terminal: it is done or not a Claunes session.')
    const imported = setup({}, { origin: 'import' })
    await expect(imported.service.run('s1', 'ls')).rejects.toThrow('This session has no terminal: it is done or not a Claunes session.')

    const noFolder = setup()
    noFolder.sessions[0]!.projectPath = join(noFolder.dir, 'gone')
    await expect(noFolder.service.attach('s1')).rejects.toThrow(`The project folder does not exist: ${join(noFolder.dir, 'gone')}`)

    const noAccount = setup({}, { accountId: null })
    await expect(noAccount.service.attach('s1')).rejects.toThrow('This session has no account. Attach an account to its profile first.')
    const deleted = setup({ getAccount: () => makeAccount('/x', { deletedAt: '2026-11-05T10:00:00.000Z' }) })
    await expect(deleted.service.attach('s1')).rejects.toThrow('This session has no account. Attach an account to its profile first.')

    for (const s of [unknown, done, imported, noFolder, noAccount, deleted]) expect(s.fake.calls).toHaveLength(0)
  })
})

describe('Done (T18)', () => {
  it('SIGHUPs an idle shell at once and refuses a later attach', async () => {
    const { service, fake, sessions } = setup()
    await service.attach('s1')
    fake.ptys[0]!.prompt()
    await tick()
    sessions[0] = { ...sessions[0]!, status: 'done' }
    service.onSummary(sessions[0]!)
    expect(fake.ptys[0]!.kills).toEqual(['SIGHUP'])
    fake.ptys[0]!.exit(0, 1)
    await expect(service.attach('s1')).rejects.toThrow('it is done or not a Claunes session')
  })

  it('lets a busy shell finish: kills it on the first 1 s tick after the command ended', async () => {
    vi.useFakeTimers()
    const { service, fake, sessions } = setup()
    await service.attach('s1')
    fake.ptys[0]!.prompt()
    await tick()
    fake.ptys[0]!.process = 'sleep'
    sessions[0] = { ...sessions[0]!, status: 'done' }
    service.onSummary(sessions[0]!)
    expect(fake.ptys[0]!.kills).toEqual([])
    await vi.advanceTimersByTimeAsync(1000)
    expect(fake.ptys[0]!.kills).toEqual([])
    fake.ptys[0]!.process = 'zsh'
    await vi.advanceTimersByTimeAsync(1000)
    expect(fake.ptys[0]!.kills).toEqual(['SIGHUP'])
  })

  it('Done while the shell is still starting ends it as soon as it exists', async () => {
    const { service, fake, sessions } = setup()
    const attached = service.attach('s1')
    sessions[0] = { ...sessions[0]!, status: 'done' }
    service.onSummary(sessions[0]!)
    await attached
    await tick()
    expect(fake.ptys[0]!.kills).toEqual(['SIGHUP'])
    fake.ptys[0]!.exit(0, 1)
    await expect(service.attach('s1')).rejects.toThrow('it is done or not a Claunes session')
  })

  it('ignores summaries that are not done and sessions without a shell', async () => {
    const { service, fake } = setup()
    service.onSummary(makeSummary({ id: 's1', projectPath: '/x', status: 'done' }))
    await service.attach('s1')
    service.onSummary(makeSummary({ id: 's1', projectPath: '/x', status: 'working' }))
    expect(fake.ptys[0]!.kills).toEqual([])
  })
})

describe('events (T19)', () => {
  it('coalesces chunks within 8 ms and flushes pending data before the exit event', async () => {
    vi.useFakeTimers()
    const { service, fake, events } = setup()
    await service.attach('s1')
    fake.ptys[0]!.emit('a')
    fake.ptys[0]!.emit('b')
    expect(events).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(8)
    expect(events).toEqual([{ event: 'terminal:data', payload: { sessionId: 's1', generation: 1, seq: 2, data: 'ab' } }])
    fake.ptys[0]!.emit('c')
    fake.ptys[0]!.exit(2, 15)
    expect(events.slice(1)).toEqual([
      { event: 'terminal:data', payload: { sessionId: 's1', generation: 1, seq: 3, data: 'c' } },
      { event: 'terminal:exit', payload: { sessionId: 's1', generation: 1, exitCode: 2, signal: 15 } }
    ])
    await vi.advanceTimersByTimeAsync(50)
    expect(events).toHaveLength(3)
  })

  it('reports a signal of 0 as none', async () => {
    const { service, fake, events } = setup()
    await service.attach('s1')
    fake.ptys[0]!.exit(0, 0)
    expect(events.at(-1)).toEqual({ event: 'terminal:exit', payload: { sessionId: 's1', generation: 1, exitCode: 0, signal: null } })
  })
})

describe('restart (T20)', () => {
  it('SIGHUPs the shell, waits for its exit and starts generation + 1 with an empty buffer', async () => {
    const { service, fake } = setup()
    await service.attach('s1')
    fake.ptys[0]!.prompt()
    fake.ptys[0]!.emit('old output')
    const restarted = service.restart('s1')
    await tick()
    expect(fake.ptys[0]!.kills).toEqual(['SIGHUP'])
    expect(fake.calls).toHaveLength(1)
    fake.ptys[0]!.exit(0, 1)
    const snapshot = await restarted
    expect(fake.calls).toHaveLength(2)
    expect(snapshot).toMatchObject({ generation: 2, state: 'running', buffer: '', seq: 0 })
  })

  it('SIGKILLs a shell that does not exit within 2000 ms', async () => {
    vi.useFakeTimers()
    const { service, fake } = setup()
    await service.attach('s1')
    const restarted = service.restart('s1')
    await vi.advanceTimersByTimeAsync(1999)
    expect(fake.ptys[0]!.kills).toEqual(['SIGHUP'])
    await vi.advanceTimersByTimeAsync(1)
    expect(fake.ptys[0]!.kills).toEqual(['SIGHUP', 'SIGKILL'])
    await vi.advanceTimersByTimeAsync(2000)
    expect((await restarted).generation).toBe(2)
  })

  it('an exited shell restarts at once', async () => {
    const { service, fake } = setup()
    await service.attach('s1')
    fake.ptys[0]!.exit(0)
    expect((await service.restart('s1')).generation).toBe(2)
    expect(fake.calls).toHaveLength(2)
  })
})

describe('the snapshot of an exited shell carries the signal (round 1)', () => {
  it('a signal exit survives a re-attach as exitSignal; a clean exit has none', async () => {
    const { service, fake } = setup()
    await service.attach('s1')
    expect((await service.attach('s1')).exitSignal ?? null).toBeNull()
    fake.ptys[0]!.exit(0, 1)
    expect(await service.attach('s1')).toMatchObject({ state: 'exited', exitCode: 0, exitSignal: 1 })
  })

  it('exit code 0 without a signal reports exitSignal null', async () => {
    const { service, fake } = setup()
    await service.attach('s1')
    fake.ptys[0]!.exit(0, 0)
    expect(await service.attach('s1')).toMatchObject({ state: 'exited', exitSignal: null })
  })
})

describe('a test copy writes no shell history (isTestCopy rule)', () => {
  const zshrcOf = (dir: string): string => readFileSync(join(dir, 'terminal', 'init', 'zsh', '.zshrc'), 'utf8')

  it('CLAUNES_FAKE_SDK=1 alone counts as a test copy', () => {
    const { dir } = setup({ base: { HOME: '/h', SHELL: '/bin/zsh', PATH: '/usr/bin', CLAUNES_FAKE_SDK: '1' } })
    expect(zshrcOf(dir)).toContain('HISTFILE=/dev/null')
  })

  it('CLAUNES_TEST_COPY=1 counts, an ordinary app does not', () => {
    expect(zshrcOf(setup({ base: { HOME: '/h', SHELL: '/bin/zsh', PATH: '/usr/bin', CLAUNES_TEST_COPY: '1' } }).dir)).toContain('HISTFILE=/dev/null')
    expect(zshrcOf(setup({ base: { HOME: '/h', SHELL: '/bin/zsh', PATH: '/usr/bin' } }).dir)).not.toContain('HISTFILE=/dev/null')
  })
})


describe('endAllAndWait (slice 106, T8-T14)', () => {
  const addSession = (sessions: SessionSummary[], project: string, id: string): void => {
    sessions.push(makeSummary({ id, projectPath: project }))
  }

  it('T8: SIGHUPs every shell and resolves when all have exited, without timers', async () => {
    const { service, fake, sessions, project } = setup()
    addSession(sessions, project, 's2')
    await service.attach('s1')
    await service.attach('s2')
    const ended = service.endAllAndWait()
    await tick()
    expect(fake.ptys[0]!.kills).toEqual(['SIGHUP'])
    expect(fake.ptys[1]!.kills).toEqual(['SIGHUP'])
    let settled = false
    void ended.then(() => (settled = true))
    await tick()
    expect(settled).toBe(false)
    fake.ptys[0]!.exit(0)
    fake.ptys[1]!.exit(0)
    expect(await ended).toEqual({ ended: 2, killed: 0 })
  })

  it('T9: a shell that never exits is SIGKILLed after 2000 ms and the wait gives up 2000 ms later', async () => {
    vi.useFakeTimers()
    const { service, fake } = setup()
    await service.attach('s1')
    const ended = service.endAllAndWait()
    let result: unknown
    void ended.then((r) => (result = r))
    await vi.advanceTimersByTimeAsync(1999)
    expect(fake.ptys[0]!.kills).toEqual(['SIGHUP'])
    await vi.advanceTimersByTimeAsync(1)
    expect(fake.ptys[0]!.kills).toEqual(['SIGHUP', 'SIGKILL'])
    await vi.advanceTimersByTimeAsync(1999)
    expect(result).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(result).toEqual({ ended: 1, killed: 1 })
  })

  it('T10: an exited shell gets no signal and is not live', async () => {
    const { service, fake, sessions, project } = setup()
    addSession(sessions, project, 's2')
    await service.attach('s1')
    await service.attach('s2')
    fake.ptys[0]!.exit(0)
    expect(service.liveCount()).toBe(1)
    const ended = service.endAllAndWait()
    await tick()
    expect(fake.ptys[0]!.kills).toEqual([])
    expect(fake.ptys[1]!.kills).toEqual(['SIGHUP'])
    fake.ptys[1]!.exit(0)
    expect(await ended).toEqual({ ended: 1, killed: 0 })
  })

  it('T11: no shell starts once the quit wait began', async () => {
    const { service, fake, sessions, project } = setup()
    addSession(sessions, project, 's3')
    void service.endAllAndWait()
    await expect(service.attach('s3')).rejects.toThrow('The app is quitting.')
    expect(fake.calls).toHaveLength(0)
  })

  it('T12: a start in flight counts as live and is refused before the spawn', async () => {
    let release!: (value: string | undefined) => void
    const { service, fake } = setup({ loginShellPath: () => new Promise((resolve) => (release = resolve)) })
    const attached = service.attach('s1').then(
      () => null,
      (e: Error) => e
    )
    await tick()
    expect(service.liveCount()).toBe(1)
    const ended = service.endAllAndWait()
    release(undefined)
    expect((await attached)?.message).toBe('The app is quitting.')
    expect(fake.calls).toHaveLength(0)
    expect(await ended).toEqual({ ended: 0, killed: 0 })
  })

  it('T13: a second call while one runs returns the same promise', async () => {
    const { service } = setup()
    await service.attach('s1')
    const first = service.endAllAndWait()
    expect(service.endAllAndWait()).toBe(first)
  })

  it('T14: nothing to end resolves at once', async () => {
    const { service } = setup()
    expect(service.liveCount()).toBe(0)
    expect(await service.endAllAndWait()).toEqual({ ended: 0, killed: 0 })
  })
})
