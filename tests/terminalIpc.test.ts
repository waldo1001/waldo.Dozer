import { describe, expect, it, vi } from 'vitest'
import { API_GROUPS } from '../src/shared/ipc'
import { terminalHandlers } from '../src/main/ipc/terminal'
import type { TerminalService } from '../src/main/terminal/service'

function handlers() {
  const service = {
    attach: vi.fn(async () => ({ ok: 'snapshot' })),
    run: vi.fn(async () => ({ ok: true })),
    input: vi.fn(),
    resize: vi.fn(),
    restart: vi.fn(async () => ({ ok: 'snapshot' }))
  }
  return { service, handlers: terminalHandlers(() => service as unknown as TerminalService) }
}

describe('terminal IPC validation (T21)', () => {
  it('lists the group', () => {
    expect(API_GROUPS).toContain('terminal')
  })

  it.each([[0, 24], [1001, 24], [2.5, 24], ['80', 24], [80, 0], [80, 501], [80, 1.5], [80, '24']])('resize(%j, %j) throws Invalid size', async (cols, rows) => {
    const { handlers: h, service } = handlers()
    await expect(h.resize('s1', cols as number, rows as number)).rejects.toThrow('Invalid size')
    expect(service.resize).not.toHaveBeenCalled()
  })

  it('resize passes valid sizes through', async () => {
    const { handlers: h, service } = handlers()
    await h.resize('s1', 2, 1)
    await h.resize('s1', 1000, 500)
    expect(service.resize).toHaveBeenNthCalledWith(1, 's1', 2, 1)
    expect(service.resize).toHaveBeenNthCalledWith(2, 's1', 1000, 500)
  })

  it('input refuses empty, non-string and over 65,536 chars with Invalid input', async () => {
    const { handlers: h, service } = handlers()
    await expect(h.input('s1', 'x'.repeat(65537))).rejects.toThrow('Invalid input')
    await expect(h.input('s1', '')).rejects.toThrow('Invalid input')
    await expect(h.input('s1', 7 as unknown as string)).rejects.toThrow('Invalid input')
    await h.input('s1', 'x'.repeat(65536))
    await h.input('s1', '\x03')
    expect(service.input).toHaveBeenCalledTimes(2)
  })

  it('every method validates the session id and run validates the text before the service sees it', async () => {
    const { handlers: h, service } = handlers()
    await expect(h.attach('' as string)).rejects.toThrow('Invalid id')
    await expect(h.restart(5 as unknown as string)).rejects.toThrow('Invalid id')
    await expect(h.run('s1', 'echo ‮ hi')).rejects.toThrow('control or invisible')
    expect(service.run).not.toHaveBeenCalled()
    await h.run('s1', 'ls  \r\n')
    expect(service.run).toHaveBeenCalledWith('s1', 'ls')
  })
})
