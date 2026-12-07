import { describe, expect, it } from 'vitest'
import { detectFormat, toEditorText, toFileText } from '../src/shared/editText'

const BOM = '\uFEFF'

describe('detectFormat (slice 153a)', () => {
  it('an LF file', () => {
    expect(detectFormat('a\nb\n')).toEqual({ eol: 'lf', bom: false, loneCr: false })
  })
  it('a CRLF file', () => {
    expect(detectFormat('a\r\nb\r\n')).toEqual({ eol: 'crlf', bom: false, loneCr: false })
  })
  it('a BOM', () => {
    expect(detectFormat(`${BOM}a`).bom).toBe(true)
  })
  it('a mixed file takes the dominant ending: 1 CRLF against 2 LF is lf, 2 CRLF against 1 LF is crlf', () => {
    expect(detectFormat('a\r\nb\nc\n').eol).toBe('lf')
    expect(detectFormat('a\r\nb\r\nc\n').eol).toBe('crlf')
  })
  it('a lone CR', () => {
    expect(detectFormat('a\rb').loneCr).toBe(true)
    expect(detectFormat('a\r\nb').loneCr).toBe(false)
  })
  it('empty text is lf', () => {
    expect(detectFormat('')).toEqual({ eol: 'lf', bom: false, loneCr: false })
  })
})

describe('toEditorText and toFileText (slice 153a)', () => {
  it('toEditorText strips the BOM and reads CRLF as LF', () => {
    expect(toEditorText(`${BOM}a\r\nb`, { eol: 'crlf', bom: true })).toBe('a\nb')
  })
  it('toFileText puts CRLF and the BOM back', () => {
    expect(toFileText('a\nb\n', { eol: 'crlf', bom: true })).toBe(`${BOM}a\r\nb\r\n`)
  })
  it('toFileText normalises a stray CR', () => {
    expect(toFileText('a\r\nb', { eol: 'lf', bom: false })).toBe('a\nb')
    expect(toFileText('a\rb', { eol: 'lf', bom: false })).toBe('a\nb')
  })
  it('round trips a CRLF+BOM file and an LF file', () => {
    const crlf = `${BOM}one\r\ntwo\r\n`
    const f1 = detectFormat(crlf)
    expect(toFileText(toEditorText(crlf, f1), f1)).toBe(crlf)
    const lf = 'one\ntwo\n'
    const f2 = detectFormat(lf)
    expect(toFileText(toEditorText(lf, f2), f2)).toBe(lf)
  })
})
