import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ProfileStore } from '../src/main/profiles/store'
import { SHARED_ITEMS } from '../src/shared/contracts'

let home: string
let file: string
let defaultDir: string

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-migrate-')))
  file = join(home, 'profiles.json')
  defaultDir = join(home, 'fake-dot-claude')
  mkdirSync(join(defaultDir, 'skills'), { recursive: true })
  writeFileSync(join(defaultDir, 'CLAUDE.md'), 'shared')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const v1Profile = (over: Record<string, unknown>) => ({
  id: 'p', name: 'Test-P', color: '#336699', icon: 'P', configDir: '/x', isDefault: false, shareFromId: null, sharedItems: [], defaultModel: null,
  defaultPermissionMode: 'default', telemetryEnabled: true, lastAccountEmail: null, lastAuthState: 'unknown', lastAuthCheckedAt: null,
  createdAt: '2026-11-05T00:00:00.000Z', deletedAt: null, ...over
})

/** Fixture: default + A (shares from default, with links, logged in) + B (real CLAUDE.md where a link was expected) + C (deleted). */
function writeV1(): { dirA: string; dirB: string } {
  const dirA = join(home, 'profiles', 'a', 'claude')
  const dirB = join(home, 'profiles', 'b', 'claude')
  mkdirSync(dirA, { recursive: true })
  mkdirSync(dirB, { recursive: true })
  writeFileSync(join(dirA, '.credentials.json'), 'LOGIN')
  writeFileSync(join(dirA, '.claude.json'), '{}')
  symlinkSync(join(defaultDir, 'skills'), join(dirA, 'skills'))
  symlinkSync(join(defaultDir, 'CLAUDE.md'), join(dirA, 'CLAUDE.md'))
  writeFileSync(join(dirB, 'CLAUDE.md'), 'my own notes')
  symlinkSync(join(defaultDir, 'skills'), join(dirB, 'skills'))
  writeFileSync(
    file,
    JSON.stringify({
      version: 1,
      profiles: [
        v1Profile({ id: 'dflt', name: '~/.claude', isDefault: true, sessionsAllowed: false, configDir: defaultDir, lastAuthState: 'needs_login' }),
        v1Profile({
          id: 'a', name: 'Test-A', configDir: dirA, shareFromId: 'dflt', sharedItems: ['skills', 'CLAUDE.md'], defaultModel: 'opus', telemetryEnabled: false,
          lastAccountEmail: 'a@example.com', lastAuthState: 'logged_in', lastAuthCheckedAt: '2026-11-05T09:00:00.000Z',
          pendingAccountChange: { from: 'x@example.com', to: 'a@example.com', since: '2026-11-05T08:00:00.000Z' }, createdAt: '2026-11-01T00:00:00.000Z'
        }),
        v1Profile({ id: 'b', name: 'Test-B', configDir: dirB, shareFromId: 'dflt', sharedItems: ['skills', 'CLAUDE.md'] }),
        v1Profile({ id: 'c', name: 'Test-C', configDir: join(home, 'profiles', 'c', 'claude'), deletedAt: '2026-11-04T00:00:00.000Z' })
      ]
    })
  )
  return { dirA, dirB }
}

const open = () => new ProfileStore(file, { env: { CLAUNES_HOME: home }, sourceDir: defaultDir })

describe('migration v1 to v2 (decision 66)', () => {
  it('turns each live non-default profile into an account (same id and config dir) plus the same profile attached to it', () => {
    const { dirA } = writeV1()
    const s = open()
    expect(s.listAccounts().map((a) => a.label).sort()).toEqual(['Test-A', 'Test-B'])
    const a = s.getAccount('a')!
    expect(a).toMatchObject({
      label: 'Test-A', configDir: dirA, lastAccountEmail: 'a@example.com', lastAuthState: 'logged_in', lastAuthCheckedAt: '2026-11-05T09:00:00.000Z',
      createdAt: '2026-11-01T00:00:00.000Z', deletedAt: null, pendingAccountChange: { from: 'x@example.com', to: 'a@example.com', since: '2026-11-05T08:00:00.000Z' }
    })
    expect(s.get('a')).toMatchObject({ name: 'Test-A', accountId: 'a', configDir: dirA, defaultModel: 'opus', telemetryEnabled: false, isDefault: false, shareFromId: null, mcpServerNames: [], lastAuthState: 'logged_in' })
    expect(s.get('a')?.sharedItems).toEqual(['skills', 'CLAUDE.md'])
  })

  it('drops the default ~/.claude profile record and deleted profiles', () => {
    writeV1()
    const s = open()
    expect(s.list().map((p) => p.id).sort()).toEqual(['a', 'b'])
    expect(s.get('dflt')).toBeUndefined()
    expect(s.getAccount('c')).toBeUndefined()
    expect(s.getAccount('dflt')).toBeUndefined()
  })

  it('removes the old symlinks of shared items inside the config dirs, never real files, and keeps login files', () => {
    const { dirA, dirB } = writeV1()
    open()
    expect(existsSync(join(dirA, 'skills'))).toBe(false)
    expect(() => lstatSync(join(dirA, 'CLAUDE.md'))).toThrow()
    expect(readFileSync(join(dirA, '.credentials.json'), 'utf8')).toBe('LOGIN')
    // B: the link is gone, the real file where a link was expected stays untouched.
    expect(() => lstatSync(join(dirB, 'skills'))).toThrow()
    expect(lstatSync(join(dirB, 'CLAUDE.md')).isFile()).toBe(true)
    expect(readFileSync(join(dirB, 'CLAUDE.md'), 'utf8')).toBe('my own notes')
    // the source is untouched
    expect(readFileSync(join(defaultDir, 'CLAUDE.md'), 'utf8')).toBe('shared')
    expect(existsSync(join(defaultDir, 'skills'))).toBe(true)
  })

  it('saves version 2 once; reloading migrates nothing again', () => {
    writeV1()
    open()
    const doc = JSON.parse(readFileSync(file, 'utf8'))
    expect(doc.version).toBe(2)
    expect(doc.accounts.map((a: { id: string }) => a.id).sort()).toEqual(['a', 'b'])
    const saved = readFileSync(file, 'utf8')
    open()
    expect(readFileSync(file, 'utf8')).toBe(saved)
  })

  it('a profile that did not share from ~/.claude shares nothing; one that did keeps its item list', () => {
    writeV1()
    const doc = JSON.parse(readFileSync(file, 'utf8'))
    doc.profiles.push(v1Profile({ id: 'd', name: 'Test-D', configDir: join(home, 'profiles', 'd', 'claude'), shareFromId: 'a', sharedItems: ['skills'] }))
    writeFileSync(file, JSON.stringify(doc))
    const s = open()
    expect(s.get('d')?.sharedItems).toEqual([])
    expect(s.get('b')?.sharedItems).toEqual(['skills', 'CLAUDE.md'])
  })

  it('an unattached everything-shared list is not invented: a v1 profile without a share-from has no shared items', () => {
    const dir = join(home, 'profiles', 'e', 'claude')
    mkdirSync(dir, { recursive: true })
    writeFileSync(file, JSON.stringify({ version: 1, profiles: [v1Profile({ id: 'e', name: 'Test-E', configDir: dir })] }))
    expect(open().get('e')?.sharedItems).toEqual([])
    expect(SHARED_ITEMS.length).toBeGreaterThan(0)
  })

  it('an empty v1 file migrates to an empty v2 store', () => {
    writeFileSync(file, JSON.stringify({ version: 1, profiles: [] }))
    const s = open()
    expect(s.listAccounts()).toEqual([])
    expect(JSON.parse(readFileSync(file, 'utf8')).version).toBe(2)
  })
})
