import { describe, expect, it } from 'vitest'
import { createAttachGuard, decideData, exitText, exitOfSnapshot } from '../src/renderer/src/terminal/attachState'

describe('decideData (B9.3)', () => {
  it('queues until the snapshot is there', () => {
    expect(decideData(null, { generation: 1, seq: 1 })).toBe('queue')
  })
  it('drops what the snapshot already holds, writes what is newer', () => {
    const snap = { generation: 2, seq: 5 }
    expect(decideData(snap, { generation: 2, seq: 4 })).toBe('drop')
    expect(decideData(snap, { generation: 2, seq: 5 })).toBe('drop')
    expect(decideData(snap, { generation: 2, seq: 6 })).toBe('write')
  })
  it('an older generation is dropped, a newer one reattaches', () => {
    const snap = { generation: 2, seq: 5 }
    expect(decideData(snap, { generation: 1, seq: 99 })).toBe('drop')
    expect(decideData(snap, { generation: 3, seq: 1 })).toBe('reattach')
  })
})

describe('exitText (B9.7)', () => {
  it('code and signal', () => {
    expect(exitText(0, null)).toBe('Shell exited (code 0).')
    expect(exitText(130, null)).toBe('Shell exited (code 130).')
    expect(exitText(null, 1)).toBe('Shell ended by signal 1.')
  })
})

describe('exitOfSnapshot (round 1, item 5)', () => {
  it('a running shell has no exit', () => {
    expect(exitOfSnapshot({ state: 'running', exitCode: null })).toBeNull()
  })
  it('an exited shell keeps its code and its signal across a re-attach', () => {
    expect(exitOfSnapshot({ state: 'exited', exitCode: null, exitSignal: 1 })).toEqual({ exitCode: null, signal: 1 })
    const exit = exitOfSnapshot({ state: 'exited', exitCode: null, exitSignal: 1 })!
    expect(exitText(exit.exitCode, exit.signal)).toBe('Shell ended by signal 1.')
    expect(exitOfSnapshot({ state: 'exited', exitCode: 3 })).toEqual({ exitCode: 3, signal: null })
  })
})

describe('createAttachGuard (round 1, item 6)', () => {
  it('lets one attach run at a time; a second request while one is in flight is refused', () => {
    const guard = createAttachGuard()
    expect(guard.tryBegin()).toBe(true)
    expect(guard.tryBegin()).toBe(false)
    expect(guard.inFlight).toBe(true)
    guard.end()
    expect(guard.inFlight).toBe(false)
    expect(guard.tryBegin()).toBe(true)
  })
})
