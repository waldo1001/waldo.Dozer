import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { killLoginsOnQuit } from '../src/main/auth/quit'

describe('killLoginsOnQuit', () => {
  const setup = () => {
    const app = new EventEmitter()
    const proc = new EventEmitter()
    const stop = vi.fn()
    let service: { stop(): void } | null = { stop }
    killLoginsOnQuit(app, proc, () => service)
    return { app, proc, stop, setService: (next: { stop(): void } | null) => (service = next) }
  }

  it('stops the auth service (which kills the login processes) when the app really quits', () => {
    const { app, stop } = setup()
    app.emit('will-quit')
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('leaves the login alone while the quit guard has only prevented before-quit', () => {
    const { app, stop } = setup()
    app.emit('before-quit', { preventDefault: () => undefined })
    expect(stop).not.toHaveBeenCalled()
  })

  it('also stops it when the process exits without will-quit (app.exit, a crash handler), and only once', () => {
    const { app, proc, stop } = setup()
    proc.emit('exit', 0)
    expect(stop).toHaveBeenCalledTimes(1)
    app.emit('will-quit')
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('does nothing when the service never started', () => {
    const { app, setService } = setup()
    setService(null)
    expect(() => app.emit('will-quit')).not.toThrow()
  })
})
