import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { lstatSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { trashRefusal } from '../src/main/spaces/deleteGuard'

const REFUSED = 'This folder cannot be moved to the Trash.'

let dir: string
let home: string
let deps: Parameters<typeof trashRefusal>[1]
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-guard-')))
  home = join(dir, 'users', 'me')
  mkdirSync(home, { recursive: true })
  deps = {
    home,
    protectedDirs: [join(home, '.claunes-test-home'), join(home, '.claude'), join(home, '.codex'), join(home, '.copilot'), join(home, '.clauth')],
    appPaths: [join(dir, 'Apps', 'Claunes.app'), join(dir, 'Apps', 'Claunes.app', 'Contents', 'MacOS', 'Claunes')]
  }
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('trashRefusal', () => {
  it('refuses /, the home folder and an ancestor of it', () => {
    expect(trashRefusal('/', deps)).toBe(REFUSED)
    expect(trashRefusal(home, deps)).toBe(REFUSED)
    expect(trashRefusal(join(dir, 'users'), deps)).toBe(REFUSED)
    expect(trashRefusal(dir, deps)).toBe(REFUSED)
  })

  it('refuses the Claunes home, a folder inside it and a folder containing it', () => {
    const claunes = deps.protectedDirs[0]!
    mkdirSync(join(claunes, 'archive'), { recursive: true })
    expect(trashRefusal(claunes, deps)).toBe(REFUSED)
    expect(trashRefusal(join(claunes, 'archive'), deps)).toBe(REFUSED)
    expect(trashRefusal(home, deps)).toBe(REFUSED) // contains it
  })

  it('refuses ~/.claude, ~/.codex, ~/.copilot and ~/.clauth and what lies inside them', () => {
    for (const name of ['.claude', '.codex', '.copilot', '.clauth']) {
      mkdirSync(join(home, name, 'x'), { recursive: true })
      expect(trashRefusal(join(home, name), deps)).toBe(REFUSED)
      expect(trashRefusal(join(home, name, 'x'), deps)).toBe(REFUSED)
    }
  })

  it('compares on whole path segments, case-insensitively', () => {
    expect(trashRefusal(join(home, '.CLAUDE'), deps)).toBe(REFUSED)
    mkdirSync(join(home, '.claude-work'), { recursive: true })
    expect(trashRefusal(join(home, '.claude-work'), deps)).toBeNull()
  })

  it('refuses the app bundle, a folder containing it and the running executable', () => {
    expect(trashRefusal(join(dir, 'Apps', 'Claunes.app'), deps)).toBe(REFUSED)
    expect(trashRefusal(join(dir, 'Apps'), deps)).toBe(REFUSED)
    expect(trashRefusal(join(dir, 'Apps', 'Claunes.app', 'Contents', 'MacOS', 'Claunes'), deps)).toBe(REFUSED)
  })

  it('refuses a symlink, even to a plain folder', () => {
    const target = join(dir, 'work', 'real')
    mkdirSync(target, { recursive: true })
    const link = join(dir, 'work', 'link')
    symlinkSync(target, link)
    expect(trashRefusal(link, { ...deps, realpath: (p) => p })).toBe(REFUSED)
  })

  it('refuses a path that is a file', () => {
    const file = join(dir, 'work', 'file.txt')
    mkdirSync(join(dir, 'work'), { recursive: true })
    writeFileSync(file, 'x')
    expect(trashRefusal(file, deps)).toBe(REFUSED)
  })

  it('returns null for a plain scratch folder, and for one that is gone', () => {
    const plain = join(dir, 'work', 'Spike')
    mkdirSync(plain, { recursive: true })
    expect(trashRefusal(plain, deps)).toBeNull()
    expect(trashRefusal(join(dir, 'work', 'Missing'), deps)).toBeNull()
  })

  it('takes lstat and realpath from the deps', () => {
    expect(trashRefusal('/a/b', { ...deps, realpath: (p) => p, lstat: () => ({ isDirectory: () => false }) })).toBe(REFUSED)
    expect(trashRefusal('/a/b', { ...deps, realpath: (p) => p, lstat: () => ({ isDirectory: () => true }) })).toBeNull()
    expect(lstatSync(dir).isDirectory()).toBe(true)
  })
})
