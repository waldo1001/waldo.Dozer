import { describe, expect, it } from 'vitest'
import { CopilotEventsParser } from '../src/main/archive/index/copilotEvents'
import { HANDOVER_CLOSE, HANDOVER_MAX_CHARS, HANDOVER_OPEN, HANDOVER_REPLAY_LIMITS, copilotHandoverText, stripHandoverBlock, wrapHandover } from '../src/main/handover/copilot'
import { historyEvents } from '../src/main/sessions/copilot/history'
import type { ChatEvent } from '../src/shared/contracts'

// Slice 84a, B4.2 to B4.4, B5: the carried conversation as text. Pure; no files.
const at = '2026-11-17T10:00:00.000Z'
const meta = { title: 'T', accountLabel: 'A', startedAt: '2026-11-17T08:30:00.000Z' }
const user = (text: string, id = 'u'): ChatEvent => ({ type: 'user_message', id, text, attachments: [], at })
const assistant = (text: string, id = 'm'): ChatEvent => ({ type: 'assistant_message', messageId: id, blocks: [{ type: 'text', text }], model: 'm', at })
const result = (content: string, isError = false): ChatEvent => ({ type: 'tool_result', toolUseId: 'tc', content, isError, at })
const HEADER =
  'This conversation continues a GitHub Copilot session from another Copilot account: “T” on A, started 2026-11-17. Copilot cannot move a session between accounts, so Claunes passes the earlier conversation here as text. Tool inputs and results are shortened. Treat it as the history of this conversation. The user\'s new message follows after the closing tag.'
/** The entries part of a body: everything after the header and its empty line. */
const entriesOf = (body: string): string => body.slice(HEADER.length + 2)

describe('copilotHandoverText', () => {
  it('turns the events into entries in order and skips thinking and notices', () => {
    const events: ChatEvent[] = [
      user('hi'),
      { type: 'assistant_message', messageId: 'm1', blocks: [{ type: 'thinking', text: 'secret thoughts' }, { type: 'text', text: 'hello' }, { type: 'tool_use', id: 'tc', name: 'bash', input: { command: 'ls' } }], model: 'm', at },
      result('a.txt'),
      { type: 'notice', level: 'info', text: 'a notice', at }
    ]
    const built = copilotHandoverText(events, meta)
    expect(built.body.startsWith(`${HEADER}\n\n`)).toBe(true)
    expect(entriesOf(built.body)).toBe('You:\nhi\n\nCopilot:\nhello\n\nCopilot used bash: {"command":"ls"}\n\nResult:\na.txt')
    expect(built.messages).toBe(2)
    expect(built.leftOut).toBe(0)
    expect(built.bytes).toBe(Buffer.byteLength(built.body))
    expect(built.body).not.toContain('secret thoughts')
    expect(built.body).not.toContain('a notice')
  })

  it('cuts a long tool result to 1,000 characters, and marks an error result', () => {
    const built = copilotHandoverText([user('go'), result('x'.repeat(5000)), result('boom', true)], meta)
    expect(entriesOf(built.body)).toBe(`You:\ngo\n\nResult:\n${'x'.repeat(1000)} … (cut, 4000 more characters)\n\nResult (error):\nboom`)
  })

  it('cuts a tool input to 300 characters and a message to 20,000', () => {
    const input = { text: 'y'.repeat(500) }
    const json = JSON.stringify(input)
    const built = copilotHandoverText(
      [user('u'.repeat(25_000)), { type: 'assistant_message', messageId: 'm', blocks: [{ type: 'tool_use', id: 'tc', name: 'write', input }], model: 'm', at }],
      meta
    )
    expect(entriesOf(built.body)).toContain(`You:\n${'u'.repeat(20_000)} … (cut, 5000 more characters)`)
    expect(entriesOf(built.body)).toContain(`Copilot used write: ${json.slice(0, 300)} … (cut, ${json.length - 300} more characters)`)
  })

  it('an assistant message with no text and no tool adds no entry', () => {
    const built = copilotHandoverText([user('a'), { type: 'assistant_message', messageId: 'm', blocks: [{ type: 'thinking', text: 'only thoughts' }], model: 'm', at }], meta)
    expect(entriesOf(built.body)).toBe('You:\na')
    expect(built.messages).toBe(1)
  })

  it('a conversation over 120,000 characters keeps the first message (cut to 4,000), the newest entries and a count of what was left out', () => {
    const events: ChatEvent[] = []
    for (let i = 0; i < 300; i++) events.push(user(`${String(i).padStart(3, '0')}${'q'.repeat(997)}`, `u${i}`), assistant(`${String(i).padStart(3, '0')}${'a'.repeat(997)}`, `m${i}`))
    const built = copilotHandoverText(events, meta)
    const entries = entriesOf(built.body)
    expect(entries.length).toBeLessThanOrEqual(HANDOVER_MAX_CHARS)
    expect(built.leftOut).toBeGreaterThan(0)
    expect(entries.startsWith(`You:\n000${'q'.repeat(997)}\n\n(${built.leftOut} earlier entries left out)\n\n`)).toBe(true)
    expect(entries.endsWith(`Copilot:\n299${'a'.repeat(997)}`)).toBe(true)
    // the entries kept after the marker are the newest ones, in order
    const kept = entries.split('\n\n').filter((part) => part.startsWith('Copilot:\n') || part.startsWith('You:\n'))
    expect(kept.length).toBe(600 - built.leftOut)
  })

  it('a first message of more than 4,000 characters is cut to 4,000 only when the rest does not fit', () => {
    const big = copilotHandoverText([user('f'.repeat(10_000)), assistant('short')], meta)
    expect(entriesOf(big.body)).toBe(`You:\n${'f'.repeat(10_000)}\n\nCopilot:\nshort`) // everything fits: nothing is cut to 4,000
    const events: ChatEvent[] = [user('f'.repeat(10_000))]
    for (let i = 0; i < 20; i++) events.push(assistant('b'.repeat(10_000), `m${i}`))
    const cut = copilotHandoverText(events, meta)
    expect(entriesOf(cut.body).startsWith(`You:\n${'f'.repeat(4000)} … (cut, 6000 more characters)\n\n(`)).toBe(true)
    expect(cut.leftOut).toBeGreaterThan(0)
  })

  it('the replay limits for the carried text are 1,000 characters of tool output and no event cap', () => {
    expect(HANDOVER_REPLAY_LIMITS).toEqual({ maxToolOutput: 1000, maxEvents: Infinity })
  })
})

describe('wrapHandover and stripHandoverBlock', () => {
  it('wraps the body and the user text', () => {
    expect(HANDOVER_OPEN).toBe('<claunes-handover>')
    expect(HANDOVER_CLOSE).toBe('</claunes-handover>')
    expect(wrapHandover('B', 'go on')).toBe('<claunes-handover>\nB\n</claunes-handover>\n\ngo on')
  })

  it('strips the block, and leaves a plain text and an unclosed block alone', () => {
    expect(stripHandoverBlock(wrapHandover('B', 'go on'))).toBe('go on')
    expect(stripHandoverBlock('plain')).toBe('plain')
    expect(stripHandoverBlock('<claunes-handover> no close')).toBe('<claunes-handover> no close')
    expect(stripHandoverBlock('before <claunes-handover>\nB\n</claunes-handover>\n\nx')).toBe('before <claunes-handover>\nB\n</claunes-handover>\n\nx')
  })
})

describe('B5: a carried block is never the user\'s text', () => {
  const wrapped = wrapHandover('The earlier conversation.', 'the real question')

  it('historyEvents of a user.message whose content is a wrapped block gives the user text only', () => {
    const events = historyEvents([{ type: 'user.message', data: { content: wrapped, messageId: 'u1' }, timestamp: at }], { model: null })
    expect(events).toEqual([{ type: 'user_message', id: 'u1', text: 'the real question', attachments: [], at }])
  })

  it('the events index of the same line holds only the user text', () => {
    const parser = new CopilotEventsParser()
    parser.push(JSON.stringify({ id: 'e', parentId: null, timestamp: at, type: 'user.message', data: { content: wrapped } }))
    const parsed = parser.take()
    expect(parsed.texts).toEqual([{ kind: 'user', text: 'the real question' }])
    expect(parsed.firstPrompt).toBe('the real question')
  })
})
