import { describe, expect, it, vi } from 'vitest'
import { filesHandlers, panelEnvironmentHandler } from '../src/main/ipc/files'
import type { FilesService } from '../src/main/files/service'
import { API_GROUPS, isApiChannel } from '../src/shared/ipc'

const BASE = { version: '12:1700000000000.5', eol: 'lf', bom: false, overwrite: false }

function setup() {
  const service = {
    list: vi.fn(async () => ({ entries: [], truncated: false, total: 0 })),
    read: vi.fn(async () => ({ kind: 'none' })),
    open: vi.fn(async () => undefined),
    reveal: vi.fn(async () => undefined),
    openInVsCode: vi.fn(async () => undefined),
    watch: vi.fn(async () => undefined),
    write: vi.fn(async () => ({ ok: true, version: '1:1' })),
    environment: vi.fn(async () => ({ projectPath: '/p', branch: null }))
  }
  return { service, handlers: filesHandlers(() => service as unknown as FilesService), panel: panelEnvironmentHandler(() => service as unknown as FilesService) }
}

describe('files IPC', () => {
  it('lists the groups', () => {
    expect(API_GROUPS).toContain('files')
    expect(API_GROUPS).toContain('panel')
    expect(isApiChannel('files:read')).toBe(true)
    expect(isApiChannel('panel:environment')).toBe(true)
  })
  it.each([
    ['list', ['', '/p']],
    ['list', [7, '/p']],
    ['list', ['s1', '']],
    ['list', ['s1', 7]],
    ['read', ['s1', 'a'.repeat(5000)]],
    ['read', ['s1', 'a\0b']],
    ['open', ['s1', null]],
    ['reveal', ['s1', undefined]],
    ['openInVsCode', ['']],
    ['openInVsCode', [7]],
    ['watch', ['s1', 5]],
    ['watch', ['s1', '']],
    ['write', ['', '/p', 'x', BASE]],
    ['write', ['s1', '', 'x', BASE]],
    ['write', ['s1', '/p', 7, BASE]],
    ['write', ['s1', '/p', 'x'.repeat(1_048_577), BASE]],
    ['write', ['s1', '/p', 'x', null]],
    ['write', ['s1', '/p', 'x', { ...BASE, eol: 'cr' }]],
    ['write', ['s1', '/p', 'x', { ...BASE, version: 'abc' }]],
    ['write', ['s1', '/p', 'x', { ...BASE, overwrite: 'yes' }]],
    ['write', ['s1', '/p', 'x', { ...BASE, bom: 1 }]],
    ['write', ['s1', '/p', 'x', { ...BASE, version: '1:2'.padEnd(65, '0') }]]
  ] as const)('%s(%j) throws before reaching the service', async (method, args) => {
    const { handlers, service } = setup()
    await expect((handlers[method] as (...a: unknown[]) => Promise<unknown>)(...args)).rejects.toThrow()
    for (const fn of Object.values(service)) expect(fn).not.toHaveBeenCalled()
  })
  it('valid calls pass through', async () => {
    const { handlers, service } = setup()
    await handlers.list('s1', '/p')
    await handlers.read('s1', '~/x')
    await handlers.open('s1', './y')
    await handlers.reveal('s1', '/p')
    await handlers.openInVsCode('s1')
    await handlers.watch('s1', '/p/a.ts')
    await handlers.watch('s1', null)
    await handlers.write('s1', '/p/a.txt', 'text', BASE as never)
    expect(service.write).toHaveBeenCalledWith('s1', '/p/a.txt', 'text', BASE)
    expect(service.list).toHaveBeenCalledWith('s1', '/p')
    expect(service.read).toHaveBeenCalledWith('s1', '~/x')
    expect(service.openInVsCode).toHaveBeenCalledWith('s1')
    expect(service.watch).toHaveBeenNthCalledWith(2, 's1', null)
  })
  it('panel.environment validates the id', async () => {
    const { panel, service } = setup()
    await expect(panel('')).rejects.toThrow()
    await panel('s1')
    expect(service.environment).toHaveBeenCalledWith('s1')
  })
})
