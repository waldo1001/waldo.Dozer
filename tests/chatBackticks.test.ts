import { describe, expect, it } from 'vitest'
import {
  caretInCodeBlock,
  CODE_BLOCK_HINT,
  COMPOSER_PLAIN_ABOVE,
  enterAction,
  inlineCodeText,
  parseLines,
  userSegments
} from '../src/renderer/src/chat/backticks'

const none = { meta: false, ctrl: false }

describe('backticks parser (slice 43a)', () => {
  it('exports the constants', () => {
    expect(CODE_BLOCK_HINT).toBe('Code block: Enter adds a line, ⌘Enter sends')
    expect(COMPOSER_PLAIN_ABOVE).toBe(100_000)
  })

  it('T1 inline code between text', () => {
    expect(parseLines('a `b` c')[0]?.spans).toEqual([
      { kind: 'text', text: 'a ' },
      { kind: 'code', marker: '`', raw: 'b' },
      { kind: 'text', text: ' c' }
    ])
  })

  it('T2 a double run holds a single backtick', () => {
    expect(parseLines('``a`b``')[0]?.spans).toEqual([{ kind: 'code', marker: '``', raw: 'a`b' }])
  })

  it('T3 a run without a closing run stays text', () => {
    expect(parseLines('a `b')[0]?.spans).toEqual([{ kind: 'text', text: 'a `b' }])
  })

  it('T4 inline code does not cross lines', () => {
    const lines = parseLines('`a\nb`')
    expect(lines).toHaveLength(2)
    for (const line of lines) expect(line.spans.every((s) => s.kind === 'text')).toBe(true)
  })

  it('T5 roles and lastOfBlock of a closed block', () => {
    const lines = parseLines('```ts\nx\n```\ny')
    expect(lines.map((l) => l.role)).toEqual(['open', 'body', 'close', null])
    expect(lines.map((l) => l.lastOfBlock)).toEqual([false, false, true, false])
  })

  it('T6 an open block runs to the end', () => {
    const lines = parseLines('```\nx')
    expect(lines.map((l) => l.role)).toEqual(['open', 'body'])
    expect(lines.map((l) => l.lastOfBlock)).toEqual([false, true])
  })

  it('T7 a shorter run does not close a longer fence', () => {
    expect(parseLines('````\n```\n````').map((l) => l.role)).toEqual(['open', 'body', 'close'])
  })

  it('T8 up to three spaces of indent open a fence, four do not', () => {
    expect(parseLines('   ```\nx\n```')[0]?.role).toBe('open')
    expect(parseLines('    ```')[0]?.role).toBeNull()
  })

  it('T9 a backtick in the info string is no fence', () => {
    const line = parseLines('```x```')[0]
    expect(line?.role).toBeNull()
    expect(line?.spans).toEqual([{ kind: 'code', marker: '```', raw: 'x' }])
  })

  it('T10 tilde fences and backslash escapes have no meaning', () => {
    expect(parseLines('~~~\n`a`').every((l) => l.role === null)).toBe(true)
    expect(parseLines('\\`a`')[0]?.spans.some((s) => s.kind === 'code')).toBe(true)
  })

  it('T11 inside a block nothing is parsed', () => {
    expect(parseLines('```\n`a`')[1]?.spans).toEqual([{ kind: 'text', text: '`a`' }])
  })

  it('T12 inlineCodeText strips one space from each end', () => {
    expect(inlineCodeText(' `x` ')).toBe('`x`')
    expect(inlineCodeText('  ')).toBe('  ')
    expect(inlineCodeText(' x')).toBe(' x')
  })

  it('T13 userSegments splits text and block, dropping the line break next to the block', () => {
    expect(userSegments('a\n```\nb\n```\nc')).toEqual([
      { kind: 'text', spans: [{ kind: 'text', text: 'a' }] },
      { kind: 'block', raw: '```\nb\n```' },
      { kind: 'text', spans: [{ kind: 'text', text: 'c' }] }
    ])
  })

  it('T14 blank lines are kept and an open block runs to the end', () => {
    expect(userSegments('a\n\n```\nb')).toEqual([
      { kind: 'text', spans: [{ kind: 'text', text: 'a\n' }] },
      { kind: 'block', raw: '```\nb' }
    ])
  })

  it('T15 CRLF and CR read as LF', () => {
    expect(userSegments('a\r\n```\r\nb\r\n```')).toEqual(userSegments('a\n```\nb\n```'))
    expect(userSegments('a\rb')).toEqual(userSegments('a\nb'))
  })

  it('T16 caretInCodeBlock', () => {
    const t = '```\nx\n```\ny'
    for (const c of [0, 3, 4, 5, 6, 8, 9]) expect(caretInCodeBlock(t, c), `caret ${c}`).toBe(true)
    expect(caretInCodeBlock(t, 10)).toBe(false)
    expect(caretInCodeBlock(t, 11)).toBe(false)
    expect(caretInCodeBlock('```', 999)).toBe(true)
  })

  it('T17 Enter on the closing fence adds a line', () => {
    const t = '```\nx\n```'
    expect(enterAction(t, t.length, none)).toBe('newline')
    expect(enterAction(t, 6, none)).toBe('newline')
  })

  it('T18 Enter outside a block sends', () => {
    expect(enterAction('a `b` c', 3, none)).toBe('send')
    const t = '```\nx\n```\ny'
    expect(enterAction(t, 10, none)).toBe('send')
  })

  it('T19 Cmd or Ctrl+Enter in a block sends', () => {
    expect(enterAction('```\nx', 5, { meta: true, ctrl: false })).toBe('send')
    expect(enterAction('```\nx', 5, { meta: false, ctrl: true })).toBe('send')
  })

  it('T20 only the selection start decides', () => {
    expect(enterAction('```\nx\n```\ny', 4, none)).toBe('newline')
  })
})
