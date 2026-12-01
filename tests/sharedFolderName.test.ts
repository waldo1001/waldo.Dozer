import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { folderName, isWindowsPath } from '../src/shared/folderName'

describe('isWindowsPath (slice 129, P5)', () => {
  it('is true for drive paths in either case and either separator, and for UNC paths', () => {
    for (const p of ['C:\\x', 'c:/x', 'C:\\', '\\\\srv\\share']) expect(isWindowsPath(p)).toBe(true)
  })

  it('is false for POSIX paths, a backslash name, a bare drive and the empty string', () => {
    for (const p of ['/Users/w', 'a\\b', 'C:', '']) expect(isWindowsPath(p)).toBe(false)
  })
})

describe('folderName (slice 129)', () => {
  it("folderName('C:\\\\_Work\\\\iFacto\\\\AL\\\\CodeReviewBrain') is the last folder", () => {
    expect(folderName('C:\\_Work\\iFacto\\AL\\CodeReviewBrain')).toBe('CodeReviewBrain')
  })

  it('ignores trailing separators of either kind', () => {
    expect(folderName('c:/work/x/')).toBe('x')
    expect(folderName('C:\\work\\x\\')).toBe('x')
  })

  it('a drive root comes back as stored (P6)', () => {
    expect(folderName('C:\\')).toBe('C:\\')
    expect(folderName('c:\\')).toBe('c:\\')
  })

  it('handles UNC paths', () => {
    expect(folderName('\\\\srv\\share\\proj')).toBe('proj')
    expect(folderName('\\\\srv\\share')).toBe('share')
  })

  it('leaves POSIX paths as they were: a backslash is part of the name', () => {
    expect(folderName('/a/b')).toBe('b')
    expect(folderName('/')).toBe('/')
    expect(folderName('')).toBe('')
    expect(folderName('/Users/w/a\\b')).toBe('a\\b')
  })

  it('the Files tab header uses the shared helper, not a /-only split', () => {
    const source = readFileSync(join(__dirname, '..', 'src/renderer/src/panel/files/FilesTab.tsx'), 'utf8')
    expect(source).toContain('folderName(projectPath)')
    expect(source).not.toContain("split('/').filter(Boolean).pop()")
  })
})
