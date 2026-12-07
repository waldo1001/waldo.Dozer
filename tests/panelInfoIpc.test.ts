import { describe, expect, it, vi } from 'vitest'

const handled = vi.hoisted(() => [] as string[])
vi.mock('electron', () => ({ ipcMain: { handle: (channel: string) => handled.push(channel) } }))
vi.mock('../src/main/sessions/singleton', () => ({ sessionManager: () => ({}) }))

import { panelHandlers, registerPanel } from '../src/main/ipc/panel'
import type { SessionManager } from '../src/main/sessions/manager'

function setup() {
  const manager = {
    panelContext: vi.fn(async () => null),
    panelConnectors: vi.fn(async () => []),
    panelReconnect: vi.fn(async () => undefined),
    panelTasks: vi.fn(async () => []),
    panelStopTask: vi.fn(async () => undefined)
  }
  return { manager, handlers: panelHandlers(() => manager as unknown as SessionManager) }
}

describe('panel IPC (17c)', () => {
  it('registers every method except environment (17b registers that one; a second handle would throw)', () => {
    registerPanel()
    expect([...handled].sort()).toEqual(['panel:connectors', 'panel:context', 'panel:copyLoginCommands', 'panel:reconnect', 'panel:stopTask', 'panel:tasks'])
    expect(handled).not.toContain('panel:environment')
  })
  it.each([
    ['context', [7]],
    ['context', ['']],
    ['connectors', [null]],
    ['reconnect', ['s1', '']],
    ['reconnect', ['s1', 5]],
    ['reconnect', ['s1', 'a'.repeat(300)]],
    ['tasks', [undefined]],
    ['stopTask', ['s1', '']],
    ['stopTask', ['s1', {}]]
  ] as const)('%s(%j) throws before reaching the manager', async (method, args) => {
    const { handlers, manager } = setup()
    await expect((handlers[method] as (...a: unknown[]) => Promise<unknown>)(...args)).rejects.toThrow()
    for (const fn of Object.values(manager)) expect(fn).not.toHaveBeenCalled()
  })
  it('valid calls pass through', async () => {
    const { handlers, manager } = setup()
    await handlers.context('s1')
    await handlers.connectors('s1')
    await handlers.reconnect('s1', 'srv')
    await handlers.tasks('s1')
    await handlers.stopTask('s1', 'task-1')
    expect(manager.panelReconnect).toHaveBeenCalledWith('s1', 'srv')
    expect(manager.panelStopTask).toHaveBeenCalledWith('s1', 'task-1')
  })
})
