import { describe, expect, it } from 'vitest'
import { NOTICE_ERRORS_MAX, NOTICE_REPLY_MAX, outcomeOf, renderNotSent, renderNotice, splitNotice } from '../src/main/nested/notice'
import type { ChatEvent } from '../src/shared/contracts'
import { summary } from './overviewHelpers'

const CHILD = '0a1b2c3d-1111-4222-8333-444455556666'
const CONT = '99999999-1111-4222-8333-444455556666'
const at = '2026-11-11T10:00:00.000Z'
const reply = (text: string, extra: Partial<Extract<ChatEvent, { type: 'assistant_message' }>> = {}): ChatEvent => ({
  type: 'assistant_message',
  messageId: `m-${Math.random()}`,
  blocks: [{ type: 'text', text }],
  model: 'm',
  at,
  ...extra
})
const failed = (errors: string[]): ChatEvent => ({ type: 'turn_result', success: false, errors } as unknown as ChatEvent)

describe('outcomeOf (B13)', () => {
  it('gives the first matching row, in the order of the spec', () => {
    const limit = { at, resetsAt: null, rateLimitType: null, overageDisabledReason: null }
    expect(outcomeOf(summary({ id: CHILD, status: 'done' }), [], CONT)).toBe(`was continued as claunes://session/${CONT}`)
    expect(outcomeOf(summary({ id: CHILD, status: 'idle' }), [], CONT)).toBe(`was continued as claunes://session/${CONT}`)
    expect(outcomeOf(summary({ id: CHILD, status: 'done', usageLimit: limit }), [], null)).toBe('was marked done')
    expect(outcomeOf(summary({ id: CHILD, status: 'error', usageLimit: limit }), [failed(['x'])], null)).toBe('ran out of usage')
    expect(outcomeOf(summary({ id: CHILD, status: 'error' }), [failed(['boom'])], null)).toBe('failed: boom')
    expect(outcomeOf(summary({ id: CHILD, status: 'interrupted' }), [], null)).toBe('was stopped')
    expect(outcomeOf(summary({ id: CHILD, status: 'idle' }), [], null)).toBe('finished')
  })

  it('failed: uses the errors of the LAST failed turn_result joined with "; " and cut to 300 characters', () => {
    const events = [failed(['old one']), reply('x'), failed(['first', 'second'])]
    expect(outcomeOf(summary({ status: 'error' }), events, null)).toBe('failed: first; second')
    const long = outcomeOf(summary({ status: 'error' }), [failed(['e'.repeat(500)])], null)
    expect(long).toBe(`failed: ${'e'.repeat(NOTICE_ERRORS_MAX)}`)
  })

  it('line breaks in the errors become spaces, so the outcome stays one line', () => {
    expect(outcomeOf(summary({ status: 'error' }), [failed(['boom\nstack', 'two\r\nlines'])], null)).toBe('failed: boom stack; two lines')
  })

  it('failed with no errors is just "failed"', () => {
    expect(outcomeOf(summary({ status: 'error' }), [], null)).toBe('failed')
    expect(outcomeOf(summary({ status: 'error' }), [failed([])], null)).toBe('failed')
  })
})

describe('renderNotice (B14)', () => {
  const child = { id: CHILD, title: 'Fix tests' }

  it('gives the exact text', () => {
    expect(renderNotice(child, 'finished', [reply('All green.')])).toBe(
      `[Claunes] From nested session "Fix tests" claunes://session/${CHILD}\nThe task you gave it finished.\nLast reply:\nAll green.`
    )
  })

  it('uses the last top-level assistant text, not a subagent message', () => {
    const events = [reply('first'), reply('second'), reply('from a subagent', { parentToolUseId: 'toolu_1' })]
    expect(renderNotice(child, 'finished', events)).toContain('Last reply:\nsecond')
    expect(renderNotice(child, 'finished', events)).not.toContain('from a subagent')
  })

  it('a reply of 5000 characters keeps its last 2000', () => {
    const text = 'a'.repeat(3000) + 'b'.repeat(2000)
    const out = renderNotice(child, 'finished', [reply(text)])
    expect(NOTICE_REPLY_MAX).toBe(2000)
    expect(out.endsWith('Last reply:\n' + 'b'.repeat(2000))).toBe(true)
    expect(out.split('Last reply:\n')[1]).toBe('b'.repeat(2000))
  })

  it('masks a token at character 4000 before the cut', () => {
    // The cut falls inside the token (it starts 15 characters before the last 2000), so a cut before masking would leave 19 of its characters.
    const token = 'ghp_' + 'A'.repeat(30)
    const text = 'x'.repeat(3965) + ' ' + token + ' ' + 'y'.repeat(1980)
    const out = renderNotice(child, 'finished', [reply(text)])
    expect(out).toContain('[redacted]')
    expect(out).not.toContain('A'.repeat(10))
  })

  it('no reply gives "none"', () => {
    expect(renderNotice(child, 'was stopped', [])).toBe(`[Claunes] From nested session "Fix tests" claunes://session/${CHILD}\nThe task you gave it was stopped.\nLast reply:\nnone`)
    expect(renderNotice(child, 'was stopped', [reply('')])).toContain('Last reply:\nnone')
  })

  it('splitNotice reads the title and the outcome back', () => {
    expect(splitNotice(renderNotice(child, 'failed: a; b', [reply('x')]))).toEqual({ title: 'Fix tests', outcome: 'failed: a; b' })
    expect(splitNotice('hello')).toBeNull()
  })
})

describe('renderNotSent (B15)', () => {
  it.each([
    ['done', true, 'done'],
    ['interrupted', true, 'stopped'],
    ['error', true, 'failed'],
    ['idle', false, 'done']
  ] as const)('parent %s (started %s) reads "%s"', (status, started, word) => {
    expect(renderNotSent('Fix tests', 'finished', status, started)).toBe(`Nested session "Fix tests" finished. Not sent to Claude: this session is ${word}.`)
  })
})
