import * as nodeFs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { classifyPath } from '../src/main/files/boundary'
import { createFilesService } from '../src/main/files/service'
import type { SessionSummary } from '../src/shared/contracts'

let root: string
let project: string
let outside: string
let vault: string
let lockedInside: string
let shellCalls: string[]

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-files-boundary-')))
  project = join(root, 'proj')
  outside = join(root, 'out')
  vault = join(root, 'vault')
  lockedInside = join(project, 'acct', 'claude')
  for (const dir of [project, outside, vault, lockedInside, join(project, 'src')]) mkdirSync(dir, { recursive: true })
  writeFileSync(join(project, 'src', 'a.ts'), 'export const a = 1\n')
  writeFileSync(join(outside, 'secret.txt'), 'secret\n')
  writeFileSync(join(outside, 'granted.txt'), 'granted\n')
  writeFileSync(join(vault, 'token'), 'tok\n')
  writeFileSync(join(lockedInside, '.credentials.json'), '{}')
  writeFileSync(join(lockedInside, 'settings.json'), '{}')
  symlinkSync(outside, join(project, 'linkout'))
  symlinkSync(vault, join(project, 'linkvault'))
  shellCalls = []
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const opts = () => ({
  projectReal: project,
  grants: new Set([join(outside, 'granted.txt')]),
  refusedRoots: [lockedInside, vault]
})
const classify = (path: string) => classifyPath(realpathSync(path), opts())

describe('classifyPath', () => {
  it('inside the project is project', () => {
    expect(classify(join(project, 'src', 'a.ts'))).toBe('project')
    expect(classify(project)).toBe('project')
  })
  it('outside without a grant is outside', () => {
    expect(classify(join(outside, 'secret.txt'))).toBe('outside')
  })
  it('outside with a grant is granted', () => {
    expect(classify(join(outside, 'granted.txt'))).toBe('granted')
  })
  it('dot-dot escape: <project>/../out/secret.txt is outside', () => {
    expect(classify(join(project, '..', 'out', 'secret.txt'))).toBe('outside')
  })
  it('a symlink inside the project pointing out is outside', () => {
    expect(classify(join(project, 'linkout', 'secret.txt'))).toBe('outside')
  })
  it('a symlink pointing into a refused root is refused', () => {
    expect(classify(join(project, 'linkvault', 'token'))).toBe('refused')
  })
  it('refused root inside the project is refused, also for a file in it', () => {
    expect(classify(join(lockedInside, 'settings.json'))).toBe('refused')
    expect(classify(lockedInside)).toBe('refused')
  })
  it('any file named .credentials.json is refused, even in the project', () => {
    mkdirSync(join(project, 'x'), { recursive: true })
    writeFileSync(join(project, 'x', '.credentials.json'), '{}')
    expect(classify(join(project, 'x', '.credentials.json'))).toBe('refused')
  })
  it('a refused path stays refused even when granted', () => {
    const granted = { ...opts(), grants: new Set([join(vault, 'token')]) }
    expect(classifyPath(join(vault, 'token'), granted)).toBe('refused')
  })
  it('a project .env stays viewable', () => {
    writeFileSync(join(project, '.env'), 'A=1\n')
    expect(classify(join(project, '.env'))).toBe('project')
  })
  it('a sibling that shares the project name prefix is outside', () => {
    mkdirSync(join(root, 'proj-other'), { recursive: true })
    writeFileSync(join(root, 'proj-other', 'f'), 'x')
    expect(classify(join(root, 'proj-other', 'f'))).toBe('outside')
  })
})

function service() {
  const summary = { id: 's1', projectPath: project } as SessionSummary
  return createFilesService({
    manager: { list: () => [summary], loadEvents: async () => [] },
    accounts: () => [{ configDir: lockedInside }, { configDir: vault }],
    home: join(root, 'home'),
    claunesHome: join(root, 'claunes-home'),
    shell: { openPath: async (p) => (shellCalls.push(`open:${p}`), ''), showItemInFolder: (p) => void shellCalls.push(`reveal:${p}`) },
    fs: nodeFs,
    watch: () => ({ close: () => undefined }),
    emit: () => undefined
  })
}

describe('refused root inside the project (P4)', () => {
  it('list marks the account config dir locked and read throws', async () => {
    const svc = service()
    const listing = await svc.list('s1', join(project, 'acct'))
    expect(listing.entries.map((e) => [e.name, e.locked])).toEqual([['claude', true]])
    const top = await svc.list('s1', project)
    expect(top.entries.find((e) => e.name === 'acct')?.locked).toBe(false)
    await expect(svc.read('s1', join(lockedInside, 'settings.json'))).rejects.toThrow(/not part of this session/i)
    await expect(svc.read('s1', join(lockedInside, '.credentials.json'))).rejects.toThrow(/not part of this session/i)
    await expect(svc.list('s1', lockedInside)).rejects.toThrow(/not part of this session/i)
  })
  it('a link to a refused root is locked in the tree', async () => {
    const top = await service().list('s1', project)
    expect(top.entries.find((e) => e.name === 'linkvault')).toMatchObject({ kind: 'link', locked: true })
    expect(top.entries.find((e) => e.name === 'linkout')).toMatchObject({ kind: 'link', locked: false })
  })
  it('read of an outside path without a grant throws', async () => {
    await expect(service().read('s1', join(outside, 'secret.txt'))).rejects.toThrow(/not part of this session/i)
  })
  it('an unknown session throws', async () => {
    await expect(service().list('nope', project)).rejects.toThrow(/session/i)
  })
})

describe('classifyPath, round 2 (F1, F2): other spellings of a refused path', () => {
  const ctx = (extra: Partial<Parameters<typeof classifyPath>[1]> = {}) => ({ projectReal: '/p', grants: new Set<string>(), refusedRoots: ['/h/.ssh', '/c/accounts', '/c/run'], ...extra })
  it('compares refused roots case-folded', () => {
    expect(classifyPath('/h/.SSH/id_rsa', ctx())).toBe('refused')
    expect(classifyPath('/c/ACCOUNTS/a/claude/x', ctx())).toBe('refused')
    expect(classifyPath('/c/Run/s/settings.json', ctx())).toBe('refused')
  })
  it('compares the .credentials.json name case-folded, also with a long s', () => {
    for (const name of ['.CREDENTIALS.JSON', '.Credentials.Json', '.credentialſ.json']) expect(classifyPath(`/p/x/${name}`, ctx())).toBe('refused')
  })
  it('compares NFC and NFD spellings of a refused root as the same', () => {
    expect(classifyPath('/hé/.ssh/id', ctx({ refusedRoots: ['/hé/.ssh'] }))).toBe('refused')
    expect(classifyPath('/hé/.ssh/id', ctx({ refusedRoots: ['/hé/.ssh'] }))).toBe('refused')
  })
  it('refuses /.vol and /System/Volumes/Data paths outright', () => {
    expect(classifyPath('/.vol/16777234/42', ctx())).toBe('refused')
    expect(classifyPath('/.VOL', ctx())).toBe('refused')
    expect(classifyPath('/System/Volumes/Data/Users/x/proj/a.ts', ctx({ projectReal: '/System/Volumes/Data/Users/x/proj' }))).toBe('refused')
    expect(classifyPath('/System/Volumes/Datafoo/a', ctx())).toBe('outside')
  })
  it('compares by identity: any ancestor with the identity of a refused root is refused', () => {
    const ids = new Map([['/h/.ssh', '1:10'], ['/alias', '1:10'], ['/alias/id', '1:99'], ['/other', '1:5']])
    const idOf = (path: string): string | null => ids.get(path) ?? null
    const c = ctx({ refusedRoots: [], refusedIds: new Set(['1:10']), idOf })
    expect(classifyPath('/alias/id', c)).toBe('refused')
    expect(classifyPath('/alias', c)).toBe('refused')
    expect(classifyPath('/other', c)).toBe('outside')
  })
  it('fails closed when the identity of a path cannot be determined', () => {
    const idOf = (path: string): string | null => {
      if (path === '/p/locked') throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
      return null
    }
    const c = ctx({ refusedRoots: [], refusedIds: new Set(['1:10']), idOf })
    expect(classifyPath('/p/locked/x', c)).toBe('refused')
    expect(classifyPath('/p/free/x', c)).toBe('project')
  })
  it('refused still outranks project and granted', () => {
    const c = ctx({ grants: new Set(['/h/.SSH/id_rsa']) })
    expect(classifyPath('/h/.SSH/id_rsa', c)).toBe('refused')
    expect(classifyPath('/p/.CREDENTIALS.JSON', c)).toBe('refused')
  })
})

describe('grantRoots (slice 91, B3)', () => {
  const base = { projectReal: '/p', grants: new Set<string>(), refusedRoots: [] as string[] }
  it('a grant root grants its whole subtree, by whole segments', () => {
    const c = { ...base, grantRoots: ['/g/root'] }
    expect(classifyPath('/g/root/sub/f', c)).toBe('granted')
    expect(classifyPath('/g/rootx/f', c)).toBe('outside')
  })
  it('a refused root below a grant root stays refused', () => {
    const c = { ...base, grantRoots: ['/g/root'], refusedRoots: ['/g/root/.ssh'] }
    expect(classifyPath('/g/root/.ssh/id', c)).toBe('refused')
  })
})
