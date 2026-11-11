import { describe, expect, it } from 'vitest'
import { linesToEvents } from '../src/main/archive/replay'
import { renderRead, type LinkSubject } from '../src/main/sessionLinks/view'
import type { ChatEvent } from '../src/shared/contracts'
import { nestedHeader } from '../src/shared/nestedSessions'
import { summary } from './overviewHelpers'

// Slice 62, B22 and B23 (P20): a nested message is still marked after a restart (the history rebuild) and in read_session.
const ID = '0a1b2c3d-1111-4222-8333-444455556666'
const AT = '2026-11-11T10:00:00.000Z'
let n = 0
const user = (content: string): string => JSON.stringify({ type: 'user', uuid: `u-${++n}`, timestamp: AT, isSidechain: false, message: { role: 'user', content } })

describe('linesToEvents (B22)', () => {
  it('a user text that starts with a valid header gives a user_message with from; the text stays whole', () => {
    const text = `${nestedHeader({ direction: 'child', sessionId: ID, title: 'Fix "tests"' })}\nThe task you gave it finished.\nLast reply:\nok`
    const events = linesToEvents([user(text)])
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'user_message', text, from: { direction: 'child', sessionId: ID, title: 'Fix "tests"' } })
  })

  it('a parent prompt gives from.direction parent', () => {
    const text = `${nestedHeader({ direction: 'parent', sessionId: ID, title: 'Main' })}\nrun the tests`
    expect(linesToEvents([user(text)])[0]).toMatchObject({ from: { direction: 'parent', sessionId: ID, title: 'Main' } })
  })

  it('other text gives none, also text that holds the header after the first line', () => {
    for (const text of ['hello', `hi\n${nestedHeader({ direction: 'parent', sessionId: ID, title: 'Main' })}`]) {
      const [event] = linesToEvents([user(text)])
      expect(event).toMatchObject({ type: 'user_message', text })
      expect(event).not.toHaveProperty('from')
    }
  })
})

describe('renderRead (B23)', () => {
  const subject: LinkSubject = { summary: summary({ id: ID, title: 'Plan', accountId: 'a1' }), accountLabel: 'Test-Alpha', pending: [], runningSubagents: 0, continuedAs: null }
  const event = (text: string, from?: Extract<ChatEvent, { type: 'user_message' }>['from']): ChatEvent => ({ type: 'user_message', id: 'u', text, attachments: [], at: AT, ...(from ? { from } : {}) })
  const read = (events: ChatEvent[]): string => {
    const out = renderRead(subject, events, {})
    if ('error' in out) throw new Error(out.error)
    return out.text
  }

  it('shows From nested session "<title>": <body> instead of You:', () => {
    const header = nestedHeader({ direction: 'child', sessionId: ID, title: 'Fix tests' })
    const text = read([event(`${header}\nThe task you gave it finished.`, { direction: 'child', sessionId: ID, title: 'Fix tests' })])
    expect(text).toContain('[0] From nested session "Fix tests": The task you gave it finished.')
    expect(text).not.toContain('You:')
    expect(text).not.toContain('[Claunes] From')
  })

  it('shows From parent session for the other direction and still masks a token', () => {
    const header = nestedHeader({ direction: 'parent', sessionId: ID, title: 'Main' })
    const text = read([event(`${header}\nuse ghp_${'A'.repeat(30)} here`, { direction: 'parent', sessionId: ID, title: 'Main' })])
    expect(text).toContain('[0] From parent session "Main": use ghp_[redacted] here')
    expect(text).not.toContain('A'.repeat(10))
  })

  it('a user_message without from still reads You:', () => {
    expect(read([event('hello')])).toContain('[0] You: hello')
  })
})
