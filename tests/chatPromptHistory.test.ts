import { describe, expect, it } from 'vitest'
import type { NestedFrom } from '../src/shared/nestedSessions'
import type { ChatItem } from '../src/renderer/src/chat/model'
import { historyEntries, historyKey, stepHistory } from '../src/renderer/src/chat/promptHistory'

const nested: NestedFrom = { direction: 'child', sessionId: 's', title: 'Child' }
const user = (id: string, text: string, from?: NestedFrom): ChatItem => ({ kind: 'user', id, text, attachments: [], at: '2026-12-10T10:00:00Z', ...(from ? { from } : {}) })
const assistant: ChatItem = { kind: 'assistant', messageId: 'm1', blocks: [], streaming: false, at: null }

const plain = {
  key: 'ArrowUp',
  shift: false,
  alt: false,
  meta: false,
  ctrl: false,
  composing: false,
  collapsed: true,
  menuWithRows: false,
  onFirstRow: true,
  onLastRow: true
}

describe('historyEntries', () => {
  it('lists the user messages newest first', () => {
    expect(historyEntries([user('1', 'a'), assistant, user('2', 'b')])).toEqual(['b', 'a'])
  })
  it('skips a nested message and an empty text', () => {
    expect(historyEntries([user('1', 'a'), user('2', 'n', nested), user('3', '  '), user('4', 'b')])).toEqual(['b', 'a'])
  })
  it('collapses consecutive repeats only', () => {
    expect(historyEntries([user('1', 'go'), user('2', 'go'), user('3', 'x'), user('4', 'go')])).toEqual(['go', 'x', 'go'])
  })
  it('keeps the text unchanged', () => {
    expect(historyEntries([user('1', '  hi\n')])).toEqual(['  hi\n'])
  })
})

describe('historyKey', () => {
  it('ArrowUp on the first row is older', () => {
    expect(historyKey({ ...plain })).toBe('older')
    expect(historyKey({ ...plain, onFirstRow: false })).toBeNull()
  })
  it('ArrowDown on the last row is newer', () => {
    expect(historyKey({ ...plain, key: 'ArrowDown' })).toBe('newer')
    expect(historyKey({ ...plain, key: 'ArrowDown', onLastRow: false })).toBeNull()
  })
  it.each([['shift'], ['alt'], ['meta'], ['ctrl'], ['composing']])('is null with %s', (name) => {
    expect(historyKey({ ...plain, [name]: true })).toBeNull()
  })
  it('is null for a selection', () => {
    expect(historyKey({ ...plain, collapsed: false })).toBeNull()
  })
  it('is null while the slash menu has rows', () => {
    expect(historyKey({ ...plain, menuWithRows: true })).toBeNull()
  })
  it('is null for Enter', () => {
    expect(historyKey({ ...plain, key: 'Enter' })).toBeNull()
  })
})

describe('stepHistory', () => {
  it('does nothing without entries', () => {
    expect(stepHistory(null, 'older', [], 'x')).toBeNull()
  })
  it('starts at the newest and parks the draft', () => {
    expect(stepHistory(null, 'older', ['b', 'a'], 'draft')).toEqual({ browse: { index: 0, parked: 'draft' }, text: 'b', caret: 'start' })
  })
  it('goes older and ignores the edit', () => {
    expect(stepHistory({ index: 0, parked: 'draft' }, 'older', ['b', 'a'], 'b edited')).toEqual({ browse: { index: 1, parked: 'draft' }, text: 'a', caret: 'start' })
  })
  it('stops at the oldest', () => {
    expect(stepHistory({ index: 1, parked: 'draft' }, 'older', ['b', 'a'], 'a')).toBeNull()
  })
  it('goes newer and ignores the edit', () => {
    expect(stepHistory({ index: 1, parked: 'draft' }, 'newer', ['b', 'a'], 'a edited')).toEqual({ browse: { index: 0, parked: 'draft' }, text: 'b', caret: 'end' })
  })
  it('past the newest brings back the parked draft', () => {
    expect(stepHistory({ index: 0, parked: 'draft' }, 'newer', ['b', 'a'], 'b')).toEqual({ browse: null, text: 'draft', caret: 'end' })
  })
  it('newer when not browsing does nothing', () => {
    expect(stepHistory(null, 'newer', ['b'], 'x')).toBeNull()
  })
})
