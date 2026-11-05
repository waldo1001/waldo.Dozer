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
