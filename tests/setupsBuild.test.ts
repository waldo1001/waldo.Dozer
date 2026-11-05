import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ensureSetupDir, setupDirFor } from '../src/main/setups/build'
import type { SharedItem } from '../src/shared/contracts'

let root: string
let home: string
let source: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'claunes-setup-'))
  home = join(root, 'home')
  source = join(root, 'source')
  mkdirSync(join(source, 'skills/s1'), { recursive: true })
  mkdirSync(join(source, 'agents'), { recursive: true })
  mkdirSync(join(source, 'commands'), { recursive: true })
  writeFileSync(join(source, 'CLAUDE.md'), 'memory\n')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const profile = (sharedItems: SharedItem[]) => ({ id: 'p-1', sharedItems })
const kind = (p: string): string => {
  try {
    return lstatSync(p).isSymbolicLink() ? 'symlink' : 'real'
  } catch {
    return 'missing'
  }
}

describe('ensureSetupDir', () => {
  it('lives under <home>/profiles/<id>/setup', () => {
    expect(setupDirFor('p-1', { CLAUNES_HOME: home })).toBe(join(home, 'profiles/p-1/setup'))
  })

  it('writes the plugin manifest named "shared" and links every shared item that exists', () => {
    const dir = ensureSetupDir(profile(['skills', 'agents', 'commands', 'CLAUDE.md', 'plugins', 'settings.json']), source, { CLAUNES_HOME: home })
    expect(dir).toBe(join(home, 'profiles/p-1/setup'))
    expect(JSON.parse(readFileSync(join(dir, '.claude-plugin/plugin.json'), 'utf8'))).toEqual({ name: 'shared', version: '1.0.0', description: 'Shared from ~/.claude' })
    for (const item of ['skills', 'agents', 'commands', 'CLAUDE.md']) {
      expect(kind(join(dir, item))).toBe('symlink')
      expect(readlinkSync(join(dir, item))).toBe(join(source, item))
    }
    // plugins and settings.json are passed through options, never linked into the setup
    expect(kind(join(dir, 'plugins'))).toBe('missing')
    expect(kind(join(dir, 'settings.json'))).toBe('missing')
  })

  it('links nothing for unshared items and skips items the source does not have', () => {
    rmSync(join(source, 'commands'), { recursive: true })
    const dir = ensureSetupDir(profile(['skills', 'commands']), source, { CLAUNES_HOME: home })
    expect(kind(join(dir, 'skills'))).toBe('symlink')
    expect(kind(join(dir, 'commands'))).toBe('missing')
    expect(kind(join(dir, 'agents'))).toBe('missing')
    expect(kind(join(dir, 'CLAUDE.md'))).toBe('missing')
  })

  it('removes a link when the item is switched off and keeps a real file with that name', () => {
    const dir = ensureSetupDir(profile(['skills', 'agents']), source, { CLAUNES_HOME: home })
    writeFileSync(join(dir, 'CLAUDE.md'), 'a real file that is not ours')
    ensureSetupDir(profile(['skills']), source, { CLAUNES_HOME: home })
    expect(kind(join(dir, 'skills'))).toBe('symlink')
    expect(kind(join(dir, 'agents'))).toBe('missing')
    ensureSetupDir(profile([]), source, { CLAUNES_HOME: home })
    expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf8')).toBe('a real file that is not ours')
    expect(kind(join(dir, 'skills'))).toBe('missing')
  })

  it('never replaces a real folder where a link belongs', () => {
    const dir = join(home, 'profiles/p-1/setup')
    mkdirSync(join(dir, 'skills'), { recursive: true })
    writeFileSync(join(dir, 'skills/mine.md'), 'x')
    ensureSetupDir(profile(['skills']), source, { CLAUNES_HOME: home })
    expect(kind(join(dir, 'skills'))).toBe('real')
    expect(readFileSync(join(dir, 'skills/mine.md'), 'utf8')).toBe('x')
  })

  it('is idempotent and repoints a link that points elsewhere', () => {
    const dir = ensureSetupDir(profile(['skills']), source, { CLAUNES_HOME: home })
    const again = ensureSetupDir(profile(['skills']), source, { CLAUNES_HOME: home })
    expect(again).toBe(dir)
    expect(readlinkSync(join(dir, 'skills'))).toBe(join(source, 'skills'))
    rmSync(join(dir, 'skills'))
    symlinkSync(join(root, 'elsewhere'), join(dir, 'skills'))
    ensureSetupDir(profile(['skills']), source, { CLAUNES_HOME: home })
    expect(readlinkSync(join(dir, 'skills'))).toBe(join(source, 'skills'))
  })

  it('never writes into the source directory', () => {
    ensureSetupDir(profile(['skills', 'agents', 'commands', 'CLAUDE.md']), source, { CLAUNES_HOME: home })
    ensureSetupDir(profile([]), source, { CLAUNES_HOME: home })
    expect(readFileSync(join(source, 'CLAUDE.md'), 'utf8')).toBe('memory\n')
    expect(kind(join(source, 'skills'))).toBe('real')
  })
})
