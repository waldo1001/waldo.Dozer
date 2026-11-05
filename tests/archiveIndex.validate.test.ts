import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { locate } from '../src/main/archive/index/service'
import { parseSearchQuery } from '../src/main/archive/index/validate'

describe('parseSearchQuery', () => {
  it('accepts a full query and drops absent fields', () => {
    expect(parseSearchQuery({ text: 'abc' })).toEqual({ text: 'abc' })
    expect(parseSearchQuery({ text: 'abc', profileIds: ['p'], projectPath: '/x', from: '2026-01-01', to: '2026-02-01', limit: 10, offset: 5 })).toEqual({
      text: 'abc', profileIds: ['p'], projectPath: '/x', from: '2026-01-01', to: '2026-02-01', limit: 10, offset: 5
    })
  })
  it.each([undefined, null, 'x', 5, [], { text: 5 }, { text: 'a', limit: -1 }, { text: 'a', limit: 1.5 }, { text: 'a', limit: 100000 }, { text: 'a', profileIds: 'p' }, { text: 'a', profileIds: [1] }, { text: 'a'.repeat(5000) }])(
    'refuses %j',
    (bad) => {
      expect(() => parseSearchQuery(bad)).toThrow()
    }
  )
})

describe('parseSearchQuery accountIds (slice 14a)', () => {
  it('accepts a list of account ids and refuses anything else', () => {
    expect(parseSearchQuery({ text: 'a', accountIds: ['acc-1', 'acc-2'] })).toEqual({ text: 'a', accountIds: ['acc-1', 'acc-2'] })
    for (const bad of ['acc', [1], [''], ['x'.repeat(201)]]) expect(() => parseSearchQuery({ text: 'a', accountIds: bad })).toThrow()
  })
})

describe('locate', () => {
  const root = '/h/archive'
  it('reads profile and session from the archive path; only top-level transcripts are indexed', () => {
    expect(locate(root, join(root, 'test-d', 'projects', '-p', 'abc.jsonl'))).toEqual({ profileId: 'test-d', main: true, sessionId: 'abc' })
    expect(locate(root, join(root, 'test-d', 'projects', '-p', 'abc.v2.jsonl.gz'))).toEqual({ profileId: 'test-d', main: true, sessionId: 'abc' })
    expect(locate(root, join(root, 'test-d', 'projects', '-p', 'abc', 'subagents', 'agent-1.jsonl'))).toEqual({ profileId: 'test-d', main: false, sessionId: 'abc' })
    expect(locate(root, join(root, 'test-d', 'projects', '-p', 'abc', 'tool-results', 'out.txt'))).toMatchObject({ main: false, sessionId: 'abc' })
    expect(locate(root, join(root, 'test-d', 'projects', '-p', 'notes.txt'))).toMatchObject({ main: false })
  })
  it('refuses paths outside the archive or outside a projects folder', () => {
    expect(locate(root, '/elsewhere/x/projects/-p/abc.jsonl')).toBeUndefined()
    expect(locate(root, join(root, 'manifest.json'))).toBeUndefined()
    expect(locate(root, join(root, 'test-d', 'other', '-p', 'abc.jsonl'))).toBeUndefined()
  })
})

describe('migration 003 account_id (slice 14a)', () => {
  it('backfills account_id from profile_id on rows written before it', async () => {
    const { default: Database } = await import('better-sqlite3')
    const { migrate } = await import('../src/main/db/migrate')
    const { ALL_MIGRATIONS } = await import('../src/main/db/migrations')
    const db = new Database(':memory:')
    migrate(db, ALL_MIGRATIONS.slice(0, 3))
    db.exec(`INSERT INTO sessions (id, profile_id, project_path, origin, status, started_at) VALUES ('s1', 'old-profile', '/x', 'claunes', 'idle', '2026-11-05T10:00:00.000Z'), ('s2', NULL, '/x', 'import', 'done', '2026-11-05T10:00:00.000Z')`)
    db.exec(`INSERT INTO archive_files (session_id, profile_id, source_path, archive_path, bytes_copied, source_size, source_mtime, copied_at) VALUES ('s1', 'old-profile', '/a', '/b', 1, 1, 'x', 'y')`)
    migrate(db, ALL_MIGRATIONS)
    expect(db.prepare('SELECT id, account_id FROM sessions ORDER BY id').all()).toEqual([{ id: 's1', account_id: 'old-profile' }, { id: 's2', account_id: null }])
    expect(db.prepare('SELECT account_id FROM archive_files').get()).toEqual({ account_id: 'old-profile' })
    db.close()
  })
})
