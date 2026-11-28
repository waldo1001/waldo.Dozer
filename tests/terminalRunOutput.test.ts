import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaunesEvents, SessionSummary } from '../src/shared/contracts'
import * as logModule from '../src/main/platform/log'
import { createTerminalService } from '../src/main/terminal/service'
import { createFakeSpawn, makeAccount, makeSummary } from './fakes/fakePty'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const tick = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve()
}

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-runout-'))
  const project = join(dir, 'proj')
  mkdirSync(project)
  const configDir = join(dir, 'accounts', 'a1', 'claude')
  const fake = createFakeSpawn()
  const events: { event: string; payload: unknown }[] = []
  const sessions: SessionSummary[] = [makeSummary({ id: 's1', projectPath: project })]
  const service = createTerminalService({
    platform: 'darwin',
    spawnPty: fake.spawn,
    sessions: () => sessions,
    profileAccountId: () => undefined,
    getAccount: (id) => (id === 'a1' ? makeAccount(configDir) : undefined),
    loginShellPath: async () => undefined,
    base: { HOME: dir, USER: 'u', SHELL: '/bin/zsh', PATH: '/usr/bin' },
    initDir: join(dir, 'terminal', 'init'),
    emit: (event, payload) => events.push({ event, payload })
  })
  const outputs = (): ClaunesEvents['terminal:runOutput'][] => events.filter((e) => e.event === 'terminal:runOutput').map((e) => e.payload as ClaunesEvents['terminal:runOutput'])
  /** A shell that is ready: first prompt seen, a command written. */
  async function runCommand(text: string) {
    const run = service.run('s1', text)
    await tick()
    fake.ptys[0]!.prompt()
    return run
  }
  return { service, fake, events, sessions, outputs, runCommand }
}

describe('Run output capture (slice 94a, B1)', () => {
  it('a command that ends gives one runOutput with the exit code and the output', async () => {
    const { fake, outputs, runCommand } = setup()
    await expect(runCommand('npm test')).resolves.toEqual({ ok: true })
    fake.ptys[0]!.emit('ok\n')
    fake.ptys[0]!.status(1)
    expect(outputs()).toHaveLength(1)
    expect(outputs()[0]).toMatchObject({ sessionId: 's1', command: 'npm test', end: 'ended', exitCode: 1 })
    expect(outputs()[0]!.output).toContain('ok')
  })

  it('after 2 minutes it gives a running draft and nothing more for that Run', async () => {
    vi.useFakeTimers()
    const { fake, outputs, runCommand } = setup()
    await runCommand('npm test')
    fake.ptys[0]!.emit('x')
    vi.advanceTimersByTime(120_000)
    expect(outputs()).toHaveLength(1)
    expect(outputs()[0]).toMatchObject({ end: 'running', exitCode: null, output: 'x' })
    fake.ptys[0]!.status(0)
    expect(outputs()).toHaveLength(1)
  })

  it('a shell that exits by itself gives shellEnded with what it printed', async () => {
    const { fake, outputs, runCommand } = setup()
    await runCommand('npm test')
    fake.ptys[0]!.emit('half')
    fake.ptys[0]!.exit(0)
    expect(outputs()).toHaveLength(1)
    expect(outputs()[0]).toMatchObject({ end: 'shellEnded', exitCode: null, output: 'half' })
  })

  it('a shell ended by Done drops the capture', async () => {
    const { service, fake, sessions, outputs, runCommand } = setup()
    await runCommand('npm test')
    fake.ptys[0]!.emit('half')
    sessions[0] = { ...sessions[0]!, status: 'done' } as SessionSummary
    service.onSummary(sessions[0]!)
    expect(fake.ptys[0]!.kills).toEqual(['SIGHUP'])
    fake.ptys[0]!.exit(0)
    expect(outputs()).toHaveLength(0)
  })

  it('a restart drafts shellEnded before the new snapshot', async () => {
    const { service, fake, events, runCommand } = setup()
    await runCommand('npm test')
    fake.ptys[0]!.emit('half')
    const restarted = service.restart('s1')
    await tick()
    fake.ptys[0]!.exit(0)
    await tick()
    const snapshot = restarted
    const index = events.findIndex((e) => e.event === 'terminal:runOutput')
    expect(index).toBeGreaterThanOrEqual(0)
    expect((events[index]!.payload as ClaunesEvents['terminal:runOutput']).end).toBe('shellEnded')
    await tick()
    fake.ptys[1]?.prompt()
    await snapshot
    expect(events.filter((e) => e.event === 'terminal:runOutput')).toHaveLength(1)
  })

  it('a restart whose shell never reports its exit still drafts shellEnded once, and no running draft follows', async () => {
    vi.useFakeTimers()
    const { service, fake, outputs, runCommand } = setup()
    await runCommand('npm test')
    fake.ptys[0]!.emit('half')
    const restarted = service.restart('s1')
    await vi.advanceTimersByTimeAsync(4100) // SIGHUP, SIGKILL, then the 2 s fallback: onExit never fired
    fake.ptys[1]?.prompt()
    await restarted
    expect(outputs()).toHaveLength(1)
    expect(outputs()[0]).toMatchObject({ end: 'shellEnded', exitCode: null, output: 'half' })
    await vi.advanceTimersByTimeAsync(130_000)
    expect(outputs()).toHaveLength(1)
  })

  it('a Run during a pending capture is busy with the first word of the pending command', async () => {
    const { service, fake, runCommand } = setup()
    await runCommand('npm test -- --watch')
    expect(fake.ptys[0]!.process).toBe('zsh')
    await expect(service.run('s1', 'ls')).resolves.toEqual({ ok: false, reason: 'busy', process: 'npm' })
    expect(fake.ptys[0]!.writes).toHaveLength(1)
  })

  it('after the capture ended a new Run is accepted', async () => {
    const { service, fake, outputs, runCommand } = setup()
    await runCommand('ls')
    fake.ptys[0]!.status(0)
    expect(outputs()).toHaveLength(1)
    await expect(service.run('s1', 'pwd')).resolves.toEqual({ ok: true })
  })

  it('endAll drops a pending capture without an event', async () => {
    vi.useFakeTimers()
    const { service, fake, outputs, runCommand } = setup()
    await runCommand('npm test')
    fake.ptys[0]!.emit('half')
    service.endAll()
    vi.advanceTimersByTime(130_000)
    expect(outputs()).toHaveLength(0)
  })

  it('logs no command text and no output text', async () => {
    const calls: unknown[][] = []
    vi.spyOn(logModule, 'log').mockImplementation((...args: unknown[]) => {
      calls.push(args)
    })
    const { fake, outputs, runCommand } = setup()
    await runCommand('echo SECRET-COMMAND-TEXT')
    fake.ptys[0]!.emit('SECRET-OUTPUT-TEXT\n')
    fake.ptys[0]!.status(0)
    expect(outputs()).toHaveLength(1)
    const logged = JSON.stringify(calls)
    expect(logged).toContain('run output')
    expect(logged).not.toContain('SECRET-COMMAND-TEXT')
    expect(logged).not.toContain('SECRET-OUTPUT-TEXT')
  })
})
