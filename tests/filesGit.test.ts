import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readBranch } from '../src/main/files/git'

// keys are posix-style; readBranch asks with `resolve`d paths (a drive and backslashes on Windows), so the keys are resolved the same way
const fsOf = (files: Record<string, string>) => {
  const resolved = new Map(Object.entries(files).map(([key, text]) => [resolve(key), text]))
  return { readFile: (path: string): string | undefined => resolved.get(path) }
}

describe('readBranch', () => {
  it('ref: refs/heads/x gives x', () => {
    expect(readBranch('/p', fsOf({ '/p/.git/HEAD': 'ref: refs/heads/feat/x\n' }))).toBe('feat/x')
  })
  it('a 40-hex HEAD gives the first 7 chars and (detached)', () => {
    expect(readBranch('/p', fsOf({ '/p/.git/HEAD': 'a'.repeat(40) + '\n' }))).toBe('aaaaaaa (detached)')
  })
  it('a 64-hex HEAD (sha256 repo) is detached too', () => {
    expect(readBranch('/p', fsOf({ '/p/.git/HEAD': 'b'.repeat(64) }))).toBe('bbbbbbb (detached)')
  })
  it('a gitdir file is followed, relative to the project', () => {
    expect(readBranch('/p', fsOf({ '/p/.git': 'gitdir: ../w\n', '/w/HEAD': 'ref: refs/heads/wt\n' }))).toBe('wt')
  })
  it('an absolute gitdir is followed as is', () => {
    expect(readBranch('/p', fsOf({ '/p/.git': 'gitdir: /abs/g\n', '/abs/g/HEAD': 'ref: refs/heads/abs\n' }))).toBe('abs')
  })
  it('no .git gives null', () => {
    expect(readBranch('/p', fsOf({}))).toBeNull()
  })
  it('an unreadable or odd HEAD gives null', () => {
    expect(readBranch('/p', fsOf({ '/p/.git': 'gitdir: ../w' }))).toBeNull()
    expect(readBranch('/p', fsOf({ '/p/.git/HEAD': 'garbage\n' }))).toBeNull()
    expect(readBranch('/p', fsOf({ '/p/.git/HEAD': 'ref: refs/tags/v1\n' }))).toBeNull()
    expect(readBranch('/p', fsOf({ '/p/.git/HEAD': '' }))).toBeNull()
  })
})
