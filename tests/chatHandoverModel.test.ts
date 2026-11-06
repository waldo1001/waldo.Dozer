import { describe, expect, it } from 'vitest'
import { handoverButtonState, sizeLine } from '../src/renderer/src/handover/model'
import { summary } from './overviewHelpers'

/** Slice 45c, B24: the handover wording of a chat; the default stays the session wording. */

describe('handoverButtonState(s, chat) (B24)', () => {
  it('a chat that is working or waiting: "Stop the chat first"', () => {
    expect(handoverButtonState(summary({ status: 'working', started: true }), true)).toEqual({ enabled: false, title: 'Stop the chat first' })
    expect(handoverButtonState(summary({ status: 'waiting', started: true }), true)).toEqual({ enabled: false, title: 'Stop the chat first' })
  })

  it('a chat that never ran: "Send a first message first"', () => {
    expect(handoverButtonState(summary({ status: 'idle', started: false }), true)).toEqual({ enabled: false, title: 'Send a first message first' })
  })

  it('a chat that ran is enabled with the chat title', () => {
    const enabled = { enabled: true, title: 'Copy this chat to another account and continue there' }
    expect(handoverButtonState(summary({ status: 'idle' }), true)).toEqual(enabled)
    expect(handoverButtonState(summary({ status: 'error', started: true }), true)).toEqual(enabled)
    expect(handoverButtonState(summary({ status: 'done' }), true)).toEqual(enabled)
  })

  it('without the flag the session strings stay', () => {
    expect(handoverButtonState(summary({ status: 'working', started: true })).title).toBe('Stop the session first')
    expect(handoverButtonState(summary({ status: 'idle', started: false })).title).toBe('Send a first message first')
    expect(handoverButtonState(summary({ status: 'idle' })).title).toBe('Copy this conversation to another account and continue there')
    expect(handoverButtonState(summary({ status: 'working', started: true }), false).title).toBe('Stop the session first')
  })
})

describe('sizeLine(bytes, chat) (B24)', () => {
  it('a chat says chat, with the size when known', () => {
    expect(sizeLine(100, true)).toBe('The chat (100 B on disk) is copied to the account you pick and continues there as a new chat. This chat stays as it is and is marked Done.')
    expect(sizeLine(null, true)).toBe('The chat is copied to the account you pick and continues there as a new chat. This chat stays as it is and is marked Done.')
  })

  it('the default keeps the session wording', () => {
    expect(sizeLine(100)).toBe('The conversation (100 B on disk) is copied to the account you pick and continues there as a new session. This session stays as it is and is marked Done.')
    expect(sizeLine(null)).toBe('The conversation is copied to the account you pick and continues there as a new session. This session stays as it is and is marked Done.')
    expect(sizeLine(100, false)).toBe(sizeLine(100))
  })
})
