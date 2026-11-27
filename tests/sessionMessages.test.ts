import { describe, expect, it } from 'vitest'
import { CardlessBrake, activityOf, renderMessageNotSent, renderMessageNotice, renderNotDelivered, renderSessionList, splitMessageNotice, type ListRow } from '../src/main/sessionLinks/messages'
import { renderNotice } from '../src/main/nested/notice'
import type { ChatEvent, PermissionRequest } from '../src/shared/contracts'
import type { LinkSubject } from '../src/main/sessionLinks/view'
import { summary } from './overviewHelpers'

// Slice 121a (B5.8, B8, B9): the pure half.

const ID = (n: number): string => `0000000${n}-1111-4222-8333-444455556666`
const at = '2026-11-27T10:00:00.000Z'

describe('CardlessBrake (B5.8)', () => {
  it('T2: five adds count 5; reset gives 0; resetSession zeroes the pairs of that session only', () => {
    const brake = new CardlessBrake()
    for (let i = 0; i < 5; i++) brake.add('a>b')
    expect(brake.count('a>b')).toBe(5)
    brake.reset('a>b')
    expect(brake.count('a>b')).toBe(0)
    brake.add('a>b')
    brake.add('b>c')
    brake.add('c>d')
    brake.resetSession('b')
    expect(brake.count('a>b')).toBe(0)
    expect(brake.count('b>c')).toBe(0)
    expect(brake.count('c>d')).toBe(1)
    expect(brake.count('never>seen')).toBe(0)
  })
})

describe('activityOf', () => {
  it('is endedAt when newer than startedAt, else startedAt', () => {
    expect(activityOf({ startedAt: '2026-11-01T00:00:00.000Z', endedAt: '2026-11-02T00:00:00.000Z' })).toBe('2026-11-02T00:00:00.000Z')
    expect(activityOf({ startedAt: '2026-11-03T00:00:00.000Z', endedAt: '2026-11-02T00:00:00.000Z' })).toBe('2026-11-03T00:00:00.000Z')
    expect(activityOf({ startedAt: '2026-11-03T00:00:00.000Z', endedAt: null })).toBe('2026-11-03T00:00:00.000Z')
  })
})

function row(n: number, extra: Partial<LinkSubject> = {}, relation: ListRow['relation'] = null, title = `Session ${n}`, projectPath = '/tmp/project'): ListRow {
  const subject: LinkSubject = {
    summary: summary({ id: ID(n), title, projectPath, status: 'idle' }),
    accountLabel: 'Test-Alpha',
    pending: [],
    runningSubagents: 0,
    continuedAs: null,
    provider: 'claude',
    ...extra
  }
  return { subject, relation }
}

describe('renderSessionList (B9.3)', () => {
  it('T3: the first line, the row format, a waiting row and a relation', () => {
    const question: PermissionRequest = { id: 'r', sessionId: ID(2), toolName: 'AskUserQuestion', input: { questions: [{ question: 'Which one?' }] }, hasSuggestions: false, blockedPath: null, decisionReason: null, createdAt: at }
    const rows = [
      row(1),
      row(2, { summary: summary({ id: ID(2), title: 'Two', projectPath: '/tmp/two', status: 'waiting', waitingKind: 'question' }), pending: [question], provider: 'codex', accountLabel: 'Test-Beta' }),
      row(3, {}, 'child')
    ]
    const lines = renderSessionList(rows, 3).split('\n')
    expect(lines[0]).toBe('Open Claunes sessions (3). Listing them gives no access to read them.')
    expect(lines[1]).toBe(`- "Session 1" claunes://session/${ID(1)} | idle | Test-Alpha (Claude) | /tmp/project`)
    expect(lines[2]).toBe(`- "Two" claunes://session/${ID(2)} | waiting for the user: a question (Question: Which one?) | Test-Beta (Codex) | /tmp/two`)
    expect(lines[3]).toBe(`- "Session 3" claunes://session/${ID(3)} | idle | Test-Alpha (Claude) | /tmp/project | nested under this session`)
    expect(lines).toHaveLength(4)
    expect(renderSessionList([row(4, {}, 'parent')], 1)).toContain('| /tmp/project | parent of this session')
    expect(renderSessionList([row(5, { provider: 'copilot' })], 1)).toContain('(Copilot)')
  })

  it('a title is one line and masked', () => {
    const text = renderSessionList([row(1, {}, null, 'multi\nline sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWX')], 1)
    expect(text.split('\n')).toHaveLength(2)
    expect(text).not.toContain('sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWX')
    expect(text).toContain('"multi line ')
  })

  it('with total 52 and 50 rows the last line is 2 more not shown; with no rows the empty text', () => {
    const rows = Array.from({ length: 50 }, (_, i) => row(i + 1))
    const lines = renderSessionList(rows, 52).split('\n')
    expect(lines).toHaveLength(52)
    expect(lines.at(-1)).toBe('2 more not shown.')
    expect(renderSessionList([], 0)).toBe('No other open Claunes sessions.')
  })
})

describe('the sender notice (B8)', () => {
  const reply: ChatEvent = { type: 'assistant_message', messageId: 'm1', blocks: [{ type: 'text', text: 'All good.' }], model: 'm', at }

  it('T4: renderMessageNotice gives the header, the second line and the last reply; splitMessageNotice reads it back and refuses a task notice', () => {
    const text = renderMessageNotice({ id: ID(1), title: 'Spec 0010' }, 'peer', 'finished', [reply])
    expect(text).toBe(`[Claunes] From session "Spec 0010" claunes://session/${ID(1)}\nThe turn after your message finished.\nLast reply:\nAll good.`)
    expect(splitMessageNotice(text)).toEqual({ title: 'Spec 0010', outcome: 'finished' })
    expect(renderMessageNotice({ id: ID(1), title: 'T' }, 'child', 'was stopped', []).startsWith('[Claunes] From nested session "T"')).toBe(true)
    expect(renderMessageNotice({ id: ID(1), title: 'T' }, 'parent', 'failed: x', []).startsWith('[Claunes] From parent session "T"')).toBe(true)
    expect(splitMessageNotice(renderMessageNotice({ id: ID(1), title: 'T' }, 'child', 'finished', []))).toEqual({ title: 'T', outcome: 'finished' })
    expect(splitMessageNotice(renderNotice({ id: ID(1), title: 'T' }, 'finished', [reply]))).toBeNull()
    expect(splitMessageNotice('hello')).toBeNull()
  })

  it('T5: renderNotDelivered', () => {
    expect(renderNotDelivered('T', 'interrupted')).toBe('Message to "T" not delivered: that session was stopped.')
    expect(renderNotDelivered('T', 'done')).toBe('Message to "T" not delivered: that session is done.')
    expect(renderNotDelivered('T', 'error')).toBe('Message to "T" not delivered: that session failed.')
  })

  it('renderMessageNotSent names the provider and the word', () => {
    expect(renderMessageNotSent('T', 'finished', 'done', true, 'Claude')).toBe('Session "T": the turn after your message finished. Not sent to Claude: this session is done.')
    expect(renderMessageNotSent('T', 'was stopped', 'interrupted', true, 'Codex')).toBe('Session "T": the turn after your message was stopped. Not sent to Codex: this session is stopped.')
    expect(renderMessageNotSent('T', 'failed', 'error', true, 'Copilot')).toBe('Session "T": the turn after your message failed. Not sent to Copilot: this session is failed.')
    expect(renderMessageNotSent('T', 'finished', 'idle', false, 'Claude')).toContain('this session is done.')
  })
})
