import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COPY_FEEDBACK_MS, copyTextOf, copyTitle, createCopyController } from '../src/renderer/src/chat/copyBlock'
import type { CopyState } from '../src/renderer/src/chat/copyBlock'

const WAIT = 'Wait until the message is complete'
const BLOCKED = 'Copy (contains control or invisible characters)'
const FAILED = 'Could not copy. Select the text and copy it yourself.'

describe('copyTextOf (T1, T2)', () => {
  it('removes one trailing newline and keeps console prompts', () => {
    expect(copyTextOf('$ ls\nfile\n')).toBe('$ ls\nfile')
  })
  it('removes only one newline and nothing else', () => {
    expect(copyTextOf('a\n\n')).toBe('a\n')
    expect(copyTextOf('a')).toBe('a')
    expect(copyTextOf('\n')).toBe('')
    expect(copyTextOf('  \n')).toBe('  ')
  })
})

describe('copyTitle (T3, T4)', () => {
  it('idle titles', () => {
    expect(copyTitle('idle', false, false)).toBe('Copy')
    expect(copyTitle('idle', true, false)).toBe(WAIT)
    expect(copyTitle('idle', false, true)).toBe(BLOCKED)
    expect(copyTitle('idle', true, true)).toBe(WAIT)
  })
  it('copied and failed outrank streaming and blocked', () => {
    expect(copyTitle('copied', true, true)).toBe('Copied')
    expect(copyTitle('failed', true, true)).toBe(FAILED)
  })
})

describe('createCopyController (T5 to T10)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  const setup = (write: (t: string) => Promise<void>): { states: CopyState[]; c: ReturnType<typeof createCopyController> } => {
    const states: CopyState[] = []
    return { states, c: createCopyController(write, (s) => states.push(s)) }
  }

  it('T5 resolves: copied, then idle after exactly 1500 ms', async () => {
    expect(COPY_FEEDBACK_MS).toBe(1500)
    const write = vi.fn(async () => undefined)
    const { states, c } = setup(write)
    await c.copy('x')
    expect(write).toHaveBeenCalledWith('x')
    expect(states).toEqual(['copied'])
    vi.advanceTimersByTime(1499)
    expect(states).toEqual(['copied'])
    vi.advanceTimersByTime(1)
    expect(states).toEqual(['copied', 'idle'])
  })

  it('T6 rejects: failed, then idle', async () => {
    const { states, c } = setup(async () => {
      throw new Error('denied')
    })
    await c.copy('x')
    expect(states).toEqual(['failed'])
    vi.advanceTimersByTime(1500)
    expect(states).toEqual(['failed', 'idle'])
  })

  it('T7 throws synchronously: copy does not reject, failed', async () => {
    const { states, c } = setup((() => {
      throw new Error('no clipboard')
    }) as unknown as (t: string) => Promise<void>)
    await expect(c.copy('x')).resolves.toBeUndefined()
    expect(states).toEqual(['failed'])
  })

  it('T8 a second copy restarts the 1.5 s, exactly one idle', async () => {
    const { states, c } = setup(async () => undefined)
    await c.copy('x')
    vi.advanceTimersByTime(1000)
    await c.copy('y')
    vi.advanceTimersByTime(1499)
    expect(states.filter((s) => s === 'idle')).toHaveLength(0)
    vi.advanceTimersByTime(1)
    expect(states.filter((s) => s === 'idle')).toHaveLength(1)
    vi.advanceTimersByTime(5000)
    expect(states.filter((s) => s === 'idle')).toHaveLength(1)
  })

  it('T9 an older result that arrives after a newer one reports nothing', async () => {
    const resolvers: Array<() => void> = []
    const { states, c } = setup(() => new Promise<void>((resolve) => resolvers.push(resolve)))
    const first = c.copy('a')
    const second = c.copy('b')
    resolvers[1]?.()
    await second
    expect(states).toEqual(['copied'])
    resolvers[0]?.()
    await first
    expect(states).toEqual(['copied'])
  })

  it('T10 dispose clears the reset, ignores a pending result, and the controller stays usable', async () => {
    const { states, c } = setup(async () => undefined)
    await c.copy('x')
    c.dispose()
    vi.advanceTimersByTime(1500)
    expect(states).toEqual(['copied'])

    let resolve: () => void = () => undefined
    let calls = 0
    const pending = createCopyController(
      () => (++calls === 1 ? new Promise<void>((r) => (resolve = r)) : Promise.resolve()),
      (s) => states.push(s)
    )
    states.length = 0
    const p = pending.copy('x')
    pending.dispose()
    resolve()
    await p
    expect(states).toEqual([])

    await pending.copy('y')
    expect(states).toEqual(['copied'])
  })
})
