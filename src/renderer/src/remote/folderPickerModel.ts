import type { RemoteFolderList } from '../../../shared/contracts'

/** Slice 122e, B5.1: the rows of the folder picker as data, so the view is a plain map and the rules are testable without a DOM. */
export interface PickerRow {
  key: string
  label: string
  path: string
  repo: boolean
}

export const MORE_NOTE = 'Showing the first 500 folders.'

/** A `..` row when there is a parent, one row per folder (a repo marked), and the note when the list was cut. */
export function pickerRows(list: RemoteFolderList): { rows: PickerRow[]; note: string | null } {
  const rows: PickerRow[] = []
  if (list.parent !== null) rows.push({ key: 'parent', label: '..', path: list.parent, repo: false })
  for (const folder of list.folders) rows.push({ key: folder.path, label: folder.name, path: folder.path, repo: folder.isRepo })
  return { rows, note: list.more ? MORE_NOTE : null }
}

/** The picker starts at the typed path when that starts with `/`, else at the host's home (`null`). */
export function pickerStart(typed: string): string | null {
  const path = typed.trim()
  return path.startsWith('/') ? path : null
}
