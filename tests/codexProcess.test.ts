import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { STOP_GRACE_MS, createLineSplitter, startCodexServer } from '../src/main/codex/process'
import { codexServerArgs } from '../src/main/codex/startArgs'

class FakeChild extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  pid = 4242
  kill = vi.fn(() => true)
  endSpy = vi.spyOn(this.stdin, 'end')
}

const ENV = { CODEX_HOME: '/c', HOME: '/h', PATH: '/p' }
const asSpawn = (fn: (...args: never[]) => unknown): never => fn as never

afterEach(() => vi.useRealTimers())

describe('createLineSplitter', () => {
  it('joins chunks into lines', () => {
    const lines: string[] = []
    const s = createLineSplitter((l) => lines.push(l))
    s.push('a\nb')
    s.push('\n')
    expect(lines).toEqual(['a', 'b'])
  })

  it('handles a multi-byte character split over two chunks', () => {
    const lines: string[] = []
    const s = createLineSplitter((l) => lines.push(l))
    const bytes = Buffer.from('é\n')
    s.push(bytes.subarray(0, 1))
    s.push(bytes.subarray(1))
    expect(lines).toEqual(['é'])
  })

  it('drops empty lines and strips one trailing carriage return', () => {
    const lines: string[] = []
    const s = createLineSplitter((l) => lines.push(l))
    s.push('\n\r\nx\r\n\n')
    expect(lines).toEqual(['x'])
  })

  it('overflows past maxBytes without a newline and yields nothing', () => {
    const lines: string[] = []
    const s = createLineSplitter((l) => lines.push(l), 8)
    s.push('123456789')
    expect(s.overflowed()).toBe(true)
    s.push('\n')
    expect(lines).toEqual([])
  })
})

describe('startCodexServer', () => {
  it('spawns with the args, env and cwd, all stdio piped', () => {
    const child = new FakeChild()
    const spawn = vi.fn(() => child)
    const server = startCodexServer({ binary: '/b/codex', env: ENV, cwd: '/w', spawn: asSpawn(spawn) })
    expect(spawn).toHaveBeenCalledWith('/b/codex', codexServerArgs(), { env: ENV, cwd: '/w', stdio: ['pipe', 'pipe', 'pipe'], detached: true })
    expect(server.pid).toBe(4242)
  })

  it('throws before spawning when the env holds OPENAI_API_KEY', () => {
    const spawn = vi.fn()
    expect(() => startCodexServer({ binary: '/b', env: { ...ENV, OPENAI_API_KEY: 'x' }, cwd: '/w', spawn: asSpawn(spawn) })).toThrow(
      'Refusing to start Codex with OPENAI_API_KEY in its environment'
    )
    expect(spawn).not.toHaveBeenCalled()
  })

  it('carries stdout lines to the transport, writes lines to stdin and hands stderr on', () => {
    const child = new FakeChild()
    const server = startCodexServer({ binary: '/b', env: ENV, cwd: '/w', spawn: asSpawn(() => child) })
    const lines: string[] = []
    const err: string[] = []
    server.transport.onLine((l) => lines.push(l))
    server.onStderr((t) => err.push(t))
    child.stdout.write('{"a":1}\n{"b"')
    child.stdout.write(':2}\n')
    child.stderr.write('warn')
    server.transport.write('{"id":1}')
    expect(lines).toEqual(['{"a":1}', '{"b":2}'])
    expect(err).toEqual(['warn'])
    expect(child.stdin.read()?.toString()).toBe('{"id":1}\n')
  })

  it('closes the transport with the exit code', () => {
    const child = new FakeChild()
    const server = startCodexServer({ binary: '/b', env: ENV, cwd: '/w', spawn: asSpawn(() => child) })
    const reasons: string[] = []
    server.transport.onClose((r) => reasons.push(r))
    child.emit('exit', 0, null)
    expect(reasons).toEqual(['exit 0'])
  })

  it('closes with the signal name when killed', () => {
    const child = new FakeChild()
    const server = startCodexServer({ binary: '/b', env: ENV, cwd: '/w', spawn: asSpawn(() => child) })
    const reasons: string[] = []
    server.transport.onClose((r) => reasons.push(r))
    child.emit('exit', null, 'SIGTERM')
    expect(reasons).toEqual(['signal SIGTERM'])
  })

  it('closes with spawn failed on a spawn error', () => {
    const child = new FakeChild()
    const server = startCodexServer({ binary: '/b', env: ENV, cwd: '/w', spawn: asSpawn(() => child) })
    const reasons: string[] = []
    server.transport.onClose((r) => reasons.push(r))
    child.emit('error', new Error('ENOENT'))
    expect(reasons).toEqual(['spawn failed: ENOENT'])
  })

  it('swallows stdin write errors', () => {
    const child = new FakeChild()
    const server = startCodexServer({ binary: '/b', env: ENV, cwd: '/w', spawn: asSpawn(() => child) })
    child.stdin.destroy()
    expect(() => {
      server.transport.write('x')
      child.stdin.emit('error', new Error('EPIPE'))
    }).not.toThrow()
  })

  it('closes with line too long past 64 MiB without a newline, and stops the process', () => {
    const child = new FakeChild()
    const server = startCodexServer({ binary: '/b', env: ENV, cwd: '/w', spawn: asSpawn(() => child) })
    const reasons: string[] = []
    const lines: string[] = []
    server.transport.onClose((r) => reasons.push(r))
    server.transport.onLine((l) => lines.push(l))
    const chunk = Buffer.alloc(1024 * 1024, 'a')
    for (let i = 0; i < 65; i++) child.stdout.write(chunk)
    expect(reasons).toEqual(['line too long'])
    expect(lines).toEqual([])
    expect(child.endSpy).toHaveBeenCalled()
  })

  it('exposes the grace period', () => {
    expect(STOP_GRACE_MS).toBe(3000)
  })

  it('ends stdin, then SIGTERM after 3000 ms, then SIGKILL after 6000 ms; a second stop is the same promise', async () => {
    vi.useFakeTimers()
    const child = new FakeChild()
    const server = startCodexServer({ binary: '/b', env: ENV, cwd: '/w', spawn: asSpawn(() => child) })
    const first = server.stop()
    expect(server.stop()).toBe(first)
    expect(child.endSpy).toHaveBeenCalledTimes(1)
    expect(child.kill).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2999)
    expect(child.kill).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(child.kill).toHaveBeenLastCalledWith('SIGTERM')
    await vi.advanceTimersByTimeAsync(3000)
    expect(child.kill).toHaveBeenLastCalledWith('SIGKILL')
    expect(child.kill).toHaveBeenCalledTimes(2)
    let done = false
    void first.then(() => (done = true))
    await vi.advanceTimersByTimeAsync(0)
    expect(done).toBe(false)
    child.emit('exit', null, 'SIGKILL')
    await first
    expect(done).toBe(true)
  })

  it('does not signal a child that ends on its own after stdin closes', async () => {
    vi.useFakeTimers()
    const child = new FakeChild()
    const server = startCodexServer({ binary: '/b', env: ENV, cwd: '/w', spawn: asSpawn(() => child) })
    const stopped = server.stop()
    child.emit('exit', 0, null)
    await stopped
    await vi.advanceTimersByTimeAsync(10_000)
    expect(child.kill).not.toHaveBeenCalled()
  })
})
