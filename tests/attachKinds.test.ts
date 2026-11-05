import { describe, expect, it } from 'vitest'
import { LIMITS, deliveryNotes, detectKind, imageMediaType, isPdfBytes, kindFromName, looksLikeText, planDelivery } from '../src/shared/attachmentKinds'

const bytes = (...values: number[]): Uint8Array => Uint8Array.from(values)
const ascii = (text: string): Uint8Array => new TextEncoder().encode(text)
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0)
const PDF = ascii('%PDF-1.7\n')
const ZIP = bytes(0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 0, 0)

describe('kindFromName (decision 79: by extension)', () => {
  it('knows images the API accepts, pdf, and text and code', () => {
    expect(kindFromName('photo.PNG')).toBe('image')
    expect(kindFromName('a.jpeg')).toBe('image')
    expect(kindFromName('a.webp')).toBe('image')
    expect(kindFromName('a.gif')).toBe('image')
    expect(kindFromName('Report.pdf')).toBe('pdf')
    expect(kindFromName('notes.md')).toBe('text')
    expect(kindFromName('Codeunit.al')).toBe('text')
    expect(kindFromName('App.tsx')).toBe('text')
    expect(kindFromName('logo.svg')).toBe('text')
    expect(kindFromName('Makefile')).toBe('text')
  })
  it('sends images the API does not take, archives and office files as other', () => {
    for (const name of ['a.heic', 'a.bmp', 'a.tiff', 'a.zip', 'a.docx', 'a.xlsx', 'a.mp4', 'a.dmg']) expect(kindFromName(name)).toBe('other')
  })
  it('returns null for an unknown extension, so the bytes decide', () => {
    expect(kindFromName('data.weird')).toBeNull()
    expect(kindFromName('noextension')).toBeNull()
  })
})

describe('looksLikeText (sniff of the first bytes)', () => {
  it('accepts plain text, UTF-8 and an empty buffer', () => {
    expect(looksLikeText(ascii('hello\nworld\n'))).toBe(true)
    expect(looksLikeText(ascii('héllo wörld ✓'))).toBe(true)
    expect(looksLikeText(new Uint8Array())).toBe(true)
  })
  it('accepts a sample that cuts a multi-byte character in half', () => {
    const full = ascii('abc ✓')
    expect(looksLikeText(full.slice(0, full.length - 1))).toBe(true)
  })
  it('rejects NUL bytes, invalid UTF-8 and mostly control characters', () => {
    expect(looksLikeText(ZIP)).toBe(false)
    expect(looksLikeText(bytes(0x68, 0x69, 0x00, 0x21))).toBe(false)
    expect(looksLikeText(bytes(0xff, 0xfe, 0xfd, 0xfc))).toBe(false)
    expect(looksLikeText(bytes(1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3, 4))).toBe(false)
  })
})

describe('magic bytes', () => {
  it('names the image media type from the bytes, not the extension', () => {
    expect(imageMediaType(PNG)).toBe('image/png')
    expect(imageMediaType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0))).toBe('image/jpeg')
    expect(imageMediaType(ascii('GIF89a....'))).toBe('image/gif')
    expect(imageMediaType(ascii('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp')
    expect(imageMediaType(ascii('not an image'))).toBeNull()
  })
  it('recognizes a pdf header', () => {
    expect(isPdfBytes(PDF)).toBe(true)
    expect(isPdfBytes(ascii('<html>'))).toBe(false)
  })
})

describe('detectKind', () => {
  it('trusts the extension when the bytes agree', () => {
    expect(detectKind('a.png', PNG)).toBe('image')
    expect(detectKind('a.pdf', PDF)).toBe('pdf')
    expect(detectKind('a.ts', ascii('const a = 1'))).toBe('text')
  })
  it('falls back to other when the bytes contradict the extension', () => {
    expect(detectKind('fake.png', ascii('just text'))).toBe('other')
    expect(detectKind('fake.pdf', ascii('just text'))).toBe('other')
    expect(detectKind('binary.txt', ZIP)).toBe('other')
  })
  it('sniffs an unknown extension: text becomes text, binary stays other', () => {
    expect(detectKind('LICENSE', ascii('MIT License'))).toBe('text')
    expect(detectKind('data.weird', ascii('a,b\n1,2\n'))).toBe('text')
    expect(detectKind('data.weird', ZIP)).toBe('other')
  })
  it('without bytes it goes by the name alone, unknown names are other', () => {
    expect(detectKind('a.png', null)).toBe('image')
    expect(detectKind('data.weird', null)).toBe('other')
  })
})

describe('planDelivery (decision 79 limits)', () => {
  it('has the limits of the decision', () => {
    expect(LIMITS.imageBytes).toBe(5 * 1024 * 1024)
    expect(LIMITS.pdfBytes).toBe(30 * 1024 * 1024)
    expect(LIMITS.textBytes).toBe(200 * 1024)
  })
  it('sends files inline up to their limit and as a path above it', () => {
    expect(planDelivery([{ kind: 'image', size: LIMITS.imageBytes }])).toEqual(['inline'])
    expect(planDelivery([{ kind: 'image', size: LIMITS.imageBytes + 1 }])).toEqual(['path'])
    expect(planDelivery([{ kind: 'text', size: LIMITS.textBytes }])).toEqual(['inline'])
    expect(planDelivery([{ kind: 'text', size: LIMITS.textBytes + 1 }])).toEqual(['path'])
    expect(planDelivery([{ kind: 'pdf', size: 10 * 1024 * 1024 }])).toEqual(['inline'])
    expect(planDelivery([{ kind: 'pdf', size: LIMITS.pdfBytes + 1 }])).toEqual(['path'])
  })
  it('sends other kinds and empty files as a path', () => {
    expect(planDelivery([{ kind: 'other', size: 10 }])).toEqual(['path'])
    expect(planDelivery([{ kind: 'text', size: 0 }])).toEqual(['path'])
  })
  it('keeps the inline total under the request budget, in order', () => {
    const mb = 1024 * 1024
    const plan = planDelivery([
      { kind: 'pdf', size: 12 * mb },
      { kind: 'pdf', size: 12 * mb },
      { kind: 'text', size: 1000 }
    ])
    expect(plan).toEqual(['inline', 'path', 'inline'])
  })
})

describe('deliveryNotes (calm inline notes)', () => {
  it('says nothing when everything goes inline', () => {
    expect(deliveryNotes([{ name: 'a.png', kind: 'image', size: 10 }])).toEqual([])
  })
  it('names a large file and says Claude can read the path', () => {
    const notes = deliveryNotes([{ name: 'big.pdf', kind: 'pdf', size: LIMITS.pdfBytes + 1 }])
    expect(notes).toEqual(['Large file: big.pdf is sent as a path Claude can read.'])
  })
  it('explains other kinds separately and counts several files', () => {
    const notes = deliveryNotes([
      { name: 'a.zip', kind: 'other', size: 10 },
      { name: 'b.zip', kind: 'other', size: 10 },
      { name: 'c.txt', kind: 'text', size: LIMITS.textBytes + 1 }
    ])
    expect(notes).toEqual(['Large file: c.txt is sent as a path Claude can read.', '2 files are sent as paths Claude can read.'])
  })
})
