import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { makeProjectsRepo, makeSessionsRepo } from '../src/main/db/repositories'
import { buildSpaces, type SpaceProject } from '../src/main/spaces/buildSpaces'
import { createSpacesService } from '../src/main/spaces/service'
import { summary } from './overviewHelpers'

const NOW = '2026-11-24T10:00:00.000Z'
let dir: string
let cdb: ClaunesDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-fav-'))
})
afterEach(() => {
  cdb?.close()
  rmSync(dir, { recursive: true, force: true })
})

const columns = (table: string): string[] => (cdb.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name)

function service(): ReturnType<typeof createSpacesService> {
  cdb = openDatabase(join(dir, 'claunes.db'))
  return createSpacesService({ sessions: makeSessionsRepo(cdb), projects: makeProjectsRepo(cdb), profiles: () => [], classifyFolder: () => ({ kind: 'repo' }), now: () => new Date(NOW) })
}

describe('migration 16: projects.favorite_at', () => {
  it('adds the column, keeps rows with null, and a third open does not throw', () => {
    const file = join(dir, 'claunes.db')
    cdb = openDatabase(file, ALL_MIGRATIONS.filter((m) => m.version < 16))
    expect(columns('projects')).not.toContain('favorite_at')
    cdb.db.prepare('INSERT INTO projects (path, last_used_at) VALUES (?, ?)').run('/w/old', '2026-11-01T10:00:00.000Z')
    cdb.close()
    cdb = openDatabase(file)
    expect(columns('projects')).toContain('favorite_at')
    expect(makeProjectsRepo(cdb).list()[0]!.favoriteAt).toBeNull()
    cdb.close()
    cdb = openDatabase(file)
    expect(columns('projects')).toContain('favorite_at')
  })
})

describe('projectsRepo.setFavorite', () => {
  beforeEach(() => {
    cdb = openDatabase(join(dir, 'claunes.db'))
  })

  it('on an empty table creates a row that is not a recent project', () => {
    const projects = makeProjectsRepo(cdb)
    projects.setFavorite('/w/new', NOW)
    const rows = projects.list()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ path: '/w/new', favoriteAt: NOW, lastUsedAt: '' })
    expect(projects.recent(10)).toEqual([])
  })

  it('null clears the favorite and leaves the other columns', () => {
    const projects = makeProjectsRepo(cdb)
    projects.touch('/w/a', '2026-11-02T10:00:00.000Z', 'p1')
    projects.setDefaultProfile('/w/a', 'p2')
    projects.setFavorite('/w/a', NOW)
    const before = projects.list()[0]!
    expect(before.favoriteAt).toBe(NOW)
    projects.setFavorite('/w/a', null)
    const after = projects.list()[0]!
    expect(after.favoriteAt).toBeNull()
    expect({ ...after, favoriteAt: null }).toEqual({ ...before, favoriteAt: null })
    expect(after).toMatchObject({ hiddenAt: null, defaultProfileId: 'p2', lastUsedAt: '2026-11-02T10:00:00.000Z' })
  })
})

describe('spaces service: favorites', () => {
  it('setFavorite true stores now, false clears it', () => {
    const s = service()
    s.setFavorite('/w/a', true)
    expect(makeProjectsRepo(cdb).list()[0]!.favoriteAt).toBe(NOW)
    s.setFavorite('/w/a', false)
    expect(makeProjectsRepo(cdb).list()[0]!.favoriteAt).toBeNull()
  })

  it('refuses a relative path and a non-boolean, writing nothing', () => {
    const s = service()
    expect(() => s.setFavorite('relative', true)).toThrow('The space path must be an absolute folder path')
    expect(() => s.setFavorite('/w/a', 'yes' as never)).toThrow('Favorite must be true or false')
    expect(makeProjectsRepo(cdb).list()).toEqual([])
  })

  it('refuses a hidden space, but removing the favorite of a hidden space is fine', () => {
    const s = service()
    s.hide('/w/a')
    expect(() => s.setFavorite('/w/a', true)).toThrow('Unhide the space first')
    expect(makeProjectsRepo(cdb).list()[0]!.favoriteAt).toBeNull()
    expect(() => s.setFavorite('/w/a', false)).not.toThrow()
  })

  it('Hide clears the favorite and Unhide does not bring it back', () => {
    const s = service()
    s.setFavorite('/w/a', true)
    s.hide('/w/a')
    expect(makeProjectsRepo(cdb).list()[0]!.favoriteAt).toBeNull()
    s.unhide('/w/a')
    expect(makeProjectsRepo(cdb).list()[0]!.favoriteAt).toBeNull()
  })

  it('a start keeps the favorite', () => {
    const s = service()
    s.setFavorite('/w/a', true)
    s.recordStart({ projectPath: '/w/a', profileId: 'p1' })
    expect(makeProjectsRepo(cdb).list()[0]!.favoriteAt).toBe(NOW)
  })

  it('list() flags the favorite and keeps the order of decision 102', () => {
    const s = service()
    const sessions = makeSessionsRepo(cdb)
    sessions.upsert(summary({ id: 's1', projectPath: '/w/a', status: 'working', startedAt: '2026-11-01T10:00:00.000Z' }))
    sessions.upsert(summary({ id: 's2', projectPath: '/w/b', status: 'working', startedAt: '2026-11-02T10:00:00.000Z' }))
    const plain = s.list().map((x) => x.path)
    s.setFavorite('/w/b', true)
    const list = s.list()
    expect(list.map((x) => x.path)).toEqual(plain)
    expect(list.find((x) => x.path === '/w/b')!.favorite).toBe(true)
    expect(list.find((x) => x.path === '/w/a')!.favorite).toBe(false)
  })
})

describe('buildSpaces: favorite', () => {
  const project = (over: Partial<SpaceProject>): SpaceProject => ({ path: '/w/a', lastUsedAt: '2026-11-05T09:00:00.000Z', lastProfileId: null, hiddenAt: null, defaultProfileId: null, removedAt: null, ...over })

  it('a hidden space is not a favorite, whatever the row says', () => {
    const [space] = buildSpaces([], [project({ hiddenAt: '2026-11-01T00:00:00.000Z', favoriteAt: '2026-11-01T00:00:00.000Z' })], [])
    expect(space).toMatchObject({ favorite: false, hidden: true })
  })

  it('a project without favoriteAt is not a favorite', () => {
    const [space] = buildSpaces([], [project({})], [])
    expect(space!.favorite).toBe(false)
  })

  it('a visible project with favoriteAt is a favorite', () => {
    const [space] = buildSpaces([], [project({ favoriteAt: NOW })], [])
    expect(space!.favorite).toBe(true)
  })
})

describe('ipc handler', () => {
  it('sessions.ts has the setSpaceFavorite handler', () => {
    const source = readFileSync(join(__dirname, '../src/main/ipc/sessions.ts'), 'utf8')
    expect(source).toContain('setSpaceFavorite: async (path, favorite) => spacesService().setFavorite(')
  })
})
