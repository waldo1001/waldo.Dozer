import { describe, expect, it } from 'vitest'
import { MAX_ATTACHMENT_DATA_URL_LENGTH, parseAnswer, parseAttachments, parseNewSessionRequest } from '../src/main/sessions/validate'

describe('IPC argument validation', () => {
  it('accepts a minimal request and drops unknown fields', () => {
    expect(parseNewSessionRequest({ profileId: 'p', projectPath: '/tmp/x', firstMessage: 'hi', evil: true })).toEqual({ profileId: 'p', projectPath: '/tmp/x', firstMessage: 'hi' })
  })

  it('accepts the account of a resume (slice 14b) and rejects a malformed one', () => {
    expect(parseNewSessionRequest({ profileId: 'p', projectPath: '/tmp/x', firstMessage: 'hi', resumeSessionId: 's1', accountId: 'a1' })).toMatchObject({ resumeSessionId: 's1', accountId: 'a1' })
    expect(() => parseNewSessionRequest({ profileId: 'p', projectPath: '/tmp/x', firstMessage: 'hi', accountId: 7 })).toThrow(/account id/)
  })

  it('rejects relative paths, missing fields, unknown modes and non-objects', () => {
    expect(() => parseNewSessionRequest({ profileId: 'p', projectPath: 'relative', firstMessage: 'hi' })).toThrow(/absolute/)
    expect(() => parseNewSessionRequest({ projectPath: '/tmp', firstMessage: 'hi' })).toThrow()
    expect(() => parseNewSessionRequest({ profileId: 'p', projectPath: '/tmp', firstMessage: 'hi', permissionMode: 'yolo' })).toThrow()
    expect(() => parseNewSessionRequest('nope')).toThrow()
  })

  it('attachments must be data URLs of at most 5 MB', () => {
    expect(parseAttachments(undefined)).toEqual([])
    expect(parseAttachments(['data:image/png;base64,AAAA'])).toEqual(['data:image/png;base64,AAAA'])
    expect(() => parseAttachments(['/etc/passwd'])).toThrow(/data URLs/)
    expect(() => parseAttachments(['data:image/png;base64,' + 'A'.repeat(MAX_ATTACHMENT_DATA_URL_LENGTH)])).toThrow(/5 MB/)
  })

  it('answers are checked by kind', () => {
    expect(parseAnswer({ kind: 'allow_session' })).toEqual({ kind: 'allow_session' })
    expect(parseAnswer({ kind: 'deny', note: 'n' })).toEqual({ kind: 'deny', note: 'n' })
    expect(parseAnswer({ kind: 'answer', updatedInput: { a: 1 } })).toEqual({ kind: 'answer', updatedInput: { a: 1 } })
    expect(() => parseAnswer({ kind: 'answer' })).toThrow()
    expect(() => parseAnswer({ kind: 'allow_forever' })).toThrow()
    expect(() => parseAnswer({ kind: 'deny', note: 5 })).toThrow()
  })
})
