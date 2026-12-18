import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { currentDataPath, isLinkSync, legacyHomes } from '../src/main/platform/legacyPath'
import { deleteAccount, deleteProfile } from '../src/main/profiles/delete'
import { ProfileStore } from '../src/main/profiles/store'
import { indexFile } from '../src/main/archive/index/indexer'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { SESSION, useDb, userLine, writeLines } from './archiveIndex.helpers'

const OLD = join(sep, 'h', '.claunes')
const NEW = join(sep, 'h', '.dozer')
const linked = (p: string): boolean => p === OLD

describe('currentDataPath (slice 190c)', () => {
  it('maps OLD/x to NEW/x when OLD is a link', () => {
    expect(currentDataPath(join(OLD, 'accounts', 'a1', 'claude'), OLD, NEW, linked)).toBe(join(NEW, 'accounts', 'a1', 'claude'))
  })

  it('maps OLD itself to NEW', () => {
    expect(currentDataPath(OLD, OLD, NEW, linked)).toBe(NEW)
  })

  it('leaves the path alone when OLD is not a link', () => {
    const p = join(OLD, 'accounts', 'a1')
    expect(currentDataPath(p, OLD, NEW, () => false)).toBe(p)
  })

  it('does not map a sibling that only starts with the same letters', () => {
    const p = join(sep, 'h', '.claunes-other', 'x')
    expect(currentDataPath(p, OLD, NEW, linked)).toBe(p)
  })

  it('does not map NEW paths or unrelated paths', () => {
    expect(currentDataPath(join(NEW, 'x'), OLD, NEW, linked)).toBe(join(NEW, 'x'))
    expect(currentDataPath(join(sep, 'work', 'p'), OLD, NEW, linked)).toBe(join(sep, 'work', 'p'))
  })

  it('asks isLink about OLD only', () => {
    const asked: string[] = []
    currentDataPath(join(OLD, 'x'), OLD, NEW, (p) => (asked.push(p), true))
    expect(asked).toEqual([OLD])
  })
})

describe('legacyHomes', () => {
  it('names ~/.claunes and ~/.dozer under the given home', () => {
    expect(legacyHomes(join(sep, 'u'))).toEqual({ oldHome: join(sep, 'u', '.claunes'), newHome: join(sep, 'u', '.dozer') })
  })
})

// Real links: POSIX symlinks in a temp folder (a Windows junction is Q8 of the probe, run by Gunter).
describe.skipIf(process.platform === 'win32')('deleteAccount and deleteProfile through the link (slice 190c)', () => {
  let root: string
  let oldHome: string
  let newHome: string
  let store: ProfileStore
  const trashed: string[] = []
  const trash = async (p: string) => {
    trashed.push(p)
  }

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-legacy-')))
    oldHome = join(root, '.claunes')
    newHome = join(root, '.dozer')
    mkdirSync(newHome)
    symlinkSync(newHome, oldHome, 'dir')
    trashed.length = 0
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const deps = (env: NodeJS.ProcessEnv) => ({ store, isBusy: () => false, trash, env, legacy: { oldHome, newHome } })

  it('isLinkSync is true for the link, false for a folder and for a missing path', () => {
    expect(isLinkSync(oldHome)).toBe(true)
    expect(isLinkSync(newHome)).toBe(false)
    expect(isLinkSync(join(root, 'nope'))).toBe(false)
  })

  it('deleting an account with an old configDir trashes NEW/accounts/<id>', async () => {
    // The store is built as the old app made it: the account's configDir names the old home.
    const oldEnv = { CLAUNES_HOME: oldHome }
    store = new ProfileStore(join(newHome, 'profiles.json'), { env: oldEnv, sourceDir: join(root, 'fake-dot-claude') })
    const a = store.createAccount({ label: 'Test-Acc' })
    expect(a.configDir.startsWith(oldHome + sep)).toBe(true)
    writeFileSync(join(a.configDir, '.claude.json'), '{}')
    await deleteAccount(a.id, deps({ CLAUNES_HOME: newHome }))
    expect(trashed).toEqual([join(newHome, 'accounts', a.id)])
    expect(existsSync(join(newHome, 'accounts', a.id))).toBe(true) // the injected trash moves nothing
    expect(store.getAccount(a.id)).toBeUndefined()
  })

  it('without the legacy option an old configDir is outside the new folder, as before', async () => {
    store = new ProfileStore(join(newHome, 'profiles.json'), { env: { CLAUNES_HOME: oldHome }, sourceDir: join(root, 'fake-dot-claude') })
    const a = store.createAccount({ label: 'Test-Acc' })
    await expect(deleteAccount(a.id, { store, isBusy: () => false, trash, env: { CLAUNES_HOME: newHome } })).rejects.toThrow(/outside/)
    expect(trashed).toEqual([])
  })

  it('deleting a profile keeps the account folder that an old configDir names', async () => {
    store = new ProfileStore(join(newHome, 'profiles.json'), { env: { CLAUNES_HOME: oldHome }, sourceDir: join(root, 'fake-dot-claude') })
    const a = store.createAccount({ label: 'Test-Acc' })
    const p = store.create({ name: 'Test-P', color: '#336699', icon: 'P', accountId: a.id })
    mkdirSync(join(newHome, 'profiles', p.id), { recursive: true })
    writeFileSync(join(newHome, 'profiles', p.id, 'setup.json'), '{}')
    await deleteProfile(p.id, deps({ CLAUNES_HOME: newHome }))
    expect(trashed).toEqual([join(newHome, 'profiles', p.id)])
    expect(readdirSync(join(newHome, 'accounts', a.id))).toContain('claude')
  })
})

describe('the archive indexer reads the folder of a transcript through the link (slice 190c)', () => {
  const t = useDb()
  const target = (path: string) => ({ archivePath: path, sourcePath: `/cfg/projects/-x/${SESSION}.jsonl`, version: 1, profileId: 'p1', attribution: 'exact' as const, sourceMtime: '2026-03-01T10:00:00.000Z' })

  it('a transcript whose cwd is OLD/chat-cwd is indexed with NEW/chat-cwd when OLD is a link', async () => {
    const file = join(t.dir(), 'a', `${SESSION}.jsonl`)
    writeLines(file, [userLine('hello', { cwd: join(OLD, 'chat-cwd') })])
    await indexFile(t.cdb(), target(file), { legacy: { oldHome: OLD, newHome: NEW, isLink: linked } })
    expect(makeSessionsRepo(t.cdb()).get(SESSION)!.projectPath).toBe(join(NEW, 'chat-cwd'))
  })

  it('an ordinary project folder is indexed as it is', async () => {
    const other = '22222222-3333-4444-8555-666666666666'
    const file = join(t.dir(), 'b', `${other}.jsonl`)
    writeLines(file, [userLine('hello', { cwd: '/work/demo', sessionId: other })])
    await indexFile(t.cdb(), { ...target(file), sourcePath: `/cfg/projects/-y/${other}.jsonl` }, { legacy: { oldHome: OLD, newHome: NEW, isLink: linked } })
    expect(makeSessionsRepo(t.cdb()).get(other)!.projectPath).toBe('/work/demo')
  })
})
