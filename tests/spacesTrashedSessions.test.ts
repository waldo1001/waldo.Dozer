import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { indexFile } from '../src/main/archive/index/indexer'
import { search } from '../src/main/archive/index/search'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { assistantLine, SESSION, useDb, userLine, writeLines } from './archiveIndex.helpers'
import { summary } from './overviewHelpers'

const t = useDb()
const OTHER = '99999999-2222-4333-8444-555555555555'
const AT = '2026-11-20T10:00:00.000Z'

describe('trashed sessions', () => {
  it('list omits a trashed session, get still returns it with trashedAt, and an upsert does not clear the flag', () => {
    const sessions = makeSessionsRepo(t.cdb())
    sessions.upsert(summary({ id: 'keep' }))
    sessions.upsert(summary({ id: 'gone', title: 'Old title' }))
    sessions.setTrashed(['gone'], AT)
    expect(sessions.list().map((s) => s.id)).toEqual(['keep'])
    expect(sessions.get('gone')).toMatchObject({ id: 'gone', trashedAt: AT })
    expect(sessions.get('keep')!.trashedAt).toBeUndefined()
    sessions.upsert(summary({ id: 'gone', title: 'New title' }))
    expect(sessions.get('gone')).toMatchObject({ title: 'New title', trashedAt: AT })
    expect(t.cdb().db.prepare("SELECT trashed_at FROM sessions WHERE id = 'gone'").get()).toEqual({ trashed_at: AT })
  })

  it('inFolder takes the folder and what lies inside it, never a sibling, and never a trashed session', () => {
    const sessions = makeSessionsRepo(t.cdb())
    sessions.upsert(summary({ id: 'f1', projectPath: '/in/a' }))
    sessions.upsert(summary({ id: 'f2', projectPath: '/in/a/sub' }))
    sessions.upsert(summary({ id: 'f3', projectPath: '/in/a-other' }))
    sessions.upsert(summary({ id: 'f4', projectPath: '/in/a' }))
    sessions.setTrashed(['f4'], AT)
    expect(sessions.inFolder('/in/a').map((s) => s.id).sort()).toEqual(['f1', 'f2'])
  })

  it('archive search by text and the listing by projectPath both omit a trashed session', async () => {
    const file = join(t.dir(), 'a', `${SESSION}.jsonl`)
    writeLines(file, [userLine('quokka marsupial question'), assistantLine([{ type: 'text', text: 'quokka answer' }])])
    await indexFile(t.cdb(), { archivePath: file, sourcePath: `/cfg/projects/-work-demo/${SESSION}.jsonl`, version: 1, profileId: 'p1', attribution: 'exact', sourceMtime: '2026-03-01T10:00:00.000Z' })
    expect(search(t.cdb(), { text: 'quokka' }).map((h) => h.sessionId)).toEqual([SESSION])
    expect(search(t.cdb(), { text: '', projectPath: '/work/demo' }).map((h) => h.sessionId)).toEqual([SESSION])
    makeSessionsRepo(t.cdb()).setTrashed([SESSION], AT)
    expect(search(t.cdb(), { text: 'quokka' })).toEqual([])
    expect(search(t.cdb(), { text: '', projectPath: '/work/demo' })).toEqual([])
  })

  it('the indexer returns unchanged for a trashed session and writes no session_fts row', async () => {
    makeSessionsRepo(t.cdb()).upsert(summary({ id: OTHER, projectPath: '/work/demo', origin: 'external' }))
    makeSessionsRepo(t.cdb()).setTrashed([OTHER], AT)
    const file = join(t.dir(), 'b', `${OTHER}.jsonl`)
    writeLines(file, [userLine('wombat burrow', { sessionId: OTHER })])
    const result = await indexFile(t.cdb(), { archivePath: file, sourcePath: `/cfg/projects/-work-demo/${OTHER}.jsonl`, version: 1, profileId: 'p1', attribution: 'exact', sourceMtime: '2026-03-01T10:00:00.000Z' })
    expect(result.status).toBe('unchanged')
    expect(t.cdb().db.prepare('SELECT COUNT(*) AS n FROM session_fts WHERE session_id = ?').get(OTHER)).toEqual({ n: 0 })
    expect(t.cdb().db.prepare('SELECT COUNT(*) AS n FROM index_state WHERE source_path LIKE ?').get(`%${OTHER}%`)).toEqual({ n: 0 })
  })
})
