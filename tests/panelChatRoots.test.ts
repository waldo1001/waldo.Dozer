import { describe, expect, it } from 'vitest'
import { chain, homeLabel, isInsidePath, placeChatFolder, routeOpen } from '../src/renderer/src/panel/files/chatRoots'
import type { FilePreview } from '../src/shared/contracts'

const none = (reason: 'binary' | 'too_large' | 'missing' | 'folder', outsideProject = false): FilePreview => ({
  path: '/a/m',
  size: null,
  outsideProject,
  openable: false,
  openRefusedReason: null,
  kind: 'none',
  reason
})

describe('placeChatFolder (91b, P5)', () => {
  it('the first folder becomes a root', () => {
    expect(placeChatFolder([], '/a/m')).toEqual({ roots: ['/a/m'], root: '/a/m', expandTo: '/a/m' })
  })
  it('a folder that is a root reuses it', () => {
    expect(placeChatFolder(['/a/m'], '/a/m')).toEqual({ roots: ['/a/m'], root: '/a/m', expandTo: '/a/m' })
  })
  it('a folder under a root reuses that root and opens down to it', () => {
    expect(placeChatFolder(['/a/m'], '/a/m/s/t')).toEqual({ roots: ['/a/m'], root: '/a/m', expandTo: '/a/m/s/t' })
  })
  it('a new root goes on top', () => {
    expect(placeChatFolder(['/b'], '/a/m')).toEqual({ roots: ['/a/m', '/b'], root: '/a/m', expandTo: '/a/m' })
  })
  it('a new root above existing roots absorbs them and opens down to the newest of them', () => {
    expect(placeChatFolder(['/a/m/y', '/b', '/a/m/x'], '/a/m')).toEqual({ roots: ['/a/m', '/b'], root: '/a/m', expandTo: '/a/m/y' })
  })
})

describe('chatRoots helpers (91b)', () => {
  it('isInsidePath is a whole-segment test', () => {
    expect(isInsidePath('/a/mx', '/a/m')).toBe(false)
    expect(isInsidePath('/a/m/x', '/a/m')).toBe(true)
    expect(isInsidePath('/a/m', '/a/m')).toBe(true)
  })
  it('chain lists from first to last, or nothing', () => {
    expect(chain('/a', '/a/b/c')).toEqual(['/a', '/a/b', '/a/b/c'])
    expect(chain('/a', '/z')).toEqual([])
  })
  it('homeLabel shortens only the home folder and what is below it', () => {
    expect(homeLabel('/Users/w/x', '/Users/w')).toBe('~/x')
    expect(homeLabel('/Users/w', '/Users/w')).toBe('~')
    expect(homeLabel('/Users/wx', '/Users/w')).toBe('/Users/wx')
    expect(homeLabel('/x', null)).toBe('/x')
  })
})

describe('routeOpen (91b, B4.1)', () => {
  it('a folder answer is a folder', () => {
    expect(routeOpen(none('folder', true), '/a/m')).toEqual({ kind: 'folder', path: '/a/m', outside: true, missing: false })
    expect(routeOpen(none('folder', false), '/a/m')).toMatchObject({ kind: 'folder', outside: false, missing: false })
  })
  it('a missing path that ends in a slash is a missing folder', () => {
    expect(routeOpen(none('missing'), '/a/m/')).toMatchObject({ kind: 'folder', missing: true })
  })
  it('a missing path without the slash stays a missing file', () => {
    expect(routeOpen(none('missing'), '/a/m')).toEqual({ kind: 'preview' })
  })
  it('an error and a text preview keep the preview route', () => {
    expect(routeOpen(new Error('not part of this session'), '/a/m/')).toEqual({ kind: 'preview' })
    const text: FilePreview = { path: '/a/m', size: 1, outsideProject: false, openable: true, openRefusedReason: null, kind: 'text', text: 'x', truncated: false, language: null }
    expect(routeOpen(text, '/a/m')).toEqual({ kind: 'preview' })
  })
})
