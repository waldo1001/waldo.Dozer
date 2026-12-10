import { describe, expect, it, vi } from 'vitest'
import { BUSY_LABEL, createDoneRunner, markRunsDone } from '../src/renderer/src/schedules/doneChecks'

describe('markRunsDone with isDone (slice 160)', () => {
  it('skips a run that is already done without calling markDone', async () => {
    const fn = vi.fn(async (_id: string) => undefined)
    const result = await markRunsDone(['a', 'b'], fn, (id) => id === 'a')
    expect(fn.mock.calls.map((c) => c[0])).toEqual(['b'])
    expect(result).toEqual({ failed: 0, error: null })
  })

  it('does not count a throw when the run is done by then', async () => {
    let flag = false
    const result = await markRunsDone(
      ['a'],
      async () => {
        flag = true
        throw new Error('done already')
      },
      () => flag
    )
    expect(result).toEqual({ failed: 0, error: null })
  })

  it('counts a throw when the run is still not done', async () => {
    const result = await markRunsDone(
      ['a'],
      async () => {
        throw new Error('busy')
      },
      () => false
    )
    expect(result).toEqual({ failed: 1, error: 'busy' })
  })

  it('makes no call when every run is done', async () => {
    const fn = vi.fn(async (_id: string) => undefined)
    const result = await markRunsDone(['a', 'b'], fn, () => true)
    expect(fn).not.toHaveBeenCalled()
    expect(result).toEqual({ failed: 0, error: null })
  })

  it('has the busy label with the one-character ellipsis', () => {
    expect(BUSY_LABEL).toBe('Marking done…')
  })
})

describe('createDoneRunner (slice 160)', () => {
  const setup = (markDone?: (id: string) => Promise<void>) => {
    const releases: (() => void)[] = []
    const md = vi.fn(
      markDone ??
        ((_id: string) =>
          new Promise<void>((resolve) => {
            releases.push(resolve)
          }))
    )
    const onBusy = vi.fn()
    const onResult = vi.fn()
    const runner = createDoneRunner({ markDone: md, isDone: () => false, onBusy, onResult })
    const release = async (): Promise<void> => {
      // release whatever is pending, until the batch has no more pending calls
      for (let i = 0; i < 20; i++) {
        await Promise.resolve()
        const r = releases.shift()
        if (r) r()
      }
    }
    return { runner, md, onBusy, onResult, release }
  }

  it('ignores a second run of a busy schedule: one batch, one result, busy true then false', async () => {
    const { runner, md, onBusy, onResult, release } = setup()
    const first = runner.run('a', ['r1', 'r2'])
    const second = runner.run('a', ['r1', 'r2'])
    expect(second).toBeNull()
    await release()
    expect(await first).toEqual({ failed: 0, error: null })
    expect(md).toHaveBeenCalledTimes(2)
    expect(onResult).toHaveBeenCalledTimes(1)
    expect(onResult).toHaveBeenCalledWith('a', { failed: 0, error: null })
    expect(onBusy.mock.calls).toEqual([
      ['a', true],
      ['a', false]
    ])
  })

  it('lets another schedule run while one is busy', async () => {
    const { runner, md, release } = setup()
    const first = runner.run('a', ['r1'])
    const other = runner.run('b', ['r3'])
    expect(other).not.toBeNull()
    expect(md).toHaveBeenCalledWith('r3')
    await release()
    await first
    await other
  })

  it('runs a schedule again after its batch ended', async () => {
    const { runner, release } = setup()
    const first = runner.run('a', ['r1'])
    await release()
    await first
    const again = runner.run('a', ['r1'])
    expect(again).not.toBeNull()
    await release()
    await again
  })

  it('reports a failure and still clears busy', async () => {
    const { runner, onBusy, onResult } = setup(async () => {
      throw new Error('boom')
    })
    const result = await runner.run('a', ['r1'])
    expect(result).toEqual({ failed: 1, error: 'boom' })
    expect(onResult).toHaveBeenCalledWith('a', { failed: 1, error: 'boom' })
    expect(onBusy).toHaveBeenLastCalledWith('a', false)
  })
})
