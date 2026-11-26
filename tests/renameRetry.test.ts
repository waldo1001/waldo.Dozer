import { describe, expect, it } from 'vitest'
import { renameWithRetry } from '../src/main/platform/renameRetry'

function failing(code: string, times: number): { rename: (from: string, to: string) => void; calls: string[] } {
  const calls: string[] = []
  return {
    calls,
    rename: (from, to) => {
      calls.push(`${from}->${to}`)
      if (calls.length <= times) throw Object.assign(new Error(`${code}: simulated`), { code })
    }
  }
}

describe('renameWithRetry', () => {
  it('RR1 Windows: a rename that fails with EPERM twice then works is retried with growing waits', () => {
    const f = failing('EPERM', 2)
    const waits: number[] = []
    renameWithRetry('a.tmp', 'a', { rename: f.rename, platform: 'win32', sleep: (ms) => waits.push(ms) })
    expect(f.calls).toEqual(['a.tmp->a', 'a.tmp->a', 'a.tmp->a'])
    expect(waits).toEqual([20, 40])
  })

  it('RR2 Windows: EBUSY is retried too', () => {
    const f = failing('EBUSY', 1)
    renameWithRetry('a.tmp', 'a', { rename: f.rename, platform: 'win32', sleep: () => undefined })
    expect(f.calls).toHaveLength(2)
  })

  it('RR3 Windows: a lock that never lifts throws the last error after 5 retries', () => {
    const f = failing('EPERM', 99)
    const waits: number[] = []
    expect(() => renameWithRetry('a.tmp', 'a', { rename: f.rename, platform: 'win32', sleep: (ms) => waits.push(ms) })).toThrow('EPERM: simulated')
    expect(f.calls).toHaveLength(6)
    expect(waits).toEqual([20, 40, 60, 80, 100])
  })

  it('RR4 Windows: any other error is thrown at once, without a wait', () => {
    const f = failing('ENOENT', 99)
    const waits: number[] = []
    expect(() => renameWithRetry('a.tmp', 'a', { rename: f.rename, platform: 'win32', sleep: (ms) => waits.push(ms) })).toThrow('ENOENT')
    expect(f.calls).toHaveLength(1)
    expect(waits).toEqual([])
  })

  it('RR5 elsewhere: EPERM is a real permission error and is thrown at once', () => {
    const f = failing('EPERM', 99)
    const waits: number[] = []
    expect(() => renameWithRetry('a.tmp', 'a', { rename: f.rename, platform: 'darwin', sleep: (ms) => waits.push(ms) })).toThrow('EPERM')
    expect(f.calls).toHaveLength(1)
    expect(waits).toEqual([])
  })

  it('RR6 a rename that works the first time waits for nothing', () => {
    const f = failing('EPERM', 0)
    const waits: number[] = []
    renameWithRetry('a.tmp', 'a', { rename: f.rename, platform: 'win32', sleep: (ms) => waits.push(ms) })
    expect(f.calls).toHaveLength(1)
    expect(waits).toEqual([])
  })
})
