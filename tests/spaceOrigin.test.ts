import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { makeProjectsRepo, makeSessionsRepo } from '../src/main/db/repositories'
import { originUrlOf, spaceOriginKey } from '../src/main/spaces/origin'
import { createSpacesService } from '../src/main/spaces/service'
import { makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

let dir: string
let cdb: ClaunesDb | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-origin-'))
})
afterEach(() => {
  cdb?.close()
  cdb = undefined
  rmSync(dir, { recursive: true, force: true })
})

const config = (url: string): string => `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`

describe('originUrlOf (slice 134a, P8)', () => {
  it('O1 reads the url of the origin section', () => {
    expect(originUrlOf('[core]\n\tbare = false\n[remote "origin"]\n\turl = git@github.com:a/b.git\n')).toBe('git@github.com:a/b.git')
  })

  it('O2 only origin counts, and only inside its own section', () => {
    expect(originUrlOf('[remote "upstream"]\n\turl = x\n')).toBeNull()
    expect(originUrlOf('[remote "origin"]\n[branch "m"]\n\turl = y\n')).toBeNull()
  })

  it('O2b surrounding quotes are removed and the value is trimmed', () => {
    expect(originUrlOf('[remote "origin"]\n\turl = "https://h/p.git"  \n')).toBe('https://h/p.git')
  })
})

describe('spaceOriginKey', () => {
  it('O3 a repo with an origin holding credentials gives the normalised key only', () => {
    const d = join(dir, 'repo')
    mkdirSync(join(d, '.git'), { recursive: true })
    writeFileSync(join(d, '.git', 'config'), config('https://u:secret@github.com/a/B.git'))
    const key = spaceOriginKey(d)
    expect(key).toBe('github.com/a/b')
    expect(key).not.toContain('secret')
  })

  it('O4 a worktree reads the config of its common git dir', () => {
    const repo = join(dir, 'repo')
    mkdirSync(join(repo, '.git', 'worktrees', 'wt'), { recursive: true })
    writeFileSync(join(repo, '.git', 'config'), config('git@github.com:a/b.git'))
    writeFileSync(join(repo, '.git', 'worktrees', 'wt', 'commondir'), '../..\n')
    const wt = join(dir, 'wt')
    mkdirSync(wt)
    writeFileSync(join(wt, '.git'), `gitdir: ${join(repo, '.git', 'worktrees', 'wt')}\n`)
    expect(spaceOriginKey(wt)).toBe('github.com/a/b')
  })

  it('O5 no .git, a symlinked config and a missing config are null without a throw', () => {
    const plain = join(dir, 'plain')
    mkdirSync(plain)
    expect(spaceOriginKey(plain)).toBeNull()
    const linked = join(dir, 'linked')
    mkdirSync(join(linked, '.git'), { recursive: true })
    const real = join(dir, 'real-config')
    writeFileSync(real, config('git@github.com:a/b.git'))
    symlinkSync(real, join(linked, '.git', 'config'))
    expect(spaceOriginKey(linked)).toBeNull()
    const bare = join(dir, 'bare')
    mkdirSync(join(bare, '.git'), { recursive: true })
    expect(spaceOriginKey(bare)).toBeNull()
  })

  it('O5b a repo without an origin remote is null', () => {
    const d = join(dir, 'noorigin')
    mkdirSync(join(d, '.git'), { recursive: true })
    writeFileSync(join(d, '.git', 'config'), '[remote "upstream"]\n\turl = git@github.com:a/b.git\n')
    expect(spaceOriginKey(d)).toBeNull()
  })

  it('O5c reads at most 65536 bytes: an origin after the cap is not found', () => {
    const d = join(dir, 'big')
    mkdirSync(join(d, '.git'), { recursive: true })
    writeFileSync(join(d, '.git', 'config'), `${'# pad\n'.repeat(20000)}${config('git@github.com:a/b.git')}`)
    expect(spaceOriginKey(d)).toBeNull()
  })
})

describe('the spaces service origin', () => {
  const profiles = [makeProfile({ id: 'p1', name: 'Test-A' })]
  function service(readOrigin?: (p: string) => string | null): ReturnType<typeof createSpacesService> {
    cdb = openDatabase(join(dir, 'claunes.db'))
    const sessions = makeSessionsRepo(cdb)
    sessions.upsert(summary({ id: 's1', profileId: 'p1', projectPath: '/w/repo', status: 'done', startedAt: '2026-11-01T10:00:00.000Z', endedAt: '2026-11-01T11:00:00.000Z' }))
    sessions.upsert(summary({ id: 's2', profileId: 'p1', projectPath: '/w/other', status: 'done', startedAt: '2026-11-02T10:00:00.000Z', endedAt: '2026-11-02T11:00:00.000Z' }))
    return createSpacesService({ sessions, projects: makeProjectsRepo(cdb), profiles: () => profiles, classifyFolder: () => ({ kind: 'repo' }), readOrigin, now: () => new Date('2026-11-05T12:00:00.000Z') })
  }

  it('O6 list() sets originKey on every space; without readOrigin it is null', () => {
    const list = service(() => 'h/p').list()
    expect(list).toHaveLength(2)
    for (const s of list) expect(s.originKey).toBe('h/p')
    cdb?.close()
    cdb = undefined
    const none = service().list()
    expect(none).toHaveLength(2)
    for (const s of none) expect(s.originKey).toBeNull()
  })
})
