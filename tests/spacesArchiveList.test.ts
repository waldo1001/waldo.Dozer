import { describe, expect, it } from 'vitest'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { search } from '../src/main/archive/index/search'
import { parseSearchQuery } from '../src/main/archive/index/validate'
import { summary } from './overviewHelpers'
import { useDb } from './archiveIndex.helpers'

const { cdb } = useDb()

describe('archive search without text (the "Show all in Archive" link of a space)', () => {
  it('lists the sessions of one folder, newest first, with an empty snippet', () => {
    const repo = makeSessionsRepo(cdb())
    repo.upsert(summary({ id: 'a', projectPath: '/w/one', origin: 'import', status: 'done', startedAt: '2026-01-01T10:00:00.000Z', title: 'Older' }))
    repo.upsert(summary({ id: 'b', projectPath: '/w/one', origin: 'import', status: 'done', startedAt: '2026-02-01T10:00:00.000Z', title: 'Newer' }))
    repo.upsert(summary({ id: 'c', projectPath: '/w/two', origin: 'import', status: 'done', startedAt: '2026-03-01T10:00:00.000Z' }))
    const hits = search(cdb(), { text: '', projectPath: '/w/one' })
    expect(hits.map((h) => h.sessionId)).toEqual(['b', 'a'])
    expect(hits[0]).toMatchObject({ title: 'Newer', snippet: '', attribution: 'exact' })
  })

  it('applies limit and offset, and the other filters', () => {
    const repo = makeSessionsRepo(cdb())
    for (let i = 0; i < 5; i++) repo.upsert(summary({ id: `m${i}`, projectPath: '/w/many', startedAt: `2026-04-0${i + 1}T10:00:00.000Z`, profileId: i % 2 === 0 ? 'p1' : 'p2' }))
    expect(search(cdb(), { text: '', projectPath: '/w/many', limit: 2, offset: 1 }).map((h) => h.sessionId)).toEqual(['m3', 'm2'])
    expect(search(cdb(), { text: '', projectPath: '/w/many', profileIds: ['p2'] }).map((h) => h.sessionId)).toEqual(['m3', 'm1'])
  })

  it('looks up sessions by id', () => {
    const repo = makeSessionsRepo(cdb())
    repo.upsert(summary({ id: 'byid', projectPath: '/w/byid' }))
    expect(search(cdb(), { text: '', sessionIds: ['byid'] }).map((h) => h.sessionId)).toEqual(['byid'])
  })

  it('still returns nothing for empty text without a folder or ids', () => {
    expect(search(cdb(), { text: '' })).toEqual([])
    expect(search(cdb(), { text: '   ' })).toEqual([])
  })

  it('the validator passes sessionIds through and rejects junk', () => {
    expect(parseSearchQuery({ text: '', sessionIds: ['a'] }).sessionIds).toEqual(['a'])
    expect(() => parseSearchQuery({ text: '', sessionIds: [1] })).toThrow('session ids')
    expect(() => parseSearchQuery({ text: '', sessionIds: Array.from({ length: 101 }, () => 'x') })).toThrow('session ids')
  })
})

describe('alsoProjectPaths (slice 30)', () => {
  it('T26 widens the folder', () => {
    const repo = makeSessionsRepo(cdb())
    repo.upsert(summary({ id: 'a', projectPath: '/w/r', origin: 'import', status: 'done', startedAt: '2026-01-01T10:00:00.000Z' }))
    repo.upsert(summary({ id: 'b', projectPath: '/w/r/.claude/worktrees/x', origin: 'import', status: 'done', startedAt: '2026-02-01T10:00:00.000Z' }))
    repo.upsert(summary({ id: 'c', projectPath: '/w/other', origin: 'import', status: 'done', startedAt: '2026-03-01T10:00:00.000Z' }))
    expect(search(cdb(), { text: '', projectPath: '/w/r', alsoProjectPaths: ['/w/r/.claude/worktrees/x'] }).map((h) => h.sessionId)).toEqual(['b', 'a'])
    expect(search(cdb(), { text: '', projectPath: '/w/r' }).map((h) => h.sessionId)).toEqual(['a'])
  })

  it('T27 without a folder it is ignored', () => {
    const repo = makeSessionsRepo(cdb())
    repo.upsert(summary({ id: 'a', projectPath: '/w/r', origin: 'import', status: 'done' }))
    expect(search(cdb(), { text: '', alsoProjectPaths: ['/w/r'] })).toEqual([])
  })

  it('T28 the validator accepts a short list of paths and rejects junk', () => {
    expect(parseSearchQuery({ text: '', projectPath: '/w', alsoProjectPaths: ['/a'] }).alsoProjectPaths).toEqual(['/a'])
    expect(parseSearchQuery({ text: '' }).alsoProjectPaths).toBeUndefined()
    for (const bad of [[1], [''], 'x', Array.from({ length: 501 }, (_, i) => `/p${i}`)]) {
      expect(() => parseSearchQuery({ text: '', projectPath: '/w', alsoProjectPaths: bad })).toThrow('Invalid project paths')
    }
  })
})
