import { describe, expect, it } from 'vitest'
import type { FileEditInfo, FilePreview } from '../src/shared/contracts'
import { afterRead, afterSave, canSave, editReason, insertTab, isDirty, lineCount, startEdit, type EditState } from '../src/renderer/src/panel/files/editModel'

const NOT_TEXT = 'This file is not text, so it cannot be edited here.'
const OUTSIDE = 'Only files of the project can be edited here.'
const common = { path: '/p/a.txt', size: 5, outsideProject: false, openable: true, openRefusedReason: null }
const text = (body: string, edit?: FileEditInfo, over: { outsideProject?: boolean } = {}): FilePreview => ({ ...common, ...over, kind: 'text', text: body, truncated: false, language: null, ...(edit ? { edit } : {}) })
const editable = (version = '5:1', eol: 'lf' | 'crlf' = 'lf', bom = false): FileEditInfo => ({ editable: true, version, eol, bom })
const image = (over: { outsideProject?: boolean } = {}): FilePreview => ({ ...common, ...over, kind: 'image', dataUrl: 'data:image/png;base64,AA==' })
const state = (over: Partial<EditState> = {}): EditState => ({ token: 1, base: 'one\n', draft: 'one\n', version: '5:1', eol: 'lf', bom: false, conflict: false, saving: false, error: null, scrollTop: 0, ...over })

describe('startEdit (slice 153b)', () => {
  it('turns a CRLF + BOM text result into editor text without a BOM or CR and keeps the format', () => {
    const e = startEdit(text('﻿a\r\nb\r\n', editable('9:2', 'crlf', true)), 4, 30)
    expect(e).not.toBeNull()
    expect(e?.base).toBe('a\nb\n')
    expect(e?.draft).toBe(e?.base)
    expect(e?.base).not.toContain('\r')
    expect(e?.base.startsWith('﻿')).toBe(false)
    expect(e).toMatchObject({ token: 4, version: '9:2', eol: 'crlf', bom: true, conflict: false, saving: false, error: null, scrollTop: 30 })
  })
  it('gives null for an image, a text result that is not editable and a text result without edit', () => {
    expect(startEdit(image(), 1, 0)).toBeNull()
    expect(startEdit(text('x', { editable: false, reason: 'no' }), 1, 0)).toBeNull()
    expect(startEdit(text('x'), 1, 0)).toBeNull()
  })
})

describe('isDirty and canSave', () => {
  it('is clean right after startEdit and dirty once the draft changes', () => {
    const e = startEdit(text('one\n', editable()), 1, 0)!
    expect(isDirty(e)).toBe(false)
    expect(isDirty({ ...e, draft: 'ONE\n' })).toBe(true)
  })
  it('canSave is false when clean, saving or in conflict, true otherwise', () => {
    const dirty = state({ draft: 'x' })
    expect(canSave(dirty)).toBe(true)
    expect(canSave(state())).toBe(false)
    expect(canSave({ ...dirty, saving: true })).toBe(false)
    expect(canSave({ ...dirty, conflict: true })).toBe(false)
  })
})

describe('afterRead (rule 7)', () => {
  const e = state({ draft: 'my draft' })
  it('a text result with the same version leaves conflict false (the echo of our own save)', () => {
    expect(afterRead(e, text('other', editable('5:1'))).conflict).toBe(false)
  })
  it('a text result with another version sets conflict: true', () => {
    expect(afterRead(e, text('other', editable('7:2'))).conflict).toBe(true)
  })
  it('a text result that is no longer editable sets conflict: true', () => {
    expect(afterRead(e, text('other', { editable: false, reason: 'x' })).conflict).toBe(true)
  })
  it('a none result (missing) leaves the state unchanged', () => {
    expect(afterRead(e, { ...common, kind: 'none', reason: 'missing' })).toEqual(e)
  })
  it('never changes the draft or the base', () => {
    const next = afterRead(e, text('other', editable('7:2')))
    expect(next.draft).toBe('my draft')
    expect(next.base).toBe(e.base)
  })
})

describe('afterSave (rule 6)', () => {
  const saving = state({ draft: 'new', saving: true })
  it('ok closes and carries the new version and base', () => {
    const r = afterSave(saving, { ok: true, version: '9:9' })
    expect(r.closed).toBe(true)
    expect(r.edit).toMatchObject({ version: '9:9', base: 'new', saving: false, error: null })
  })
  it('changed keeps the editor open with conflict and no saving', () => {
    const r = afterSave(saving, { ok: false, reason: 'changed' })
    expect(r.closed).toBe(false)
    expect(r.edit).toMatchObject({ conflict: true, saving: false, draft: 'new' })
  })
  it('missing shows This file no longer exists.', () => {
    const r = afterSave(saving, { ok: false, reason: 'missing' })
    expect(r.closed).toBe(false)
    expect(r.edit.error).toBe('This file no longer exists.')
    expect(r.edit.saving).toBe(false)
  })
})

describe('editReason', () => {
  it('a host wins and is returned as is', () => {
    expect(editReason(text('x', editable()), 'Not available on Mac mini.')).toBe('Not available on Mac mini.')
  })
  it('a text result that is not editable returns its reason', () => {
    expect(editReason(text('x', { editable: false, reason: 'This file is larger than 1 MB, so it cannot be edited here.' }), null)).toBe('This file is larger than 1 MB, so it cannot be edited here.')
  })
  it('an image says not text; an outside image says the project reason', () => {
    expect(editReason(image(), null)).toBe(NOT_TEXT)
    expect(editReason(image({ outsideProject: true }), null)).toBe(OUTSIDE)
  })
  it('an editable text result returns null', () => {
    expect(editReason(text('x', editable()), null)).toBeNull()
  })
})

describe('lineCount and insertTab', () => {
  it('counts \\n separated lines, at least one', () => {
    expect(lineCount('')).toBe(1)
    expect(lineCount('a\nb')).toBe(2)
    expect(lineCount('a\n')).toBe(2)
  })
  it('inserts a tab over the selection', () => {
    expect(insertTab('abcd', 1, 3)).toEqual({ value: 'a\td', caret: 2 })
    expect(insertTab('', 0, 0)).toEqual({ value: '\t', caret: 1 })
  })
})
