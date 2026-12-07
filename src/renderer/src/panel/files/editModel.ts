import type { FilePreview, FileWriteResult } from '../../../../shared/contracts'
import { toEditorText } from '../../../../shared/editText'

/** Slice 153b: the pure state of editing a text file in the Files tab (decisions 1741-1755). No React, so it is tested without a DOM. */
export interface EditState {
  /** The preview token it belongs to. */
  token: number
  /** Editor text as loaded or last saved. */
  base: string
  draft: string
  version: string
  eol: 'lf' | 'crlf'
  bom: boolean
  conflict: boolean
  saving: boolean
  error: string | null
  /** Where the editor starts scrolled (the preview's scroll position when the pencil was pressed). */
  scrollTop: number
}

const NOT_TEXT = 'This file is not text, so it cannot be edited here.'
const OUTSIDE = 'Only files of the project can be edited here.'
const MISSING = 'This file no longer exists.'

/** The edit state of a text result whose `edit.editable` is true; `null` for anything else. */
export function startEdit(data: FilePreview, token: number, scrollTop: number): EditState | null {
  if (data.kind !== 'text' || !data.edit?.editable) return null
  const { version, eol, bom } = data.edit
  const base = toEditorText(data.text, { eol, bom })
  return {
    token,
    base,
    draft: base,
    version,
    eol,
    bom,
    conflict: false,
    saving: false,
    error: null,
    scrollTop
  }
}

export const isDirty = (e: EditState): boolean => e.draft !== e.base

export function canSave(e: EditState): boolean {
  return isDirty(e) && !e.saving && !e.conflict
}

/** Rule 7: a re-read while editing. The draft is never touched; a version that differs, or a file that is no longer editable, is a conflict. */
export function afterRead(e: EditState, data: FilePreview): EditState {
  if (data.kind !== 'text' || !data.edit) return e
  if (data.edit.editable && data.edit.version === e.version) return e
  return e.conflict ? e : { ...e, conflict: true }
}

/** Rule 6: what a Save answered. `closed` is true when the file was written and the editor should leave. */
export function afterSave(e: EditState, result: FileWriteResult): { edit: EditState; closed: boolean } {
  if (result.ok)
    return {
      edit: {
        ...e,
        base: e.draft,
        version: result.version,
        conflict: false,
        saving: false,
        error: null
      },
      closed: true
    }
  if (result.reason === 'changed') return { edit: { ...e, conflict: true, saving: false }, closed: false }
  return { edit: { ...e, error: MISSING, saving: false }, closed: false }
}

/** The title of the disabled pencil; `null` when the file can be edited. A host's text wins. */
export function editReason(data: FilePreview | null, offText: string | null): string | null {
  if (offText !== null) return offText
  if (data === null) return NOT_TEXT
  if (data.outsideProject && !(data.kind === 'text' && data.edit && !data.edit.editable)) return OUTSIDE
  if (data.kind !== 'text' || !data.edit) return NOT_TEXT
  return data.edit.editable ? null : data.edit.reason
}

/** Number of `\n`-separated lines, at least 1. */
export function lineCount(text: string): number {
  let n = 1
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) n++
  return n
}

/** A tab character in place of the selection, with the caret after it. */
export function insertTab(value: string, start: number, end: number): { value: string; caret: number } {
  return {
    value: `${value.slice(0, start)}\t${value.slice(end)}`,
    caret: start + 1
  }
}
