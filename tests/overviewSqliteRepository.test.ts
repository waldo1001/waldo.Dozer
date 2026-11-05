import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { interruptStaleSessions, SqliteSessionRepository } from '../src/main/sessions/sqliteRepository'
import { summary } from './overviewHelpers'

let dir: string
let cdb: ClaunesDb
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-overview-'))
  cdb = openDatabase(join(dir, 'claunes.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('SqliteSessionRepository', () => {
  it('round-trips a summary through upsert/get/list and stores copies', () => {
    const repo = new SqliteSessionRepository(makeSessionsRepo(cdb))
    const s = summary({ id: 'a', status: 'waiting', waitingKind: 'question', unread: true, needsMeSince: '2026-11-05T12:00:00.000Z', model: 'm', turns: 2 })
    repo.upsert(s)
    s.title = 'mutated after the fact'
    expect(repo.get('a')).toMatchObject({ id: 'a', title: 'A session', status: 'waiting', waitingKind: 'question', unread: true, needsMeSince: '2026-11-05T12:00:00.000Z', model: 'm', turns: 2 })
    repo.upsert(summary({ id: 'a', status: 'idle', title: 'Renamed', titleSource: 'manual' }))
    expect(repo.list()).toHaveLength(1)
    expect(repo.get('a')).toMatchObject({ status: 'idle', title: 'Renamed', titleSource: 'manual' })
    expect(repo.get('missing')).toBeUndefined()
  })

  it('survives a new repository over the same database file (a restart)', () => {
    new SqliteSessionRepository(makeSessionsRepo(cdb)).upsert(summary({ id: 'persist', title: 'Kept' }))
    cdb.close()
    cdb = openDatabase(join(dir, 'claunes.db'))
    expect(new SqliteSessionRepository(makeSessionsRepo(cdb)).get('persist')?.title).toBe('Kept')
  })
})

describe('interruptStaleSessions (startup rule, decision 22)', () => {
  it('turns working and waiting sessions of a previous run into interrupted and clears their needs-me data', () => {
    const repo = makeSessionsRepo(cdb)
    repo.upsert(summary({ id: 'w', status: 'working' }))
    repo.upsert(summary({ id: 'q', status: 'waiting', waitingKind: 'permission', needsMeSince: '2026-11-05T12:00:00.000Z' }))
    repo.upsert(summary({ id: 'i', status: 'idle', unread: true, needsMeSince: '2026-11-05T12:00:00.000Z' }))
    repo.upsert(summary({ id: 'd', status: 'done' }))
    repo.upsert(summary({ id: 'e', status: 'error' }))
    const changed = interruptStaleSessions(repo)
    expect(changed.sort()).toEqual(['q', 'w'])
    expect(repo.get('w')).toMatchObject({ status: 'interrupted', waitingKind: null, needsMeSince: null })
    expect(repo.get('q')).toMatchObject({ status: 'interrupted', waitingKind: null, needsMeSince: null })
    expect(repo.get('i')).toMatchObject({ status: 'idle', unread: true, needsMeSince: '2026-11-05T12:00:00.000Z' })
    expect(repo.get('d')?.status).toBe('done')
    expect(repo.get('e')?.status).toBe('error')
    expect(interruptStaleSessions(repo)).toEqual([])
  })

  it('also covers sessions from outside Claunes that were somehow left busy', () => {
    const repo = makeSessionsRepo(cdb)
    repo.upsert(summary({ id: 'x', origin: 'external', status: 'working' }))
    expect(interruptStaleSessions(repo)).toEqual(['x'])
  })
})
