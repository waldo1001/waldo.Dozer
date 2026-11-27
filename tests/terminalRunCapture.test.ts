import { describe, expect, it } from 'vitest'
import { RunCapture, RUN_CAPTURE_RAW_CHARS, RUN_OUTPUT_CHARS, RUN_WAIT_MS, stripTerminal } from '../src/main/terminal/runCapture'

const STATUS = (n: number): string => `\x1b]6973;claunes-status;${n}\x07`
const PROMPT = '\x1b]6973;claunes-prompt\x07'

describe('stripTerminal (slice 94, B3.2)', () => {
  it('removes CSI colour codes and the line ending', () => {
    expect(stripTerminal('\x1b[31mred\x1b[0m\r\n')).toBe('red')
  })
  it('removes OSC ended by BEL and by ESC backslash', () => {
    expect(stripTerminal('\x1b]0;title\x07a\x1b]8;;x\x1b\\b')).toBe('ab')
  })
  it('keeps only the last carriage-return segment of a line (progress bars)', () => {
    expect(stripTerminal('10%\r50%\r100%\n')).toBe('100%')
  })
  it('a backspace deletes itself and the char before it', () => {
    expect(stripTerminal('ab\bc')).toBe('ac')
  })
  it('keeps tabs and newlines, drops other control characters', () => {
    expect(stripTerminal('a\tb\x01\x7f\nc\x00')).toBe('a\tb\nc')
  })
})

describe('constants', () => {
  it('match the spec', () => {
    expect(RUN_WAIT_MS).toBe(120_000)
    expect(RUN_OUTPUT_CHARS).toBe(20_000)
    expect(RUN_CAPTURE_RAW_CHARS).toBe(200_000)
  })
})

describe('RunCapture (slice 94, B1-B3)', () => {
  it('push returns null for output and the exit code for the status+prompt pair; the output is the text before it', () => {
    const c = new RunCapture('echo out')
    expect(c.push('out\n')).toBeNull()
    expect(c.push(STATUS(2) + PROMPT)).toBe(2)
    expect(c.result('s1', 'ended', 2)).toMatchObject({ sessionId: 's1', command: 'echo out', end: 'ended', exitCode: 2, output: 'out', cutChars: 0, cutKnown: true })
  })

  it('finds the pair split over three chunks', () => {
    const c = new RunCapture('x')
    expect(c.push('\x1b]6973;claunes-st')).toBeNull()
    expect(c.push('atus;0\x07\x1b]6973;claunes-pro')).toBeNull()
    expect(c.push('mpt\x07')).toBe(0)
  })

  it('a bare prompt marker without the status OSC is not an end', () => {
    const c = new RunCapture('x')
    expect(c.push('out\n' + PROMPT)).toBeNull()
  })

  it('after a first end, a second pair returns null', () => {
    const c = new RunCapture('x')
    expect(c.push('a' + STATUS(1) + PROMPT)).toBe(1)
    expect(c.push('b' + STATUS(3) + PROMPT)).toBeNull()
    expect(c.result('s1', 'ended', 1).output).toBe('a')
  })

  it('a result before the end holds the output so far', () => {
    const c = new RunCapture('x')
    c.push('half')
    expect(c.result('s1', 'running', null)).toMatchObject({ end: 'running', exitCode: null, output: 'half' })
  })

  it('cuts to the last 20,000 chars, starting at a line start', () => {
    const c = new RunCapture('x')
    const text = ('x'.repeat(99) + '\n').repeat(300) // 30,000 chars
    c.push(text)
    const r = c.result('s1', 'running', null)
    const stripped = stripTerminal(text)
    expect(r.output.length).toBeLessThanOrEqual(20_000)
    expect(r.output.startsWith('x'.repeat(99))).toBe(true)
    expect(stripped.endsWith(r.output)).toBe(true)
    expect(stripped.charAt(stripped.length - r.output.length - 1)).toBe('\n')
    expect(r.cutChars).toBe(stripped.length - r.output.length)
    expect(r.cutKnown).toBe(true)
  })

  it('a raw overflow makes the cut a lower bound', () => {
    const c = new RunCapture('x')
    for (let i = 0; i < 250; i++) c.push(('y'.repeat(99) + '\n').repeat(10)) // 250,000 chars
    const r = c.result('s1', 'running', null)
    expect(r.cutKnown).toBe(false)
    expect(r.cutChars).toBeGreaterThanOrEqual(230_000)
    expect(r.output.length).toBeLessThanOrEqual(20_000)
  })
})
