import { describe, expect, it } from 'vitest'
import { pickerRows, pickerStart } from '../src/renderer/src/remote/folderPickerModel'

describe('folder picker model (122e, B5.1)', () => {
  it('a parent row, one row per folder with repo marked, and the note when there are more', () => {
    const out = pickerRows({ path: '/a', parent: '/', folders: [{ path: '/a/b', name: 'b', isRepo: true }, { path: '/a/c', name: 'c', isRepo: false }], more: true })
    expect(out.rows).toEqual([
      { key: 'parent', label: '..', path: '/', repo: false },
      { key: '/a/b', label: 'b', path: '/a/b', repo: true },
      { key: '/a/c', label: 'c', path: '/a/c', repo: false }
    ])
    expect(out.note).toBe('Showing the first 500 folders.')
  })

  it('no parent means no .. row and no more means no note', () => {
    const out = pickerRows({ path: '/', parent: null, folders: [], more: false })
    expect(out.rows).toEqual([])
    expect(out.note).toBeNull()
  })

  it('starts at a typed absolute path, else at the home', () => {
    expect(pickerStart('/x/y')).toBe('/x/y')
    expect(pickerStart('  /x/y ')).toBe('/x/y')
    expect(pickerStart('rel')).toBeNull()
    expect(pickerStart('')).toBeNull()
  })
})
