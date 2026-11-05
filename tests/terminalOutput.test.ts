import { afterEach, describe, expect, it, vi } from 'vitest'
import { OutputTracker, PROMPT_MARKER, TERMINAL_BUFFER_CHARS } from '../src/main/terminal/output'

afterEach(() => vi.useRealTimers())

describe('OutputTracker buffer (T9)', () => {
  it('caps at 524288 chars, keeps the newest and starts after a newline; seq counts chunks', () => {
    const t = new OutputTracker()
    const line = 'x'.repeat(99) + '\n'
    for (let i = 0; i < 6000; i++) t.push(line)
    const { buffer, seq } = t.snapshot()
    expect(seq).toBe(6000)
    expect(buffer.length).toBeLessThanOrEqual(TERMINAL_BUFFER_CHARS)
    expect(buffer.length).toBeGreaterThan(TERMINAL_BUFFER_CHARS - 4096)
    expect(buffer.startsWith('x'.repeat(99) + '\n')).toBe(true)
    expect(buffer.endsWith('\n')).toBe(true)
  })

  it('keeps everything below the cap and numbers the first chunk 1', () => {
    const t = new OutputTracker()
    expect(t.snapshot()).toEqual({ buffer: '', seq: 0 })
    t.push('a')
    t.push('b')
    expect(t.snapshot()).toEqual({ buffer: 'ab', seq: 2 })
  })

  it('cuts without a newline hunt when the first 4096 chars hold none', () => {
    const t = new OutputTracker()
    t.push('y'.repeat(TERMINAL_BUFFER_CHARS + 10))
    expect(t.snapshot().buffer.length).toBe(TERMINAL_BUFFER_CHARS)
  })
})

describe('OutputTracker prompt marker (T10)', () => {
  it('sees a marker split across two chunks', () => {
    const t = new OutputTracker()
    expect(t.promptSeen).toBe(false)
    t.push('\x1b]6973;claunes-')
    expect(t.promptSeen).toBe(false)
    t.push('prompt\x07')
    expect(t.promptSeen).toBe(true)
    expect(PROMPT_MARKER).toBe('\x1b]6973;claunes-prompt\x07')
  })

  it('waitForPrompt resolves false after the timeout and true on a marker (also one already seen)', async () => {
    vi.useFakeTimers()
    const none = new OutputTracker()
    const timedOut = none.waitForPrompt(50)
    await vi.advanceTimersByTimeAsync(50)
    await expect(timedOut).resolves.toBe(false)

    const later = new OutputTracker()
    const waiting = later.waitForPrompt(10000)
    later.push('hello ' + PROMPT_MARKER)
    await expect(waiting).resolves.toBe(true)
    await expect(later.waitForPrompt(10)).resolves.toBe(true)
  })
})

describe('OutputTracker.release', () => {
  it('settles every waiter with false at once (the shell ended before its first prompt)', async () => {
    const t = new OutputTracker()
    const waiting = t.waitForPrompt(10000)
    t.release()
    await expect(waiting).resolves.toBe(false)
  })
})

describe('OutputTracker bracketed paste (T11)', () => {
  it('follows the last of ?2004h and ?2004l, also split across chunks', () => {
    const t = new OutputTracker()
    expect(t.bracketedPaste).toBe(false)
    t.push('\x1b[?2004h')
    expect(t.bracketedPaste).toBe(true)
    t.push('\x1b[?20')
    t.push('04l')
    expect(t.bracketedPaste).toBe(false)
    t.push('x\x1b[?2004h')
    expect(t.bracketedPaste).toBe(true)
  })
})
