import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ logged: [] as unknown[][], open: [] as unknown[] }))
vi.mock('electron', () => ({ ipcMain: { handle: () => undefined }, BrowserWindow: { getAllWindows: () => state.open } }))
vi.mock('../src/main/platform/log', () => ({ log: (...args: unknown[]) => state.logged.push(args) }))

import { addEventSink, emitEvent, registerMethod, sendToWindows, setWindowGate } from '../src/main/ipc/registry'
import { apiRouter } from '../src/main/ipc/router'
import type { BrowserWindow } from 'electron'

function fakeWindow() {
  const sent: unknown[][] = []
  const window = { isDestroyed: () => false, webContents: { send: (...args: unknown[]) => sent.push(args) } }
  return { window: window as unknown as BrowserWindow, sent }
}

describe('event sinks, window gate and sendToWindows (122b, B1.4-B1.5)', () => {
  beforeEach(() => {
    setWindowGate(null)
    state.logged.length = 0
    state.open = []
  })

  it('every sink runs, a throwing sink is logged and does not stop the rest, the window still gets the event, unsubscribe works', () => {
    const { window, sent } = fakeWindow()
    const a = vi.fn(() => {
      throw new Error('bad sink')
    })
    const b = vi.fn()
    const offA = addEventSink(a)
    const offB = addEventSink(b)
    const settings = { theme: 'dark' } as never
    emitEvent(() => [window], 'settings:changed', settings)
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledWith('settings:changed', settings)
    expect(sent).toEqual([['event:settings:changed', settings]])
    expect(state.logged.some((entry) => entry[0] === 'warn' && entry[1] === 'ipc' && entry[2] === 'event sink failed')).toBe(true)
    offB()
    emitEvent(() => [window], 'settings:changed', settings)
    expect(b).toHaveBeenCalledTimes(1)
    expect(a).toHaveBeenCalledTimes(2)
    offA()
  })

  it('the gate stops the send to windows but not the sinks; sendToWindows ignores the gate and the sinks', () => {
    const { window, sent } = fakeWindow()
    state.open = [window]
    const sink = vi.fn()
    const off = addEventSink(sink)
    setWindowGate((event) => event !== 'session:summary')
    const summary = { id: 's' } as never
    emitEvent(() => [window], 'session:summary', summary)
    expect(sink).toHaveBeenCalledWith('session:summary', summary)
    expect(sent).toEqual([])
    emitEvent(() => [window], 'settings:changed', {} as never)
    expect(sent).toHaveLength(1)
    sink.mockClear()
    sendToWindows('session:summary', summary)
    expect(sent[1]).toEqual(['event:session:summary', summary])
    expect(sink).not.toHaveBeenCalled()
    off()
  })

  it('without a gate every event is sent', () => {
    const { window, sent } = fakeWindow()
    emitEvent(() => [window], 'session:summary', {} as never)
    expect(sent).toHaveLength(1)
  })

  it('a destroyed window gets nothing', () => {
    const { sent } = fakeWindow()
    const dead = { isDestroyed: () => true, webContents: { send: (...a: unknown[]) => sent.push(a) } } as unknown as BrowserWindow
    emitEvent(() => [dead], 'settings:changed', {} as never)
    expect(sent).toEqual([])
  })

  it('registerMethod puts the handler in the shared router', async () => {
    registerMethod('profiles', 'routerTestMethod', () => 'ok')
    expect(apiRouter.has('profiles:routerTestMethod')).toBe(true)
    await expect(apiRouter.dispatch('profiles:routerTestMethod', [])).resolves.toBe('ok')
  })
})
