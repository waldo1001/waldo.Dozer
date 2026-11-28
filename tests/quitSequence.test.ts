import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createQuitSequence, type QuitSequenceDeps } from '../src/main/quit/sequence'
import { createTerminalService } from '../src/main/terminal/service'
import { installUpdateOnQuit } from '../src/main/updates/quit'
import { createFakeSpawn, makeAccount, makeSummary } from './fakes/fakePty'

const flush = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve()
}

type Result = { ended: number; killed: number }

function deferred<T>(): { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void } {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function setup(liveCount: number, over: Partial<QuitSequenceDeps> = {}) {
  const app = Object.assign(new EventEmitter(), { quit: vi.fn() })
  const wait = deferred<Result>()
  const endAllAndWait = vi.fn(() => wait.promise)
  const log = vi.fn()
  const quit = createQuitSequence({ app, shells: () => ({ liveCount: () => liveCount, endAllAndWait }), log, ...over })
  const event = (): { preventDefault: ReturnType<typeof vi.fn> } => {
    const e = { preventDefault: vi.fn() }
    app.emit('will-quit', e)
    return e
  }
  return { app, wait, endAllAndWait, log, quit, event }
}

describe('quit sequence (T1-T7)', () => {
  it('T1: no live shell: the steps run at once, nothing is cancelled', () => {
    const { app, quit, event } = setup(0)
    const step = vi.fn()
    quit.steps.on('will-quit', step)
    const e = event()
    expect(e.preventDefault).not.toHaveBeenCalled()
    expect(step).toHaveBeenCalledTimes(1)
    expect(app.quit).not.toHaveBeenCalled()
  })

  it('T2: live shells: the first will-quit is cancelled and waits; the steps run in the second pass only', async () => {
    const { app, quit, wait, endAllAndWait, event } = setup(2)
    const step = vi.fn()
    quit.steps.on('will-quit', step)
    const first = event()
    expect(first.preventDefault).toHaveBeenCalledTimes(1)
    expect(step).not.toHaveBeenCalled()
    expect(endAllAndWait).toHaveBeenCalledTimes(1)
    wait.resolve({ ended: 2, killed: 0 })
    await flush()
    expect(app.quit).toHaveBeenCalledTimes(1)
    expect(step).not.toHaveBeenCalled()
    const second = event()
    expect(second.preventDefault).not.toHaveBeenCalled()
    expect(step).toHaveBeenCalledTimes(1)
  })

  it('T3: a second will-quit during the wait keeps waiting and does not end the shells again', () => {
    const { quit, endAllAndWait, event } = setup(2)
    const step = vi.fn()
    quit.steps.on('will-quit', step)
    event()
    const second = event()
    expect(second.preventDefault).toHaveBeenCalledTimes(1)
    expect(endAllAndWait).toHaveBeenCalledTimes(1)
    expect(step).not.toHaveBeenCalled()
  })

  it('T4: endAllAndWait rejects: the app quits anyway, the next will-quit runs the steps once, the log has the error', async () => {
    const { app, quit, wait, log, event } = setup(1)
    const step = vi.fn()
    quit.steps.on('will-quit', step)
    event()
    wait.reject(new Error('boom'))
    await flush()
    expect(app.quit).toHaveBeenCalledTimes(1)
    event()
    expect(step).toHaveBeenCalledTimes(1)
    const ended = log.mock.calls.find((c) => c[2] === 'shells ended before quit')
    expect(ended?.[0]).toBe('info')
    expect(ended?.[3]).toMatchObject({ error: expect.stringContaining('boom') })
  })

  it('T5: three steps run in registration order, once', async () => {
    const { quit, wait, event } = setup(1)
    const order: string[] = []
    for (const name of ['A', 'B', 'C']) quit.steps.on('will-quit', () => order.push(name))
    event()
    wait.resolve({ ended: 1, killed: 0 })
    await flush()
    event()
    expect(order).toEqual(['A', 'B', 'C'])
    event()
    expect(order).toEqual(['A', 'B', 'C'])
  })

  it('T6: no terminal service behaves as no live shell', () => {
    const app = Object.assign(new EventEmitter(), { quit: vi.fn() })
    const quit = createQuitSequence({ app, shells: () => null, log: vi.fn() })
    const step = vi.fn()
    quit.steps.on('will-quit', step)
    const e = { preventDefault: vi.fn() }
    app.emit('will-quit', e)
    expect(e.preventDefault).not.toHaveBeenCalled()
    expect(step).toHaveBeenCalledTimes(1)
    expect(app.quit).not.toHaveBeenCalled()
  })

  it('T7: two info lines with the count, then the elapsed ms and the killed count', async () => {
    const times = [1000, 1250]
    const { wait, log, event } = setup(2, { now: () => times.shift() ?? 9999 })
    event()
    wait.resolve({ ended: 2, killed: 1 })
    await flush()
    expect(log.mock.calls.map((c) => c.slice(0, 3))).toEqual([
      ['info', 'terminal', 'waiting for shells before quit'],
      ['info', 'terminal', 'shells ended before quit']
    ])
    expect(log.mock.calls[0]![3]).toEqual({ count: 2 })
    expect(log.mock.calls[1]![3]).toEqual({ ms: 250, killed: 1 })
  })
})

describe('quit sequence with the real terminal service (T16)', () => {
  it('the update helper starts only after the shells ended', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'claunes-quitseq-'))
    const project = join(dir, 'proj')
    mkdirSync(project)
    const fake = createFakeSpawn()
    const service = createTerminalService({
      platform: 'darwin',
      spawnPty: fake.spawn,
      sessions: () => [makeSummary({ id: 's1', projectPath: project })],
      profileAccountId: () => undefined,
      getAccount: (id) => (id === 'a1' ? makeAccount(join(dir, 'acc')) : undefined),
      loginShellPath: async () => undefined,
      base: { HOME: dir, SHELL: '/bin/zsh', PATH: '/usr/bin' },
      initDir: join(dir, 'init'),
      emit: () => undefined
    })
    await service.attach('s1')
    const app = Object.assign(new EventEmitter(), { quit: vi.fn() })
    const quit = createQuitSequence({ app, shells: () => service, log: vi.fn() })
    const onWillQuit = vi.fn()
    installUpdateOnQuit(quit.steps, 77, () => ({ onWillQuit }))
    app.emit('will-quit', { preventDefault: vi.fn() })
    await flush()
    expect(onWillQuit).not.toHaveBeenCalled()
    expect(app.quit).not.toHaveBeenCalled()
    fake.ptys[0]!.exit(0)
    await flush()
    expect(app.quit).toHaveBeenCalledTimes(1)
    app.emit('will-quit', { preventDefault: vi.fn() })
    expect(onWillQuit).toHaveBeenCalledTimes(1)
    expect(onWillQuit).toHaveBeenCalledWith(77)
  })
})
