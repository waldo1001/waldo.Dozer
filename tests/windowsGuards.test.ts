/**
 * Slice 113 review round 1: the Windows branches of the path guards, run on every platform by injecting `platform` or the path flavour,
 * so a Mac run proves them (the Windows PC only proves them indirectly). Pure inputs, no file system.
 */
import * as nodeFs from 'node:fs'
import { win32, posix } from 'node:path'
import { describe, expect, it } from 'vitest'
import { classifyPath, isInside, isRefused, type BoundaryContext } from '../src/main/files/boundary'
import { openRegular } from '../src/main/files/regular'
import { isFilesystemRoot } from '../src/main/platform/homeGuard'
import { TRASH_REFUSED, trashRefusal } from '../src/main/spaces/deleteGuard'

const ctx = (extra: Partial<BoundaryContext> = {}): BoundaryContext => ({ projectReal: 'C:\\Work\\Proj', grants: new Set(), refusedRoots: ['C:\\Users\\me\\.claunes'], platform: 'win32', ...extra })

describe('isInside on win32', () => {
  it('compares by whole segments, ignores case and takes either separator', () => {
    expect(isInside('c:\\work\\proj\\src\\a.ts', 'C:\\Work\\Proj', 'win32')).toBe(true)
    expect(isInside('C:/Work/Proj', 'C:\\Work\\Proj', 'win32')).toBe(true)
    expect(isInside('C:\\Work\\Project', 'C:\\Work\\Proj', 'win32')).toBe(false)
    expect(isInside('D:\\Work\\Proj', 'C:\\Work\\Proj', 'win32')).toBe(false)
  })
  it('a drive root contains its whole drive and nothing of another drive', () => {
    expect(isInside('C:\\a\\b', 'C:\\', 'win32')).toBe(true)
    expect(isInside('D:\\a', 'C:\\', 'win32')).toBe(false)
  })
  it('on darwin a backslash is a file name character, not a separator', () => {
    expect(isInside('/p/a\\b', '/p/a', 'darwin')).toBe(false)
    expect(isInside('/p/a/b', '/p/a', 'darwin')).toBe(true)
  })
})

describe('isRefused and classifyPath on win32', () => {
  it('refuses a refused root, what lies in it (any case) and a credentials file anywhere', () => {
    expect(isRefused('c:\\users\\ME\\.CLAUNES\\accounts\\x', ctx())).toBe(true)
    expect(isRefused('C:\\Work\\Proj\\acct\\.credentials.json', ctx())).toBe(true)
    expect(isRefused('C:\\Work\\Proj\\src\\a.ts', ctx())).toBe(false)
  })
  it('checks the identity of every ancestor down to the drive root and fails closed on an error', () => {
    const seen: string[] = []
    const withIds = ctx({ refusedIds: new Set(['1:1']), idOf: (p) => (seen.push(p), p === 'C:\\Work' ? '1:1' : null) })
    expect(isRefused('C:\\Work\\Proj\\a.ts', withIds)).toBe(true)
    expect(seen).toEqual(['C:\\Work\\Proj\\a.ts', 'C:\\Work\\Proj', 'C:\\Work'])
    const throwing = ctx({ refusedIds: new Set(['1:1']), idOf: () => { throw new Error('EPERM') } })
    expect(isRefused('C:\\Work\\Proj\\a.ts', throwing)).toBe(true)
    const none = ctx({ refusedIds: new Set(['1:1']), idOf: (p) => (seen.push(p), null) })
    seen.length = 0
    expect(isRefused('C:\\a', none)).toBe(false)
    expect(seen).toEqual(['C:\\a', 'C:\\'])
  })
  it('classifies project, granted and outside by the Windows rules', () => {
    expect(classifyPath('c:\\work\\proj\\x', ctx())).toBe('project')
    expect(classifyPath('C:\\Other\\f.txt', ctx({ grants: new Set(['C:\\Other\\f.txt']) }))).toBe('granted')
    expect(classifyPath('C:\\Other\\f.txt', ctx())).toBe('outside')
  })
})

describe('isFilesystemRoot', () => {
  it('knows a Windows drive root and a UNC share root, not a folder', () => {
    expect(['c:\\', 'd:\\', '\\\\srv\\share\\'].map((p) => isFilesystemRoot(p, win32))).toEqual([true, true, true])
    expect(['c:\\users', 'c:\\users\\'].map((p) => isFilesystemRoot(p, win32))).toEqual([false, false])
  })
  it('knows the POSIX root only', () => {
    expect([isFilesystemRoot('/', posix), isFilesystemRoot('/users', posix)]).toEqual([true, false])
  })
})

describe('trashRefusal on a root', () => {
  it('refuses the file system root of this platform', () => {
    const root = process.platform === 'win32' ? 'C:\\' : '/'
    expect(trashRefusal(root, { home: '/nowhere/h', protectedDirs: [], appPaths: [], realpath: (p) => p })).toBe(TRASH_REFUSED)
  })
})

describe('openRegular where the platform has no O_NOFOLLOW (Windows)', () => {
  const fakeFs = (isLink: boolean, calls: string[]): typeof nodeFs =>
    ({
      constants: { O_RDONLY: 0 },
      lstatSync: () => ({ isSymbolicLink: () => isLink }),
      openSync: () => {
        calls.push('open')
        return 3
      },
      fstatSync: () => ({ isFile: () => true }),
      closeSync: () => calls.push('close')
    }) as unknown as typeof nodeFs
  it('refuses a link up front, without opening it', () => {
    const calls: string[] = []
    expect(openRegular(fakeFs(true, calls), 'C:\\p\\link')).toBeNull()
    expect(calls).toEqual([])
  })
  it('opens a non-link as before', () => {
    const calls: string[] = []
    expect(openRegular(fakeFs(false, calls), 'C:\\p\\f')).not.toBeNull()
    expect(calls).toContain('open')
  })
})
