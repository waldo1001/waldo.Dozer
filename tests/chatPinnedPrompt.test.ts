import { describe, expect, it } from 'vitest'
import { describeAttachment } from '../src/renderer/src/chat/attachments'
import type { ChatItem } from '../src/renderer/src/chat/model'
import { groupTurns, pinnedText, type UserItem } from '../src/renderer/src/chat/pinnedTurns'

const user = (id: string, extra: Partial<UserItem> = {}): UserItem => ({ kind: 'user', id, text: id, attachments: [], at: '2026-11-08T10:00:00.000Z', ...extra })
const assistant = (messageId: string): ChatItem => ({ kind: 'assistant', messageId, blocks: [], streaming: false, at: null })
const notice = (): ChatItem => ({ kind: 'notice', level: 'info', text: 'n', at: '2026-11-08T10:00:00.000Z' })
const turn = (): ChatItem => ({ kind: 'turn', success: true, costUsd: 0, durationMs: 1, errors: [], at: '2026-11-08T10:00:00.000Z' })

describe('groupTurns', () => {
  it('T1 empty gives no groups', () => {
    expect(groupTurns([])).toEqual([])
  })
  it('T2 a leading notice, then two turns', () => {
    const n = notice()
    const u1 = user('u1')
    const u2 = user('u2')
    const a1 = assistant('a1')
    const t = turn()
    const a2 = assistant('a2')
    expect(groupTurns([n, u1, a1, t, u2, a2])).toEqual([
      { key: 'lead', user: null, items: [n] },
      { key: 'turn:u1', user: u1, items: [a1, t] },
      { key: 'turn:u2', user: u2, items: [a2] }
    ])
  })
  it('T3 starting with a user item has no lead group', () => {
    const groups = groupTurns([user('u1'), assistant('a1')])
    expect(groups.map((g) => g.key)).toEqual(['turn:u1'])
  })
  it('T4 two user items in a row give two groups, the first empty', () => {
    const groups = groupTurns([user('u1'), user('u2')])
    expect(groups.map((g) => g.key)).toEqual(['turn:u1', 'turn:u2'])
    expect(groups[0]?.items).toEqual([])
  })
})

describe('pinnedText', () => {
  it('T5 collapses whitespace runs', () => {
    expect(pinnedText(user('x', { text: 'a\n\n  b\tc ' }))).toEqual({ text: 'a b c', filesOnly: false })
  })
  it('T6 keeps backticks and fences as typed', () => {
    expect(pinnedText(user('x', { text: '```ts\nconst a = 1\n```' }))).toEqual({ text: '```ts const a = 1 ```', filesOnly: false })
  })
  it('T7 no text: file names, then attachment labels, muted', () => {
    const item = user('x', {
      text: '',
      files: [{ name: 'spec.pdf', kind: 'pdf', size: 1, delivery: 'path' }],
      attachments: ['data:image/png;base64,AAAA']
    })
    expect(pinnedText(item)).toEqual({ text: 'spec.pdf, ' + describeAttachment('data:image/png;base64,AAAA').label, filesOnly: true })
  })
  it('T8 whitespace only and nothing attached gives empty text', () => {
    expect(pinnedText(user('x', { text: '  \n ' }))).toEqual({ text: '', filesOnly: false })
  })
  it('T9 text wins over files', () => {
    const item = user('x', { text: 'hi', files: [{ name: 'spec.pdf', kind: 'pdf', size: 1, delivery: 'path' }] })
    expect(pinnedText(item)).toEqual({ text: 'hi', filesOnly: false })
  })
})
