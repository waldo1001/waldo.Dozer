import * as nodeFs from 'node:fs'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { makeProjectsRepo, makeSessionsRepo } from '../src/main/db/repositories'
import { spaceBranch } from '../src/main/spaces/branch'
import { createSpacesService } from '../src/main/spaces/service'
import { makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

let dir: string
let cdb: ClaunesDb | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-branch-'))
})
afterEach(() => {
  cdb?.close()
  cdb = undefined
  rmSync(dir, { recursive: true, force: true })
})

function repo(name: string, head: string): string {
  const d = join(dir, name)
  mkdirSync(join(d, '.git'), { recursive: true })
  writeFileSync(join(d, '.git', 'HEAD'), head)
  return d
}

describe('spaceBranch', () => {
  it('T1 reads a branch ref', () => {
    expect(spaceBranch(repo('a', 'ref: refs/heads/main\n'))).toBe('main')
  })

  it('T2 shows a detached HEAD as 7 hex', () => {
    expect(spaceBranch(repo('a', `${'a'.repeat(40)}\n`))).toBe('aaaaaaa (detached)')
  })

  it('T3 follows a .git pointer file to the gitdir HEAD', () => {
    const d = join(dir, 'wt')
    mkdirSync(d)
    writeFileSync(join(d, '.git'), 'gitdir: ../real/.git/worktrees/w\n')
    const gitdir = join(dir, 'real', '.git', 'worktrees', 'w')
    mkdirSync(gitdir, { recursive: true })
    writeFileSync(join(gitdir, 'HEAD'), 'ref: refs/heads/feat/x\n')
    expect(spaceBranch(d)).toBe('feat/x')
  })

  it('T4 does not follow a symlinked HEAD', () => {
    const d = join(dir, 'link')
    mkdirSync(join(d, '.git'), { recursive: true })
    const other = join(dir, 'other')
    mkdirSync(other)
    writeFileSync(join(other, 'HEAD'), 'ref: refs/heads/evil\n')
    symlinkSync(join(other, 'HEAD'), join(d, '.git', 'HEAD'))
    expect(spaceBranch(d)).toBeNull()
  })

  it('T5 is null without .git and with a HEAD that is a directory', () => {
    const plain = join(dir, 'plain')
    mkdirSync(plain)
    expect(spaceBranch(plain)).toBeNull()
    const d = join(dir, 'dirhead')
    mkdirSync(join(d, '.git', 'HEAD'), { recursive: true })
    expect(spaceBranch(d)).toBeNull()
  })

  it('T6 reads at most 4096 bytes', () => {
    const d = repo('big', `ref: refs/heads/big\n${'x'.repeat(10000)}`)
    const lengths: number[] = []
    const spy = { ...nodeFs, readSync: ((fd: number, buffer: Uint8Array, offset: number, length: number, position: number) => {
      lengths.push(length)
      return nodeFs.readSync(fd, buffer, offset, length, position)
    }) as typeof nodeFs.readSync } as typeof nodeFs
    expect(spaceBranch(d, spy)).toBe('big')
    expect(lengths.length).toBeGreaterThan(0)
    expect(Math.max(...lengths)).toBeLessThanOrEqual(4096)
  })
})

describe('the spaces service branch', () => {
  const profiles = [makeProfile({ id: 'p1', name: 'Test-A' })]
  function service(readBranch?: (p: string) => string | null): ReturnType<typeof createSpacesService> {
    cdb = openDatabase(join(dir, 'claunes.db'))
    const sessions = makeSessionsRepo(cdb)
    sessions.upsert(summary({ id: 's1', profileId: 'p1', projectPath: '/w/repo', status: 'done', startedAt: '2026-11-01T10:00:00.000Z', endedAt: '2026-11-01T11:00:00.000Z' }))
    sessions.upsert(summary({ id: 's2', profileId: 'p1', projectPath: '/w/other', status: 'done', startedAt: '2026-11-02T10:00:00.000Z', endedAt: '2026-11-02T11:00:00.000Z' }))
    return createSpacesService({ sessions, projects: makeProjectsRepo(cdb), profiles: () => profiles, classifyFolder: () => ({ kind: 'repo' }), readBranch, now: () => new Date('2026-11-05T12:00:00.000Z') })
  }

  it('T7 list() sets the branch per space', () => {
    const list = service((p) => (p === '/w/repo' ? 'main' : null)).list()
    expect(list.find((s) => s.path === '/w/repo')!.branch).toBe('main')
    expect(list.find((s) => s.path === '/w/other')!.branch).toBeNull()
  })

  it('T8 without readBranch every branch is null', () => {
    const list = service().list()
    expect(list).toHaveLength(2)
    for (const s of list) expect(s.branch).toBeNull()
  })
})
