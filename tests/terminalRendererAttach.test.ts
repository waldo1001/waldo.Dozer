import { describe, expect, it } from 'vitest'
import { decideData, exitText } from '../src/renderer/src/terminal/attachState'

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
