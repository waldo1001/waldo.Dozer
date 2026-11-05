import { describe, expect, it, vi } from 'vitest'
import { busySessions, QuitGuard, shouldPreventQuit } from '../src/main/overview/quitGuard'
import type { SessionSummary } from '../src/shared/contracts'
import { summary } from './overviewHelpers'

describe('shouldPreventQuit (decision 22)', () => {
  it('prevents when any session is working or waiting', () => {
    expect(shouldPreventQuit([summary({ status: 'working' })])).toBe(true)
    expect(shouldPreventQuit([summary({ status: 'idle' }), summary({ id: 's2', status: 'waiting' })])).toBe(true)
  })
  it('does not prevent for idle, error, interrupted and done sessions, or none', () => {
    expect(shouldPreventQuit([])).toBe(false)
    expect(shouldPreventQuit(['idle', 'error', 'interrupted', 'done'].map((status, i) => summary({ id: `s${i}`, status: status as SessionSummary['status'] })))).toBe(false)
  })
  it('busySessions lists exactly the working and waiting ones', () => {
    expect(busySessions([summary({ id: 'a', status: 'working' }), summary({ id: 'b', status: 'idle' }), summary({ id: 'c', status: 'waiting' })]).map((s) => s.id)).toEqual(['a', 'c'])
  })
})

describe('QuitGuard', () => {
  function setup(sessions: SessionSummary[]) {
    const calls: string[] = []
    const guard = new QuitGuard({
      list: () => sessions,
      quitAll: async () => {
        calls.push('quitAll')
      },
      showDialog: (busy) => calls.push(`dialog:${busy.map((s) => s.id).join(',')}`),
      quit: () => calls.push('quit')
    })
    const event = () => ({ preventDefault: vi.fn() })
    return { guard, calls, event }
  }

  it('lets the app quit when nothing is running', () => {
    const { guard, calls, event } = setup([summary({ status: 'idle' })])
    const e = event()
    guard.onBeforeQuit(e)
    expect(e.preventDefault).not.toHaveBeenCalled()
    expect(calls).toEqual([])
  })

  it('prevents the quit and asks the renderer with the working sessions', () => {
    const { guard, calls, event } = setup([summary({ id: 'a', status: 'working' }), summary({ id: 'b', status: 'idle' })])
    const e = event()
    guard.onBeforeQuit(e)
    expect(e.preventDefault).toHaveBeenCalledOnce()
    expect(calls).toEqual(['dialog:a'])
  })

  it('a second quit while the dialog is open quits anyway', () => {
    const { guard, event } = setup([summary({ status: 'working' })])
    guard.onBeforeQuit(event())
    const second = event()
    guard.onBeforeQuit(second)
    expect(second.preventDefault).not.toHaveBeenCalled()
  })

  it('confirm interrupts every session through quitAll, then quits for real without asking again', async () => {
    const { guard, calls, event } = setup([summary({ status: 'working' })])
    guard.onBeforeQuit(event())
    await guard.confirm()
    expect(calls).toEqual(['dialog:s1', 'quitAll', 'quit'])
    const again = event()
    guard.onBeforeQuit(again)
    expect(again.preventDefault).not.toHaveBeenCalled()
  })

  it('cancel closes the dialog so the next quit asks again', () => {
    const { guard, calls, event } = setup([summary({ status: 'working' })])
    guard.onBeforeQuit(event())
    guard.cancel()
    const e = event()
    guard.onBeforeQuit(e)
    expect(e.preventDefault).toHaveBeenCalledOnce()
    expect(calls).toEqual(['dialog:s1', 'dialog:s1'])
  })
})
