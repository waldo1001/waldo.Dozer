import { describe, expect, it } from 'vitest'
import { MAX_ATTACHMENT_BYTES, describeAttachment, validateAttachment } from '../src/renderer/src/chat/attachments'

describe('validateAttachment (decision 47: 5 MB each)', () => {
  it('accepts a file up to 5 MB', () => {
    expect(validateAttachment({ name: 'a.png', size: MAX_ATTACHMENT_BYTES })).toEqual({ ok: true })
  })

  it('rejects a bigger file and names it', () => {
    const result = validateAttachment({ name: 'big.pdf', size: MAX_ATTACHMENT_BYTES + 1 })
    expect(result.ok).toBe(false)
    expect(!result.ok && result.reason).toContain('big.pdf')
    expect(!result.ok && result.reason).toContain('5 MB')
  })

  it('rejects an empty file', () => {
    expect(validateAttachment({ name: 'e.txt', size: 0 }).ok).toBe(false)
  })
})

describe('describeAttachment', () => {
  it('reads the media type and size from a data URL', () => {
    const url = 'data:image/png;base64,' + Buffer.from('x'.repeat(3000)).toString('base64')
    expect(describeAttachment(url)).toEqual({ mediaType: 'image/png', label: 'PNG image', bytes: 3000 })
  })

  it('handles other types and a missing media type', () => {
    expect(describeAttachment('data:application/pdf;base64,AAAA').label).toBe('PDF document')
    expect(describeAttachment('data:text/plain;base64,aGk=').label).toBe('Text file')
    expect(describeAttachment('data:;base64,AAAA').label).toBe('File')
    expect(describeAttachment('not a data url').label).toBe('File')
  })
})
