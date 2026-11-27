import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { makeProjectsRepo, makeSessionsRepo } from '../src/main/db/repositories'
import type { FolderClass } from '../src/main/spaces/folderClass'
import { createSpacesService } from '../src/main/spaces/service'
import type { Profile } from '../src/shared/contracts'
import { summary } from './overviewHelpers'
import { makeProfile } from './fakes/sessionsHarness'

let dir: string
let cdb: ClaunesDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-spaces-'))
})
afterEach(() => {
  cdb?.close()
  rmSync(dir, { recursive: true, force: true })
})

const columns = (table: string): string[] => (cdb.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name)

describe('the projects migration', () => {
  it('adds last_profile_id and hidden_at, keeps existing rows, and runs once', () => {
    const file = join(dir, 'claunes.db')
    const before = ALL_MIGRATIONS.filter((m) => m.version < 6) // by version: a later migration would otherwise hide the missing ones
    cdb = openDatabase(file, before)
    expect(columns('projects')).not.toContain('hidden_at')
    cdb.db.prepare('INSERT INTO projects (path, last_used_at) VALUES (?, ?)').run('/w/old', '2026-11-01T10:00:00.000Z')
    cdb.close()

    cdb = openDatabase(file)
    expect(columns('projects')).toEqual(expect.arrayContaining(['last_profile_id', 'hidden_at']))
    expect(makeProjectsRepo(cdb).list()).toEqual([{ path: '/w/old', lastUsedAt: '2026-11-01T10:00:00.000Z', lastProfileId: null, hiddenAt: null, defaultProfileId: null, removedAt: null, favoriteAt: null }])
    cdb.close()

    cdb = openDatabase(file) // a second open is a no-op
    const rows = cdb.db.prepare("SELECT version FROM schema_migrations WHERE name = 'project_spaces'").all()
    expect(rows).toHaveLength(1)
  })
})

describe('the default profile migration (decision 88)', () => {
  it('adds default_profile_id, keeps existing rows with null, and runs once', () => {
    const file = join(dir, 'claunes.db')
    cdb = openDatabase(file, ALL_MIGRATIONS.filter((m) => m.version < 7))
    expect(columns('projects')).not.toContain('default_profile_id')
    cdb.db.prepare('INSERT INTO projects (path, last_used_at) VALUES (?, ?)').run('/w/old', '2026-11-01T10:00:00.000Z')
    cdb.close()

    cdb = openDatabase(file)
    expect(columns('projects')).toContain('default_profile_id')
    expect(makeProjectsRepo(cdb).list()[0]).toMatchObject({ path: '/w/old', defaultProfileId: null })
    cdb.close()

    cdb = openDatabase(file)
    expect(cdb.db.prepare("SELECT version FROM schema_migrations WHERE name = 'project_default_profile'").all()).toHaveLength(1)
  })
})

describe('projectsRepo default profile (decision 88)', () => {
  beforeEach(() => {
    cdb = openDatabase(join(dir, 'claunes.db'))
  })

  it('setDefaultProfile on a folder without a row creates one that is not a recent project', () => {
    const projects = makeProjectsRepo(cdb)
    projects.setDefaultProfile('/w/new', 'p2')
    expect(projects.list()).toEqual([{ path: '/w/new', lastUsedAt: '', lastProfileId: null, hiddenAt: null, defaultProfileId: 'p2', removedAt: null, favoriteAt: null }])
    expect(projects.recent(10)).toEqual([])
  })

  it('touch keeps the pin', () => {
    const projects = makeProjectsRepo(cdb)
    projects.setDefaultProfile('/w/a', 'p2')
    projects.touch('/w/a', '2026-11-02T10:00:00.000Z', 'p1')
    expect(projects.list()[0]).toMatchObject({ defaultProfileId: 'p2', lastProfileId: 'p1' })
    projects.touch('/w/a', '2026-11-03T10:00:00.000Z')
    expect(projects.list()[0]!.defaultProfileId).toBe('p2')
  })

  it('setHidden keeps the pin', () => {
    const projects = makeProjectsRepo(cdb)
    projects.setDefaultProfile('/w/a', 'p2')
    projects.setHidden('/w/a', '2026-11-05T12:00:00.000Z')
    expect(projects.list()[0]).toMatchObject({ defaultProfileId: 'p2', hiddenAt: '2026-11-05T12:00:00.000Z' })
    projects.setHidden('/w/a', null)
    expect(projects.list()[0]!.defaultProfileId).toBe('p2')
  })

  it('null clears the pin and the row stays listed', () => {
    const projects = makeProjectsRepo(cdb)
    projects.setDefaultProfile('/w/a', 'p2')
    projects.setDefaultProfile('/w/a', null)
    expect(projects.list()).toHaveLength(1)
    expect(projects.list()[0]!.defaultProfileId).toBeNull()
  })
})

describe('projectsRepo', () => {
  beforeEach(() => {
    cdb = openDatabase(join(dir, 'claunes.db'))
  })

  it('touch still works without a profile, and recent keeps its order', () => {
    const projects = makeProjectsRepo(cdb)
    projects.touch('/w/a', '2026-11-01T10:00:00.000Z')
    projects.touch('/w/b', '2026-11-02T10:00:00.000Z')
    projects.touch('/w/a', '2026-11-03T10:00:00.000Z')
    expect(projects.recent(10).map((r) => r.path)).toEqual(['/w/a', '/w/b'])
  })

  it('touch with a profile remembers it; a later touch without one keeps it; a new profile replaces it', () => {
    const projects = makeProjectsRepo(cdb)
    projects.touch('/w/a', '2026-11-01T10:00:00.000Z', 'p1')
    projects.touch('/w/a', '2026-11-02T10:00:00.000Z')
    expect(projects.list()[0]!.lastProfileId).toBe('p1')
    projects.touch('/w/a', '2026-11-03T10:00:00.000Z', 'p2')
    expect(projects.list()[0]).toMatchObject({ lastProfileId: 'p2', lastUsedAt: '2026-11-03T10:00:00.000Z' })
  })

  it('setHidden works for a folder that has no row yet, without making it a recent project', () => {
    const projects = makeProjectsRepo(cdb)
    projects.touch('/w/a', '2026-11-01T10:00:00.000Z')
    projects.setHidden('/w/history-only', '2026-11-05T12:00:00.000Z')
    expect(projects.list().find((r) => r.path === '/w/history-only')).toMatchObject({ hiddenAt: '2026-11-05T12:00:00.000Z', lastUsedAt: '' })
    expect(projects.recent(10).map((r) => r.path)).toEqual(['/w/a'])
    projects.setHidden('/w/history-only', null)
    expect(projects.list().find((r) => r.path === '/w/history-only')!.hiddenAt).toBeNull()
  })

  it('starting a session in a hidden space shows it again', () => {
    const projects = makeProjectsRepo(cdb)
    projects.setHidden('/w/a', '2026-11-05T12:00:00.000Z')
    projects.touch('/w/a', '2026-11-05T13:00:00.000Z', 'p1')
    expect(projects.list()[0]).toMatchObject({ hiddenAt: null, lastProfileId: 'p1' })
  })
})

describe('the spaces service', () => {
  const profiles: Profile[] = [makeProfile({ id: 'p1', name: 'Test-A' }), makeProfile({ id: 'p2', name: 'Test-B' })]
  // A test that marks a profile deleted must not leak that into the next one, also when it fails.
  afterEach(() => {
    profiles[1] = makeProfile({ id: 'p2', name: 'Test-B' })
  })
  function service(classify: (path: string) => FolderClass = () => ({ kind: 'repo' })): ReturnType<typeof createSpacesService> {
    cdb = openDatabase(join(dir, 'claunes.db'))
    const sessions = makeSessionsRepo(cdb)
    sessions.upsert(summary({ id: 's1', profileId: 'p1', projectPath: '/w/alpha', status: 'done', startedAt: '2026-11-01T10:00:00.000Z', endedAt: '2026-11-01T11:00:00.000Z' }))
    sessions.upsert(summary({ id: 's2', profileId: '', accountId: 'acc', projectPath: '/w/beta', origin: 'import', status: 'done', startedAt: '2026-10-01T10:00:00.000Z' }))
    return createSpacesService({ sessions, projects: makeProjectsRepo(cdb), profiles: () => profiles, classifyFolder: classify, now: () => new Date('2026-11-05T12:00:00.000Z') })
  }

  it('lists the folders of every session, including an imported one', () => {
    const list = service().list()
    expect(list.map((s) => [s.name, s.hidden, s.historyCount])).toEqual([['alpha', false, 1], ['beta', false, 1]])
  })

  const noBeta = (p: string): FolderClass => (p === '/w/beta' ? { kind: 'other' } : { kind: 'repo' })

  it('T24 list applies the injected classifier', () => {
    const spaces = service(noBeta)
    expect(spaces.list().map((s) => s.path)).toEqual(['/w/alpha'])
    expect(makeSessionsRepo(cdb).list().map((s) => s.id)).toContain('s2')
  })

  it('T25 a new start makes an excluded folder a space', () => {
    const spaces = service(noBeta)
    spaces.hide('/w/beta')
    expect(spaces.list().find((s) => s.path === '/w/beta')).toBeUndefined()
    spaces.recordStart({ projectPath: '/w/beta', profileId: 'p1' })
    const beta = spaces.list().find((s) => s.path === '/w/beta')
    expect(beta).toBeDefined()
    expect(beta!.hidden).toBe(false)
  })

  it('hide and unhide round-trip, also for a folder only known from history', () => {
    const spaces = service()
    spaces.hide('/w/beta')
    expect(spaces.list().find((s) => s.path === '/w/beta')!.hidden).toBe(true)
    expect(spaces.list().find((s) => s.path === '/w/alpha')!.hidden).toBe(false)
    spaces.unhide('/w/beta')
    expect(spaces.list().find((s) => s.path === '/w/beta')!.hidden).toBe(false)
  })

  it('refuses a path that is not absolute', () => {
    const spaces = service()
    expect(() => spaces.hide('relative/dir')).toThrow('absolute')
    expect(() => spaces.unhide('')).toThrow()
  })

  it('recordStart remembers the profile and shows up as the space remembered profile', () => {
    const spaces = service()
    spaces.recordStart({ projectPath: '/w/alpha', profileId: 'p2' })
    expect(spaces.list().find((s) => s.path === '/w/alpha')!.lastProfileId).toBe('p2')
    spaces.recordStart({ projectPath: '/w/fresh', profileId: 'p1' })
    expect(spaces.list().find((s) => s.path === '/w/fresh')).toMatchObject({ lastProfileId: 'p1', active: [], historyCount: 0 })
  })

  it('a deleted remembered profile reads as null', () => {
    const spaces = service()
    spaces.recordStart({ projectPath: '/w/alpha', profileId: 'p2' })
    profiles[1] = { ...profiles[1]!, deletedAt: '2026-11-05T00:00:00.000Z' }
    expect(spaces.list().find((s) => s.path === '/w/alpha')!.lastProfileId).toBeNull()
  })

  it('setDefaultProfile pins and lists, leaving the last-used fallback alone (decision 88)', () => {
    const spaces = service()
    spaces.setDefaultProfile('/w/alpha', 'p2')
    expect(spaces.list().find((s) => s.path === '/w/alpha')).toMatchObject({ defaultProfileId: 'p2', lastProfileId: 'p1' })
  })

  it('setDefaultProfile refuses a relative path, an unknown profile and a deleted profile', () => {
    const spaces = service()
    expect(() => spaces.setDefaultProfile('relative', 'p1')).toThrow(/absolute/)
    expect(() => spaces.setDefaultProfile('/w/alpha', 'nope')).toThrow(/Unknown profile/)
    profiles[1] = { ...profiles[1]!, deletedAt: '2026-11-05T00:00:00.000Z' }
    expect(() => spaces.setDefaultProfile('/w/alpha', 'p2')).toThrow(/Unknown profile/)
  })

  it('a deleted pinned profile reads as null', () => {
    const spaces = service()
    spaces.setDefaultProfile('/w/alpha', 'p2')
    profiles[1] = { ...profiles[1]!, deletedAt: '2026-11-05T00:00:00.000Z' }
    expect(spaces.list().find((s) => s.path === '/w/alpha')!.defaultProfileId).toBeNull()
  })

  it('recordStart never clears a pin', () => {
    const spaces = service()
    spaces.setDefaultProfile('/w/alpha', 'p2')
    spaces.recordStart({ projectPath: '/w/alpha', profileId: 'p1' })
    expect(spaces.list().find((s) => s.path === '/w/alpha')).toMatchObject({ defaultProfileId: 'p2', lastProfileId: 'p1' })
  })
})
