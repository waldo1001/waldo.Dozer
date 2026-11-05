import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { indexFile } from '../src/main/archive/index/indexer'
import { buildMatch, search } from '../src/main/archive/index/search'
import { assistantLine, useDb, userLine, writeLines } from './archiveIndex.helpers'

const t = useDb()

async function addSession(id: string, o: { profile: string; project: string; started: string; text: string; source?: string; attribution?: 'exact' | 'mixed'; plainSourceExists?: boolean }): Promise<string> {
  const archive = join(t.dir(), 'arch', o.profile, `${id}.jsonl`)
  writeLines(archive, [userLine(o.text, { sessionId: id, cwd: o.project, timestamp: o.started }), assistantLine([{ type: 'text', text: `reply ${o.text}` }], { sessionId: id, cwd: o.project, timestamp: o.started })])
  const sourcePath = o.source ?? join(t.dir(), 'cfg', o.profile, 'projects', 'x', `${id}.jsonl`)
  if (o.plainSourceExists) {
    mkdirSync(join(sourcePath, '..'), { recursive: true })
    writeFileSync(sourcePath, 'live')
  }
  await indexFile(t.cdb(), { archivePath: archive, sourcePath, version: 1, profileId: o.profile, attribution: o.attribution ?? 'exact', sourceMtime: o.started })
  return sourcePath
}

describe('buildMatch', () => {
  it('quotes each term as a phrase with a prefix star and escapes quotes', () => {
    expect(buildMatch('foo bar')).toBe('"foo"* "bar"*')
    expect(buildMatch('  say "hi"  ')).toBe('"say"* """hi"""*')
    expect(buildMatch('   ')).toBe('')
    expect(buildMatch('NEAR(a b) OR c*')).toBe('"NEAR(a"* "b)"* "OR"* "c*"*')
  })
})

describe('search', () => {
  it('filters by profile, project and date; snippets carry [[ ]]; resumable follows the plain source file', async () => {
    await addSession('s0000001-0000-4000-8000-000000000001', { profile: 'pa', project: '/w/one', started: '2026-01-10T00:00:00.000Z', text: 'ocelot migration notes', plainSourceExists: true })
    await addSession('s0000002-0000-4000-8000-000000000002', { profile: 'pb', project: '/w/two', started: '2026-02-10T00:00:00.000Z', text: 'ocelot deployment notes' })
    await addSession('s0000003-0000-4000-8000-000000000003', { profile: 'pa', project: '/w/two', started: '2026-03-10T00:00:00.000Z', text: 'ocelot cleanup', attribution: 'mixed' })

    const all = search(t.cdb(), { text: 'ocelot' })
    expect(all.map((h) => h.sessionId).sort()).toEqual(['s0000001-0000-4000-8000-000000000001', 's0000002-0000-4000-8000-000000000002', 's0000003-0000-4000-8000-000000000003'])
    expect(all.every((h) => /\[\[ocelot\]\]/i.test(h.snippet))).toBe(true)
    expect(all.find((h) => h.sessionId.endsWith('0001'))).toMatchObject({ resumable: true, profileId: 'pa', projectPath: '/w/one', attribution: 'exact', turns: 1 })
    expect(all.find((h) => h.sessionId.endsWith('0002'))!.resumable).toBe(false)
    expect(all.find((h) => h.sessionId.endsWith('0003'))!.attribution).toBe('mixed')

    expect(search(t.cdb(), { text: 'ocelot', profileIds: ['pb'] }).map((h) => h.sessionId)).toEqual(['s0000002-0000-4000-8000-000000000002'])
    expect(search(t.cdb(), { text: 'ocelot', projectPath: '/w/two' })).toHaveLength(2)
    expect(search(t.cdb(), { text: 'ocelot', from: '2026-02-01T00:00:00.000Z', to: '2026-02-28T00:00:00.000Z' }).map((h) => h.sessionId)).toEqual(['s0000002-0000-4000-8000-000000000002'])
  })

  it('returns one hit per session, honours limit and offset, and ignores empty or odd input', async () => {
    for (let i = 4; i <= 9; i++) await addSession(`s000000${i}-0000-4000-8000-00000000000${i}`, { profile: 'pc', project: '/w/many', started: `2026-04-0${i}T00:00:00.000Z`, text: 'quokka quokka quokka' })
    const page1 = search(t.cdb(), { text: 'quokka', limit: 4 })
    const page2 = search(t.cdb(), { text: 'quokka', limit: 4, offset: 4 })
    expect(page1).toHaveLength(4)
    expect(page2).toHaveLength(2)
    expect(new Set([...page1, ...page2].map((h) => h.sessionId)).size).toBe(6)
    expect(search(t.cdb(), { text: '' })).toEqual([])
    expect(search(t.cdb(), { text: '" OR NEAR(' })).toEqual([])
    expect(() => search(t.cdb(), { text: 'AND * ( ) :' })).not.toThrow()
  })

  it('finds prefixes of words', async () => {
    await addSession('s0000010-0000-4000-8000-000000000010', { profile: 'pd', project: '/w/p', started: '2026-05-01T00:00:00.000Z', text: 'refactoring the indexer' })
    expect(search(t.cdb(), { text: 'refactor' }).some((h) => h.sessionId.endsWith('0010'))).toBe(true)
  })
})
