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
