import { describe, expect, it } from 'vitest'
import { narrowNoticeText, noticeText } from '../src/renderer/src/terminal/notice'

describe('noticeText (T30)', () => {
  it('ok has no notice', () => {
    expect(noticeText({ ok: true })).toBeNull()
  })
  it('busy names the process', () => {
    expect(noticeText({ ok: false, reason: 'busy', process: 'sleep' })).toBe(
      'Not run: the terminal is busy (sleep). Wait for it to finish or press Ctrl+C in the terminal.'
    )
  })
  it('starting', () => {
    expect(noticeText({ ok: false, reason: 'starting' })).toBe('Not run: the terminal is still starting. Try again in a moment.')
  })
  it('an Error maps to its message, without the IPC wrapper', () => {
    expect(noticeText(new Error('Unknown session'))).toBe('Unknown session')
    expect(noticeText(new Error("Error invoking remote method 'terminal:run': Error: This session has no account."))).toBe('This session has no account.')
  })
})

describe('narrowNoticeText', () => {
  it('ok says it was sent; other results use the notice text', () => {
    expect(narrowNoticeText({ ok: true })).toBe('Sent to the terminal. Widen the window to see the panel.')
    expect(narrowNoticeText({ ok: false, reason: 'starting' })).toBe('Not run: the terminal is still starting. Try again in a moment.')
    expect(narrowNoticeText(new Error('boom'))).toBe('boom')
  })
})
