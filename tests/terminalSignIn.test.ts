import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Account, SessionSummary } from '../src/shared/contracts'
import { terminalHandlers } from '../src/main/ipc/terminal'
import { runBytes } from '../src/main/terminal/input'
import { RUN_WAIT_MS } from '../src/main/terminal/runCapture'
import { createTerminalService, type TerminalService } from '../src/main/terminal/service'
import { createFakeSpawn, makeAccount, makeSummary } from './fakes/fakePty'

afterEach(() => vi.useRealTimers())

const tick = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve()
}

// Slice 96a (B3, P8): terminal.signIn types the fixed command claude with Run's checks and without Run's capture.
function setup(account: Partial<Account> = {}, chat = false) {
  const dir = mkdtempSync(join(tmpdir(), 'claunes-signin-'))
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
    getAccount: (id) => (id === 'a1' ? makeAccount(configDir, account) : undefined),
    isChat: () => chat,
    loginShellPath: async () => undefined,
    base: { HOME: dir, USER: 'u', SHELL: '/bin/zsh', PATH: '/usr/bin' },
    initDir: join(dir, 'terminal', 'init'),
    emit: (event, payload) => events.push({ event, payload })
  })
  return { service, fake, events }
}

describe('terminal.signIn (slice 96a, B3)', () => {
  it('a Claude session with a ready shell: { ok: true } and the pty got exactly runBytes("claude", false)', async () => {
    const { service, fake } = setup()
    const result = service.signIn('s1')
    await tick()
    fake.ptys[0]!.prompt()
    await expect(result).resolves.toEqual({ ok: true })
    expect(fake.ptys[0]!.writes).toEqual([runBytes('claude', false)])
  })

  it('starts no capture: no terminal:runOutput after RUN_WAIT_MS and the exit, and a following run is not refused', async () => {
    vi.useFakeTimers()
    const { service, fake, events } = setup()
    const result = service.signIn('s1')
    await tick()
    fake.ptys[0]!.prompt()
    await result
    await vi.advanceTimersByTimeAsync(RUN_WAIT_MS + 1000)
    fake.ptys[0]!.exit(0)
    await tick()
    expect(events.filter((e) => e.event === 'terminal:runOutput')).toEqual([])
    // A shell that ended starts a new generation; its first prompt lets the run through.
    const run = service.run('s1', 'ls')
    await tick()
    fake.ptys[1]!.prompt()
    await expect(run).resolves.toEqual({ ok: true })
  })

  it('a following run on the same live shell is not refused for an existing capture', async () => {
    const { service, fake } = setup()
    const first = service.signIn('s1')
    await tick()
    fake.ptys[0]!.prompt()
    await first
    await expect(service.run('s1', 'ls')).resolves.toEqual({ ok: true })
    expect(fake.ptys[0]!.writes).toEqual([runBytes('claude', false), runBytes('ls', false)])
  })

  it('a busy shell: { ok: false, reason: busy, process } and nothing written', async () => {
    const { service, fake } = setup()
    await service.attach('s1')
    fake.ptys[0]!.prompt()
    await tick()
    fake.ptys[0]!.process = 'vim'
    await expect(service.signIn('s1')).resolves.toEqual({ ok: false, reason: 'busy', process: 'vim' })
    expect(fake.ptys[0]!.writes).toEqual([])
  })

  it('a second signIn while the shell starts: { ok: false, reason: starting }', async () => {
    const { service, fake } = setup()
    const first = service.signIn('s1')
    await tick()
    await expect(service.signIn('s1')).resolves.toEqual({ ok: false, reason: 'starting' })
    fake.ptys[0]!.prompt()
    await expect(first).resolves.toEqual({ ok: true })
    expect(fake.ptys[0]!.writes).toEqual([runBytes('claude', false)])
  })

  it.each(['codex', 'copilot'] as const)('a %s account rejects and spawns nothing', async (provider) => {
    const { service, fake } = setup({ provider })
    await expect(service.signIn('s1')).rejects.toThrow('Sign in is only for a Claude session.')
    expect(fake.calls).toHaveLength(0)
  })

  it('a chat folder rejects A chat has no terminal.', async () => {
    const { service, fake } = setup({}, true)
    await expect(service.signIn('s1')).rejects.toThrow('A chat has no terminal.')
    expect(fake.calls).toHaveLength(0)
  })

  it('an unknown session rejects Unknown session', async () => {
    const { service } = setup()
    await expect(service.signIn('nope')).rejects.toThrow('Unknown session')
  })
})

describe('terminal.signIn IPC (slice 96a, B3.2)', () => {
  it('rejects an invalid id (parseId: not a non-empty string) and passes only the id to the service', async () => {
    const service = { signIn: vi.fn(async () => ({ ok: true })) }
    const handlers = terminalHandlers(() => service as unknown as TerminalService)
    await expect(handlers.signIn(42 as unknown as string)).rejects.toThrow('Invalid id')
    await expect(handlers.signIn('')).rejects.toThrow('Invalid id')
    expect(service.signIn).not.toHaveBeenCalled()
    await handlers.signIn('s1')
    expect(service.signIn).toHaveBeenCalledWith('s1')
    expect((service.signIn.mock.calls[0] as unknown[]).length).toBe(1)
  })
})
